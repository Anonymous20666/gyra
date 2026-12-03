import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const BROWSER_USE_BASE =
  process.env.GYRA_BROWSER_USE_URL || "http://127.0.0.1:3015";

export async function GET(req: NextRequest) {
  const mode = req.nextUrl.searchParams.get("mode") || "state";
  const target =
    mode === "health"
      ? `${BROWSER_USE_BASE}/health`
      : `${BROWSER_USE_BASE}/session/state`;

  try {
    const res = await fetch(target, { cache: "no-store" });
    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        offline: true,
        error: err instanceof Error ? err.message : "Live browser service unavailable",
      },
      { status: 503 },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action?: string;
      url?: string;
      x?: number;
      y?: number;
      text?: string;
      pressEnter?: boolean;
      deltaY?: number;
      task?: string;
    };

    const action = body.action || "";
    let endpoint = "";
    let payload: Record<string, unknown> | undefined;

    switch (action) {
      case "navigate":
        endpoint = "/session/navigate";
        payload = { url: body.url ?? "" };
        break;
      case "click":
        endpoint = "/session/click";
        payload = { x: body.x ?? 0.5, y: body.y ?? 0.5 };
        break;
      case "type":
        endpoint = "/session/type";
        payload = {
          text: body.text ?? "",
          pressEnter: Boolean(body.pressEnter),
          key: (body as { key?: string }).key,
        };
        break;
      case "scroll":
        endpoint = "/session/scroll";
        payload = { deltaY: body.deltaY ?? 320 };
        break;
      case "viewport":
        endpoint = "/session/viewport";
        payload = {
          width: (body as { width?: number }).width ?? 1280,
          height: (body as { height?: number }).height ?? 800,
        };
        break;
      case "back":
      case "forward":
      case "reload":
        endpoint = `/session/action/${action}`;
        break;
      case "agent_run":
        endpoint = "/agent/run";
        payload = { task: body.task ?? "", url: body.url };
        break;
      default:
        return NextResponse.json(
          { ok: false, error: `Unsupported browser action: ${action}` },
          { status: 400 },
        );
    }

    const res = await fetch(`${BROWSER_USE_BASE}${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload ? JSON.stringify(payload) : undefined,
      cache: "no-store",
    });
    const data = await res.json().catch(() => ({ ok: false, error: "Invalid upstream response" }));
    return NextResponse.json(data, { status: res.status });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Live browser request failed",
      },
      { status: 502 },
    );
  }
}
