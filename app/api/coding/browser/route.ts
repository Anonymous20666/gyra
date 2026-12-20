import { NextRequest, NextResponse } from "next/server";
import { guardCodingRoute } from "@/app/lib/coding/authGuard";
import {
  captureWorkspaceBrowserScreenshot,
  recordWorkspaceBrowserClip,
} from "@/app/lib/coding/browserScreenshot";
import { sanitizeProjectSlug } from "@/app/lib/coding/vpsFs";
import {
  assertWorkspaceAccess,
  buildAccessDeniedResponse,
} from "@/app/lib/coding/workspaceAccess";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const BROWSER_USE_BASE =
  process.env.GYRA_BROWSER_USE_URL || "http://127.0.0.1:3015";

export async function GET(req: NextRequest) {
  const guard = await guardCodingRoute(req, { bucket: "browser-read", limitPerMin: 180 });
  if (!guard.ok) return guard.response;

  const mode = req.nextUrl.searchParams.get("mode") || "state";
  const session = sanitizeProjectSlug(
    req.nextUrl.searchParams.get("session") || req.nextUrl.searchParams.get("project") || "gyra-starter",
  );
  if (mode !== "health") {
    const access = assertWorkspaceAccess(guard.ctx, {
      projectSlug: session,
      requireMutate: false,
      autoAttachIfUnowned: false,
    });
    if (!access.ok) return buildAccessDeniedResponse(access);
  }
  const target =
    mode === "health"
      ? `${BROWSER_USE_BASE}/health`
      : `${BROWSER_USE_BASE}/session/state?session=${encodeURIComponent(session)}`;

  try {
    const res = await fetch(target, { cache: "no-store" });
    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        offline: true,
        error: err instanceof Error ? err.message : "Cloud browser service unavailable",
      },
      { status: 503 },
    );
  }
}

export async function POST(req: NextRequest) {
  const guard = await guardCodingRoute(req, {
    bucket: "browser-mutate",
    limitPerMin: 120,
    requireMutation: true,
  });
  if (!guard.ok) return guard.response;

  try {
    const body = (await req.json()) as {
      action?: string;
      session?: string;
      project?: string;
      url?: string;
      x?: number;
      y?: number;
      text?: string;
      key?: string;
      pressEnter?: boolean;
      deltaY?: number;
      width?: number;
      height?: number;
      task?: string;
      subAction?: string;
      elementIndex?: number;
      selector?: string;
      value?: string;
      timeoutMs?: number;
    };

    const session = sanitizeProjectSlug(body.session || body.project || "gyra-starter");
    const access = assertWorkspaceAccess(guard.ctx, {
      projectSlug: session,
      requireMutate: true,
      autoAttachIfUnowned: false,
    });
    if (!access.ok) return buildAccessDeniedResponse(access);
    const action = body.action || "";
    let endpoint = "";
    let payload: Record<string, unknown> | undefined;

    switch (action) {
      case "navigate":
        endpoint = "/session/navigate";
        payload = { url: body.url ?? "", session };
        break;
      case "click":
        endpoint = "/session/click";
        payload = { x: body.x ?? 0.5, y: body.y ?? 0.5, session };
        break;
      case "type":
        endpoint = "/session/type";
        payload = {
          text: body.text ?? "",
          pressEnter: Boolean(body.pressEnter),
          key: body.key,
          session,
        };
        break;
      case "scroll":
        endpoint = "/session/scroll";
        payload = { deltaY: body.deltaY ?? 320, session };
        break;
      case "viewport":
        endpoint = "/session/viewport";
        payload = {
          width: body.width ?? 1280,
          height: body.height ?? 800,
          session,
        };
        break;
      case "interact":
        endpoint = "/session/interact";
        payload = {
          session,
          action: body.subAction ?? "click",
          elementIndex: body.elementIndex,
          selector: body.selector,
          value: body.value,
          pressEnter: Boolean(body.pressEnter),
          deltaY: body.deltaY ?? 360,
          timeoutMs: body.timeoutMs ?? 6000,
        };
        break;
      case "back":
      case "forward":
      case "reload":
        endpoint = `/session/action/${action}?session=${encodeURIComponent(session)}`;
        break;
      case "agent_run":
        endpoint = "/agent/run";
        payload = { task: body.task ?? "", url: body.url, session };
        break;
      case "screenshot": {
        const shot = await captureWorkspaceBrowserScreenshot({
          slug: session,
          url: body.url,
          selector: body.selector,
        });
        return NextResponse.json({
          ok: true,
          url: shot.url,
          title: shot.title,
          savedRelativePath: shot.savedRelativePath,
          rawPreviewUrl: shot.rawPreviewUrl,
          byteSize: shot.byteSize,
          layout: shot.layout,
        });
      }
      case "record_start":
      case "record_stop":
      case "record_clip": {
        const rec = await recordWorkspaceBrowserClip({
          slug: session,
          action:
            action === "record_start"
              ? "start"
              : action === "record_stop"
                ? "stop"
                : "record_clip",
          url: body.url,
        });
        return NextResponse.json(rec);
      }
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
    const data = await res.json().catch(() => ({ ok: false, error: "Invalid browser response" }));
    return NextResponse.json(data, { status: res.status });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Cloud browser request failed",
      },
      { status: 502 },
    );
  }
}
