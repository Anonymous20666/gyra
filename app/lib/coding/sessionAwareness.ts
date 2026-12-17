import { listWorkspaceDaemons, type PublicDaemonSummary } from "./daemonManager";
import { listRunningWorkspacePreviews, type PublicPreviewStatus } from "./processManager";
import { readProjectMemoryOnDisk } from "./projectMemory";
import {
  getConversationDigest,
  listConversationTasks,
  type ConversationDigestEntry,
} from "./runtimeDb";
import {
  listConversationProjectsOnDisk,
  readWorkspaceFilesOnDisk,
  sanitizeProjectSlug,
} from "./vpsFs";

export interface ConversationProjectSnapshot {
  slug: string;
  isPrimary: boolean;
  rootPath: string;
  fileCount: number;
  preview: {
    running: boolean;
    lifecycleState: string;
    port: number | null;
    httpStatus: number | null;
    proxyPath: string;
    leaseRemainingMin: number | null;
  } | null;
  daemons: PublicDaemonSummary[];
  memoryExcerpt: string | null;
}

export interface ConversationAwarenessLedger {
  conversationId: string;
  activeProjectSlug: string;
  projects: ConversationProjectSnapshot[];
  activePreviewsCount: number;
  activeDaemonsCount: number;
  recentTasks: Array<{
    id: string;
    projectSlug: string;
    status: string;
    modelLabel: string;
    promptExcerpt: string;
  }>;
  historyDigest: ConversationDigestEntry[];
  totalRecordedTurns: number;
}

export function buildConversationAwarenessLedger(params: {
  conversationId?: string;
  activeProjectSlug: string;
  userId?: string;
}): ConversationAwarenessLedger {
  const activeSlug = sanitizeProjectSlug(params.activeProjectSlug);
  const convId = (params.conversationId || "").trim() || `conv-${activeSlug}`;

  const convProjects = listConversationProjectsOnDisk(convId, activeSlug);
  const runningPreviewMap = new Map<string, PublicPreviewStatus>(
    listRunningWorkspacePreviews().map((p) => [p.slug, p]),
  );

  let activePreviewsCount = 0;
  let activeDaemonsCount = 0;

  const projects: ConversationProjectSnapshot[] = convProjects.slice(0, 10).map((p) => {
    const livePreview = runningPreviewMap.get(p.slug);
    if (livePreview?.running) activePreviewsCount += 1;

    const daemons = listWorkspaceDaemons(p.slug).filter(
      (d) => d.status === "running" || d.status === "crashed",
    );
    activeDaemonsCount += daemons.filter((d) => d.status === "running").length;

    const mem = readProjectMemoryOnDisk(p.slug);
    const memoryExcerpt = mem.exists && mem.content.trim()
      ? mem.content.trim().replace(/\s+/g, " ").slice(0, 260)
      : null;

    const fileCount = Object.keys(readWorkspaceFilesOnDisk(p.slug, 150)).length;

    return {
      slug: p.slug,
      isPrimary: p.slug === activeSlug,
      rootPath: p.rootPath,
      fileCount,
      preview: livePreview
        ? {
            running: livePreview.running,
            lifecycleState: livePreview.lifecycleState,
            port: livePreview.port,
            httpStatus: livePreview.httpStatus,
            proxyPath: livePreview.proxyPath,
            leaseRemainingMin:
              typeof livePreview.leaseRemainingSec === "number"
                ? Math.max(1, Math.ceil(livePreview.leaseRemainingSec / 60))
                : null,
          }
        : null,
      daemons,
      memoryExcerpt,
    };
  });

  const { tasks } = listConversationTasks({
    conversationId: convId,
    userId: params.userId,
    limit: 8,
    offset: 0,
  });

  const digest = getConversationDigest(convId);

  return {
    conversationId: convId,
    activeProjectSlug: activeSlug,
    projects,
    activePreviewsCount,
    activeDaemonsCount,
    recentTasks: tasks.slice(0, 6).map((t) => ({
      id: t.id,
      projectSlug: t.projectSlug,
      status: t.status,
      modelLabel: t.modelLabel,
      promptExcerpt: t.prompt.replace(/\s+/g, " ").slice(0, 120),
    })),
    historyDigest: (digest?.entries ?? []).slice(-12),
    totalRecordedTurns: digest?.turnCount ?? 0,
  };
}

export function formatAwarenessLedgerForPrompt(ledger: ConversationAwarenessLedger): string {
  const lines: string[] = [
    `--- LIVE SESSION, JOBS & PRIOR WORK LEDGER (${ledger.projects.length} project(s), ${ledger.activePreviewsCount} live preview(s), ${ledger.activeDaemonsCount} running daemon(s)) ---`,
  ];

  for (const p of ledger.projects) {
    const previewDesc = p.preview?.running
      ? `PREVIEW LIVE :${p.preview.port} (HTTP ${p.preview.httpStatus ?? 200}, ~${p.preview.leaseRemainingMin ?? 20}m lease left, ${p.preview.proxyPath})`
      : p.preview?.lifecycleState === "suspended"
        ? "PREVIEW PAUSED (20m idle, files intact)"
        : "PREVIEW STOPPED";
    const daemonDesc =
      p.daemons.length > 0
        ? ` | Daemons: ${p.daemons.map((d) => `${d.name}(${d.status}, pid=${d.pid}, up=${d.uptimeSec}s)`).join(", ")}`
        : "";
    lines.push(
      `- ${p.slug}${p.isPrimary ? " [ACTIVE]" : ""} (${p.rootPath}, ${p.fileCount} files) — ${previewDesc}${daemonDesc}`,
    );
    if (p.memoryExcerpt) {
      lines.push(`  GYRA.md: ${p.memoryExcerpt}`);
    }
  }

  if (ledger.historyDigest.length > 0) {
    lines.push(
      `\nCOMPLETED WORK IN THIS CHAT (${ledger.totalRecordedTurns} recorded turn(s), showing latest ${ledger.historyDigest.length}):`,
    );
    for (const entry of ledger.historyDigest) {
      const filesPart =
        entry.filesChanged.length > 0
          ? ` | Files: ${entry.filesChanged.slice(0, 8).join(", ")}${entry.filesChanged.length > 8 ? ` (+${entry.filesChanged.length - 8} more)` : ""}`
          : "";
      const cmdPart =
        entry.commandsVerified.length > 0
          ? ` | Verified: ${entry.commandsVerified.slice(0, 3).join("; ")}`
          : "";
      lines.push(
        `- [${entry.projectSlug} · ${entry.status} · ${entry.modelLabel}] Goal: "${entry.userGoal.slice(0, 95)}"${filesPart}${cmdPart} -> ${entry.outcomeSummary.slice(0, 180)}`,
      );
    }
  } else if (ledger.recentTasks.length > 0) {
    lines.push(`\nRECENT TASKS IN THIS CHAT:`);
    for (const t of ledger.recentTasks) {
      lines.push(`- [${t.projectSlug} · ${t.status}] "${t.promptExcerpt}"`);
    }
  }

  lines.push(
    `(You can work across multiple independent projects in this same conversation using create_project({ name, template, setActive }) and passing project="<slug>" to any tool. When asked to summarize what we built or what is running, cite the exact projects, files, ports, and jobs above.)`,
  );

  return lines.join("\n");
}
