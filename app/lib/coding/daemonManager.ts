import { spawn, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import {
  applyChildMemoryCapEnv,
  assertWorkspaceDiskQuota,
  checkProcessGroupExceeded,
  RESOURCE_LIMITS,
  wrapCommandWithResourceLimits,
} from "./resourceGuard";
import { scrubWorkspaceSecretValues } from "./secretsVault";
import {
  buildSanitizedWorkspaceEnv,
  resolveProjectRoot,
  resolveVirtualWorkspacePathsInCommand,
  sanitizeOutputPaths,
  sanitizeProjectSlug,
} from "./vpsFs";

const MAX_DAEMON_LOG_LINES = 1000;

export interface DaemonLogEntry {
  seq: number;
  stream: "stdout" | "stderr" | "system";
  timestamp: string;
  line: string;
}

interface ManagedDaemonProcess {
  id: string;
  name: string;
  slug: string;
  command: string;
  pid: number;
  status: "running" | "exited" | "stopped" | "crashed";
  exitCode: number | null;
  signal: string | null;
  startedAt: number;
  lastActivityAt: number;
  endedAt: number | null;
  stopReason?: string;
  logSeq: number;
  logs: DaemonLogEntry[];
  child: ChildProcess;
}

export interface PublicDaemonSummary {
  id: string;
  name: string;
  project: string;
  command: string;
  pid: number;
  status: "running" | "exited" | "stopped" | "crashed";
  exitCode: number | null;
  signal: string | null;
  uptimeSec: number;
  bufferedLines: number;
  startedAt: string;
}

declare global {
  // eslint-disable-next-line no-var
  var __gyraWorkspaceDaemons: Map<string, ManagedDaemonProcess> | undefined;
}

function getDaemonRegistry(): Map<string, ManagedDaemonProcess> {
  if (!globalThis.__gyraWorkspaceDaemons) {
    globalThis.__gyraWorkspaceDaemons = new Map<string, ManagedDaemonProcess>();
  }
  return globalThis.__gyraWorkspaceDaemons;
}

function killDaemonProcessGroup(child: ChildProcess, sig: NodeJS.Signals = "SIGTERM"): void {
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
}

function toPublicSummary(d: ManagedDaemonProcess): PublicDaemonSummary {
  const endRef = d.endedAt ?? Date.now();
  return {
    id: d.id,
    name: d.name,
    project: d.slug,
    command: d.command,
    pid: d.pid,
    status: d.status,
    exitCode: d.exitCode,
    signal: d.signal,
    uptimeSec: Math.max(0, Math.round((endRef - d.startedAt) / 1000)),
    bufferedLines: d.logs.length,
    startedAt: new Date(d.startedAt).toISOString(),
  };
}

export async function startWorkspaceDaemon(input: {
  slug: string;
  command: string;
  name?: string;
  extraEnv?: Record<string, string>;
  startupWaitMs?: number;
}): Promise<{
  daemon: PublicDaemonSummary;
  initialLogs: string[];
}> {
  const slug = sanitizeProjectSlug(input.slug);
  const root = resolveProjectRoot(slug);
  fs.mkdirSync(root, { recursive: true });
  const command = (input.command || "").trim();
  if (!command) {
    throw new Error("start_daemon requires a non-empty command.");
  }

  const reg = getDaemonRegistry();
  const cleanName = (input.name || command.split(/\s+/)[0] || "worker")
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .slice(0, 48);

  // If a running daemon in the same workspace has the exact same name, stop it cleanly before replacing
  for (const existing of reg.values()) {
    if (existing.slug === slug && existing.name === cleanName && existing.status === "running") {
      await stopWorkspaceDaemon(slug, existing.id);
    }
  }

  const diskCheck = assertWorkspaceDiskQuota(root);
  if (!diskCheck.ok) {
    throw new Error(diskCheck.error);
  }

  const runningForSlug = Array.from(reg.values()).filter(
    (d) => d.slug === slug && d.status === "running",
  );
  if (runningForSlug.length >= RESOURCE_LIMITS.maxDaemonsPerWorkspace) {
    throw new Error(
      `Workspace "${slug}" reached the limit of ${RESOURCE_LIMITS.maxDaemonsPerWorkspace} running background daemons. Stop an unused daemon first.`,
    );
  }

  const runningGlobal = Array.from(reg.values()).filter((d) => d.status === "running");
  if (runningGlobal.length >= RESOURCE_LIMITS.maxDaemonsGlobal) {
    throw new Error(
      `Server reached its global limit of ${RESOURCE_LIMITS.maxDaemonsGlobal} background daemons. Please stop an unused process or retry shortly.`,
    );
  }

  const id = `dmn-${cleanName.slice(0, 18)}-${crypto.randomBytes(3).toString("hex")}`;
  const childEnv = applyChildMemoryCapEnv(buildSanitizedWorkspaceEnv(slug, input.extraEnv));
  const executableCommand = wrapCommandWithResourceLimits(
    resolveVirtualWorkspacePathsInCommand(command, slug, root),
  );
  const child = spawn("bash", ["-c", executableCommand], {
    cwd: root,
    env: childEnv,
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });

  const now = Date.now();
  const proc: ManagedDaemonProcess = {
    id,
    name: cleanName,
    slug,
    command,
    pid: child.pid ?? 0,
    status: "running",
    exitCode: null,
    signal: null,
    startedAt: now,
    lastActivityAt: now,
    endedAt: null,
    logSeq: 0,
    logs: [],
    child,
  };

  const pushLines = (stream: "stdout" | "stderr" | "system", rawText: string) => {
    const pathSafe = sanitizeOutputPaths(rawText, slug);
    const secretSafe = scrubWorkspaceSecretValues(pathSafe, slug);
    for (const line of secretSafe.split(/\r?\n/)) {
      if (!line.length) continue;
      proc.logSeq += 1;
      proc.logs.push({
        seq: proc.logSeq,
        stream,
        timestamp: new Date().toISOString(),
        line: line.slice(0, 1200),
      });
      if (proc.logs.length > MAX_DAEMON_LOG_LINES) {
        proc.logs.splice(0, proc.logs.length - MAX_DAEMON_LOG_LINES);
      }
    }
  };

  pushLines("system", `Started daemon "${cleanName}" (pid=${proc.pid}): ${command}`);

  child.stdout?.on("data", (buf: Buffer) => pushLines("stdout", buf.toString("utf8")));
  child.stderr?.on("data", (buf: Buffer) => pushLines("stderr", buf.toString("utf8")));

  child.on("error", (err) => {
    proc.status = "crashed";
    proc.exitCode = 1;
    proc.endedAt = Date.now();
    pushLines("system", `Spawn error: ${err.message}`);
  });

  child.on("close", (code, sig) => {
    proc.endedAt = Date.now();
    proc.exitCode = typeof code === "number" ? code : null;
    proc.signal = sig ? String(sig) : null;
    if (proc.status !== "stopped") {
      proc.status = code === 0 ? "exited" : "crashed";
    }
    pushLines("system", `Process exited (status=${proc.status}, code=${String(code)}, signal=${String(sig)})`);
  });

  reg.set(id, proc);

  const waitMs = Math.min(Math.max(input.startupWaitMs ?? 450, 50), 4000);
  await new Promise((r) => setTimeout(r, waitMs));

  return {
    daemon: toPublicSummary(proc),
    initialLogs: proc.logs.slice(-30).map((l) => `[${l.stream}] ${l.line}`),
  };
}

export function readWorkspaceDaemonLogs(
  rawSlug: string,
  daemonIdOrName: string,
  opts?: { tailLines?: number; stream?: "all" | "stdout" | "stderr"; sinceSeq?: number },
): {
  daemon: PublicDaemonSummary;
  latestSeq: number;
  lines: DaemonLogEntry[];
  formatted: string;
} {
  const slug = sanitizeProjectSlug(rawSlug);
  const reg = getDaemonRegistry();
  const target =
    reg.get(daemonIdOrName) ??
    Array.from(reg.values())
      .reverse()
      .find((d) => d.slug === slug && (d.id === daemonIdOrName || d.name === daemonIdOrName));

  if (!target || target.slug !== slug) {
    throw new Error(`Daemon "${daemonIdOrName}" not found in workspace "${slug}".`);
  }

  const tail = Math.min(Math.max(opts?.tailLines ?? 120, 1), MAX_DAEMON_LOG_LINES);
  let filtered = target.logs;
  if (opts?.stream && opts.stream !== "all") {
    filtered = filtered.filter((l) => l.stream === opts.stream || l.stream === "system");
  }
  if (typeof opts?.sinceSeq === "number") {
    filtered = filtered.filter((l) => l.seq > opts.sinceSeq!);
  }
  const sliced = filtered.slice(-tail);
  const formatted = sliced
    .map((l) => `${l.timestamp.slice(11, 19)} [${l.stream}] ${l.line}`)
    .join("\n");

  return {
    daemon: toPublicSummary(target),
    latestSeq: target.logSeq,
    lines: sliced,
    formatted,
  };
}

export async function stopWorkspaceDaemon(
  rawSlug: string,
  daemonIdOrName: string,
): Promise<{ stopped: boolean; daemon: PublicDaemonSummary }> {
  const slug = sanitizeProjectSlug(rawSlug);
  const reg = getDaemonRegistry();
  const target =
    reg.get(daemonIdOrName) ??
    Array.from(reg.values())
      .reverse()
      .find((d) => d.slug === slug && (d.id === daemonIdOrName || d.name === daemonIdOrName));

  if (!target || target.slug !== slug) {
    throw new Error(`Daemon "${daemonIdOrName}" not found in workspace "${slug}".`);
  }

  if (target.status === "running") {
    target.status = "stopped";
    target.endedAt = Date.now();
    killDaemonProcessGroup(target.child, "SIGTERM");
    await new Promise((r) => setTimeout(r, 250));
    killDaemonProcessGroup(target.child, "SIGKILL");
  }

  return {
    stopped: true,
    daemon: toPublicSummary(target),
  };
}

export function listWorkspaceDaemons(rawSlug?: string): PublicDaemonSummary[] {
  const reg = getDaemonRegistry();
  const slug = rawSlug ? sanitizeProjectSlug(rawSlug) : null;
  return Array.from(reg.values())
    .filter((d) => !slug || d.slug === slug)
    .map(toPublicSummary);
}

export async function stopAllWorkspaceDaemons(rawSlug: string): Promise<number> {
  const slug = sanitizeProjectSlug(rawSlug);
  const reg = getDaemonRegistry();
  let stoppedCount = 0;
  for (const d of reg.values()) {
    if (d.slug === slug && d.status === "running") {
      await stopWorkspaceDaemon(slug, d.id);
      stoppedCount += 1;
    }
  }
  return stoppedCount;
}

/**
 * Authoritative daemon watchdog sweep:
 * - Stops daemons whose workspace has been idle past `daemonIdleAfterJobMs` (default 5m)
 * - Stops daemons exceeding `daemonHardMaxMs` (default 20m hard ceiling)
 * - Kills daemons exceeding per-process RAM or child-process limits
 * - Evicts oldest running daemons immediately if host RAM is under pressure
 */
export async function sweepWorkspaceDaemons(opts: {
  now?: number;
  isWorkspaceBusy?: (slug: string) => boolean;
  underMemoryPressure?: boolean;
}): Promise<{ stoppedIds: string[]; reasons: Record<string, string> }> {
  const now = opts.now ?? Date.now();
  const reg = getDaemonRegistry();
  const stoppedIds: string[] = [];
  const reasons: Record<string, string> = {};

  const running = Array.from(reg.values())
    .filter((d) => d.status === "running")
    .sort((a, b) => a.startedAt - b.startedAt);

  for (const d of running) {
    let reason: string | null = null;
    const busy = opts.isWorkspaceBusy ? opts.isWorkspaceBusy(d.slug) : false;
    if (busy) {
      d.lastActivityAt = now;
    }

    const lifetimeMs = now - d.startedAt;
    const idleMs = now - d.lastActivityAt;

    if (lifetimeMs >= RESOURCE_LIMITS.daemonHardMaxMs) {
      reason = `Auto-stopped after ${Math.round(RESOURCE_LIMITS.daemonHardMaxMs / 60000)}m max background runtime`;
    } else if (!busy && idleMs >= RESOURCE_LIMITS.daemonIdleAfterJobMs) {
      reason = `Auto-stopped after ${Math.round(RESOURCE_LIMITS.daemonIdleAfterJobMs / 60000)}m post-job inactivity`;
    } else if (d.pid > 0) {
      const check = checkProcessGroupExceeded(d.pid);
      if (check.exceeded) {
        reason = `Stopped by resource guard: ${check.reason}`;
      }
    }

    if (!reason && opts.underMemoryPressure) {
      reason = "Stopped to protect host memory under high server load";
    }

    if (reason) {
      d.stopReason = reason;
      d.logs.push({
        seq: ++d.logSeq,
        stream: "system",
        timestamp: new Date(now).toISOString(),
        line: `[Vinsin Resource Guard] ${reason}`,
      });
      await stopWorkspaceDaemon(d.slug, d.id);
      stoppedIds.push(d.id);
      reasons[d.id] = reason;
    }
  }

  return { stoppedIds, reasons };
}
