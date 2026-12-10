import { NextResponse } from "next/server";
import { guardCodingRoute } from "@/app/lib/coding/authGuard";
import {
  getWorkspacePreviewStatus,
  startWorkspacePreview,
  stopWorkspacePreview,
} from "@/app/lib/coding/processManager";
import { sanitizeProjectSlug } from "@/app/lib/coding/vpsFs";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const guard = await guardCodingRoute(req, { bucket: "preview-status", limitPerMin: 120 });
  if (!guard.ok) return guard.response;

  const url = new URL(req.url);
  const slug = sanitizeProjectSlug(url.searchParams.get("project") || "gyra-starter");
  const status = await getWorkspacePreviewStatus(slug);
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
      action?: "start" | "stop" | "restart" | "status";
      command?: string;
    };

    const slug = sanitizeProjectSlug(body.project || "gyra-starter");
    const action = body.action || "status";

    if (action === "stop") {
      const preview = stopWorkspacePreview(slug);
      return NextResponse.json({ ok: true, preview });
    }

    if (action === "start" || action === "restart") {
      const preview = await startWorkspacePreview(slug, body.command);
      return NextResponse.json({
        ok: preview.ready,
        preview,
        error: preview.error,
      });
    }

    const preview = await getWorkspacePreviewStatus(slug);
    return NextResponse.json({ ok: true, preview });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Preview operation failed" },
      { status: 500 },
    );
  }
}
