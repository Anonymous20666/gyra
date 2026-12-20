import { NextRequest, NextResponse } from "next/server";
import { guardCodingRoute } from "@/app/lib/coding/authGuard";
import { discoverPlatformCapabilities } from "@/app/lib/coding/capabilityRegistry";
import {
  computeAggregatedCapabilityMatrix,
  readStoredEvaluationRuns,
  type FailureCategory,
} from "@/app/lib/coding/evalRecorder";
import { listRunningWorkspacePreviews } from "@/app/lib/coding/processManager";
import {
  getConversationWorkspace,
  listUserProjectsOnDisk,
  listVpsProjectsOnDisk,
  sanitizeProjectSlug,
} from "@/app/lib/coding/vpsFs";
import {
  assertWorkspaceAccess,
  buildAccessDeniedResponse,
} from "@/app/lib/coding/workspaceAccess";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const guard = await guardCodingRoute(req, { bucket: "eval-read", limitPerMin: 120 });
  if (!guard.ok) return guard.response;

  try {
    const slug = sanitizeProjectSlug(req.nextUrl.searchParams.get("project") || "gyra-starter");
    const convId = req.nextUrl.searchParams.get("conversationId") || "";
    const access = assertWorkspaceAccess(guard.ctx, {
      projectSlug: slug,
      conversationId: convId && convId !== "all" ? convId : undefined,
      requireMutate: false,
      autoAttachIfUnowned: false,
    });
    if (!access.ok) return buildAccessDeniedResponse(access);
    const limit = Math.min(Math.max(Number(req.nextUrl.searchParams.get("limit") || "40"), 1), 120);

    const allowedProjects = guard.ctx.scopedProject
      ? listVpsProjectsOnDisk().filter((p) => p.slug === sanitizeProjectSlug(guard.ctx.scopedProject!))
      : guard.ctx.userId
        ? listUserProjectsOnDisk(guard.ctx.userId)
        : listVpsProjectsOnDisk();
    const allowedSlugSet = new Set(allowedProjects.map((p) => p.slug));

    const [manifest, allRuns] = await Promise.all([
      discoverPlatformCapabilities(slug, req, "build"),
      Promise.resolve(readStoredEvaluationRuns()),
    ]);

    const runs = allRuns.filter(
      (r) => !r.primaryProjectSlug || allowedSlugSet.has(r.primaryProjectSlug),
    );
    const filteredRuns = convId && convId !== "all"
      ? runs.filter((r) => r.conversationId === convId)
      : runs.filter((r) => !slug || r.primaryProjectSlug === slug);

    const aggregatedCoverage = computeAggregatedCapabilityMatrix(runs, manifest);
    const failureBreakdown: Record<FailureCategory, number> = {
      model_limitation: 0,
      poor_reasoning_or_planning: 0,
      missing_tool: 0,
      incorrect_tool_selection: 0,
      tool_connection_failure: 0,
      tool_execution_failure: 0,
      context_loss: 0,
      streaming_failure: 0,
      rendering_failure: 0,
      workspace_problem: 0,
      project_architecture_problem: 0,
      security_restriction: 0,
      external_dependency_failure: 0,
      user_interaction_problem: 0,
    };

    for (const r of runs) {
      for (const e of r.errors ?? []) {
        if (e.category in failureBreakdown) {
          failureBreakdown[e.category] += 1;
        }
      }
    }

    const ttftSamples = runs
      .map((r) => r.streamingLatency.ttftMs)
      .filter((v): v is number => typeof v === "number" && v >= 0)
      .sort((a, b) => a - b);
    const ttfrSamples = runs
      .map((r) => r.streamingLatency.ttfrMs)
      .filter((v): v is number => typeof v === "number" && v >= 0)
      .sort((a, b) => a - b);

    const median = (arr: number[]) =>
      arr.length === 0 ? null : arr[Math.floor(arr.length / 2)];

    return NextResponse.json({
      ok: true,
      timestamp: new Date().toISOString(),
      activeProjectSlug: slug,
      conversationWorkspace:
        convId && convId !== "all"
          ? getConversationWorkspace(convId, slug, { createIfMissing: false })
          : null,
      totalProjectsOnDisk: allowedProjects.length,
      runningPreviews: listRunningWorkspacePreviews().filter((p) => allowedSlugSet.has(p.slug)),
      services: manifest.services,
      model: manifest.model,
      genUiCatalogCount: manifest.genUiCatalog.length,
      summaryMetrics: {
        totalRecordedRuns: runs.length,
        completedRuns: runs.filter((r) => r.finalStatus === "completed").length,
        failedRuns: runs.filter((r) => r.finalStatus === "failed").length,
        medianTtftMs: median(ttftSamples),
        medianTtfrMs: median(ttfrSamples),
        verifiedCapabilitiesCount: aggregatedCoverage.filter((c) => c.result === "verified").length,
        availableCapabilitiesCount: aggregatedCoverage.filter((c) => c.available !== "unavailable").length,
        untestedCapabilitiesCount: aggregatedCoverage.filter((c) => c.result === "untested").length,
      },
      aggregatedCoverage,
      failureBreakdown,
      runs: filteredRuns.slice(0, limit),
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to load evaluation telemetry" },
      { status: 500 },
    );
  }
}
