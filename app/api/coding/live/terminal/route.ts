import { classifyCommandRisk } from "@/app/lib/coding/approvals";
import { guardCodingRoute } from "@/app/lib/coding/authGuard";
import {
  runtimeCancelTerminalJob,
  runtimeGetTerminalJob,
  runtimeListProjectTerminalJobs,
  runtimeStreamTerminalJob,
  runtimeSubmitAndStreamTerminal,
} from "@/app/lib/coding/runtimeClient";
import { sanitizeConversationId, sanitizeProjectSlug } from "@/app/lib/coding/vpsFs";
import {
  assertTerminalJobAccess,
  assertWorkspaceAccess,
  buildAccessDeniedResponse,
} from "@/app/lib/coding/workspaceAccess";

export const dynamic = "force-dynamic";

/**
 * GET /api/coding/live/terminal
 * - `?jobId=<id>&stream=1&afterSeq=<N>`: resumes sequenced SSE output for a running/completed command.
 * - `?jobId=<id>`: returns durable terminal job snapshot.
 * - `?project=<slug>&conversationId=<id>&limit=<N>`: returns recent durable terminal jobs scoped to the conversation.
 */
export async function GET(req: Request) {
  const guard = await guardCodingRoute(req, {
    bucket: "live-terminal-read",
    limitPerMin: 120,
    requireMutation: false,
  });
  if (!guard.ok) return guard.response;

  const url = new URL(req.url);
  const jobId = url.searchParams.get("jobId")?.trim() || "";
  const headerLastId = Number(req.headers.get("last-event-id") || 0) || 0;
  const queryAfter = Number(url.searchParams.get("afterSeq") || 0) || 0;
  const afterSeq = Math.max(headerLastId, queryAfter);
  const wantStream =
    url.searchParams.get("stream") === "1" ||
    (req.headers.get("accept") || "").includes("text/event-stream");

  if (jobId) {
    const job = await runtimeGetTerminalJob(jobId);
    if (!job) {
      return Response.json({ ok: false, error: "Terminal job not found" }, { status: 404 });
    }
    const access = assertTerminalJobAccess(guard.ctx, job, false);
    if (!access.ok) return buildAccessDeniedResponse(access);
    if (wantStream) {
      return runtimeStreamTerminalJob(jobId, afterSeq);
    }
    return Response.json({ ok: true, job });
  }

  const slug = sanitizeProjectSlug(url.searchParams.get("project") || "gyra-starter");
  const conversationId = sanitizeConversationId(url.searchParams.get("conversationId"));
  const access = assertWorkspaceAccess(guard.ctx, {
    projectSlug: slug,
    conversationId: conversationId || undefined,
    requireMutate: false,
    autoAttachIfUnowned: false,
  });
  if (!access.ok) return buildAccessDeniedResponse(access);

  const limit = Number(url.searchParams.get("limit") || 15);
  const jobs = await runtimeListProjectTerminalJobs(slug, limit, {
    conversationId: conversationId || undefined,
    userId: guard.ctx.userId,
  });
  return Response.json({ ok: true, project: slug, conversationId: conversationId || undefined, jobs });
}

/**
 * POST /api/coding/live/terminal
 * Idempotently starts a durable background terminal command scoped to `(userId, conversationId, projectSlug, cwd)`.
 */
export async function POST(req: Request) {
  const guard = await guardCodingRoute(req, {
    bucket: "live-terminal",
    limitPerMin: 45,
    requireMutation: true,
  });
  if (!guard.ok) return guard.response;

  try {
    const body = (await req.json()) as {
      clientRequestId?: string;
      project?: string;
      conversationId?: string;
      cwd?: string;
      command?: string;
      timeoutMs?: number;
      stream?: boolean;
      afterSeq?: number;
    };
    const slug = sanitizeProjectSlug(body.project || "gyra-starter");
    const conversationId = sanitizeConversationId(body.conversationId);
    const access = assertWorkspaceAccess(guard.ctx, {
      projectSlug: slug,
      conversationId: conversationId || undefined,
      requireMutate: true,
      autoAttachIfUnowned: false,
    });
    if (!access.ok) return buildAccessDeniedResponse(access);

    const command = String(body.command ?? "").trim();
    if (!command) {
      return Response.json({ ok: false, error: "Command is required." }, { status: 400 });
    }

    const risk = classifyCommandRisk(command, "autonomous");
    if (risk.blocked) {
      return Response.json(
        { ok: false, error: risk.reason || "Blocked command." },
        { status: 403 },
      );
    }

    return runtimeSubmitAndStreamTerminal(
      {
        clientRequestId:
          body.clientRequestId?.trim() ||
          req.headers.get("x-gyra-request-id")?.trim() ||
          undefined,
        projectSlug: slug,
        conversationId: conversationId || undefined,
        cwd: typeof body.cwd === "string" ? body.cwd : undefined,
        userId: guard.ctx.userId,
        command,
        timeoutMs: body.timeoutMs ?? 120_000,
      },
      {
        stream: body.stream !== false,
        afterSeq: typeof body.afterSeq === "number" ? body.afterSeq : 0,
      },
    );
  } catch (err) {
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : "Terminal execution failed" },
      { status: 500 },
    );
  }
}

/**
 * DELETE /api/coding/live/terminal?jobId=<id>
 * Stops a running terminal command cleanly.
 */
export async function DELETE(req: Request) {
  const guard = await guardCodingRoute(req, {
    bucket: "live-terminal-cancel",
    limitPerMin: 60,
    requireMutation: true,
  });
  if (!guard.ok) return guard.response;

  const url = new URL(req.url);
  const jobId = url.searchParams.get("jobId")?.trim() || "";
  if (!jobId) {
    return Response.json({ ok: false, error: "jobId is required." }, { status: 400 });
  }
  const job = await runtimeGetTerminalJob(jobId);
  if (!job) {
    return Response.json({ ok: false, error: "Terminal job not found." }, { status: 404 });
  }
  const access = assertTerminalJobAccess(guard.ctx, job, true);
  if (!access.ok) return buildAccessDeniedResponse(access);

  const cancelled = await runtimeCancelTerminalJob(jobId);
  return Response.json(cancelled, { status: cancelled.ok ? 200 : 404 });
}
