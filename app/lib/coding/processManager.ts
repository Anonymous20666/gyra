import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { stopAllWorkspaceDaemons, sweepWorkspaceDaemons } from "./daemonManager";
import {
  applyChildMemoryCapEnv,
  assertWorkspaceDiskQuota,
  checkProcessGroupExceeded,
  getHostMemorySnapshot,
  RESOURCE_LIMITS,
  wrapCommandWithResourceLimits,
} from "./resourceGuard";
import { stopAllWorkspaceTunnels, sweepWorkspaceTunnels } from "./tunnelAndDeploy";
import {
  DEFAULT_PREVIEW_LEASE_MS,
  getSandboxLease,
  hasActiveAgentTaskForProject,
  hasRunningTerminalJobForProject,
  listSandboxLeases,
  touchDurablePreviewActivity,
  touchSandboxWorkspaceActivity,
  upsertSandboxLease,
  type PreviewLifecycleState,
  type SandboxLifecycleState,
} from "./runtimeDb";
import {
  buildSanitizedWorkspaceEnv,
  getProjectOwner,
  resolveProjectRoot,
  resolveVirtualWorkspacePathsInCommand,
  sanitizeOutputPaths,
  sanitizeProjectSlug,
} from "./vpsFs";
import { inspectWorkspaceProject } from "./workspaceIntel";

const MIN_PREVIEW_PORT = 4100;
const MAX_PREVIEW_PORT = 4199;
const PREVIEW_IDLE_MARKER_MS = 2 * 60 * 1000;
const SANDBOX_IDLE_SUSPEND_MS = Math.max(
  2_000,
  Number(process.env.GYRA_SANDBOX_IDLE_MS || RESOURCE_LIMITS.sandboxIdleAfterJobMs),
);
const MAX_LOG_LINES = 240;

export function getPreviewIdleLeaseMs(): number {
  return Math.max(
    1_000,
    Number(process.env.GYRA_PREVIEW_LEASE_MS || RESOURCE_LIMITS.previewIdleMs || DEFAULT_PREVIEW_LEASE_MS),
  );
}

export interface ManagedPreviewProcess {
  slug: string;
  pid: number;
  port: number;
  command: string;
  lifecycleState: PreviewLifecycleState;
  exitCode: number | null;
  startedAt: number;
  lastActivityAt: number;
  leaseMs: number;
  logs: string[];
  httpStatus?: number;
  error?: string | null;
  proxyPath: string;
  localUrl: string;
  child: ChildProcess;
}

export interface PublicPreviewStatus {
  slug: string;
  running: boolean;
  /** Legacy compatibility status (`starting | running | crashed | stopped`) */
  status: "starting" | "running" | "crashed" | "stopped";
  /** Full authoritative preview lifecycle state */
  lifecycleState: PreviewLifecycleState;
  sandboxState: SandboxLifecycleState;
  pid: number | null;
  port: number | null;
  command: string | null;
  httpStatus: number | null;
  proxyPath: string;
  localUrl: string | null;
  uptimeSec: number;
  leaseMs: number;
  lastActivityAt: number | null;
  leaseExpiresAt: number | null;
  leaseRemainingSec: number | null;
  canRestart: boolean;
  filesPreserved: boolean;
  error?: string | null;
  logs: string[];
}

declare global {
  // eslint-disable-next-line no-var
  var __gyraPreviewRegistry: Map<string, ManagedPreviewProcess> | undefined;
  // eslint-disable-next-line no-var
  var __gyraPreviewReaperStarted: boolean | undefined;
}

function isPreviewLiveState(state: PreviewLifecycleState): boolean {
  return (
    state === "starting" ||
    state === "restarting" ||
    state === "ready" ||
    state === "active" ||
    state === "idle"
  );
}

function toLegacyStatus(
  state: PreviewLifecycleState,
): "starting" | "running" | "crashed" | "stopped" {
  if (state === "starting" || state === "restarting") return "starting";
  if (state === "ready" || state === "active" || state === "idle") return "running";
  if (state === "failed") return "crashed";
  return "stopped";
}

function isPidAlive(pid: number | null | undefined): boolean {
  if (!pid || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function killPidGroup(pid: number): void {
  if (!pid || pid <= 0) return;
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // already gone
    }
  }
  setTimeout(() => {
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      // already dead
    }
  }, 900).unref?.();
}

function killProcessGroup(child: ChildProcess): void {
  if (!child.pid) return;
  killPidGroup(child.pid);
}

