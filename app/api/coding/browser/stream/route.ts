export const dynamic = "force-dynamic";

const BROWSER_USE_BASE =
  process.env.GYRA_BROWSER_USE_URL || "http://127.0.0.1:3015";

export async function GET(req: Request) {
  try {
    const upstream = await fetch(`${BROWSER_USE_BASE}/session/stream`, {
      cache: "no-store",
      signal: req.signal,
    });
    if (!upstream.ok || !upstream.body) {
      return new Response("browser-use stream unavailable", { status: 503 });
    }
    return new Response(upstream.body, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch {
    return new Response("browser-use daemon offline", { status: 503 });
  }
}
