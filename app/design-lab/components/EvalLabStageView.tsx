"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Code2,
  Eye,
  FolderLock,
  Loader2,
  Play,
  RefreshCw,
  Server,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { workspaceClientHeaders } from "../data/liveWorkspaceAdapter";
import type { ExecutionMode, PrototypeProject, StageTab } from "../data/prototypeEngine";

interface EvalCoverageRow {
  capability: string;
  category: string;
  available: "available" | "degraded" | "unavailable";
  invoked: boolean;
  verified: boolean;
  result: "verified" | "failed" | "untested" | "unavailable";
  evidence: string;
}

interface EvalRunRecord {
  id: string;
  runId: string;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  userRequest: string;
  conversationId: string;
  primaryProjectSlug: string;
  projectsTouched: string[];
  activeModel: string;
  mode: string;
  intent: string;
  toolsSelected: string[];
  toolsInvoked: Array<{
    toolName: string;
    projectSlug: string;
    startedAtOffsetMs: number;
    durationMs: number;
    ok: boolean;
    outputSummary: string;
  }>;
  filesChanged: Array<{ projectSlug: string; path: string; additions: number; deletions: number }>;
  commandsExecuted: Array<{ projectSlug: string; command: string; exitCode: number; durationMs: number }>;
  testsRun: Array<{ projectSlug: string; runner: string; passed: boolean; exitCode: number; durationMs: number }>;
  previewsStarted: Array<{ projectSlug: string; port: number | null; ready: boolean; httpStatus: number | null; proxyPath: string }>;
  genUiRendered: Array<{ kind: string; title: string }>;
  streamingLatency: {
    ttftMs: number | null;
    ttfrMs: number | null;
    avgInterChunkMs: number | null;
    maxInterChunkMs: number | null;
    firstToolInvokeMs: number | null;
    firstTerminalOutputMs: number | null;
    previewReadinessMs: number | null;
    totalDeliveryMs: number;
  };
  errors: Array<{ message: string; category: string; toolName?: string }>;
  finalStatus: "completed" | "failed" | "cancelled" | "waiting_approval";
  remainingFailures: string[];
}

interface EvalDashboardResponse {
  ok: boolean;
  activeProjectSlug: string;
  conversationWorkspace: {
    conversationId: string;
    projectSlugs: string[];
    activeProjectSlug: string;
  } | null;
  totalProjectsOnDisk: number;
  runningPreviews: Array<{
    slug: string;
    running: boolean;
    port: number | null;
    status: string;
    httpStatus: number | null;
    proxyPath: string;
  }>;
  summaryMetrics: {
    totalRecordedRuns: number;
    completedRuns: number;
    failedRuns: number;
    medianTtftMs: number | null;
    medianTtfrMs: number | null;
    verifiedCapabilitiesCount: number;
    availableCapabilitiesCount: number;
    untestedCapabilitiesCount: number;
  };
  aggregatedCoverage: EvalCoverageRow[];
  failureBreakdown: Record<string, number>;
  runs: EvalRunRecord[];
}

