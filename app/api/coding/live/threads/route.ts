import { NextResponse } from "next/server";
import { guardCodingRoute } from "@/app/lib/coding/authGuard";
import {
  readPersistedProjectThreads,
  writePersistedProjectThreads,
} from "@/app/lib/coding/threadStore";
import { sanitizeProjectSlug } from "@/app/lib/coding/vpsFs";
import {
  assertWorkspaceAccess,
  buildAccessDeniedResponse,
} from "@/app/lib/coding/workspaceAccess";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const guard = await guardCodingRoute(req, { bucket: "threads-read", limitPerMin: 120 });
  if (!guard.ok) return guard.response;

  const url = new URL(req.url);
  const slug = sanitizeProjectSlug(url.searchParams.get("project") || "gyra-starter");
  const access = assertWorkspaceAccess(guard.ctx, {
    projectSlug: slug,
    requireMutate: false,
    autoAttachIfUnowned: false,
  });
  if (!access.ok) return buildAccessDeniedResponse(access);
  const { conversations, settings } = readPersistedProjectThreads(slug, guard.ctx.userId);
  return NextResponse.json({
    ok: true,
    project: slug,
    conversations,
    settings,
  });
}

export async function POST(req: Request) {
  const guard = await guardCodingRoute(req, {
    bucket: "threads-write",
    limitPerMin: 90,
    requireMutation: true,
  });
  if (!guard.ok) return guard.response;

  try {
    const body = (await req.json()) as {
      project?: string;
      conversations?: unknown[];
      settings?: Record<string, unknown>;
    };
    const slug = sanitizeProjectSlug(body.project || "gyra-starter");
    const access = assertWorkspaceAccess(guard.ctx, {
      projectSlug: slug,
      requireMutate: true,
      autoAttachIfUnowned: false,
    });
    if (!access.ok) return buildAccessDeniedResponse(access);
    writePersistedProjectThreads(
      slug,
      { conversations: body.conversations, settings: body.settings },
      guard.ctx.userId,
    );
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to persist threads" },
      { status: 500 },
    );
  }
}
