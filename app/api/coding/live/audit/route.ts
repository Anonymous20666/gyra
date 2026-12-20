import { NextRequest, NextResponse } from "next/server";
import { guardCodingRoute } from "@/app/lib/coding/authGuard";
import {
  appendAuditEvent,
  listTaskUsageRecords,
  queryAuditEvents,
} from "@/app/lib/coding/runtimeDb";
import {
  assertWorkspaceAccess,
  buildAccessDeniedResponse,
} from "@/app/lib/coding/workspaceAccess";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const guard = await guardCodingRoute(req, {
    bucket: "live-audit-read",
    limitPerMin: 120,
    requireMutation: false,
  });
  if (!guard.ok) return guard.response;

  const sp = req.nextUrl.searchParams;
  const q = sp.get("q") || undefined;
  const projectSlug = sp.get("project") || undefined;
  const taskId = sp.get("taskId") || undefined;
  const conversationId = sp.get("conversationId") || undefined;
  const category = sp.get("category") || undefined;
  const status = sp.get("status") || undefined;
  const limit = Number(sp.get("limit") || 80);
  const offset = Number(sp.get("offset") || 0);
  const format = sp.get("format") || "json";

  if (projectSlug) {
    const access = assertWorkspaceAccess(guard.ctx, {
      projectSlug,
      conversationId,
      requireMutate: false,
      autoAttachIfUnowned: false,
    });
    if (!access.ok) return buildAccessDeniedResponse(access);
  }

  const { events, total } = queryAuditEvents({
    q,
    projectSlug: guard.ctx.scopedProject || projectSlug,
    taskId,
    conversationId,
    userId: guard.ctx.userId,
    category,
    status,
    limit,
    offset,
  });

  const usageRecords = listTaskUsageRecords({
    conversationId,
    projectSlug: guard.ctx.scopedProject || projectSlug,
    userId: guard.ctx.userId,
    limit: 40,
  });

  const totals = usageRecords.reduce(
    (acc, r) => ({
      promptTokens: acc.promptTokens + r.promptTokens,
      completionTokens: acc.completionTokens + r.completionTokens,
      totalTokens: acc.totalTokens + r.totalTokens,
      estimatedCostUsd: Math.round((acc.estimatedCostUsd + r.estimatedCostUsd) * 100_000) / 100_000,
      toolCalls: acc.toolCalls + r.toolCalls,
      stepsUsed: acc.stepsUsed + r.stepsUsed,
    }),
    { promptTokens: 0, completionTokens: 0, totalTokens: 0, estimatedCostUsd: 0, toolCalls: 0, stepsUsed: 0 },
  );

  if (format === "md") {
    const lines = [
      `# Vinsin Execution Audit Log`,
      ``,
      `- Total matching events: ${total}`,
      `- Recorded usage: ${totals.totalTokens.toLocaleString()} tokens ($${totals.estimatedCostUsd.toFixed(4)} est.) across ${usageRecords.length} task(s)`,
      ``,
      `| Time | Project | Category | Action | Status | Summary |`,
      `| --- | --- | --- | --- | --- | --- |`,
      ...events.map((e) => {
        const ts = new Date(e.createdAt).toISOString();
        const safeSum = e.summary.replace(/\|/g, "\\|").replace(/\n/g, " ").slice(0, 140);
        return `| ${ts} | ${e.projectSlug || "-"} | ${e.category} | ${e.action} | ${e.status} | ${safeSum} |`;
      }),
    ];
    return new NextResponse(lines.join("\n"), {
      status: 200,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename="gyra-audit-${projectSlug || "all"}.md"`,
      },
    });
  }

  return NextResponse.json({
    ok: true,
    total,
    events,
    usage: {
      totals,
      tasks: usageRecords,
    },
  });
}

export async function POST(req: NextRequest) {
  const guard = await guardCodingRoute(req, {
    bucket: "live-audit-write",
    limitPerMin: 60,
    requireMutation: false,
  });
  if (!guard.ok) return guard.response;

  try {
    const body = (await req.json()) as {
      action?: "feedback";
      taskId?: string;
      conversationId?: string;
      project?: string;
      rating?: "up" | "down";
      note?: string;
    };
    if (body.action === "feedback") {
      const rating = body.rating === "down" ? "down" : "up";
      const rec = appendAuditEvent({
        taskId: body.taskId,
        conversationId: body.conversationId,
        projectSlug: body.project,
        userId: guard.ctx.userId,
        category: "feedback",
        action: `thumbs_${rating}`,
        status: "ok",
        summary: `User rated run ${rating === "up" ? "helpful" : "needs improvement"}${body.note ? `: ${body.note.slice(0, 200)}` : ""}`,
        details: { rating, note: body.note ?? "" },
      });
      return NextResponse.json({ ok: true, event: rec });
    }
    return NextResponse.json({ ok: false, error: "Unsupported audit action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Audit log write failed" },
      { status: 400 },
    );
  }
}
