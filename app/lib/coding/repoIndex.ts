import fs from "node:fs";
import path from "node:path";
import { resolveProjectRoot, sanitizeProjectSlug } from "./vpsFs";

export interface IndexedSymbol {
  name: string;
  kind: "function" | "class" | "interface" | "type" | "const" | "component" | "route";
  line: number;
  exported: boolean;
}

export interface IndexedFileEntry {
  path: string;
  mtimeMs: number;
  size: number;
  symbols: IndexedSymbol[];
  imports: string[];
  importers: string[];
}

export interface WorkspaceRepoIndex {
  slug: string;
  updatedAt: number;
  fileCount: number;
  files: Record<string, IndexedFileEntry>;
}

const INDEX_REL_PATH = ".gyra/repo-index.json";
const CODE_EXT_RE = /\.(?:tsx?|jsx?|mjs|cjs|py|go|rs|php|css|html)$/i;
const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  ".next",
  "dist",
  "build",
  ".gyra",
  ".venv",
  "__pycache__",
  "coverage",
]);

const memCache = new Map<string, WorkspaceRepoIndex>();

function extractSymbolsAndImports(relPath: string, content: string): {
  symbols: IndexedSymbol[];
  imports: string[];
} {
  const symbols: IndexedSymbol[] = [];
  const imports = new Set<string>();
  const lines = content.split("\n");
  const isPython = relPath.endsWith(".py");

  for (let i = 0; i < lines.length && i < 2_500; i++) {
    const line = lines[i];
    const lineNo = i + 1;

    if (isPython) {
      const pyDef = /^\s*(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/.exec(line);
      if (pyDef) symbols.push({ name: pyDef[1], kind: "function", line: lineNo, exported: !pyDef[1].startsWith("_") });
      const pyClass = /^\s*class\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(line);
      if (pyClass) symbols.push({ name: pyClass[1], kind: "class", line: lineNo, exported: !pyClass[1].startsWith("_") });
      const pyImp = /^\s*(?:from\s+([A-Za-z0-9_.]+)\s+import|import\s+([A-Za-z0-9_.]+))/.exec(line);
      if (pyImp) imports.add(pyImp[1] || pyImp[2]);
      continue;
    }

    // JS/TS imports & requires
    const esImp = /(?:from|import)\s+["']([^"']+)["']/.exec(line);
    if (esImp) imports.add(esImp[1]);
    const cjsReq = /require\(\s*["']([^"']+)["']\s*\)/.exec(line);
    if (cjsReq) imports.add(cjsReq[1]);

    // Functions & React components
    const fnMatch = /^\s*(export\s+(?:default\s+)?)?(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)/.exec(line);
    if (fnMatch) {
      const name = fnMatch[2];
      symbols.push({
        name,
        kind: /^[A-Z]/.test(name) && /\.[jt]sx$/.test(relPath) ? "component" : "function",
        line: lineNo,
        exported: Boolean(fnMatch[1]),
      });
      continue;
    }

    const clsMatch = /^\s*(export\s+(?:default\s+)?)?(?:abstract\s+)?class\s+([A-Za-z_$][A-Za-z0-9_$]*)/.exec(line);
    if (clsMatch) {
      symbols.push({ name: clsMatch[2], kind: "class", line: lineNo, exported: Boolean(clsMatch[1]) });
      continue;
    }

    const ifaceMatch = /^\s*(export\s+)?(interface|type)\s+([A-Za-z_$][A-Za-z0-9_$]*)/.exec(line);
    if (ifaceMatch) {
      symbols.push({
        name: ifaceMatch[3],
        kind: ifaceMatch[2] === "interface" ? "interface" : "type",
        line: lineNo,
        exported: Boolean(ifaceMatch[1]),
      });
      continue;
    }

    const constMatch = /^\s*(export\s+)?const\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=/.exec(line);
    if (constMatch) {
      const name = constMatch[2];
      const isRouteVerb = /^(GET|POST|PUT|PATCH|DELETE)$/.test(name) && relPath.includes("route.");
      symbols.push({
        name,
        kind: isRouteVerb ? "route" : "const",
        line: lineNo,
        exported: Boolean(constMatch[1]),
      });
    }
  }

  return {
    symbols: symbols.slice(0, 120),
    imports: Array.from(imports).slice(0, 60),
  };
}

function resolveRelativeImportTarget(
  fromRelPath: string,
  spec: string,
  allFileSet: Set<string>,
): string | null {
  if (!spec.startsWith(".") && !spec.startsWith("@/")) return null;
  const base = spec.startsWith("@/")
    ? spec.slice(2)
    : path.posix.normalize(path.posix.join(path.posix.dirname(fromRelPath), spec));
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    `${base}.jsx`,
    `${base}/index.ts`,
    `${base}/index.tsx`,
    `${base}/index.js`,
  ];
  for (const c of candidates) {
    if (allFileSet.has(c)) return c;
  }
  return null;
}

function collectCodeFiles(root: string, dir: string, out: string[], cap = 400): void {
  if (out.length >= cap) return;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (out.length >= cap) break;
    if (e.isDirectory()) {
      if (IGNORED_DIRS.has(e.name) || e.name.startsWith(".")) continue;
      collectCodeFiles(root, path.join(dir, e.name), out, cap);
    } else if (e.isFile() && CODE_EXT_RE.test(e.name)) {
      out.push(path.relative(root, path.join(dir, e.name)).split(path.sep).join("/"));
    }
  }
}

