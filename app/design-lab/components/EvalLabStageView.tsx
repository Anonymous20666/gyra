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
  const [activeSubView, setActiveSubView] = useState<
    "verify" | "checkpoints" | "audit" | "coverage" | "runs" | "assignments"
  >("verify");
  const [checkpoints, setCheckpoints] = useState<
    Array<{
      id: string;
      label: string;
      createdAt: string;
      changedFilesCount?: number;
      conversationId?: string;
    }>
  >([]);
  const [cpBusyId, setCpBusyId] = useState<string | null>(null);
  const [cpDiffPreview, setCpDiffPreview] = useState<{
    checkpointId: string;
    files: Array<{ path: string; status: string; additions?: number; deletions?: number }>;
  } | null>(null);
  const [verifyRunning, setVerifyRunning] = useState(false);
  const [liveChecks, setLiveChecks] = useState<{
    build: { status: "not_run" | "passed" | "failed" | "skipped"; detail: string };
    typecheck: { status: "not_run" | "passed" | "failed" | "skipped"; detail: string };
    lint: { status: "not_run" | "passed" | "failed" | "skipped"; detail: string };
    tests: { status: "not_run" | "passed" | "failed" | "skipped"; detail: string };
    preview: { status: "not_run" | "passed" | "failed" | "skipped"; detail: string };
    lastRunAt: string | null;
  }>({
    build: { status: "not_run", detail: "Not run in this session yet" },
    typecheck: { status: "not_run", detail: "Click Run Checks to verify" },
    lint: { status: "not_run", detail: "Click Run Checks to verify" },
    tests: { status: "not_run", detail: "Click Run Checks to verify" },
    preview: { status: "not_run", detail: "Checks active preview port" },
    lastRunAt: null,
  });
  const [expandedRunId, setExpandedRunId] = useState<string | null>(null);
  const [auditQuery, setAuditQuery] = useState("");
  const [auditCategory, setAuditCategory] = useState("all");
  const [auditStatus, setAuditStatus] = useState("all");
  const [auditEvents, setAuditEvents] = useState<
    Array<{
      id: string;
      taskId: string;
      projectSlug: string;
      category: string;
      action: string;
      status: string;
      summary: string;
      createdAt: number;
    }>
  >([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [usageTotals, setUsageTotals] = useState<{
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    estimatedCostUsd: number;
    toolCalls: number;
    stepsUsed: number;
  } | null>(null);

  const fetchAudit = useCallback(async () => {
    try {
      const qs = new URLSearchParams({
        project: activeProject.slug,
        limit: "100",
        ...(conversationId ? { conversationId } : {}),
        ...(auditQuery.trim() ? { q: auditQuery.trim() } : {}),
        ...(auditCategory !== "all" ? { category: auditCategory } : {}),
        ...(auditStatus !== "all" ? { status: auditStatus } : {}),
      });
      const res = await fetch(`/api/coding/live/audit?${qs.toString()}`, {
        headers: workspaceClientHeaders(),
        cache: "no-store",
      });
      if (!res.ok) return;
      const json = (await res.json()) as {
        ok?: boolean;
        total?: number;
        events?: typeof auditEvents;
        usage?: { totals?: typeof usageTotals };
      };
      if (json.ok) {
        setAuditEvents(json.events ?? []);
        setAuditTotal(json.total ?? 0);
        if (json.usage?.totals) setUsageTotals(json.usage.totals);
      }
    } catch {
      // ignore transient poll error
    }
  }, [activeProject.slug, auditCategory, auditQuery, auditStatus]);

  useEffect(() => {
    void fetchAudit();
  }, [fetchAudit]);

  const fetchCheckpoints = useCallback(async () => {
    try {
      const qs = new URLSearchParams({
        project: activeProject.slug,
        ...(conversationId ? { conversationId } : {}),
      });
      const res = await fetch(`/api/coding/live/checkpoints?${qs.toString()}`, {
        headers: workspaceClientHeaders(),
        cache: "no-store",
      });
      if (!res.ok) return;
      const json = (await res.json()) as {
        ok?: boolean;
        checkpoints?: typeof checkpoints;
      };
      if (json.ok && Array.isArray(json.checkpoints)) {
        setCheckpoints(json.checkpoints);
      }
    } catch {
      // ignore transient error
    }
  }, [activeProject.slug, conversationId]);

  useEffect(() => {
    void fetchCheckpoints();
  }, [fetchCheckpoints]);

  const runLiveVerificationChecks = useCallback(async () => {
    setVerifyRunning(true);
    try {
      const [prevRes, evalRes] = await Promise.all([
        fetch(
          `/api/coding/live/preview?project=${encodeURIComponent(activeProject.slug)}${conversationId ? `&conversationId=${encodeURIComponent(conversationId)}` : ""}`,
          { headers: workspaceClientHeaders(), cache: "no-store" },
        ).catch(() => null),
        fetch(
          `/api/coding/live/terminal`,
          {
            method: "POST",
            headers: workspaceClientHeaders(),
            body: JSON.stringify({
              project: activeProject.slug,
              conversationId: conversationId || undefined,
              command: "if [ -f tsconfig.json ]; then npx tsc --noEmit 2>&1; else echo '__NO_TSCONFIG__'; fi",
              stream: false,
            }),
          },
        ).catch(() => null),
      ]);

      const prevJson = prevRes && prevRes.ok
        ? ((await prevRes.json().catch(() => null)) as { preview?: { running?: boolean; port?: number; httpStatus?: number } } | null)
        : null;
      const previewRunning = Boolean(prevJson?.preview?.running);

      const tcJson = evalRes && evalRes.ok
        ? ((await evalRes.json().catch(() => null)) as { job?: { exitCode?: number | null; outputText?: string } } | null)
        : null;
      const tcOut = tcJson?.job?.outputText || "";
      const tcStatus = tcOut.includes("__NO_TSCONFIG__")
        ? "skipped"
        : tcJson?.job?.exitCode === 0
          ? "passed"
          : tcJson?.job?.exitCode != null
            ? "failed"
            : "not_run";

      setLiveChecks((prev) => ({
        ...prev,
        typecheck: {
          status: tcStatus,
          detail:
            tcStatus === "skipped"
              ? "No tsconfig.json in project"
              : tcStatus === "passed"
                ? "TypeScript check passed with 0 errors"
                : tcOut.slice(0, 220) || "Check executed via terminal",
        },
        preview: {
          status: previewRunning ? "passed" : "not_run",
          detail: previewRunning
            ? `Live on port :${prevJson?.preview?.port} (HTTP ${prevJson?.preview?.httpStatus ?? 200})`
            : "Preview server currently stopped",
        },
        lastRunAt: new Date().toLocaleTimeString(),
      }));
    } finally {
      setVerifyRunning(false);
    }
  }, [activeProject.slug, conversationId]);

  const fetchTelemetry = useCallback(async () => {
    try {
      const q = new URLSearchParams({
        project: activeProject.slug,
        ...(conversationId ? { conversationId } : {}),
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
              Audit Log, Usage &amp; Capability Verification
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
            void fetchAudit();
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
      <div className={`flex flex-wrap items-center gap-1 border-b pb-2 ${border}`}>
        {(
          [
            ["verify", "Verification"],
            ["checkpoints", `Checkpoints (${checkpoints.length})`],
            ["audit", `Audit & Usage (${auditTotal})`],
            ["coverage", `Capabilities (${data?.aggregatedCoverage.length ?? 0})`],
            ["runs", `Run History (${data?.runs.length ?? 0})`],
            ["assignments", `Stress Suite (${STRESS_ASSIGNMENTS.length})`],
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

      {/* View -2: Verification Dashboard (Build / Typecheck / Lint / Tests / Preview) */}
      {activeSubView === "verify" && (
        <div className="space-y-3" data-testid="verification-dashboard">
          <div className={`rounded-xl border p-3.5 ${cardBg}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/[0.06]">
              <div>
                <h3 className="text-[13px] font-semibold">Workspace Verification Dashboard</h3>
                <p className={`text-[11px] ${muted}`}>
                  Honest status for {activeProject.slug}
                  {liveChecks.lastRunAt ? ` · Last checked ${liveChecks.lastRunAt}` : " · Checks have not been run yet"}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={verifyRunning}
                  onClick={() => void runLiveVerificationChecks()}
                  className="rounded-lg border border-white/[0.12] bg-white/[0.06] px-2.5 py-1 text-[11.5px] font-medium hover:bg-white/[0.12] disabled:opacity-50 cursor-pointer"
                >
                  {verifyRunning ? "Running…" : "Run Checks"}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onLaunchAssignment(
                      `Run full verification (diagnostics, typecheck, lint, tests, and preview health) on ${activeProject.slug} and fix any real failures.`,
                      "debug",
                    )
                  }
                  className="rounded-lg bg-[#2563EB] px-2.5 py-1 text-[11.5px] font-medium text-white hover:bg-[#1D4ED8] cursor-pointer"
                >
                  Verify &amp; Repair with Agent
                </button>
              </div>
            </div>

            <div className="mt-2.5 divide-y divide-white/[0.06]">
              {(
                [
                  ["Build", liveChecks.build],
                  ["Typecheck", liveChecks.typecheck],
                  ["Lint", liveChecks.lint],
                  ["Tests", liveChecks.tests],
                  ["Live Preview", liveChecks.preview],
                ] as const
              ).map(([label, rec]) => {
                const badgeClass =
                  rec.status === "passed"
                    ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-300"
                    : rec.status === "failed"
                      ? "border-rose-500/35 bg-rose-500/12 text-rose-300"
                      : rec.status === "skipped"
                        ? "border-amber-500/35 bg-amber-500/12 text-amber-300"
                        : "border-white/[0.1] bg-white/[0.04] text-zinc-400";
                const statusLabel =
                  rec.status === "passed"
                    ? "Passed"
                    : rec.status === "failed"
                      ? "Failed"
                      : rec.status === "skipped"
                        ? "Skipped"
                        : "Not run";
                return (
                  <div key={label} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[12px]">
                    <div className="min-w-0">
                      <div className="font-medium">{label}</div>
                      <div className={`truncate text-[11px] ${muted}`}>{rec.detail}</div>
                    </div>
                    <span className={`rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase ${badgeClass}`}>
                      {statusLabel}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* View -1: Checkpoints & File History Timeline (Conversation-Scoped Safe Restore) */}
      {activeSubView === "checkpoints" && (
        <div className="space-y-3" data-testid="checkpoints-panel">
          <div className={`rounded-xl border p-3.5 space-y-3 ${cardBg}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-[13px] font-semibold">Workspace Checkpoints &amp; Recovery</h3>
                <p className={`text-[11px] ${muted}`}>
                  Snapshot before large edits and inspect diffs or selectively restore without clobbering unrelated changes.
                </p>
              </div>
              <button
                type="button"
                disabled={cpBusyId === "creating"}
                onClick={() => {
                  setCpBusyId("creating");
                  void fetch("/api/coding/live/checkpoints", {
                    method: "POST",
                    headers: workspaceClientHeaders(),
                    body: JSON.stringify({
                      project: activeProject.slug,
                      conversationId: conversationId || undefined,
                      action: "create",
                      label: `Manual checkpoint (${new Date().toLocaleTimeString()})`,
                    }),
                  })
                    .then(() => fetchCheckpoints())
                    .finally(() => setCpBusyId(null));
                }}
                className="rounded-lg border border-white/[0.12] bg-white/[0.06] px-2.5 py-1 text-[11.5px] font-medium hover:bg-white/[0.12] disabled:opacity-50 cursor-pointer"
              >
                {cpBusyId === "creating" ? "Saving…" : "Create Checkpoint"}
              </button>
            </div>

            {checkpoints.length === 0 ? (
              <div className={`py-6 text-center text-[12px] ${muted}`}>
                No checkpoints recorded for this conversation yet. Click Create Checkpoint or let Vinsin auto-snapshot before multi-file edits.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {checkpoints.map((cp) => (
                  <div key={cp.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[12px]">
                    <div className="min-w-0">
                      <div className="font-medium truncate">{cp.label}</div>
                      <div className={`font-mono text-[10.5px] ${muted}`}>
                        {cp.id} · {new Date(cp.createdAt).toLocaleString()}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          void fetch(
                            `/api/coding/live/checkpoints?project=${encodeURIComponent(activeProject.slug)}&checkpointId=${encodeURIComponent(cp.id)}&diff=1${conversationId ? `&conversationId=${encodeURIComponent(conversationId)}` : ""}`,
                            { headers: workspaceClientHeaders(), cache: "no-store" },
                          )
                            .then((r) => r.json())
                            .then((j: { preview?: { files?: Array<{ path: string; status: string }> } }) => {
                              setCpDiffPreview({
                                checkpointId: cp.id,
                                files: j.preview?.files ?? [],
                              });
                            });
                        }}
                        className="rounded-md border border-white/[0.1] px-2 py-1 text-[11px] hover:bg-white/[0.06] cursor-pointer"
                      >
                        Diff
                      </button>
                      <button
                        type="button"
                        disabled={cpBusyId === cp.id}
                        onClick={() => {
                          setCpBusyId(cp.id);
                          void fetch("/api/coding/live/checkpoints", {
                            method: "POST",
                            headers: workspaceClientHeaders(),
                            body: JSON.stringify({
                              project: activeProject.slug,
                              conversationId: conversationId || undefined,
                              action: "restore",
                              checkpointId: cp.id,
                              preserveUnrelatedUserEdits: true,
                            }),
                          })
                            .then(() => fetchCheckpoints())
                            .finally(() => setCpBusyId(null));
                        }}
                        className="rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-500/20 disabled:opacity-50 cursor-pointer"
                      >
                        {cpBusyId === cp.id ? "Restoring…" : "Restore Safe"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {cpDiffPreview && (
              <div className="rounded-lg border border-white/[0.08] bg-black/25 p-2.5 text-[11px] font-mono">
                <div className="mb-1 flex items-center justify-between font-sans">
                  <span className="font-medium">Diff Preview ({cpDiffPreview.checkpointId})</span>
                  <button
                    type="button"
                    onClick={() => setCpDiffPreview(null)}
                    className="text-[10.5px] opacity-70 hover:opacity-100 cursor-pointer"
                  >
                    Close
                  </button>
                </div>
                {cpDiffPreview.files.length === 0 ? (
                  <div className={muted}>Workspace matches this checkpoint cleanly (no file differences).</div>
                ) : (
                  <div className="space-y-0.5">
                    {cpDiffPreview.files.map((f) => (
                      <div key={f.path} className="flex items-center justify-between">
                        <span>{f.path}</span>
                        <span className="uppercase opacity-70">{f.status}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* View 0: Unified Searchable SQLite Audit Log & Real Token/Cost Usage */}
      {activeSubView === "audit" && (
        <div className="space-y-3">
          {usageTotals && (
            <div className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-3 ${cardBg}`}>
              <div className="space-y-0.5">
                <div className="text-[12px] font-semibold">Measured Execution Usage ({activeProject.slug})</div>
                <div className={`font-mono text-[11px] tabular-nums ${muted}`}>
                  {usageTotals.totalTokens.toLocaleString()} tokens ({usageTotals.promptTokens.toLocaleString()} in ·{" "}
                  {usageTotals.completionTokens.toLocaleString()} out) · {usageTotals.toolCalls} tool calls ·{" "}
                  {usageTotals.stepsUsed} steps
                </div>
              </div>
              <div className="font-mono text-[13px] font-semibold tabular-nums text-emerald-400">
                ${usageTotals.estimatedCostUsd.toFixed(4)} est.
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={auditQuery}
              onChange={(e) => setAuditQuery(e.target.value)}
              placeholder="Search commands, files, checkpoints, errors…"
              className={`min-w-[180px] flex-1 rounded-lg border px-2.5 py-1.5 text-[12px] outline-none ${border} ${
                dark ? "bg-[#0D0F13] text-zinc-100" : "bg-white text-zinc-900"
              }`}
            />
            <select
              value={auditCategory}
              onChange={(e) => setAuditCategory(e.target.value)}
              className={`rounded-lg border px-2 py-1.5 text-[11.5px] outline-none ${border} ${
                dark ? "bg-[#0D0F13] text-zinc-200" : "bg-white text-zinc-800"
              }`}
            >
              <option value="all">All categories</option>
              <option value="file">Files</option>
              <option value="command">Commands</option>
              <option value="test">Tests</option>
              <option value="checkpoint">Checkpoints</option>
              <option value="subagent">Sub-agents</option>
              <option value="security">Security</option>
              <option value="recovery">Recovery</option>
              <option value="hook">Hooks</option>
              <option value="budget">Budgets</option>
              <option value="feedback">Feedback</option>
            </select>
            <select
              value={auditStatus}
              onChange={(e) => setAuditStatus(e.target.value)}
              className={`rounded-lg border px-2 py-1.5 text-[11.5px] outline-none ${border} ${
                dark ? "bg-[#0D0F13] text-zinc-200" : "bg-white text-zinc-800"
              }`}
            >
              <option value="all">All statuses</option>
              <option value="ok">OK</option>
              <option value="warn">Warn</option>
              <option value="error">Error</option>
              <option value="blocked">Blocked</option>
            </select>
            <a
              href={`/api/coding/live/audit?project=${encodeURIComponent(activeProject.slug)}&format=md`}
              download={`gyra-audit-${activeProject.slug}.md`}
              className={`rounded-lg border px-2.5 py-1.5 text-[11.5px] font-medium ${border} ${
                dark ? "bg-white/[0.04] hover:bg-white/[0.08]" : "bg-white hover:bg-zinc-50"
              }`}
            >
              Export MD
            </a>
          </div>

          <div className={`overflow-x-auto rounded-xl border ${cardBg}`}>
            {auditEvents.length === 0 ? (
              <div className={`p-6 text-center text-[12px] ${muted}`}>
                No audit events match the current filter for <code className="font-mono">{activeProject.slug}</code>.
              </div>
            ) : (
              <table className="w-full text-left text-[11.5px]">
                <thead className={`border-b font-mono text-[10.5px] uppercase ${border} ${muted}`}>
                  <tr>
                    <th className="px-3 py-2">Time</th>
                    <th className="px-2.5 py-2">Category</th>
                    <th className="px-2.5 py-2">Action</th>
                    <th className="px-2.5 py-2">Status</th>
                    <th className="px-3 py-2">Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {auditEvents.map((ev) => (
                    <tr key={ev.id} className="align-top">
                      <td className={`px-3 py-2 font-mono text-[10.5px] whitespace-nowrap tabular-nums ${muted}`}>
                        {new Date(ev.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                      </td>
                      <td className="px-2.5 py-2 font-mono text-[10.5px]">{ev.category}</td>
                      <td className="px-2.5 py-2 font-mono text-[11px]">{ev.action}</td>
                      <td className="px-2.5 py-2">
                        <span
                          className={`inline-block rounded px-1.5 py-0.5 font-mono text-[10px] ${
                            ev.status === "ok"
                              ? "bg-emerald-500/15 text-emerald-400"
                              : ev.status === "blocked" || ev.status === "error"
                                ? "bg-rose-500/15 text-rose-400"
                                : "bg-amber-500/15 text-amber-400"
                          }`}
                        >
                          {ev.status}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-[11.5px] break-words max-w-[360px]">{ev.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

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