const STRESS_ASSIGNMENTS: Array<{
  id: string;
  code: string;
  title: string;
  summary: string;
  prompt: string;
}> = [
  {
    id: "proj-a",
    code: "PROJECT A",
    title: "2026/2027 Editorial AI Company Website",
    summary: "Research design references, scaffold isolated project, build accessible responsive UI with custom SVG visuals & forms, start preview, and verify in Cloud Browser.",
    prompt:
      "Create an isolated project `novamind-web` in this conversation and build a complete, modern 2026/2027 AI infrastructure company website for NovaMind Systems. Research current web conventions first, use an intentional editorial aesthetic (zero purple/neon AI gradients, crisp typography, tabular metrics, custom SVG architecture diagrams, interactive benchmark filter, working contact/demo request form with validation, and responsive mobile + desktop layout). Start the live preview server, open it in the Cloud Browser, test navigation and form submission, verify 0 console errors, and run automated tests.",
  },
  {
    id: "proj-b",
    code: "PROJECT B",
    title: "Structured Telegram AI Assistant",
    summary: "Research Telegram Bot API methods, build command/callback/inline-keyboard/session bot with configurable live token + labeled mock transport, HTTP simulator, and unit tests.",
    prompt:
      "Create an isolated project `novamind-telegram-bot` in this conversation and build a production-structured Telegram AI Assistant. Verify current Telegram Bot API methods (`sendMessage`, `editMessageText`, `answerCallbackQuery`, inline keyboards) with `web_search`, implement command handlers (`/start`, `/ask`, `/status`, `/reset`), callback query interactions, per-user SQLite/JSON conversation session persistence, structured logging, configurable `TELEGRAM_BOT_TOKEN` integration with an explicitly labeled Mock Transport for deterministic local testing, an HTTP status & webhook simulator dashboard on `process.env.PORT || 4100`, an `env_setup` GenUI card, and comprehensive automated tests (`run_tests`).",
  },
  {
    id: "proj-c",
    code: "PROJECT C",
    title: "Full-Stack Application + SQLite Persistence",
    summary: "Build Node HTTP API + frontend + real SQLite migrations, token auth, input validation, CRUD endpoints, and persistence tests.",
    prompt:
      "Create an isolated project `novamind-core-api` in this conversation and build a complete full-stack AI Deployment & Incident Registry application with a persistent SQLite database (`data/app.db`). Run real SQL migrations via `query_database`, implement bearer token authentication, strict input validation, full CRUD REST endpoints (`/api/health`, `/api/services`, `/api/incidents`, `/api/metrics`), a clean interactive web frontend, automated tests verifying real disk persistence, and an `api_reference` GenUI card.",
  },
  {
    id: "proj-d",
    code: "PROJECT D",
    title: "Interactive Operations Admin Dashboard",
    summary: "Build administrative dashboard connected to real application data with search, filters, pagination, charts, CRUD forms, and empty/error states.",
    prompt:
      "Create an isolated project `novamind-admin` in this conversation and build an interactive Administrative Operations Dashboard connected live to `novamind-core-api`'s data. Include real dynamic tables, instant search, status/severity filters, pagination, SVG/canvas telemetry charts, incident creation/resolution forms, loading/empty/error states, responsive mobile + desktop layout, live preview verification in Cloud Browser, and a GenUI `chart` summary of live service metrics.",
  },
  {
    id: "part-4",
    code: "PART 4 ECOSYSTEM",
    title: "Coordinated Multi-Project Ecosystem Verification",
    summary: "Verify cross-project service communication across website, core API, Telegram assistant, background worker, and admin dashboard inside this conversation.",
    prompt:
      "Inspect all isolated projects in this conversation (`list_workspace_projects`), add a background health worker & architecture guide in `novamind-docs`, verify that `novamind-web`, `novamind-core-api`, `novamind-telegram-bot`, and `novamind-admin` run concurrently on their isolated ports and communicate over shared API contracts, run cross-service integration checks, and render a GenUI `diagram` + `qa_report` summarizing verified results.",
  },
];

