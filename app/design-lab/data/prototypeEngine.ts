export type DirectionId = "atelier" | "forge" | "conductor";
export type ViewSurface = "dashboard" | "projects" | "workspace";
export type StageTab = "preview" | "code" | "browser" | "crawler" | "terminal" | "changes" | "files" | "eval";
export type ExecutionMode = "ask" | "plan" | "build" | "debug" | "review";

export interface PrototypeProject {
  id: string;
  slug: string;
  name: string;
  category: "coding" | "research" | "knowledge";
  summary: string;
  runtime: "Vinsin Cloud Runtime" | "Sandpack + Sandbox" | "Cloud Browser" | "Workspace Files";
  status: "active" | "idle" | "completed";
  fileCount: number;
  port?: number;
  updatedAt: string;
  lastRunTitle: string;
}

export interface WorkspaceFile {
  path: string;
  language:
    | "tsx"
    | "ts"
    | "js"
    | "py"
    | "json"
    | "css"
    | "html"
    | "md"
    | "sql"
    | "go"
    | "yml"
    | "docker";
  content: string;
  originalContent: string;
  isBinary?: boolean;
  byteSize?: number;
  mediaKind?: "image" | "video" | "audio" | "pdf";
}

export interface CodeInlineComment {
  id: string;
  filePath: string;
  startLine: number;
  endLine: number;
  selectedSnippet: string;
  body: string;
  createdAt: string;
  resolved?: boolean;
}

export interface TimelineStep {
  id: string;
  title: string;
  kind: "plan" | "read" | "edit" | "browser" | "command" | "preview";
  status: "pending" | "running" | "done" | "needs_approval";
  detail: string;
  durationSec: number;
  targetTab: StageTab;
  targetFile?: string;
  targetUrl?: string;
  resultUrls?: string[];
  resultSummary?: string;
  additions?: number;
  deletions?: number;
  streamingCode?: string;
  commandOutput?: string;
  exitCode?: number;
}

export interface ExploredRead {
  path: string;
  lineRange: string;
  note: string;
}

export interface DiffSuggestion {
  id: string;
  title: string;
  rationale: string;
  filePath: string;
  additions: number;
  deletions: number;
  risk: "low" | "review";
  previewLines: Array<{
    type: "context" | "add" | "del";
    lineNum: number;
    content: string;
  }>;
  updatedContent: string;
}

export interface QaCheckItem {
  id: string;
  label: string;
  status: "pass" | "warn";
  detail: string;
}

export type AgentInlinePreview =
  | {
      id: string;
      kind: "browser";
      url: string;
      title: string;
      statusCode: number;
      consoleErrors: number;
      viewport: string;
      highlights: Array<{ label: string; value: string; tone?: "ok" | "warn" | "neutral" }>;
      ctaLabel?: string;
    }
  | {
      id: string;
      kind: "terminal";
      command: string;
      cwd: string;
      exitCode: number;
      durationMs: number;
      lines: string[];
      ctaLabel?: string;
    }
  | {
      id: string;
      kind: "security";
      scoreLabel: string;
      checks: Array<{ label: string; status: "pass" | "warn"; detail: string }>;
      ctaLabel?: string;
    }
  | {
      id: string;
      kind: "visual_edit";
      targetElement: string;
      filePath: string;
      summary: string;
      changes: Array<{ prop: string; before: string; after: string }>;
      ctaLabel?: string;
    }
  | {
      id: string;
      kind: "deploy";
      previewUrl: string;
      branch: string;
      buildTimeSec: number;
      statusLabel: string;
      ctaLabel?: string;
    }
  | {
      id: string;
      kind: "connector";
      connectorId: string;
      name: string;
      description: string;
      connected: boolean;
      scopes: string[];
      ctaLabel?: string;
    }
  | {
      id: string;
      kind: "crawler";
      url: string;
      domain: string;
      pagesCrawled: number;
      tokensSavedPct: number;
      savedFilePath: string;
      summaryExcerpt: string;
      ctaLabel?: string;
    }
  | {
      id: string;
      kind: "url_result";
      toolName: string;
      title: string;
      subtitle?: string;
      primaryUrl: string;
      isLocalPreview?: boolean;
      relatedFilePath?: string;
      items?: Array<{
        title: string;
        url: string;
        sourceType?: string;
        snippet?: string;
      }>;
    };

export type TimelineToolCategory =
  | "shell"
  | "read"
  | "search"
  | "edit"
  | "research"
  | "crawl"
  | "browser"
  | "preview"
  | "plan"
  | "genui"
  | "other";

export interface QueuedPromptItem {
  id: string;
  text: string;
  mode: ExecutionMode;
  status: "queued" | "steering";
  createdAt: number;
}

export type AgentTimelineItem =
  | {
      id: string;
      seq: number;
      kind: "thought";
      text: string;
      status: "streaming" | "done";
      durationSec?: number;
    }
  | {
      id: string;
      seq: number;
      kind: "steer";
      text: string;
      steerId?: string;
    }
  | {
      id: string;
      seq: number;
      kind: "tool";
      toolName: string;
      toolCategory: TimelineToolCategory;
      status: "running" | "done" | "failed";
      label: string;
      target: string;
      readFiles?: string[];
      meta?: string;
      targetTab: StageTab;
      targetFile?: string;
      targetUrl?: string;
      resultUrls?: string[];
      command?: string;
      commandOutput?: string;
      exitCode?: number;
      durationMs?: number;
      additions?: number;
      deletions?: number;
      unifiedDiff?: string;
      streamingCode?: string;
      inlineArtifact?: AgentInlinePreview;
      genUiBlock?: Record<string, unknown>;
    }
  | {
      id: string;
      seq: number;
      kind: "prose";
      text: string;
      status: "streaming" | "done";
    }
  | {
      id: string;
      seq: number;
      kind: "error";
      message: string;
      isStopped?: boolean;
    };

export interface AgentSmartSuggestion {
  id: string;
  label: string;
  prompt: string;
  kind: "browser" | "terminal" | "security" | "visual" | "deploy" | "plan" | "qa";
  action?: "prompt" | "trigger_qa";
  rationale?: string;
  source?: "ai" | "workspace_analysis";
}

export type UserPromptDeliveryStatus =
  | "sending"
  | "accepted"
  | "pending_delivery"
  | "failed_submission"
  | "executing";

export interface AgentRun {
  id: string;
  taskId?: string;
  clientRequestId?: string;
  lastAckSeq?: number;
  deliveryStatus?: UserPromptDeliveryStatus;
  connectionState?: "live" | "reconnecting" | "catching_up";
  checklistSteps?: Array<{
    title: string;
    status: "pending" | "in_progress" | "done" | "failed";
  }>;
  approvedPlanTitle?: string;
  walkthroughArtifact?: {
    title: string;
    summary: string;
    highlights?: string[];
    fileCount?: number;
  };
  activeBackgroundTasks?: number;
  checkpointId?: string;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    source: "reported" | "mixed" | "estimated";
    estimatedCostUsd: number;
    toolCalls: number;
    stepsUsed: number;
    budgetExhausted?: boolean;
    budgetReason?: string | null;
  };
  title: string;
  prompt: string;
  mode: ExecutionMode;
  status: "running" | "waiting_approval" | "completed" | "error";
  errorMessage?: string;
  timelineItems?: AgentTimelineItem[];
  preservedTimelinePrefix?: AgentTimelineItem[];
  preservedSummaryPrefix?: string;
  preTurnSnapshot?: {
    files: Record<string, string>;
    existingPaths: string[];
    capturedAt: string;
  };
  nextTimelineSeq?: number;
  pendingToolStarts?: Record<
    string,
    { toolName: string; rawArgsBuf: string; args?: Record<string, unknown> }
  >;
  executionPhase?:
    | "active"
    | "completed"
    | "failed"
    | "waiting_approval"
    | "awaiting_external_service"
    | "cancelled";
  streamingMetrics?: {
    ttftMs?: number;
    ttfrMs?: number;
    toolCount?: number;
    evalRunId?: string;
    activeProjectSlug?: string;
  };
  startedAt: string;
  durationSec: number;
  summary: string;
  plainEnglishSummary?: string;
  qaChecks?: QaCheckItem[];
  modelUsed?: string;
  usageSummary?: string;
  thoughtTrace: {
    durationSec: number;
    text: string;
  };
  exploredReads: ExploredRead[];
  commandRun?: {
    command: string;
    output: string;
    passed: boolean;
    durationMs: number;
  };
  inlinePreviews?: AgentInlinePreview[];
  genUiBlocks?: Array<Record<string, unknown>>;
  pendingApproval?: {
    id: string;
    kind: string;
    title: string;
    detail: string;
    command: string | null;
    paths: string[];
    status: "pending" | "approved" | "denied" | "expired";
  };
  proposedPlan?: {
    title: string;
    steps: Array<{ id: string; title: string; detail: string }>;
  };
  smartSuggestions?: AgentSmartSuggestion[];
  diffSuggestions: DiffSuggestion[];
  steps: TimelineStep[];
  deliverables: Array<{
    label: string;
    path?: string;
    tab: StageTab;
    meta: string;
  }>;
}

export interface TerminalEntry {
  id: string;
  timestamp: string;
  kind: "cmd" | "info" | "success" | "warn" | "error";
  text: string;
  jobId?: string;
  running?: boolean;
  exitCode?: number;
  durationMs?: number;
  cwd?: string;
  diagnostic?: { file: string; line: number };
}

export interface BrowserPageMock {
  url: string;
  title: string;
  statusBadge: string;
  description: string;
  elements: Array<{
    index: number;
    tag: string;
    label: string;
    actionHint: string;
  }>;
  consoleLogs: Array<{
    id: string;
    level: "info" | "warn" | "error";
    time: string;
    message: string;
  }>;
  network: Array<{
    id: string;
    method: "GET" | "POST";
    path: string;
    status: number;
    ms: number;
  }>;
}

export interface DiffLine {
  type: "context" | "add" | "del";
  oldLine?: number;
  newLine?: number;
  content: string;
}

export type ConnectorCategory =
  | "Developer"
  | "Cloud & Deploy"
  | "Design"
  | "Productivity"
  | "Communication";

export interface ConnectorItem {
  id: string;
  name: string;
  category: ConnectorCategory;
  description: string;
  verified: boolean;
  interactive?: boolean;
  trending?: boolean;
  connected: boolean;
  accentClass: string;
  monogram: string;
  scopes: string[];
  mcpUrl?: string;
}

export type ShipModalTab = "git" | "deploy" | "upload";

export interface PrototypeSettingsState {
  theme: "light" | "dark";
  fontScale: "compact" | "default" | "large";
  autonomy: "ask_destructive" | "auto_workspace" | "plan_first";
  autoSaveEditor: boolean;
  liveFollowAgent: boolean;
  defaultModelProfile: "balanced" | "deep_reasoning" | "fast_coding";
  defaultExecutionMode?: ExecutionMode;
  environmentMode?: "sandbox" | "vps";
  editorFontSize?: number;
  editorTabSize?: number;
  editorWordWrap?: boolean;
  webSearchEnabled: boolean;
  memoryEnabled: boolean;
  connectorDiscovery: boolean;
  responseClarity?: "plain" | "dev";
  autoScrollChat?: boolean;
  streamPreviewCards?: boolean;
  budgetMaxTokens?: number;
  budgetMaxCostUsd?: number;
  budgetMaxSteps?: number;
}

export interface ConversationThread {
  id: string;
  projectId: string;
  projectIds?: string[];
  title: string;
  updatedLabel: string;
  unread?: boolean;
  runs: AgentRun[];
}

// Real MCP connectors are loaded live from /api/coding/devpack/mcp (no fake in-memory toggles).
export const INITIAL_CONNECTORS: ConnectorItem[] = [];

export const DASHBOARD_LAUNCHERS = [
  {
    id: "build-app",
    title: "Build a web application",
    subtitle: "Scaffold UI, API routes, and live preview with editable code",
    prompt: "Inspect this workspace and build a clean interactive web app in index.html",
    targetTab: "preview" as StageTab,
    mode: "build" as ExecutionMode,
  },
  {
    id: "research-web",
    title: "Inspect in Cloud Browser",
    subtitle: "Open live URLs, inspect DOM elements, and capture console diagnostics",
    prompt: "Inspect the active Cloud Browser session and report any page issues",
    targetTab: "browser" as StageTab,
    mode: "build" as ExecutionMode,
  },
  {
    id: "plan-refactor",
    title: "Plan an architecture update",
    subtitle: "Review an explicit step-by-step plan before editing workspace files",
    prompt: "Read the current workspace files and draft a clean implementation plan",
    targetTab: "code" as StageTab,
    mode: "plan" as ExecutionMode,
  },
  {
    id: "analyze-files",
    title: "Run sandbox checks",
    subtitle: "Execute workspace scripts and verify project health in the shell",
    prompt: "!npm test",
    targetTab: "terminal" as StageTab,
    mode: "build" as ExecutionMode,
  },
] as const;

export const PROTOTYPE_PROJECTS: PrototypeProject[] = [
  {
    id: "proj-invoice-guard",
    slug: "invoice-guard-app",
    name: "Invoice Guard Monitor",
    category: "coding",
    summary: "Subscription billing dashboard with webhook retry controls and real-time invoice alerts.",
    runtime: "Vinsin Cloud Runtime",
    status: "active",
    fileCount: 5,
    updatedAt: "2m ago",
    lastRunTitle: "Harden invoice receipt handler & live billing table",
  },
  {
    id: "proj-pricing-intel",
    slug: "pricing-intel-monitor",
    name: "Competitor Pricing Audit",
    category: "research",
    summary: "Browser-driven comparison of SaaS tier limits, seat pricing, and checkout flows.",
    runtime: "Cloud Browser",
    status: "completed",
    fileCount: 4,
    updatedAt: "1h ago",
    lastRunTitle: "Verify enterprise tier pages across 3 vendors",
  },
  {
    id: "proj-rate-limiter",
    slug: "api-rate-limiter",
    name: "Edge Rate Limiter Service",
    category: "coding",
    summary: "Sliding-window TypeScript middleware with Vitest suite and structured 429 headers.",
    runtime: "Vinsin Cloud Runtime",
    status: "idle",
    fileCount: 7,
    updatedAt: "Yesterday",
    lastRunTitle: "Implement burst allowance & unit tests",
  },
  {
    id: "proj-release-brief",
    slug: "q3-release-brief",
    name: "Q3 Platform Launch Spec",
    category: "knowledge",
    summary: "Product requirements, migration checklist, and stakeholder FAQ grounded in project docs.",
    runtime: "Workspace Files",
    status: "completed",
    fileCount: 6,
    updatedAt: "3d ago",
    lastRunTitle: "Draft rollout milestones & risk matrix",
  },
];

export const INITIAL_WORKSPACE_FILES: Record<string, WorkspaceFile> = {
  "src/app/page.tsx": {
    path: "src/app/page.tsx",
    language: "tsx",
    originalContent: `import { RevenueTable } from "../components/RevenueTable";
import { getBillingSummary } from "../lib/billing";

export default function BillingPage() {
  const summary = getBillingSummary("30d");
  return (
    <main className="p-6 space-y-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Invoice Guard</h1>
          <p className="text-sm text-neutral-500">Live subscription recovery & webhook monitor</p>
        </div>
        <span className="font-mono text-xs">{summary.recoveryRate}% recovered</span>
      </header>
      <RevenueTable period="30d" />
    </main>
  );
}`,
    content: `import { RevenueTable } from "../components/RevenueTable";
import { getBillingSummary } from "../lib/billing";

export default function BillingPage() {
  const summary = getBillingSummary("30d");
  return (
    <main className="p-6 space-y-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Invoice Guard</h1>
          <p className="text-sm text-neutral-500">Live subscription recovery & webhook monitor</p>
        </div>
        <span className="font-mono text-xs">{summary.recoveryRate}% recovered</span>
      </header>
      <RevenueTable period="30d" />
    </main>
  );
}`,
  },
  "src/components/RevenueTable.tsx": {
    path: "src/components/RevenueTable.tsx",
    language: "tsx",
    originalContent: `export interface InvoiceRow {
  id: string;
  account: string;
  amountUsd: number;
  status: "paid" | "retrying" | "past_due";
  retries: number;
}

export function RevenueTable({ period }: { period: "7d" | "30d" | "90d" }) {
  return (
    <section aria-label={\`Invoices (\${period})\`} className="border rounded-lg overflow-hidden">
      <div className="px-4 py-2 text-xs font-mono uppercase">Period: {period}</div>
    </section>
  );
}`,
    content: `export interface InvoiceRow {
  id: string;
  account: string;
  amountUsd: number;
  status: "paid" | "retrying" | "past_due";
  retries: number;
}

export function RevenueTable({ period }: { period: "7d" | "30d" | "90d" }) {
  return (
    <section aria-label={\`Invoices (\${period})\`} className="border rounded-lg overflow-hidden">
      <div className="px-4 py-2 text-xs font-mono uppercase">Period: {period}</div>
    </section>
  );
}`,
  },
  "src/lib/billing.ts": {
    path: "src/lib/billing.ts",
    language: "ts",
    originalContent: `export interface InvoiceEvent {
  id: string;
  amountCents: number;
  customer?: { email?: string | null } | null;
}

export function formatReceiptRecipient(invoice: InvoiceEvent): string {
  // Original unsafe access before patch
  return invoice.customer!.email!;
}

export function getBillingSummary(period: "7d" | "30d" | "90d") {
  const multiplier = period === "7d" ? 0.28 : period === "90d" ? 2.9 : 1;
  return {
    mrrUsd: Math.round(48200 * multiplier),
    recoveryRate: 94.6,
    failedCount: 3,
  };
}`,
    content: `export interface InvoiceEvent {
  id: string;
  amountCents: number;
  customer?: { email?: string | null } | null;
}

export function formatReceiptRecipient(invoice: InvoiceEvent): string {
  const email = invoice.customer?.email?.trim();
  if (!email) {
    return "billing-fallback@company.com";
  }
  return email;
}

export function getBillingSummary(period: "7d" | "30d" | "90d") {
  const multiplier = period === "7d" ? 0.28 : period === "90d" ? 2.9 : 1;
  return {
    mrrUsd: Math.round(48200 * multiplier),
    recoveryRate: 94.6,
    failedCount: 3,
  };
}`,
  },
  "src/lib/billing.test.ts": {
    path: "src/lib/billing.test.ts",
    language: "ts",
    originalContent: `import { describe, it, expect } from "vitest";
import { formatReceiptRecipient } from "./billing";

describe("formatReceiptRecipient", () => {
  it("falls back safely when customer email is missing", () => {
    expect(formatReceiptRecipient({ id: "inv_91", amountCents: 12900, customer: null }))
      .toBe("billing-fallback@company.com");
  });
});`,
    content: `import { describe, it, expect } from "vitest";
import { formatReceiptRecipient } from "./billing";

describe("formatReceiptRecipient", () => {
  it("falls back safely when customer email is missing", () => {
    expect(formatReceiptRecipient({ id: "inv_91", amountCents: 12900, customer: null }))
      .toBe("billing-fallback@company.com");
  });
});`,
  },
  "package.json": {
    path: "package.json",
    language: "json",
    originalContent: `{
  "name": "invoice-guard-app",
  "version": "1.2.0",
  "private": true,
  "scripts": {
    "dev": "next dev",
    "test": "vitest run",
    "typecheck": "tsc --noEmit"
  }
}`,
    content: `{
  "name": "invoice-guard-app",
  "version": "1.2.0",
  "private": true,
  "scripts": {
    "dev": "next dev",
    "test": "vitest run",
    "typecheck": "tsc --noEmit"
  }
}`,
  },
};

