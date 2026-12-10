export type ModelTier = "auto" | "gyra-pro" | "gyra-max" | "arena-dual";
export type StreamSpeed = 1 | 2 | "instant";
export type WorkspaceTab =
  | "preview"
  | "code"
  | "diff"
  | "terminal"
  | "browser"
  | "board"
  | "schema"
  | "arena";

export type ViewportMode = "desktop" | "tablet" | "mobile";
export type DemoDifficulty = "Core" | "Pro" | "Flagship";

export interface VirtualFile {
  path: string;
  language: "tsx" | "ts" | "sql" | "css" | "json" | "md";
  content: string;
  isBinary?: boolean;
  byteSize?: number;
  mediaKind?: "image" | "video" | "audio" | "pdf";
  activeLine?: number;
  isStreaming?: boolean;
  modified?: boolean;
  additions?: number;
  deletions?: number;
}

export interface DiffReviewComment {
  author: string;
  severity: "info" | "warn" | "pass";
  body: string;
}

export interface DiffHunkLine {
  type: "context" | "add" | "del";
  oldLine?: number;
  newLine?: number;
  content: string;
  reviewComment?: DiffReviewComment;
}

export interface DiffFile {
  path: string;
  language: string;
  status: "added" | "modified" | "deleted";
  additions: number;
  deletions: number;
  scope: "last-turn" | "branch";
  lines: DiffHunkLine[];
}

export interface TerminalLine {
  id: string;
  text: string;
  kind: "cmd" | "info" | "success" | "warn" | "error" | "dim";
  timestamp: string;
  link?: {
    file: string;
    line: number;
    col: number;
  };
}

/* ============================================================
   Generative UI Block Union
   ============================================================ */

export interface PlanTaskItem {
  id: string;
  title: string;
  detail: string;
  enabled: boolean;
  status: "pending" | "running" | "done";
  estimateSec: number;
}

export interface PlanCardBlock {
  id: string;
  type: "plan_card";
  title: string;
  summary: string;
  stack: string[];
  estimatedCredits: number;
  gateId: string;
  gateStatus: "waiting" | "approved" | "building" | "completed";
  tasks: PlanTaskItem[];
}

export interface ToolTimelineStep {
  id: string;
  tool: string;
  target: string;
  status: "running" | "done" | "error";
  durationMs?: number;
  detail?: string;
}

export interface ToolTimelineBlock {
  id: string;
  type: "tool_timeline";
  title: string;
  steps: ToolTimelineStep[];
}

export interface InlineDiffBlock {
  id: string;
  type: "inline_diff";
  filePath: string;
  summary: string;
  additions: number;
  deletions: number;
  lines: Array<{ type: "context" | "add" | "del"; content: string; lineNum: number }>;
}

export interface DataTableRow {
  id: string;
  company: string;
  plan: "Enterprise" | "Scale" | "Growth";
  mrr: number;
  seats: number;
  status: "Active" | "Trial" | "At Risk" | "Expanded";
  signupDate: string;
  region: string;
}

export interface DataTableBlock {
  id: string;
  type: "data_table";
  title: string;
  subtitle: string;
  rows: DataTableRow[];
}

export interface ChartPoint {
  month: string;
  mrr: number;
  churn: number;
  nrr: number;
}

export interface LiveChartBlock {
  id: string;
  type: "live_chart";
  title: string;
  subtitle: string;
  data: ChartPoint[];
}

export interface ArenaVoteBlock {
  id: string;
  type: "arena_vote";
  status: "streaming" | "ready" | "voted";
  winner?: "A" | "B";
  modelAName: string;
  modelBName: string;
  eloDeltaA: string;
  eloDeltaB: string;
}

export interface QaCheckItem {
  id: string;
  name: string;
  status: "pending" | "running" | "failed" | "passed";
  detail: string;
  durationMs?: number;
}

export interface QaVerificationBlock {
  id: string;
  type: "qa_verification";
  title: string;
  checks: QaCheckItem[];
  overallStatus: "running" | "failed" | "healing" | "passed";
}

export interface ApprovalGateBlock {
  id: string;
  type: "approval_gate";
  gateId: string;
  title: string;
  severity: "destructive" | "high";
  description: string;
  impactSummary: string[];
  sqlPreview: Array<{ type: "context" | "add" | "del"; content: string }>;
  decision: "pending" | "approved" | "revision";
  revisionNote?: string;
}

export interface PrStatusBlock {
  id: string;
  type: "pr_status";
  prNumber: number;
  repo: string;
  title: string;
  branch: string;
  baseBranch: string;
  filesChanged: number;
  additions: number;
  deletions: number;
  checks: Array<{ name: string; status: "passed" | "running" | "failed"; duration: string }>;
}

export interface CheckpointItem {
  id: string;
  code: string;
  label: string;
  frameIndex: number;
  status: "healthy" | "broken" | "restored";
  timestamp: string;
  summary: string;
  dbStateVersion: string;
}

export interface CheckpointPillsBlock {
  id: string;
  type: "checkpoint_pills";
  title: string;
  activeCheckpointId: string;
  includeDbState: boolean;
  checkpoints: CheckpointItem[];
}

