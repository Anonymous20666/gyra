import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import {
  buildSanitizedWorkspaceEnv,
  resolveProjectRoot,
  sanitizeOutputPaths,
  sanitizeProjectSlug,
} from "./vpsFs";
import { inspectWorkspaceProject } from "./workspaceIntel";

const MIN_PREVIEW_PORT = 4100;
const MAX_PREVIEW_PORT = 4199;
const IDLE_TTL_MS = 30 * 60 * 1000;
const MAX_LOG_LINES = 240;

export interface ManagedPreviewProcess {
  slug: string;
  pid: number;
  port: number;
  command: string;
  status: "starting" | "running" | "crashed" | "stopped";
  exitCode: number | null;
  startedAt: number;
  lastAccessedAt: number;
  logs: string[];
  httpStatus?: number;
  proxyPath: string;
  localUrl: string;
  child: ChildProcess;
}

export interface PublicPreviewStatus {
  slug: string;
  running: boolean;
  status: "starting" | "running" | "crashed" | "stopped";
  pid: number | null;
  port: number | null;
  command: string | null;
  httpStatus: number | null;
  proxyPath: string;
  localUrl: string | null;
  uptimeSec: number;
  logs: string[];
}

declare global {
  // eslint-disable-next-line no-var
  var __gyraPreviewRegistry: Map<string, ManagedPreviewProcess> | undefined;
  // eslint-disable-next-line no-var
  var __gyraPreviewReaperStarted: boolean | undefined;
}

function getRegistry(): Map<string, ManagedPreviewProcess> {
  if (!globalThis.__gyraPreviewRegistry) {
    globalThis.__gyraPreviewRegistry = new Map<string, ManagedPreviewProcess>();
  }
  if (!globalThis.__gyraPreviewReaperStarted) {
    globalThis.__gyraPreviewReaperStarted = true;
    const timer = setInterval(() => {
      const now = Date.now();
      const reg = globalThis.__gyraPreviewRegistry;
      if (!reg) return;
      for (const [slug, proc] of reg.entries()) {
        if (proc.status === "running" && now - proc.lastAccessedAt > IDLE_TTL_MS) {
          stopWorkspacePreview(slug);
        }
      }
    }, 60_000);
    timer.unref?.();
  }
  return globalThis.__gyraPreviewRegistry;
}

function isPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once("error", () => resolve(false));
    srv.once("listening", () => {
      srv.close(() => resolve(true));
    });
    srv.listen(port, "127.0.0.1");
  });
}

async function allocatePreviewPort(slug: string): Promise<number> {
  const reg = getRegistry();
  const usedByRegistry = new Set<number>();
  for (const [otherSlug, proc] of reg.entries()) {
    if (otherSlug !== slug && (proc.status === "running" || proc.status === "starting")) {
      usedByRegistry.add(proc.port);
    }
  }

  for (let port = MIN_PREVIEW_PORT; port <= MAX_PREVIEW_PORT; port++) {
    if (usedByRegistry.has(port)) continue;
    if (await isPortFree(port)) return port;
  }
  throw new Error("No free preview ports available in pool 4100-4199.");
}

function killProcessGroup(child: ChildProcess): void {
  if (!child.pid) return;
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    try {
      child.kill("SIGTERM");
    } catch {
      // ignore
    }
  }
  const pid = child.pid;
  setTimeout(() => {
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      // already dead
    }
  }, 900).unref?.();
}

function buildEffectivePreviewCommand(
  baseCmd: string,
  port: number,
  root: string,
  framework: string,
): string {
  const trimmed = baseCmd.trim();

  // Python static HTTP server
  if (/python3?\s+-m\s+http\.server\b/.test(trimmed)) {
    const serveDir = fs.existsSync(path.join(root, "index.html"))
      ? "."
      : fs.existsSync(path.join(root, "public/index.html"))
        ? "public"
        : ".";
    return `python3 -m http.server ${port} --bind 127.0.0.1 --directory ${serveDir}`;
  }

  // Uvicorn / FastAPI
  if (/uvicorn\b/.test(trimmed) && !/--port\b/.test(trimmed)) {
    return `${trimmed} --host 127.0.0.1 --port ${port}`;
  }

  // Next.js / Vite / Astro / Nuxt / SvelteKit npm scripts
  if (/^(npm|pnpm|yarn|bun)\s+run\s+dev$/.test(trimmed)) {
    if (framework === "nextjs") {
      return `${trimmed} -- -p ${port} -H 127.0.0.1`;
    }
    if (framework === "vite" || framework === "astro" || framework === "sveltekit" || framework === "nuxt") {
      return `${trimmed} -- --port ${port} --host 127.0.0.1`;
    }
  }

  return trimmed;
}