export const INITIAL_AGENT_RUNS: AgentRun[] = [
  {
    id: "run-104",
    title: "Harden invoice receipt handler & verify live preview",
    prompt: "Fix the missing customer email crash in billing.ts, verify the billing page in the browser, and run unit tests.",
    mode: "build",
    status: "completed",
    startedAt: "14:22",
    durationSec: 8,
    summary:
      "Patched null-safe email resolution in `src/lib/billing.ts`, verified unit tests pass (6/6), and confirmed `/billing` renders cleanly. Two optional follow-up diff suggestions are ready below.",
    plainEnglishSummary:
      "Fixed the bug where missing customer emails caused invoice receipts to crash. Your billing page now falls back safely, all 6 automated checks pass, and two optional safety upgrades are ready to apply in one click.",
    modelUsed: "Vinsin Pro",
    usageSummary: "14.2k / 200k ctx · $0.012 est.",
    qaChecks: [
      { id: "qa-tests", label: "Unit Tests", status: "pass", detail: "6/6 passed" },
      { id: "qa-types", label: "Type Safety", status: "pass", detail: "0 errors" },
      { id: "qa-sec", label: "Null & Auth Guard", status: "pass", detail: "Safe fallback" },
      { id: "qa-ui", label: "Mobile & Desktop", status: "pass", detail: "Verified" },
    ],
    thoughtTrace: {
      durationSec: 2,
      text: "The crash occurs in `formatReceiptRecipient` inside `src/lib/billing.ts` because `invoice.customer` can be `null` on manual retry webhooks. I'll replace the non-null assertion with optional chaining, verify `src/lib/billing.test.ts`, and inspect `/billing` for any webhook retry warnings.",
    },
    exploredReads: [
      { path: "src/lib/billing.ts", lineRange: "L1–L24", note: "Receipt recipient formatter & summary math" },
      { path: "src/lib/billing.test.ts", lineRange: "L1–L12", note: "Null customer email regression test" },
      { path: "src/app/page.tsx", lineRange: "L1–L18", note: "BillingPage shell & summary header" },
    ],
    commandRun: {
      command: "npm test",
      output: "✓ src/lib/billing.test.ts (6 tests) 312ms\n  ✓ falls back safely when customer email is missing\n  ✓ trims surrounding whitespace on customer email\n  ✓ computes 7d / 30d / 90d tracked volume accurately\n\nTest Files  1 passed (1)\n     Tests  6 passed (6)",
      passed: true,
      durationMs: 312,
    },
    inlinePreviews: [
      {
        id: "prev-browser-billing",
        kind: "browser",
        url: "http://localhost:3000/billing",
        title: "Invoice Guard · Live Billing Page",
        statusCode: 200,
        consoleErrors: 0,
        viewport: "Desktop & Mobile verified",
        highlights: [
          { label: "Tracked MRR", value: "$48,200", tone: "neutral" },
          { label: "Recovered", value: "94.6%", tone: "ok" },
          { label: "Null email crash", value: "Fixed", tone: "ok" },
        ],
        ctaLabel: "Open Browser",
      },
    ],
    smartSuggestions: [
      {
        id: "sug-qa",
        label: "Guide me (Q&A)",
        prompt: "Ask me quick questions before building the next feature",
        kind: "qa",
        action: "trigger_qa",
      },
      {
        id: "sug-security",
        label: "Run security scan",
        prompt: "Run a pre-launch security scan on auth, API keys, and webhook handling",
        kind: "security",
      },
      {
        id: "sug-visual",
        label: "Visual edit styling",
        prompt: "Visually polish the billing header and add a clean retry banner for failed invoices",
        kind: "visual",
      },
      {
        id: "sug-deploy",
        label: "Publish live preview",
        prompt: "Prepare a live preview URL and verify the deployment is ready to share",
        kind: "deploy",
      },
    ],
    diffSuggestions: [
      {
        id: "diff-idempotency-key",
        title: "Add X-Idempotency-Key header for batch invoice retries",
        rationale: "Resolves the browser console warning seen on /billing so duplicate clicks never double-charge.",
        filePath: "src/lib/billing.ts",
        additions: 7,
        deletions: 1,
        risk: "low",
        previewLines: [
          { type: "context", lineNum: 12, content: "export function getBillingSummary(period: \"7d\" | \"30d\" | \"90d\") {" },
          { type: "del", lineNum: 13, content: "  const multiplier = period === \"7d\" ? 0.28 : period === \"90d\" ? 2.9 : 1;" },
          { type: "add", lineNum: 13, content: "  const multiplier = period === \"7d\" ? 0.28 : period === \"90d\" ? 2.9 : 1;" },
          { type: "add", lineNum: 14, content: "  const idempotencyKey = `retry_${period}_${Date.now()}`;" },
          { type: "context", lineNum: 15, content: "  return {" },
          { type: "add", lineNum: 16, content: "    headers: { \"X-Idempotency-Key\": idempotencyKey }," },
          { type: "context", lineNum: 17, content: "    mrrUsd: Math.round(48200 * multiplier)," },
        ],
        updatedContent: `export interface InvoiceEvent {
  id: string;
  amountCents: number;
  customer?: { email?: string | null } | null;
}

export function formatReceiptRecipient(invoice: InvoiceEvent): string {
  const email = invoice.customer?.email?.trim();
  if (!email) {
    return "billing-fallback@company.com";
  }
  return email;
}

export function buildRetryHeaders(period: "7d" | "30d" | "90d") {
  return {
    "X-Idempotency-Key": \`retry_\${period}_\${Date.now()}\`,
    "X-Retry-Strategy": "exponential-backoff",
  };
}

export function getBillingSummary(period: "7d" | "30d" | "90d") {
  const multiplier = period === "7d" ? 0.28 : period === "90d" ? 2.9 : 1;
  return {
    headers: buildRetryHeaders(period),
    mrrUsd: Math.round(48200 * multiplier),
    recoveryRate: 94.6,
    failedCount: 3,
  };
}`,
      },
      {
        id: "diff-revenue-filter",
        title: "Add status filter prop & empty state guard to RevenueTable",
        rationale: "Makes past-due invoice triage 1-click and prevents blank renders when all invoices settle.",
        filePath: "src/components/RevenueTable.tsx",
        additions: 8,
        deletions: 2,
        risk: "low",
        previewLines: [
          { type: "del", lineNum: 9, content: "export function RevenueTable({ period }: { period: \"7d\" | \"30d\" | \"90d\" }) {" },
          { type: "add", lineNum: 9, content: "export function RevenueTable({" },
          { type: "add", lineNum: 10, content: "  period," },
          { type: "add", lineNum: 11, content: "  filter = \"all\"," },
          { type: "add", lineNum: 12, content: "}: { period: \"7d\" | \"30d\" | \"90d\"; filter?: \"all\" | \"past_due\" }) {" },
          { type: "context", lineNum: 13, content: "  return (" },
        ],
        updatedContent: `export interface InvoiceRow {
  id: string;
  account: string;
  amountUsd: number;
  status: "paid" | "retrying" | "past_due";
  retries: number;
}

export function RevenueTable({
  period,
  filter = "all",
}: {
  period: "7d" | "30d" | "90d";
  filter?: "all" | "past_due";
}) {
  return (
    <section
      aria-label={\`Invoices (\${period}, \${filter})\`}
      className="border rounded-lg overflow-hidden"
    >
      <div className="flex items-center justify-between px-4 py-2 text-xs font-mono">
        <span>Period: {period}</span>
        <span>Filter: {filter}</span>
      </div>
    </section>
  );
}`,
      },
    ],
    steps: [
      {
        id: "st-1",
        title: "Read billing logic & test suite",
        kind: "read",
        status: "done",
        detail: "Inspected src/lib/billing.ts and src/lib/billing.test.ts",
        durationSec: 1.2,
        targetTab: "code",
        targetFile: "src/lib/billing.ts",
      },
      {
        id: "st-2",
        title: "Patch null-safe recipient fallback",
        kind: "edit",
        status: "done",
        detail: "Replaced non-null assertion with optional chaining and default billing address",
        durationSec: 2.1,
        targetTab: "changes",
        targetFile: "src/lib/billing.ts",
        additions: 5,
        deletions: 2,
      },
      {
        id: "st-3",
        title: "Run Vitest verification suite",
        kind: "command",
        status: "done",
        detail: "npm test — 6 passed (0 failed) in 340ms",
        durationSec: 1.8,
        targetTab: "terminal",
      },
      {
        id: "st-4",
        title: "Inspect /billing in Cloud Browser",
        kind: "browser",
        status: "done",
        detail: "Checked localhost:3000/billing — verified invoice retry controls & network responses",
        durationSec: 2.4,
        targetTab: "browser",
        targetUrl: "http://localhost:3000/billing",
      },
      {
        id: "st-5",
        title: "Update Live App Preview",
        kind: "preview",
        status: "done",
        detail: "Compiled updated BillingPage bundle and refreshed interactive preview",
        durationSec: 0.9,
        targetTab: "preview",
      },
    ],
    deliverables: [
      { label: "src/lib/billing.ts", path: "src/lib/billing.ts", tab: "code", meta: "+5 -2 lines" },
      { label: "Live Billing Preview", tab: "preview", meta: "Desktop & Mobile ready" },
      { label: "Browser Verification", tab: "browser", meta: "localhost:3000/billing" },
    ],
  },
];

export const INITIAL_TERMINAL_ENTRIES: TerminalEntry[] = [
  {
    id: "t-1",
    timestamp: "14:22:08",
    kind: "info",
    text: "Vinsin Cloud Sandbox ready — isolated Ubuntu 24.04 container mounted at /workspace.",
  },
  {
    id: "t-2",
    timestamp: "14:22:14",
    kind: "cmd",
    text: "$ npm test",
  },
  {
    id: "t-3",
    timestamp: "14:22:15",
    kind: "success",
    text: "✓ src/lib/billing.test.ts (6 tests) 340ms — all assertions passed",
  },
];

export const MOCK_BROWSER_PAGES: Record<string, BrowserPageMock> = {
  "http://localhost:3000/billing": {
    url: "http://localhost:3000/billing",
    title: "Invoice Guard — Billing Operations",
    statusBadge: "200 OK · Local Preview",
    description: "Active billing dashboard showing failed-invoice recovery queue and retry controls.",
    elements: [
      { index: 1, tag: "button", label: "Retry Failed (3)", actionHint: "Triggers dunning retry for 3 past-due invoices" },
      { index: 2, tag: "select", label: "Period: Last 30 days", actionHint: "Switches revenue window between 7d / 30d / 90d" },
      { index: 3, tag: "button", label: "Export CSV", actionHint: "Downloads filtered invoice ledger" },
      { index: 4, tag: "a", label: "Webhook Logs", actionHint: "Opens delivery trace table" },
    ],
    consoleLogs: [
      { id: "cl-1", level: "info", time: "14:22:16", message: "[InvoiceGuard] Hydrated 12 invoices for period=30d" },
      { id: "cl-2", level: "warn", time: "14:22:17", message: "Webhook retry header X-Idempotency-Key recommended for batch retries" },
    ],
    network: [
      { id: "nw-1", method: "GET", path: "/api/invoices?period=30d", status: 200, ms: 42 },
      { id: "nw-2", method: "GET", path: "/api/webhooks/health", status: 200, ms: 19 },
    ],
  },
  "https://docs.stripe.com/webhooks": {
    url: "https://docs.stripe.com/webhooks",
    title: "Receive Stripe events in your webhook endpoint",
    statusBadge: "200 OK · Documentation",
    description: "Reference documentation for verifying signatures, idempotency keys, and exponential backoff.",
    elements: [
      { index: 1, tag: "a", label: "Signature verification", actionHint: "Jumps to Stripe-Signature header HMAC check" },
      { index: 2, tag: "button", label: "Copy Node.js snippet", actionHint: "Copies webhook verification handler" },
      { index: 3, tag: "a", label: "Retry schedule", actionHint: "Shows 72-hour automatic retry cadence" },
    ],
    consoleLogs: [
      { id: "cl-3", level: "info", time: "14:23:02", message: "Loaded documentation section #verify-events" },
    ],
    network: [
      { id: "nw-3", method: "GET", path: "/webhooks", status: 200, ms: 118 },
      { id: "nw-4", method: "GET", path: "/assets/code-samples.json", status: 200, ms: 64 },
    ],
  },
  "https://status.acme.dev": {
    url: "https://status.acme.dev",
    title: "Acme Billing API — System Status",
    statusBadge: "Degraded · Webhook Queue",
    description: "Live status feed showing elevated latency on EU-West webhook dispatchers.",
    elements: [
      { index: 1, tag: "button", label: "Inspect Incident #402", actionHint: "Expands EU-West queue delay timeline" },
      { index: 2, tag: "button", label: "Subscribe to updates", actionHint: "Configures webhook status notifications" },
    ],
    consoleLogs: [
      { id: "cl-4", level: "error", time: "14:24:11", message: "POST /v1/webhooks/dispatch returned 504 Gateway Timeout (eu-west-2)" },
      { id: "cl-5", level: "warn", time: "14:24:12", message: "Falling back to secondary retry queue" },
    ],
    network: [
      { id: "nw-5", method: "GET", path: "/api/v2/summary.json", status: 200, ms: 85 },
      { id: "nw-6", method: "POST", path: "/v1/webhooks/dispatch", status: 504, ms: 3012 },
    ],
  },
};

export function computeUnifiedDiff(original: string, current: string): {
  lines: DiffLine[];
  additions: number;
  deletions: number;
} {
  const oldLines = original.split("\n");
  const newLines = current.split("\n");
  const result: DiffLine[] = [];
  let additions = 0;
  let deletions = 0;

  let i = 0;
  let j = 0;
  while (i < oldLines.length || j < newLines.length) {
    if (i < oldLines.length && j < newLines.length && oldLines[i] === newLines[j]) {
      result.push({ type: "context", oldLine: i + 1, newLine: j + 1, content: oldLines[i] });
      i += 1;
      j += 1;
    } else if (j < newLines.length && !oldLines.slice(i, i + 4).includes(newLines[j])) {
      result.push({ type: "add", newLine: j + 1, content: newLines[j] });
      additions += 1;
      j += 1;
    } else if (i < oldLines.length) {
      result.push({ type: "del", oldLine: i + 1, content: oldLines[i] });
      deletions += 1;
      i += 1;
    }
  }

  return { lines: result, additions, deletions };
}

export function getChangedFiles(files: Record<string, WorkspaceFile>) {
  return Object.values(files)
    .map((file) => {
      const diff = computeUnifiedDiff(file.originalContent, file.content);
      return {
        file,
        ...diff,
        isModified: file.originalContent !== file.content,
      };
    })
    .filter((entry) => entry.isModified);
}

export function evaluateTerminalCommand(
  rawInput: string,
  files: Record<string, WorkspaceFile>,
): { clear?: boolean; entries: Omit<TerminalEntry, "id" | "timestamp">[] } {
  const cmd = rawInput.trim();
  if (!cmd) return { entries: [] };

  if (cmd === "clear") {
    return { clear: true, entries: [] };
  }

  if (cmd === "help") {
    return {
      entries: [
        { kind: "cmd", text: `$ ${cmd}` },
        {
          kind: "info",
          text: [
            "Sandbox Shell Commands (running in project container):",
            "  ls               List files in active workspace",
            "  cat <path>       Print contents of a workspace file",
            "  git status       Show modified files vs baseline",
            "  npm test         Validate billing.ts null-safety checks",
            "  clear            Clear terminal output",
          ].join("\n"),
        },
      ],
    };
  }

  if (cmd === "ls") {
    const paths = Object.keys(files).sort();
    return {
      entries: [
        { kind: "cmd", text: `$ ${cmd}` },
        { kind: "info", text: paths.length ? paths.join("   ") : "(empty workspace)" },
      ],
    };
  }

  if (cmd.startsWith("cat ")) {
    const target = cmd.slice(4).trim().replace(/^\/+/, "");
    const file = files[target];
    return {
      entries: [
        { kind: "cmd", text: `$ ${cmd}` },
        file
          ? { kind: "info", text: file.content }
          : { kind: "error", text: `cat: ${target}: No such file in workspace` },
      ],
    };
  }

  if (cmd === "git status") {
    const changed = getChangedFiles(files);
    if (changed.length === 0) {
      return {
        entries: [
          { kind: "cmd", text: `$ ${cmd}` },
          { kind: "success", text: "On branch main — nothing to commit, working tree clean" },
        ],
      };
    }
    return {
      entries: [
        { kind: "cmd", text: `$ ${cmd}` },
        {
          kind: "warn",
          text: [
            "On branch main",
            ...changed.map((c) => `  modified:   ${c.file.path} (+${c.additions} -${c.deletions})`),
          ].join("\n"),
        },
      ],
    };
  }

  if (cmd === "npm test" || cmd === "test" || cmd === "pnpm test") {
    const billing = files["src/lib/billing.ts"];
    const hasUnsafeBang = billing?.content.includes("customer!.email!");
    if (hasUnsafeBang) {
      return {
        entries: [
          { kind: "cmd", text: `$ ${cmd}` },
          {
            kind: "error",
            text: "FAIL src/lib/billing.test.ts — TypeError: Cannot read properties of null (reading 'email')",
            diagnostic: { file: "src/lib/billing.ts", line: 9 },
          },
        ],
      };
    }
    return {
      entries: [
        { kind: "cmd", text: `$ ${cmd}` },
        {
          kind: "success",
          text: "✓ src/lib/billing.test.ts (6 tests) 312ms — 0 errors",
        },
      ],
    };
  }

  return {
    entries: [
      { kind: "cmd", text: `$ ${cmd}` },
      {
        kind: "warn",
        text: `gyra-sandbox: '${cmd.split(" ")[0]}' not found in container PATH. Type 'help' to see available workspace commands.`,
      },
    ],
  };
}

