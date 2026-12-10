import { exec, execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { VirtualFile, VpsProjectSummary } from "@/src/lib/demoTypes";
import { classifyCommandRisk } from "./approvals";
import { countChanges, unifiedDiff } from "./diff";
import { multiEditWorkspaceFileOnDisk } from "./fuzzyPatch";
import { decryptWorkspaceSecretsMap, scrubWorkspaceSecretValues } from "./secretsVault";

const execAsync = promisify(exec);

function resolveWritableWorkspacesRoot(): string {
  const configured = process.env.GYRA_WORKSPACES_ROOT?.trim();
  const candidates = [
    ...(configured ? [configured] : []),
    ...(process.env.VERCEL ? [] : ["/srv/workspaces"]),
    path.join(os.tmpdir(), "gyra-workspaces"),
  ];
  for (const dir of candidates) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.accessSync(dir, fs.constants.W_OK);
      return dir;
    } catch {
      // Fall through to next writable candidate (e.g. /tmp/gyra-workspaces on serverless)
    }
  }
  return path.join(os.tmpdir(), "gyra-workspaces");
}

export const VPS_WORKSPACES_ROOT = resolveWritableWorkspacesRoot();
const IGNORED_DIRS = new Set(["node_modules", ".git", ".next", "dist", "build", ".venv", "__pycache__"]);

export function sanitizeProjectSlug(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return cleaned || "gyra-starter";
}

export function publicWorkspacePath(slug: string, relPath?: string): string {
  const safeSlug = sanitizeProjectSlug(slug);
  if (!relPath) return `/workspace/${safeSlug}`;
  const cleanRel = relPath.replace(/^\/+/, "");
  return cleanRel ? `/workspace/${safeSlug}/${cleanRel}` : `/workspace/${safeSlug}`;
}

export function resolveProjectRoot(slug: string): string {
  const safeSlug = sanitizeProjectSlug(slug);
  const baseRoot = path.resolve(/*turbopackIgnore: true*/ VPS_WORKSPACES_ROOT);
  const resolved = path.resolve(/*turbopackIgnore: true*/ baseRoot, safeSlug);
  if (!resolved.startsWith(baseRoot + path.sep)) {
    throw new Error("Invalid workspace slug.");
  }
  return resolved;
}

export function resolveSafeFile(slug: string, relPath: string): { root: string; abs: string; rel: string } {
  const root = resolveProjectRoot(slug);
  const cleanedRel = relPath.replace(/^\/+/, "").replace(/\\/g, "/");
  if (!cleanedRel || cleanedRel.includes("\0")) {
    throw new Error("Invalid file path.");
  }
  const abs = path.resolve(/*turbopackIgnore: true*/ root, cleanedRel);
  if (abs !== root && !abs.startsWith(root + path.sep)) {
    throw new Error("Path traversal outside workspace directory is blocked.");
  }
  return { root, abs, rel: path.relative(root, abs).replace(/\\/g, "/") };
}

function detectLanguage(filePath: string): VirtualFile["language"] {
  const ext = filePath.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "tsx" || ext === "jsx") return "tsx";
  if (ext === "sql") return "sql";
  if (ext === "css") return "css";
  if (ext === "json") return "json";
  if (ext === "md") return "md";
  return "ts";
}

export function ensureStarterProject(): void {
  fs.mkdirSync(/*turbopackIgnore: true*/ VPS_WORKSPACES_ROOT, { recursive: true });
  const entries = fs
    .readdirSync(/*turbopackIgnore: true*/ VPS_WORKSPACES_ROOT, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith("."));
  if (entries.length === 0) {
    createVpsProjectOnDisk("gyra-starter");
  }
}