async function resolveDefaultStartCommand(slug: string, port: number): Promise<string> {
  const root = resolveProjectRoot(slug);
  const intel = await inspectWorkspaceProject(slug);

  // 1. Explicit full-stack / frontend dev servers (Next.js, Vite, Astro, Nuxt, SvelteKit, FastAPI, Flask)
  const webFrameworks = new Set(["nextjs", "vite", "astro", "nuxt", "sveltekit", "fastapi", "flask"]);
  if (webFrameworks.has(intel.framework) && intel.recommendedDevCommand) {
    return buildEffectivePreviewCommand(intel.recommendedDevCommand, port, root, intel.framework);
  }

  // 2. Check if there is an actual Node HTTP server file (`server.js`, `src/server.js`, `app.js`, `index.js`, or script target)
  const scriptNodeMatch = intel.scripts.dev ? /\bnode\s+([^\s&|;]+)/.exec(intel.scripts.dev) : null;
  const serverCandidates = [
    ...(scriptNodeMatch ? [scriptNodeMatch[1]] : []),
    "server.js",
    "src/server.js",
    "app.js",
    "src/app.js",
    "src/index.js",
    "index.js",
  ];
  for (const candidate of serverCandidates) {
    const abs = path.join(root, candidate);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      const src = fs.readFileSync(abs, "utf8");
      if (/\b(createServer|express|fastify|hono|koa|\.listen\s*\()\b/.test(src)) {
        return `node ${candidate}`;
      }
    }
  }

  // 3. Check if there is a Python HTTP server file (`server.py`, `app.py`, `src/server.py`, `src/app.py`, `main.py`)
  const pyCandidates = ["server.py", "app.py", "src/server.py", "src/app.py", "main.py", "src/main.py"];
  for (const candidate of pyCandidates) {
    const abs = path.join(/*turbopackIgnore: true*/ root, candidate);
    if (fs.existsSync(/*turbopackIgnore: true*/ abs) && fs.statSync(/*turbopackIgnore: true*/ abs).isFile()) {
      const src = fs.readFileSync(/*turbopackIgnore: true*/ abs, "utf8");
      if (/\b(HTTPServer|ThreadingHTTPServer|FastAPI|Flask|aiohttp|tornado|serve_forever)\b/.test(src)) {
        return `python3 ${candidate}`;
      }
    }
  }

  // 4. Static HTML workspace (`index.html` or `public/index.html`)
  if (fs.existsSync(path.join(root, "index.html")) || fs.existsSync(path.join(root, "public/index.html"))) {
    const dir = fs.existsSync(path.join(root, "index.html")) ? "." : "public";
    return `python3 -m http.server ${port} --bind 127.0.0.1 --directory ${dir}`;
  }

  // 4. Fallback to recommended or package.json dev/start scripts
  if (intel.recommendedDevCommand) {
    return buildEffectivePreviewCommand(intel.recommendedDevCommand, port, root, intel.framework);
  }
  if (intel.scripts.dev) {
    return buildEffectivePreviewCommand("npm run dev", port, root, intel.framework);
  }
  if (intel.scripts.start) {
    return "npm start";
  }

  throw new Error(
    "No web server entrypoint or index.html found in workspace. Create an index.html, server.js, or package.json dev script first.",
  );
}