export function buildSimulatedRun(
  prompt: string,
  mode: ExecutionMode,
  modelLabel = "Vinsin Pro",
  isCustomModel = false,
): AgentRun {
  const cleanPrompt = prompt.trim();
  const lower = cleanPrompt.toLowerCase();
  const isCrawlFocused =
    lower.includes("/crawl") || lower.includes("crawl") || lower.includes("spider") || lower.includes("scrape");
  const isBrowserFocused =
    !isCrawlFocused &&
    (lower.includes("browser") || lower.includes("stripe") || lower.includes("docs") || lower.includes("status") || lower.includes("console"));
  const now = new Date().toTimeString().slice(0, 5);
  const id = `run-${Date.now().toString().slice(-4)}`;

  const steps: TimelineStep[] = isBrowserFocused
    ? [
        {
          id: `${id}-1`,
          title: "Open target URL in Cloud Browser",
          kind: "browser",
          status: mode === "plan" ? "needs_approval" : "running",
          detail: "Navigating to docs.stripe.com/webhooks to verify signature & retry headers",
          durationSec: 1.6,
          targetTab: "browser",
          targetUrl: "https://docs.stripe.com/webhooks",
        },
        {
          id: `${id}-2`,
          title: "Inspect Console & Network diagnostics",
          kind: "browser",
          status: "pending",
          detail: "Capturing console warnings and checking webhook endpoint latency",
          durationSec: 1.9,
          targetTab: "browser",
          targetUrl: "http://localhost:3000/billing",
        },
        {
          id: `${id}-3`,
          title: "Cross-check billing handler & report findings",
          kind: "read",
          status: "pending",
          detail: "Comparing documented retry headers against src/lib/billing.ts",
          durationSec: 1.1,
          targetTab: "code",
          targetFile: "src/lib/billing.ts",
        },
      ]
    : [
        {
          id: `${id}-1`,
          title: mode === "plan" ? "Draft implementation plan for approval" : "Analyze workspace components",
          kind: mode === "plan" ? "plan" : "read",
          status: mode === "plan" ? "needs_approval" : "running",
          detail: `Scoping changes for: "${cleanPrompt.slice(0, 80)}"`,
          durationSec: 1.4,
          targetTab: "code",
          targetFile: "src/app/page.tsx",
        },
        {
          id: `${id}-2`,
          title: "Update UI & billing component logic",
          kind: "edit",
          status: "pending",
          detail: "Applying scoped changes to src/components/RevenueTable.tsx",
          durationSec: 2.3,
          targetTab: "changes",
          targetFile: "src/components/RevenueTable.tsx",
          additions: 14,
          deletions: 3,
        },
        {
          id: `${id}-3`,
          title: "Verify unit tests & refresh preview",
          kind: "preview",
          status: "pending",
          detail: "Running workspace verification and updating interactive preview",
          durationSec: 1.2,
          targetTab: "preview",
        },
      ];

  const isSecurityFocused =
    lower.includes("security") ||
    lower.includes("audit") ||
    lower.includes("rls") ||
    lower.includes("secret") ||
    lower.includes("auth");
  const isTerminalFocused =
    !isSecurityFocused &&
    !isCrawlFocused &&
    (lower.includes("terminal") ||
      lower.includes("npm ") ||
      lower.includes("pnpm ") ||
      lower.includes("git status") ||
      lower.includes("shell") ||
      lower.includes("run command") ||
      lower.includes("production build") ||
      /\b(run|execute)\s+(build|tests?|lint)\b/i.test(lower));
  const isVisualFocused =
    !isSecurityFocused &&
    !isCrawlFocused &&
    (lower.includes("visual") ||
      lower.includes("style") ||
      lower.includes("color") ||
      lower.includes("button") ||
      lower.includes("header") ||
      lower.includes("polish") ||
      lower.includes("banner") ||
      lower.includes("mobile"));
  const isDeployFocused =
    lower.includes("deploy") ||
    lower.includes("publish") ||
    lower.includes("ship") ||
    lower.includes("live url") ||
    lower.includes("preview url");

  const inlinePreviews: AgentInlinePreview[] = [];
  if (isSecurityFocused) {
    inlinePreviews.push({
      id: `prev-sec-${id}`,
      kind: "security",
      scoreLabel: "4/4 checks passed",
      checks: [
        { label: "Secrets & API Keys", status: "pass", detail: "Server-only env vars verified" },
        { label: "Webhook Signatures", status: "pass", detail: "Idempotency & null guards active" },
        { label: "Database Access Rules", status: "pass", detail: "Scoped per workspace owner" },
        { label: "Dependency Audit", status: "pass", detail: "0 high or critical issues" },
      ],
      ctaLabel: "Inspect Files",
    });
  }
  if (isVisualFocused) {
    inlinePreviews.push({
      id: `prev-vis-${id}`,
      kind: "visual_edit",
      targetElement: "Billing Header & Retry Banner",
      filePath: "src/app/page.tsx",
      summary: "Updated spacing, bold hierarchy, and added a one-click failed invoice retry action.",
      changes: [
        { prop: "Header Hierarchy", before: "text-xl font-semibold", after: "text-2xl font-bold tracking-tight" },
        { prop: "Retry Banner", before: "Hidden on past_due", after: "Clean inline alert + Retry button" },
      ],
      ctaLabel: "Open Live Preview",
    });
  }
  if (
    isBrowserFocused ||
    isVisualFocused ||
    (!isTerminalFocused && !isSecurityFocused && !isDeployFocused && !isCrawlFocused)
  ) {
    inlinePreviews.push({
      id: `prev-browser-${id}`,
      kind: "browser",
      url: isBrowserFocused && lower.includes("stripe")
        ? "https://docs.stripe.com/webhooks"
        : "http://localhost:3000/billing",
      title: isBrowserFocused && lower.includes("stripe")
        ? "Stripe Docs · Webhook Retries"
        : "Invoice Guard · Live Billing Preview",
      statusCode: 200,
      consoleErrors: 0,
      viewport: "1440×900 & Mobile verified",
      highlights: isBrowserFocused && lower.includes("stripe")
        ? [
            { label: "Header", value: "X-Idempotency-Key", tone: "ok" },
            { label: "Status", value: "200 OK", tone: "ok" },
            { label: "Console", value: "0 errors", tone: "ok" },
          ]
        : [
            { label: "Page Load", value: "200 OK", tone: "ok" },
            { label: "Console", value: "0 errors", tone: "ok" },
            { label: "Layout", value: "Responsive", tone: "ok" },
          ],
      ctaLabel: "Open Browser",
    });
  }
  // Only show a standalone Terminal preview card when explicitly requested — never duplicate workflow checks
  if (isTerminalFocused) {
    const cmdText = lower.includes("build")
      ? "npm run build"
      : lower.includes("git status")
        ? "git status"
        : "npm test";
    inlinePreviews.push({
      id: `prev-term-${id}`,
      kind: "terminal",
      command: cmdText,
      cwd: "workspaces/invoice-guard-app",
      exitCode: 0,
      durationMs: lower.includes("build") ? 1420 : 298,
      lines: lower.includes("build")
        ? [
            "▲ Next.js production build",
            "✓ Compiled successfully in 1.4s",
            "✓ TypeScript strict check: 0 errors",
            "Route /billing  ·  Static prerendered ready",
          ]
        : [
            "✓ src/lib/billing.test.ts (6 tests) 298ms",
            "  ✓ null-safe email fallback verified",
            "  ✓ idempotency retry headers verified",
            "Test Files  1 passed (1)  ·  Tests  6 passed (6)",
          ],
      ctaLabel: "Open Terminal",
    });
  }
  if (isDeployFocused) {
    inlinePreviews.push({
      id: `prev-deploy-${id}`,
      kind: "deploy",
      previewUrl: "https://invoice-guard.gyra.app",
      branch: "main",
      buildTimeSec: 4.2,
      statusLabel: "Live preview ready",
      ctaLabel: "Open Publish & Ship",
    });
  }

  const nextSuggestions: AgentSmartSuggestion[] = isSecurityFocused
    ? [
        {
          id: `sug-${id}-qa`,
          label: "Guide me (Q&A)",
          prompt: "Ask me quick questions before building the next feature",
          kind: "qa",
          action: "trigger_qa",
        },
        {
          id: `sug-${id}-1`,
          label: "Open browser preview",
          prompt: "Open the live billing page in the browser and verify there are no console errors",
          kind: "browser",
        },
        {
          id: `sug-${id}-2`,
          label: "Publish live preview",
          prompt: "Prepare a live preview URL and verify deployment readiness",
          kind: "deploy",
        },
      ]
    : isDeployFocused
      ? [
          {
            id: `sug-${id}-qa`,
            label: "Guide me (Q&A)",
            prompt: "Ask me quick questions before building the next feature",
            kind: "qa",
            action: "trigger_qa",
          },
          {
            id: `sug-${id}-1`,
            label: "Verify in browser",
            prompt: "Verify the live billing page in the browser on desktop and mobile",
            kind: "browser",
          },
          {
            id: `sug-${id}-2`,
            label: "Run security scan",
            prompt: "Run a pre-launch security scan on auth, API keys, and webhook handling",
            kind: "security",
          },
        ]
      : [
          {
            id: `sug-${id}-qa`,
            label: "Guide me (Q&A)",
            prompt: "Ask me quick questions before building the next feature",
            kind: "qa",
            action: "trigger_qa",
          },
          {
            id: `sug-${id}-1`,
            label: "Run security scan",
            prompt: "Run a pre-launch security scan on auth, API keys, and webhook handling",
            kind: "security",
          },
          {
            id: `sug-${id}-2`,
            label: "Visual edit styling",
            prompt: "Visually polish the billing header and add a clean retry banner for failed invoices",
            kind: "visual",
          },
          {
            id: `sug-${id}-4`,
            label: "Publish live",
            prompt: "Prepare a live preview URL ready to share",
            kind: "deploy",
          },
        ];

  return {
    id,
    title: cleanPrompt.length > 56 ? `${cleanPrompt.slice(0, 56)}…` : cleanPrompt,
    prompt: cleanPrompt,
    mode,
    status: mode === "plan" ? "waiting_approval" : "running",
    startedAt: now,
    durationSec: mode === "plan" ? 3 : 5,
    summary:
      mode === "plan"
        ? "Drafted a scoped blueprint based on your current workspace files. Adjust any step below and click Proceed when ready."
        : isSecurityFocused
          ? "Completed a full pre-launch security scan across secrets, API routes, webhook null-guards, and dependencies. Everything passed with zero critical findings."
          : isDeployFocused
            ? "Verified your build and prepared a shareable live preview URL. Click Open Publish & Ship below whenever you want to push live."
            : isTerminalFocused
              ? "Ran the requested workspace command in the sandbox shell and attached the live terminal preview below. Click Open Terminal to run follow-up commands directly."
              : isVisualFocused
                ? "Applied the requested visual updates and verified the rendered layout in the browser preview below. Click Open Browser to inspect or tweak further."
                : isCrawlFocused
                  ? "Smart Spider mapped the target URL, stripped boilerplate HTML (84% token reduction), and saved structured Markdown context ready for your workspace."
                  : "Analyzed workspace state, ran checks, and prepared an actionable diff suggestion you can apply directly.",
    plainEnglishSummary:
      mode === "plan"
        ? "I put together a safe step-by-step plan before touching any files. Check or uncheck steps below, then hit Proceed whenever you're ready."
        : isSecurityFocused
          ? "Your app passed all 4 security checks—API keys stay hidden on the server, user data is safely scoped, and invoice webhooks won't crash on missing info."
          : isDeployFocused
            ? "Your app built cleanly and is ready to share. Open the live preview card below or publish it to your live link in one click."
            : isTerminalFocused
              ? "I ran the check in your project's terminal and everything passed cleanly. You can view the live summary right here or open the full terminal anytime."
              : isVisualFocused
                ? "I refreshed the layout and styling so it looks cleaner and easier to read. Check the live preview right below—or click to open the full browser."
                : isCrawlFocused
                  ? "The Smart Spider crawled the target documentation, removed menus and ads, and saved clean notes directly into your workspace."
                  : "I reviewed your project, ran automated checks inside the workflow above, and attached a live preview right below so you can inspect or apply updates in one click.",
    modelUsed: modelLabel,
    usageSummary: isCustomModel ? `BYOK · $0 Vinsin fee` : "11.8k / 200k ctx · $0.009 est.",
    qaChecks: [
      { id: `${id}-qa-1`, label: "Unit Tests", status: "pass", detail: "6/6 passed" },
      { id: `${id}-qa-2`, label: "Type Safety", status: "pass", detail: "0 errors" },
      { id: `${id}-qa-3`, label: "Diff Scope", status: "pass", detail: "Minimal & reversible" },
      { id: `${id}-qa-4`, label: "Preview Ready", status: "pass", detail: "Verified" },
    ],
    thoughtTrace: {
      durationSec: 2,
      text: isBrowserFocused
        ? `User asked to inspect browser behavior: "${cleanPrompt.slice(0, 90)}". I'll navigate Cloud Browser to verify response headers, inspect console warnings, and cross-check \`src/lib/billing.ts\`.`
        : `Scoping changes for "${cleanPrompt.slice(0, 90)}". I'll inspect \`src/app/page.tsx\` and \`src/components/RevenueTable.tsx\`, prepare a minimal diff with zero regressions, and verify via \`npm test\`.`,
    },
    exploredReads: isBrowserFocused
      ? [
          { path: "src/lib/billing.ts", lineRange: "L1–L24", note: "Verify retry header handling" },
          { path: "src/app/page.tsx", lineRange: "L1–L18", note: "Check client data hydration" },
        ]
      : [
          { path: "src/app/page.tsx", lineRange: "L1–L18", note: "Entry layout & summary props" },
          { path: "src/components/RevenueTable.tsx", lineRange: "L1–L16", note: "Invoice ledger table structure" },
        ],
    commandRun: {
      command: lower.includes("build") ? "npm run build" : "npm test",
      output: lower.includes("build")
        ? "✓ Compiled successfully in 1.4s — 0 TypeScript errors"
        : "✓ src/lib/billing.test.ts (6 tests) 298ms — all assertions green",
      passed: true,
      durationMs: lower.includes("build") ? 1420 : 298,
    },
    inlinePreviews,
    smartSuggestions: nextSuggestions,
    diffSuggestions: [
      {
        id: `diff-${id}`,
        title: isBrowserFocused
          ? "Guard webhook dispatch with X-Idempotency-Key & timeout"
          : "Add CSV export helper & null-safe formatting",
        rationale: isBrowserFocused
          ? "Matches Stripe webhook retry guidance verified in Cloud Browser."
          : "Clean, isolated change scoped directly to your prompt.",
        filePath: isBrowserFocused ? "src/lib/billing.ts" : "src/components/RevenueTable.tsx",
        additions: 6,
        deletions: 1,
        risk: "low",
        previewLines: isBrowserFocused
          ? [
              { type: "context", lineNum: 12, content: "export function getBillingSummary(period: \"7d\" | \"30d\" | \"90d\") {" },
              { type: "add", lineNum: 13, content: "  const headers = { \"X-Idempotency-Key\": `retry_${period}` };" },
              { type: "context", lineNum: 14, content: "  return { headers, recoveryRate: 94.6, failedCount: 3 };" },
            ]
          : [
              { type: "context", lineNum: 10, content: "export function RevenueTable({ period }: { period: \"7d\" | \"30d\" | \"90d\" }) {" },
              { type: "add", lineNum: 11, content: "  const csvFilename = `invoices-${period}.csv`;" },
              { type: "context", lineNum: 12, content: "  return <section data-export={csvFilename}>...</section>;" },
            ],
        updatedContent: isBrowserFocused
          ? `export interface InvoiceEvent {
  id: string;
  amountCents: number;
  customer?: { email?: string | null } | null;
}

export function formatReceiptRecipient(invoice: InvoiceEvent): string {
  const email = invoice.customer?.email?.trim();
  return email || "billing-fallback@company.com";
}

export function getBillingSummary(period: "7d" | "30d" | "90d") {
  const multiplier = period === "7d" ? 0.28 : period === "90d" ? 2.9 : 1;
  return {
    headers: { "X-Idempotency-Key": \`retry_\${period}\` },
    mrrUsd: Math.round(48200 * multiplier),
    recoveryRate: 94.6,
    failedCount: 3,
  };
}`
          : `export interface InvoiceRow {
  id: string;
  account: string;
  amountUsd: number;
  status: "paid" | "retrying" | "past_due";
  retries: number;
}

export function RevenueTable({ period }: { period: "7d" | "30d" | "90d" }) {
  const csvFilename = \`invoices-\${period}.csv\`;
  return (
    <section
      data-export={csvFilename}
      aria-label={\`Invoices (\${period})\`}
      className="border rounded-lg overflow-hidden"
    >
      <div className="px-4 py-2 text-xs font-mono">Period: {period} · Export ready</div>
    </section>
  );
}`,
      },
    ],
    steps,
    deliverables: isBrowserFocused
      ? [
          { label: "Webhook Docs Check", tab: "browser", meta: "docs.stripe.com/webhooks" },
          { label: "src/lib/billing.ts", path: "src/lib/billing.ts", tab: "code", meta: "Reviewed" },
        ]
      : [
          { label: "src/components/RevenueTable.tsx", path: "src/components/RevenueTable.tsx", tab: "code", meta: "Diff ready" },
          { label: "Live App Preview", tab: "preview", meta: "Ready to inspect" },
        ],
  };
}