export function createVpsProjectOnDisk(rawSlug: string, template?: "web_app" | "api_service" | "crawler_bot"): VpsProjectSummary {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  fs.mkdirSync(path.join(root, "src"), { recursive: true });

  const pkgPath = path.join(root, "package.json");
  if (!fs.existsSync(pkgPath)) {
    const scripts =
      template === "crawler_bot"
        ? {
            dev: "python3 src/main.py",
            test: "python3 -m unittest discover -s src",
          }
        : template === "web_app"
          ? {
              test: "node --test",
            }
          : {
              dev: "node src/server.js",
              start: "node src/server.js",
              test: "node --test",
            };
    fs.writeFileSync(
      pkgPath,
      JSON.stringify(
        {
          name: slug,
          version: "0.1.0",
          private: true,
          scripts,
        },
        null,
        2,
      ) + "\n",
    );
  }

  if (template === "crawler_bot") {
    const pyPath = path.join(root, "src/main.py");
    if (!fs.existsSync(pyPath)) {
      fs.writeFileSync(
        pyPath,
        `def run():\n    print("Hello from ${slug} workspace")\n\nif __name__ == "__main__":\n    run()\n`,
      );
    }
  } else if (template === "web_app") {
    const htmlPath = path.join(root, "index.html");
    if (!fs.existsSync(htmlPath)) {
      fs.writeFileSync(
        htmlPath,
        `<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="utf-8" />\n  <meta name="viewport" content="width=device-width, initial-scale=1" />\n  <title>${slug}</title>\n</head>\n<body>\n  <main>\n    <h1>${slug}</h1>\n    <p>Workspace ready.</p>\n  </main>\n</body>\n</html>\n`,
      );
    }
  } else {
    const serverPath = path.join(root, "src/server.js");
    const indexPath = path.join(root, "src/index.js");
    if (!fs.existsSync(serverPath) && !fs.existsSync(indexPath)) {
      fs.writeFileSync(
        serverPath,
        `const http = require("node:http");\nconst PORT = Number(process.env.PORT || 4100);\n\nconst server = http.createServer((req, res) => {\n  res.writeHead(200, { "Content-Type": "application/json" });\n  res.end(JSON.stringify({ ok: true, workspace: "${slug}" }));\n});\n\nserver.listen(PORT, "127.0.0.1", () => {\n  console.log("${slug} listening on http://127.0.0.1:" + PORT);\n});\n`,
      );
    }
  }

  const readmePath = path.join(root, "README.md");
  if (!fs.existsSync(readmePath)) {
    fs.writeFileSync(
      readmePath,
      `# ${slug}\n\nIsolated Gyra workspace at \`${publicWorkspacePath(slug)}\`.\n`,
    );
  }

  const all = listVpsProjectsOnDisk();
  return (
    all.find((p) => p.slug === slug) ?? {
      id: `vps-${slug}`,
      name: slug,
      slug,
      rootPath: publicWorkspacePath(slug),
      port: 4100 + all.length,
      status: "running",
      updatedAt: "live",
    }
  );
}

export function listVpsProjectsOnDisk(): VpsProjectSummary[] {
  ensureStarterProject();
  const dirs = fs
    .readdirSync(/*turbopackIgnore: true*/ VPS_WORKSPACES_ROOT, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith("."))
    .map((d) => d.name)
    .sort();

  return dirs.map((slug, idx) => {
    const root = path.join(/*turbopackIgnore: true*/ VPS_WORKSPACES_ROOT, slug);
    const stat = fs.statSync(/*turbopackIgnore: true*/ root);
    return {
      id: `vps-${slug}`,
      name: slug,
      slug,
      rootPath: publicWorkspacePath(slug),
      port: 4100 + (idx % 90),
      status: idx === 0 ? "running" : "idle",
      updatedAt: stat.mtime.toISOString().slice(11, 16),
    };
  });
}

