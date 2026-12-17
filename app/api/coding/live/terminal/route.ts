import { classifyCommandRisk } from "@/app/lib/coding/approvals";
import { guardCodingRoute } from "@/app/lib/coding/authGuard";
import {
  runtimeGetTerminalJob,
  runtimeListProjectTerminalJobs,
  runtimeStreamTerminalJob,
  runtimeSubmitAndStreamTerminal,
} from "@/app/lib/coding/runtimeClient";
import { sanitizeProjectSlug } from "@/app/lib/coding/vpsFs";

export const dynamic = "force-dynamic";

/**
 * GET /api/coding/live/terminal
 * - `?jobId=<id>&stream=1&afterSeq=<N>`: resumes sequenced SSE output for a running/completed command.
 * - `?jobId=<id>`: returns durable terminal job snapshot.
 * - `?project=<slug>&limit=<N>`: returns recent durable terminal jobs for on-demand history restoration.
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
    if (wantStream) {
      return runtimeStreamTerminalJob(jobId, afterSeq);
    }
    const job = await runtimeGetTerminalJob(jobId);
    if (!job) {
      return Response.json({ ok: false, error: "Terminal job not found" }, { status: 404 });
    }
    return Response.json({ ok: true, job });
  }

  const slug = sanitizeProjectSlug(url.searchParams.get("project") || "gyra-starter");
  const limit = Number(url.searchParams.get("limit") || 15);
  const jobs = await runtimeListProjectTerminalJobs(slug, limit);
  return Response.json({ ok: true, project: slug, jobs });
}

/**
 * POST /api/coding/live/terminal
 * Idempotently starts a durable background terminal command (decoupled from browser disconnect!).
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
      command?: string;
      timeoutMs?: number;
      stream?: boolean;
      afterSeq?: number;
    };
    const slug = sanitizeProjectSlug(body.project || "gyra-starter");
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