function getRegistry(): Map<string, ManagedPreviewProcess> {
  if (!globalThis.__gyraPreviewRegistry) {
    globalThis.__gyraPreviewRegistry = new Map<string, ManagedPreviewProcess>();
  }
  if (!globalThis.__gyraPreviewReaperStarted) {
    globalThis.__gyraPreviewReaperStarted = true;
    const timer = setInterval(() => {
      void runSandboxAndPreviewLifecycleSweep();
    }, 15_000);
    timer.unref?.();
  }
  return globalThis.__gyraPreviewRegistry;
}

/**
 * Authoritative backend lifecycle sweep (20-minute preview idle lease + smart sandbox suspension).
 * - Suspends previews whose `now - lastActivityAt >= leaseMs` while preserving project files & preview command.
 * - NEVER suspends an active agent task or running terminal job when a preview expires!
 * - Suspends idle sandbox compute ONLY when there is zero active agent task, zero running terminal job, and zero active preview.
 */
export async function runSandboxAndPreviewLifecycleSweep(
  nowOverride?: number,
): Promise<{
  suspendedPreviews: string[];
  suspendedSandboxes: string[];
  stoppedDaemons: string[];
  stoppedTunnels: string[];
  memoryGuardKills: string[];
}> {
  const now = nowOverride ?? Date.now();
  const reg = getRegistry();
  const suspendedPreviews: string[] = [];
  const suspendedSandboxes: string[] = [];
  const memoryGuardKills: string[] = [];
  const hostMem = getHostMemorySnapshot();

  // 1. Evaluate active preview leases, hard 20m lifetime cap, and per-process RAM/fork limits
  for (const [slug, proc] of Array.from(reg.entries())) {
    if (!isPreviewLiveState(proc.lifecycleState)) continue;
    const lease = getSandboxLease(slug);
    const effectiveLastActivity = Math.max(
      proc.lastActivityAt,
      lease?.previewLastActivityAt ?? 0,
    );
    const effectiveLeaseMs = lease?.previewLeaseMs ?? proc.leaseMs ?? getPreviewIdleLeaseMs();
    const idleForMs = now - effectiveLastActivity;
    const totalLifetimeMs = now - proc.startedAt;
    const hardMaxExceeded = totalLifetimeMs >= RESOURCE_LIMITS.previewHardMaxMs;
    const resourceCheck: { exceeded: boolean; reason?: string } =
      proc.pid > 0 ? checkProcessGroupExceeded(proc.pid) : { exceeded: false };

    if (idleForMs >= effectiveLeaseMs || hardMaxExceeded || resourceCheck.exceeded) {
      proc.lifecycleState = "suspending";
      upsertSandboxLease(slug, {
        previewState: "suspending",
        previewLogs: proc.logs,
      });

      killProcessGroup(proc.child);
      proc.lifecycleState = "suspended";
      const stopMsg = resourceCheck.exceeded
        ? `[Vinsin Resource Guard] Stopped preview: ${resourceCheck.reason}. Project files preserved.`
        : hardMaxExceeded
          ? `[Vinsin Preview] Auto-stopped after ${Math.round(RESOURCE_LIMITS.previewHardMaxMs / 60000)}m max runtime — click Restart whenever you need it back up.`
          : `[Vinsin Preview] Suspended after ${Math.round(effectiveLeaseMs / 60000)}m inactivity — project files and preview configuration preserved.`;
      proc.logs.push(stopMsg);
      if (resourceCheck.exceeded) {
        memoryGuardKills.push(`preview:${slug}`);
      }
      reg.delete(slug);

      const hasAgentOrTermWork =
        hasActiveAgentTaskForProject(slug) || hasRunningTerminalJobForProject(slug);

      upsertSandboxLease(slug, {
        sandboxState: hasAgentOrTermWork ? "active" : "idle",
        previewState: "suspended",
        previewCommand: proc.command,
        previewPort: null,
        previewPid: null,
        previewHttpStatus: null,
        previewExpiresAt: null,
        previewLogs: proc.logs,
        previewError: resourceCheck.exceeded ? resourceCheck.reason ?? null : null,
      });
      suspendedPreviews.push(slug);
    } else if (
      idleForMs >= PREVIEW_IDLE_MARKER_MS &&
      (proc.lifecycleState === "ready" || proc.lifecycleState === "active")
    ) {
      proc.lifecycleState = "idle";
      upsertSandboxLease(slug, {
        previewState: "idle",
        previewLastActivityAt: effectiveLastActivity,
        previewExpiresAt: effectiveLastActivity + effectiveLeaseMs,
      });
    }
  }

  // 1b. Host RAM emergency pressure protection: evict oldest previews if host MemAvailable < threshold
  if (hostMem.underPressure && reg.size > 0) {
    const oldestLive = Array.from(reg.entries())
      .filter(([, p]) => isPreviewLiveState(p.lifecycleState))
      .sort((a, b) => a[1].lastActivityAt - b[1].lastActivityAt);
    for (const [slug, proc] of oldestLive.slice(0, 2)) {
      killProcessGroup(proc.child);
      proc.lifecycleState = "suspended";
      proc.logs.push(
        `[Vinsin Resource Guard] Auto-paused preview to protect server memory (${hostMem.availableMb} MB available).`,
      );
      reg.delete(slug);
      upsertSandboxLease(slug, {
        previewState: "suspended",
        previewPort: null,
        previewPid: null,
        previewHttpStatus: null,
        previewExpiresAt: null,
        previewLogs: proc.logs,
      });
      suspendedPreviews.push(slug);
      memoryGuardKills.push(`pressure-preview:${slug}`);
    }
  }

  // 1c. Sweep background daemons & public tunnels (post-job idle, hard TTL, RAM watchdog, memory pressure)
  const daemonSweep = await sweepWorkspaceDaemons({
    now,
    isWorkspaceBusy: (slug) =>
      reg.has(slug) ||
      hasActiveAgentTaskForProject(slug) ||
      hasRunningTerminalJobForProject(slug),
    underMemoryPressure: hostMem.underPressure,
  });
  const stoppedTunnels = sweepWorkspaceTunnels(now, hostMem.underPressure);

  // 2. Also sweep any persisted leases whose processes exited or whose sandboxes are truly idle
  for (const lease of listSandboxLeases()) {
    const slug = lease.projectSlug;
    const hasInMemPreview = reg.has(slug);
    const hasActiveWork =
      hasInMemPreview ||
      hasActiveAgentTaskForProject(slug) ||
      hasRunningTerminalJobForProject(slug);

    // If persisted DB claims preview is live but no process is alive (e.g., daemon restarted), reconcile cleanly to suspended
    if (
      !hasInMemPreview &&
      isPreviewLiveState(lease.previewState) &&
      !isPidAlive(lease.previewPid)
    ) {
      upsertSandboxLease(slug, {
        previewState: "suspended",
        previewPort: null,
        previewPid: null,
        previewHttpStatus: null,
        previewExpiresAt: null,
      });
    }

    if (hasActiveWork) {
      if (lease.sandboxState !== "active") {
        upsertSandboxLease(slug, {
          sandboxState: "active",
          lastWorkspaceActivityAt: now,
          suspendedAt: null,
        });
      }
      continue;
    }

    const sandboxIdleMs = now - lease.lastWorkspaceActivityAt;
    if (lease.sandboxState !== "suspended" && sandboxIdleMs >= SANDBOX_IDLE_SUSPEND_MS) {
      upsertSandboxLease(slug, { sandboxState: "suspending" });
      stopAllWorkspaceDaemons(slug);
      stopAllWorkspaceTunnels(slug);
      upsertSandboxLease(slug, {
        sandboxState: "suspended",
        suspendedAt: now,
      });
      suspendedSandboxes.push(slug);
    }
  }

  return {
    suspendedPreviews,
    suspendedSandboxes,
    stoppedDaemons: daemonSweep.stoppedIds,
    stoppedTunnels,
    memoryGuardKills,
  };
}