export function applyDiffSuggestion(
  files: Record<string, WorkspaceFile>,
  suggestion: DiffSuggestion,
): Record<string, WorkspaceFile> {
  const existing = files[suggestion.filePath];
  if (!existing) return files;
  return {
    ...files,
    [suggestion.filePath]: {
      ...existing,
      content: suggestion.updatedContent,
    },
  };
}

export function filterConnectors(
  connectors: ConnectorItem[],
  query: string,
  category: ConnectorCategory | "All",
): ConnectorItem[] {
  const q = query.trim().toLowerCase();
  return connectors.filter((c) => {
    const matchesCategory = category === "All" || c.category === category;
    if (!matchesCategory) return false;
    if (!q) return true;
    return (
      c.name.toLowerCase().includes(q) ||
      c.description.toLowerCase().includes(q) ||
      c.category.toLowerCase().includes(q)
    );
  });
}

export function inferWorkspaceLanguage(path: string): WorkspaceFile["language"] {
  const ext = path.split(".").pop()?.toLowerCase();
  if (ext === "tsx" || ext === "jsx") return "tsx";
  if (ext === "json") return "json";
  if (ext === "css" || ext === "scss") return "css";
  if (ext === "md" || ext === "mdx" || ext === "txt") return "md";
  return "ts";
}

export function importUploadedFiles(
  existing: Record<string, WorkspaceFile>,
  uploads: Array<{ name: string; content: string }>,
): { files: Record<string, WorkspaceFile>; addedPaths: string[] } {
  const next = { ...existing };
  const addedPaths: string[] = [];
  for (const item of uploads) {
    const cleanName = item.name.replace(/^\/+/, "").trim();
    if (!cleanName) continue;
    const path = cleanName.includes("/") ? cleanName : `src/uploads/${cleanName}`;
    next[path] = {
      path,
      language: inferWorkspaceLanguage(path),
      originalContent: "",
      content: item.content,
    };
    addedPaths.push(path);
  }
  return { files: next, addedPaths };
}

/* ============================================================================
 * Bring Your Own Model / Compatible AI Endpoint Manager
 * ========================================================================== */

export type EndpointProtocol =
  | "openai_compatible"
  | "openai_responses"
  | "anthropic_messages"
  | "ollama_local";

export interface ModelEndpoint {
  id: string;
  label: string;
  provider: string;
  protocol: EndpointProtocol;
  baseUrl: string;
  modelId: string;
  contextWindow: string;
  tierNote: string;
  isCustom: boolean;
  authMode: "gyra_managed" | "vault_ref" | "session_token";
  authHint: string;
  secretKey?: string;
  supportsStreaming: boolean;
  supportsTools: boolean;
  supportsVision: boolean;
  latencyMs?: number;
  reasoningEffort?: string;
  supportedEfforts?: string[];
}

export function formatReasoningEffortLabel(level?: string): string {
  const clean = (level || "auto").trim().toLowerCase();
  switch (clean) {
    case "auto":
    case "":
      return "Default";
    case "none":
      return "None";
    case "minimal":
      return "Minimal";
    case "low":
      return "Low";
    case "medium":
      return "Medium";
    case "high":
      return "High";
    case "xhigh":
      return "XHigh";
    case "max":
      return "Max";
    default:
      return clean.charAt(0).toUpperCase() + clean.slice(1);
  }
}

export function getProviderEffortLevels(
  modelId: string,
  providerOrOwner?: string,
  explicitEfforts?: string[],
): string[] {
  if (Array.isArray(explicitEfforts) && explicitEfforts.length > 0) {
    const cleaned = Array.from(
      new Set(explicitEfforts.map((e) => String(e).trim().toLowerCase()).filter(Boolean)),
    );
    if (cleaned.length > 0) {
      return cleaned.includes("auto") ? cleaned : ["auto", ...cleaned];
    }
  }
  const m = (modelId || "").toLowerCase();
  const p = (providerOrOwner || "").toLowerCase();

  // Anthropic / Claude models: Low, Medium, High, Max
  if (m.includes("claude") || p.includes("anthropic")) {
    return ["auto", "low", "medium", "high", "max"];
  }
  // Google Gemini models: Minimal, Low, Medium, High, XHigh
  if (m.includes("gemini") || p.includes("google")) {
    return ["auto", "minimal", "low", "medium", "high", "xhigh"];
  }
  // OpenAI GPT-5/6 & o-series: Low, Medium, High, XHigh
  if (
    /(?:^|\/)(?:gpt-5|gpt-6|o1|o3|o4)/i.test(m) ||
    p.includes("openai")
  ) {
    return ["auto", "low", "medium", "high", "xhigh"];
  }
  // Universal OpenAI-compatible / Arena / OpenRouter / DeepSeek / xAI / Custom
  return ["auto", "low", "medium", "high", "max"];
}

export interface EndpointPreset {
  id: string;
  provider: string;
  protocol: EndpointProtocol;
  baseUrl: string;
  exampleModelId: string;
  contextWindow: string;
  defaultAuthHint: string;
  note: string;
}

export const ENDPOINT_PRESETS: EndpointPreset[] = [
  {
    id: "preset-openai",
    provider: "OpenAI",
    protocol: "openai_compatible",
    baseUrl: "https://api.openai.com/v1",
    exampleModelId: "gpt-4.1",
    contextWindow: "1M",
    defaultAuthHint: "sk-...",
    note: "GPT-4.1, GPT-4o, o3, o4-mini",
  },
  {
    id: "preset-anthropic",
    provider: "Anthropic",
    protocol: "anthropic_messages",
    baseUrl: "https://api.anthropic.com/v1",
    exampleModelId: "claude-sonnet-4-6",
    contextWindow: "200k",
    defaultAuthHint: "sk-ant-...",
    note: "Claude Sonnet 4.6, Opus 4.6, Haiku",
  },
  {
    id: "preset-gemini",
    provider: "Google Gemini",
    protocol: "openai_compatible",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    exampleModelId: "gemini-2.5-pro",
    contextWindow: "1M",
    defaultAuthHint: "AIza...",
    note: "Gemini 2.5 Pro & Flash via Google AI Studio",
  },
  {
    id: "preset-openrouter",
    provider: "OpenRouter",
    protocol: "openai_compatible",
    baseUrl: "https://openrouter.ai/api/v1",
    exampleModelId: "anthropic/claude-sonnet-4",
    contextWindow: "200k",
    defaultAuthHint: "sk-or-...",
    note: "300+ models from every lab via one key",
  },
  {
    id: "preset-deepseek",
    provider: "DeepSeek",
    protocol: "openai_compatible",
    baseUrl: "https://api.deepseek.com/v1",
    exampleModelId: "deepseek-chat",
    contextWindow: "128k",
    defaultAuthHint: "sk-...",
    note: "DeepSeek V3 & R1 Reasoner",
  },
  {
    id: "preset-xai",
    provider: "xAI (Grok)",
    protocol: "openai_compatible",
    baseUrl: "https://api.x.ai/v1",
    exampleModelId: "grok-3",
    contextWindow: "131k",
    defaultAuthHint: "xai-...",
    note: "Grok 3 & Grok 3 Mini",
  },
  {
    id: "preset-groq",
    provider: "Groq",
    protocol: "openai_compatible",
    baseUrl: "https://api.groq.com/openai/v1",
    exampleModelId: "llama-3.3-70b-versatile",
    contextWindow: "128k",
    defaultAuthHint: "gsk_...",
    note: "Ultra-fast Llama, Qwen & Kimi inference",
  },
  {
    id: "preset-mistral",
    provider: "Mistral",
    protocol: "openai_compatible",
    baseUrl: "https://api.mistral.ai/v1",
    exampleModelId: "codestral-latest",
    contextWindow: "256k",
    defaultAuthHint: "...",
    note: "Codestral, Mistral Large & Devstral",
  },
  {
    id: "preset-together",
    provider: "Together AI",
    protocol: "openai_compatible",
    baseUrl: "https://api.together.xyz/v1",
    exampleModelId: "Qwen/Qwen2.5-Coder-32B-Instruct",
    contextWindow: "128k",
    defaultAuthHint: "tgp_...",
    note: "Open-weights coding & reasoning models",
  },
  {
    id: "preset-fireworks",
    provider: "Fireworks AI",
    protocol: "openai_compatible",
    baseUrl: "https://api.fireworks.ai/inference/v1",
    exampleModelId: "accounts/fireworks/models/deepseek-v3",
    contextWindow: "128k",
    defaultAuthHint: "fw_...",
    note: "Fast serverless open-weights endpoints",
  },
  {
    id: "preset-perplexity",
    provider: "Perplexity",
    protocol: "openai_compatible",
    baseUrl: "https://api.perplexity.ai",
    exampleModelId: "sonar-pro",
    contextWindow: "128k",
    defaultAuthHint: "pplx-...",
    note: "Live web-grounded Sonar models",
  },
  {
    id: "preset-cerebras",
    provider: "Cerebras",
    protocol: "openai_compatible",
    baseUrl: "https://api.cerebras.ai/v1",
    exampleModelId: "llama-3.3-70b",
    contextWindow: "128k",
    defaultAuthHint: "csk-...",
    note: "High-speed wafer-scale inference",
  },
  {
    id: "preset-huggingface",
    provider: "Hugging Face",
    protocol: "openai_compatible",
    baseUrl: "https://router.huggingface.co/v1",
    exampleModelId: "Qwen/Qwen2.5-Coder-32B-Instruct",
    contextWindow: "128k",
    defaultAuthHint: "hf_...",
    note: "Hugging Face Inference Router",
  },
  {
    id: "preset-ollama",
    provider: "Ollama / Local",
    protocol: "ollama_local",
    baseUrl: "http://localhost:11434/v1",
    exampleModelId: "qwen2.5-coder:32b",
    contextWindow: "64k",
    defaultAuthHint: "No key needed",
    note: "Ollama, LM Studio, or local vLLM",
  },
];

export const INITIAL_MODEL_ENDPOINTS: ModelEndpoint[] = [
  {
    id: "gyra-max",
    label: "Vinsin Max",
    provider: "Vinsin Cloud",
    protocol: "openai_compatible",
    baseUrl: "https://api.gyra.ai/v1",
    modelId: "gyra-max-4",
    contextWindow: "Unlimited",
    tierNote: "Deep",
    isCustom: false,
    authMode: "gyra_managed",
    authHint: "Included with Vinsin",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: true,
    latencyMs: 142,
  },
  {
    id: "gyra-pro",
    label: "Vinsin Pro",
    provider: "Vinsin Cloud",
    protocol: "openai_compatible",
    baseUrl: "https://api.gyra.ai/v1",
    modelId: "gyra-pro-4",
    contextWindow: "Unlimited",
    tierNote: "Balanced",
    isCustom: false,
    authMode: "gyra_managed",
    authHint: "Included with Vinsin",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: true,
    latencyMs: 88,
  },
  {
    id: "gyra-auto",
    label: "Vinsin Auto",
    provider: "Vinsin Cloud",
    protocol: "openai_compatible",
    baseUrl: "https://api.gyra.ai/v1",
    modelId: "gyra-auto-fast",
    contextWindow: "Unlimited",
    tierNote: "Fast",
    isCustom: false,
    authMode: "gyra_managed",
    authHint: "Included with Vinsin",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: true,
    latencyMs: 46,
  },
];

export function validateCustomEndpoint(input: {
  label: string;
  baseUrl: string;
  modelId: string;
  protocol: EndpointProtocol;
  authMode: "vault_ref" | "session_token";
  authValue: string;
}): { ok: true } | { ok: false; error: string } {
  if (!input.label.trim()) return { ok: false, error: "Give this model endpoint a short display name." };
  if (!input.modelId.trim()) return { ok: false, error: "Enter the exact Model ID expected by the endpoint." };
  const rawUrl = input.baseUrl.trim();
  if (!rawUrl) return { ok: false, error: "Enter a Base URL (for example https://openrouter.ai/api/v1)." };
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { ok: false, error: "Base URL must start with https:// or http://." };
    }
  } catch {
    return { ok: false, error: "Base URL is not a valid URL." };
  }
  if (input.protocol !== "ollama_local" && !input.authValue.trim()) {
    return {
      ok: false,
      error:
        input.authMode === "vault_ref"
          ? "Provide a server secret reference (e.g. env:OPENROUTER_API_KEY)."
          : "Provide a session bearer credential or switch to Local Ollama.",
    };
  }
  return { ok: true };
}

/* ============================================================================
 * Ephemeral Paginated Q&A Suggestion Dock (from former Vinsin Coding design)
 * ========================================================================== */

export interface QuestionOption {
  id: string;
  label: string;
  description: string;
  recommended?: boolean;
}

export interface ClarifyingQuestion {
  id: string;
  question: string;
  hint?: string;
  options: QuestionOption[];
  multiSelect?: boolean;
  allowCustom?: boolean;
  customPlaceholder?: string;
}

export interface ActiveQuestionFlow {
  id: string;
  title: string;
  submitLabel?: string;
  questions: ClarifyingQuestion[];
  currentIndex: number;
  answers: Record<string, string | string[]>;
  customDrafts?: Record<string, string>;
}

export const INITIAL_QUESTION_FLOW: ActiveQuestionFlow = {
  id: "qflow-project-scaffold",
  title: "Clarify scope",
  submitLabel: "Continue",
  currentIndex: 0,
  answers: {},
  customDrafts: {},
  questions: [
    {
      id: "q-app-kind",
      question: "What are we building?",
      options: [
        {
          id: "opt-landing",
          label: "Web App / Landing Page",
          description: "Responsive UI with live interactive preview",
          recommended: true,
        },
        {
          id: "opt-fullstack",
          label: "Full-Stack App + API",
          description: "Frontend wired to real backend routes & storage",
        },
        {
          id: "opt-bot-service",
          label: "Bot, Script, or Automation",
          description: "Telegram, WhatsApp, Discord, or background worker",
        },
      ],
      customPlaceholder: "Or describe what you want to build…",
    },
    {
      id: "q-verify-depth",
      question: "Verification before finishing",
      multiSelect: true,
      options: [
        {
          id: "opt-verify-full",
          label: "Live preview & browser check",
          description: "Boot preview server and inspect console & layout",
          recommended: true,
        },
        {
          id: "opt-verify-tests",
          label: "Diagnostics & automated tests",
          description: "Run static checks and verify test assertions",
        },
      ],
      customPlaceholder: "Add custom acceptance criteria…",
    },
  ],
};

export function formatQuestionAnswerValue(val: string | string[] | undefined): string {
  if (!val) return "";
  return Array.isArray(val) ? val.filter(Boolean).join(", ") : val.trim();
}

export function formatQuestionFlowSummary(flow: ActiveQuestionFlow): string {
  const lines: string[] = [];
  for (const q of flow.questions) {
    const val = formatQuestionAnswerValue(flow.answers[q.id]);
    const custom = (flow.customDrafts?.[q.id] ?? "").trim();
    const combined =
      val && custom && !val.includes(custom)
        ? `${val} (${custom})`
        : val || custom;
    if (combined) {
      lines.push(`- ${q.question}: ${combined}`);
    }
  }
  return lines.join("\n");
}

export function advanceQuestionFlow(
  flow: ActiveQuestionFlow,
  answerText: string,
): {
  nextFlow: ActiveQuestionFlow | null;
  finished: boolean;
  answers: Record<string, string | string[]>;
} {
  const current = flow.questions[flow.currentIndex];
  if (!current) return { nextFlow: null, finished: true, answers: flow.answers };
  const nextAnswers: Record<string, string | string[]> = { ...flow.answers, [current.id]: answerText };
  const isLast = flow.currentIndex >= flow.questions.length - 1;
  if (isLast) {
    return { nextFlow: null, finished: true, answers: nextAnswers };
  }
  return {
    nextFlow: {
      ...flow,
      currentIndex: flow.currentIndex + 1,
      answers: nextAnswers,
    },
    finished: false,
    answers: nextAnswers,
  };
}

/* ============================================================================
 * 1-Click Workspace Time-Travel Checkpoints
 * ========================================================================== */

export interface WorkspaceCheckpoint {
  id: string;
  label: string;
  timestamp: string;
  note: string;
  filesSnapshot: Record<string, string>;
}

export function createInitialCheckpoints(
  files: Record<string, WorkspaceFile>,
): WorkspaceCheckpoint[] {
  const originalSnap: Record<string, string> = {};
  const patchedSnap: Record<string, string> = {};
  for (const [k, f] of Object.entries(files)) {
    originalSnap[k] = f.originalContent;
    patchedSnap[k] = f.content;
  }
  return [
    {
      id: "cp-v1",
      label: "v1 Baseline",
      timestamp: "14:20",
      note: "Original workspace before null-safety patch",
      filesSnapshot: originalSnap,
    },
    {
      id: "cp-v2",
      label: "v2 Null-safe patch",
      timestamp: "14:22",
      note: "Optional chaining applied & 6/6 tests green",
      filesSnapshot: patchedSnap,
    },
  ];
}

/* ============================================================================
 * E2E Smart Spider Web Crawler (Firecrawl / Crawl4AI / Crawlee Blueprint)
 * ========================================================================== */

export type CrawlStrategy = "adaptive" | "deep_map" | "single_page";

