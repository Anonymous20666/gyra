import type { ActivityItem, DemoMeta, LiveChecklistStep } from "@/src/lib/demoTypes";
import { computeDiffStats, useCodingStore } from "@/src/lib/workspaceStore";

export const DEMO_1_META: DemoMeta = {
  id: "demo1",
  number: 1,
  title: "SaaS Revenue & Churn Dashboard",
  shortTitle: "saas-revenue-dashboard",
  subtitle: "Full-stack analytics workspace · isolated port :3000",
  prompt: "Build a SaaS Revenue & Churn Dashboard",
  badge: "Flagship",
  styleReference: "Antigravity + Arena Workspace",
  iconName: "Layers",
  defaultTab: "preview",
};

const DASHBOARD_CODE = `import { useMemo, useState } from "react";
import { AreaChart, Area, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { computeRevenueMetrics, REVENUE_SERIES } from "../lib/metrics";

export default function RevenueChurnDashboard() {
  const [segment, setSegment] = useState<"All" | "Enterprise" | "Mid-Market">("All");
  const [metric, setMetric] = useState<"mrr" | "churn">("mrr");

  const series = useMemo(() => REVENUE_SERIES[segment], [segment]);
  const summary = useMemo(() => computeRevenueMetrics(series), [series]);

  return (
    <main className="min-h-screen bg-[#0D0D0F] text-zinc-100 p-6 space-y-6">
      <header className="flex items-center justify-between border-b border-white/10 pb-4">
        <div>
          <p className="font-mono text-xs text-sky-400">REVOPS TELEMETRY</p>
          <h1 className="text-xl font-semibold">SaaS Revenue & Churn Command</h1>
        </div>
        <div className="flex gap-1 rounded-md border border-white/10 p-1">
          {(["All", "Enterprise", "Mid-Market"] as const).map((seg) => (
            <button key={seg} onClick={() => setSegment(seg)} className="px-3 py-1 text-xs">
              {seg}
            </button>
          ))}
        </div>
      </header>

      <section className="grid grid-cols-4 gap-4">
        <MetricCard label="MRR" value={summary.formattedMrr} delta={summary.growthLabel} />
        <MetricCard label="ARR" value={summary.formattedArr} delta="Net new +$24.4k" />
        <MetricCard label="Logo Churn" value={summary.churnLabel} delta="-0.9pp QoQ" />
        <MetricCard label="Net Dollar Retention" value={summary.nrrLabel} delta="Top quartile" />
      </section>

      <ResponsiveContainer width="100%" height={240}>
        <AreaChart data={series}>
          <XAxis dataKey="month" />
          <YAxis />
          <Tooltip />
          <Area type="monotone" dataKey={metric} stroke="#38BDF8" strokeWidth={2} />
        </AreaChart>
      </ResponsiveContainer>
    </main>
  );
}`;

const METRICS_CODE = `export interface MonthlyRevenuePoint {
  month: string;
  mrr: number;
  churn: number;
}

export function computeRevenueMetrics(series: MonthlyRevenuePoint[]) {
  const latest = series[series.length - 1];
  const first = series[0];
  const growth = ((latest.mrr - first.mrr) / first.mrr) * 100;

  return {
    formattedMrr: \`$\${(latest.mrr / 1000).toFixed(1)}k\`,
    formattedArr: \`$\${((latest.mrr * 12) / 1_000_000).toFixed(2)}M\`,
    growthLabel: \`+\${growth.toFixed(1)}% 6M\`,
    churnLabel: \`\${latest.churn.toFixed(1)}%\`,
    nrrLabel: latest.churn < 1 ? "128%" : "121%",
  };
}`;

const PACKAGE_JSON = `{
  "name": "saas-revenue-dashboard",
  "private": true,
  "scripts": {
    "dev": "vite --host 0.0.0.0 --port 3000",
    "typecheck": "tsc --noEmit",
    "build": "vite build"
  },
  "dependencies": {
    "react": "^19.2.0",
    "recharts": "^3.10.1",
    "lucide-react": "^1.77.0"
  }
}`;

function clock(): string {
  return new Date().toTimeString().slice(0, 8);
}

