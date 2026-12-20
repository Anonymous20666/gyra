import { guardCodingRoute } from "@/app/lib/coding/authGuard";
import type { ExecutionModeKind } from "@/app/lib/coding/capabilityRegistry";
import type { IncomingAgentMessage } from "@/app/lib/coding/durableAgentRunner";
import { resolveCodingModelRoutes } from "@/app/lib/coding/modelRouter";
import { parseBudgetHeaderOrBody } from "@/app/lib/coding/usageBudget";
import {
  runtimeCancelTask,
  runtimeEnqueueTaskSteer,
  runtimeGetTaskSnapshot,
  runtimeListConversationTasks,
  runtimeStreamTaskEvents,
  runtimeSubmitAndStreamAgentTask,
  runtimeWithdrawTaskSteer,
} from "@/app/lib/coding/runtimeClient";
import {
  assertConversationProjectAccess,
  assignProjectOwner,
  canUserAccessProject,
  createVpsProjectOnDisk,
  getUserDefaultProjectSlug,
  sanitizeConversationId,
  sanitizeProjectSlug,
} from "@/app/lib/coding/vpsFs";
import {
  assertTaskAccess,
  assertWorkspaceAccess,
  buildAccessDeniedResponse,
} from "@/app/lib/coding/workspaceAccess";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

function extractSafeForwardedHeaders(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  const allow = [
    "x-gyra-provider",
    "x-gyra-provider-key",
    "x-gyra-model-id",
    "x-gyra-base-url",
    "x-gyra-reasoning-effort",
    "x-github-token",
    "host",
    "x-forwarded-host",
    "x-forwarded-proto",
  ];
  for (const name of allow) {
    const val = req.headers.get(name);
    if (val) out[name] = val;
  }
  return out;
}

/**
 * GET /api/coding/live/agent
 * - `?taskId=<id>&stream=1&afterSeq=<N>` (or `Accept: text/event-stream`):
 *   Resumes live SSE stream for an existing durable task from `afterSeq` (or `Last-Event-ID`).
 * - `?taskId=<id>&afterSeq=<N>`:
 *   Returns latest authoritative task snapshot + optional missed event tail as JSON.
 * - `?conversationId=<id>&project=<slug>&limit=<N>&offset=<M>`:
 *   Returns latest active/completed durable tasks for lazy conversation restoration.
 */
export async function GET(req: Request) {
  const guard = await guardCodingRoute(req, {
    bucket: "live-agent-read",
    limitPerMin: 180,
    requireMutation: false,
  });
  if (!guard.ok) return guard.response;

  const url = new URL(req.url);
  const taskId = url.searchParams.get("taskId")?.trim() || "";
  const headerLastId = Number(req.headers.get("last-event-id") || 0) || 0;
  const queryAfter = Number(url.searchParams.get("afterSeq") || 0) || 0;
  const afterSeq = Math.max(headerLastId, queryAfter);
  const wantStream =
    url.searchParams.get("stream") === "1" ||
    (req.headers.get("accept") || "").includes("text/event-stream");

  if (taskId) {
    const includeTail = url.searchParams.has("afterSeq") ? afterSeq : undefined;
    const { task, events } = await runtimeGetTaskSnapshot(taskId, wantStream ? undefined : includeTail);
    if (!task) {
      return Response.json({ ok: false, error: "Task not found" }, { status: 404 });
    }
    const taskAccess = assertTaskAccess(guard.ctx, task, false);
    if (!taskAccess.ok) {
      return buildAccessDeniedResponse(taskAccess);
    }
    if (wantStream) {
      return runtimeStreamTaskEvents({
        taskId,
        afterSeq,
        includeSnapshotFirst: url.searchParams.get("snapshot") === "1",
      });
    }
    return Response.json({ ok: true, task, events });
  }

  const conversationId = url.searchParams.get("conversationId")?.trim() || undefined;
  const projectSlug = url.searchParams.get("project")?.trim() || undefined;
  if (projectSlug) {
    const access = assertWorkspaceAccess(guard.ctx, {
      projectSlug,
      conversationId,
      requireMutate: false,
      autoAttachIfUnowned: false,
    });
    if (!access.ok) return buildAccessDeniedResponse(access);
  }
  const limit = Number(url.searchParams.get("limit") || 12);
  const offset = Number(url.searchParams.get("offset") || 0);
  const list = await runtimeListConversationTasks({
    conversationId,
    projectSlug,
    userId: guard.ctx.userId,
    limit,
    offset,
  });
  return Response.json({ ok: true, ...list });
}