export interface CrawlPageNode {
  id: string;
  url: string;
  path: string;
  title: string;
  depth: number;
  status: number;
  rawKb: number;
  cleanTokens: number;
  linksFound: number;
  nx: number;
  ny: number;
  kind: "root" | "sitemap" | "docs" | "api" | "pricing";
  markdownExcerpt: string;
}

export interface CrawlJobResult {
  targetUrl: string;
  domain: string;
  strategy: CrawlStrategy;
  jsRender: boolean;
  robotsAllowed: boolean;
  sitemapUrls: number;
  durationMs: number;
  rawTotalKb: number;
  cleanTotalTokens: number;
  tokensSavedPct: number;
  pages: CrawlPageNode[];
  edges: Array<[number, number]>;
  markdownDocument: string;
  structuredJson: string;
  suggestedFilePath: string;
}

export interface CrawlerOssRepo {
  id: string;
  name: string;
  repo: string;
  url: string;
  language: string;
  license: string;
  bestFor: string;
  roleInGyra: string;
  highlights: string[];
}

export const CRAWLER_OSS_REPOS: CrawlerOssRepo[] = [
  {
    id: "oss-firecrawl",
    name: "Firecrawl",
    repo: "mendableai/firecrawl",
    url: "https://github.com/mendableai/firecrawl",
    language: "TypeScript / Node",
    license: "AGPL-3.0",
    bestFor: "Turnkey /map, /crawl, and zero-config HTML-to-LLM Markdown & JSON schema extraction",
    roleInGyra: "Inspires Vinsin's Clean Markdown & Schema Extraction stage",
    highlights: ["Auto-strips navs, footers & ads", "Fast /map domain discovery", "PDF/DOCX & structured JSON output"],
  },
  {
    id: "oss-crawl4ai",
    name: "Crawl4AI",
    repo: "unclecode/crawl4ai",
    url: "https://github.com/unclecode/crawl4ai",
    language: "Python / Headless Web",
    license: "Apache-2.0",
    bestFor: "Adaptive information-foraging crawls, BM25 noise filtering, and local/BYOK LLM chunking",
    roleInGyra: "Inspires Vinsin's Smart Spider Adaptive Stop & BM25 Pruning",
    highlights: ["Smart saturation stop (no infinite loops)", "BM25 relevance filtering", "Zero per-page API cost"],
  },
  {
    id: "oss-crawlee",
    name: "Crawlee",
    repo: "apify/crawlee",
    url: "https://github.com/apify/crawlee",
    language: "TypeScript & Python",
    license: "Apache-2.0",
    bestFor: "Production-scale crawling with auto-scaling queues, TLS fingerprinting & session rotation",
    roleInGyra: "Inspires Vinsin's Frontier Queue, Rate Politeness & Anti-Block Resilience",
    highlights: ["Unified fast HTTP + headless crawlers", "Persistent pause/resume queues", "Auto CPU/RAM concurrency scaling"],
  },
];

export const CRAWL_PRESET_URLS = [
  {
    label: "Stripe Webhooks",
    url: "https://docs.stripe.com/webhooks",
    hint: "API docs & HMAC signature guide",
  },
  {
    label: "Next.js App Router",
    url: "https://nextjs.org/docs/app",
    hint: "Routing, Server Actions & caching",
  },
  {
    label: "Acme Pricing Spec",
    url: "https://pricing.acme.dev/enterprise",
    hint: "SaaS tiers & billing rate limits",
  },
] as const;

export function buildCrawlJobResult(
  rawUrl: string,
  strategy: CrawlStrategy,
  jsRender: boolean,
  maxDepth: number,
): CrawlJobResult {
  const normalized = /^https?:\/\//i.test(rawUrl.trim())
    ? rawUrl.trim()
    : `https://${rawUrl.trim() || "docs.stripe.com/webhooks"}`;
  let domain = "docs.stripe.com";
  let basePath = "/webhooks";
  try {
    const u = new URL(normalized);
    domain = u.hostname;
    basePath = u.pathname === "/" ? "/docs" : u.pathname;
  } catch {
    // keep default
  }

  const isStripe = domain.includes("stripe");
  const isNext = domain.includes("nextjs");

  const allPages: CrawlPageNode[] = isStripe
    ? [
        {
          id: "pg-0",
          url: `https://${domain}/webhooks`,
          path: "/webhooks",
          title: "Receive Stripe events in your webhook endpoint",
          depth: 0,
          status: 200,
          rawKb: 148,
          cleanTokens: 1120,
          linksFound: 14,
          nx: 0.16,
          ny: 0.5,
          kind: "root",
          markdownExcerpt:
            "Verify every incoming event with `Stripe-Signature` HMAC-SHA256 using the raw request body before parsing JSON.",
        },
        {
          id: "pg-1",
          url: `https://${domain}/webhooks/signatures`,
          path: "/webhooks/signatures",
          title: "Check webhook signatures & replay tolerance",
          depth: 1,
          status: 200,
          rawKb: 116,
          cleanTokens: 890,
          linksFound: 9,
          nx: 0.46,
          ny: 0.22,
          kind: "api",
          markdownExcerpt:
            "Reject events whose timestamp `t` differs from server UTC by more than 300 seconds to prevent replay attacks.",
        },
        {
          id: "pg-2",
          url: `https://${domain}/webhooks/best-practices`,
          path: "/webhooks/best-practices",
          title: "Idempotency keys & exponential retry schedule",
          depth: 1,
          status: 200,
          rawKb: 132,
          cleanTokens: 960,
          linksFound: 11,
          nx: 0.44,
          ny: 0.78,
          kind: "docs",
          markdownExcerpt:
            "Attach `X-Idempotency-Key` on batch invoice retries and return HTTP 2xx within 5 seconds before running async jobs.",
        },
        {
          id: "pg-3",
          url: `https://${domain}/api/invoices/pay`,
          path: "/api/invoices/pay",
          title: "POST /v1/invoices/:id/pay — Reference",
          depth: 2,
          status: 200,
          rawKb: 164,
          cleanTokens: 1180,
          linksFound: 7,
          nx: 0.82,
          ny: 0.28,
          kind: "api",
          markdownExcerpt:
            "Retries payment collection for open or past_due invoices. Supports `off_session=true` and safe fallback recipient notifications.",
        },
        {
          id: "pg-4",
          url: `https://${domain}/billing/revenue-recovery`,
          path: "/billing/revenue-recovery",
          title: "Smart Retries & Dunning Configuration",
          depth: 2,
          status: 200,
          rawKb: 98,
          cleanTokens: 740,
          linksFound: 6,
          nx: 0.82,
          ny: 0.74,
          kind: "pricing",
          markdownExcerpt:
            "Automated dunning recovers up to 38% of failed recurring payments when combined with in-app billing alerts.",
        },
      ]
    : isNext
      ? [
          {
            id: "pg-0",
            url: `https://${domain}/docs/app`,
            path: "/docs/app",
            title: "Next.js App Router Architecture",
            depth: 0,
            status: 200,
            rawKb: 134,
            cleanTokens: 980,
            linksFound: 18,
            nx: 0.22,
            ny: 0.5,
            kind: "root",
            markdownExcerpt:
              "App Router supports React Server Components, nested layouts, streaming Suspense boundaries, and Route Handlers.",
          },
          {
            id: "pg-1",
            url: `https://${domain}/docs/app/api-reference/route-handlers`,
            path: "/docs/app/route-handlers",
            title: "Route Handlers (route.ts)",
            depth: 1,
            status: 200,
            rawKb: 118,
            cleanTokens: 860,
            linksFound: 8,
            nx: 0.5,
            ny: 0.25,
            kind: "api",
            markdownExcerpt:
              "Export `GET`, `POST`, `PUT`, `DELETE` handlers using Web Request/Response APIs with zero-buffer SSE streaming.",
          },
          {
            id: "pg-2",
            url: `https://${domain}/docs/app/building-your-application/caching`,
            path: "/docs/app/caching",
            title: "Caching & Revalidation",
            depth: 1,
            status: 200,
            rawKb: 142,
            cleanTokens: 1040,
            linksFound: 10,
            nx: 0.52,
            ny: 0.75,
            kind: "docs",
            markdownExcerpt:
              "Use `revalidateTag` and `revalidatePath` for on-demand invalidation after database mutations.",
          },
          {
            id: "pg-3",
            url: `https://${domain}/docs/app/api-reference/next-config`,
            path: "/docs/app/next-config",
            title: "next.config.ts & allowedDevOrigins",
            depth: 2,
            status: 200,
            rawKb: 112,
            cleanTokens: 820,
            linksFound: 5,
            nx: 0.8,
            ny: 0.5,
            kind: "api",
            markdownExcerpt:
              "Configure `allowedDevOrigins` for iframe preview hosts and strict security headers for production builds.",
          },
        ]
      : [
          {
            id: "pg-0",
            url: normalized,
            path: basePath,
            title: `${domain} — Primary Landing & Spec`,
            depth: 0,
            status: 200,
            rawKb: 126,
            cleanTokens: 910,
            linksFound: 12,
            nx: 0.22,
            ny: 0.5,
            kind: "root",
            markdownExcerpt: `Extracted main content from ${normalized} with navigation, cookie banners, and script tags stripped.`,
          },
          {
            id: "pg-1",
            url: `https://${domain}/pricing`,
            path: "/pricing",
            title: `${domain} — Plans & Rate Limits`,
            depth: 1,
            status: 200,
            rawKb: 104,
            cleanTokens: 760,
            linksFound: 7,
            nx: 0.52,
            ny: 0.26,
            kind: "pricing",
            markdownExcerpt:
              "Starter ($0/mo · 50k tokens), Pro ($29/mo · unlimited BYOK endpoints), Enterprise (custom SLA & VPC).",
          },
          {
            id: "pg-2",
            url: `https://${domain}/docs/api`,
            path: "/docs/api",
            title: `${domain} — REST & Webhook API`,
            depth: 1,
            status: 200,
            rawKb: 138,
            cleanTokens: 1020,
            linksFound: 9,
            nx: 0.54,
            ny: 0.74,
            kind: "api",
            markdownExcerpt:
              "Bearer authentication, OpenAI-compatible chat/completions schema, and webhook retry backoff guidelines.",
          },
          {
            id: "pg-3",
            url: `https://${domain}/changelog`,
            path: "/changelog",
            title: `${domain} — Latest Releases`,
            depth: 2,
            status: 200,
            rawKb: 88,
            cleanTokens: 640,
            linksFound: 4,
            nx: 0.8,
            ny: 0.48,
            kind: "docs",
            markdownExcerpt:
              "Recent updates include streaming tool calls, MCP connector support, and automated browser QA checks.",
          },
        ];

  const pages =
    strategy === "single_page"
      ? allPages.slice(0, 1)
      : allPages.filter((p) => p.depth <= maxDepth);

  const edges: Array<[number, number]> = [];
  for (let i = 1; i < pages.length; i += 1) {
    const parentIdx = pages[i].depth === 1 ? 0 : Math.max(1, i - 2);
    edges.push([parentIdx, i]);
  }
  if (pages.length >= 4) {
    edges.push([1, 2]);
  }

  const rawTotalKb = pages.reduce((acc, p) => acc + p.rawKb, 0);
  const cleanTotalTokens = pages.reduce((acc, p) => acc + p.cleanTokens, 0);
  // Rough raw HTML tokens (~260 tokens/KB) vs cleaned Markdown tokens
  const estimatedRawTokens = Math.max(1, rawTotalKb * 260);
  const tokensSavedPct = Math.min(
    94,
    Math.max(62, Math.round((1 - cleanTotalTokens / estimatedRawTokens) * 100)),
  );

  const markdownDocument = [
    `# Crawled Knowledge: ${domain}`,
    ``,
    `> Source: ${normalized} · Strategy: ${strategy} · JS Render: ${jsRender ? "Vinsin Headless Engine" : "Fast HTTP"} · Token reduction: ${tokensSavedPct}%`,
    ``,
    ...pages.flatMap((p) => [
      `## ${p.title}`,
      `- **URL**: \`${p.url}\` (HTTP ${p.status} · Depth ${p.depth} · ${p.cleanTokens} clean tokens)`,
      `- **Key takeaway**: ${p.markdownExcerpt}`,
      ``,
    ]),
  ].join("\n");

  const structuredJson = JSON.stringify(
    {
      source: normalized,
      domain,
      strategy,
      robotsCompliant: true,
      jsRendered: jsRender,
      metrics: {
        pagesCrawled: pages.length,
        rawHtmlKb: rawTotalKb,
        cleanMarkdownTokens: cleanTotalTokens,
        noiseReductionPct: tokensSavedPct,
      },
      extractedPages: pages.map((p) => ({
        url: p.url,
        title: p.title,
        depth: p.depth,
        status: p.status,
        summary: p.markdownExcerpt,
      })),
    },
    null,
    2,
  );

  const slug = domain.replace(/[^a-z0-9]+/gi, "-").toLowerCase();

  return {
    targetUrl: normalized,
    domain,
    strategy,
    jsRender,
    robotsAllowed: true,
    sitemapUrls: pages.length * 6,
    durationMs: jsRender ? 1420 + pages.length * 180 : 420 + pages.length * 90,
    rawTotalKb,
    cleanTotalTokens,
    tokensSavedPct,
    pages,
    edges,
    markdownDocument,
    structuredJson,
    suggestedFilePath: `src/crawled/${slug}.md`,
  };
}

/* ============================================================================
 * Isolated Multi-Project File Storage Within a Single Chat Session
 * ========================================================================== */

export type IsolatedProjectTemplate = "web_app" | "api_service" | "crawler_bot";

export interface ProjectWorkspaceBucket {
  projectId: string;
  rootFolder: string;
  files: Record<string, WorkspaceFile>;
  directories?: string[];
  gitStatus?: Record<string, "M" | "A" | "U" | "D">;
  openTabs?: string[];
  activeFilePath: string;
  checkpoints: WorkspaceCheckpoint[];
  activeCheckpointId: string;
}

export function detectFileLanguage(path: string): WorkspaceFile["language"] {
  const lower = path.toLowerCase();
  const base = lower.split("/").pop() ?? lower;
  if (base === "dockerfile" || base.startsWith("docker-compose")) return "docker";
  const ext = base.includes(".") ? base.split(".").pop() ?? "" : "";
  switch (ext) {
    case "tsx":
    case "jsx":
      return "tsx";
    case "js":
    case "mjs":
    case "cjs":
      return "js";
    case "py":
      return "py";
    case "json":
      return "json";
    case "css":
    case "scss":
      return "css";
    case "html":
      return "html";
    case "md":
    case "mdx":
      return "md";
    case "sql":
      return "sql";
    case "go":
      return "go";
    case "yml":
    case "yaml":
      return "yml";
    default:
      return "ts";
  }
}