/**
 * Restores a suspended sandbox environment without altering or deleting any project files.
 */
export function wakeWorkspaceSandbox(rawSlug: string): {
  projectSlug: string;
  sandboxState: SandboxLifecycleState;
  restored: boolean;
  rootPath: string;
} {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  fs.mkdirSync(/*turbopackIgnore: true*/ root, { recursive: true });
  const existing = getSandboxLease(slug);
  const wasSuspended = existing?.sandboxState === "suspended";
  if (wasSuspended) {
    upsertSandboxLease(slug, { sandboxState: "restoring" });
  }
  const updated = touchSandboxWorkspaceActivity(slug);
  return {
    projectSlug: slug,
    sandboxState: updated.sandboxState,
    restored: wasSuspended,
    rootPath: `/workspace/${slug}`,
  };
}

/**
 * Explicitly suspends idle sandbox compute (only if no active agent task or terminal job is running).
 * Project files, dependencies, env, and preview configuration remain 100% intact.
 */
export function suspendIdleSandbox(rawSlug: string): {
  ok: boolean;
  sandboxState: SandboxLifecycleState;
  reason?: string;
} {
  const slug = sanitizeProjectSlug(rawSlug);
  if (hasActiveAgentTaskForProject(slug) || hasRunningTerminalJobForProject(slug)) {
    return {
      ok: false,
      sandboxState: "active",
      reason: "Cannot suspend sandbox while an agent task or terminal command is actively running.",
    };
  }
  const reg = getRegistry();
  const proc = reg.get(slug);
  if (proc) {
    killProcessGroup(proc.child);
    reg.delete(slug);
    upsertSandboxLease(slug, {
      previewState: "suspended",
      previewCommand: proc.command,
      previewPort: null,
      previewPid: null,
      previewExpiresAt: null,
    });
  }
  stopAllWorkspaceDaemons(slug);
  stopAllWorkspaceTunnels(slug);
  const updated = upsertSandboxLease(slug, {
    sandboxState: "suspended",
    suspendedAt: Date.now(),
  });
  return { ok: true, sandboxState: updated.sandboxState };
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
    if (otherSlug !== slug && isPreviewLiveState(proc.lifecycleState)) {
      usedByRegistry.add(proc.port);
    }
  }

  for (let port = MIN_PREVIEW_PORT; port <= MAX_PREVIEW_PORT; port++) {
    if (usedByRegistry.has(port)) continue;
    if (await isPortFree(port)) return port;
  }
  throw new Error("No free preview ports available in pool 4100-4199.");
}

