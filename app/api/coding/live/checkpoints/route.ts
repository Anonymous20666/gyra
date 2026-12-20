import { guardCodingRoute } from "@/app/lib/coding/authGuard";
import {
  createTurnCheckpoint,
  listWorkspaceCheckpoints,
  previewCheckpointDiff,
  restoreCheckpointSafe,
} from "@/app/lib/coding/checkpointEngine";
import {
  readWorkspaceFilesOnDisk,
  sanitizeConversationId,
  sanitizeProjectSlug,
} from "@/app/lib/coding/vpsFs";
import {
  assertWorkspaceAccess,
  buildAccessDeniedResponse,
} from "@/app/lib/coding/workspaceAccess";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const guard = await guardCodingRoute(req, {
    bucket: "live-checkpoints-read",
    limitPerMin: 120,
    requireMutation: false,
  });
  if (!guard.ok) return guard.response;

  const url = new URL(req.url);
  const slug = sanitizeProjectSlug(url.searchParams.get("project") || "gyra-starter");
  const convId = sanitizeConversationId(url.searchParams.get("conversationId"));
  const access = assertWorkspaceAccess(guard.ctx, {
    projectSlug: slug,
    conversationId: convId || undefined,
    requireMutate: false,
    autoAttachIfUnowned: false,
  });
  if (!access.ok) return buildAccessDeniedResponse(access);

  const checkpointId = url.searchParams.get("checkpointId")?.trim();
  const wantDiff = url.searchParams.get("diff") === "1";

  try {
    if (checkpointId && wantDiff) {
      const preview = await previewCheckpointDiff(slug, checkpointId);
      return Response.json({ ok: true, preview });
    }
    const allCheckpoints = listWorkspaceCheckpoints(slug);
    const checkpoints =
      convId && convId !== "all"
        ? allCheckpoints.filter((c) => !c.conversationId || c.conversationId === convId)
        : allCheckpoints;
    return Response.json({ ok: true, project: slug, checkpoints });
  } catch (err) {
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to inspect checkpoints" },
      { status: 400 },
    );
  }
}

export async function POST(req: Request) {
  const guard = await guardCodingRoute(req, {
    bucket: "live-checkpoints-write",
    limitPerMin: 60,
    requireMutation: true,
  });
  if (!guard.ok) return guard.response;

  try {
    const body = (await req.json()) as {
      project?: string;
      action?: "create" | "restore";
      label?: string;
      checkpointId?: string;
      selectedFiles?: string[];
      preserveUnrelatedUserEdits?: boolean;
      conversationId?: string;
    };
    const slug = sanitizeProjectSlug(body.project || "gyra-starter");
    const access = assertWorkspaceAccess(guard.ctx, {
      projectSlug: slug,
      conversationId: body.conversationId,
      requireMutate: true,
      autoAttachIfUnowned: false,
    });
    if (!access.ok) return buildAccessDeniedResponse(access);

    if (body.action === "create") {
      const checkpoint = await createTurnCheckpoint(slug, {
        label: body.label || "Manual snapshot",
        conversationId: body.conversationId,
        userId: guard.ctx.userId,
      });
      return Response.json({ ok: true, checkpoint });
    }

    if (body.action === "restore") {
      const checkpointId = (body.checkpointId || "").trim();
      if (!checkpointId) {
        return Response.json({ ok: false, error: "checkpointId is required" }, { status: 400 });
      }
      const result = await restoreCheckpointSafe(slug, checkpointId, {
        selectedFiles: body.selectedFiles,
        preserveUnrelatedUserEdits: body.preserveUnrelatedUserEdits !== false,
        conversationId: body.conversationId,
        userId: guard.ctx.userId,
      });
      return Response.json({
        ok: true,
        result,
        files: readWorkspaceFilesOnDisk(slug),
      });
    }

    return Response.json({ ok: false, error: "Unsupported checkpoint action" }, { status: 400 });
  } catch (err) {
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : "Checkpoint operation failed" },
      { status: 400 },
    );
  }
}