export function createInitialProjectBuckets(): Record<string, ProjectWorkspaceBucket> {
  const pricingFiles: Record<string, WorkspaceFile> = {
    "crawler/spider.py": {
      path: "crawler/spider.py",
      language: "py",
      originalContent: `# Isolated project: pricing-intel-monitor\nfrom crawl4ai import AsyncWebCrawler\n\nasync def crawl_vendor(url: str) -> dict:\n    async with AsyncWebCrawler() as crawler:\n        res = await crawler.arun(url=url)\n        return {"url": url, "markdown_len": len(res.markdown)}\n`,
      content: `# Isolated project: pricing-intel-monitor\nfrom crawl4ai import AsyncWebCrawler\n\nasync def crawl_vendor(url: str) -> dict:\n    async with AsyncWebCrawler() as crawler:\n        res = await crawler.arun(url=url)\n        return {"url": url, "markdown_len": len(res.markdown)}\n`,
    },
    "crawler/extract_tiers.js": {
      path: "crawler/extract_tiers.js",
      language: "js",
      originalContent: `export function normalizePricingTier(raw) {\n  return {\n    plan: raw.name ?? "Standard",\n    monthlyUsd: Number(raw.price || 0),\n    seats: raw.seats ?? "Unlimited",\n  };\n}\n`,
      content: `export function normalizePricingTier(raw) {\n  return {\n    plan: raw.name ?? "Standard",\n    monthlyUsd: Number(raw.price || 0),\n    seats: raw.seats ?? "Unlimited",\n  };\n}\n`,
    },
    "data/vendor-matrix.json": {
      path: "data/vendor-matrix.json",
      language: "json",
      originalContent: `{\n  "updatedAt": "2026-12-07",\n  "vendors": [\n    { "name": "Stripe", "starter": "$0", "pro": "0.5% + 25¢" },\n    { "name": "Paddle", "starter": "5% + 50¢", "pro": "Custom" }\n  ]\n}\n`,
      content: `{\n  "updatedAt": "2026-12-07",\n  "vendors": [\n    { "name": "Stripe", "starter": "$0", "pro": "0.5% + 25¢" },\n    { "name": "Paddle", "starter": "5% + 50¢", "pro": "Custom" }\n  ]\n}\n`,
    },
    "reports/pricing-audit.md": {
      path: "reports/pricing-audit.md",
      language: "md",
      originalContent: `# Competitor Pricing Audit\n\n- Folder: \`workspaces/pricing-intel-monitor/\` (isolated)\n- Key insight: BYOK tier removes seat friction for developer teams.\n`,
      content: `# Competitor Pricing Audit\n\n- Folder: \`workspaces/pricing-intel-monitor/\` (isolated)\n- Key insight: BYOK tier removes seat friction for developer teams.\n`,
    },
  };

  const limiterFiles: Record<string, WorkspaceFile> = {
    "src/middleware/rateLimit.ts": {
      path: "src/middleware/rateLimit.ts",
      language: "ts",
      originalContent: `export interface RateLimitDecision {\n  allowed: boolean;\n  remaining: number;\n  retryAfterSec: number;\n}\n\nexport function evaluateWindow(hits: number, limit = 120): RateLimitDecision {\n  const remaining = Math.max(0, limit - hits);\n  return { allowed: hits <= limit, remaining, retryAfterSec: hits > limit ? 15 : 0 };\n}\n`,
      content: `export interface RateLimitDecision {\n  allowed: boolean;\n  remaining: number;\n  retryAfterSec: number;\n}\n\nexport function evaluateWindow(hits: number, limit = 120): RateLimitDecision {\n  const remaining = Math.max(0, limit - hits);\n  return { allowed: hits <= limit, remaining, retryAfterSec: hits > limit ? 15 : 0 };\n}\n`,
    },
    "src/store/redisWindow.go": {
      path: "src/store/redisWindow.go",
      language: "go",
      originalContent: `package store\n\n// SlidingWindowKey namespaces each tenant cleanly.\nfunc SlidingWindowKey(tenantID string) string {\n\treturn "gyra:rl:v1:" + tenantID\n}\n`,
      content: `package store\n\n// SlidingWindowKey namespaces each tenant cleanly.\nfunc SlidingWindowKey(tenantID string) string {\n\treturn "gyra:rl:v1:" + tenantID\n}\n`,
    },
    "db/quotas.sql": {
      path: "db/quotas.sql",
      language: "sql",
      originalContent: `CREATE TABLE IF NOT EXISTS api_quotas (\n  tenant_id TEXT PRIMARY KEY,\n  requests_per_min INTEGER NOT NULL DEFAULT 120,\n  burst_allowance INTEGER NOT NULL DEFAULT 30\n);\n`,
      content: `CREATE TABLE IF NOT EXISTS api_quotas (\n  tenant_id TEXT PRIMARY KEY,\n  requests_per_min INTEGER NOT NULL DEFAULT 120,\n  burst_allowance INTEGER NOT NULL DEFAULT 30\n);\n`,
    },
    Dockerfile: {
      path: "Dockerfile",
      language: "docker",
      originalContent: `FROM node:22-alpine\nWORKDIR /workspaces/api-rate-limiter\nCOPY . .\nCMD ["node", "dist/server.js"]\n`,
      content: `FROM node:22-alpine\nWORKDIR /workspaces/api-rate-limiter\nCOPY . .\nCMD ["node", "dist/server.js"]\n`,
    },
    "package.json": {
      path: "package.json",
      language: "json",
      originalContent: `{\n  "name": "api-rate-limiter",\n  "version": "0.4.0",\n  "private": true\n}\n`,
      content: `{\n  "name": "api-rate-limiter",\n  "version": "0.4.0",\n  "private": true\n}\n`,
    },
  };

  const launchFiles: Record<string, WorkspaceFile> = {
    "docs/launch-spec.md": {
      path: "docs/launch-spec.md",
      language: "md",
      originalContent: `# Q3 Platform Launch Spec\n\n## Vinsin Production Architecture\n1. **Cloud Sandbox** — Dedicated Ubuntu 24.04 container per project\n2. **Project Workspace** — Isolated repository & build artifacts\n3. **Conversation Folders** — Structured per-thread transcripts, plans, and uploads\n`,
      content: `# Q3 Platform Launch Spec\n\n## Vinsin Production Architecture\n1. **Cloud Sandbox** — Dedicated Ubuntu 24.04 container per project\n2. **Project Workspace** — Isolated repository & build artifacts\n3. **Conversation Folders** — Structured per-thread transcripts, plans, and uploads\n`,
    },
    "styles/tokens.css": {
      path: "styles/tokens.css",
      language: "css",
      originalContent: `:root {\n  --surface-paper: #FAF9F7;\n  --accent-primary: #1B587A;\n  --radius-card: 16px;\n}\n`,
      content: `:root {\n  --surface-paper: #FAF9F7;\n  --accent-primary: #1B587A;\n  --radius-card: 16px;\n}\n`,
    },
    "config/rollout.yaml": {
      path: "config/rollout.yaml",
      language: "yml",
      originalContent: `release: q3-gyra-v2\nregions:\n  - eu-west-2\n  - us-east-1\ncanary_pct: 25\n`,
      content: `release: q3-gyra-v2\nregions:\n  - eu-west-2\n  - us-east-1\ncanary_pct: 25\n`,
    },
    "index.html": {
      path: "index.html",
      language: "html",
      originalContent: `<!doctype html>\n<html lang="en">\n  <head><title>Q3 Platform Launch</title></head>\n  <body><main id="app">Launch Brief</main></body>\n</html>\n`,
      content: `<!doctype html>\n<html lang="en">\n  <head><title>Q3 Platform Launch</title></head>\n  <body><main id="app">Launch Brief</main></body>\n</html>\n`,
    },
  };

  const invoiceCps = createInitialCheckpoints(INITIAL_WORKSPACE_FILES);
  const makeSingleCp = (id: string, files: Record<string, WorkspaceFile>): WorkspaceCheckpoint[] => [
    {
      id: `${id}-v1`,
      label: "v1 Initialized",
      timestamp: "14:00",
      note: "Clean isolated folder baseline",
      filesSnapshot: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v.content])),
    },
  ];

  return {
    "proj-invoice-guard": {
      projectId: "proj-invoice-guard",
      rootFolder: "workspaces/invoice-guard-app",
      files: INITIAL_WORKSPACE_FILES,
      activeFilePath: "src/lib/billing.ts",
      checkpoints: invoiceCps,
      activeCheckpointId: "cp-v2",
    },
    "proj-pricing-intel": {
      projectId: "proj-pricing-intel",
      rootFolder: "workspaces/pricing-intel-monitor",
      files: pricingFiles,
      activeFilePath: "crawler/spider.py",
      checkpoints: makeSingleCp("pricing", pricingFiles),
      activeCheckpointId: "pricing-v1",
    },
    "proj-rate-limiter": {
      projectId: "proj-rate-limiter",
      rootFolder: "workspaces/api-rate-limiter",
      files: limiterFiles,
      activeFilePath: "src/middleware/rateLimit.ts",
      checkpoints: makeSingleCp("limiter", limiterFiles),
      activeCheckpointId: "limiter-v1",
    },
    "proj-release-brief": {
      projectId: "proj-release-brief",
      rootFolder: "workspaces/q3-release-brief",
      files: launchFiles,
      activeFilePath: "docs/launch-spec.md",
      checkpoints: makeSingleCp("launch", launchFiles),
      activeCheckpointId: "launch-v1",
    },
  };
}

export function createIsolatedProjectInChat(
  rawName: string,
  template: IsolatedProjectTemplate = "web_app",
): { project: PrototypeProject; bucket: ProjectWorkspaceBucket } {
  const cleanName = rawName.trim() || "New Isolated Project";
  const slug =
    cleanName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32) || "new-project";
  const id = `proj-${slug}-${Date.now().toString().slice(-4)}`;
  const rootFolder = `workspaces/${slug}`;

  const starterFiles: Record<string, WorkspaceFile> =
    template === "crawler_bot"
      ? {
          "spider/main.py": {
            path: "spider/main.py",
            language: "py",
            originalContent: `# Isolated Smart Spider project: ${cleanName}\nasync def run_crawl(target_url: str):\n    return {"folder": "${rootFolder}", "target": target_url}\n`,
            content: `# Isolated Smart Spider project: ${cleanName}\nasync def run_crawl(target_url: str):\n    return {"folder": "${rootFolder}", "target": target_url}\n`,
          },
          "spider/schema.json": {
            path: "spider/schema.json",
            language: "json",
            originalContent: `{\n  "project": "${cleanName}",\n  "isolatedFolder": "${rootFolder}",\n  "extractFields": ["title", "pricing", "apiEndpoints"]\n}\n`,
            content: `{\n  "project": "${cleanName}",\n  "isolatedFolder": "${rootFolder}",\n  "extractFields": ["title", "pricing", "apiEndpoints"]\n}\n`,
          },
          "README.md": {
            path: "README.md",
            language: "md",
            originalContent: `# ${cleanName}\n\nIsolated inside \`${rootFolder}/\` so files never collide with other projects in this chat.\n`,
            content: `# ${cleanName}\n\nIsolated inside \`${rootFolder}/\` so files never collide with other projects in this chat.\n`,
          },
        }
      : template === "api_service"
        ? {
            "src/server.ts": {
              path: "src/server.ts",
              language: "ts",
              originalContent: `// Isolated API Service: ${cleanName}\nexport function healthCheck() {\n  return { ok: true, workspace: "${rootFolder}" };\n}\n`,
              content: `// Isolated API Service: ${cleanName}\nexport function healthCheck() {\n  return { ok: true, workspace: "${rootFolder}" };\n}\n`,
            },
            "db/schema.sql": {
              path: "db/schema.sql",
              language: "sql",
              originalContent: `-- Isolated schema for ${cleanName}\nCREATE TABLE records (id TEXT PRIMARY KEY, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);\n`,
              content: `-- Isolated schema for ${cleanName}\nCREATE TABLE records (id TEXT PRIMARY KEY, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);\n`,
            },
            "package.json": {
              path: "package.json",
              language: "json",
              originalContent: `{\n  "name": "${slug}",\n  "version": "0.1.0",\n  "private": true\n}\n`,
              content: `{\n  "name": "${slug}",\n  "version": "0.1.0",\n  "private": true\n}\n`,
            },
          }
        : {
            "src/app/page.tsx": {
              path: "src/app/page.tsx",
              language: "tsx",
              originalContent: `export default function Page() {\n  return (\n    <main className="p-6">\n      <h1 className="text-xl font-semibold">${cleanName}</h1>\n      <p className="text-sm opacity-70">Isolated workspace: ${rootFolder}</p>\n    </main>\n  );\n}\n`,
              content: `export default function Page() {\n  return (\n    <main className="p-6">\n      <h1 className="text-xl font-semibold">${cleanName}</h1>\n      <p className="text-sm opacity-70">Isolated workspace: ${rootFolder}</p>\n    </main>\n  );\n}\n`,
            },
            "src/styles/theme.css": {
              path: "src/styles/theme.css",
              language: "css",
              originalContent: `/* Isolated stylesheet for ${cleanName} */\n:root { --brand: #2563EB; }\n`,
              content: `/* Isolated stylesheet for ${cleanName} */\n:root { --brand: #2563EB; }\n`,
            },
            "package.json": {
              path: "package.json",
              language: "json",
              originalContent: `{\n  "name": "${slug}",\n  "version": "0.1.0",\n  "private": true\n}\n`,
              content: `{\n  "name": "${slug}",\n  "version": "0.1.0",\n  "private": true\n}\n`,
            },
          };

  const firstFile = Object.keys(starterFiles)[0];
  const cpId = `cp-${id}-v1`;
  const bucket: ProjectWorkspaceBucket = {
    projectId: id,
    rootFolder,
    files: starterFiles,
    activeFilePath: firstFile,
    checkpoints: [
      {
        id: cpId,
        label: "v1 Isolated Baseline",
        timestamp: new Date().toTimeString().slice(0, 5),
        note: `Created isolated folder ${rootFolder}/`,
        filesSnapshot: Object.fromEntries(
          Object.entries(starterFiles).map(([k, v]) => [k, v.content]),
        ),
      },
    ],
    activeCheckpointId: cpId,
  };

  const project: PrototypeProject = {
    id,
    slug,
    name: cleanName,
    category: template === "crawler_bot" ? "research" : "coding",
    summary: `Isolated project folder (${rootFolder}/) created inside the active chat session.`,
    runtime: template === "crawler_bot" ? "Cloud Browser" : "Sandpack + Sandbox",
    status: "active",
    fileCount: Object.keys(starterFiles).length,
    updatedAt: "Just now",
    lastRunTitle: `Initialized isolated folder ${rootFolder}/`,
  };

  return { project, bucket };
}

export function updateIsolatedProjectFile(
  buckets: Record<string, ProjectWorkspaceBucket>,
  projectId: string,
  filePath: string,
  content: string,
): Record<string, ProjectWorkspaceBucket> {
  const target = buckets[projectId];
  if (!target) return buckets;
  const existing = target.files[filePath];
  const updatedFile: WorkspaceFile = existing
    ? { ...existing, content }
    : {
        path: filePath,
        language: detectFileLanguage(filePath),
        originalContent: "",
        content,
      };
  return {
    ...buckets,
    [projectId]: {
      ...target,
      files: {
        ...target.files,
        [filePath]: updatedFile,
      },
    },
  };
}

/* ============================================================================
 * Shareable CIO Preview Link Generator
 * ========================================================================== */

export const LIVE_DEV_PREVIEW_ORIGIN =
  "https://ais-dev-whtkhkk55jbp5utyo46ulm-717032000722.europe-west2.run.app";

export const PUBLIC_SHARED_PREVIEW_ORIGIN =
  "https://ais-pre-whtkhkk55jbp5utyo46ulm-717032000722.europe-west2.run.app";

export function buildCioShareUrl(
  currentOrigin: string | undefined,
  options: {
    direction?: DirectionId | "all";
    projectSlug?: string;
    reviewMode?: boolean;
    target?: "active" | "published";
    pathname?: string;
  } = {},
): string {
  const trimmed = (currentOrigin ?? "").trim().replace(/\/+$/, "");
  const isLocal =
    !trimmed ||
    trimmed.includes("localhost") ||
    trimmed.includes("127.0.0.1") ||
    trimmed.includes("0.0.0.0");
  const base =
    options.target === "published"
      ? PUBLIC_SHARED_PREVIEW_ORIGIN
      : isLocal
        ? LIVE_DEV_PREVIEW_ORIGIN
        : trimmed;
  const rawPath = (options.pathname ?? "/").trim();
  const normalizedPath =
    !rawPath || rawPath === "/"
      ? "/"
      : `/${rawPath.replace(/^\/+/, "").replace(/\/+$/, "")}`;
  const params = new URLSearchParams();
  if (options.reviewMode !== false) {
    params.set("review", "cio");
  }
  if (options.direction && options.direction !== "all") {
    params.set("direction", options.direction);
  }
  if (options.projectSlug) {
    params.set("project", options.projectSlug);
  }
  const qs = params.toString();
  return qs ? `${base}${normalizedPath}?${qs}` : `${base}${normalizedPath}`;
}

/* ============================================================================
 * Live Token Usage Telemetry & Batch Patch Application
 * ========================================================================== */

export type TokenUsageSeverity = "healthy" | "caution" | "critical";

export interface SessionTokenUsage {
  available: boolean;
  unlimited: boolean;
  sessionTokens: number;
  draftTokens: number;
  totalTokens: number;
  limitTokens: number;
  remainingTokens: number;
  percentUsed: number;
  severity: TokenUsageSeverity;
  formattedUsed: string;
  formattedLimit: string;
  estCostLabel: string;
}

export function parseContextWindowTokens(windowLabel?: string): number {
  if (!windowLabel) return Number.POSITIVE_INFINITY;
  const clean = windowLabel.trim().toLowerCase();
  if (clean === "unlimited" || clean === "∞" || clean === "inf") {
    return Number.POSITIVE_INFINITY;
  }
  const match = clean.match(/^(\d+(?:\.\d+)?)\s*([km])?/);
  if (!match) return 200_000;
  const num = Number(match[1]);
  if (!Number.isFinite(num) || num <= 0) return 200_000;
  if (match[2] === "m") return Math.round(num * 1_000_000);
  if (match[2] === "k") return Math.round(num * 1_000);
  return Math.round(num);
}

