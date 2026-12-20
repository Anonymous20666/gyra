import fs from "node:fs";
import path from "node:path";
import { resolveProjectRoot, sanitizeProjectSlug } from "./vpsFs";

export interface DiscoveredInstructionFile {
  /** Workspace-relative path, e.g. "AGENTS.md" or "apps/api/AGENTS.md" */
  path: string;
  /** Directory scope ("" for workspace root) */
  scopeDir: string;
  /** Precedence layer */
  kind: "agents" | "gyra" | "claude" | "cursor" | "custom";
  content: string;
}

export interface RepositoryInstructionsBundle {
  slug: string;
  files: DiscoveredInstructionFile[];
  mergedPromptBlock: string;
}

const ROOT_CANDIDATES: Array<{ rel: string; kind: DiscoveredInstructionFile["kind"] }> = [
  { rel: "AGENTS.md", kind: "agents" },
  { rel: "VINSIN.md", kind: "gyra" },
  { rel: "GYRA.md", kind: "gyra" },
  { rel: "CLAUDE.md", kind: "claude" },
  { rel: ".gyra/instructions.md", kind: "custom" },
  { rel: ".cursorrules", kind: "cursor" },
];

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

function walkDirectoryForNestedAgentsMd(
  root: string,
  currentDir: string,
  depth: number,
  out: string[],
): void {
  if (depth > 4 || out.length >= 16) return;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(currentDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name) || entry.name.startsWith(".")) continue;
      const next = path.join(currentDir, entry.name);
      const agentsFile = path.join(next, "AGENTS.md");
      if (fs.existsSync(agentsFile) && fs.statSync(agentsFile).isFile()) {
        out.push(path.relative(root, agentsFile).split(path.sep).join("/"));
      }
      walkDirectoryForNestedAgentsMd(root, next, depth + 1, out);
    }
  }
}

/**
 * Discovers and merges ALL applicable repository instruction files:
 *   1. Root instruction files (`AGENTS.md`, `GYRA.md`, `CLAUDE.md`, `.gyra/instructions.md`, `.cursorrules`)
 *      — never stops on the first match so `GYRA.md` never silently hides `AGENTS.md`.
 *   2. Directory-scoped `AGENTS.md` files (either matching `targetFiles` ancestors when specified,
 *      or all shallow nested `AGENTS.md` files in the project).
 */
export function loadRepositoryInstructions(
  rawSlug: string,
  opts?: {
    targetFiles?: string[];
    maxTotalChars?: number;
  },
): RepositoryInstructionsBundle {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  const maxTotal = opts?.maxTotalChars ?? 9_000;
  const found: DiscoveredInstructionFile[] = [];
  const seenPaths = new Set<string>();

  const tryRead = (relPath: string, kind: DiscoveredInstructionFile["kind"], maxSlice = 3_000) => {
    const cleanRel = relPath.replace(/^\/+/, "");
    if (seenPaths.has(cleanRel)) return;
    const abs = path.join(root, cleanRel);
    if (!fs.existsSync(abs)) return;
    try {
      const stat = fs.statSync(abs);
      if (!stat.isFile() || stat.size === 0) return;
      const text = fs.readFileSync(abs, "utf8").trim();
      if (!text) return;
      seenPaths.add(cleanRel);
      const dir = path.posix.dirname(cleanRel);
      found.push({
        path: cleanRel,
        scopeDir: dir === "." ? "" : dir,
        kind,
        content: text.slice(0, maxSlice),
      });
    } catch {
      // ignore unreadable file
    }
  };

  // 1. Root-level instruction files (merge all present)
  for (const cand of ROOT_CANDIDATES) {
    tryRead(cand.rel, cand.kind, 3_200);
  }

  // 2. Directory-scoped AGENTS.md files
  if (opts?.targetFiles && opts.targetFiles.length > 0) {
    for (const tf of opts.targetFiles) {
      const clean = tf.replace(/^\/+/, "");
      const segments = clean.split("/").slice(0, -1);
      let acc = "";
      for (const seg of segments) {
        acc = acc ? `${acc}/${seg}` : seg;
        tryRead(`${acc}/AGENTS.md`, "agents", 2_000);
      }
    }
  } else {
    const nested: string[] = [];
    walkDirectoryForNestedAgentsMd(root, root, 0, nested);
    for (const rel of nested.sort()) {
      tryRead(rel, "agents", 1_800);
    }
  }

  if (found.length === 0) {
    return { slug, files: [], mergedPromptBlock: "" };
  }

  let usedChars = 0;
  const sections: string[] = [];
  for (const item of found) {
    if (usedChars >= maxTotal) break;
    const header = item.scopeDir
      ? `### ${item.path} (applies to \`${item.scopeDir}/\`)`
      : `### ${item.path} (repository root)`;
    const remaining = Math.max(300, maxTotal - usedChars - header.length - 16);
    const body = item.content.slice(0, remaining);
    const block = `${header}\n${body}`;
    sections.push(block);
    usedChars += block.length;
  }

  return {
    slug,
    files: found,
    mergedPromptBlock: `Repository instructions (${found.map((f) => f.path).join(", ")}):\n${sections.join("\n\n")}`,
  };
}