export interface McpToolCardBlock {
  id: string;
  type: "mcp_tool_card";
  provider: "linear" | "neon" | "github" | "vercel";
  action: string;
  status: "running" | "done" | "error";
  latencyMs: number;
  inputJson: Record<string, unknown>;
  outputJson: Record<string, unknown>;
}

export interface GenerativeFormBlock {
  id: string;
  type: "generative_form";
  gateId: string;
  title: string;
  description: string;
  submitted: boolean;
  values: {
    environment: "production" | "staging" | "preview";
    webhookSecret: string;
    region: "iad1" | "sfo1" | "fra1" | "sin1";
    enableEdgeCache: boolean;
  };
}

export interface DeployCardBlock {
  id: string;
  type: "deploy_card";
  url: string;
  environment: string;
  region: string;
  commitSha: string;
  buildTimeSec: number;
  status: "live";
}

export interface QuestionOption {
  id: string;
  label: string;
  description?: string;
}

export interface AgentQuestionItem {
  id: string;
  question: string;
  options: QuestionOption[];
  customPlaceholder?: string;
}

export interface ActiveQuestionFlow {
  id: string;
  gateId?: string;
  currentIndex: number;
  questions: AgentQuestionItem[];
  answers: Record<string, string>;
}

export interface InlinePreviewBlock {
  id: string;
  type: "inline_preview";
  title: string;
  badge: string;
  previewKind: WorkspaceSnapshot["previewKind"];
  serverLabel: string;
  port: number;
  serverCommand: string;
  serverOutput: string;
  entryFile: string;
}

export interface InlineArenaBlock {
  id: string;
  type: "inline_arena";
  title: string;
}

export interface VpsEnvVar {
  id: string;
  key: string;
  value: string;
}

export interface WorkspaceArtifact {
  id: string;
  title: string;
  kind: "plan" | "audit" | "walkthrough";
  content: string;
  updatedAt: string;
}

export type ExperienceMode = "simple" | "pro";

export interface ChatSessionRecord {
  id: string;
  projectId: string | null; // null = standalone conversation
  title: string;
  updatedAt: string;
  pinned?: boolean;
  archived?: boolean;
  hasUnread?: boolean;
  snapshot?: WorkspaceSnapshot;
}

export interface VpsProjectSummary {
  id: string;
  name: string;
  slug: string;
  rootPath: string;
  port: number;
  status: "running" | "idle" | "deployed";
  demoId?: string;
  deployUrl?: string;
  updatedAt: string;
  envVars?: VpsEnvVar[];
  snapshot?: WorkspaceSnapshot;
}
export interface StatusNoteBlock {
  id: string;
  type: "status_note";
  text: string;
  tone?: "default" | "accent" | "success" | "warn" | "error";
}

export type GenUiBlock =
  | StatusNoteBlock
  | InlinePreviewBlock
  | InlineArenaBlock
  | PlanCardBlock
  | ToolTimelineBlock
  | InlineDiffBlock
  | DataTableBlock
  | LiveChartBlock
  | ArenaVoteBlock
  | QaVerificationBlock
  | ApprovalGateBlock
  | PrStatusBlock
  | CheckpointPillsBlock
  | McpToolCardBlock
  | GenerativeFormBlock
  | DeployCardBlock;

export interface ContextTag {
  id: string;
  kind: "slash" | "file" | "context";
  label: string;
  detail?: string;
}

export interface LiveChecklistStep {
  id: string;
  title: string;
  status: "pending" | "in_progress" | "done";
}

export interface ThoughtTrace {
  text: string;
  durationSec: number;
  isStreaming: boolean;
  label?: string;
}

export type ActivityItemKind =
  | "thought"
  | "file_edit"
  | "file_create"
  | "file_read"
  | "explore"
  | "package_install"
  | "command"
  | "search"
  | "browser"
  | "error";

export interface ActivityItem {
  id: string;
  kind: ActivityItemKind;
  label: string;
  filePath?: string;
  lineRange?: string;
  additions?: number;
  deletions?: number;
  durationSec?: number;
  thoughtText?: string;
  codePreview?: string;
  subItems?: Array<{ id: string; label: string; filePath?: string; lineRange?: string }>;
  command?: string;
  output?: string;
  exitCode?: number;
  status?: "running" | "done" | "error";
  detail?: string;
  defaultExpanded?: boolean;
}

export interface ActivitySubGroup {
  id: string;
  summary: string;
  items: ActivityItem[];
  defaultExpanded?: boolean;
}

export interface ChangedFilesSummary {
  filesCount: number;
  additions: number;
  deletions: number;
}

export interface WorkedGroup {
  id: string;
  durationSec: number;
  isRunning: boolean;
  stepsCompleted?: number;
  stepsTotal?: number;
  checklist?: LiveChecklistStep[];
  changedSummary?: ChangedFilesSummary;
  subGroups: ActivitySubGroup[];
  defaultExpanded?: boolean;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  timestamp: string;
  text?: string;
  tags?: ContextTag[];
  thought?: ThoughtTrace;
  worked?: WorkedGroup;
  blocks?: GenUiBlock[];
  modelLabel?: string;
  isStreaming?: boolean;
}

