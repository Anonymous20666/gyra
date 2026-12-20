import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import ts from "typescript";
import { extractSymbols } from "./codeindex";
import { readWorkspaceFilesOnDisk, resolveProjectRoot, resolveSafeFile, sanitizeProjectSlug } from "./vpsFs";

const execFileAsync = promisify(execFile);

export interface ReferenceLocation {
  file: string;
  line: number;
  column: number;
  kind: "definition" | "import" | "export" | "call" | "reference";
  text: string;
}

export interface FindReferencesResult {
  symbol: string;
  totalReferences: number;
  definition: ReferenceLocation | null;
  references: ReferenceLocation[];
  engine: "typescript_lsp" | "ripgrep_ast";
}

export interface HoverInfoResult {
  symbol: string;
  file: string;
  line: number;
  column: number;
  signature: string | null;
  documentation: string | null;
  definitionFile: string | null;
  definitionLine: number | null;
  engine: "typescript_lsp" | "ast_inspector";
}

function extractIdentifierAtPosition(content: string, line1Based: number, col1Based: number): string {
  const lines = content.split("\n");
  const row = lines[Math.max(0, Math.min(lines.length - 1, line1Based - 1))] ?? "";
  if (!row) return "";
  const idx = Math.max(0, Math.min(row.length - 1, col1Based - 1));
  const isIdent = (ch: string) => /[A-Za-z0-9_$]/.test(ch);

  let pos = idx;
  if (!isIdent(row[pos] ?? "") && pos > 0 && isIdent(row[pos - 1] ?? "")) {
    pos -= 1;
  }
  if (!isIdent(row[pos] ?? "")) {
    const firstWord = /[A-Za-z_$][A-Za-z0-9_$]*/.exec(row.slice(idx));
    return firstWord ? firstWord[0] : "";
  }
  let start = pos;
  while (start > 0 && isIdent(row[start - 1])) start -= 1;
  let end = pos;
  while (end + 1 < row.length && isIdent(row[end + 1])) end += 1;
  return row.slice(start, end + 1);
}

function lineColToOffset(content: string, line1Based: number, col1Based: number): number {
  const lines = content.split("\n");
  const targetLine = Math.max(1, Math.min(lines.length, line1Based));
  let offset = 0;
  for (let i = 0; i < targetLine - 1; i++) {
    offset += lines[i].length + 1;
  }
  const colOffset = Math.max(0, Math.min(lines[targetLine - 1]?.length ?? 0, col1Based - 1));
  return offset + colOffset;
}

function classifyReferenceLine(lineText: string, symbol: string): ReferenceLocation["kind"] {
  const trimmed = lineText.trim();
  const escaped = symbol.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (/^(?:import\b|from\s+\S+\s+import\b)/.test(trimmed) || new RegExp(`require\\s*\\(`).test(trimmed)) {
    return "import";
  }
  if (
    new RegExp(
      `^(?:export\\s+)?(?:default\\s+)?(?:async\\s+)?(?:function|class|interface|type|enum|const|let|var|def)\\s+${escaped}\\b`,
    ).test(trimmed)
  ) {
    return "definition";
  }
  if (/^export\b/.test(trimmed) || /^module\.exports\b/.test(trimmed)) {
    return "export";
  }
  if (new RegExp(`\\b${escaped}\\s*\\(`).test(trimmed)) {
    return "call";
  }
  return "reference";
}

interface CachedTsLanguageService {
  root: string;
  service: ts.LanguageService;
  registry: ts.DocumentRegistry;
  absFileNames: string[];
  absToRel: Map<string, string>;
  versions: Map<string, string>;
  contents: Map<string, string>;
  lastUsedAt: number;
}

const workspaceLsCache = new Map<string, CachedTsLanguageService>();
const MAX_CACHED_LS = 8;

export function invalidateWorkspaceLspCache(rawSlug: string): void {
  const slug = sanitizeProjectSlug(rawSlug);
  const existing = workspaceLsCache.get(slug);
  if (existing) {
    try {
      existing.service.dispose();
    } catch {
      // ignore disposal error
    }
    workspaceLsCache.delete(slug);
  }
}

