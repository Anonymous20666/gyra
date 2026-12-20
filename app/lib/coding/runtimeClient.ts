import {
  cancelDurableAgentTask,
  createTaskSseStream,
  createTerminalSseStream,
  enqueueTaskSteer,
  getDurableAgentTask,
  getDurableTaskEventsAfter,
  getDurableTerminalJob,
  listConversationTasks,
  listProjectTerminalJobs,
  submitDurableAgentTask,
  submitDurableTerminalJob,
  withdrawTaskSteer,
  type SubmitDurableTaskInput,
} from "./durableTaskManager";
import {
  getWorkspacePreviewStatus,
  listRunningWorkspacePreviews,
  startWorkspacePreview,
  stopWorkspacePreview,
  suspendIdleSandbox,
  touchWorkspacePreview,
  wakeWorkspaceSandbox,
  type PublicPreviewStatus,
} from "./processManager";
import {
  cancelDurableTerminalJob,
  type DurableAgentTaskRecord,
  type DurableTerminalJobRecord,
} from "./runtimeDb";

const DEFAULT_RUNTIME_URL = "http://127.0.0.1:3018";

function getRuntimeBaseUrl(): string | null {
  if (process.env.GYRA_DISABLE_RUNTIME_DAEMON === "true") return null;
  const configured = (process.env.GYRA_RUNTIME_URL || "").trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }
  if (process.env.VERCEL) return null;
  return DEFAULT_RUNTIME_URL;
}

function runtimeHeaders(): Record<string, string> {
  const secret = (
    process.env.GYRA_WORKSPACE_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    ""
  ).trim();
  return {
    "Content-Type": "application/json",
    ...(secret ? { "x-gyra-runtime-secret": secret } : {}),
  };
}

function buildSseResponseHeaders(): HeadersInit {
  return {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "Content-Encoding": "identity",
    "X-Accel-Buffering": "no",
  };
}

/**
 * Submits an idempotent durable agent task and returns an SSE Response (or JSON)
 * backed by the independent `gyra-runtime.service` daemon when running, with automatic
 * in-process fallback when the daemon isn't started (e.g. unit tests / serverless).
 */
