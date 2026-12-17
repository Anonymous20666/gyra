import { guardCodingRoute } from "@/app/lib/coding/authGuard";
import { generateAiCodebaseSuggestions } from "@/app/lib/coding/codebaseSuggestions";
import {
  assertConversationProjectAccess,
  canUserAccessProject,
  getUserDefaultProjectSlug,
  sanitizeConversationId,
  sanitizeProjectSlug,
} from "@/app/lib/coding/vpsFs";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * POST /api/coding/live/suggestions
 * Inspects the active project's real files, stack, and latest completed turn, and generates
 * 3-4 concrete, codebase-aware after-work suggestions (Google AI Studio style) via the active AI model.
 */
export async function POST(req: Request) {
  const guard = await guardCodingRoute(req, {
    bucket: "live-suggestions",
    limitPerMin: 40,
    requireMutation: false,
  });
  if (!guard.ok) return guard.response;

  try {
    const body = (await req.json()) as {
      project?: string;
      conversationId?: string;
      runId?: string;
      modelId?: string;
      lastPrompt?: string;
      lastSummary?: string;
      filesTouched?: string[];
      forceRefresh?: boolean;
    };

    const scopedUserId = guard.ctx.userId;
    const defaultSlug = scopedUserId ? getUserDefaultProjectSlug(scopedUserId) : "gyra-starter";
    let slug = sanitizeProjectSlug(
      body.project && (!scopedUserId || body.project !== "gyra-starter")
        ? body.project
        : defaultSlug,
    );
    if (scopedUserId && !canUserAccessProject(scopedUserId, slug)) {
      return Response.json({ ok: false, error: "Forbidden workspace access" }, { status: 403 });
    }

    const conversationId = sanitizeConversationId(body.conversationId) || undefined;
    if (conversationId) {
      assertConversationProjectAccess(conversationId, slug, {
        allowCrossProject: true,
        autoAttachIfUnowned: true,
      });
    }

    const out = await generateAiCodebaseSuggestions({
      req,
      projectSlug: slug,
      conversationId,
      runId: typeof body.runId === "string" ? body.runId : undefined,
      modelId: typeof body.modelId === "string" ? body.modelId : undefined,
      lastPrompt: typeof body.lastPrompt === "string" ? body.lastPrompt : undefined,
      lastSummary: typeof body.lastSummary === "string" ? body.lastSummary : undefined,
      filesTouched: Array.isArray(body.filesTouched)
        ? body.filesTouched.map(String).slice(0, 20)
        : undefined,
      forceRefresh: Boolean(body.forceRefresh),
    });

    return Response.json({
      ok: true,
      ...out,
    });
  } catch (err) {
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to generate suggestions" },
      { status: 500 },
    );
  }
}
