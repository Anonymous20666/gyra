import { EventEmitter } from "node:events";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { AgentRun } from "@/app/design-lab/data/prototypeEngine";
import {
  applyAgUiEventToRun,
  createPendingLiveAgentRun,
  type AgUiParsedEvent,
} from "@/app/design-lab/data/liveWorkspaceAdapter";
import type { ExecutionModeKind } from "./capabilityRegistry";
import {
  runDurableAgentExecution,
  type IncomingAgentMessage,
} from "./durableAgentRunner";
import type { TaskBudgetLimits } from "./usageBudget";
import {
  appendDurableTaskEvent,
  appendDurableTerminalChunk,
  createOrGetDurableAgentTask,
  createOrGetDurableTerminalJob,
  finishDurableTerminalJob,
  getDurableAgentTask,
  getDurableTaskEventsAfter,
  getDurableTerminalEventsAfter,
  getDurableTerminalJob,
  listConversationTasks,
  listProjectTerminalJobs,
  setDurableTerminalJobPid,
  updateTaskHeartbeat,
  type DurableAgentTaskRecord,
  type DurableTerminalJobRecord,
} from "./runtimeDb";
import {
  applyChildMemoryCapEnv,
  assertWorkspaceDiskQuota,
  checkProcessGroupExceeded,
  RESOURCE_LIMITS,
  wrapCommandWithResourceLimits,
} from "./resourceGuard";
import {
  buildSanitizedWorkspaceEnv,
  resolveProjectRoot,
  resolveVirtualWorkspacePathsInCommand,
  sanitizeOutputPaths,
  sanitizeProjectSlug,
} from "./vpsFs";

export class ResourceQuotaError extends Error {
  statusCode = 429;
  constructor(message: string) {
    super(message);
    this.name = "ResourceQuotaError";
  }
}

export interface SubmitDurableTaskInput {
  clientRequestId?: string;
  userId?: string;
  conversationId: string;
  projectSlug: string;
  allowCrossProject?: boolean;
  folderPrefix?: string;
  mode: ExecutionModeKind;
  autonomy: "supervised" | "balanced" | "autonomous";
  modelId?: string;
  modelLabel?: string;
  messages: IncomingAgentMessage[];
  forwardedHeaders?: Record<string, string>;
  budget?: TaskBudgetLimits;
  webSearchEnabled?: boolean;
  memoryEnabled?: boolean;
}

export interface TaskSteerEntry {
  id: string;
  text: string;
  createdAt: number;
  status: "pending" | "consumed" | "withdrawn";
}

interface ActiveTaskHandle {
  taskId: string;
  userId: string;
  startedAt: number;
  abortController: AbortController;
  snapshot: AgentRun;
  projectSlug: string;
  heartbeatTimer: NodeJS.Timeout;
  maxRuntimeTimer: NodeJS.Timeout;
  steers: TaskSteerEntry[];
  emitAndPersist: (ev: Record<string, unknown>) => void;
}

interface ActiveTerminalHandle {
  jobId: string;
  userId: string;
  slug: string;
  startedAt: number;
  pid: number;
  kill: (reason?: string) => void;
}

declare global {
  // eslint-disable-next-line no-var
  var __gyraTaskBus: EventEmitter | undefined;
  // eslint-disable-next-line no-var
  var __gyraActiveTasks: Map<string, ActiveTaskHandle> | undefined;
  // eslint-disable-next-line no-var
  var __gyraActiveTerminals: Map<string, ActiveTerminalHandle> | undefined;
}

function getBus(): EventEmitter {
  if (!globalThis.__gyraTaskBus) {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(200);
    globalThis.__gyraTaskBus = emitter;
  }
  return globalThis.__gyraTaskBus;
}

function getActiveTasks(): Map<string, ActiveTaskHandle> {
  if (!globalThis.__gyraActiveTasks) {
    globalThis.__gyraActiveTasks = new Map<string, ActiveTaskHandle>();
  }
  return globalThis.__gyraActiveTasks;
}