function buildEffectivePreviewCommand(
  baseCmd: string,
  port: number,
  root: string,
  framework: string,
): string {
  const trimmed = baseCmd.trim();

  if (/python3?\s+-m\s+http\.server\b/.test(trimmed)) {
    const dirMatch = /--directory\s+([^\s]+)/.exec(trimmed);
    const serveDir = dirMatch
      ? dirMatch[1]
      : fs.existsSync(/*turbopackIgnore: true*/ path.join(root, "index.html"))
        ? "."
        : fs.existsSync(/*turbopackIgnore: true*/ path.join(root, "public/index.html"))
          ? "public"
          : ".";
    return `python3 -m http.server ${port} --bind 127.0.0.1 --directory ${serveDir}`;
  }

  if (/manage\.py\s+runserver\b/.test(trimmed)) {
    return `python3 manage.py runserver 127.0.0.1:${port} --noreload`;
  }

  if (/^php\s+-S\b/.test(trimmed)) {
    const docRootMatch = /-t\s+([^\s]+)/.exec(trimmed);
    return docRootMatch
      ? `php -S 127.0.0.1:${port} -t ${docRootMatch[1]}`
      : `php -S 127.0.0.1:${port}`;
  }

  if (/uvicorn\b/.test(trimmed) && !/--port\b/.test(trimmed)) {
    return `${trimmed} --host 127.0.0.1 --port ${port}`;
  }

  if (/^(npm|pnpm|yarn|bun)\s+(?:--prefix\s+[^\s]+\s+)?run\s+dev$/.test(trimmed)) {
    if (framework === "nextjs") {
      return `${trimmed} -- -p ${port} -H 127.0.0.1`;
    }
    if (
      framework === "vite" ||
      framework === "astro" ||
      framework === "sveltekit" ||
      framework === "nuxt" ||
      framework === "monorepo"
    ) {
      return `${trimmed} -- --port ${port} --host 127.0.0.1`;
    }
  }

  return trimmed;
}

