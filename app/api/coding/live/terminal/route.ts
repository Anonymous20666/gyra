import { classifyCommandRisk } from "@/app/lib/coding/approvals";
import { guardCodingRoute } from "@/app/lib/coding/authGuard";
import { runVpsShellCommand, sanitizeProjectSlug } from "@/app/lib/coding/vpsFs";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const guard = await guardCodingRoute(req, {
    bucket: "live-terminal",
    limitPerMin: 45,
    requireMutation: true,
  });
  if (!guard.ok) return guard.response;

  try {
    const body = (await req.json()) as {
      project?: string;
      command?: string;
      timeoutMs?: number;
    };
    const slug = sanitizeProjectSlug(body.project || "gyra-starter");
    const command = String(body.command ?? "").trim();

    const risk = classifyCommandRisk(command, "autonomous");
    if (risk.blocked) {
      return Response.json({ ok: false, error: risk.reason || "Blocked command." }, { status: 403 });
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (payload: Record<string, unknown>) => {
          try {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
          } catch {
            // stream closed
          }
        };

        send({ type: "start", command, timestamp: Date.now() });

        const result = await runVpsShellCommand(slug, command, {
          timeoutMs: body.timeoutMs ?? 60_000,
          abortSignal: req.signal,
          onChunk: (streamKind, chunk) => {
            send({ type: "chunk", stream: streamKind, text: chunk });
          },
        });

        send({
          type: "exit",
          exitCode: result.exitCode,
          durationMs: result.durationMs,
          timedOut: Boolean(result.timedOut),
        });
        try {
          controller.close();
        } catch {
          // already closed
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (err) {
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : "Terminal execution failed" },
      { status: 500 },
    );
  }
}
