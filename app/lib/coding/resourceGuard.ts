import fs from "node:fs";
import path from "node:path";

/**
 * Single Source of Truth for Vinsin VPS Resource Protection & Auto-Shutoff Limits.
 *
 * Protects host CPU, RAM, and disk from runaway user workloads, abandoned dev servers,
 * and concurrent abuse while preserving full workspace files on disk.
 */

function envInt(name: string, fallback: number, min: number, max: number): number {
  const raw = Number(process.env[name]);
  if (!Number.isFinite(raw) || raw <= 0) return fallback;
  return Math.min(max, Math.max(min, Math.round(raw)));
}

export const RESOURCE_LIMITS = {
  // Idle & hard wall-clock auto-shutoff windows
  sandboxIdleAfterJobMs: envInt("GYRA_SANDBOX_IDLE_MS", 5 * 60 * 1000, 30_000, 60 * 60 * 1000),
  previewIdleMs: envInt("GYRA_PREVIEW_IDLE_MS", 10 * 60 * 1000, 60_000, 30 * 60 * 1000),
  previewHardMaxMs: envInt("GYRA_PREVIEW_LEASE_MS", 20 * 60 * 1000, 60_000, 30 * 60 * 1000),
  daemonIdleAfterJobMs: envInt("GYRA_DAEMON_IDLE_MS", 5 * 60 * 1000, 30_000, 30 * 60 * 1000),
  daemonHardMaxMs: envInt("GYRA_DAEMON_MAX_MS", 20 * 60 * 1000, 60_000, 60 * 60 * 1000),
  tunnelHardMaxMs: envInt("GYRA_TUNNEL_MAX_MS", 20 * 60 * 1000, 60_000, 60 * 60 * 1000),
  agentTaskHardMaxMs: envInt("GYRA_TASK_MAX_RUNTIME_MS", 12 * 60 * 1000, 60_000, 30 * 60 * 1000),
  terminalHardMaxTimeoutMs: envInt("GYRA_TERM_MAX_TIMEOUT_MS", 3 * 60 * 1000, 10_000, 10 * 60 * 1000),

  // Per-user & global concurrency ceilings
  maxConcurrentTasksPerUser: envInt("GYRA_MAX_TASKS_PER_USER", 2, 1, 10),
  maxConcurrentTasksGlobal: envInt("GYRA_MAX_GLOBAL_TASKS", 6, 1, 30),
  maxConcurrentTerminalsPerUser: envInt("GYRA_MAX_TERMS_PER_USER", 2, 1, 10),
  maxConcurrentTerminalsGlobal: envInt("GYRA_MAX_GLOBAL_TERMS", 8, 1, 32),
  maxConcurrentPreviewsPerUser: envInt("GYRA_MAX_PREVIEWS_PER_USER", 1, 1, 5),
  maxConcurrentPreviewsGlobal: envInt("GYRA_MAX_PREVIEWS_GLOBAL", 6, 1, 20),
  maxDaemonsPerWorkspace: envInt("GYRA_MAX_DAEMONS_PER_WORKSPACE", 2, 1, 8),
  maxDaemonsGlobal: envInt("GYRA_MAX_DAEMONS_GLOBAL", 8, 1, 24),
  maxTunnelsPerWorkspace: envInt("GYRA_MAX_TUNNELS_PER_WORKSPACE", 1, 1, 4),
  maxTunnelsGlobal: envInt("GYRA_MAX_TUNNELS_GLOBAL", 4, 1, 12),

  // OS-level RAM, process tree, file-size, and disk quotas
  processMaxRssMb: envInt("GYRA_MAX_PROCESS_RSS_MB", 512, 128, 2048),
  processMaxPgidProcs: envInt("GYRA_MAX_PGID_PROCS", 48, 8, 256),
  childNodeHeapMb: envInt("GYRA_CHILD_NODE_HEAP_MB", 384, 128, 1024),
  singleFileMaxBlocks512: envInt("GYRA_ULIMIT_FSIZE_BLOCKS", 204_800, 20_480, 1_048_576), // 100 MB default
  maxOpenFilesPerProc: envInt("GYRA_ULIMIT_NOFILE", 512, 128, 4096),
  workspaceMaxDiskMb: envInt("GYRA_WORKSPACE_MAX_DISK_MB", 1024, 50, 4096),
  hostMinFreeRamMb: envInt("GYRA_HOST_MIN_FREE_RAM_MB", 1500, 256, 8192),
} as const;

export interface ProcessGroupUsage {
  pgid: number;
  procCount: number;
  rssKb: number;
  rssMb: number;
}

export interface HostMemorySnapshot {
  totalMb: number;
  availableMb: number;
  underPressure: boolean;
}

