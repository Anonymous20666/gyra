import { NextResponse } from "next/server";
import { guardCodingRoute } from "@/app/lib/coding/authGuard";
import {
  runtimeControlPreview,
  runtimeGetPreviewStatus,
  runtimeSuspendSandbox,
  runtimeWakeSandbox,
} from "@/app/lib/coding/runtimeClient";
import { sanitizeProjectSlug } from "@/app/lib/coding/vpsFs";
import {
  assertWorkspaceAccess,
  buildAccessDeniedResponse,
} from "@/app/lib/coding/workspaceAccess";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const guard = await guardCodingRoute(req, { bucket: "preview-status", limitPerMin: 120 });
  if (!guard.ok) return guard.response;

  const url = new URL(req.url);
  const slug = sanitizeProjectSlug(url.searchParams.get("project") || "gyra-starter");
  const convId = url.searchParams.get("conversationId");
  const access = assertWorkspaceAccess(guard.ctx, {
    projectSlug: slug,
    conversationId: convId,
    requireMutate: false,
    autoAttachIfUnowned: false,
  });
  if (!access.ok) return buildAccessDeniedResponse(access);
  const status = await runtimeGetPreviewStatus(slug);
  return NextResponse.json({ ok: true, preview: status });
}

export async function POST(req: Request) {
  const guard = await guardCodingRoute(req, {
    bucket: "preview-mutate",
    limitPerMin: 30,
    requireMutation: true,
  });
  if (!guard.ok) return guard.response;

  try {
    const body = (await req.json()) as {
      project?: string;
      conversationId?: string;
      action?: "start" | "stop" | "restart" | "status" | "keepalive" | "suspend" | "wake" | "suspend_sandbox";
      command?: string;
      leaseMs?: number;
    };

    const slug = sanitizeProjectSlug(body.project || "gyra-starter");
    const access = assertWorkspaceAccess(guard.ctx, {
      projectSlug: slug,
      conversationId: body.conversationId,
      requireMutate: true,
      autoAttachIfUnowned: false,
    });
    if (!access.ok) return buildAccessDeniedResponse(access);
    const action = body.action || "status";

    if (action === "wake") {
      const wake = await runtimeWakeSandbox(slug);
      const preview = await runtimeGetPreviewStatus(slug);
      return NextResponse.json({ ok: true, sandbox: wake, preview });
    }

    if (action === "suspend_sandbox") {
      const susp = await runtimeSuspendSandbox(slug);
      const preview = await runtimeGetPreviewStatus(slug);
      return NextResponse.json({ ...susp, preview }, { status: susp.ok ? 200 : 409 });
    }

    const result = await runtimeControlPreview({
      slug,
      action,
      command: body.command,
      leaseMs: body.leaseMs,
    });

    return NextResponse.json({
      ok: result.ok,
      preview: result.preview,
      error: result.error,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Preview operation failed" },
      { status: 500 },
    );
  }
}