async function probeLocalPortHttp(port: number): Promise<{ reachable: boolean; status: number }> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/`, {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(1_200),
    });
    return { reachable: true, status: res.status };
  } catch {
    return { reachable: false, status: 0 };
  }
}

function toPublicStatus(slug: string, proc?: ManagedPreviewProcess): PublicPreviewStatus {
  const proxyPath = `/api/coding/preview-proxy/${slug}/`;
  if (!proc) {
    return {
      slug,
      running: false,
      status: "stopped",
      pid: null,
      port: null,
      command: null,
      httpStatus: null,
      proxyPath,
      localUrl: null,
      uptimeSec: 0,
      logs: [],
    };
  }
  return {
    slug,
    running: proc.status === "running" || proc.status === "starting",
    status: proc.status,
    pid: proc.pid,
    port: proc.port,
    command: proc.command,
    httpStatus: proc.httpStatus ?? null,
    proxyPath,
    localUrl: proc.localUrl,
    uptimeSec: Math.max(0, Math.round((Date.now() - proc.startedAt) / 1000)),
    logs: proc.logs.slice(-120),
  };
}

export function stopWorkspacePreview(rawSlug: string): PublicPreviewStatus {
  const slug = sanitizeProjectSlug(rawSlug);
  const reg = getRegistry();
  const existing = reg.get(slug);
  if (existing) {
    existing.status = "stopped";
    killProcessGroup(existing.child);
    reg.delete(slug);
  }
  return toPublicStatus(slug);
}

export async function getWorkspacePreviewStatus(rawSlug: string): Promise<PublicPreviewStatus> {
  const slug = sanitizeProjectSlug(rawSlug);
  const reg = getRegistry();
  const existing = reg.get(slug);
  if (!existing) return toPublicStatus(slug);

  if (existing.status === "running" || existing.status === "starting") {
    const probe = await probeLocalPortHttp(existing.port);
    if (probe.reachable) {
      existing.status = "running";
      existing.httpStatus = probe.status;
      existing.lastAccessedAt = Date.now();
    }
  }
  return toPublicStatus(slug, existing);
}

export function listRunningWorkspacePreviews(): PublicPreviewStatus[] {
  const reg = getRegistry();
  const out: PublicPreviewStatus[] = [];
  for (const [slug, proc] of reg.entries()) {
    out.push(toPublicStatus(slug, proc));
  }
  return out;
}

export function touchWorkspacePreview(rawSlug: string): ManagedPreviewProcess | null {
  const slug = sanitizeProjectSlug(rawSlug);
  const proc = getRegistry().get(slug);
  if (!proc || (proc.status !== "running" && proc.status !== "starting")) return null;
  proc.lastAccessedAt = Date.now();
  return proc;
}

export async function startWorkspacePreview(
  rawSlug: string,
  customCommand?: string,
  waitReadyMs = 20_000,
): Promise<PublicPreviewStatus & { ready: boolean; error?: string }> {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  fs.mkdirSync(root, { recursive: true });

  // Stop any existing process for this workspace cleanly first
  stopWorkspacePreview(slug);

  const port = await allocatePreviewPort(slug);
  const intel = await inspectWorkspaceProject(slug);
  const command = customCommand?.trim()
    ? buildEffectivePreviewCommand(customCommand.trim(), port, root, intel.framework)
    : await resolveDefaultStartCommand(slug, port);

  const env = buildSanitizedWorkspaceEnv(slug, {
    PORT: String(port),
    HOST: "127.0.0.1",
    HOSTNAME: "127.0.0.1",
    BROWSER: "none",
  });

  const child = spawn("bash", ["-c", command], {
    cwd: root,
    env,
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });

  const proc: ManagedPreviewProcess = {
    slug,
    pid: child.pid ?? 0,
    port,
    command,
    status: "starting",
    exitCode: null,
    startedAt: Date.now(),
    lastAccessedAt: Date.now(),
    logs: [`[Gyra Preview] Starting "${command}" on 127.0.0.1:${port}…`],
    proxyPath: `/api/coding/preview-proxy/${slug}/`,
    localUrl: `http://127.0.0.1:${port}`,
    child,
  };

  const appendLog = (prefix: string, rawChunk: Buffer) => {
    const cleaned = sanitizeOutputPaths(rawChunk.toString("utf8"), slug);
    for (const line of cleaned.split(/\r?\n/)) {
      if (!line.trim()) continue;
      proc.logs.push(`${prefix}${line.slice(0, 400)}`);
      if (proc.logs.length > MAX_LOG_LINES) {
        proc.logs.splice(0, proc.logs.length - MAX_LOG_LINES);
      }
    }
  };

  child.stdout?.on("data", (buf: Buffer) => appendLog("", buf));
  child.stderr?.on("data", (buf: Buffer) => appendLog("[stderr] ", buf));

  child.on("error", (err) => {
    proc.status = "crashed";
    proc.exitCode = 1;
    proc.logs.push(`[error] ${err.message}`);
  });

  child.on("close", (code) => {
    if (proc.status !== "stopped") {
      proc.status = "crashed";
      proc.exitCode = typeof code === "number" ? code : 1;
      proc.logs.push(`[exit] Process exited with code ${proc.exitCode}`);
    }
  });

  getRegistry().set(slug, proc);

  // Poll readiness or immediate crash
  const deadline = Date.now() + Math.min(Math.max(waitReadyMs, 2_000), 30_000);
  while (Date.now() < deadline) {
    if (proc.status === "crashed") {
      return {
        ...toPublicStatus(slug, proc),
        ready: false,
        error: `Server process exited early (code ${proc.exitCode ?? 1}). Inspect logs to fix startup error.`,
      };
    }

    const probe = await probeLocalPortHttp(port);
    if (probe.reachable) {
      proc.status = "running";
      proc.httpStatus = probe.status;
      proc.logs.push(`[Gyra Preview] Ready — HTTP ${probe.status} on ${proc.proxyPath}`);
      return {
        ...toPublicStatus(slug, proc),
        ready: probe.status < 500,
        error: probe.status >= 500 ? `Server responded with HTTP ${probe.status}. Check logs.` : undefined,
      };
    }

    await new Promise((r) => setTimeout(r, 320));
  }

  return {
    ...toPublicStatus(slug, proc),
    ready: false,
    error: `Server did not bind port ${port} within ${Math.round(waitReadyMs / 1000)}s. Inspect logs.`,
  };
}
