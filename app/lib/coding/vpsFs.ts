import { exec, execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { VirtualFile, VpsProjectSummary } from "@/src/lib/demoTypes";
import { classifyCommandRisk } from "./approvals";
import { countChanges, unifiedDiff } from "./diff";
import { multiEditWorkspaceFileOnDisk } from "./fuzzyPatch";
import {
  applyChildMemoryCapEnv,
  assertWorkspaceDiskQuota,
  RESOURCE_LIMITS,
  wrapCommandWithResourceLimits,
} from "./resourceGuard";
import { decryptWorkspaceSecretsMap, scrubWorkspaceSecretValues } from "./secretsVault";
import { isProtectedSecretFilePath, redactSecretsInText } from "./secretScanner";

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

export type VpsProjectTemplate =
  | "web_app"
  | "api_service"
  | "crawler_bot"
  | "blank"
  | "python_service"
  | "fullstack_monorepo";

export function createVpsProjectOnDisk(rawSlug: string, template?: VpsProjectTemplate): VpsProjectSummary {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  fs.mkdirSync(root, { recursive: true });

  if (template === "blank") {
    const readmePath = path.join(root, "README.md");
    if (!fs.existsSync(readmePath)) {
      fs.writeFileSync(
        readmePath,
        `# ${slug}\n\nIsolated Vinsin workspace at \`${publicWorkspacePath(slug)}\`.\n`,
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

  if (template === "python_service") {
    fs.mkdirSync(path.join(root, "app"), { recursive: true });
    const reqPath = path.join(root, "requirements.txt");
    if (!fs.existsSync(reqPath)) {
      fs.writeFileSync(reqPath, "fastapi\nuvicorn\n");
    }
    const mainPy = path.join(root, "main.py");
    if (!fs.existsSync(mainPy)) {
      fs.writeFileSync(
        mainPy,
        `from http.server import HTTPServer, BaseHTTPRequestHandler\nimport json\nimport os\n\n\nclass Handler(BaseHTTPRequestHandler):\n    def do_GET(self):\n        body = json.dumps({"ok": True, "workspace": "${slug}"}).encode("utf-8")\n        self.send_response(200)\n        self.send_header("Content-Type", "application/json")\n        self.send_header("Content-Length", str(len(body)))\n        self.end_headers()\n        self.wfile.write(body)\n\n\nif __name__ == "__main__":\n    port = int(os.environ.get("PORT", "4100"))\n    HTTPServer(("127.0.0.1", port), Handler).serve_forever()\n`,
      );
    }
  } else if (template === "fullstack_monorepo") {
    fs.mkdirSync(path.join(root, "frontend"), { recursive: true });
    fs.mkdirSync(path.join(root, "backend/src"), { recursive: true });
    const feHtml = path.join(root, "frontend/index.html");
    if (!fs.existsSync(feHtml)) {
      fs.writeFileSync(
        feHtml,
        `<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="utf-8" />\n  <meta name="viewport" content="width=device-width, initial-scale=1" />\n  <title>${slug}</title>\n</head>\n<body>\n  <main><h1>${slug}</h1><p>Frontend workspace ready.</p></main>\n</body>\n</html>\n`,
      );
    }
    const bePkg = path.join(root, "backend/package.json");
    if (!fs.existsSync(bePkg)) {
      fs.writeFileSync(
        bePkg,
        JSON.stringify(
          {
            name: `${slug}-backend`,
            version: "0.1.0",
            private: true,
            scripts: { dev: "node src/server.js", test: "node --test" },
          },
          null,
          2,
        ) + "\n",
      );
    }
    const beSrv = path.join(root, "backend/src/server.js");
    if (!fs.existsSync(beSrv)) {
      fs.writeFileSync(
        beSrv,
        `const http = require("node:http");\nconst PORT = Number(process.env.PORT || 4100);\nhttp.createServer((req, res) => {\n  res.writeHead(200, { "Content-Type": "application/json" });\n  res.end(JSON.stringify({ ok: true, service: "${slug}-backend" }));\n}).listen(PORT, "127.0.0.1");\n`,
      );
    }
  } else {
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
  }

  const readmePath = path.join(root, "README.md");
  if (!fs.existsSync(readmePath)) {
    fs.writeFileSync(
      readmePath,
      `# ${slug}\n\nIsolated Vinsin workspace at \`${publicWorkspacePath(slug)}\`.\n`,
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
  const addedBytes = Math.max(0, Buffer.byteLength(content, "utf8") - Buffer.byteLength(before, "utf8"));
  if (addedBytes > 0) {
    const diskCheck = assertWorkspaceDiskQuota(resolveProjectRoot(slug), addedBytes);
    if (!diskCheck.ok) {
      throw new Error(diskCheck.error);
    }
  }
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
  const { abs, rel } = resolveSafeFile(slug, relPath);
  if (isProtectedSecretFilePath(rel)) {
    throw new Error(`Deleting protected secret/vault file "${rel}" is blocked. Manage secrets via the Secrets Vault.`);
  }
  if (fs.existsSync(abs)) {
    fs.rmSync(abs, { recursive: true, force: true });
  }
}

/**
 * Copies any text or binary file (images, videos, audio, PDFs, fonts, etc.) or directory
 * cleanly inside the sandbox (or from another permitted project inside the same workspace).
 */
export function copyWorkspaceFileOnDisk(
  targetSlug: string,
  fromRelPath: string,
  toRelPath: string,
  sourceSlug?: string,
): { from: string; to: string; fromProject: string; toProject: string; byteSize: number; isDirectory: boolean } {
  const srcSlug = sourceSlug ? sanitizeProjectSlug(sourceSlug) : sanitizeProjectSlug(targetSlug);
  const dstSlug = sanitizeProjectSlug(targetSlug);
  const src = resolveSafeFile(srcSlug, fromRelPath);
  const dst = resolveSafeFile(dstSlug, toRelPath);

  if (path.basename(src.rel).startsWith(".env") || path.basename(src.rel) === "vault.enc.json") {
    throw new Error("Copying secret/env files directly is blocked.");
  }
  if (path.basename(dst.rel).startsWith(".env") || path.basename(dst.rel) === "vault.enc.json") {
    throw new Error("Writing secret/env files directly is blocked.");
  }
  if (!fs.existsSync(src.abs)) {
    throw new Error(`Source path not found: /workspace/${srcSlug}/${src.rel}`);
  }
  const stat = fs.statSync(src.abs);
  fs.mkdirSync(path.dirname(dst.abs), { recursive: true });
  if (stat.isDirectory()) {
    fs.cpSync(src.abs, dst.abs, { recursive: true, force: true });
    return {
      from: src.rel,
      to: dst.rel,
      fromProject: srcSlug,
      toProject: dstSlug,
      byteSize: 0,
      isDirectory: true,
    };
  }
  fs.copyFileSync(src.abs, dst.abs);
  return {
    from: src.rel,
    to: dst.rel,
    fromProject: srcSlug,
    toProject: dstSlug,
    byteSize: stat.size,
    isDirectory: false,
  };
}

/**
 * Restores workspace files to an exact pre-turn snapshot so reversing a prompt
 * leaves the sandbox on disk exactly as if that turn was never executed.
 */
export function restoreWorkspaceSnapshotOnDisk(
  rawSlug: string,
  snapshotFiles: Record<string, string>,
  existingPaths?: string[],
): { restoredCount: number; deletedCount: number } {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  if (!fs.existsSync(root)) {
    return { restoredCount: 0, deletedCount: 0 };
  }

  let restoredCount = 0;
  let deletedCount = 0;

  // 1. Restore every text file present in snapshotFiles
  for (const [relPath, content] of Object.entries(snapshotFiles || {})) {
    if (typeof content !== "string") continue;
    const cleanRel = relPath.replace(/^\/+/, "");
    if (!cleanRel) continue;
    const base = path.basename(cleanRel);
    if (base.startsWith(".env") || base === "vault.enc.json") continue;
    try {
      const { abs } = resolveSafeFile(slug, cleanRel);
      const current = fs.existsSync(abs) && fs.statSync(abs).isFile()
        ? fs.readFileSync(abs, "utf8")
        : null;
      if (current !== content) {
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, content, "utf8");
        restoredCount += 1;
      }
    } catch {
      // skip invalid path safely
    }
  }

  // 2. Delete any files created after the pre-turn snapshot was taken
  if (Array.isArray(existingPaths)) {
    const allowedSet = new Set<string>([
      ...existingPaths.map((p) => p.replace(/^\/+/, "")),
      ...Object.keys(snapshotFiles || {}).map((p) => p.replace(/^\/+/, "")),
    ]);

    const pruneWalk = (dir: string) => {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory()) {
          if (IGNORED_DIRS.has(entry.name) || entry.name.startsWith(".")) continue;
          const sub = path.join(dir, entry.name);
          pruneWalk(sub);
          try {
            if (fs.readdirSync(sub).length === 0) {
              fs.rmdirSync(sub);
            }
          } catch {
            // ignore non-empty dir
          }
        } else if (entry.isFile()) {
          if (entry.name.startsWith(".env") || entry.name === "vault.enc.json") continue;
          const abs = path.join(dir, entry.name);
          const rel = path.relative(root, abs).replace(/\\/g, "/");
          if (!allowedSet.has(rel)) {
            try {
              fs.unlinkSync(abs);
              deletedCount += 1;
            } catch {
              // ignore unlink error
            }
          }
        }
      }
    };

    pruneWalk(root);
  }

  return { restoredCount, deletedCount };
}

export interface SandboxAssetEntry {
  path: string;
  folder: string;
  name: string;
  ext: string;
  kind: "image" | "svg" | "video" | "audio" | "pdf" | "font" | "archive" | "data" | "code";
  byteSize: number;
  width?: number;
  height?: number;
  rawUrl: string;
  publicHref?: string;
}

function probeImageDimensionsFast(absPath: string, ext: string): { width: number; height: number } | null {
  try {
    if (ext === ".svg") {
      const head = fs.readFileSync(absPath, "utf8").slice(0, 2048);
      const vb = /viewBox=["'][\d.\-]+\s+[\d.\-]+\s+([\d.]+)\s+([\d.]+)["']/i.exec(head);
      if (vb) {
        const w = Math.round(Number(vb[1]));
        const h = Math.round(Number(vb[2]));
        if (w > 0 && h > 0) return { width: w, height: h };
      }
      const wm = /\bwidth=["']([\d.]+)/i.exec(head);
      const hm = /\bheight=["']([\d.]+)/i.exec(head);
      if (wm && hm) {
        const w = Math.round(Number(wm[1]));
        const h = Math.round(Number(hm[1]));
        if (w > 0 && h > 0) return { width: w, height: h };
      }
      return null;
    }

    const fd = fs.openSync(absPath, "r");
    const buf = Buffer.alloc(65536);
    const bytesRead = fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    if (bytesRead < 24) return null;

    // PNG: signature 89 50 4E 47, IHDR width/height at offset 16..23
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    // GIF: GIF87a / GIF89a, little-endian u16 at offset 6..9
    if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) {
      return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    }
    // WEBP: RIFF....WEBP
    if (buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
      const chunk = buf.toString("ascii", 12, 16);
      if (chunk === "VP8X" && bytesRead >= 30) {
        const w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
        const h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
        return { width: w, height: h };
      }
      if (chunk === "VP8 " && bytesRead >= 30) {
        const w = buf.readUInt16LE(26) & 0x3fff;
        const h = buf.readUInt16LE(28) & 0x3fff;
        return { width: w, height: h };
      }
      if (chunk === "VP8L" && bytesRead >= 25) {
        const bits = buf.readUInt32LE(21);
        return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
      }
    }
    // JPEG: scan SOF0/SOF1/SOF2 markers (FF C0 / FF C1 / FF C2)
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      let offset = 2;
      while (offset + 8 < bytesRead) {
        if (buf[offset] !== 0xff) {
          offset += 1;
          continue;
        }
        const marker = buf[offset + 1];
        if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
          const h = buf.readUInt16BE(offset + 5);
          const w = buf.readUInt16BE(offset + 7);
          if (w > 0 && h > 0) return { width: w, height: h };
          break;
        }
        if (marker === 0xd9 || marker === 0xda) break;
        const segLen = buf.readUInt16BE(offset + 2);
        if (segLen < 2) break;
        offset += 2 + segLen;
      }
    }
  } catch {
    // ignore probe errors
  }
  return null;
}

function classifySandboxAssetKind(relPath: string): SandboxAssetEntry["kind"] {
  const ext = path.extname(relPath).toLowerCase();
  if (ext === ".svg") return "svg";
  if ([".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".ico", ".bmp", ".tiff"].includes(ext)) return "image";
  if ([".mp4", ".webm", ".mov", ".m4v", ".ogv", ".mkv", ".avi"].includes(ext)) return "video";
  if ([".mp3", ".wav", ".ogg", ".m4a", ".aac", ".flac"].includes(ext)) return "audio";
  if (ext === ".pdf") return "pdf";
  if ([".woff", ".woff2", ".ttf", ".otf", ".eot"].includes(ext)) return "font";
  if ([".zip", ".tar", ".gz", ".7z"].includes(ext)) return "archive";
  if ([".csv", ".tsv", ".sqlite", ".db", ".parquet", ".xlsx", ".json", ".xml"].includes(ext)) return "data";
  return "code";
}

/**
 * Full high-capacity sandbox asset scanner (up to 2,000 files) so the AI can discover,
 * inspect, and use EVERY image, video, audio, font, SVG, upload, or data file in the sandbox
 * — even when folders contain dozens or hundreds of media assets.
 */
export function listSandboxAssetsOnDisk(
  rawSlug: string,
  opts?: { folder?: string; kind?: string; maxAssets?: number; mediaOnly?: boolean },
): {
  slug: string;
  totalScanned: number;
  assets: SandboxAssetEntry[];
  folderSummary: Record<string, Record<string, number>>;
} {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  if (!fs.existsSync(root)) {
    return { slug, totalScanned: 0, assets: [], folderSummary: {} };
  }

  const maxAssets = Math.max(20, Math.min(2000, opts?.maxAssets ?? 600));
  const folderFilter = (opts?.folder ?? "").replace(/^\/+|\/+$/g, "");
  const kindFilter = (opts?.kind ?? "").trim().toLowerCase();
  const mediaKinds = new Set(["image", "svg", "video", "audio", "pdf", "font", "archive"]);

  const assets: SandboxAssetEntry[] = [];
  const folderSummary: Record<string, Record<string, number>> = {};
  let totalScanned = 0;

  const walk = (dir: string) => {
    if (totalScanned >= 2500) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (totalScanned >= 2500) break;
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name) || (entry.name.startsWith(".") && entry.name !== ".gyra")) continue;
        walk(path.join(dir, entry.name));
      } else if (entry.isFile()) {
        if (entry.name.startsWith(".env") || entry.name === "vault.enc.json") continue;
        const abs = path.join(dir, entry.name);
        const rel = path.relative(root, abs).replace(/\\/g, "/");
        if (folderFilter && !rel.startsWith(`${folderFilter}/`) && rel !== folderFilter) continue;

        const kind = classifySandboxAssetKind(rel);
        totalScanned += 1;

        const folder = path.posix.dirname(rel) === "." ? "(root)" : path.posix.dirname(rel);
        folderSummary[folder] = folderSummary[folder] ?? {};
        folderSummary[folder][kind] = (folderSummary[folder][kind] ?? 0) + 1;

        if (opts?.mediaOnly && !mediaKinds.has(kind)) continue;
        if (kindFilter && kindFilter !== "all" && kind !== kindFilter) continue;
        if (assets.length >= maxAssets) continue;

        let byteSize = 0;
        try {
          byteSize = fs.statSync(abs).size;
        } catch {
          byteSize = 0;
        }
        const ext = path.extname(rel).toLowerCase();
        const dims = kind === "image" || kind === "svg" ? probeImageDimensionsFast(abs, ext) : null;
        const encodedRel = rel
          .split("/")
          .map((seg) => encodeURIComponent(seg))
          .join("/");

        assets.push({
          path: rel,
          folder,
          name: entry.name,
          ext,
          kind,
          byteSize,
          width: dims?.width,
          height: dims?.height,
          rawUrl: `/api/coding/live/raw/${encodeURIComponent(slug)}/${encodedRel}`,
          publicHref: rel.startsWith("public/") ? `/${rel.slice("public/".length)}` : undefined,
        });
      }
    }
  };

  walk(root);
  assets.sort((a, b) => a.path.localeCompare(b.path));
  return { slug, totalScanned, assets, folderSummary };
}

export function formatSandboxAssetBriefing(rawSlug: string): string {
  const { assets, folderSummary } = listSandboxAssetsOnDisk(rawSlug, {
    mediaOnly: true,
    maxAssets: 40,
  });
  if (assets.length === 0) return "";
  const folderLines = Object.entries(folderSummary)
    .map(([folder, counts]) => {
      const mediaCounts = Object.entries(counts)
        .filter(([k]) => ["image", "svg", "video", "audio", "pdf", "font", "archive"].includes(k))
        .map(([k, n]) => `${n} ${k}${n === 1 ? "" : "s"}`);
      return mediaCounts.length > 0 ? `${folder}/ (${mediaCounts.join(", ")})` : null;
    })
    .filter(Boolean)
    .slice(0, 8);
  const sampleLines = assets.slice(0, 14).map((a) => {
    const dim = a.width && a.height ? ` ${a.width}x${a.height}` : "";
    const kb = (a.byteSize / 1024).toFixed(1);
    return `  - ${a.path} [${a.kind}${dim}, ${kb} KB] -> raw: ${a.rawUrl}${a.publicHref ? ` | web: ${a.publicHref}` : ""}`;
  });
  return [
    `SANDBOX MEDIA & ASSET INVENTORY (${assets.length}${assets.length >= 40 ? "+" : ""} media files across ${folderLines.join(", ") || "workspace"}):`,
    ...sampleLines,
    `You have FULL sandbox flexibility: use list_sandbox_assets({folder?, kind?}) to enumerate ALL assets (even 100+ images), copy_file({from, to, fromProject?}) or move_file({from, to}) to place any asset into public/ or assets/, and run_command (ffmpeg/node/python) to process or wire them directly.`,
  ].join("\n");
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

function writeJsonAtomic(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, filePath);
}

function writeProjectOwnersMap(map: Record<string, string>): void {
  writeJsonAtomic(PROJECT_OWNERS_FILE, map);
}

export function getProjectOwner(rawSlug: string): string | null {
  const slug = sanitizeProjectSlug(rawSlug);
  const map = readProjectOwnersMap();
  return map[slug] || null;
}

export function isProjectOwnedByOtherUser(userId: string | undefined, rawSlug: string): boolean {
  if (!userId) return false;
  const owner = getProjectOwner(rawSlug);
  return Boolean(owner && owner !== userId);
}

export function getUserDefaultProjectSlug(userId: string): string {
  const shortId = userId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8).toLowerCase() || "user";
  return sanitizeProjectSlug(`ws-${shortId}`);
}