function getOrUpdateWorkspaceTsLanguageService(
  slug: string,
  root: string,
  files: Record<string, { content: string }>,
) {
  const tsJsPaths = Object.keys(files).filter((p) => /\.(tsx?|jsx?|mjs|cjs)$/.test(p));
  if (tsJsPaths.length === 0) return null;

  const existing = workspaceLsCache.get(slug);
  if (existing && existing.root === root) {
    existing.absFileNames.length = 0;
    existing.absToRel.clear();
    const activeAbs = new Set<string>();
    for (const rel of tsJsPaths) {
      const abs = path.resolve(root, rel);
      activeAbs.add(abs);
      existing.absToRel.set(abs, rel);
      existing.absFileNames.push(abs);
      const nextContent = files[rel].content;
      if (existing.contents.get(abs) !== nextContent) {
        existing.contents.set(abs, nextContent);
        const prevVer = Number(existing.versions.get(abs) ?? "0") || 0;
        existing.versions.set(abs, String(prevVer + 1));
      }
    }
    for (const oldAbs of Array.from(existing.contents.keys())) {
      if (!activeAbs.has(oldAbs)) {
        existing.contents.delete(oldAbs);
        existing.versions.delete(oldAbs);
      }
    }
    existing.lastUsedAt = Date.now();
    return existing;
  }

  let compilerOptions: ts.CompilerOptions = {
    allowJs: true,
    checkJs: true,
    jsx: ts.JsxEmit.ReactJSX,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    noEmit: true,
    skipLibCheck: true,
  };

  for (const cfgName of ["tsconfig.json", "jsconfig.json"]) {
    const cfgPath = path.join(/*turbopackIgnore: true*/ root, cfgName);
    if (fs.existsSync(/*turbopackIgnore: true*/ cfgPath)) {
      const readRes = ts.readConfigFile(cfgPath, ts.sys.readFile);
      if (!readRes.error && readRes.config) {
        const parsed = ts.parseJsonConfigFileContent(readRes.config, ts.sys, root);
        compilerOptions = { ...compilerOptions, ...parsed.options, allowJs: true };
        break;
      }
    }
  }

  const absToRel = new Map<string, string>();
  const absFileNames: string[] = [];
  const versions = new Map<string, string>();
  const contents = new Map<string, string>();
  for (const rel of tsJsPaths) {
    const abs = path.resolve(root, rel);
    absToRel.set(abs, rel);
    absFileNames.push(abs);
    versions.set(abs, "1");
    contents.set(abs, files[rel].content);
  }

  const registry = ts.createDocumentRegistry();
  const host: ts.LanguageServiceHost = {
    getScriptFileNames: () => absFileNames,
    getScriptVersion: (fileName) => versions.get(path.resolve(fileName)) ?? "1",
    getScriptSnapshot: (fileName) => {
      const resolved = path.resolve(fileName);
      const cachedText = contents.get(resolved);
      if (cachedText !== undefined) {
        return ts.ScriptSnapshot.fromString(cachedText);
      }
      if (fs.existsSync(fileName)) {
        try {
          return ts.ScriptSnapshot.fromString(fs.readFileSync(fileName, "utf8"));
        } catch {
          return undefined;
        }
      }
      return undefined;
    },
    getCurrentDirectory: () => root,
    getCompilationSettings: () => compilerOptions,
    getDefaultLibFileName: (options) => ts.getDefaultLibFilePath(options),
    fileExists: ts.sys.fileExists,
    readFile: ts.sys.readFile,
    readDirectory: ts.sys.readDirectory,
    directoryExists: ts.sys.directoryExists,
    getDirectories: ts.sys.getDirectories,
  };

  // LRU evict oldest language service if cache exceeds cap
  if (workspaceLsCache.size >= MAX_CACHED_LS) {
    let oldestKey: string | null = null;
    let oldestTs = Infinity;
    for (const [k, v] of workspaceLsCache.entries()) {
      if (v.lastUsedAt < oldestTs) {
        oldestTs = v.lastUsedAt;
        oldestKey = k;
      }
    }
    if (oldestKey) invalidateWorkspaceLspCache(oldestKey);
  }

  const entry: CachedTsLanguageService = {
    root,
    service: ts.createLanguageService(host, registry),
    registry,
    absFileNames,
    absToRel,
    versions,
    contents,
    lastUsedAt: Date.now(),
  };
  workspaceLsCache.set(slug, entry);
  return entry;
}