function detectBinaryMediaKind(relPath: string): "image" | "video" | "audio" | "pdf" | null {
  const ext = path.extname(relPath).toLowerCase();
  if ([".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".ico", ".bmp"].includes(ext)) {
    return "image";
  }
  if ([".mp4", ".webm", ".mov", ".m4v", ".ogv"].includes(ext)) {
    return "video";
  }
  if ([".mp3", ".wav", ".ogg", ".m4a", ".aac"].includes(ext)) {
    return "audio";
  }
  if (ext === ".pdf") {
    return "pdf";
  }
  return null;
}

export function readWorkspaceFilesOnDisk(slug: string, maxFiles = 280): Record<string, VirtualFile> {
  const root = resolveProjectRoot(slug);
  if (!fs.existsSync(root)) {
    createVpsProjectOnDisk(slug);
  }

  const result: Record<string, VirtualFile> = {};
  let count = 0;

  const walk = (dir: string) => {
    if (count >= maxFiles) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (count >= maxFiles) break;
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name) || (entry.name.startsWith(".") && entry.name !== ".github" && entry.name !== ".gyra")) continue;
        if (entry.name === "vault.enc.json") continue;
        walk(path.join(dir, entry.name));
      } else if (entry.isFile()) {
        if (entry.name.startsWith(".env") || entry.name === "vault.enc.json") continue;
        const abs = path.join(dir, entry.name);
        const stat = fs.statSync(abs);
        const rel = path.relative(root, abs).replace(/\\/g, "/");
        const mediaKind = detectBinaryMediaKind(rel);
        if (mediaKind) {
          if (stat.size > 100 * 1024 * 1024) continue;
          const kb = (stat.size / 1024).toFixed(1);
          result[rel] = {
            path: rel,
            language: "md",
            content: `[Binary ${mediaKind} asset · ${kb} KB — served via /api/coding/live/raw/${slug}/${rel}]`,
            isBinary: true,
            byteSize: stat.size,
            mediaKind,
          };
          count += 1;
          continue;
        }
        if (stat.size > 480_000) continue;
        try {
          const content = fs.readFileSync(abs, "utf8");
          if (content.includes("\0")) continue;
          result[rel] = {
            path: rel,
            language: detectLanguage(rel),
            content,
            byteSize: stat.size,
          };
          count += 1;
        } catch {
          // skip unreadable binary files
        }
      }
    }
  };

  walk(root);
  return result;
}

export function readWorkspaceFileRange(
  slug: string,
  relPath: string,
  startLine?: number,
  endLine?: number,
): { exists: boolean; path: string; totalLines: number; startLine: number; endLine: number; formatted: string; raw: string } {
  const { abs, rel } = resolveSafeFile(slug, relPath);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    return {
      exists: false,
      path: rel,
      totalLines: 0,
      startLine: 0,
      endLine: 0,
      formatted: "",
      raw: "",
    };
  }
  const raw = fs.readFileSync(abs, "utf8");
  const allLines = raw.split("\n");
  const total = allLines.length;
  const s = Math.max(1, Math.min(total || 1, startLine ?? 1));
  const e = Math.max(s, Math.min(total || 1, endLine ?? Math.min(total, s + 299)));
  const slice = allLines.slice(s - 1, e);
  const width = String(e).length;
  const formatted = slice
    .map((line, i) => `${String(s + i).padStart(width, " ")} | ${line}`)
    .join("\n");
  return {
    exists: true,
    path: rel,
    totalLines: total,
    startLine: s,
    endLine: e,
    formatted,
    raw: slice.join("\n"),
  };
}

export function computeLineStats(before: string | undefined, after: string) {
  if (before === undefined) {
    const afterLines = after ? after.split("\n") : [];
    return { additions: afterLines.length, deletions: 0 };
  }
  const counts = countChanges(before, after);
  return { additions: counts.additions, deletions: counts.deletions };
}

export function writeWorkspaceFileOnDisk(
  slug: string,
  relPath: string,
  content: string,
): { path: string; existed: boolean; additions: number; deletions: number; diff: string } {
  const { abs, rel } = resolveSafeFile(slug, relPath);
  if (path.basename(rel).startsWith(".env")) {
    throw new Error("Use the workspace Secrets manager to modify .env files safely.");
  }
  const existed = fs.existsSync(abs);
  const before = existed ? fs.readFileSync(abs, "utf8") : "";
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, "utf8");
  const stats = existed ? computeLineStats(before, content) : computeLineStats(undefined, content);
  const diff = unifiedDiff(before, content, { path: rel, context: 3 });
  return { path: rel, existed, ...stats, diff };
}