export function assignProjectOwner(rawSlug: string, userId: string): void {
  if (!userId) return;
  const slug = sanitizeProjectSlug(rawSlug);
  const map = readProjectOwnersMap();
  // Never silently overwrite ownership belonging to a different user
  if (map[slug] && map[slug] !== userId) {
    throw new Error(`Project "${slug}" is owned by another user.`);
  }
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
  ownerUserId?: string;
  sandboxId?: string;
  environmentMode?: "sandbox" | "vps";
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
  writeJsonAtomic(CONV_WORKSPACES_FILE, map);
}

/**
 * Provisions a dedicated, strictly isolated sandbox directory for a conversation,
 * or resumes the conversation's existing bound sandbox without creating a duplicate.
 * Never attaches another conversation's sandbox or files unless explicitly imported.
 */
export function provisionConversationSandbox(opts: {
  conversationId: string;
  userId?: string;
  title?: string;
  environmentMode?: "sandbox" | "vps";
  importFromSlug?: string;
}): {
  record: ConversationWorkspaceRecord;
  project: VpsProjectSummary;
  created: boolean;
  recovered: boolean;
} {
  const convId = sanitizeConversationId(opts.conversationId);
  if (!convId || convId === "all") {
    throw new Error("A valid conversationId is required to provision a sandbox.");
  }
  const map = readConversationWorkspacesMap();
  const existing = map[convId];

  // Enforce multi-user boundary if conversation already belongs to another user
  if (existing && opts.userId && existing.ownerUserId && existing.ownerUserId !== opts.userId) {
    throw new Error(
      `Conversation isolation boundary: conversation "${convId}" belongs to another user.`,
    );
  }

  if (existing && existing.activeProjectSlug) {
    const existingRoot = resolveProjectRoot(existing.activeProjectSlug);
    const existedOnDisk = fs.existsSync(existingRoot);
    let recovered = false;
    if (!existedOnDisk) {
      fs.mkdirSync(existingRoot, { recursive: true });
      recovered = true;
    }
    if (opts.userId) {
      if (!existing.ownerUserId) {
        existing.ownerUserId = opts.userId;
      }
      if (!isProjectOwnedByOtherUser(opts.userId, existing.activeProjectSlug)) {
        assignProjectOwner(existing.activeProjectSlug, opts.userId);
      }
    }
    if (opts.environmentMode) {
      existing.environmentMode = opts.environmentMode;
    }
    if (opts.title && !existing.title) {
      existing.title = opts.title;
    }
    existing.updatedAt = new Date().toISOString();
    map[convId] = existing;
    writeConversationWorkspacesMap(map);

    const all = listVpsProjectsOnDisk();
    const proj: VpsProjectSummary =
      all.find((p) => p.slug === existing.activeProjectSlug) ?? {
        id: `vps-${existing.activeProjectSlug}`,
        slug: existing.activeProjectSlug,
        name: existing.activeProjectSlug,
        rootPath: existingRoot,
        port: 0,
        status: "idle",
        updatedAt: existing.updatedAt,
      };
    return { record: existing, project: proj, created: false, recovered };
  }

  // Generate a guaranteed-unique isolated sandbox slug for this conversation
  const convHash = crypto.createHash("sha256").update(convId).digest("hex").slice(0, 8);
  let candidateSlug = sanitizeProjectSlug(`sbx-${convHash}`);
  let suffix = 1;
  while (
    fs.existsSync(resolveProjectRoot(candidateSlug)) ||
    Boolean(getProjectOwner(candidateSlug))
  ) {
    candidateSlug = sanitizeProjectSlug(`sbx-${convHash}-${suffix}`);
    suffix += 1;
  }

  const sandboxRoot = resolveProjectRoot(candidateSlug);
  fs.mkdirSync(sandboxRoot, { recursive: true });

  // Optional explicit project import (only when authorized by caller)
  if (opts.importFromSlug) {
    const srcSlug = sanitizeProjectSlug(opts.importFromSlug);
    const srcRoot = resolveProjectRoot(srcSlug);
    if (opts.userId && !canUserAccessProject(opts.userId, srcSlug)) {
      throw new Error(`Access denied: cannot import project "${srcSlug}".`);
    }
    if (fs.existsSync(srcRoot)) {
      const copyFiltered = (srcDir: string, dstDir: string) => {
        fs.mkdirSync(dstDir, { recursive: true });
        for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
          if (entry.name === ".git" || entry.name === "node_modules" || entry.name === ".gyra") {
            continue;
          }
          const sPath = path.join(srcDir, entry.name);
          const dPath = path.join(dstDir, entry.name);
          if (entry.isDirectory()) {
            copyFiltered(sPath, dPath);
          } else if (entry.isFile()) {
            fs.copyFileSync(sPath, dPath);
          }
        }
      };
      copyFiltered(srcRoot, sandboxRoot);
    }
  }

  if (opts.userId) {
    assignProjectOwner(candidateSlug, opts.userId);
  }

  const now = new Date().toISOString();
  const record: ConversationWorkspaceRecord = {
    conversationId: convId,
    ownerUserId: opts.userId,
    sandboxId: candidateSlug,
    environmentMode: opts.environmentMode ?? "sandbox",
    title: opts.title,
    projectSlugs: [candidateSlug],
    activeProjectSlug: candidateSlug,
    allowCrossWorkspaceAccess: false,
    createdAt: now,
    updatedAt: now,
  };
  map[convId] = record;
  writeConversationWorkspacesMap(map);

  const all = listVpsProjectsOnDisk();
  const project: VpsProjectSummary =
    all.find((p) => p.slug === candidateSlug) ?? {
      id: `vps-${candidateSlug}`,
      slug: candidateSlug,
      name: candidateSlug,
      rootPath: sandboxRoot,
      port: 0,
      status: "idle",
      updatedAt: now,
    };

  return { record, project, created: true, recovered: false };
}