async function resolveDefaultStartCommand(slug: string, port: number): Promise<string> {
  const root = resolveProjectRoot(slug);
  const intel = await inspectWorkspaceProject(slug);

  const webFrameworks = new Set([
    "nextjs",
    "vite",
    "astro",
    "nuxt",
    "sveltekit",
    "fastapi",
    "flask",
    "django",
    "go",
    "php",
    "monorepo",
  ]);
  if (webFrameworks.has(intel.framework) && intel.recommendedDevCommand) {
    return buildEffectivePreviewCommand(intel.recommendedDevCommand, port, root, intel.framework);
  }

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
    const abs = path.join(/*turbopackIgnore: true*/ root, candidate);
    if (
      fs.existsSync(/*turbopackIgnore: true*/ abs) &&
      fs.statSync(/*turbopackIgnore: true*/ abs).isFile()
    ) {
      const src = fs.readFileSync(/*turbopackIgnore: true*/ abs, "utf8");
      if (/\b(createServer|express|fastify|hono|koa|\.listen\s*\()\b/.test(src)) {
        return `node ${candidate}`;
      }
    }
  }

  const pyCandidates = [
    "server.py",
    "app.py",
    "src/server.py",
    "src/app.py",
    "main.py",
    "src/main.py",
  ];
  for (const candidate of pyCandidates) {
    const abs = path.join(/*turbopackIgnore: true*/ root, candidate);
    if (
      fs.existsSync(/*turbopackIgnore: true*/ abs) &&
      fs.statSync(/*turbopackIgnore: true*/ abs).isFile()
    ) {
      const src = fs.readFileSync(/*turbopackIgnore: true*/ abs, "utf8");
      if (/\b(HTTPServer|ThreadingHTTPServer|FastAPI|Flask|aiohttp|tornado|serve_forever)\b/.test(src)) {
        return `python3 ${candidate}`;
      }
    }
  }

  if (
    fs.existsSync(/*turbopackIgnore: true*/ path.join(root, "index.html")) ||
    fs.existsSync(/*turbopackIgnore: true*/ path.join(root, "public/index.html"))
  ) {
    const dir = fs.existsSync(/*turbopackIgnore: true*/ path.join(root, "index.html"))
      ? "."
      : "public";
    return `python3 -m http.server ${port} --bind 127.0.0.1 --directory ${dir}`;
  }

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
  const lease = getSandboxLease(slug);
  const now = Date.now();
  const leaseMs = proc?.leaseMs ?? lease?.previewLeaseMs ?? getPreviewIdleLeaseMs();

  if (proc) {
    const lastActivityAt = Math.max(proc.lastActivityAt, lease?.previewLastActivityAt ?? 0);
    const live = isPreviewLiveState(proc.lifecycleState);
    const leaseExpiresAt = live ? lastActivityAt + leaseMs : null;
    const leaseRemainingSec =
      leaseExpiresAt !== null ? Math.max(0, Math.round((leaseExpiresAt - now) / 1000)) : null;

    return {
      slug,
      running: live,
      status: toLegacyStatus(proc.lifecycleState),
      lifecycleState: proc.lifecycleState,
      sandboxState: lease?.sandboxState ?? "active",
      pid: proc.pid,
      port: proc.port,
      command: proc.command,
      httpStatus: proc.httpStatus ?? null,
      proxyPath,
      localUrl: proc.localUrl,
      uptimeSec: Math.max(0, Math.round((now - proc.startedAt) / 1000)),
      leaseMs,
      lastActivityAt,
      leaseExpiresAt,
      leaseRemainingSec,
      canRestart: true,
      filesPreserved: true,
      error: proc.error ?? null,
      logs: proc.logs.slice(-120),
    };
  }

  const persistedState: PreviewLifecycleState =
    lease?.previewState && !isPreviewLiveState(lease.previewState)
      ? lease.previewState
      : lease?.previewState && isPreviewLiveState(lease.previewState) && isPidAlive(lease.previewPid)
        ? lease.previewState
        : lease?.previewCommand
          ? "suspended"
          : "stopped";

  const persistedLive =
    isPreviewLiveState(persistedState) &&
    Boolean(lease?.previewPort) &&
    isPidAlive(lease?.previewPid);
  const leaseExpiresAt = persistedLive ? lease?.previewExpiresAt ?? null : null;
  const leaseRemainingSec =
    leaseExpiresAt !== null ? Math.max(0, Math.round((leaseExpiresAt - now) / 1000)) : null;

  return {
    slug,
    running: persistedLive,
    status: toLegacyStatus(persistedLive ? persistedState : persistedState === "failed" ? "failed" : "stopped"),
    lifecycleState: persistedLive ? persistedState : persistedState,
    sandboxState: lease?.sandboxState ?? "active",
    pid: persistedLive ? lease?.previewPid ?? null : null,
    port: persistedLive ? lease?.previewPort ?? null : null,
    command: lease?.previewCommand ?? null,
    httpStatus: persistedLive ? lease?.previewHttpStatus ?? null : null,
    proxyPath,
    localUrl: persistedLive && lease?.previewPort ? `http://127.0.0.1:${lease.previewPort}` : null,
    uptimeSec:
      persistedLive && lease?.previewStartedAt
        ? Math.max(0, Math.round((now - lease.previewStartedAt) / 1000))
        : 0,
    leaseMs,
    lastActivityAt: lease?.previewLastActivityAt ?? null,
    leaseExpiresAt,
    leaseRemainingSec,
    canRestart: Boolean(lease?.previewCommand) || persistedState === "suspended" || persistedState === "failed",
    filesPreserved: true,
    error: lease?.previewError ?? null,
    logs: lease?.previewLogs?.slice(-120) ?? [],
  };
}