export function EvalLabStageView({
  dark,
  activeProject,
  projects,
  conversationId,
  isAgentRunning,
  onSelectProject,
  onOpenTab,
  onLaunchAssignment,
}: {
  dark: boolean;
  activeProject: PrototypeProject;
  projects: PrototypeProject[];
  conversationId?: string;
  isAgentRunning?: boolean;
  onSelectProject: (projectId: string) => void;
  onOpenTab: (tab: StageTab) => void;
  onLaunchAssignment: (prompt: string, mode: ExecutionMode) => void;
}) {
  const [data, setData] = useState<EvalDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeSubView, setActiveSubView] = useState<"coverage" | "runs" | "assignments">("coverage");
  const [expandedRunId, setExpandedRunId] = useState<string | null>(null);

  const fetchTelemetry = useCallback(async () => {
    try {
      const q = new URLSearchParams({
        project: activeProject.slug,
        ...(conversationId ? { conversationId: "all" } : {}),
      });
      const res = await fetch(`/api/coding/live/eval?${q.toString()}`, {
        headers: workspaceClientHeaders(),
        cache: "no-store",
      });
      if (!res.ok) return;
      const json = (await res.json()) as EvalDashboardResponse;
      if (json.ok) setData(json);
    } catch {
      // ignore transient poll error
    } finally {
      setLoading(false);
    }
  }, [activeProject.slug, conversationId]);

  useEffect(() => {
    void fetchTelemetry();
  }, [fetchTelemetry]);

  useEffect(() => {
    if (!isAgentRunning) {
      void fetchTelemetry();
      return;
    }
    const iv = window.setInterval(() => {
      void fetchTelemetry();
    }, 2500);
    return () => window.clearInterval(iv);
  }, [fetchTelemetry, isAgentRunning]);

  const border = dark ? "border-white/[0.08]" : "border-black/[0.08]";
  const cardBg = dark ? "bg-[#111216] border-white/[0.08]" : "bg-white border-black/[0.08]";
  const muted = dark ? "text-[#8E939F]" : "text-zinc-500";

  const nonZeroFailures = Object.entries(data?.failureBreakdown ?? {}).filter(([, count]) => count > 0);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto p-4 sm:p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-sky-400" />
            <h2 className="text-[14.5px] font-semibold tracking-tight">
              Agent Capability Testing &amp; Telemetry Lab
            </h2>
            {isAgentRunning && (
              <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-sky-300">
                <Loader2 className="h-2.5 w-2.5 animate-spin" />
                LIVE RUN
              </span>
            )}
          </div>
          <p className={`mt-0.5 text-[12px] ${muted}`}>
            Internal engineering verification of capability discovery, multi-project isolation, streaming latency, and failure taxonomy.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setLoading(true);
            void fetchTelemetry();
          }}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-medium cursor-pointer ${border} ${
            dark ? "bg-white/[0.04] hover:bg-white/[0.08]" : "bg-white hover:bg-zinc-50"
          }`}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Measured Telemetry Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className={`rounded-xl border p-3 ${cardBg}`}>
          <div className={`text-[11px] font-medium ${muted}`}>Capabilities Verified</div>
          <div className="mt-1 font-mono text-[18px] font-semibold tabular-nums">
            {data?.summaryMetrics.verifiedCapabilitiesCount ?? 0}
            <span className={`text-[12px] font-normal ${muted}`}>
              {" "}
              / {data?.summaryMetrics.availableCapabilitiesCount ?? 0}
            </span>
          </div>
          <div className={`mt-0.5 font-mono text-[10.5px] tabular-nums ${muted}`}>
            {data?.summaryMetrics.untestedCapabilitiesCount ?? 0} untested
          </div>
        </div>

        <div className={`rounded-xl border p-3 ${cardBg}`}>
          <div className={`text-[11px] font-medium ${muted}`}>Median TTFT</div>
          <div className="mt-1 font-mono text-[18px] font-semibold tabular-nums text-sky-400">
            {data?.summaryMetrics.medianTtftMs != null ? `${data.summaryMetrics.medianTtftMs}ms` : "—"}
          </div>
          <div className={`mt-0.5 font-mono text-[10.5px] tabular-nums ${muted}`}>
            TTFR: {data?.summaryMetrics.medianTtfrMs != null ? `${data.summaryMetrics.medianTtfrMs}ms` : "—"}
          </div>
        </div>

        <div className={`rounded-xl border p-3 ${cardBg}`}>
          <div className={`text-[11px] font-medium ${muted}`}>Evaluation Runs</div>
          <div className="mt-1 font-mono text-[18px] font-semibold tabular-nums">
            {data?.summaryMetrics.totalRecordedRuns ?? 0}
          </div>
          <div className={`mt-0.5 font-mono text-[10.5px] tabular-nums text-emerald-400`}>
            {data?.summaryMetrics.completedRuns ?? 0} completed ·{" "}
            <span className={data?.summaryMetrics.failedRuns ? "text-rose-400" : muted}>
              {data?.summaryMetrics.failedRuns ?? 0} failed
            </span>
          </div>
        </div>

        <div className={`rounded-xl border p-3 ${cardBg}`}>
          <div className={`text-[11px] font-medium ${muted}`}>Active Servers</div>
          <div className="mt-1 font-mono text-[18px] font-semibold tabular-nums text-emerald-400">
            {(data?.runningPreviews ?? []).filter((p) => p.running).length}
          </div>
          <div className={`mt-0.5 font-mono text-[10.5px] tabular-nums ${muted}`}>
            {data?.totalProjectsOnDisk ?? projects.length} isolated projects
          </div>
        </div>
      </div>

      {/* Live Multi-Project Running Process Matrix */}
      {(data?.runningPreviews ?? []).filter((p) => p.running).length > 0 && (
        <div className={`rounded-xl border p-3 space-y-2 ${cardBg}`}>
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold">
              <Server className="h-3.5 w-3.5 text-emerald-400" />
              <span>Concurrent Isolated Workspace Servers</span>
            </span>
            <span className={`font-mono text-[10.5px] ${muted}`}>Ports 4100–4199</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {(data?.runningPreviews ?? [])
              .filter((p) => p.running)
              .map((srv) => {
                const matchProj = projects.find((p) => p.slug === srv.slug);
                return (
                  <div
                    key={srv.slug}
                    className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 ${border} ${
                      dark ? "bg-[#0B0C10]" : "bg-zinc-50"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-mono text-[12px] font-medium">
                        <span className="h-2 w-2 rounded-full bg-emerald-400 shrink-0" />
                        <span className="truncate">{srv.slug}</span>
                        <span className={`text-[10.5px] ${muted}`}>:{srv.port}</span>
                      </div>
                      <div className={`font-mono text-[10.5px] ${muted}`}>
                        HTTP {srv.httpStatus ?? 200} · /workspace/{srv.slug}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          if (matchProj) onSelectProject(matchProj.id);
                          onOpenTab("code");
                        }}
                        title="Inspect project files"
                        className={`rounded-md p-1.5 cursor-pointer ${
                          dark ? "hover:bg-white/10 text-zinc-300" : "hover:bg-black/10 text-zinc-700"
                        }`}
                      >
                        <Code2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (matchProj) onSelectProject(matchProj.id);
                          onOpenTab("preview");
                        }}
                        title="Open live preview"
                        className="inline-flex items-center gap-1 rounded-md bg-[#2563EB] px-2 py-1 text-[11px] font-medium text-white hover:bg-[#1D4ED8] cursor-pointer"
                      >
                        <Eye className="h-3 w-3" />
                        <span>Preview</span>
                      </button>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* Sub-navigation Tabs */}
      <div className={`flex items-center gap-1 border-b pb-2 ${border}`}>
        {(
          [
            ["coverage", `Capability Matrix (${data?.aggregatedCoverage.length ?? 0})`],
            ["runs", `Evaluation Records (${data?.runs.length ?? 0})`],
            ["assignments", `Stress Assignments (${STRESS_ASSIGNMENTS.length})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveSubView(id)}
            className={`rounded-lg px-3 py-1.5 text-[12px] font-medium cursor-pointer transition-colors ${
              activeSubView === id
                ? dark
                  ? "bg-white/[0.1] text-white"
                  : "bg-black/[0.08] text-zinc-950"
                : `${muted} hover:text-current`
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* View 1: Live Capability Coverage Matrix */}
      {activeSubView === "coverage" && (
        <div className="space-y-3">
          {nonZeroFailures.length > 0 && (
            <div className={`rounded-xl border p-3 space-y-1.5 ${cardBg}`}>
              <div className="text-[11.5px] font-semibold">Observed Failure Classification Breakdown</div>
              <div className="flex flex-wrap gap-1.5">
                {nonZeroFailures.map(([cat, count]) => (
                  <span
                    key={cat}
                    className="rounded-md bg-amber-500/12 px-2 py-0.5 font-mono text-[10.5px] text-amber-300 tabular-nums"
                  >
                    {cat}: {count}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className={`overflow-x-auto rounded-xl border ${cardBg}`}>
            <table className="w-full text-left text-[11.5px]">
              <thead className={`border-b font-mono text-[10.5px] uppercase ${border} ${muted}`}>
                <tr>
                  <th className="px-3 py-2">Capability</th>
                  <th className="px-2.5 py-2">Category</th>
                  <th className="px-2.5 py-2">Available</th>
                  <th className="px-2.5 py-2">Status</th>
                  <th className="px-3 py-2">Observed Evidence</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${dark ? "divide-white/[0.06]" : "divide-zinc-200"}`}>
                {(data?.aggregatedCoverage ?? []).map((row) => (
                  <tr key={row.capability} className={dark ? "hover:bg-white/[0.025]" : "hover:bg-zinc-50"}>
                    <td className="px-3 py-2 font-mono font-medium">{row.capability}</td>
                    <td className={`px-2.5 py-2 font-mono text-[10.5px] ${muted}`}>{row.category}</td>
                    <td className="px-2.5 py-2 font-mono text-[10.5px]">
                      <span
                        className={
                          row.available === "available"
                            ? "text-emerald-400"
                            : row.available === "degraded"
                              ? "text-amber-300"
                              : muted
                        }
                      >
                        {row.available}
                      </span>
                    </td>
                    <td className="px-2.5 py-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                          row.result === "verified"
                            ? "bg-emerald-500/15 text-emerald-400"
                            : row.result === "failed"
                              ? "bg-rose-500/15 text-rose-400"
                              : row.result === "unavailable"
                                ? "bg-zinc-500/15 text-zinc-400"
                                : "bg-amber-500/12 text-amber-300"
                        }`}
                      >
                        {row.result === "verified" ? (
                          <ShieldCheck className="h-3 w-3" />
                        ) : row.result === "failed" ? (
                          <AlertTriangle className="h-3 w-3" />
                        ) : null}
                        <span>{row.result}</span>
                      </span>
                    </td>
                    <td className={`px-3 py-2 font-mono text-[10.5px] max-w-[320px] truncate ${muted}`} title={row.evidence}>
                      {row.evidence}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* View 2: Recorded Task Evaluation Runs */}
      {activeSubView === "runs" && (
        <div className="space-y-2">
          {(data?.runs ?? []).length === 0 ? (
            <div className={`rounded-xl border p-6 text-center text-[12.5px] ${cardBg} ${muted}`}>
              No evaluation records captured yet. Send a task or launch a stress assignment to record full telemetry.
            </div>
          ) : (
            (data?.runs ?? []).map((run) => {
              const isOpen = expandedRunId === run.id;
              return (
                <div key={run.id} className={`rounded-xl border overflow-hidden ${cardBg}`}>
                  <button
                    type="button"
                    onClick={() => setExpandedRunId(isOpen ? null : run.id)}
                    className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left cursor-pointer"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        {run.finalStatus === "completed" ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                        ) : (
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                        )}
                        <span className="truncate text-[12.5px] font-medium">{run.userRequest}</span>
                      </div>
                      <div className={`mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[10.5px] tabular-nums ${muted}`}>
                        <span>{run.activeModel}</span>
                        <span>Projects: {run.projectsTouched.join(", ")}</span>
                        <span>TTFT: {run.streamingLatency.ttftMs ?? "—"}ms</span>
                        <span>Tools: {run.toolsInvoked.length}</span>
                        <span>Files: {run.filesChanged.length}</span>
                        <span>{(run.durationMs / 1000).toFixed(1)}s</span>
                      </div>
                    </div>
                    {isOpen ? (
                      <ChevronDown className={`h-4 w-4 shrink-0 ${muted}`} />
                    ) : (
                      <ChevronRight className={`h-4 w-4 shrink-0 ${muted}`} />
                    )}
                  </button>

                  {isOpen && (
                    <div className={`border-t px-3.5 py-3 space-y-3 text-[11.5px] ${border}`}>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[10.5px] tabular-nums">
                        <div>
                          <span className={muted}>TTFT:</span> {run.streamingLatency.ttftMs ?? "—"}ms
                        </div>
                        <div>
                          <span className={muted}>TTFR:</span> {run.streamingLatency.ttfrMs ?? "—"}ms
                        </div>
                        <div>
                          <span className={muted}>Inter-chunk avg:</span>{" "}
                          {run.streamingLatency.avgInterChunkMs ?? "—"}ms
                        </div>
                        <div>
                          <span className={muted}>Preview ready:</span>{" "}
                          {run.streamingLatency.previewReadinessMs != null
                            ? `${run.streamingLatency.previewReadinessMs}ms`
                            : "—"}
                        </div>
                      </div>

                      {run.toolsInvoked.length > 0 && (
                        <div className="space-y-1">
                          <div className="font-semibold text-[11px]">Tool Execution Trace</div>
                          <div className="max-h-48 overflow-y-auto space-y-1 font-mono text-[10.5px]">
                            {run.toolsInvoked.map((t, idx) => (
                              <div
                                key={`${t.toolName}-${idx}`}
                                className={`flex items-center justify-between gap-2 rounded px-2 py-1 ${
                                  dark ? "bg-white/[0.03]" : "bg-zinc-50"
                                }`}
                              >
                                <span className="truncate">
                                  <span className={t.ok ? "text-emerald-400" : "text-rose-400"}>
                                    {t.ok ? "✓" : "✕"}
                                  </span>{" "}
                                  [{t.projectSlug}] <strong>{t.toolName}</strong> — {t.outputSummary.slice(0, 90)}
                                </span>
                                <span className={`shrink-0 tabular-nums ${muted}`}>{t.durationMs}ms</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {run.errors.length > 0 && (
                        <div className="space-y-1">
                          <div className="font-semibold text-[11px] text-amber-300">
                            Classified Errors &amp; Recovery Events
                          </div>
                          {run.errors.map((err, i) => (
                            <div
                              key={i}
                              className="rounded-lg bg-rose-500/10 px-2.5 py-1.5 font-mono text-[10.5px] text-rose-300"
                            >
                              [{err.category}] {err.toolName ? `(${err.toolName}) ` : ""}
                              {err.message}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* View 3: Demanding Multi-Project Engineering Stress Assignments */}
      {activeSubView === "assignments" && (
        <div className="space-y-2.5">
          {STRESS_ASSIGNMENTS.map((item) => (
            <div key={item.id} className={`rounded-xl border p-3.5 space-y-2 ${cardBg}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-300">
                    {item.code}
                  </span>
                  <h3 className="mt-1 text-[13px] font-semibold">{item.title}</h3>
                </div>
                <button
                  type="button"
                  disabled={isAgentRunning}
                  onClick={() => onLaunchAssignment(item.prompt, "build")}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-1.5 text-[11.5px] font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer"
                >
                  <Play className="h-3 w-3" />
                  <span>Execute Live</span>
                </button>
              </div>
              <p className={`text-[12px] leading-relaxed ${muted}`}>{item.summary}</p>
            </div>
          ))}
        </div>
      )}

      {/* Footer Quick Links */}
      <div className={`flex flex-wrap items-center justify-between gap-2 pt-1 font-mono text-[10.5px] ${muted}`}>
        <span className="inline-flex items-center gap-1.5">
          <FolderLock className="h-3 w-3 text-emerald-400" />
          <span>Active project: /workspace/{activeProject.slug}</span>
        </span>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onOpenTab("terminal")}
            className="inline-flex items-center gap-1 hover:text-current cursor-pointer"
          >
            <Terminal className="h-3 w-3" />
            <span>Shell</span>
          </button>
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3 w-3" />
            <span>Secret-scrubbed telemetry</span>
          </span>
        </div>
      </div>
    </div>
  );
}