/**
 * Duplicates a file or nested folder safely inside a project sandbox.
 */
export function duplicateVpsPath(
  slug: string,
  sourcePath: string,
  explicitDestPath?: string,
): { createdPaths: string[]; destPath: string; isDirectory: boolean } {
  const cleanSrc = sourcePath.replace(/^\/+/, "").trim();
  if (!cleanSrc) throw new Error("Source path is required.");
  const absSrc = resolveSafeFile(slug, cleanSrc).abs;
  if (!fs.existsSync(absSrc)) {
    throw new Error(`Path "${cleanSrc}" does not exist.`);
  }
  const stat = fs.statSync(absSrc);
  const isDir = stat.isDirectory();

  let destRel = (explicitDestPath || "").replace(/^\/+/, "").trim();
  if (!destRel) {
    const dir = path.posix.dirname(cleanSrc);
    const base = path.posix.basename(cleanSrc);
    const ext = isDir ? "" : path.posix.extname(base);
    const stem = ext ? base.slice(0, -ext.length) : base;
    let idx = 1;
    do {
      const candidateName = idx === 1 ? `${stem}-copy${ext}` : `${stem}-copy-${idx}${ext}`;
      destRel = dir === "." ? candidateName : `${dir}/${candidateName}`;
      idx += 1;
    } while (fs.existsSync(resolveSafeFile(slug, destRel).abs) && idx < 200);
  }

  const absDest = resolveSafeFile(slug, destRel).abs;
  if (absDest === absSrc || (isDir && absDest.startsWith(absSrc + path.sep))) {
    throw new Error("Cannot duplicate a folder into itself.");
  }

  const createdPaths: string[] = [];
  if (isDir) {
    const copyTree = (s: string, d: string, relBase: string) => {
      fs.mkdirSync(d, { recursive: true });
      for (const entry of fs.readdirSync(s, { withFileTypes: true })) {
        if (entry.name === ".git" || entry.name === "node_modules") continue;
        const sChild = path.join(s, entry.name);
        const dChild = path.join(d, entry.name);
        const rChild = `${relBase}/${entry.name}`;
        if (entry.isDirectory()) {
          copyTree(sChild, dChild, rChild);
        } else if (entry.isFile()) {
          fs.copyFileSync(sChild, dChild);
          createdPaths.push(rChild);
        }
      }
    };
    copyTree(absSrc, absDest, destRel);
  } else {
    fs.mkdirSync(path.dirname(absDest), { recursive: true });
    fs.copyFileSync(absSrc, absDest);
    createdPaths.push(destRel);
  }

  return { createdPaths, destPath: destRel, isDirectory: isDir };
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
  if (isProtectedSecretFilePath(src.rel) || isProtectedSecretFilePath(dst.rel)) {
    throw new Error("Renaming or overwriting protected secret/vault files is blocked.");
  }
  if (!fs.existsSync(src.abs)) throw new Error(`File not found: ${oldRel}`);
  fs.mkdirSync(path.dirname(dst.abs), { recursive: true });
  fs.renameSync(src.abs, dst.abs);
  return dst.rel;
}