function getActiveTerminals(): Map<string, ActiveTerminalHandle> {
  if (!globalThis.__gyraActiveTerminals) {
    globalThis.__gyraActiveTerminals = new Map<string, ActiveTerminalHandle>();
  }
  return globalThis.__gyraActiveTerminals;
}

export function isTaskTerminal(status: DurableAgentTaskRecord["status"]): boolean {
  return (
    status === "completed" ||
    status === "failed" ||
    status === "cancelled" ||
    status === "waiting_approval"
  );
}

/**
 * Idempotently creates (or retrieves an existing) durable agent task and launches
 * its execution in the background completely detached from any browser HTTP socket.
 */
export function submitDurableAgentTask(input: SubmitDurableTaskInput): {
  task: DurableAgentTaskRecord;
  deduplicated: boolean;
} {
  const lastUserTurn = [...input.messages].reverse().find((m) => m.role !== "assistant");
  const promptText = lastUserTurn?.content?.trim() || "Continue workspace task";
  const slug = sanitizeProjectSlug(input.projectSlug);
  const uiMode: "build" | "plan" = input.mode === "plan" ? "plan" : "build";
  const initialSnapshot = createPendingLiveAgentRun({
    id: `task-init-${Date.now()}`,
    prompt: promptText,
    mode: uiMode,
    modelLabel: input.modelLabel || "Vinsin Max",
  });

  const { task, deduplicated } = createOrGetDurableAgentTask({
    clientRequestId: input.clientRequestId,
    userId: input.userId,
    conversationId: input.conversationId,
    projectSlug: slug,
    prompt: promptText,
    mode: input.mode,
    autonomy: input.autonomy,
    modelId: input.modelId || "",
    modelLabel: input.modelLabel || "Vinsin Max",
    initialSnapshot,
  });

  if (deduplicated) {
    return { task, deduplicated: true };
  }

  const activeMap = getActiveTasks();
  if (activeMap.has(task.id)) {
    return { task, deduplicated: true };
  }

  // Enforce per-user and global concurrent agent task limits before launching new execution
  const cleanUserId = (input.userId || "").trim();
  const activeHandles = Array.from(activeMap.values());
  if (cleanUserId) {
    const userActiveCount = activeHandles.filter((h) => h.userId === cleanUserId).length;
    if (userActiveCount >= RESOURCE_LIMITS.maxConcurrentTasksPerUser) {
      throw new ResourceQuotaError(
        `You already have ${userActiveCount} active agent runs (max ${RESOURCE_LIMITS.maxConcurrentTasksPerUser}). Wait for one to finish or stop it before starting another.`,
      );
    }
  }
  if (activeHandles.length >= RESOURCE_LIMITS.maxConcurrentTasksGlobal) {
    throw new ResourceQuotaError(
      `Server is currently at max agent concurrency (${RESOURCE_LIMITS.maxConcurrentTasksGlobal}). Please retry in a moment.`,
    );
  }

  const abortController = new AbortController();
  let currentSnapshot: AgentRun = task.snapshot ?? { ...initialSnapshot, id: task.id };

  const heartbeatTimer = setInterval(() => {
    updateTaskHeartbeat(task.id);
  }, 5_000);
  heartbeatTimer.unref?.();

  const maxRuntimeTimer = setTimeout(() => {
    if (!abortController.signal.aborted) {
      abortController.abort(
        new Error(
          `Auto-stopped after ${Math.round(RESOURCE_LIMITS.agentTaskHardMaxMs / 60000)}m maximum single-run runtime limit.`,
        ),
      );
    }
  }, RESOURCE_LIMITS.agentTaskHardMaxMs);
  maxRuntimeTimer.unref?.();

  const bus = getBus();
  const handle: ActiveTaskHandle = {
    taskId: task.id,
    userId: cleanUserId,
    startedAt: Date.now(),
    abortController,
    snapshot: currentSnapshot,
    projectSlug: slug,
    heartbeatTimer,
    maxRuntimeTimer,
    steers: [],
    emitAndPersist: () => {},
  };

  const emitAndPersist = (ev: Record<string, unknown>) => {
    const evType = String(ev.type ?? "");
    currentSnapshot = applyAgUiEventToRun(
      currentSnapshot,
      ev as AgUiParsedEvent,
      handle.projectSlug,
    );
    handle.snapshot = currentSnapshot;

    let statusPatch:
      | {
          status?: DurableAgentTaskRecord["status"];
          executionPhase?: string;
          errorMessage?: string | null;
          completed?: boolean;
        }
      | undefined;

    if (evType === "RUN_FINISHED") {
      const paused = Boolean(ev.pausedForApproval);
      statusPatch = {
        status: paused ? "waiting_approval" : "completed",
        executionPhase: paused ? "waiting_approval" : "completed",
        completed: true,
      };
    } else if (evType === "RUN_ERROR") {
      const cancelled = Boolean(ev.cancelled);
      statusPatch = {
        status: cancelled ? "cancelled" : "failed",
        executionPhase: cancelled ? "cancelled" : "failed",
        errorMessage: typeof ev.message === "string" ? ev.message : "Agent execution failed.",
        completed: true,
      };
    } else if (evType === "CUSTOM" && ev.name === "gyra:exec_phase") {
      const val = ev.value as { phase?: string; activeProjectSlug?: string } | undefined;
      if (val?.activeProjectSlug) handle.projectSlug = val.activeProjectSlug;
      if (val?.phase) {
        statusPatch = { executionPhase: val.phase };
      }
    }

    const persisted = appendDurableTaskEvent(task.id, ev, currentSnapshot, statusPatch);
    bus.emit(`task:${task.id}`, persisted);
  };
  handle.emitAndPersist = emitAndPersist;
  activeMap.set(task.id, handle);

  // Launch background execution strictly decoupled from caller HTTP request!
  void (async () => {
    try {
      await runDurableAgentExecution({
        taskId: task.id,
        projectSlug: slug,
        userId: input.userId,
        conversationId: task.conversationId,
        allowCrossProject: input.allowCrossProject,
        folderPrefix: input.folderPrefix,
        mode: input.mode,
        autonomy: input.autonomy,
        modelId: input.modelId,
        messages: input.messages,
        forwardedHeaders: input.forwardedHeaders,
        budget: input.budget,
        webSearchEnabled: input.webSearchEnabled,
        memoryEnabled: input.memoryEnabled,
        taskSignal: abortController.signal,
        emitEvent: emitAndPersist,
        consumePendingSteers: () => consumePendingTaskSteers(task.id),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unexpected worker failure";
      emitAndPersist({
        type: "RUN_ERROR",
        cancelled: abortController.signal.aborted,
        message: msg,
      });
    } finally {
      clearInterval(heartbeatTimer);
      clearTimeout(maxRuntimeTimer);
      activeMap.delete(task.id);
      bus.emit(`task-done:${task.id}`);
    }
  })();

  return { task, deduplicated: false };
}

/**
 * Live-steer a currently running durable task WITHOUT cancelling or restarting it.
 * The steering instruction stays reversible (`status: "pending"`) until the agent
 * absorbs it at the next tool/step boundary.
 */
export function enqueueTaskSteer(
  taskId: string,
  input: { id?: string; text: string },
): {
  ok: boolean;
  steerId: string;
  status: "pending" | "not_running";
  text?: string;
  error?: string;
} {
  const cleanText = String(input.text ?? "").trim();
  const steerId =
    (input.id && input.id.trim()) ||
    `steer-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  if (!cleanText) {
    return { ok: false, steerId, status: "not_running", error: "Steering text is required." };
  }
  const active = getActiveTasks().get(taskId);
  if (!active || active.abortController.signal.aborted) {
    return {
      ok: false,
      steerId,
      status: "not_running",
      error: "Task is no longer actively running.",
    };
  }
  const existing = active.steers.find((s) => s.id === steerId);
  if (existing && existing.status === "pending") {
    existing.text = cleanText;
    return { ok: true, steerId, status: "pending", text: cleanText };
  }
  active.steers.push({
    id: steerId,
    text: cleanText,
    createdAt: Date.now(),
    status: "pending",
  });
  active.emitAndPersist({
    type: "CUSTOM",
    name: "gyra:steer_queued",
    value: { steerId, text: cleanText },
  });
  return { ok: true, steerId, status: "pending", text: cleanText };
}

/**
 * Atomically withdraw a pending steering instruction before the agent absorbs it.
 * Returns `withdrawn: true` + original `text` if still pending, or `alreadyConsumed: true`
 * if the agent already incorporated it into an active step.
 */
export function withdrawTaskSteer(
  taskId: string,
  steerId: string,
): {
  ok: boolean;
  withdrawn: boolean;
  alreadyConsumed: boolean;
  text?: string;
} {
  const active = getActiveTasks().get(taskId);
  if (!active) {
    return { ok: true, withdrawn: false, alreadyConsumed: false };
  }
  const entry = active.steers.find((s) => s.id === steerId);
  if (!entry) {
    return { ok: true, withdrawn: false, alreadyConsumed: false };
  }
  if (entry.status === "consumed") {
    return { ok: true, withdrawn: false, alreadyConsumed: true, text: entry.text };
  }
  if (entry.status === "withdrawn") {
    return { ok: true, withdrawn: true, alreadyConsumed: false, text: entry.text };
  }
  entry.status = "withdrawn";
  active.emitAndPersist({
    type: "CUSTOM",
    name: "gyra:steer_withdrawn",
    value: { steerId },
  });
  return { ok: true, withdrawn: true, alreadyConsumed: false, text: entry.text };
}

/**
 * Atomically consumes all pending steering instructions for an active task, marks them
 * `consumed`, and emits `gyra:steer_applied` so the UI clears the pending steer chip
 * and logs a calm chronological steer note in the run timeline.
 */
export function consumePendingTaskSteers(
  taskId: string,
): Array<{ id: string; text: string }> {
  const active = getActiveTasks().get(taskId);
  if (!active) return [];
  const pending = active.steers.filter((s) => s.status === "pending");
  if (pending.length === 0) return [];
  for (const s of pending) {
    s.status = "consumed";
  }
  const items = pending.map((s) => ({ id: s.id, text: s.text }));
  const combinedText = items.map((s) => s.text).join("\n");
  active.emitAndPersist({
    type: "CUSTOM",
    name: "gyra:steer_applied",
    value: {
      steerIds: items.map((s) => s.id),
      text: combinedText,
      items,
    },
  });
  return items;
}

/**
 * Explicit user cancellation — the ONLY action that aborts an active agent task.
 */
export function cancelDurableAgentTask(taskId: string): {
  ok: boolean;
  status: string;
  wasRunning: boolean;
} {
  const active = getActiveTasks().get(taskId);
  if (active) {
    active.abortController.abort();
    return { ok: true, status: "cancelling", wasRunning: true };
  }
  const existing = getDurableAgentTask(taskId);
  if (!existing) {
    return { ok: false, status: "not_found", wasRunning: false };
  }
  if (!isTaskTerminal(existing.status)) {
    const snap = existing.snapshot
      ? { ...existing.snapshot, status: "error" as const, errorMessage: "Run stopped by user." }
      : null;
    appendDurableTaskEvent(
      taskId,
      { type: "RUN_ERROR", cancelled: true, message: "Run stopped by user." },
      snap,
      { status: "cancelled", executionPhase: "cancelled", errorMessage: "Run stopped by user.", completed: true },
    );
    return { ok: true, status: "cancelled", wasRunning: true };
  }
  return { ok: true, status: existing.status, wasRunning: false };
}

/**
 * Creates a resumable SSE ReadableStream for a durable task starting strictly AFTER `afterSeq`.
 * Disconnecting the browser closes ONLY this subscriber stream — never the underlying task!
 */
export function createTaskSseStream(params: {
  taskId: string;
  afterSeq: number;
  deduplicated?: boolean;
  includeSnapshotFirst?: boolean;
}): ReadableStream<Uint8Array> {
  const { taskId, afterSeq, deduplicated = false, includeSnapshotFirst = false } = params;
  const encoder = new TextEncoder();
  const bus = getBus();

  let cleanup: (() => void) | null = null;

  return new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let lastSentSeq = Math.max(0, afterSeq);

      const safeEnqueue = (raw: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(raw));
        } catch {
          closed = true;
          cleanup?.();
        }
      };

      const sendEventFrame = (seq: number, payload: Record<string, unknown>) => {
        if (seq > 0 && seq <= lastSentSeq) return;
        if (seq > 0) lastSentSeq = seq;
        const idLine = seq > 0 ? `id: ${seq}\n` : "";
        safeEnqueue(`${idLine}data: ${JSON.stringify(payload)}\n\n`);
      };

      // Open SSE frame immediately so proxies & mobile networks never buffer
      safeEnqueue(`: gyra-durable-stream-open\n\n`);

      const task = getDurableAgentTask(taskId);
      if (!task) {
        sendEventFrame(0, {
          type: "RUN_ERROR",
          message: `Task "${taskId}" not found.`,
        });
        closed = true;
        try {
          controller.close();
        } catch {
          // ignore
        }
        return;
      }

      // Emit acceptance metadata frame (seq=0 control frame, never duplicates domain seqs)
      sendEventFrame(0, {
        type: "CUSTOM",
        name: "gyra:task_accepted",
        value: {
          taskId: task.id,
          clientRequestId: task.clientRequestId,
          deduplicated,
          status: task.status,
          lastSeq: task.lastSeq,
          projectSlug: task.projectSlug,
          conversationId: task.conversationId,
        },
      });

      // Emit authoritative snapshot on fresh reconnect/restore or heavy catch-up (>40 missed events)
      const useSnapshotCatchup =
        Boolean(task.snapshot) &&
        afterSeq === 0 &&
        task.lastSeq > 0 &&
        (includeSnapshotFirst || task.lastSeq > 40);
      if (useSnapshotCatchup && task.snapshot) {
        sendEventFrame(0, {
          type: "CUSTOM",
          name: "gyra:task_snapshot",
          value: {
            taskId: task.id,
            status: task.status,
            lastSeq: task.lastSeq,
            snapshot: task.snapshot,
          },
        });
        lastSentSeq = task.lastSeq;
      } else {
        // Replay missed event tail strictly after `afterSeq`
        const missed = getDurableTaskEventsAfter(taskId, lastSentSeq, 1000);
        for (const ev of missed) {
          sendEventFrame(ev.seq, ev.payload);
        }
      }

      const refreshed = getDurableAgentTask(taskId);
      const isActiveInWorker = getActiveTasks().has(taskId);
      if (!refreshed || (isTaskTerminal(refreshed.status) && !isActiveInWorker)) {
        // Flush any events written between missed query and terminal check
        const finalTail = getDurableTaskEventsAfter(taskId, lastSentSeq, 200);
        for (const ev of finalTail) {
          sendEventFrame(ev.seq, ev.payload);
        }
        closed = true;
        try {
          controller.close();
        } catch {
          // ignore
        }
        return;
      }

      // Subscribe to live events from durable task worker
      const onEvent = (persisted: { seq: number; event: Record<string, unknown> }) => {
        sendEventFrame(persisted.seq, persisted.event);
        const evType = String(persisted.event.type ?? "");
        if (evType === "RUN_FINISHED" || evType === "RUN_ERROR") {
          cleanup?.();
          if (!closed) {
            closed = true;
            try {
              controller.close();
            } catch {
              // ignore
            }
          }
        }
      };

      const onDone = () => {
        const tail = getDurableTaskEventsAfter(taskId, lastSentSeq, 100);
        for (const ev of tail) {
          sendEventFrame(ev.seq, ev.payload);
        }
        cleanup?.();
        if (!closed) {
          closed = true;
          try {
            controller.close();
          } catch {
            // ignore
          }
        }
      };

      const pingTimer = setInterval(() => {
        safeEnqueue(`: keepalive ${Date.now()}\n\n`);
      }, 12_000);
      pingTimer.unref?.();

      cleanup = () => {
        clearInterval(pingTimer);
        bus.off(`task:${taskId}`, onEvent);
        bus.off(`task-done:${taskId}`, onDone);
      };

      bus.on(`task:${taskId}`, onEvent);
      bus.on(`task-done:${taskId}`, onDone);
    },
    cancel() {
      // Browser disconnected — ONLY unsubscribe this SSE listener, NEVER cancel the agent task!
      cleanup?.();
    },
  });
}

/* ==================== DURABLE BACKGROUND TERMINAL JOBS ==================== */

export function submitDurableTerminalJob(input: {
  clientRequestId?: string;
  projectSlug: string;
  conversationId?: string;
  cwd?: string;
  userId?: string;
  command: string;
  timeoutMs?: number;
}): { job: DurableTerminalJobRecord; deduplicated: boolean } {
  const slug = sanitizeProjectSlug(input.projectSlug);
  const { job, deduplicated } = createOrGetDurableTerminalJob({
    clientRequestId: input.clientRequestId,
    projectSlug: slug,
    conversationId: input.conversationId,
    cwd: input.cwd,
    userId: input.userId,
    command: input.command,
  });

  if (deduplicated) {
    return { job, deduplicated: true };
  }

  const activeTerms = getActiveTerminals();
  if (activeTerms.has(job.id)) {
    return { job, deduplicated: true };
  }

  // Enforce per-user and global concurrent terminal limits
  const cleanUserId = (input.userId || "").trim();
  const activeTermList = Array.from(activeTerms.values());
  if (cleanUserId) {
    const userTermCount = activeTermList.filter((t) => t.userId === cleanUserId).length;
    if (userTermCount >= RESOURCE_LIMITS.maxConcurrentTerminalsPerUser) {
      finishDurableTerminalJob(
        job.id,
        126,
        `[Vinsin Resource Guard] Max ${RESOURCE_LIMITS.maxConcurrentTerminalsPerUser} concurrent terminal commands per user reached.`,
      );
      throw new ResourceQuotaError(
        `You already have ${userTermCount} running terminal commands (max ${RESOURCE_LIMITS.maxConcurrentTerminalsPerUser}). Stop one or wait for it to finish.`,
      );
    }
  }
  if (activeTermList.length >= RESOURCE_LIMITS.maxConcurrentTerminalsGlobal) {
    finishDurableTerminalJob(
      job.id,
      126,
      `[Vinsin Resource Guard] Server terminal concurrency cap (${RESOURCE_LIMITS.maxConcurrentTerminalsGlobal}) reached.`,
    );
    throw new ResourceQuotaError(
      `Server reached max concurrent terminal jobs (${RESOURCE_LIMITS.maxConcurrentTerminalsGlobal}). Please retry shortly.`,
    );
  }

  const root = resolveProjectRoot(slug);
  fs.mkdirSync(/*turbopackIgnore: true*/ root, { recursive: true });
  const diskCheck = assertWorkspaceDiskQuota(root);
  if (!diskCheck.ok) {
    finishDurableTerminalJob(job.id, 126, `[Vinsin Resource Guard] ${diskCheck.error}`);
    throw new ResourceQuotaError(diskCheck.error);
  }
  let effectiveCwd = root;
  if (input.cwd && input.cwd.trim() && input.cwd.trim() !== ".") {
    const cleanRel = input.cwd.trim().replace(/^\/+/, "");
    const candidate = path.resolve(root, cleanRel);
    if (
      (candidate === root || candidate.startsWith(root + path.sep)) &&
      fs.existsSync(candidate) &&
      fs.statSync(candidate).isDirectory()
    ) {
      effectiveCwd = candidate;
    }
  }
  const env = applyChildMemoryCapEnv(buildSanitizedWorkspaceEnv(slug));
  const timeoutMs = Math.min(
    Math.max(input.timeoutMs ?? 120_000, 3_000),
    RESOURCE_LIMITS.terminalHardMaxTimeoutMs,
  );
  const bus = getBus();

  const executableCommand = wrapCommandWithResourceLimits(
    resolveVirtualWorkspacePathsInCommand(input.command, slug, root),
  );
  const child = spawn("bash", ["-c", executableCommand], {
    cwd: effectiveCwd,
    env,
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });

  const pid = child.pid ?? 0;
  setDurableTerminalJobPid(job.id, pid || null);

  const killGroup = (reason?: string) => {
    if (reason) {
      const seq = appendDurableTerminalChunk(job.id, "stderr", `\n[Vinsin Resource Guard] ${reason}`);
      bus.emit(`term:${job.id}`, {
        seq,
        type: "chunk",
        stream: "stderr",
        text: `\n[Vinsin Resource Guard] ${reason}`,
      });
    }
    if (!pid) return;
    try {
      process.kill(-pid, "SIGTERM");
    } catch {
      try {
        child.kill("SIGTERM");
      } catch {
        // ignore
      }
    }
    const sigkillTimer = setTimeout(() => {
      try {
        process.kill(-pid, "SIGKILL");
      } catch {
        // already exited
      }
    }, 1200);
    sigkillTimer.unref?.();
  };

  activeTerms.set(job.id, {
    jobId: job.id,
    userId: cleanUserId,
    slug,
    startedAt: Date.now(),
    pid,
    kill: killGroup,
  });

  const timeoutHandle = setTimeout(() => {
    killGroup();
    const seq = appendDurableTerminalChunk(
      job.id,
      "stderr",
      `\n[Vinsin Terminal] Command timed out after ${Math.round(timeoutMs / 1000)}s.`,
    );
    bus.emit(`term:${job.id}`, {
      seq,
      type: "chunk",
      stream: "stderr",
      text: `\n[Vinsin Terminal] Command timed out after ${Math.round(timeoutMs / 1000)}s.`,
    });
  }, timeoutMs);
  timeoutHandle.unref?.();

  const emitChunk = (stream: "stdout" | "stderr", buf: Buffer) => {
    const cleaned = sanitizeOutputPaths(buf.toString("utf8"), slug);
    if (!cleaned) return;
    const seq = appendDurableTerminalChunk(job.id, stream, cleaned);
    bus.emit(`term:${job.id}`, { seq, type: "chunk", stream, text: cleaned });
  };

  child.stdout?.on("data", (buf: Buffer) => emitChunk("stdout", buf));
  child.stderr?.on("data", (buf: Buffer) => emitChunk("stderr", buf));

  child.on("error", (err) => {
    clearTimeout(timeoutHandle);
    activeTerms.delete(job.id);
    const seq = finishDurableTerminalJob(job.id, 1, `\n${err.message}`);
    bus.emit(`term:${job.id}`, { seq, type: "exit", exitCode: 1 });
    bus.emit(`term-done:${job.id}`);
  });

  child.on("close", (code) => {
    clearTimeout(timeoutHandle);
    activeTerms.delete(job.id);
    const exitCode = typeof code === "number" ? code : 1;
    const seq = finishDurableTerminalJob(job.id, exitCode);
    bus.emit(`term:${job.id}`, {
      seq,
      type: "exit",
      exitCode,
      durationMs: Math.max(0, Date.now() - job.startedAt),
    });
    bus.emit(`term-done:${job.id}`);
  });

  return { job, deduplicated: false };
}

export function createTerminalSseStream(params: {
  jobId: string;
  afterSeq: number;
  deduplicated?: boolean;
}): ReadableStream<Uint8Array> {
  const { jobId, afterSeq, deduplicated = false } = params;
  const encoder = new TextEncoder();
  const bus = getBus();
  let cleanup: (() => void) | null = null;

  return new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let lastSentSeq = Math.max(0, afterSeq);

      const safeEnqueue = (raw: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(raw));
        } catch {
          closed = true;
          cleanup?.();
        }
      };

      const sendFrame = (seq: number, payload: Record<string, unknown>) => {
        if (seq > 0 && seq <= lastSentSeq) return;
        if (seq > 0) lastSentSeq = seq;
        const idLine = seq > 0 ? `id: ${seq}\n` : "";
        safeEnqueue(`${idLine}data: ${JSON.stringify({ ...payload, jobId, seq })}\n\n`);
      };

      const job = getDurableTerminalJob(jobId);
      if (!job) {
        sendFrame(0, { type: "exit", exitCode: 1, error: "Terminal job not found" });
        closed = true;
        try {
          controller.close();
        } catch {
          // ignore
        }
        return;
      }

      sendFrame(0, {
        type: "start",
        jobId: job.id,
        clientRequestId: job.clientRequestId,
        command: job.command,
        status: job.status,
        deduplicated,
        timestamp: job.startedAt,
      });

      const missed = getDurableTerminalEventsAfter(jobId, lastSentSeq);
      for (const ev of missed) {
        if (ev.stream === "exit") {
          let parsedExit = { exitCode: job.exitCode ?? 0 };
          try {
            parsedExit = JSON.parse(ev.text) as { exitCode: number };
          } catch {
            // keep default
          }
          sendFrame(ev.seq, {
            type: "exit",
            exitCode: parsedExit.exitCode,
            durationMs: job.endedAt ? Math.max(0, job.endedAt - job.startedAt) : 0,
          });
        } else {
          sendFrame(ev.seq, {
            type: "chunk",
            stream: ev.stream,
            text: ev.text,
          });
        }
      }

      const refreshed = getDurableTerminalJob(jobId);
      if (!refreshed || (refreshed.status !== "running" && !getActiveTerminals().has(jobId))) {
        closed = true;
        try {
          controller.close();
        } catch {
          // ignore
        }
        return;
      }

      const onTermEvent = (ev: Record<string, unknown>) => {
        const seq = Number(ev.seq ?? 0);
        sendFrame(seq, ev);
        if (ev.type === "exit") {
          cleanup?.();
          if (!closed) {
            closed = true;
            try {
              controller.close();
            } catch {
              // ignore
            }
          }
        }
      };

      const onTermDone = () => {
        cleanup?.();
        if (!closed) {
          closed = true;
          try {
            controller.close();
          } catch {
            // ignore
          }
        }
      };

      const ping = setInterval(() => safeEnqueue(`: keepalive\n\n`), 15_000);
      ping.unref?.();

      cleanup = () => {
        clearInterval(ping);
        bus.off(`term:${jobId}`, onTermEvent);
        bus.off(`term-done:${jobId}`, onTermDone);
      };

      bus.on(`term:${jobId}`, onTermEvent);
      bus.on(`term-done:${jobId}`, onTermDone);
    },
    cancel() {
      // Browser refresh/disconnect ONLY detaches SSE — NEVER kills the running terminal command!
      cleanup?.();
    },
  });
}

/**
 * Sweeps active terminal jobs & agent tasks against RAM, child-process, and wall-clock caps.
 * Immediately terminates any workload exceeding its resource ceiling.
 */
export function sweepActiveWorkloads(now = Date.now()): {
  killedTerminals: string[];
  abortedTasks: string[];
} {
  const killedTerminals: string[] = [];
  const abortedTasks: string[] = [];

  for (const [jobId, term] of Array.from(getActiveTerminals().entries())) {
    if (term.pid > 0) {
      const check = checkProcessGroupExceeded(term.pid);
      if (check.exceeded) {
        term.kill(`Terminated command: ${check.reason}.`);
        killedTerminals.push(jobId);
        continue;
      }
    }
    if (now - term.startedAt >= RESOURCE_LIMITS.terminalHardMaxTimeoutMs + 5_000) {
      term.kill(
        `Terminated command after exceeding ${Math.round(RESOURCE_LIMITS.terminalHardMaxTimeoutMs / 1000)}s max runtime.`,
      );
      killedTerminals.push(jobId);
    }
  }

  for (const [taskId, taskHandle] of Array.from(getActiveTasks().entries())) {
    if (
      !taskHandle.abortController.signal.aborted &&
      now - taskHandle.startedAt >= RESOURCE_LIMITS.agentTaskHardMaxMs
    ) {
      taskHandle.abortController.abort(
        new Error(
          `Auto-stopped after ${Math.round(RESOURCE_LIMITS.agentTaskHardMaxMs / 60000)}m max single-run runtime.`,
        ),
      );
      abortedTasks.push(taskId);
    }
  }

  return { killedTerminals, abortedTasks };
}

export {
  getDurableAgentTask,
  getDurableTaskEventsAfter,
  getDurableTerminalJob,
  listConversationTasks,
  listProjectTerminalJobs,
};