export async function runDemo1(runId: number): Promise<void> {
  const store = useCodingStore.getState();
  const orch = store.orchestrator;

  store.resetWorkspace("preview", ["preview", "code", "diff", "terminal", "browser"]);
  store.setPreview("saas_dashboard", 0);
  store.upsertFile({
    path: "package.json",
    language: "json",
    content: PACKAGE_JSON,
  });

  store.pushMessage({
    id: "d1-user",
    role: "user",
    timestamp: clock(),
    text: DEMO_1_META.prompt,
  });

  const msgId = "d1-assistant-ask";
  store.pushMessage({
    id: msgId,
    role: "assistant",
    timestamp: clock(),
    text: "",
    isStreaming: true,
    worked: {
      id: "d1-wk-inspect",
      durationSec: 2,
      isRunning: true,
      stepsCompleted: 1,
      stepsTotal: 2,
      defaultExpanded: false,
      subGroups: [
        {
          id: "d1-sg-inspect",
          summary: "Explored /srv/workspaces/saas-revenue-dashboard",
          defaultExpanded: true,
          items: [
            {
              id: "d1-exp-init",
              kind: "explore",
              label: "2 reads",
              subItems: [
                {
                  id: "ex-pkg",
                  label: "Read package.json",
                  filePath: "package.json",
                  lineRange: "L1-14",
                },
                {
                  id: "ex-port",
                  label: "Checked port :3000 binding",
                  lineRange: "free",
                },
              ],
            },
          ],
        },
      ],
    },
  });

  await orch.streamText(
    runId,
    "Checked `/srv/workspaces/saas-revenue-dashboard` — `recharts` and `lucide-react` are ready and port `:3000` is clear. Two quick choices below before I start writing files.",
    (acc) => {
      useCodingStore.getState().updateMessage(msgId, (m) => ({ ...m, text: acc }));
    },
    { baseTokPerSec: 76 },
  );
  if (orch.isCancelled(runId)) return;

  useCodingStore.getState().updateMessage(msgId, (m) => ({
    ...m,
    isStreaming: false,
    worked: m.worked ? { ...m.worked, isRunning: false, stepsCompleted: 2 } : undefined,
  }));

  // Ephemeral paginated question box docked flush onto the prompt box
  useCodingStore.getState().setActiveQuestionFlow({
    id: "d1-questions",
    gateId: "demo1-questions",
    currentIndex: 0,
    answers: {},
    questions: [
      {
        id: "focus",
        question: "Which primary view should load first?",
        customPlaceholder: "Or describe your preferred layout…",
        options: [
          {
            id: "opt-exec",
            label: "Executive MRR & Churn Command",
            description: "Headline MRR/ARR/Churn KPIs, area curve & account health table",
          },
          {
            id: "opt-cohort",
            label: "Enterprise vs Mid-Market Segment View",
            description: "Focused segment comparison with retention filters",
          },
          {
            id: "opt-alerts",
            label: "At-Risk Accounts & Save Playbook",
            description: "Prioritize churn intervention queue at the top",
          },
        ],
      },
      {
        id: "deploy",
        question: "How should I run this isolated VPS workspace?",
        customPlaceholder: "Or specify a custom port / deploy target…",
        options: [
          {
            id: "opt-local",
            label: "Run dev server on isolated port :3000",
            description: "Live inline preview + hot reload without touching other apps",
          },
          {
            id: "opt-prod",
            label: "Build & deploy to saas-revenue-dashboard.gyra.app",
            description: "Standalone production container on VPS",
          },
        ],
      },
    ],
  });

  orch.captureFrame("Awaiting Paginated Answers");

  const answers =
    (await orch.waitForGate<Record<string, string>>(runId, "demo1-questions")) ?? {};
  if (orch.isCancelled(runId)) return;

  const chosenFocus = answers.focus || "Executive MRR & Churn Command";
  const chosenDeploy = answers.deploy || "Run dev server on isolated port :3000";
  const wantsDeploy = chosenDeploy.toLowerCase().includes("deploy");

  useCodingStore.getState().pushMessage({
    id: `d1-ans-${Date.now()}`,
    role: "user",
    timestamp: clock(),
    text: `${chosenFocus} · ${chosenDeploy}`,
  });

  // Register Implementation Plan artifact inside the IDE tab bar
  useCodingStore.getState().upsertArtifact({
    id: "art-d1-plan",
    title: "Implementation Plan",
    kind: "plan",
    updatedAt: clock(),
    content: `# Implementation Plan — SaaS Revenue & Churn Dashboard\n\n## Selected Configuration\n- **Primary View:** ${chosenFocus}\n- **Runtime Target:** ${chosenDeploy}\n- **Workspace Root:** \`/srv/workspaces/saas-revenue-dashboard\`\n\n## File Changes\n1. \`src/lib/metrics.ts\` — Pure MRR, ARR, growth delta, and net dollar retention calculations.\n2. \`src/app/dashboard/page.tsx\` — Reactive segment switcher (\`All\`, \`Enterprise\`, \`Mid-Market\`), KPI cards with tabular numerals, and Recharts area telemetry.\n\n## Verification\n- Run \`npx tsc --noEmit\` with zero type errors.\n- Boot isolated Vite dev server on \`:3000\` and verify live interactive preview.`,
  });

  const execStarted = performance.now();
  const execMsgId = "d1-assistant-build";
  const metricsStats = computeDiffStats(undefined, METRICS_CODE);
  const dashStats = computeDiffStats(undefined, DASHBOARD_CODE);

  const checklist: LiveChecklistStep[] = [
    { id: "st-1", title: "Create revenue math module (metrics.ts)", status: "in_progress" },
    { id: "st-2", title: "Build interactive dashboard view (page.tsx)", status: "pending" },
    { id: "st-3", title: "Typecheck & start isolated server on :3000", status: "pending" },
  ];

  const liveItems: ActivityItem[] = [
    {
      id: "d1-f1",
      kind: "file_create",
      label: "metrics.ts",
      filePath: "src/lib/metrics.ts",
      status: "running",
      defaultExpanded: false,
    },
  ];

  const syncWorked = (
    summary: string,
    stepsCompleted: number,
    isRunning: boolean,
    changedSummary?: { filesCount: number; additions: number; deletions: number },
  ) => {
    const elapsedSec = Math.max(2, Math.round((performance.now() - execStarted) / 1000) + 2);
    useCodingStore.getState().updateMessage(execMsgId, (m) => ({
      ...m,
      worked: {
        id: "d1-wk-build",
        durationSec: elapsedSec,
        isRunning,
        stepsCompleted,
        stepsTotal: 3,
        checklist: checklist.map((c) => ({ ...c })),
        changedSummary,
        subGroups: [
          {
            id: "d1-sg-build",
            summary,
            defaultExpanded: true,
            items: liveItems.map((it) => ({ ...it })),
          },
        ],
      },
    }));
  };

  useCodingStore.getState().pushMessage({
    id: execMsgId,
    role: "assistant",
    timestamp: clock(),
    text: "",
    isStreaming: false,
  });
  syncWorked("Writing metrics module", 0, true);

  // Step 1: Stream src/lib/metrics.ts live (expandable & scrollable while streaming!)
  useCodingStore.getState().upsertFile({
    path: "src/lib/metrics.ts",
    language: "ts",
    content: "",
    activeLine: 1,
    isStreaming: true,
  });
  useCodingStore.getState().setActiveFilePath("src/lib/metrics.ts");

  await orch.streamText(
    runId,
    METRICS_CODE,
    (acc, _delta, line) => {
      useCodingStore.getState().updateFileContent("src/lib/metrics.ts", acc, {
        activeLine: line,
        isStreaming: true,
        modified: true,
      });
    },
    { baseTokPerSec: 96, chunkMin: 4, chunkMax: 12 },
  );
  if (orch.isCancelled(runId)) return;

  useCodingStore.getState().updateFileContent("src/lib/metrics.ts", METRICS_CODE, {
    isStreaming: false,
    activeLine: undefined,
  });
  liveItems[0] = {
    ...liveItems[0],
    status: "done",
    additions: metricsStats.additions,
    deletions: 0,
  };
  checklist[0].status = "done";
  checklist[1].status = "in_progress";

  // Interleaved natural human mid-work thought (AFTER completing metrics.ts, NOT before working!)
  const midThought: ActivityItem = {
    id: "d1-th-mid",
    kind: "thought",
    label: "Thinking…",
    status: "running",
    thoughtText: "",
  };
  liveItems.push(midThought);
  syncWorked("Created metrics.ts, wiring dashboard view", 1, true);

  const midThoughtCopy =
    "`computeRevenueMetrics` is clean and pure. Moving to `src/app/dashboard/page.tsx` now — memoizing `REVENUE_SERIES[segment]` so toggling `All / Enterprise / Mid-Market` updates KPIs and the area curve without recomputing series points.";
  await orch.streamText(
    runId,
    midThoughtCopy,
    (acc) => {
      midThought.thoughtText = acc;
      syncWorked("Created metrics.ts, wiring dashboard view", 1, true);
    },
    { baseTokPerSec: 110, chunkMin: 5, chunkMax: 14 },
  );
  if (orch.isCancelled(runId)) return;

  midThought.status = "done";
  midThought.durationSec = 2;
  midThought.label = "Thought for 2 seconds";

  // Step 2: Stream src/app/dashboard/page.tsx live (expandable & scrollable while streaming!)
  const pageItem: ActivityItem = {
    id: "d1-f2",
    kind: "file_edit",
    label: "page.tsx",
    filePath: "src/app/dashboard/page.tsx",
    status: "running",
  };
  liveItems.push(pageItem);
  syncWorked("Editing dashboard view", 1, true);

  useCodingStore.getState().upsertFile({
    path: "src/app/dashboard/page.tsx",
    language: "tsx",
    content: "",
    activeLine: 1,
    isStreaming: true,
  });
  useCodingStore.getState().setActiveFilePath("src/app/dashboard/page.tsx");

  await orch.streamText(
    runId,
    DASHBOARD_CODE,
    (acc, _delta, line) => {
      useCodingStore.getState().updateFileContent("src/app/dashboard/page.tsx", acc, {
        activeLine: line,
        isStreaming: true,
        modified: true,
      });
    },
    { baseTokPerSec: 112, chunkMin: 5, chunkMax: 15 },
  );
  if (orch.isCancelled(runId)) return;

  useCodingStore.getState().updateFileContent("src/app/dashboard/page.tsx", DASHBOARD_CODE, {
    isStreaming: false,
    activeLine: undefined,
  });
  pageItem.status = "done";
  pageItem.additions = dashStats.additions;
  pageItem.deletions = 3;
  checklist[1].status = "done";
  checklist[2].status = "in_progress";

  // Step 3: Stream typecheck & dev server output LIVE inside the expandable command row!
  const cmdItem: ActivityItem = {
    id: "d1-cmd",
    kind: "command",
    label: "Running npx tsc --noEmit && pnpm vite --port 3000",
    command: "npx tsc --noEmit && pnpm vite --host 0.0.0.0 --port 3000",
    output: "",
    status: "running",
  };
  liveItems.push(cmdItem);
  syncWorked("Edited files, verifying typecheck & dev server", 2, true);

  const cmdLogs = [
    "> saas-revenue-dashboard@0.1.0 typecheck",
    "> tsc --noEmit",
    "✓ 0 TypeScript errors across 3 workspace files",
    "",
    "> vite --host 0.0.0.0 --port 3000",
    "  VITE v6.1.0  ready in 182 ms",
    "  ➜  Local:   http://127.0.0.1:3000/dashboard",
    "  ➜  Isolated root: /srv/workspaces/saas-revenue-dashboard",
  ];

  for (let i = 0; i < cmdLogs.length; i += 1) {
    await orch.sleep(runId, i === 2 ? 320 : 140);
    if (orch.isCancelled(runId)) return;
    cmdItem.output = cmdLogs.slice(0, i + 1).join("\n");
    syncWorked("Edited files, verifying typecheck & dev server", 2, true);
    if (i === 0 || i === 5) {
      useCodingStore.getState().appendTerminalLine({
        id: `d1-term-${i}`,
        text: i === 0 ? "$ npx tsc --noEmit && pnpm vite --port 3000" : cmdLogs[i],
        kind: i === 0 ? "cmd" : "success",
        timestamp: clock(),
      });
    }
  }

  cmdItem.status = "done";
  cmdItem.exitCode = 0;
  cmdItem.label = "Ran npx tsc --noEmit && pnpm vite --port 3000";
  checklist[2].status = "done";

  if (wantsDeploy) {
    useCodingStore.getState().deployActiveProject();
  }

  useCodingStore.getState().setDiffs([
    {
      path: "src/app/dashboard/page.tsx",
      language: "tsx",
      status: "modified",
      additions: dashStats.additions,
      deletions: 3,
      scope: "last-turn",
      lines: [
        { type: "context", oldLine: 1, newLine: 1, content: 'import { useMemo, useState } from "react";' },
        { type: "add", newLine: 2, content: 'import { AreaChart, Area, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";' },
        { type: "add", newLine: 3, content: 'import { computeRevenueMetrics, REVENUE_SERIES } from "../lib/metrics";' },
        ...DASHBOARD_CODE.split("\n").slice(3, 18).map((line, i) => ({
          type: "context" as const,
          oldLine: i + 2,
          newLine: i + 4,
          content: line,
        })),
        { type: "del", oldLine: 17, content: '      <section className="grid grid-cols-2 gap-4">' },
        { type: "add", newLine: 19, content: '      <section className="grid grid-cols-4 gap-4">' },
        { type: "add", newLine: 20, content: '        <MetricCard label="MRR" value={summary.formattedMrr} delta={summary.growthLabel} />' },
        { type: "add", newLine: 21, content: '        <MetricCard label="ARR" value={summary.formattedArr} delta="Net new +$24.4k" />' },
        ...DASHBOARD_CODE.split("\n").slice(22).map((line, i) => ({
          type: "context" as const,
          oldLine: i + 20,
          newLine: i + 22,
          content: line,
        })),
      ],
    },
    {
      path: "src/lib/metrics.ts",
      language: "ts",
      status: "added",
      additions: metricsStats.additions,
      deletions: 0,
      scope: "branch",
      lines: METRICS_CODE.split("\n").map((line, i) => ({
        type: "add",
        newLine: i + 1,
        content: line,
      })),
    },
  ]);

  useCodingStore.getState().setPreview("saas_dashboard", 2);
  syncWorked("Created metrics.ts, edited page.tsx, ran dev build", 3, false, {
    filesCount: 2,
    additions: metricsStats.additions + dashStats.additions,
    deletions: 3,
  });

  // Stream clean, mature summary prose lazily
  const closingText = wantsDeploy
    ? `Built **${chosenFocus}** and deployed independently to \`https://saas-revenue-dashboard.gyra.app\`. It's open in the inline preview below and saved in \`src/app/dashboard/page.tsx\`.`
    : `Built **${chosenFocus}** with live segment filtering, MRR/Churn telemetry, and an account health view. It's mounted inline below as \`page.tsx\` — ask for any follow-up tweak directly in this thread.`;

  useCodingStore.getState().updateMessage(execMsgId, (m) => ({
    ...m,
    isStreaming: true,
  }));

  await orch.streamText(
    runId,
    closingText,
    (acc) => {
      useCodingStore.getState().updateMessage(execMsgId, (m) => ({
        ...m,
        text: acc,
      }));
    },
    { baseTokPerSec: 74 },
  );
  if (orch.isCancelled(runId)) return;

  useCodingStore.getState().updateMessage(execMsgId, (m) => ({
    ...m,
    isStreaming: false,
    blocks: [
      {
        id: "d1-inline-preview",
        type: "inline_preview",
        title: "SaaS Revenue & Churn Dashboard",
        badge: wantsDeploy ? "DEPLOYED" : "LIVE",
        previewKind: "saas_dashboard",
        serverLabel: "Start saas-revenue-dashboard",
        port: 3000,
        serverCommand: "pnpm vite --host 0.0.0.0 --port 3000",
        serverOutput:
          "VITE v6.1.0 ready in 182 ms — serving /srv/workspaces/saas-revenue-dashboard",
        entryFile: "src/app/dashboard/page.tsx",
      },
    ],
  }));

  orch.captureFrame("Live Inline Preview & Dev Server Running");
  orch.complete(runId);
}