function rebuildImporters(files: Record<string, IndexedFileEntry>): void {
  const allSet = new Set(Object.keys(files));
  for (const entry of Object.values(files)) {
    entry.importers = [];
  }
  for (const entry of Object.values(files)) {
    for (const imp of entry.imports) {
      const resolved = resolveRelativeImportTarget(entry.path, imp, allSet);
      if (resolved && files[resolved] && resolved !== entry.path) {
        if (!files[resolved].importers.includes(entry.path)) {
          files[resolved].importers.push(entry.path);
        }
      }
    }
  }
}

/**
 * Incrementally builds or refreshes `.gyra/repo-index.json` using per-file mtime checks,
 * avoiding full-repo re-parsing on every turn or tool invocation.
 */
export function getWorkspaceRepoIndex(rawSlug: string): WorkspaceRepoIndex {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  const indexAbs = path.join(root, INDEX_REL_PATH);

  let cached = memCache.get(slug);
  if (!cached && fs.existsSync(indexAbs)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(indexAbs, "utf8")) as WorkspaceRepoIndex;
      if (parsed && parsed.files && typeof parsed.files === "object") {
        cached = parsed;
      }
    } catch {
      cached = undefined;
    }
  }

  const currentPaths: string[] = [];
  collectCodeFiles(root, root, currentPaths, 400);
  const currentSet = new Set(currentPaths);

  const nextFiles: Record<string, IndexedFileEntry> = {};
  let changed = !cached;

  // Drop deleted files
  if (cached) {
    for (const oldPath of Object.keys(cached.files)) {
      if (!currentSet.has(oldPath)) changed = true;
    }
  }

  for (const rel of currentPaths) {
    const abs = path.join(root, rel);
    try {
      const st = fs.statSync(abs);
      if (st.size > 350_000) continue;
      const prev = cached?.files[rel];
      if (prev && prev.mtimeMs === st.mtimeMs && prev.size === st.size) {
        nextFiles[rel] = prev;
        continue;
      }
      const text = fs.readFileSync(abs, "utf8");
      const { symbols, imports } = extractSymbolsAndImports(rel, text);
      nextFiles[rel] = {
        path: rel,
        mtimeMs: st.mtimeMs,
        size: st.size,
        symbols,
        imports,
        importers: [],
      };
      changed = true;
    } catch {
      // ignore transient unreadable file
    }
  }

  if (changed) {
    rebuildImporters(nextFiles);
  }

  const result: WorkspaceRepoIndex = {
    slug,
    updatedAt: Date.now(),
    fileCount: Object.keys(nextFiles).length,
    files: nextFiles,
  };
  memCache.set(slug, result);

  if (changed) {
    try {
      fs.mkdirSync(path.dirname(indexAbs), { recursive: true });
      fs.writeFileSync(indexAbs, JSON.stringify(result), { mode: 0o600 });
    } catch {
      // non-fatal cache write error
    }
  }

  return result;
}

export function invalidateIndexedFile(rawSlug: string, relPath?: string): void {
  const slug = sanitizeProjectSlug(rawSlug);
  const cached = memCache.get(slug);
  if (!cached) return;
  if (!relPath) {
    memCache.delete(slug);
    return;
  }
  const clean = relPath.replace(/^\/+/, "");
  if (cached.files[clean]) {
    cached.files[clean].mtimeMs = 0;
  }
}

/**
 * Selects the top task-relevant files + their direct importers/dependencies for a user query
 * so the agent focuses on the right slice of a large repository without reading every file.
 */
export function selectRelevantContextFiles(
  rawSlug: string,
  query: string,
  opts?: { maxFiles?: number },
): Array<{ path: string; score: number; matchedSymbols: string[]; importers: string[] }> {
  const index = getWorkspaceRepoIndex(rawSlug);
  const maxFiles = opts?.maxFiles ?? 8;
  const terms = Array.from(
    new Set(
      (query || "")
        .toLowerCase()
        .split(/[^a-z0-9_.-]+/)
        .filter((t) => t.length >= 3 && !["the", "and", "for", "with", "that", "this", "from", "make", "fix"].includes(t)),
    ),
  ).slice(0, 16);

  if (terms.length === 0) return [];

  const scored: Array<{ path: string; score: number; matchedSymbols: string[]; importers: string[] }> = [];
  for (const entry of Object.values(index.files)) {
    const lowerPath = entry.path.toLowerCase();
    let score = 0;
    const matchedSymbols: string[] = [];

    for (const term of terms) {
      if (lowerPath.includes(term)) score += 6;
      for (const sym of entry.symbols) {
        if (sym.name.toLowerCase().includes(term)) {
          score += sym.exported ? 5 : 3;
          if (matchedSymbols.length < 5 && !matchedSymbols.includes(sym.name)) {
            matchedSymbols.push(sym.name);
          }
        }
      }
    }

    if (score > 0) {
      scored.push({
        path: entry.path,
        score,
        matchedSymbols,
        importers: entry.importers.slice(0, 4),
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, maxFiles);
}

export function formatRelevantContextBriefing(rawSlug: string, query: string): string {
  const hits = selectRelevantContextFiles(rawSlug, query, { maxFiles: 7 });
  if (hits.length === 0) return "";
  const lines = hits.map((h) => {
    const syms = h.matchedSymbols.length > 0 ? ` · symbols: ${h.matchedSymbols.join(", ")}` : "";
    const imps = h.importers.length > 0 ? ` · imported by: ${h.importers.slice(0, 2).join(", ")}` : "";
    return `  - ${h.path}${syms}${imps}`;
  });
  return `Indexed relevant files for this request:\n${lines.join("\n")}`;
}