export async function runtimeSubmitAndStreamAgentTask(
  input: SubmitDurableTaskInput,
  opts?: { stream?: boolean; afterSeq?: number },
): Promise<Response> {
  const wantStream = opts?.stream !== false;
  const afterSeq = opts?.afterSeq ?? 0;
  const base = getRuntimeBaseUrl();

  if (base) {
    try {
      const target = `${base}/tasks?stream=${wantStream ? "1" : "0"}&afterSeq=${afterSeq}`;
      const upstream = await fetch(target, {
        method: "POST",
        headers: runtimeHeaders(),
        body: JSON.stringify(input),
      });
      if (upstream.ok && upstream.body) {
        return new Response(upstream.body, {
          status: upstream.status,
          headers: wantStream
            ? buildSseResponseHeaders()
            : { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
        });
      }
      if (upstream.status === 429 || upstream.status === 400 || upstream.status === 403) {
        const text = await upstream.text();
        return new Response(text, {
          status: upstream.status,
          headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
        });
      }
    } catch {
      // Daemon temporarily unreachable — fall back to durable in-process SQLite worker
    }
  }

  try {
    const { task, deduplicated } = submitDurableAgentTask(input);
    if (!wantStream) {
      return Response.json({ ok: true, task, deduplicated });
    }
    const stream = createTaskSseStream({ taskId: task.id, afterSeq, deduplicated });
    return new Response(stream, { headers: buildSseResponseHeaders() });
  } catch (err) {
    const status = typeof (err as { statusCode?: number })?.statusCode === "number" ? (err as { statusCode: number }).statusCode : 500;
    const message = err instanceof Error ? err.message : "Failed to start task";
    return Response.json({ ok: false, error: message, quotaExceeded: status === 429 }, { status });
  }
}

export async function runtimeStreamTaskEvents(params: {
  taskId: string;
  afterSeq: number;
  includeSnapshotFirst?: boolean;
}): Promise<Response> {
  const base = getRuntimeBaseUrl();
  if (base) {
    try {
      const target = `${base}/tasks/${encodeURIComponent(params.taskId)}/events?afterSeq=${params.afterSeq}&snapshot=${params.includeSnapshotFirst ? "1" : "0"}`;
      const upstream = await fetch(target, {
        method: "GET",
        headers: runtimeHeaders(),
      });
      if (upstream.ok && upstream.body) {
        return new Response(upstream.body, {
          status: 200,
          headers: buildSseResponseHeaders(),
        });
      }
    } catch {
      // Fallback to in-process durable SQLite store
    }
  }

  const stream = createTaskSseStream(params);
  return new Response(stream, { headers: buildSseResponseHeaders() });
}

export async function runtimeCancelTask(taskId: string): Promise<{
  ok: boolean;
  status: string;
  wasRunning: boolean;
}> {
  const base = getRuntimeBaseUrl();
  if (base) {
    try {
      const res = await fetch(`${base}/tasks/${encodeURIComponent(taskId)}/cancel`, {
        method: "POST",
        headers: runtimeHeaders(),
        signal: AbortSignal.timeout(5_000),
      });
      if (res.ok) {
        return (await res.json()) as { ok: boolean; status: string; wasRunning: boolean };
      }
    } catch {
      // fallback
    }
  }
  return cancelDurableAgentTask(taskId);
}

export async function runtimeEnqueueTaskSteer(
  taskId: string,
  input: { id?: string; text: string },
): Promise<{
  ok: boolean;
  steerId: string;
  status: "pending" | "not_running";
  text?: string;
  error?: string;
}> {
  const base = getRuntimeBaseUrl();
  if (base) {
    try {
      const res = await fetch(`${base}/tasks/${encodeURIComponent(taskId)}/steer`, {
        method: "POST",
        headers: runtimeHeaders(),
        body: JSON.stringify({ steerId: input.id, text: input.text }),
        signal: AbortSignal.timeout(5_000),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        steerId?: string;
        status?: "pending" | "not_running";
        text?: string;
        error?: string;
      } | null;
      if (data && typeof data.ok === "boolean") {
        return {
          ok: data.ok,
          steerId: data.steerId || input.id || "",
          status: data.status || (data.ok ? "pending" : "not_running"),
          text: data.text,
          error: data.error,
        };
      }
    } catch {
      // fallback to in-process task manager
    }
  }
  return enqueueTaskSteer(taskId, input);
}

export async function runtimeWithdrawTaskSteer(
  taskId: string,
  steerId: string,
): Promise<{
  ok: boolean;
  withdrawn: boolean;
  alreadyConsumed: boolean;
  text?: string;
}> {
  const base = getRuntimeBaseUrl();
  if (base) {
    try {
      const res = await fetch(
        `${base}/tasks/${encodeURIComponent(taskId)}/steer/${encodeURIComponent(steerId)}`,
        {
          method: "DELETE",
          headers: runtimeHeaders(),
          signal: AbortSignal.timeout(5_000),
        },
      );
      if (res.ok) {
        return (await res.json()) as {
          ok: boolean;
          withdrawn: boolean;
          alreadyConsumed: boolean;
          text?: string;
        };
      }
    } catch {
      // fallback
    }
  }
  return withdrawTaskSteer(taskId, steerId);
}

export async function runtimeGetTaskSnapshot(
  taskId: string,
  afterSeq?: number,
): Promise<{
  task: DurableAgentTaskRecord | null;
  events?: ReturnType<typeof getDurableTaskEventsAfter>;
}> {
  const base = getRuntimeBaseUrl();
  if (base) {
    try {
      const q = typeof afterSeq === "number" ? `?afterSeq=${afterSeq}` : "";
      const res = await fetch(`${base}/tasks/${encodeURIComponent(taskId)}${q}`, {
        method: "GET",
        headers: runtimeHeaders(),
        signal: AbortSignal.timeout(5_000),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          task?: DurableAgentTaskRecord | null;
          events?: ReturnType<typeof getDurableTaskEventsAfter>;
        };
        return { task: data.task ?? null, events: data.events };
      }
    } catch {
      // fallback
    }
  }
  const task = getDurableAgentTask(taskId);
  return {
    task,
    events: task && typeof afterSeq === "number" ? getDurableTaskEventsAfter(taskId, afterSeq) : undefined,
  };
}

export async function runtimeListConversationTasks(params: {
  conversationId?: string;
  projectSlug?: string;
  userId?: string;
  limit?: number;
  offset?: number;
}): Promise<{ tasks: DurableAgentTaskRecord[]; total: number }> {
  const base = getRuntimeBaseUrl();
  if (base) {
    try {
      const q = new URLSearchParams();
      if (params.conversationId) q.set("conversationId", params.conversationId);
      if (params.projectSlug) q.set("project", params.projectSlug);
      if (params.userId) q.set("userId", params.userId);
      if (params.limit) q.set("limit", String(params.limit));
      if (params.offset) q.set("offset", String(params.offset));
      const res = await fetch(`${base}/conversations/tasks?${q.toString()}`, {
        method: "GET",
        headers: runtimeHeaders(),
        signal: AbortSignal.timeout(5_000),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          tasks?: DurableAgentTaskRecord[];
          total?: number;
        };
        return { tasks: data.tasks ?? [], total: data.total ?? 0 };
      }
    } catch {
      // fallback
    }
  }
  return listConversationTasks(params);
}

/* ---------- DURABLE TERMINAL CLIENT ---------- */

export async function runtimeSubmitAndStreamTerminal(
  input: {
    clientRequestId?: string;
    projectSlug: string;
    conversationId?: string;
    cwd?: string;
    userId?: string;
    command: string;
    timeoutMs?: number;
  },
  opts?: { stream?: boolean; afterSeq?: number },
): Promise<Response> {
  const wantStream = opts?.stream !== false;
  const afterSeq = opts?.afterSeq ?? 0;
  const base = getRuntimeBaseUrl();
  if (base) {
    try {
      const res = await fetch(
        `${base}/terminal?stream=${wantStream ? "1" : "0"}&afterSeq=${afterSeq}`,
        {
          method: "POST",
          headers: runtimeHeaders(),
          body: JSON.stringify({
            clientRequestId: input.clientRequestId,
            project: input.projectSlug,
            conversationId: input.conversationId,
            cwd: input.cwd,
            userId: input.userId,
            command: input.command,
            timeoutMs: input.timeoutMs,
          }),
        },
      );
      if (res.ok && res.body) {
        return new Response(res.body, {
          status: res.status,
          headers: wantStream
            ? buildSseResponseHeaders()
            : { "Content-Type": "application/json; charset=utf-8" },
        });
      }
      if (res.status === 429 || res.status === 400 || res.status === 403) {
        const text = await res.text();
        return new Response(text, {
          status: res.status,
          headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
        });
      }
    } catch {
      // fallback
    }
  }
  try {
    const { job, deduplicated } = submitDurableTerminalJob(input);
    if (!wantStream) return Response.json({ ok: true, job, deduplicated });
    return new Response(createTerminalSseStream({ jobId: job.id, afterSeq, deduplicated }), {
      headers: buildSseResponseHeaders(),
    });
  } catch (err) {
    const status = typeof (err as { statusCode?: number })?.statusCode === "number" ? (err as { statusCode: number }).statusCode : 500;
    const message = err instanceof Error ? err.message : "Failed to start terminal command";
    return Response.json({ ok: false, error: message, quotaExceeded: status === 429 }, { status });
  }
}

export async function runtimeCancelTerminalJob(
  jobId: string,
): Promise<{ ok: boolean; job: DurableTerminalJobRecord | null }> {
  const base = getRuntimeBaseUrl();
  if (base) {
    try {
      const res = await fetch(`${base}/terminal/${encodeURIComponent(jobId)}/cancel`, {
        method: "POST",
        headers: runtimeHeaders(),
        signal: AbortSignal.timeout(5_000),
      });
      if (res.ok) {
        const data = (await res.json()) as { ok?: boolean; job?: DurableTerminalJobRecord | null };
        return { ok: Boolean(data.ok), job: data.job ?? null };
      }
    } catch {
      // fallback
    }
  }
  const cancelled = cancelDurableTerminalJob(jobId);
  return { ok: Boolean(cancelled), job: cancelled };
}

export async function runtimeStreamTerminalJob(jobId: string, afterSeq = 0): Promise<Response> {
  const base = getRuntimeBaseUrl();
  if (base) {
    try {
      const res = await fetch(
        `${base}/terminal/${encodeURIComponent(jobId)}/events?afterSeq=${afterSeq}`,
        {
          method: "GET",
          headers: runtimeHeaders(),
        },
      );
      if (res.ok && res.body) {
        return new Response(res.body, { status: 200, headers: buildSseResponseHeaders() });
      }
    } catch {
      // fallback
    }
  }
  return new Response(createTerminalSseStream({ jobId, afterSeq }), {
    headers: buildSseResponseHeaders(),
  });
}

export async function runtimeListProjectTerminalJobs(
  projectSlug: string,
  limit = 15,
  opts?: { conversationId?: string; userId?: string },
): Promise<DurableTerminalJobRecord[]> {
  if (opts?.conversationId || opts?.userId) {
    return listProjectTerminalJobs(projectSlug, limit, opts);
  }
  const base = getRuntimeBaseUrl();
  if (base) {
    try {
      const res = await fetch(
        `${base}/terminal/project/${encodeURIComponent(projectSlug)}?limit=${limit}`,
        {
          method: "GET",
          headers: runtimeHeaders(),
          signal: AbortSignal.timeout(5_000),
        },
      );
      if (res.ok) {
        const data = (await res.json()) as { jobs?: DurableTerminalJobRecord[] };
        return data.jobs ?? [];
      }
    } catch {
      // fallback
    }
  }
  return listProjectTerminalJobs(projectSlug, limit);
}

export async function runtimeGetTerminalJob(jobId: string): Promise<DurableTerminalJobRecord | null> {
  const base = getRuntimeBaseUrl();
  if (base) {
    try {
      const res = await fetch(`${base}/terminal/${encodeURIComponent(jobId)}`, {
        method: "GET",
        headers: runtimeHeaders(),
        signal: AbortSignal.timeout(5_000),
      });
      if (res.ok) {
        const data = (await res.json()) as { job?: DurableTerminalJobRecord | null };
        return data.job ?? null;
      }
    } catch {
      // fallback
    }
  }
  return getDurableTerminalJob(jobId);
}

/* ---------- PREVIEW & SANDBOX LIFECYCLE CLIENT ---------- */

export async function runtimeGetPreviewStatus(slug: string): Promise<PublicPreviewStatus> {
  const base = getRuntimeBaseUrl();
  if (base) {
    try {
      const res = await fetch(`${base}/preview/${encodeURIComponent(slug)}`, {
        method: "GET",
        headers: runtimeHeaders(),
        signal: AbortSignal.timeout(6_000),
      });
      if (res.ok) {
        const data = (await res.json()) as { preview?: PublicPreviewStatus };
        if (data.preview) return data.preview;
      }
    } catch {
      // fallback
    }
  }
  return getWorkspacePreviewStatus(slug);
}

export async function runtimeControlPreview(input: {
  slug: string;
  action: "start" | "stop" | "restart" | "status" | "keepalive" | "suspend";
  command?: string;
  leaseMs?: number;
}): Promise<{ ok: boolean; preview: PublicPreviewStatus; error?: string }> {
  const base = getRuntimeBaseUrl();
  if (base) {
    try {
      const res = await fetch(`${base}/preview/${encodeURIComponent(input.slug)}`, {
        method: "POST",
        headers: runtimeHeaders(),
        body: JSON.stringify({
          action: input.action,
          command: input.command,
          leaseMs: input.leaseMs,
        }),
        signal: AbortSignal.timeout(35_000),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          ok?: boolean;
          preview: PublicPreviewStatus;
          error?: string;
        };
        if (data.preview) {
          return { ok: Boolean(data.ok), preview: data.preview, error: data.error };
        }
      }
    } catch {
      // fallback
    }
  }

  if (input.action === "stop" || input.action === "suspend") {
    const preview = stopWorkspacePreview(
      input.slug,
      input.action === "suspend" ? "suspended" : "stopped",
    );
    return { ok: true, preview };
  }
  if (input.action === "keepalive") {
    const touched = touchWorkspacePreview(input.slug, input.leaseMs);
    if (touched) return { ok: true, preview: touched.status };
    const status = await getWorkspacePreviewStatus(input.slug);
    return { ok: false, preview: status };
  }
  if (input.action === "start" || input.action === "restart") {
    const preview = await startWorkspacePreview(input.slug, input.command, 20_000, {
      forceRestart: input.action === "restart",
      leaseMs: input.leaseMs,
    });
    return { ok: preview.ready, preview, error: preview.error };
  }
  const preview = await getWorkspacePreviewStatus(input.slug);
  return { ok: true, preview };
}

export async function runtimeTouchPreviewForProxy(
  slug: string,
): Promise<{ port: number; status: PublicPreviewStatus } | null> {
  const base = getRuntimeBaseUrl();
  if (base) {
    try {
      const res = await fetch(`${base}/preview/${encodeURIComponent(slug)}/touch`, {
        method: "POST",
        headers: runtimeHeaders(),
        body: "{}",
        signal: AbortSignal.timeout(4_000),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          ok?: boolean;
          port?: number;
          preview?: PublicPreviewStatus;
        };
        if (data.ok && data.port && data.preview) {
          return { port: data.port, status: data.preview };
        }
        return null;
      }
    } catch {
      // fallback
    }
  }
  return touchWorkspacePreview(slug);
}

export async function runtimeListPreviews(): Promise<PublicPreviewStatus[]> {
  const base = getRuntimeBaseUrl();
  if (base) {
    try {
      const res = await fetch(`${base}/previews`, {
        method: "GET",
        headers: runtimeHeaders(),
        signal: AbortSignal.timeout(4_000),
      });
      if (res.ok) {
        const data = (await res.json()) as { previews?: PublicPreviewStatus[] };
        return data.previews ?? [];
      }
    } catch {
      // fallback
    }
  }
  return listRunningWorkspacePreviews();
}

export async function runtimeWakeSandbox(slug: string) {
  const base = getRuntimeBaseUrl();
  if (base) {
    try {
      const res = await fetch(`${base}/sandbox/${encodeURIComponent(slug)}/wake`, {
        method: "POST",
        headers: runtimeHeaders(),
        body: "{}",
        signal: AbortSignal.timeout(5_000),
      });
      if (res.ok) return await res.json();
    } catch {
      // fallback
    }
  }
  return wakeWorkspaceSandbox(slug);
}

export async function runtimeSuspendSandbox(slug: string) {
  const base = getRuntimeBaseUrl();
  if (base) {
    try {
      const res = await fetch(`${base}/sandbox/${encodeURIComponent(slug)}/suspend`, {
        method: "POST",
        headers: runtimeHeaders(),
        body: "{}",
        signal: AbortSignal.timeout(5_000),
      });
      if (res.ok || res.status === 409) return await res.json();
    } catch {
      // fallback
    }
  }
  return suspendIdleSandbox(slug);
}