/**
 * Inspects Linux `/proc` to aggregate resident memory (VmRSS) and process count
 * for a detached child process group (`pgid === child.pid`).
 */
export function measureProcessGroupUsage(pgid: number): ProcessGroupUsage {
  if (!Number.isInteger(pgid) || pgid <= 1) {
    return { pgid, procCount: 0, rssKb: 0, rssMb: 0 };
  }
  let procCount = 0;
  let rssKb = 0;
  try {
    const entries = fs.readdirSync("/proc");
    for (const entry of entries) {
      if (!/^\d+$/.test(entry)) continue;
      const pid = Number(entry);
      try {
        const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8");
        const rparen = stat.lastIndexOf(")");
        if (rparen === -1) continue;
        const fields = stat.slice(rparen + 2).split(" ");
        // field[0]=state, field[1]=ppid, field[2]=pgrp
        const pgrp = Number(fields[2]);
        if (pgrp !== pgid && pid !== pgid) continue;
        procCount += 1;

        const status = fs.readFileSync(`/proc/${pid}/status`, "utf8");
        const m = /^VmRSS:\s+(\d+)\s+kB/m.exec(status);
        if (m) rssKb += Number(m[1]);
      } catch {
        // Process exited mid-scan — ignore cleanly
      }
    }
  } catch {
    // Non-Linux or /proc unavailable
  }
  return {
    pgid,
    procCount,
    rssKb,
    rssMb: Math.round((rssKb / 1024) * 10) / 10,
  };
}

/**
 * Checks whether a process group exceeds Vinsin's per-workload RAM or child-process cap.
 */
export function checkProcessGroupExceeded(
  pgid: number,
  maxRssMb = RESOURCE_LIMITS.processMaxRssMb,
  maxProcs = RESOURCE_LIMITS.processMaxPgidProcs,
): { exceeded: boolean; reason?: string; usage: ProcessGroupUsage } {
  const usage = measureProcessGroupUsage(pgid);
  if (usage.rssMb > maxRssMb) {
    return {
      exceeded: true,
      reason: `Exceeded ${maxRssMb} MB memory cap (used ${usage.rssMb} MB)`,
      usage,
    };
  }
  if (usage.procCount > maxProcs) {
    return {
      exceeded: true,
      reason: `Exceeded ${maxProcs} child process limit (spawned ${usage.procCount})`,
      usage,
    };
  }
  return { exceeded: false, usage };
}

/**
 * Reads `/proc/meminfo` to detect host RAM pressure before the VPS can OOM.
 */
export function getHostMemorySnapshot(): HostMemorySnapshot {
  try {
    const raw = fs.readFileSync("/proc/meminfo", "utf8");
    const totalMatch = /^MemTotal:\s+(\d+)\s+kB/m.exec(raw);
    const availMatch = /^MemAvailable:\s+(\d+)\s+kB/m.exec(raw);
    const totalMb = totalMatch ? Math.round(Number(totalMatch[1]) / 1024) : 0;
    const availableMb = availMatch ? Math.round(Number(availMatch[1]) / 1024) : totalMb;
    return {
      totalMb,
      availableMb,
      underPressure: totalMb > 0 && availableMb < RESOURCE_LIMITS.hostMinFreeRamMb,
    };
  } catch {
    return { totalMb: 0, availableMb: 0, underPressure: false };
  }
}

/**
 * Wraps a workspace shell command with strictly per-process OS resource caps:
 * - `ulimit -c 0`: disable core dumps
 * - `ulimit -f <blocks>`: cap max single file size written (default 100 MB)
 * - `ulimit -n <fds>`: cap open file descriptors (default 512)
 * - `renice`/`nice` semantics handled cleanly without breaking compound shell commands
 */
export function wrapCommandWithResourceLimits(command: string): string {
  const fsize = RESOURCE_LIMITS.singleFileMaxBlocks512;
  const nofile = RESOURCE_LIMITS.maxOpenFilesPerProc;
  // Set per-process limits in the subshell before executing user command.
  // Avoid `ulimit -u` (RLIMIT_NPROC) because Linux enforces it per-UID across all host services.
  const prelude = `ulimit -c 0 2>/dev/null; ulimit -f ${fsize} 2>/dev/null; ulimit -n ${nofile} 2>/dev/null;`;
  return `${prelude} ${command}`;
}

/**
 * Adds safe child-process memory caps to workspace env (e.g. Node V8 heap cap)
 * so user dev servers/scripts never consume unbounded host RAM.
 */