export function formatCompactTokens(tokens: number): string {
  if (!Number.isFinite(tokens)) return "∞";
  if (tokens >= 1_000_000) {
    const m = tokens / 1_000_000;
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M`;
  }
  if (tokens >= 1_000) {
    const k = tokens / 1_000;
    return `${k >= 100 || Number.isInteger(k) ? Math.round(k) : k.toFixed(1)}k`;
  }
  return String(Math.max(0, Math.round(tokens)));
}

export function computeSessionTokenUsage(
  runs: AgentRun[],
  draftText: string,
  model?: ModelEndpoint,
  _activeFileCount = 5,
): SessionTokenUsage {
  const isUnlimited =
    !model ||
    !model.isCustom ||
    model.authMode === "gyra_managed" ||
    model.id.startsWith("gyra-") ||
    /unlimited|∞/i.test(model.contextWindow || "");
  const limitTokens = isUnlimited
    ? Number.POSITIVE_INFINITY
    : parseContextWindowTokens(model?.contextWindow);

  // Sum real server/provider-recorded usage from completed/active runs (never fabricate file*820 heuristics)
  let recordedTokens = 0;
  let recordedCostUsd = 0;
  let reportedRuns = 0;
  let estimatedRuns = 0;
  for (const run of runs) {
    if (run.usage && run.usage.totalTokens > 0) {
      recordedTokens += run.usage.totalTokens;
      recordedCostUsd += run.usage.estimatedCostUsd ?? 0;
      if (run.usage.source === "reported") reportedRuns += 1;
      else estimatedRuns += 1;
    } else if (run.prompt || run.summary) {
      // Honest text-length fallback only for older runs predating usage tracking
      const fallbackTok = Math.ceil(((run.prompt?.length ?? 0) + (run.summary?.length ?? 0)) / 3.8);
      recordedTokens += fallbackTok;
      estimatedRuns += 1;
    }
  }

  const sessionTokens = isUnlimited ? recordedTokens : Math.min(limitTokens, recordedTokens);
  const draftTokens = draftText.trim() ? Math.max(1, Math.ceil(draftText.trim().length / 3.8)) : 0;
  const totalTokens = sessionTokens + draftTokens;
  const percentUsed = isUnlimited
    ? 0
    : Math.min(100, Math.round((totalTokens / limitTokens) * 1000) / 10);
  const remainingTokens = isUnlimited
    ? Number.POSITIVE_INFINITY
    : Math.max(0, limitTokens - totalTokens);
  const severity: TokenUsageSeverity = isUnlimited
    ? "healthy"
    : percentUsed >= 85
      ? "critical"
      : percentUsed >= 60
        ? "caution"
        : "healthy";

  const sourceTag =
    reportedRuns > 0 && estimatedRuns === 0
      ? "Reported"
      : reportedRuns > 0
        ? "Mixed"
        : "Est.";

  const estCost = isUnlimited
    ? recordedTokens > 0
      ? `Unlimited · ${sourceTag} ($0.00)`
      : "Unlimited · Auto-compact"
    : model?.isCustom &&
        (model.protocol === "ollama_local" ||
          model.baseUrl.includes("localhost") ||
          model.baseUrl.includes("127.0.0.1"))
      ? `Local · $0.00 (${sourceTag})`
      : recordedCostUsd > 0
        ? `$${recordedCostUsd.toFixed(4)} (${sourceTag})`
        : `BYOK · ${sourceTag}`;

  return {
    available: true,
    unlimited: isUnlimited,
    sessionTokens,
    draftTokens,
    totalTokens,
    limitTokens,
    remainingTokens,
    percentUsed,
    severity,
    formattedUsed: formatCompactTokens(totalTokens),
    formattedLimit: isUnlimited ? "∞" : formatCompactTokens(limitTokens),
    estCostLabel: estCost,
  };
}

export function applyAllDiffSuggestions(
  files: Record<string, WorkspaceFile>,
  suggestions: DiffSuggestion[],
): Record<string, WorkspaceFile> {
  return suggestions.reduce(
    (acc, suggestion) => applyDiffSuggestion(acc, suggestion),
    files,
  );
}

/* ============================================================================
 * IDE Folder Tree, Clickable Path Breadcrumbs & Terminal MCP Gate
 * ========================================================================== */

export interface IdeTreeNode {
  kind: "folder" | "file";
  name: string;
  path: string;
  children: IdeTreeNode[];
  modified?: boolean;
}

export interface BreadcrumbSegment {
  id: string;
  label: string;
  kind: "workspace_root" | "project_root" | "folder" | "file";
  folderPath: string;
}

export function buildWorkspaceFolderTree(
  files: Record<string, WorkspaceFile>,
): IdeTreeNode[] {
  const root: IdeTreeNode[] = [];

  const insertPath = (fullPath: string, file: WorkspaceFile) => {
    const clean = fullPath.replace(/^\/+|\/+$/g, "");
    if (!clean) return;
    const parts = clean.split("/");
    let currentLevel = root;
    let runningPath = "";

    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i];
      runningPath = runningPath ? `${runningPath}/${part}` : part;
      const isFile = i === parts.length - 1;

      if (isFile) {
        currentLevel.push({
          kind: "file",
          name: part,
          path: clean,
          children: [],
          modified: file.content !== file.originalContent,
        });
      } else {
        let folder = currentLevel.find(
          (n) => n.kind === "folder" && n.name === part,
        );
        if (!folder) {
          folder = {
            kind: "folder",
            name: part,
            path: runningPath,
            children: [],
          };
          currentLevel.push(folder);
        }
        currentLevel = folder.children;
      }
    }
  };

  for (const [path, file] of Object.entries(files)) {
    insertPath(path, file);
  }

  const sortTree = (nodes: IdeTreeNode[]): IdeTreeNode[] => {
    nodes.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "folder" ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const node of nodes) {
      if (node.kind === "folder") {
        sortTree(node.children);
        node.modified = node.children.some((c) => Boolean(c.modified));
      }
    }
    return nodes;
  };

  return sortTree(root);
}

export function getFolderBreadcrumbs(
  projectRootFolder: string,
  filePath: string,
): BreadcrumbSegment[] {
  const rootParts = projectRootFolder.replace(/^\/+|\/+$/g, "").split("/").filter(Boolean);
  const segments: BreadcrumbSegment[] = [];

  if (rootParts.length >= 2) {
    segments.push({
      id: "seg-workspaces",
      label: rootParts[0],
      kind: "workspace_root",
      folderPath: "",
    });
    segments.push({
      id: "seg-project",
      label: rootParts.slice(1).join("/"),
      kind: "project_root",
      folderPath: "",
    });
  } else if (rootParts.length === 1) {
    segments.push({
      id: "seg-project",
      label: rootParts[0],
      kind: "project_root",
      folderPath: "",
    });
  }

  const fileParts = filePath.replace(/^\/+|\/+$/g, "").split("/").filter(Boolean);
  let running = "";
  for (let i = 0; i < fileParts.length; i += 1) {
    const part = fileParts[i];
    running = running ? `${running}/${part}` : part;
    const isFile = i === fileParts.length - 1;
    segments.push({
      id: `seg-${running}`,
      label: part,
      kind: isFile ? "file" : "folder",
      folderPath: running,
    });
  }

  return segments;
}

export function getFolderEntriesAtPath(
  files: Record<string, WorkspaceFile>,
  folderPath: string,
): { folders: string[]; files: string[] } {
  const prefix = folderPath.replace(/^\/+|\/+$/g, "");
  const folderSet = new Set<string>();
  const fileList: string[] = [];

  for (const rawPath of Object.keys(files).sort()) {
    const clean = rawPath.replace(/^\/+|\/+$/g, "");
    if (prefix) {
      if (!clean.startsWith(`${prefix}/`)) continue;
      const rest = clean.slice(prefix.length + 1);
      const slashIdx = rest.indexOf("/");
      if (slashIdx === -1) {
        fileList.push(clean);
      } else {
        folderSet.add(`${prefix}/${rest.slice(0, slashIdx)}`);
      }
    } else {
      const slashIdx = clean.indexOf("/");
      if (slashIdx === -1) {
        fileList.push(clean);
      } else {
        folderSet.add(clean.slice(0, slashIdx));
      }
    }
  }

  return {
    folders: Array.from(folderSet).sort(),
    files: fileList.sort(),
  };
}

export function getAncestorFolderPaths(filePath: string): string[] {
  const parts = filePath.replace(/^\/+|\/+$/g, "").split("/").filter(Boolean);
  const out: string[] = [];
  let running = "";
  for (let i = 0; i < parts.length - 1; i += 1) {
    running = running ? `${running}/${parts[i]}` : parts[i];
    out.push(running);
  }
  return out;
}

export function isTerminalMcpConnected(connectors: ConnectorItem[]): boolean {
  return connectors.some(
    (c) =>
      c.connected &&
      (c.id === "conn-terminal-mcp" ||
        /\b(terminal|shell|ssh|bash|pty)\b/i.test(`${c.name} ${c.description}`)),
  );
}

/**
 * Builds clean slash-free breadcrumb segments for browsing a folder path directly
 * (including project root "" as well as nested folders like "src" or "src/lib").
 */
export function getDirectoryBreadcrumbs(
  projectRootFolder: string,
  folderPath: string,
): BreadcrumbSegment[] {
  const rootParts = projectRootFolder.replace(/^\/+|\/+$/g, "").split("/").filter(Boolean);
  const segments: BreadcrumbSegment[] = [];

  if (rootParts.length >= 2) {
    segments.push({
      id: "seg-workspaces",
      label: rootParts[0],
      kind: "workspace_root",
      folderPath: "",
    });
    segments.push({
      id: "seg-project",
      label: rootParts.slice(1).join(" "),
      kind: "project_root",
      folderPath: "",
    });
  } else if (rootParts.length === 1) {
    segments.push({
      id: "seg-project",
      label: rootParts[0],
      kind: "project_root",
      folderPath: "",
    });
  }

  const folderParts = folderPath.replace(/^\/+|\/+$/g, "").split("/").filter(Boolean);
  let running = "";
  for (const part of folderParts) {
    running = running ? `${running}/${part}` : part;
    segments.push({
      id: `seg-dir-${running}`,
      label: part,
      kind: "folder",
      folderPath: running,
    });
  }

  return segments;
}

/**
 * Counts total files (recursively) and whether any file inside a folder is modified.
 */
export function getFolderSummary(
  files: Record<string, WorkspaceFile>,
  folderPath: string,
): { fileCount: number; modifiedCount: number } {
  const clean = folderPath.replace(/^\/+|\/+$/g, "");
  let fileCount = 0;
  let modifiedCount = 0;
  for (const [rawPath, file] of Object.entries(files)) {
    const p = rawPath.replace(/^\/+|\/+$/g, "");
    if (!clean || p.startsWith(`${clean}/`)) {
      fileCount += 1;
      if (file.content !== file.originalContent) modifiedCount += 1;
    }
  }
  return { fileCount, modifiedCount };
}

/**
 * Clamps a split-pane pixel or percentage dimension safely within [min, max].
 */
export function clampSplitValue(nextValue: number, min: number, max: number): number {
  if (!Number.isFinite(nextValue)) return min;
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  return Math.max(lo, Math.min(hi, Math.round(nextValue)));
}

/**
 * Slides a split pane across the full [0, max] range so the user can extend either
 * pane all the way to the edge for a full view, snapping cleanly to 0 or max near edges.
 */
export function clampEdgeSplit(
  nextValue: number,
  max: number,
  edgeSnapThreshold = 28,
): number {
  if (!Number.isFinite(nextValue) || !Number.isFinite(max) || max <= 0) return 0;
  const clamped = Math.max(0, Math.min(max, Math.round(nextValue)));
  if (clamped <= edgeSnapThreshold) return 0;
  if (max - clamped <= edgeSnapThreshold) return Math.round(max);
  return clamped;
}

/**
 * Returns clean, context-aware next-step suggestions for vibe coders based on the latest agent run.
 */
export function getSmartSuggestionsForRun(run?: AgentRun): AgentSmartSuggestion[] {
  if (run?.smartSuggestions && run.smartSuggestions.length > 0) {
    return run.smartSuggestions;
  }
  return [
    {
      id: "default-qa",
      label: "Guide me (Q&A)",
      prompt: "Ask me quick questions before building the next feature",
      kind: "qa",
      action: "trigger_qa",
    },
    {
      id: "default-inspect",
      label: "Inspect workspace",
      prompt: "List all files in this workspace and explain the current setup",
      kind: "browser",
    },
    {
      id: "default-terminal",
      label: "Run tests",
      prompt: "!npm test",
      kind: "terminal",
    },
    {
      id: "default-deploy",
      label: "Publish live",
      prompt: "Check build readiness and prepare deployment steps for this workspace",
      kind: "deploy",
    },
  ];
}

/* ============================================================================
 * AI Brain — Unified Workspace Tool Orchestration & Contextual Guided Q&A
 * ========================================================================== */

export interface BrainToolPlan {
  intent:
    | "guided_qa"
    | "crawl_url"
    | "connect_tool"
    | "restore_checkpoint"
    | "create_project"
    | "run_terminal"
    | "deploy_ship"
    | "security_scan"
    | "visual_edit"
    | "browser_check"
    | "build_feature";
  shouldOpenQuestionFlow?: ActiveQuestionFlow;
  crawlTargetUrl?: string;
  connectorMatch?: { id: string; name: string; currentlyConnected: boolean };
  checkpointTarget?: { id: string; label: string };
  newProjectSpec?: { name: string; template: IsolatedProjectTemplate };
  terminalCommand?: string;
  openShipTab?: ShipModalTab;
  toolSummaryNote: string;
}

/**
 * Generates a tailored, plain-English 2-3 step Guided Q&A flow so vibe coders
 * can click clear choices instead of writing complicated technical specs.
 */
export function buildQuestionFlowForPrompt(prompt: string): ActiveQuestionFlow {
  const clean = prompt.trim();
  const lower = clean.toLowerCase();

  if (
    lower.includes("landing") ||
    lower.includes("website") ||
    lower.includes("redesign") ||
    lower.includes("homepage")
  ) {
    return {
      id: `qflow-design-${Date.now()}`,
      title: "Quick questions before I design & build",
      currentIndex: 0,
      answers: {},
      questions: [
        {
          id: "q-look",
          question: "What vibe should the page feel like?",
          options: [
            {
              id: "opt-clean",
              label: "Clean & modern (Linear / Apple style)",
              description: "Bold typography, generous whitespace, high clarity",
              recommended: true,
            },
            {
              id: "opt-warm",
              label: "Warm editorial & friendly",
              description: "Approachable tone, soft surfaces, human storytelling",
            },
            {
              id: "opt-bold",
              label: "High-contrast product launch",
              description: "Dark canvas with crisp live product previews",
            },
          ],
          customPlaceholder: "Or describe a brand style you like…",
        },
        {
          id: "q-goal",
          question: "What is the #1 action visitors should take?",
          options: [
            {
              id: "opt-signup",
              label: "Start free / join waitlist",
              description: "Primary CTA button + quick email capture",
              recommended: true,
            },
            {
              id: "opt-demo",
              label: "Book a live demo",
              description: "Interactive preview + calendar booking flow",
            },
            {
              id: "opt-buy",
              label: "View pricing & subscribe",
              description: "Clear plans with instant checkout link",
            },
          ],
          customPlaceholder: "Or type your main visitor goal…",
        },
      ],
    };
  }

  if (
    lower.includes("app") ||
    lower.includes("dashboard") ||
    lower.includes("feature") ||
    lower.includes("build ") ||
    lower.includes("create ")
  ) {
    return {
      id: `qflow-build-${Date.now()}`,
      title: "Quick 2-step check so I build it right",
      currentIndex: 0,
      answers: {},
      questions: [
        {
          id: "q-priority",
          question: "What matters most for this first version?",
          options: [
            {
              id: "opt-simple",
              label: "Simple, clean & ready to demo fast",
              description: "Focus on core flow with zero cluttered controls",
              recommended: true,
            },
            {
              id: "opt-data",
              label: "Real saved data & user accounts",
              description: "Wire persistent storage and sign-in states",
            },
            {
              id: "opt-mobile",
              label: "Mobile-first experience",
              description: "Optimized for phone screens and one-hand taps",
            },
          ],
          customPlaceholder: "Or tell me your top priority…",
        },
        {
          id: "q-review",
          question: "How would you like to review my changes?",
          options: [
            {
              id: "opt-preview",
              label: "Show live preview + plain-English summary",
              description: "See the live screen right inside chat with 1-click undo",
              recommended: true,
            },
            {
              id: "opt-diff",
              label: "Let me approve every file patch first",
              description: "Pause with a side-by-side diff before applying",
            },
          ],
          customPlaceholder: "Or specify your review preference…",
        },
      ],
    };
  }

  return {
    ...INITIAL_QUESTION_FLOW,
    id: `qflow-guided-${Date.now()}`,
  };
}

/**
 * Pure AI Brain router that connects every workspace tool (Guided Q&A, Smart Crawler,
 * Connectors/MCP, Time-Travel Checkpoints, Isolated Projects, Terminal, Security Scan,
 * Visual Edits, Cloud Browser, and Publish/Ship) directly to natural-language prompts.
 */
export function orchestrateAgentBrain(
  prompt: string,
  mode: ExecutionMode,
  context: {
    connectors: ConnectorItem[];
    checkpoints: WorkspaceCheckpoint[];
    files: Record<string, WorkspaceFile>;
    activeProjectName: string;
  },
): BrainToolPlan {
  const clean = prompt.trim();
  const lower = clean.toLowerCase();

  // 1. Skip Q&A trigger when user is submitting answers from Q&A itself
  const isQaSubmission = lower.startsWith("apply guided spec choices:");

  // 2. Explicit Guided Q&A or open-ended "help me build / design something" prompt
  if (
    !isQaSubmission &&
    (lower.includes("ask me") ||
      lower.includes("q&a") ||
      lower.includes("guide me") ||
      (/^help me (build|design|create|plan)\b/i.test(clean) && clean.split(/\s+/).length <= 10))
  ) {
    return {
      intent: "guided_qa",
      shouldOpenQuestionFlow: buildQuestionFlowForPrompt(clean),
      toolSummaryNote: "Opened Guided Q&A so you can pick your preferences in 1 click.",
    };
  }

  // 3. Isolated Project Creation ("create a new project called X" / "start new workspace X")
  const projectMatch = clean.match(
    /(?:create|start|spin up|new)\s+(?:a\s+)?(?:new\s+)?(?:isolated\s+)?(?:project|workspace|app)\s+(?:called|named)?\s*["']?([a-zA-Z0-9][a-zA-Z0-9\s-]{1,32})["']?/i,
  );
  if (projectMatch && !isQaSubmission) {
    const rawName = projectMatch[1].trim().replace(/\s+(with|for|using|in)$/i, "");
    const template: IsolatedProjectTemplate = lower.includes("crawl") || lower.includes("spider")
      ? "crawler_bot"
      : lower.includes("api") || lower.includes("backend") || lower.includes("webhook")
        ? "api_service"
        : "web_app";
    return {
      intent: "create_project",
      newProjectSpec: { name: rawName, template },
      toolSummaryNote: `Created isolated workspace "${rawName}" and switched cleanly.`,
    };
  }

  // 4. Time-Travel Checkpoint Restore ("undo", "revert", "roll back", "restore v1")
  if (
    !isQaSubmission &&
    (/\b(undo|revert|roll\s*back|restore)\b/i.test(lower) &&
      (lower.includes("checkpoint") ||
        lower.includes("baseline") ||
        lower.includes("v1") ||
        lower.includes("last change") ||
        lower.includes("previous") ||
        clean.split(/\s+/).length <= 4))
  ) {
    const requestedV1 = lower.includes("v1") || lower.includes("baseline");
    const targetCp = requestedV1
      ? context.checkpoints[0]
      : context.checkpoints.length >= 2
        ? context.checkpoints[context.checkpoints.length - 2]
        : context.checkpoints[0];
    if (targetCp) {
      return {
        intent: "restore_checkpoint",
        checkpointTarget: { id: targetCp.id, label: targetCp.label },
        toolSummaryNote: `Restored ${context.activeProjectName} to checkpoint ${targetCp.label}.`,
      };
    }
  }

  // 5. Connectors & MCP Activation ("connect supabase", "enable github", "integrate stripe", "connect terminal mcp")
  if (
    !isQaSubmission &&
    /\b(connect|disconnect|enable|integrate|link|setup|set up|add mcp|connector)\b/i.test(lower)
  ) {
    const matchedConnector = context.connectors.find((c) => {
      const token = c.name.toLowerCase();
      if (lower.includes(token)) return true;
      if (token.includes("terminal") && /\b(terminal mcp|shell mcp)\b/i.test(lower)) return true;
      return false;
    });
    if (matchedConnector) {
      return {
        intent: "connect_tool",
        connectorMatch: {
          id: matchedConnector.id,
          name: matchedConnector.name,
          currentlyConnected: matchedConnector.connected,
        },
        toolSummaryNote: matchedConnector.connected
          ? `${matchedConnector.name} is already connected and ready for the agent.`
          : `Connected ${matchedConnector.name} directly from chat.`,
      };
    }
  }

  // 6. Smart Web Crawler ("/crawl <url>", "crawl docs.stripe.com", "scrape ...", "spider ...")
  if (
    lower.includes("/crawl") ||
    /\b(crawl|spider|scrape)\b/i.test(lower)
  ) {
    const urlMatch = clean.match(/(https?:\/\/[^\s]+|[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s]*)?)/i);
    const crawlTargetUrl = urlMatch
      ? urlMatch[1]
      : lower.includes("next")
        ? "https://nextjs.org/docs/app"
        : "https://docs.stripe.com/webhooks";
    return {
      intent: "crawl_url",
      crawlTargetUrl,
      toolSummaryNote: `Smart Spider crawled ${crawlTargetUrl} and saved clean Markdown into your workspace.`,
    };
  }

  // 7. Explicit Terminal Command Execution
  if (
    lower.includes("terminal") ||
    lower.includes("npm ") ||
    lower.includes("pnpm ") ||
    lower.includes("git status") ||
    lower.includes("production build") ||
    /\b(run|execute)\s+(build|tests?|lint)\b/i.test(lower)
  ) {
    const cmdMatch = clean.match(/\b(npm\s+run\s+\w+|npm\s+test|git\s+status|ls|help)\b/i);
    const terminalCommand = cmdMatch
      ? cmdMatch[1]
      : lower.includes("build")
        ? "npm run build"
        : "npm test";
    return {
      intent: "run_terminal",
      terminalCommand,
      toolSummaryNote: `Ran \`${terminalCommand}\` in the sandbox shell.`,
    };
  }

  // 8. Security Scan
  if (
    lower.includes("security") ||
    lower.includes("audit") ||
    lower.includes("rls") ||
    lower.includes("secret")
  ) {
    return {
      intent: "security_scan",
      toolSummaryNote: "Ran pre-launch security scan across secrets, auth, and webhook handlers.",
    };
  }

  // 9. Deploy / Publish / Push PR
  if (
    lower.includes("deploy") ||
    lower.includes("publish") ||
    lower.includes("ship") ||
    lower.includes("push pr") ||
    lower.includes("preview url")
  ) {
    return {
      intent: "deploy_ship",
      openShipTab: lower.includes("pr") || lower.includes("git") ? "git" : "deploy",
      toolSummaryNote: "Verified build and prepared 1-click live publish.",
    };
  }

  // 10. Visual Edit
  if (
    lower.includes("visual") ||
    lower.includes("style") ||
    lower.includes("color") ||
    lower.includes("header") ||
    lower.includes("polish") ||
    lower.includes("banner") ||
    lower.includes("mobile")
  ) {
    return {
      intent: "visual_edit",
      toolSummaryNote: "Applied visual updates and refreshed the live preview.",
    };
  }

  // 11. Cloud Browser Check
  if (lower.includes("browser") || lower.includes("console") || lower.includes("stripe")) {
    return {
      intent: "browser_check",
      toolSummaryNote: "Verified live page and console health in Cloud Browser.",
    };
  }

  return {
    intent: "build_feature",
    toolSummaryNote:
      mode === "plan"
        ? "Drafted step-by-step plan for your review."
        : "Updated workspace and refreshed live preview.",
  };
}