/* ============================================================
   Specialized Workspace States
   ============================================================ */

export interface ArenaSideActivity {
  id: string;
  kind: "explore" | "file_create" | "command" | "thought";
  label: string;
  status: "running" | "done";
  detail?: string;
}

export interface ArenaSideState {
  id: "A" | "B";
  blindLabel: string;
  revealedName: string;
  elo: number;
  eloDelta: string;
  folderPrefix: "option-a" | "option-b";
  filePath: string;
  code: string;
  buildLog: string;
  activities: ArenaSideActivity[];
  worked?: WorkedGroup;
  phase: "queued" | "coding" | "building" | "ready";
  tokPerSec: number;
  ttftMs: number;
  progress: number;
  viewMode: "preview" | "code" | "activity";
  isStreaming: boolean;
  previewReady: boolean;
}

export interface ArenaState {
  sideA: ArenaSideState;
  sideB: ArenaSideState;
  votedWinner: "A" | "B" | null;
  mergedToWorkspace: boolean;
}

export interface BrowserNetworkReq {
  id: string;
  method: "GET" | "POST";
  url: string;
  status: number;
  durationMs: number;
  payload?: string;
}

export interface BrowserConsoleLog {
  id: string;
  level: "info" | "warn" | "error" | "success";
  message: string;
  source: string;
  timestamp: string;
}

export interface BrowserState {
  url: string;
  cursor: {
    x: number;
    y: number;
    visible: boolean;
    clicking: boolean;
    label: string;
  };
  emailValue: string;
  couponValue: string;
  quantity: number;
  checkoutPhase: "idle" | "submitting" | "error_500" | "fixing" | "fixed_success";
  devToolsOpen: boolean;
  devToolsTab: "console" | "network";
  consoleLogs: BrowserConsoleLog[];
  networkRequests: BrowserNetworkReq[];
  fixedVersion: boolean;
}

export type KanbanColumn = "queued" | "running" | "review" | "merged";

export interface KanbanAgentTask {
  id: string;
  title: string;
  agentName: string;
  branch: string;
  column: KanbanColumn;
  progress: number;
  filesChanged: number;
  additions: number;
  deletions: number;
  logs: string[];
  diffSummary: Array<{ file: string; add: number; del: number; snippet: string }>;
}

export interface KanbanState {
  tasks: KanbanAgentTask[];
  selectedTaskId: string | null;
}

export interface SchemaColumn {
  name: string;
  type: string;
  pk?: boolean;
  fk?: { table: string; column: string };
  nullable?: boolean;
  indexed?: boolean;
}

export interface SchemaTable {
  id: string;
  name: string;
  rowCount: string;
  x: number;
  y: number;
  columns: SchemaColumn[];
  ddl: string;
}

export interface SchemaState {
  tables: SchemaTable[];
  selectedTableId: string;
}

export interface CanvasElementStyle {
  heroGlass: boolean;
  annualBilling: boolean;
  tightSpacing: boolean;
  accentTone: "sky" | "emerald" | "zinc";
  ctaLabel: string;
  headlineText: string;
  navbarCompact: boolean;
}

export interface WorkspaceSnapshot {
  messages: ChatMessage[];
  files: Record<string, VirtualFile>;
  activeFilePath: string | null;
  diffs: DiffFile[];
  terminalLines: TerminalLine[];
  activeTab: WorkspaceTab;
  availableTabs: WorkspaceTab[];
  previewKind:
    | "none"
    | "saas_dashboard"
    | "arena_merged"
    | "analytics_summary"
    | "checkout_app"
    | "multi_agent_app"
    | "pr_migration"
    | "design_canvas"
    | "checkpoint_app"
    | "diagnostics_app"
    | "mcp_deploy_app";
  previewStage: number;
  previewMeta: Record<string, unknown>;
  arenaState?: ArenaState;
  browserState?: BrowserState;
  kanbanState?: KanbanState;
  schemaState?: SchemaState;
  canvasState?: CanvasElementStyle;
  checkpoints?: CheckpointItem[];
  activeCheckpointId?: string;
  liveSteps?: LiveChecklistStep[];
  artifacts?: WorkspaceArtifact[];
  activeArtifactId?: string | null;
}

export interface ReplayFrame {
  id: string;
  index: number;
  label: string;
  timestampMs: number;
  checkpointId?: string;
  snapshot: WorkspaceSnapshot;
}

export interface DemoMeta {
  id: string;
  number: number;
  title: string;
  shortTitle: string;
  subtitle: string;
  prompt: string;
  badge: DemoDifficulty;
  styleReference: string;
  iconName:
    | "Layers"
    | "Swords"
    | "Database"
    | "Globe"
    | "Kanban"
    | "GitPullRequest"
    | "MousePointerClick"
    | "History"
    | "Terminal"
    | "Plug";
  defaultTab: WorkspaceTab;
}