export function editWorkspaceFileOnDisk(
  slug: string,
  relPath: string,
  edits: Array<{ find: string; replace: string; expected_replacements?: number }>,
): { path: string; existed: true; additions: number; deletions: number; diff: string; content: string } {
  const res = multiEditWorkspaceFileOnDisk(
    slug,
    relPath,
    edits.map((e) => ({
      old_text: e.find,
      new_text: e.replace,
      expected_replacements: e.expected_replacements,
    })),
  );
  if (!res.ok) {
    throw new Error(
      `Edit #${res.failedHunkIndex + 1} failed in ${res.path}: ${res.reason}\nNearest context around line ${res.nearestLine}:\n${res.surroundingContext}`,
    );
  }
  return {
    path: res.path,
    existed: true,
    additions: res.additions,
    deletions: res.deletions,
    diff: res.diff,
    content: res.content,
  };
}

export function deleteWorkspaceFileOnDisk(slug: string, relPath: string): void {
  const { abs } = resolveSafeFile(slug, relPath);
  if (fs.existsSync(abs)) {
    fs.rmSync(abs, { recursive: true, force: true });
  }
}

const CONV_WORKSPACES_FILE = path.join(
  VPS_WORKSPACES_ROOT,
  ".gyra-threads",
  "conv-workspaces.json",
);
const PROJECT_OWNERS_FILE = path.join(
  VPS_WORKSPACES_ROOT,
  ".gyra-devpack",
  "project-owners.json",
);