export function stopWorkspacePreview(
  rawSlug: string,
  targetState: "stopped" | "suspended" = "stopped",
): PublicPreviewStatus {
  const slug = sanitizeProjectSlug(rawSlug);
  const reg = getRegistry();
  const existing = reg.get(slug);
  if (existing) {
    existing.lifecycleState = targetState;
    killProcessGroup(existing.child);
    reg.delete(slug);
    upsertSandboxLease(slug, {
      previewState: targetState,
      previewCommand: existing.command,
      previewPort: null,
      previewPid: null,
      previewHttpStatus: null,
      previewExpiresAt: null,
      previewLogs: existing.logs,
    });
  } else {
    const lease = getSandboxLease(slug);
    if (lease?.previewPid && isPidAlive(lease.previewPid)) {
      killPidGroup(lease.previewPid);
    }
    if (lease) {
      upsertSandboxLease(slug, {
        previewState: targetState,
        previewPort: null,
        previewPid: null,
        previewHttpStatus: null,
        previewExpiresAt: null,
      });
    }
  }
  return toPublicStatus(slug);
}

/**
 * Authoritative read-only status probe.
 * CRITICAL: Does NOT reset `lastActivityAt` / `previewExpiresAt` so frontend refreshes
 * or status polling can NEVER accidentally bypass the 20-minute preview inactivity lease!
 */
export async function getWorkspacePreviewStatus(rawSlug: string): Promise<PublicPreviewStatus> {
  const slug = sanitizeProjectSlug(rawSlug);
  const reg = getRegistry();
  const existing = reg.get(slug);
  if (!existing) {
    const lease = getSandboxLease(slug);
    if (lease && isPreviewLiveState(lease.previewState) && lease.previewPort && isPidAlive(lease.previewPid)) {
      const probe = await probeLocalPortHttp(lease.previewPort);
      if (probe.reachable) {
        upsertSandboxLease(slug, { previewHttpStatus: probe.status });
      }
    }
    return toPublicStatus(slug);
  }

  if (isPreviewLiveState(existing.lifecycleState)) {
    const probe = await probeLocalPortHttp(existing.port);
    if (probe.reachable) {
      if (existing.lifecycleState === "starting" || existing.lifecycleState === "restarting") {
        existing.lifecycleState = "ready";
      }
      existing.httpStatus = probe.status;
    }
  }
  return toPublicStatus(slug, existing);
}

export function listRunningWorkspacePreviews(): PublicPreviewStatus[] {
  const reg = getRegistry();
  const seen = new Set<string>();
  const out: PublicPreviewStatus[] = [];
  for (const [slug, proc] of reg.entries()) {
    seen.add(slug);
    out.push(toPublicStatus(slug, proc));
  }
  for (const lease of listSandboxLeases()) {
    if (!seen.has(lease.projectSlug)) {
      out.push(toPublicStatus(lease.projectSlug));
    }
  }
  return out;
}

/**
 * Records meaningful preview activity (actual HTTP traffic through preview-proxy or explicit user Keep-Alive),
 * extending the server-side 20-minute preview idle lease.
 */
export function touchWorkspacePreview(
  rawSlug: string,
  leaseMsOverride?: number,
): { port: number; status: PublicPreviewStatus } | null {
  const slug = sanitizeProjectSlug(rawSlug);
  const reg = getRegistry();
  const proc = reg.get(slug);
  if (proc && isPreviewLiveState(proc.lifecycleState)) {
    const now = Date.now();
    const leaseMs = leaseMsOverride ?? proc.leaseMs ?? getPreviewIdleLeaseMs();
    proc.lastActivityAt = now;
    proc.leaseMs = leaseMs;
    if (proc.lifecycleState === "ready" || proc.lifecycleState === "idle") {
      proc.lifecycleState = "active";
    }
    touchDurablePreviewActivity(slug, leaseMs);
    return { port: proc.port, status: toPublicStatus(slug, proc) };
  }

  const lease = getSandboxLease(slug);
  if (
    lease &&
    isPreviewLiveState(lease.previewState) &&
    lease.previewPort &&
    isPidAlive(lease.previewPid)
  ) {
    touchDurablePreviewActivity(slug, leaseMsOverride);
    return { port: lease.previewPort, status: toPublicStatus(slug) };
  }

  return null;
}