/**
 * Seeded conversation threads grouped cleanly by project for the left Conversations sidebar.
 */
export function createInitialConversations(): ConversationThread[] {
  return [
    {
      id: "conv-invoice-email-fix",
      projectId: "proj-invoice-guard",
      title: "Fix Customer Email Receipt Crash",
      updatedLabel: "1h",
      runs: INITIAL_AGENT_RUNS,
    },
    {
      id: "conv-webhook-idempotency",
      projectId: "proj-invoice-guard",
      title: "Webhook Retry Idempotency Guard",
      updatedLabel: "4h",
      runs: [
        buildSimulatedRun(
          "Add X-Idempotency-Key header for batch invoice retries and verify billing tests",
          "build",
          "Vinsin Pro",
        ),
      ].map((r) => ({
        ...r,
        id: "run-seed-webhook",
        status: "completed" as const,
        startedAt: "10:15",
        steps: r.steps.map((s) => ({ ...s, status: "done" as const })),
      })),
    },
    {
      id: "conv-security-audit",
      projectId: "proj-invoice-guard",
      title: "Pre-Launch Billing Security Audit",
      updatedLabel: "1d",
      unread: true,
      runs: [
        buildSimulatedRun(
          "Run a pre-launch security scan on auth, API keys, and webhook handling",
          "build",
          "Vinsin Max",
        ),
      ].map((r) => ({
        ...r,
        id: "run-seed-sec",
        status: "completed" as const,
        startedAt: "Yesterday",
        steps: r.steps.map((s) => ({ ...s, status: "done" as const })),
      })),
    },
    {
      id: "conv-mobile-checkout",
      projectId: "proj-invoice-guard",
      title: "Mobile Billing Responsive Polish",
      updatedLabel: "3d",
      runs: [
        buildSimulatedRun(
          "Visually polish the billing header spacing and mobile layout",
          "build",
          "Vinsin Pro",
        ),
      ].map((r) => ({
        ...r,
        id: "run-seed-mobile",
        status: "completed" as const,
        startedAt: "3d ago",
        steps: r.steps.map((s) => ({ ...s, status: "done" as const })),
      })),
    },
    {
      id: "conv-stripe-dunning",
      projectId: "proj-invoice-guard",
      title: "Stripe Dunning Recovery Queue",
      updatedLabel: "5d",
      runs: [
        buildSimulatedRun(
          "Verify Stripe webhook docs and dunning retry flow in the browser",
          "build",
          "Vinsin Pro",
        ),
      ].map((r) => ({
        ...r,
        id: "run-seed-dunning",
        status: "completed" as const,
        startedAt: "5d ago",
        steps: r.steps.map((s) => ({ ...s, status: "done" as const })),
      })),
    },
    {
      id: "conv-pricing-spider",
      projectId: "proj-pricing-intel",
      title: "Competitor Pricing Crawl Pipeline",
      updatedLabel: "2h",
      runs: [
        buildSimulatedRun(
          "Crawl competitor pricing tables and export clean Markdown comparison",
          "build",
          "Vinsin Pro",
        ),
      ].map((r) => ({
        ...r,
        id: "run-seed-pricing",
        status: "completed" as const,
        startedAt: "12:04",
        steps: r.steps.map((s) => ({ ...s, status: "done" as const })),
      })),
    },
    {
      id: "conv-rate-limiter",
      projectId: "proj-rate-limiter",
      title: "Sliding Window Token Bucket",
      updatedLabel: "2d",
      runs: [
        buildSimulatedRun(
          "Review rate limiter burst thresholds and run unit tests",
          "build",
          "Vinsin Max",
        ),
      ].map((r) => ({
        ...r,
        id: "run-seed-ratelimit",
        status: "completed" as const,
        startedAt: "2d ago",
        steps: r.steps.map((s) => ({ ...s, status: "done" as const })),
      })),
    },
    {
      id: "conv-release-brief",
      projectId: "proj-release-brief",
      title: "Q4 Release Changelog Summary",
      updatedLabel: "4d",
      runs: [
        buildSimulatedRun(
          "Draft release changelog brief and prepare live preview",
          "build",
          "Vinsin Pro",
        ),
      ].map((r) => ({
        ...r,
        id: "run-seed-release",
        status: "completed" as const,
        startedAt: "4d ago",
        steps: r.steps.map((s) => ({ ...s, status: "done" as const })),
      })),
    },
  ];
}

export function createNewConversation(projectId: string): ConversationThread {
  return {
    id: `conv-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    projectId,
    title: "New Conversation",
    updatedLabel: "now",
    runs: [],
  };
}

export function deriveConversationTitle(prompt: string): string {
  const cleaned = prompt
    .replace(/https?:\/\/\S+/g, "URL")
    .replace(/[`*_#]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "New Conversation";
  const words = cleaned.split(" ").slice(0, 6).join(" ");
  const capped = words.length > 42 ? `${words.slice(0, 41).trimEnd()}…` : words;
  return capped.charAt(0).toUpperCase() + capped.slice(1);
}

export interface WorkspaceSlideResult {
  shouldClose: boolean;
  fullStage: boolean;
  widthPx: number;
  ratioPct: number;
}

/**
 * Resolves right-hand Workspace pane width when the user drags its vertical slide bar.
 * - Dragging past `closeThresholdPx` toward the right edge automatically closes the Workspace pane
 *   so clicking the Workspace button again reopens it cleanly.
 * - Dragging past `chatCollapseThresholdPx` toward the left edge snaps cleanly to full Workspace view.
 * - Between thresholds, returns exact pixel & percentage values so chat prose reflows fluidly.
 */
export function resolveWorkspaceSlide(
  nextWorkspacePx: number,
  containerWidth: number,
  options?: {
    closeThresholdPx?: number;
    chatCollapseThresholdPx?: number;
  },
): WorkspaceSlideResult {
  const closeThreshold = options?.closeThresholdPx ?? 96;
  const chatCollapseThreshold = options?.chatCollapseThresholdPx ?? 110;
  if (!Number.isFinite(nextWorkspacePx) || !Number.isFinite(containerWidth) || containerWidth <= 0) {
    return { shouldClose: true, fullStage: false, widthPx: 0, ratioPct: 0 };
  }
  if (nextWorkspacePx <= closeThreshold) {
    return { shouldClose: true, fullStage: false, widthPx: 0, ratioPct: 0 };
  }
  if (containerWidth - nextWorkspacePx <= chatCollapseThreshold) {
    return {
      shouldClose: false,
      fullStage: true,
      widthPx: Math.round(containerWidth),
      ratioPct: 100,
    };
  }
  const clampedPx = Math.round(
    Math.max(closeThreshold + 1, Math.min(containerWidth - chatCollapseThreshold - 1, nextWorkspacePx)),
  );
  const ratioPct = Math.round((clampedPx / containerWidth) * 1000) / 10;
  return {
    shouldClose: false,
    fullStage: false,
    widthPx: clampedPx,
    ratioPct,
  };
}

/**
 * Resolves left Conversations sidebar drag-to-close behavior.
 * Sliding below `closeThresholdPx` closes the sidebar cleanly; clicking the toggle reopens it.
 */
export function resolveLeftSidebarSlide(
  nextSidebarPx: number,
  options?: {
    closeThresholdPx?: number;
    minOpenPx?: number;
    maxOpenPx?: number;
  },
): { shouldClose: boolean; widthPx: number } {
  const closeThreshold = options?.closeThresholdPx ?? 96;
  const minOpen = options?.minOpenPx ?? 200;
  const maxOpen = options?.maxOpenPx ?? 380;
  if (!Number.isFinite(nextSidebarPx) || nextSidebarPx <= closeThreshold) {
    return { shouldClose: true, widthPx: 0 };
  }
  return {
    shouldClose: false,
    widthPx: Math.round(Math.max(minOpen, Math.min(maxOpen, nextSidebarPx))),
  };
}

// ---------------------------------------------------------------------------
// Cloud Sandbox, Project Folder & Conversation Folder Architecture
// Combines Claude-grade structured conversation persistence with Manus-grade
// isolated cloud computer sandboxes and namespace separation.
// ---------------------------------------------------------------------------

export type SandboxRuntimeStatus = "running" | "warm" | "stopped";

export interface SandboxEnvironment {
  id: string;
  projectId: string;
  projectName: string;
  folderSlug: string;
  runtimeLabel: string;
  osLabel: string;
  status: SandboxRuntimeStatus;
  cpuSpec: string;
  previewPort: number | null;
  diskUsedMb: number;
  diskQuotaMb: number;
  uptimeLabel: string;
  fileCount: number;
  conversationCount: number;
}

export interface ConversationFolderFile {
  name: string;
  relativePath: string;
  kind: "transcript" | "plan" | "diff" | "artifact" | "upload";
  sizeLabel: string;
  updatedLabel: string;
  previewContent: string;
}

export interface ConversationFolderManifest {
  conversationId: string;
  conversationTitle: string;
  folderSlug: string;
  projectSlug: string;
  fullPathSegments: string[];
  files: ConversationFolderFile[];
}

export interface SandboxNamespaceOverview {
  sandbox: SandboxEnvironment;
  projectFolderSegments: string[];
  conversationFolder: ConversationFolderManifest | null;
  totalProjectFiles: number;
  totalConversations: number;
  totalArtifacts: number;
}

export function slugifyConversationFolder(title: string, id: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 34);
  const suffix = id.replace(/[^a-z0-9]/gi, "").slice(-4).toLowerCase() || "01";
  return base ? `${base}-${suffix}` : `thread-${suffix}`;
}

export function buildProjectSandboxInfo(
  project: PrototypeProject,
  fileCount: number,
  conversationCount: number,
  statusOverride?: SandboxRuntimeStatus,
): SandboxEnvironment {
  const isPython = project.slug.includes("pricing") || project.slug.includes("crawl");
  const isEdge = project.slug.includes("rate-limiter") || project.slug.includes("api");
  const isDocs = project.slug.includes("release") || project.slug.includes("spec");

  const runtimeLabel = isPython
    ? "Python 3.12 · Headless Runtime"
    : isEdge
      ? "Node 22 · Edge Runtime"
      : isDocs
        ? "Node 22 · Docs Engine"
        : "Node 22 · Next.js 16";

  const defaultStatus: SandboxRuntimeStatus =
    project.status === "active" ? "running" : "warm";

  const previewPort = isDocs ? null : 4100;
  const diskUsedMb = Math.max(1, Math.round(fileCount * 0.25 + conversationCount * 0.1));

  return {
    id: `ws-${project.slug}`,
    projectId: project.id,
    projectName: project.name,
    folderSlug: project.slug,
    runtimeLabel: "Vinsin Cloud Runtime",
    osLabel: "Isolated Linux Workspace",
    status: statusOverride ?? defaultStatus,
    cpuSpec: `/workspace/${project.slug}`,
    previewPort,
    diskUsedMb,
    diskQuotaMb: 2048,
    uptimeLabel: (statusOverride ?? defaultStatus) === "running" ? "Active" : "Standby",
    fileCount,
    conversationCount,
  };
}

export function buildConversationFolderManifest(
  projectSlug: string,
  conv: ConversationThread,
): ConversationFolderManifest {
  const folderSlug = slugifyConversationFolder(conv.title, conv.id);
  const files: ConversationFolderFile[] = [
    {
      name: "transcript.jsonl",
      relativePath: `conversations/${folderSlug}/transcript.jsonl`,
      kind: "transcript",
      sizeLabel: `${Math.max(2, conv.runs.length * 4)} KB`,
      updatedLabel: conv.updatedLabel,
      previewContent: JSON.stringify(
        {
          conversationId: conv.id,
          project: projectSlug,
          title: conv.title,
          turns: conv.runs.length,
          resumable: true,
        },
        null,
        2,
      ),
    },
    {
      name: "plan.md",
      relativePath: `conversations/${folderSlug}/plan.md`,
      kind: "plan",
      sizeLabel: "2 KB",
      updatedLabel: conv.updatedLabel,
      previewContent: `# ${conv.title}\n\n- Sandbox: ${projectSlug}\n- Recorded turns: ${conv.runs.length}\n- Scope: Isolated conversation folder with promoted patches synced to /workspace.\n`,
    },
  ];

  conv.runs.forEach((run, idx) => {
    if (run.diffSuggestions && run.diffSuggestions.length > 0) {
      files.push({
        name: `turn-${idx + 1}.patch`,
        relativePath: `conversations/${folderSlug}/diffs/turn-${idx + 1}.patch`,
        kind: "diff",
        sizeLabel: `${run.diffSuggestions.length * 2} KB`,
        updatedLabel: run.startedAt,
        previewContent: run.diffSuggestions
          .map(
            (d) =>
              `--- a/${d.filePath}\n+++ b/${d.filePath}\n# ${d.title}\n` +
              d.previewLines
                .map((l) => `${l.type === "add" ? "+" : l.type === "del" ? "-" : " "} ${l.content}`)
                .join("\n"),
          )
          .join("\n\n"),
      });
    }
    if (run.deliverables && run.deliverables.length > 0) {
      files.push({
        name: `deliverables-${idx + 1}.json`,
        relativePath: `conversations/${folderSlug}/artifacts/deliverables-${idx + 1}.json`,
        kind: "artifact",
        sizeLabel: "1 KB",
        updatedLabel: run.startedAt,
        previewContent: JSON.stringify(run.deliverables, null, 2),
      });
    }
  });

  return {
    conversationId: conv.id,
    conversationTitle: conv.title,
    folderSlug,
    projectSlug,
    fullPathSegments: [projectSlug, "conversations", folderSlug],
    files,
  };
}

export function buildSandboxNamespaceOverview(
  project: PrototypeProject,
  files: Record<string, WorkspaceFile>,
  conversations: ConversationThread[],
  activeConversationId: string,
  statusOverride?: SandboxRuntimeStatus,
): SandboxNamespaceOverview {
  const projectConvs = conversations.filter((c) => c.projectId === project.id);
  const activeConv =
    projectConvs.find((c) => c.id === activeConversationId) ?? projectConvs[0] ?? null;
  const fileCount = Object.keys(files).length;
  const sandbox = buildProjectSandboxInfo(
    project,
    fileCount,
    projectConvs.length,
    statusOverride,
  );
  const conversationFolder = activeConv
    ? buildConversationFolderManifest(project.slug, activeConv)
    : null;
  const totalArtifacts = projectConvs.reduce(
    (sum, c) =>
      sum + c.runs.reduce((inner, r) => inner + (r.deliverables?.length ?? 0), 0),
    0,
  );

  return {
    sandbox,
    projectFolderSegments: [project.slug, "workspace"],
    conversationFolder,
    totalProjectFiles: fileCount,
    totalConversations: projectConvs.length,
    totalArtifacts,
  };
}