/**
 * Builds an isolated child-process environment containing ONLY standard OS tool paths
 * and the project's own .env secrets — NEVER leaking host Vinsin API keys or Supabase/Resend secrets.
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
  return redactSecretsInText(scrubWorkspaceSecretValues(pathCleaned, slug));
}

function escapeForBashDoubleQuotes(p: string): string {
  return p.replace(/(["\\$`])/g, "\\$1");
}

/**
 * Rewrites virtual display paths (`/workspace/<slug>` or `/workspace`) inside shell commands
 * to the real isolated project directory on disk so commands like `cd /workspace/bailey && ls`
 * succeed seamlessly while stdout/stderr remains scrubbed back to `/workspace/<slug>`.
 */
export function resolveVirtualWorkspacePathsInCommand(
  command: string,
  slug: string,
  realProjectRoot: string,
): string {
  const safeSlug = sanitizeProjectSlug(slug);
  const escapedSlug = safeSlug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const quotedRoot = `"${escapeForBashDoubleQuotes(realProjectRoot)}"`;

  // 1. Replace ONLY the active authorized `/workspace/<active-slug>` (strict isolation: NEVER rewrite other slugs!)
  let rewritten = command.replace(
    new RegExp(`/workspace/${escapedSlug}(?=/|\\s|["';&|)]|$)`, "g"),
    realProjectRoot,
  );

  // 2. Replace bare `/workspace` (not followed by a slash or word char) with active project root
  rewritten = rewritten.replace(/\/workspace(?=\s|["';&|)]|$)/g, quotedRoot);
  return rewritten;
}

export async function runVpsShellCommand(
  slug: string,
  command: string,
  opts?: {
    timeoutMs?: number;
    abortSignal?: AbortSignal;
    onChunk?: (stream: "stdout" | "stderr", chunk: string) => void;
    extraEnv?: Record<string, string>;
    cwdSubpath?: string;
  },
): Promise<{ stdout: string; stderr: string; exitCode: number; durationMs: number; timedOut?: boolean }> {
  const root = resolveProjectRoot(slug);
  fs.mkdirSync(root, { recursive: true });
  let effectiveCwd = root;
  if (opts?.cwdSubpath && opts.cwdSubpath.trim() && opts.cwdSubpath.trim() !== ".") {
    const candidateCwd = resolveSafeFile(slug, opts.cwdSubpath.trim()).abs;
    if (fs.existsSync(candidateCwd) && fs.statSync(candidateCwd).isDirectory()) {
      effectiveCwd = candidateCwd;
    }
  }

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

  const diskCheck = assertWorkspaceDiskQuota(root);
  if (!diskCheck.ok) {
    return {
      stdout: "",
      stderr: diskCheck.error,
      exitCode: 126,
      durationMs: 0,
    };
  }

  const executableCommand = wrapCommandWithResourceLimits(
    resolveVirtualWorkspacePathsInCommand(trimmed, slug, root),
  );

  const timeoutMs = Math.min(
    Math.max(opts?.timeoutMs ?? 45_000, 1_000),
    RESOURCE_LIMITS.terminalHardMaxTimeoutMs,
  );
  const started = Date.now();
  const childEnv = applyChildMemoryCapEnv(buildSanitizedWorkspaceEnv(slug, opts?.extraEnv));

  // If streaming chunks or abortSignal requested, use process-group spawn
  if (opts?.onChunk || opts?.abortSignal) {
    return new Promise((resolve) => {
      let stdout = "";
      let stderr = "";
      let settled = false;
      let timedOut = false;

      const child = spawn("bash", ["-c", executableCommand], {
        cwd: effectiveCwd,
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
    const { stdout, stderr } = await execAsync(executableCommand, {
      cwd: effectiveCwd,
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
      publicLabel: "Vinsin Max",
    };
  }
  if (process.env.GYRA_API_KEY) {
    return {
      configured: true,
      provider: "gyra",
      model: process.env.GYRA_CODING_MODEL || "gyra-1.0",
      publicLabel: "Vinsin 1.0",
    };
  }
  if (process.env.OPENROUTER_API_KEY) {
    return {
      configured: true,
      provider: "openrouter",
      model: process.env.CODING_MODEL || "anthropic/claude-3.5-sonnet",
      publicLabel: "Vinsin Max",
    };
  }
  if (process.env.ANTHROPIC_API_KEY) {
    return {
      configured: true,
      provider: "anthropic",
      model: process.env.CODING_MODEL || "claude-sonnet-4-20250514",
      publicLabel: "Vinsin Max",
    };
  }
  if (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY) {
    return {
      configured: true,
      provider: "gemini",
      model: process.env.CODING_MODEL || "gemini-2.5-flash",
      publicLabel: "Vinsin Pro",
    };
  }
  if (process.env.GROQ_API_KEY) {
    return {
      configured: true,
      provider: "groq",
      model: process.env.CODING_MODEL || "llama-3.3-70b-versatile",
      publicLabel: "Vinsin 1.0",
    };
  }
  if (process.env.OPENAI_API_KEY) {
    return {
      configured: true,
      provider: "openai",
      model: process.env.CODING_MODEL || "gpt-4o",
      publicLabel: "Vinsin Pro",
    };
  }
  if (process.env.DEEPSEEK_API_KEY) {
    return {
      configured: true,
      provider: "deepseek",
      model: process.env.CODING_MODEL || "deepseek-chat",
      publicLabel: "Vinsin Reasoner",
    };
  }
  return { configured: false, provider: null, model: null, publicLabel: "Unconfigured" };
}