export async function startWorkspacePreview(
  rawSlug: string,
  customCommand?: string,
  waitReadyMs = 20_000,
  opts?: { forceRestart?: boolean; leaseMs?: number },
): Promise<PublicPreviewStatus & { ready: boolean; reconnected?: boolean; error?: string }> {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  fs.mkdirSync(/*turbopackIgnore: true*/ root, { recursive: true });

  const reg = getRegistry();
  const priorLease = getSandboxLease(slug);
  const wasSuspended =
    priorLease?.previewState === "suspended" || priorLease?.sandboxState === "suspended";

  // 1. If preview is already running & reachable (and not forceRestart + no new command), reconnect without duplicate server!
  const existing = reg.get(slug);
  if (!opts?.forceRestart && !customCommand?.trim() && existing && isPreviewLiveState(existing.lifecycleState)) {
    const probe = await probeLocalPortHttp(existing.port);
    if (probe.reachable) {
      const now = Date.now();
      existing.httpStatus = probe.status;
      existing.lastActivityAt = now;
      existing.lifecycleState = "active";
      touchDurablePreviewActivity(slug, opts?.leaseMs ?? existing.leaseMs);
      const pub = toPublicStatus(slug, existing);
      return {
        ...pub,
        error: pub.error ?? undefined,
        ready: probe.status < 500,
        reconnected: true,
      };
    }
  }

  // Enforce workspace disk quota before booting a new dev server
  const diskCheck = assertWorkspaceDiskQuota(root);
  if (!diskCheck.ok) {
    throw new Error(diskCheck.error);
  }

  // Enforce per-user preview cap (max 1 live preview per user -> cleanly stop user's older preview)
  const ownerId = getProjectOwner(slug) || "";
  if (ownerId) {
    const sameUserLive = Array.from(reg.entries())
      .filter(([otherSlug, p]) => {
        if (otherSlug === slug || !isPreviewLiveState(p.lifecycleState)) return false;
        return getProjectOwner(otherSlug) === ownerId;
      })
      .sort((a, b) => a[1].lastActivityAt - b[1].lastActivityAt);
    while (sameUserLive.length >= RESOURCE_LIMITS.maxConcurrentPreviewsPerUser) {
      const [evictSlug] = sameUserLive.shift()!;
      stopWorkspacePreview(evictSlug, "suspended");
    }
  }

  // Enforce global preview cap (max 6 live previews across host -> evict oldest idle preview first)
  const globalLive = Array.from(reg.entries())
    .filter(([otherSlug, p]) => otherSlug !== slug && isPreviewLiveState(p.lifecycleState))
    .sort((a, b) => a[1].lastActivityAt - b[1].lastActivityAt);
  while (globalLive.length >= RESOURCE_LIMITS.maxConcurrentPreviewsGlobal) {
    const [evictSlug] = globalLive.shift()!;
    stopWorkspacePreview(evictSlug, "suspended");
  }

  // Wake suspended sandbox cleanly first (preserving all files & directory structure)
  wakeWorkspaceSandbox(slug);

  // Stop any stale process for this workspace cleanly first
  stopWorkspacePreview(slug, "stopped");

  const leaseMs = Math.min(
    opts?.leaseMs ?? getPreviewIdleLeaseMs(),
    RESOURCE_LIMITS.previewHardMaxMs,
  );
  const port = await allocatePreviewPort(slug);
  const intel = await inspectWorkspaceProject(slug);

  // Reuse preserved previewCommand when restoring a suspended preview unless overridden
  const preferredCmd =
    customCommand?.trim() ||
    (wasSuspended && priorLease?.previewCommand ? priorLease.previewCommand : "");
  const command = preferredCmd
    ? buildEffectivePreviewCommand(preferredCmd, port, root, intel.framework)
    : await resolveDefaultStartCommand(slug, port);

  const initialPreviewState: PreviewLifecycleState = wasSuspended ? "restarting" : "starting";
  const now = Date.now();

  const env = applyChildMemoryCapEnv(
    buildSanitizedWorkspaceEnv(slug, {
      PORT: String(port),
      HOST: "127.0.0.1",
      HOSTNAME: "127.0.0.1",
      BROWSER: "none",
    }),
  );

  const executableCommand = wrapCommandWithResourceLimits(
    resolveVirtualWorkspacePathsInCommand(command, slug, root),
  );
  const child = spawn("bash", ["-c", executableCommand], {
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
    lifecycleState: initialPreviewState,
    exitCode: null,
    startedAt: now,
    lastActivityAt: now,
    leaseMs,
    logs: [
      wasSuspended
        ? `[Vinsin Preview] Restoring suspended preview "${command}" on 127.0.0.1:${port}…`
        : `[Vinsin Preview] Starting "${command}" on 127.0.0.1:${port}…`,
    ],
    proxyPath: `/api/coding/preview-proxy/${slug}/`,
    localUrl: `http://127.0.0.1:${port}`,
    child,
  };

  upsertSandboxLease(slug, {
    sandboxState: "active",
    previewState: initialPreviewState,
    previewCommand: command,
    previewPort: port,
    previewPid: proc.pid,
    previewStartedAt: now,
    previewLastActivityAt: now,
    previewLeaseMs: leaseMs,
    previewExpiresAt: now + leaseMs,
    previewLogs: proc.logs,
    previewError: null,
    lastWorkspaceActivityAt: now,
    suspendedAt: null,
  });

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
    proc.lifecycleState = "failed";
    proc.exitCode = 1;
    proc.error = err.message;
    proc.logs.push(`[error] ${err.message}`);
    upsertSandboxLease(slug, {
      previewState: "failed",
      previewPid: null,
      previewPort: null,
      previewExpiresAt: null,
      previewError: err.message,
      previewLogs: proc.logs,
    });
  });

  child.on("close", (code) => {
    if (
      proc.lifecycleState !== "stopped" &&
      proc.lifecycleState !== "suspended" &&
      proc.lifecycleState !== "suspending"
    ) {
      proc.lifecycleState = "failed";
      proc.exitCode = typeof code === "number" ? code : 1;
      proc.error = `Process exited with code ${proc.exitCode}`;
      proc.logs.push(`[exit] Process exited with code ${proc.exitCode}`);
      upsertSandboxLease(slug, {
        previewState: "failed",
        previewPid: null,
        previewPort: null,
        previewExpiresAt: null,
        previewError: proc.error,
        previewLogs: proc.logs,
      });
    }
  });

  reg.set(slug, proc);

  const deadline = Date.now() + Math.min(Math.max(waitReadyMs, 2_000), 30_000);
  while (Date.now() < deadline) {
    if (proc.lifecycleState === "failed") {
      return {
        ...toPublicStatus(slug, proc),
        ready: false,
        error: `Server process exited early (code ${proc.exitCode ?? 1}). Inspect logs to fix startup error.`,
      };
    }

    const probe = await probeLocalPortHttp(port);
    if (probe.reachable) {
      const readyNow = Date.now();
      proc.lifecycleState = "ready";
      proc.httpStatus = probe.status;
      proc.lastActivityAt = readyNow;
      proc.logs.push(
        `[Vinsin Preview] Ready — HTTP ${probe.status} on ${proc.proxyPath} (20m inactivity lease active)`,
      );
      upsertSandboxLease(slug, {
        sandboxState: "active",
        previewState: "ready",
        previewHttpStatus: probe.status,
        previewLastActivityAt: readyNow,
        previewExpiresAt: readyNow + leaseMs,
        previewLogs: proc.logs,
        previewError: probe.status >= 500 ? `HTTP ${probe.status}` : null,
      });
      return {
        ...toPublicStatus(slug, proc),
        ready: probe.status < 500,
        error:
          probe.status >= 500
            ? `Server responded with HTTP ${probe.status}. Check logs.`
            : undefined,
      };
    }

    await new Promise((r) => setTimeout(r, 320));
  }

  proc.lifecycleState = "failed";
  proc.error = `Server did not bind port ${port} within ${Math.round(waitReadyMs / 1000)}s.`;
  upsertSandboxLease(slug, {
    previewState: "failed",
    previewError: proc.error,
    previewLogs: proc.logs,
  });

  return {
    ...toPublicStatus(slug, proc),
    ready: false,
    error: `${proc.error} Inspect logs.`,
  };
}