/**
 * POST /api/coding/live/agent
 * Idempotently submits (via `clientRequestId`) a durable backend agent task that executes
 * completely independently of this HTTP request / browser connection, and streams sequenced
 * SSE events (`id: <seq>`) to the caller. Disconnecting never cancels the task!
 */
export async function POST(req: Request) {
  const guard = await guardCodingRoute(req, {
    bucket: "live-agent",
    limitPerMin: 45,
    requireMutation: false,
  });
  if (!guard.ok) return guard.response;

  try {
    const body = (await req.json()) as {
      clientRequestId?: string;
      project?: string;
      conversationId?: string;
      allowCrossProject?: boolean;
      folderPrefix?: string;
      mode?: ExecutionModeKind;
      autonomy?: "supervised" | "balanced" | "autonomous";
      modelId?: string;
      messages?: IncomingAgentMessage[];
      stream?: boolean;
      afterSeq?: number;
      budget?: { maxTokens?: number; maxCostUsd?: number; maxSteps?: number };
      webSearchEnabled?: boolean;
      memoryEnabled?: boolean;
    };

    const scopedUserId = guard.ctx.userId;
    const defaultSlug = scopedUserId
      ? getUserDefaultProjectSlug(scopedUserId)
      : "gyra-starter";
    let slug = sanitizeProjectSlug(
      body.project && (!scopedUserId || body.project !== "gyra-starter")
        ? body.project
        : defaultSlug,
    );
    if (body.project) {
      const explicitAccess = assertWorkspaceAccess(guard.ctx, {
        projectSlug: slug,
        conversationId: body.conversationId,
        requireMutate: false,
        allowCrossConversation: Boolean(body.allowCrossProject),
        autoAttachIfUnowned: true,
      });
      if (!explicitAccess.ok) {
        return buildAccessDeniedResponse(explicitAccess);
      }
    } else if (scopedUserId && !canUserAccessProject(scopedUserId, slug)) {
      slug = defaultSlug;
      createVpsProjectOnDisk(slug);
      assignProjectOwner(slug, scopedUserId);
    }

    const conversationId = sanitizeConversationId(body.conversationId) || `conv-${slug}`;
    const allowCrossProject = Boolean(body.allowCrossProject);
    if (conversationId) {
      assertConversationProjectAccess(conversationId, slug, {
        allowCrossProject,
        autoAttachIfUnowned: true,
      });
    }

    const folderPrefix = body.folderPrefix ? body.folderPrefix.replace(/^\/+|\/+$/g, "") : "";
    const execMode: ExecutionModeKind =
      body.mode === "ask" ||
      body.mode === "plan" ||
      body.mode === "review" ||
      body.mode === "debug"
        ? body.mode
        : "build";
    const autonomy = body.autonomy ?? "balanced";

    if ((execMode === "build" || execMode === "debug") && !guard.ctx.canMutate) {
      return Response.json(
        {
          ok: false,
          error: "This shared session is read-only. Clone the workspace or switch to Plan mode.",
        },
        { status: 403 },
      );
    }

    const candidateModels = resolveCodingModelRoutes(req, body.modelId);
    const resolvedModel = candidateModels[0] ?? null;
    if (!resolvedModel) {
      return Response.json(
        {
          ok: false,
          configured: false,
          error:
            "Live AI execution requires an active model API key. Open Model Manager to connect a key and start building.",
        },
        { status: 503 },
      );
    }

    const rawMessages = (body.messages ?? []).filter(
      (m) => typeof m.content === "string" && m.content.trim().length > 0,
    );
    if (rawMessages.length === 0) {
      return Response.json({ ok: false, error: "At least one message is required." }, { status: 400 });
    }

    const clientRequestId =
      body.clientRequestId?.trim() ||
      req.headers.get("x-gyra-request-id")?.trim() ||
      undefined;

    return runtimeSubmitAndStreamAgentTask(
      {
        clientRequestId,
        userId: scopedUserId,
        conversationId,
        projectSlug: slug,
        allowCrossProject,
        folderPrefix,
        mode: execMode,
        autonomy,
        modelId: body.modelId,
        modelLabel: resolvedModel.publicModelLabel,
        messages: rawMessages,
        forwardedHeaders: extractSafeForwardedHeaders(req),
        budget: body.budget ? parseBudgetHeaderOrBody(body.budget) : undefined,
        webSearchEnabled: body.webSearchEnabled,
        memoryEnabled: body.memoryEnabled,
      },
      {
        stream: body.stream !== false,
        afterSeq: typeof body.afterSeq === "number" ? body.afterSeq : 0,
      },
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Invalid agent request";
    const isForbidden = msg.includes("Workspace isolation boundary");
    return Response.json(
      { ok: false, error: msg },
      { status: isForbidden ? 403 : 500 },
    );
  }
}

/**
 * PATCH /api/coding/live/agent
 * Live-steer a running durable task (`action: "steer"`) or atomically withdraw an unconsumed
 * steer (`action: "unsteer"`) back to the prompt box without stopping the active run.
 */
export async function PATCH(req: Request) {
  const guard = await guardCodingRoute(req, {
    bucket: "live-agent-steer",
    limitPerMin: 90,
    requireMutation: false,
  });
  if (!guard.ok) return guard.response;

  try {
    const body = (await req.json()) as {
      action?: "steer" | "unsteer";
      taskId?: string;
      steerId?: string;
      text?: string;
    };
    const taskId = body.taskId?.trim() || "";
    if (!taskId) {
      return Response.json({ ok: false, error: "taskId is required" }, { status: 400 });
    }

    const { task } = await runtimeGetTaskSnapshot(taskId);
    if (!task) {
      return Response.json({ ok: false, error: "Task not found" }, { status: 404 });
    }
    const steerAccess = assertTaskAccess(guard.ctx, task, true);
    if (!steerAccess.ok) {
      return buildAccessDeniedResponse(steerAccess);
    }

    if (body.action === "unsteer") {
      const steerId = body.steerId?.trim() || "";
      if (!steerId) {
        return Response.json({ ok: false, error: "steerId is required" }, { status: 400 });
      }
      const res = await runtimeWithdrawTaskSteer(taskId, steerId);
      return Response.json(res, { status: 200 });
    }

    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (!text) {
      return Response.json({ ok: false, error: "Steering text is required" }, { status: 400 });
    }
    const res = await runtimeEnqueueTaskSteer(taskId, {
      id: body.steerId?.trim() || undefined,
      text,
    });
    return Response.json(res, {
      status: res.ok ? 200 : res.status === "not_running" ? 409 : 400,
    });
  } catch (err) {
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : "Invalid steer request" },
      { status: 400 },
    );
  }
}

/**
 * DELETE /api/coding/live/agent?taskId=<id>
 * Explicit user cancellation — the ONLY way a running durable task is aborted by the client.
 */
export async function DELETE(req: Request) {
  const guard = await guardCodingRoute(req, {
    bucket: "live-agent-cancel",
    limitPerMin: 60,
    requireMutation: false,
  });
  if (!guard.ok) return guard.response;

  const url = new URL(req.url);
  let taskId = url.searchParams.get("taskId")?.trim() || "";
  if (!taskId) {
    try {
      const body = (await req.json()) as { taskId?: string };
      taskId = body.taskId?.trim() || "";
    } catch {
      // ignore empty body
    }
  }
  if (!taskId) {
    return Response.json({ ok: false, error: "taskId is required" }, { status: 400 });
  }

  const { task } = await runtimeGetTaskSnapshot(taskId);
  if (!task) {
    return Response.json({ ok: false, error: "Task not found" }, { status: 404 });
  }
  const delAccess = assertTaskAccess(guard.ctx, task, true);
  if (!delAccess.ok) {
    return buildAccessDeniedResponse(delAccess);
  }

  const result = await runtimeCancelTask(taskId);
  return Response.json(result, { status: result.ok ? 200 : 404 });
}