export function applyChildMemoryCapEnv(
  env: Record<string, string | undefined>,
): NodeJS.ProcessEnv {
  const heapFlag = `--max-old-space-size=${RESOURCE_LIMITS.childNodeHeapMb}`;
  const existing = String(env.NODE_OPTIONS || "").trim();
  const nextNodeOptions = existing.includes("--max-old-space-size")
    ? existing
    : existing
      ? `${existing} ${heapFlag}`
      : heapFlag;
  return {
    NODE_ENV: process.env.NODE_ENV || "production",
    ...env,
    NODE_OPTIONS: nextNodeOptions,
    UV_THREADPOOL_SIZE: env.UV_THREADPOOL_SIZE || "2",
    PYTHONDONTWRITEBYTECODE: "1",
  } as unknown as NodeJS.ProcessEnv;
}

/**
 * Computes recursive disk usage of a workspace directory (bounded walk to stay fast).
 */
export function measureDirectoryBytes(dirPath: string, maxEntries = 15_000): {
  bytes: number;
  mb: number;
  entries: number;
  capped: boolean;
} {
  let bytes = 0;
  let entries = 0;
  let capped = false;
  if (!fs.existsSync(dirPath)) {
    return { bytes: 0, mb: 0, entries: 0, capped: false };
  }

  const stack = [dirPath];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    let list: fs.Dirent[];
    try {
      list = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const item of list) {
      entries += 1;
      if (entries > maxEntries) {
        capped = true;
        break;
      }
      const full = path.join(cur, item.name);
      if (item.isSymbolicLink()) continue;
      if (item.isDirectory()) {
        stack.push(full);
      } else if (item.isFile()) {
        try {
          bytes += fs.statSync(full).size;
        } catch {
          // ignore
        }
      }
    }
    if (capped) break;
  }

  return {
    bytes,
    mb: Math.round((bytes / (1024 * 1024)) * 10) / 10,
    entries,
    capped,
  };
}

/**
 * Enforces the per-workspace disk quota before writes/uploads/commands.
 */
export function assertWorkspaceDiskQuota(
  workspaceRoot: string,
  additionalBytes = 0,
  maxMb = RESOURCE_LIMITS.workspaceMaxDiskMb,
): { ok: true; usedMb: number; maxMb: number } | { ok: false; usedMb: number; maxMb: number; error: string } {
  const usage = measureDirectoryBytes(workspaceRoot);
  const projectedMb = Math.round(((usage.bytes + Math.max(0, additionalBytes)) / (1024 * 1024)) * 10) / 10;
  if (projectedMb > maxMb) {
    return {
      ok: false,
      usedMb: usage.mb,
      maxMb,
      error: `Workspace disk quota exceeded (${projectedMb} MB / ${maxMb} MB limit). Remove unused files or build artifacts to free space.`,
    };
  }
  return { ok: true, usedMb: usage.mb, maxMb };
}

/**
 * Friendly public summary of active platform limits for health / status diagnostics.
 */
export function getPublicResourceLimitsSummary() {
  return {
    sandboxIdleAutoOffMin: Math.round(RESOURCE_LIMITS.sandboxIdleAfterJobMs / 60000),
    previewIdleAutoOffMin: Math.round(RESOURCE_LIMITS.previewIdleMs / 60000),
    previewMaxRuntimeMin: Math.round(RESOURCE_LIMITS.previewHardMaxMs / 60000),
    daemonIdleAutoOffMin: Math.round(RESOURCE_LIMITS.daemonIdleAfterJobMs / 60000),
    daemonMaxRuntimeMin: Math.round(RESOURCE_LIMITS.daemonHardMaxMs / 60000),
    tunnelMaxRuntimeMin: Math.round(RESOURCE_LIMITS.tunnelHardMaxMs / 60000),
    agentTaskMaxRuntimeMin: Math.round(RESOURCE_LIMITS.agentTaskHardMaxMs / 60000),
    terminalMaxTimeoutSec: Math.round(RESOURCE_LIMITS.terminalHardMaxTimeoutMs / 1000),
    maxConcurrentTasksPerUser: RESOURCE_LIMITS.maxConcurrentTasksPerUser,
    maxConcurrentTerminalsPerUser: RESOURCE_LIMITS.maxConcurrentTerminalsPerUser,
    maxConcurrentPreviewsPerUser: RESOURCE_LIMITS.maxConcurrentPreviewsPerUser,
    maxConcurrentPreviewsGlobal: RESOURCE_LIMITS.maxConcurrentPreviewsGlobal,
    maxDaemonsPerWorkspace: RESOURCE_LIMITS.maxDaemonsPerWorkspace,
    maxDaemonsGlobal: RESOURCE_LIMITS.maxDaemonsGlobal,
    processMaxRssMb: RESOURCE_LIMITS.processMaxRssMb,
    workspaceMaxDiskMb: RESOURCE_LIMITS.workspaceMaxDiskMb,
    hostMemory: getHostMemorySnapshot(),
  };
}
