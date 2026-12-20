import { NextRequest, NextResponse } from "next/server";
import { guardCodingRoute } from "@/app/lib/coding/authGuard";
import {
  deleteWorkspaceEnvVar,
  listMaskedWorkspaceEnv,
  upsertWorkspaceEnvVar,
} from "@/app/lib/coding/devPack";
import { sanitizeProjectSlug } from "@/app/lib/coding/vpsFs";
import {
  assertWorkspaceAccess,
  buildAccessDeniedResponse,
} from "@/app/lib/coding/workspaceAccess";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const guard = await guardCodingRoute(req, { bucket: "devpack-env-read", limitPerMin: 60 });
  if (!guard.ok) return guard.response;
  try {
    const project = sanitizeProjectSlug(req.nextUrl.searchParams.get("project") || "gyra-starter");
    const access = assertWorkspaceAccess(guard.ctx, {
      projectSlug: project,
      requireMutate: false,
      autoAttachIfUnowned: false,
    });
    if (!access.ok) return buildAccessDeniedResponse(access);
    return NextResponse.json({
      ok: true,
      project,
      vars: listMaskedWorkspaceEnv(project),
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Unable to read project environment." },
      { status: 400 },
    );
  }
}

export async function POST(req: NextRequest) {
  const guard = await guardCodingRoute(req, {
    bucket: "devpack-env-mutate",
    limitPerMin: 30,
    requireMutation: true,
  });
  if (!guard.ok) return guard.response;
  try {
    const body = (await req.json()) as {
      action?: "set" | "delete";
      project?: string;
      key?: string;
      value?: string;
    };
    const project = sanitizeProjectSlug(body.project || "gyra-starter");
    const access = assertWorkspaceAccess(guard.ctx, {
      projectSlug: project,
      requireMutate: true,
      autoAttachIfUnowned: false,
    });
    if (!access.ok) return buildAccessDeniedResponse(access);

    if (body.action === "set") {
      const vars = upsertWorkspaceEnvVar(project, body.key ?? "", body.value ?? "");
      return NextResponse.json({ ok: true, vars });
    }

    if (body.action === "delete" && body.key) {
      const vars = deleteWorkspaceEnvVar(project, body.key);
      return NextResponse.json({ ok: true, vars });
    }

    return NextResponse.json({ ok: false, error: "Unsupported env action." }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to update project environment." },
      { status: 400 },
    );
  }
}