export async function findSymbolReferences(
  rawSlug: string,
  params: { file?: string; line?: number; column?: number; symbol_name?: string },
): Promise<FindReferencesResult> {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  const files = readWorkspaceFilesOnDisk(slug, 280);

  let symbol = (params.symbol_name || "").trim();
  let resolvedFile = params.file ? resolveSafeFile(slug, params.file).rel : "";
  const line = Math.max(1, params.line ?? 1);
  const column = Math.max(1, params.column ?? 1);

  if (!symbol && resolvedFile && files[resolvedFile]) {
    symbol = extractIdentifierAtPosition(files[resolvedFile].content, line, column);
  }
  if (!symbol) {
    throw new Error("Provide symbol_name or a valid { file, line, column } pointing at an identifier.");
  }

  // 1. Try real TypeScript Language Service AST references when file is TS/JS
  if (resolvedFile && /\.(tsx?|jsx?|mjs|cjs)$/.test(resolvedFile) && files[resolvedFile]) {
    try {
      const lsCtx = getOrUpdateWorkspaceTsLanguageService(slug, root, files);
      if (lsCtx) {
        const targetAbs = path.resolve(root, resolvedFile);
        let offset = lineColToOffset(files[resolvedFile].content, line, column);
        if (params.symbol_name) {
          const lineText = files[resolvedFile].content.split("\n")[line - 1] ?? "";
          const symCol = lineText.indexOf(symbol);
          if (symCol >= 0) offset = lineColToOffset(files[resolvedFile].content, line, symCol + 1);
        }
        const refSymbols = lsCtx.service.findReferences(targetAbs, offset);
        if (refSymbols && refSymbols.length > 0) {
          const refs: ReferenceLocation[] = [];
          let definition: ReferenceLocation | null = null;
          for (const group of refSymbols) {
            for (const entry of group.references) {
              const entryAbs = path.resolve(entry.fileName);
              if (!entryAbs.startsWith(root + path.sep) || entryAbs.includes(`${path.sep}node_modules${path.sep}`)) {
                continue;
              }
              const rel = path.relative(root, entryAbs).replace(/\\/g, "/");
              const docContent = files[rel]?.content ?? (fs.existsSync(entryAbs) ? fs.readFileSync(entryAbs, "utf8") : "");
              const sf = ts.createSourceFile(rel, docContent, ts.ScriptTarget.Latest, false);
              const lc = sf.getLineAndCharacterOfPosition(entry.textSpan.start);
              const lineText = (docContent.split("\n")[lc.line] ?? "").slice(0, 240);
              const kind: ReferenceLocation["kind"] = entry.isDefinition
                ? "definition"
                : classifyReferenceLine(lineText, symbol);
              const loc: ReferenceLocation = {
                file: rel,
                line: lc.line + 1,
                column: lc.character + 1,
                kind,
                text: lineText.trim(),
              };
              refs.push(loc);
              if (entry.isDefinition && !definition) definition = loc;
            }
          }
          if (refs.length > 0) {
            return {
              symbol,
              totalReferences: refs.length,
              definition: definition ?? refs.find((r) => r.kind === "definition") ?? null,
              references: refs.slice(0, 150),
              engine: "typescript_lsp",
            };
          }
        }
      }
    } catch {
      // Fall back to ripgrep + AST classification
    }
  }

  // 2. Fast ripgrep word-boundary search + AST symbol classification across all workspace languages
  const refs: ReferenceLocation[] = [];
  try {
    const args = [
      "--line-number",
      "--column",
      "--no-heading",
      "--color=never",
      "--word-regexp",
      "--glob=!node_modules/**",
      "--glob=!.git/**",
      "--glob=!.next/**",
      "--glob=!dist/**",
      "--glob=!build/**",
      "--glob=!.env*",
      "--glob=!.gyra/**",
      "--",
      symbol,
      ".",
    ];
    const { stdout } = await execFileAsync("rg", args, {
      cwd: root,
      timeout: 8_000,
      maxBuffer: 1_024_000,
    }).catch((err: { code?: number; stdout?: string }) => {
      if (err.code === 1) return { stdout: "" };
      throw err;
    });

    for (const rawLine of (stdout || "").split("\n")) {
      if (!rawLine.trim()) continue;
      const m = /^([^:]+):(\d+):(\d+):(.*)$/.exec(rawLine);
      if (!m) continue;
      const rel = m[1].replace(/^\.\//, "");
      const lineNum = Number(m[2]);
      const colNum = Number(m[3]);
      const snippet = m[4];
      refs.push({
        file: rel,
        line: lineNum,
        column: colNum,
        kind: classifyReferenceLine(snippet, symbol),
        text: snippet.trim().slice(0, 240),
      });
      if (refs.length >= 150) break;
    }
  } catch {
    const escaped = symbol.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const wordRe = new RegExp(`\\b${escaped}\\b`);
    for (const [rel, f] of Object.entries(files)) {
      if (f.isBinary) continue;
      const lines = f.content.split("\n");
      for (let i = 0; i < lines.length && refs.length < 150; i++) {
        const m = wordRe.exec(lines[i]);
        if (m) {
          refs.push({
            file: rel,
            line: i + 1,
            column: m.index + 1,
            kind: classifyReferenceLine(lines[i], symbol),
            text: lines[i].trim().slice(0, 240),
          });
        }
      }
    }
  }

  if (!resolvedFile && refs.length > 0) {
    resolvedFile = refs[0].file;
  }

  return {
    symbol,
    totalReferences: refs.length,
    definition: refs.find((r) => r.kind === "definition") ?? null,
    references: refs,
    engine: "ripgrep_ast",
  };
}

function extractPrecedingDocComment(lines: string[], defLine1Based: number): string | null {
  const idx = defLine1Based - 2;
  if (idx < 0) return null;
  const collected: string[] = [];
  let i = idx;
  while (i >= 0 && i >= idx - 18) {
    const t = lines[i].trim();
    if (!t) {
      if (collected.length > 0) break;
      i -= 1;
      continue;
    }
    if (t.startsWith("//") || t.startsWith("#") || t.startsWith("*") || t.startsWith("/**") || t.endsWith("*/")) {
      collected.unshift(
        t
          .replace(/^\/\*\*?/, "")
          .replace(/\*\/$/, "")
          .replace(/^\*\s?/, "")
          .replace(/^\/\/\s?/, "")
          .replace(/^#\s?/, "")
          .trim(),
      );
      if (t.startsWith("/*")) break;
      i -= 1;
    } else {
      break;
    }
  }
  const joined = collected.filter(Boolean).join("\n").trim();
  return joined || null;
}

export async function getSymbolHoverInfo(
  rawSlug: string,
  params: { file: string; line: number; column?: number; symbol_name?: string },
): Promise<HoverInfoResult> {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  const { rel } = resolveSafeFile(slug, params.file);
  const files = readWorkspaceFilesOnDisk(slug, 280);
  const targetFile = files[rel];
  if (!targetFile) {
    throw new Error(`File "${rel}" not found in workspace ${slug}.`);
  }

  const line = Math.max(1, params.line || 1);
  let column = Math.max(1, params.column ?? 1);
  let symbol = (params.symbol_name || "").trim();

  if (symbol) {
    const lineText = targetFile.content.split("\n")[line - 1] ?? "";
    const foundCol = lineText.indexOf(symbol);
    if (foundCol >= 0) column = foundCol + 1;
  } else {
    symbol = extractIdentifierAtPosition(targetFile.content, line, column);
  }

  // 1. Real TypeScript Language Service QuickInfo + Definition lookup
  if (/\.(tsx?|jsx?|mjs|cjs)$/.test(rel)) {
    try {
      const lsCtx = getOrUpdateWorkspaceTsLanguageService(slug, root, files);
      if (lsCtx) {
        const targetAbs = path.resolve(root, rel);
        const offset = lineColToOffset(targetFile.content, line, column);
        const quick = lsCtx.service.getQuickInfoAtPosition(targetAbs, offset);
        const defs = lsCtx.service.getDefinitionAtPosition(targetAbs, offset);
        if (quick) {
          const signature = ts.displayPartsToString(quick.displayParts).trim() || null;
          const doc = ts.displayPartsToString(quick.documentation).trim() || null;
          let defFile: string | null = null;
          let defLine: number | null = null;
          if (defs && defs.length > 0) {
            const d0 = defs[0];
            const dAbs = path.resolve(d0.fileName);
            if (dAbs.startsWith(root + path.sep)) {
              defFile = path.relative(root, dAbs).replace(/\\/g, "/");
              const dContent = files[defFile]?.content ?? (fs.existsSync(dAbs) ? fs.readFileSync(dAbs, "utf8") : "");
              const sf = ts.createSourceFile(defFile, dContent, ts.ScriptTarget.Latest, false);
              defLine = sf.getLineAndCharacterOfPosition(d0.textSpan.start).line + 1;
            }
          }
          return {
            symbol: symbol || signature?.split(/[:(\s]/)[0] || "expression",
            file: rel,
            line,
            column,
            signature,
            documentation: doc,
            definitionFile: defFile,
            definitionLine: defLine,
            engine: "typescript_lsp",
          };
        }
      }
    } catch {
      // Fall back to AST symbol index
    }
  }

  // 2. Polyglot AST symbol & docstring hover inspector (Python, Go, SQL, JS/TS fallback)
  for (const [candidateRel, f] of Object.entries(files)) {
    if (f.isBinary) continue;
    const syms = extractSymbols(f.content, candidateRel);
    const hit = syms.find((s) => s.name === symbol);
    if (hit) {
      const docLines = f.content.split("\n");
      let doc = extractPrecedingDocComment(docLines, hit.line);
      // Check Python triple-quoted docstring right below `def`/`class`
      if (!doc && candidateRel.endsWith(".py")) {
        const nextLine = (docLines[hit.line] ?? "").trim();
        if (nextLine.startsWith('"""') || nextLine.startsWith("'''")) {
          doc = nextLine.replace(/^("""|''')/, "").replace(/("""|''')$/, "").trim();
        }
      }
      return {
        symbol,
        file: rel,
        line,
        column,
        signature: hit.signature,
        documentation: doc,
        definitionFile: candidateRel,
        definitionLine: hit.line,
        engine: "ast_inspector",
      };
    }
  }

  const rawLineText = (targetFile.content.split("\n")[line - 1] ?? "").trim();
  return {
    symbol: symbol || "unknown",
    file: rel,
    line,
    column,
    signature: rawLineText || null,
    documentation: null,
    definitionFile: null,
    definitionLine: null,
    engine: "ast_inspector",
  };
}
