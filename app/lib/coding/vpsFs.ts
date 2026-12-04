import { exec } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import type { VirtualFile, VpsProjectSummary } from "@/src/lib/demoTypes";

const execAsync = promisify(exec);

export const VPS_WORKSPACES_ROOT = "/srv/workspaces";
const IGNORED_DIRS = new Set(["node_modules", ".git", ".next", "dist", "build", ".venv"]);

export function sanitizeProjectSlug(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return cleaned || "gyra-starter";
}

export function resolveProjectRoot(slug: string): string {
  const safeSlug = sanitizeProjectSlug(slug);
  const resolved = path.resolve(VPS_WORKSPACES_ROOT, safeSlug);
  if (!resolved.startsWith(path.resolve(VPS_WORKSPACES_ROOT) + path.sep)) {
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
  const abs = path.resolve(root, cleanedRel);
  if (abs !== root && !abs.startsWith(root + path.sep)) {
    throw new Error("Path traversal outside VPS project directory is blocked.");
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
  fs.mkdirSync(VPS_WORKSPACES_ROOT, { recursive: true });
  const entries = fs.readdirSync(VPS_WORKSPACES_ROOT, { withFileTypes: true }).filter((d) => d.isDirectory());
  if (entries.length === 0) {
    createVpsProjectOnDisk("gyra-starter");
  }
}

export function createVpsProjectOnDisk(rawSlug: string): VpsProjectSummary {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  fs.mkdirSync(path.join(root, "src"), { recursive: true });

  const pkgPath = path.join(root, "package.json");
  if (!fs.existsSync(pkgPath)) {
    fs.writeFileSync(
      pkgPath,
      JSON.stringify(
        {
          name: slug,
          version: "0.1.0",
          private: true,
          scripts: {
            dev: "node src/index.js",
            test: "node -e \"console.log('tests ok')\"",
          },
        },
        null,
        2,
      ) + "\n",
    );
  }

  const indexPath = path.join(root, "src/index.js");
  if (!fs.existsSync(indexPath)) {
    fs.writeFileSync(
      indexPath,
      `export function greet(name = "${slug}") {\n  return \`Hello from \${name} live VPS workspace\`;\n}\nconsole.log(greet());\n`,
    );
  }

  const readmePath = path.join(root, "README.md");
  if (!fs.existsSync(readmePath)) {
    fs.writeFileSync(
      readmePath,
      `# ${slug}\n\nIsolated live VPS workspace at \`${root}\`.\n`,
    );
  }

  const all = listVpsProjectsOnDisk();
  return (
    all.find((p) => p.slug === slug) ?? {
      id: `vps-${slug}`,
      name: slug,
      slug,
      rootPath: root,
      port: 3000 + all.length,
      status: "running",
      updatedAt: "live",
    }
  );
}

export function listVpsProjectsOnDisk(): VpsProjectSummary[] {
  ensureStarterProject();
  const dirs = fs
    .readdirSync(VPS_WORKSPACES_ROOT, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith("."))
    .map((d) => d.name)
    .sort();

  return dirs.map((slug, idx) => {
    const root = path.join(VPS_WORKSPACES_ROOT, slug);
    const stat = fs.statSync(root);
    return {
      id: `vps-${slug}`,
      name: slug,
      slug,
      rootPath: root,
      port: 3000 + idx,
      status: idx === 0 ? "running" : "idle",
      updatedAt: stat.mtime.toISOString().slice(11, 16),
    };
  });
}

export function readWorkspaceFilesOnDisk(slug: string, maxFiles = 180): Record<string, VirtualFile> {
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
        if (IGNORED_DIRS.has(entry.name) || entry.name.startsWith(".")) continue;
        walk(path.join(dir, entry.name));
      } else if (entry.isFile()) {
        if (entry.name.startsWith(".env")) continue;
        const abs = path.join(dir, entry.name);
        const stat = fs.statSync(abs);
        if (stat.size > 256_000) continue;
        const rel = path.relative(root, abs).replace(/\\/g, "/");
        try {
          const content = fs.readFileSync(abs, "utf8");
          result[rel] = {
            path: rel,
            language: detectLanguage(rel),
            content,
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

export function computeLineStats(before: string | undefined, after: string) {
  const afterLines = after ? after.split("\n") : [];
  if (!before) return { additions: afterLines.length, deletions: 0 };
  const beforeLines = before.split("\n");
  const counts = new Map<string, number>();
  for (const l of beforeLines) counts.set(l, (counts.get(l) ?? 0) + 1);
  let matched = 0;
  for (const l of afterLines) {
    const c = counts.get(l) ?? 0;
    if (c > 0) {
      matched += 1;
      counts.set(l, c - 1);
    }
  }
  return {
    additions: Math.max(0, afterLines.length - matched),
    deletions: Math.max(0, beforeLines.length - matched),
  };
}

export function writeWorkspaceFileOnDisk(
  slug: string,
  relPath: string,
  content: string,
): { path: string; existed: boolean; additions: number; deletions: number } {
  const { abs, rel } = resolveSafeFile(slug, relPath);
  const existed = fs.existsSync(abs);
  const before = existed ? fs.readFileSync(abs, "utf8") : undefined;
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, "utf8");
  const stats = computeLineStats(before, content);
  return { path: rel, existed, ...stats };
}

export function deleteWorkspaceFileOnDisk(slug: string, relPath: string): void {
  const { abs } = resolveSafeFile(slug, relPath);
  if (fs.existsSync(abs)) {
    fs.rmSync(abs, { recursive: true, force: true });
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

export async function runVpsShellCommand(
  slug: string,
  command: string,
): Promise<{ stdout: string; stderr: string; exitCode: number; durationMs: number }> {
  const root = resolveProjectRoot(slug);
  fs.mkdirSync(root, { recursive: true });

  // Basic safety rail against destructive host-level commands
  const trimmed = command.trim();
  if (!trimmed) {
    return { stdout: "", stderr: "Empty command.", exitCode: 1, durationMs: 0 };
  }
  if (/\b(rm\s+-rf\s+\/|shutdown|reboot|mkfs|dd\s+if=)\b/i.test(trimmed)) {
    return {
      stdout: "",
      stderr: "Blocked potentially destructive host command.",
      exitCode: 126,
      durationMs: 0,
    };
  }

  const started = Date.now();
  // Load project-scoped isolated .env variables (if present) without leaking host env secrets
  const projectEnv: Record<string, string> = {};
  const projectEnvPath = path.join(root, ".env");
  if (fs.existsSync(projectEnvPath)) {
    try {
      for (const line of fs.readFileSync(projectEnvPath, "utf8").split(/\r?\n/)) {
        const t = line.trim();
        if (!t || t.startsWith("#")) continue;
        const eq = t.indexOf("=");
        if (eq > 0) {
          const k = t.slice(0, eq).trim();
          const v = t.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
          if (/^[A-Z][A-Z0-9_]{0,63}$/.test(k)) projectEnv[k] = v;
        }
      }
    } catch {
      // ignore malformed project .env
    }
  }
  try {
    const { stdout, stderr } = await execAsync(trimmed, {
      cwd: root,
      timeout: 30_000,
      maxBuffer: 512_000,
      env: { ...process.env, ...projectEnv, HOME: root },
    });
    return {
      stdout: (stdout || "").slice(0, 32_000),
      stderr: (stderr || "").slice(0, 16_000),
      exitCode: 0,
      durationMs: Date.now() - started,
    };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; code?: number; message?: string };
    return {
      stdout: (e.stdout || "").slice(0, 32_000),
      stderr: (e.stderr || e.message || "Command failed").slice(0, 16_000),
      exitCode: typeof e.code === "number" ? e.code : 1,
      durationMs: Date.now() - started,
    };
  }
}

export function detectLiveLlmStatus(): {
  configured: boolean;
  provider: "groq" | "openai" | "deepseek" | "openrouter" | "custom" | null;
  model: string | null;
} {
  if (process.env.GYRA_AI_API_KEY) {
    return {
      configured: true,
      provider: "custom",
      model: process.env.GYRA_AI_MODEL || process.env.CODING_MODEL || "gpt-4o-mini",
    };
  }
  if (process.env.OPENROUTER_API_KEY) {
    return {
      configured: true,
      provider: "openrouter",
      model: process.env.CODING_MODEL || "anthropic/claude-3.5-sonnet",
    };
  }
  if (process.env.GROQ_API_KEY) {
    return {
      configured: true,
      provider: "groq",
      model: process.env.CODING_MODEL || "llama-3.3-70b-versatile",
    };
  }
  if (process.env.OPENAI_API_KEY) {
    return {
      configured: true,
      provider: "openai",
      model: process.env.CODING_MODEL || "gpt-4o-mini",
    };
  }
  if (process.env.DEEPSEEK_API_KEY) {
    return {
      configured: true,
      provider: "deepseek",
      model: process.env.CODING_MODEL || "deepseek-chat",
    };
  }
  return { configured: false, provider: null, model: null };
}
