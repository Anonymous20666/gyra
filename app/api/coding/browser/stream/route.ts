import { guardCodingRoute } from "@/app/lib/coding/authGuard";
import { sanitizeProjectSlug } from "@/app/lib/coding/vpsFs";

export const dynamic = "force-dynamic";

const BROWSER_USE_BASE =
  process.env.GYRA_BROWSER_USE_URL || "http://127.0.0.1:3015";

export async function GET(req: Request) {
  const guard = await guardCodingRoute(req, {
    bucket: "browser-stream",
    limitPerMin: 60,
    requireCsrfHeader: false,
  });
  if (!guard.ok) return guard.response;

  const url = new URL(req.url);
  const session = sanitizeProjectSlug(
    url.searchParams.get("session") || url.searchParams.get("project") || "gyra-starter",
  );

  try {
    const upstream = await fetch(
      `${BROWSER_USE_BASE}/session/stream?session=${encodeURIComponent(session)}`,
      {
        cache: "no-store",
        signal: req.signal,
      },
    );
    if (!upstream.ok || !upstream.body) {
      return new Response("Cloud browser stream unavailable", { status: 503 });
    }
    return new Response(upstream.body, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  } catch {
    return new Response("Cloud browser session offline", { status: 503 });
  }
}