function readProjectOwnersMap(): Record<string, string> {
  try {
    if (!fs.existsSync(PROJECT_OWNERS_FILE)) return {};
    const parsed = JSON.parse(fs.readFileSync(PROJECT_OWNERS_FILE, "utf8")) as Record<
      string,
      string
    >;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeProjectOwnersMap(map: Record<string, string>): void {
  fs.mkdirSync(path.dirname(PROJECT_OWNERS_FILE), { recursive: true });
  fs.writeFileSync(PROJECT_OWNERS_FILE, JSON.stringify(map, null, 2), { mode: 0o600 });
}

export function getUserDefaultProjectSlug(userId: string): string {
  const shortId = userId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8).toLowerCase() || "user";
  return sanitizeProjectSlug(`ws-${shortId}`);
}

export function assignProjectOwner(rawSlug: string, userId: string): void {
  if (!userId) return;
  const slug = sanitizeProjectSlug(rawSlug);
  const map = readProjectOwnersMap();
  if (map[slug] !== userId) {
    map[slug] = userId;
    writeProjectOwnersMap(map);
  }
}

export function canUserAccessProject(userId: string, rawSlug: string): boolean {
  if (!userId) return false;
  const slug = sanitizeProjectSlug(rawSlug);
  const map = readProjectOwnersMap();
  const owner = map[slug];
  if (!owner) {
    const defaultSlug = getUserDefaultProjectSlug(userId);
    if (slug === defaultSlug || !fs.existsSync(resolveProjectRoot(slug))) {
      assignProjectOwner(slug, userId);
      return true;
    }
    return false;
  }
  return owner === userId;
}

export function listUserProjectsOnDisk(userId: string): VpsProjectSummary[] {
  const defaultSlug = getUserDefaultProjectSlug(userId);
  const defaultRoot = resolveProjectRoot(defaultSlug);
  const map = readProjectOwnersMap();
  const hasAnyOwned = Object.entries(map).some(
    ([slug, owner]) => owner === userId && fs.existsSync(resolveProjectRoot(slug)),
  );
  if (!hasAnyOwned && !fs.existsSync(defaultRoot)) {
    createVpsProjectOnDisk(defaultSlug);
    assignProjectOwner(defaultSlug, userId);
  } else if (!map[defaultSlug] && fs.existsSync(defaultRoot)) {
    assignProjectOwner(defaultSlug, userId);
  }
  const updatedOwners = readProjectOwnersMap();
  const all = listVpsProjectsOnDisk();
  return all.filter((p) => updatedOwners[p.slug] === userId);
}

export interface ConversationWorkspaceRecord {
  conversationId: string;
  title?: string;
  projectSlugs: string[];
  activeProjectSlug: string;
  allowCrossWorkspaceAccess?: boolean;
  createdAt: string;
  updatedAt: string;
}

export function sanitizeConversationId(raw?: string | null): string {
  if (!raw) return "";
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9-_:.]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function readConversationWorkspacesMap(): Record<string, ConversationWorkspaceRecord> {
  try {
    if (!fs.existsSync(CONV_WORKSPACES_FILE)) return {};
    const parsed = JSON.parse(fs.readFileSync(CONV_WORKSPACES_FILE, "utf8")) as Record<
      string,
      ConversationWorkspaceRecord
    >;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeConversationWorkspacesMap(map: Record<string, ConversationWorkspaceRecord>): void {
  fs.mkdirSync(path.dirname(CONV_WORKSPACES_FILE), { recursive: true });
  fs.writeFileSync(CONV_WORKSPACES_FILE, JSON.stringify(map, null, 2), { mode: 0o600 });
}

export function getConversationWorkspace(
  rawConversationId?: string | null,
  defaultProjectSlug?: string,
  opts?: { createIfMissing?: boolean },
): ConversationWorkspaceRecord | null {
  const convId = sanitizeConversationId(rawConversationId);
  if (!convId || convId === "all") return null;
  const map = readConversationWorkspacesMap();
  const fallbackSlug = sanitizeProjectSlug(defaultProjectSlug || "gyra-starter");
  const existing = map[convId];
  if (existing) {
    return existing;
  }
  if (opts?.createIfMissing === false) {
    return null;
  }
  const now = new Date().toISOString();
  const created: ConversationWorkspaceRecord = {
    conversationId: convId,
    projectSlugs: [fallbackSlug],
    activeProjectSlug: fallbackSlug,
    allowCrossWorkspaceAccess: false,
    createdAt: now,
    updatedAt: now,
  };
  map[convId] = created;
  writeConversationWorkspacesMap(map);
  return created;
}

export function findProjectOwnerConversation(
  rawProjectSlug: string,
): ConversationWorkspaceRecord | null {
  const slug = sanitizeProjectSlug(rawProjectSlug);
  if (!slug || slug === "gyra-starter") return null;
  const map = readConversationWorkspacesMap();
  return (
    Object.values(map).find(
      (rec) => rec.conversationId !== "all" && rec.projectSlugs.includes(slug),
    ) ?? null
  );
}

export function registerProjectInConversation(
  rawConversationId: string | undefined | null,
  rawProjectSlug: string,
  opts?: { setActive?: boolean; title?: string; allowCrossWorkspaceAccess?: boolean },
): ConversationWorkspaceRecord | null {
  const convId = sanitizeConversationId(rawConversationId);
  const slug = sanitizeProjectSlug(rawProjectSlug);
  if (!convId) return null;
  const map = readConversationWorkspacesMap();
  const now = new Date().toISOString();
  const prev = map[convId];
  const slugs = prev ? Array.from(new Set([...prev.projectSlugs, slug])) : [slug];
  const updated: ConversationWorkspaceRecord = {
    conversationId: convId,
    title: opts?.title ?? prev?.title,
    projectSlugs: slugs,
    activeProjectSlug: opts?.setActive === false && prev?.activeProjectSlug ? prev.activeProjectSlug : slug,
    allowCrossWorkspaceAccess: opts?.allowCrossWorkspaceAccess ?? prev?.allowCrossWorkspaceAccess ?? false,
    createdAt: prev?.createdAt ?? now,
    updatedAt: now,
  };
  map[convId] = updated;
  writeConversationWorkspacesMap(map);
  return updated;
}

export function assertConversationProjectAccess(
  rawConversationId: string | undefined | null,
  rawTargetSlug: string,
  opts?: { allowCrossProject?: boolean; autoAttachIfUnowned?: boolean },
): string {
  const slug = sanitizeProjectSlug(rawTargetSlug);
  const convId = sanitizeConversationId(rawConversationId);
  if (!convId) return slug;

  const map = readConversationWorkspacesMap();
  const current = map[convId];
  if (current?.projectSlugs.includes(slug)) {
    return slug;
  }
  if (opts?.allowCrossProject || current?.allowCrossWorkspaceAccess) {
    registerProjectInConversation(convId, slug, { setActive: false });
    return slug;
  }

  // Shared starter project and uninitialized default UI bootstrap thread ("conv-live-initial") attach cleanly;
  // distinct named conversations enforce strict cross-conversation workspace isolation.
  if (slug !== "gyra-starter" && convId !== "conv-live-initial") {
    const ownerEntry = Object.values(map).find(
      (rec) =>
        rec.conversationId !== convId &&
        rec.conversationId !== "conv-live-initial" &&
        rec.projectSlugs.includes(slug),
    );
    if (ownerEntry) {
      throw new Error(
        `Workspace isolation boundary: project "${slug}" belongs to another conversation workspace (${ownerEntry.conversationId}). Cross-conversation file access is blocked unless explicitly authorized.`,
      );
    }
  }

  if (opts?.autoAttachIfUnowned !== false) {
    registerProjectInConversation(convId, slug, { setActive: false });
  }
  return slug;
}

export function listConversationProjectsOnDisk(
  rawConversationId?: string | null,
  defaultSlug?: string,
): VpsProjectSummary[] {
  const all = listVpsProjectsOnDisk();
  const conv = getConversationWorkspace(rawConversationId, defaultSlug);
  if (!conv) return all;
  const allowed = new Set(conv.projectSlugs);
  const scoped = all.filter((p) => allowed.has(p.slug));
  if (scoped.length > 0) return scoped;
  const fallback = all.find((p) => p.slug === conv.activeProjectSlug) ?? all[0];
  return fallback ? [fallback] : [];
}

export function createWorkspaceDirectoryOnDisk(slug: string, relDirPath: string): string {
  const { abs, rel } = resolveSafeFile(slug, relDirPath);
  fs.mkdirSync(abs, { recursive: true });
  return rel;
}

export function listWorkspaceDirectoriesOnDisk(slug: string, maxDirs = 200): string[] {
  const root = resolveProjectRoot(slug);
  if (!fs.existsSync(root)) return [];
  const dirs: string[] = [];
  const walk = (dir: string) => {
    if (dirs.length >= maxDirs) return;
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (dirs.length >= maxDirs) break;
      if (!entry.isDirectory()) continue;
      if (IGNORED_DIRS.has(entry.name) || (entry.name.startsWith(".") && entry.name !== ".github")) continue;
      const abs = path.join(dir, entry.name);
      const rel = path.relative(root, abs).replace(/\\/g, "/");
      dirs.push(rel);
      walk(abs);
    }
  };
  walk(root);
  return dirs.sort();
}

export function getWorkspaceGitStatusOnDisk(slug: string): Record<string, "M" | "A" | "U" | "D"> {
  const root = resolveProjectRoot(slug);
  if (!fs.existsSync(path.join(root, ".git"))) return {};
  try {
    const out = execFileSync("git", ["status", "--porcelain", "-uall"], {
      cwd: root,
      timeout: 1500,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const statusMap: Record<string, "M" | "A" | "U" | "D"> = {};
    for (const rawLine of out.split(/\r?\n/)) {
      if (rawLine.length < 4) continue;
      const xy = rawLine.slice(0, 2);
      let fileRel = rawLine.slice(3).trim();
      const arrowIdx = fileRel.indexOf(" -> ");
      if (arrowIdx >= 0) fileRel = fileRel.slice(arrowIdx + 4).trim();
      fileRel = fileRel.replace(/^"|"$/g, "").replace(/\\/g, "/");
      if (!fileRel) continue;
      if (xy.includes("?")) statusMap[fileRel] = "U";
      else if (xy.includes("D")) statusMap[fileRel] = "D";
      else if (xy.includes("A")) statusMap[fileRel] = "A";
      else statusMap[fileRel] = "M";
    }
    return statusMap;
  } catch {
    return {};
  }
}

export function renameWorkspaceFileOnDisk(slug: string, oldRel: string, newRel: string): string {
  const src = resolveSafeFile(slug, oldRel);
  const dst = resolveSafeFile(slug, newRel);
  if (!fs.existsSync(src.abs)) throw new Error(`File not found: ${oldRel}`);
  fs.mkdirSync(path.dirname(dst.abs), { recursive: true });
  fs.renameSync(src.abs, dst.abs);
  return dst.rel;
}

/**
 * Builds an isolated child-process environment containing ONLY standard OS tool paths
 * and the project's own .env secrets — NEVER leaking host Gyra API keys or Supabase/Resend secrets.
 */
export function buildSanitizedWorkspaceEnv(
  slug: string,
  extraEnv?: Record<string, string>,
): NodeJS.ProcessEnv {
  const root = resolveProjectRoot(slug);
  const projectEnv = decryptWorkspaceSecretsMap(slug);

  return {
    PATH: process.env.PATH || "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
    LANG: process.env.LANG || "C.UTF-8",
    TERM: "xterm-256color",
    HOME: root,
    TMPDIR: "/tmp",
    NODE_ENV: "development",
    CI: "1",
    FORCE_COLOR: "0",
    NPM_CONFIG_UPDATE_NOTIFIER: "false",
    NPM_CONFIG_FUND: "false",
    NPM_CONFIG_AUDIT: "false",
    ...projectEnv,
    ...(extraEnv ?? {}),
  };
}

export function sanitizeOutputPaths(text: string, slug: string): string {
  if (!text) return "";
  const realRoot = resolveProjectRoot(slug);
  const pathCleaned = text
    .split(realRoot)
    .join(publicWorkspacePath(slug))
    .split(VPS_WORKSPACES_ROOT)
    .join("/workspace");
  return scrubWorkspaceSecretValues(pathCleaned, slug);
}

export async function runVpsShellCommand(
  slug: string,
  command: string,
  opts?: {
    timeoutMs?: number;
    abortSignal?: AbortSignal;
    onChunk?: (stream: "stdout" | "stderr", chunk: string) => void;
    extraEnv?: Record<string, string>;
  },
): Promise<{ stdout: string; stderr: string; exitCode: number; durationMs: number; timedOut?: boolean }> {
  const root = resolveProjectRoot(slug);
  fs.mkdirSync(root, { recursive: true });

  const trimmed = command.trim();
  const risk = classifyCommandRisk(trimmed, "autonomous");
  if (risk.blocked) {
    return {
      stdout: "",
      stderr: risk.reason || "Blocked restricted command.",
      exitCode: 126,
      durationMs: 0,
    };
  }

  const timeoutMs = Math.min(Math.max(opts?.timeoutMs ?? 45_000, 1_000), 180_000);
  const started = Date.now();
  const childEnv = buildSanitizedWorkspaceEnv(slug, opts?.extraEnv);

  // If streaming chunks or abortSignal requested, use process-group spawn
  if (opts?.onChunk || opts?.abortSignal) {
    return new Promise((resolve) => {
      let stdout = "";
      let stderr = "";
      let settled = false;
      let timedOut = false;

      const child = spawn("bash", ["-c", trimmed], {
        cwd: root,
        env: childEnv,
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
      });

      const killTree = (sig: NodeJS.Signals = "SIGTERM") => {
        if (!child.pid) return;
        try {
          process.kill(-child.pid, sig);
        } catch {
          try {
            child.kill(sig);
          } catch {
            // already exited
          }
        }
      };

      const finish = (exitCode: number) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (opts.abortSignal) opts.abortSignal.removeEventListener("abort", onAbort);
        resolve({
          stdout: sanitizeOutputPaths(stdout.slice(0, 48_000), slug),
          stderr: sanitizeOutputPaths(stderr.slice(0, 24_000), slug),
          exitCode,
          durationMs: Date.now() - started,
          timedOut,
        });
      };

      const onAbort = () => {
        stderr += "\n[Interrupted by operator]";
        killTree("SIGTERM");
        setTimeout(() => killTree("SIGKILL"), 800);
        finish(130);
      };

      if (opts.abortSignal) {
        if (opts.abortSignal.aborted) {
          onAbort();
          return;
        }
        opts.abortSignal.addEventListener("abort", onAbort, { once: true });
      }

      const timer = setTimeout(() => {
        timedOut = true;
        stderr += `\n[Command timed out after ${Math.round(timeoutMs / 1000)}s]`;
        killTree("SIGTERM");
        setTimeout(() => killTree("SIGKILL"), 800);
      }, timeoutMs);

      child.stdout?.on("data", (buf: Buffer) => {
        const chunk = sanitizeOutputPaths(buf.toString("utf8"), slug);
        if (stdout.length < 48_000) stdout += chunk;
        opts.onChunk?.("stdout", chunk);
      });

      child.stderr?.on("data", (buf: Buffer) => {
        const chunk = sanitizeOutputPaths(buf.toString("utf8"), slug);
        if (stderr.length < 24_000) stderr += chunk;
        opts.onChunk?.("stderr", chunk);
      });

      child.on("error", (err) => {
        stderr += `\n${err.message}`;
        finish(1);
      });

      child.on("close", (code) => {
        finish(timedOut ? 124 : typeof code === "number" ? code : 0);
      });
    });
  }

  try {
    const { stdout, stderr } = await execAsync(trimmed, {
      cwd: root,
      timeout: timeoutMs,
      maxBuffer: 1_024_000,
      env: childEnv,
    });
    return {
      stdout: sanitizeOutputPaths((stdout || "").slice(0, 48_000), slug),
      stderr: sanitizeOutputPaths((stderr || "").slice(0, 24_000), slug),
      exitCode: 0,
      durationMs: Date.now() - started,
    };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; code?: number; killed?: boolean; message?: string };
    return {
      stdout: sanitizeOutputPaths((e.stdout || "").slice(0, 48_000), slug),
      stderr: sanitizeOutputPaths((e.stderr || e.message || "Command failed").slice(0, 24_000), slug),
      exitCode: e.killed ? 124 : typeof e.code === "number" ? e.code : 1,
      durationMs: Date.now() - started,
      timedOut: Boolean(e.killed),
    };
  }
}

export type LiveProviderId =
  | "gyra"
  | "openrouter"
  | "groq"
  | "openai"
  | "deepseek"
  | "anthropic"
  | "gemini"
  | "custom";

export function detectLiveLlmStatus(): {
  configured: boolean;
  provider: LiveProviderId | null;
  model: string | null;
  publicLabel: string;
} {
  if (process.env.GYRA_AI_API_KEY) {
    return {
      configured: true,
      provider: "gyra",
      model: "gyra-max",
      publicLabel: "Gyra Max",
    };
  }
  if (process.env.GYRA_API_KEY) {
    return {
      configured: true,
      provider: "gyra",
      model: process.env.GYRA_CODING_MODEL || "gyra-1.0",
      publicLabel: "Gyra 1.0",
    };
  }
  if (process.env.OPENROUTER_API_KEY) {
    return {
      configured: true,
      provider: "openrouter",
      model: process.env.CODING_MODEL || "anthropic/claude-3.5-sonnet",
      publicLabel: "Gyra Max",
    };
  }
  if (process.env.ANTHROPIC_API_KEY) {
    return {
      configured: true,
      provider: "anthropic",
      model: process.env.CODING_MODEL || "claude-sonnet-4-20250514",
      publicLabel: "Gyra Max",
    };
  }
  if (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY) {
    return {
      configured: true,
      provider: "gemini",
      model: process.env.CODING_MODEL || "gemini-2.5-flash",
      publicLabel: "Gyra Pro",
    };
  }
  if (process.env.GROQ_API_KEY) {
    return {
      configured: true,
      provider: "groq",
      model: process.env.CODING_MODEL || "llama-3.3-70b-versatile",
      publicLabel: "Gyra 1.0",
    };
  }
  if (process.env.OPENAI_API_KEY) {
    return {
      configured: true,
      provider: "openai",
      model: process.env.CODING_MODEL || "gpt-4o",
      publicLabel: "Gyra Pro",
    };
  }
  if (process.env.DEEPSEEK_API_KEY) {
    return {
      configured: true,
      provider: "deepseek",
      model: process.env.CODING_MODEL || "deepseek-chat",
      publicLabel: "Gyra Reasoner",
    };
  }
  return { configured: false, provider: null, model: null, publicLabel: "Unconfigured" };
}
