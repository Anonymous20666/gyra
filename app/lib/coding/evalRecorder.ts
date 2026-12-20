import fs from "node:fs";
import path from "node:path";
import type { CapabilityAvailability, PlatformCapabilityManifest } from "./capabilityRegistry";
import type { TaskUsageSnapshot } from "./usageBudget";
import type { VerificationLoopSnapshot } from "./verificationLoop";
import { VPS_WORKSPACES_ROOT } from "./vpsFs";

const EVAL_STORAGE_FILE = path.join(VPS_WORKSPACES_ROOT, ".gyra-eval", "runs.json");
const MAX_STORED_RUNS = 120;

export type FailureCategory =
  | "model_limitation"
  | "poor_reasoning_or_planning"
  | "missing_tool"
  | "incorrect_tool_selection"
  | "tool_connection_failure"
  | "tool_execution_failure"
  | "context_loss"
  | "streaming_failure"
  | "rendering_failure"
  | "workspace_problem"
  | "project_architecture_problem"
  | "security_restriction"
  | "external_dependency_failure"
  | "user_interaction_problem";

export interface EvalToolEvent {
  toolName: string;
  projectSlug: string;
  startedAtOffsetMs: number;
  durationMs: number;
  ok: boolean;
  argsMeta: Record<string, unknown>;
  outputSummary: string;
}

export interface EvalCapabilityCoverageRow {
  capability: string;
  category: string;
  available: CapabilityAvailability;
  invoked: boolean;
  verified: boolean;
  result: "verified" | "failed" | "untested" | "unavailable";
  evidence: string;
}

export interface AgentEvaluationRecord {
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
  driver: string;
  mode: string;
  autonomy: string;
  intent: string;
  availableCapabilities: Array<{ id: string; category: string; availability: CapabilityAvailability }>;
  plannedStages: string[];
  toolsSelected: string[];
  toolsInvoked: EvalToolEvent[];
  filesChanged: Array<{ projectSlug: string; path: string; additions: number; deletions: number }>;
  commandsExecuted: Array<{ projectSlug: string; command: string; exitCode: number; durationMs: number }>;
  testsRun: Array<{ projectSlug: string; runner: string; command: string; passed: boolean; exitCode: number; durationMs: number }>;
  previewsStarted: Array<{ projectSlug: string; port: number | null; ready: boolean; httpStatus: number | null; proxyPath: string }>;
  genUiRendered: Array<{ kind: string; title: string }>;
  retryAttempts: number;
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
  errors: Array<{
    message: string;
    category: FailureCategory;
    toolName?: string;
  }>;
  capabilityCoverage: EvalCapabilityCoverageRow[];
  finalStatus: "completed" | "failed" | "cancelled" | "waiting_approval";
  finalDeliveryExcerpt: string;
  remainingFailures: string[];
  usage?: TaskUsageSnapshot;
  verification?: VerificationLoopSnapshot;
}

export function scrubSecretsFromTelemetry(raw: string): string {
  if (!raw) return "";
  return raw
    .replace(/\b(xpl_[a-zA-Z0-9_]+|gyra_[a-zA-Z0-9_]+|sk-[a-zA-Z0-9_-]{12,}|ghp_[a-zA-Z0-9]{12,}|gsk_[a-zA-Z0-9]{12,})\b/g, "[REDACTED_KEY]")
    .replace(/\b\d{8,11}:[A-Za-z0-9_-]{30,40}\b/g, "[REDACTED_BOT_TOKEN]")
    .replace(/(Authorization:\s*Bearer\s+)[^\s"']+/gi, "$1[REDACTED]")
    .replace(/((?:TOKEN|SECRET|PASSWORD|API_KEY)\s*=\s*)[^\s"'\n]+/gi, "$1[REDACTED]")
    .replace(/\/srv\/workspaces/g, "/workspace");
}

export function classifyExecutionFailure(message: string, toolName?: string): FailureCategory {
  const m = message.toLowerCase();
  if (m.includes("workspace isolation boundary") || m.includes("path traversal") || m.includes("blocked command") || m.includes("read-only")) {
    return "security_restriction";
  }
  if (m.includes("denied") || m.includes("not approved") || m.includes("stopped by user") || m.includes("cancelled")) {
    return "user_interaction_problem";
  }
  if (m.includes("unknown tool")) {
    return "missing_tool";
  }
  if (m.includes("unavailable in") || m.includes("disabled in plan")) {
    return "incorrect_tool_selection";
  }
  if (toolName === "render_genui" || m.includes("genui schema validation")) {
    return "rendering_failure";
  }
  if (m.includes("browser daemon is offline") || m.includes("econnrefused") || m.includes("navigation failed")) {
    return "tool_connection_failure";
  }
  if (m.includes("npm err") || m.includes("enotfound") || m.includes("registry.npmjs") || m.includes("pip")) {
    return "external_dependency_failure";
  }
  if (m.includes("quota") || m.includes("rate_limit") || m.includes("429") || m.includes("503") || m.includes("max_tokens")) {
    return "model_limitation";
  }
  if (m.includes("stream") || m.includes("socket") || m.includes("interrupted")) {
    return "streaming_failure";
  }
  if (m.includes("exact target snippet was not found") || m.includes("json syntax error")) {
    return "poor_reasoning_or_planning";
  }
  if (m.includes("file not found") || m.includes("enoent") || m.includes("invalid file path")) {
    return "workspace_problem";
  }
  if (m.includes("syntax error") || m.includes("server process exited early") || m.includes("did not bind port")) {
    return "project_architecture_problem";
  }
  if (toolName) {
    return "tool_execution_failure";
  }
  return "model_limitation";
}

export function readStoredEvaluationRuns(): AgentEvaluationRecord[] {
  try {
    if (!fs.existsSync(EVAL_STORAGE_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(EVAL_STORAGE_FILE, "utf8")) as AgentEvaluationRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function appendEvaluationRun(record: AgentEvaluationRecord): void {
  try {
    fs.mkdirSync(path.dirname(EVAL_STORAGE_FILE), { recursive: true });
    const existing = readStoredEvaluationRuns();
    const next = [record, ...existing.filter((r) => r.id !== record.id)].slice(0, MAX_STORED_RUNS);
    fs.writeFileSync(EVAL_STORAGE_FILE, JSON.stringify(next, null, 2), { mode: 0o600 });
  } catch {
    // never crash live SSE stream on telemetry write error
  }
}

export function computeAggregatedCapabilityMatrix(
  runs: AgentEvaluationRecord[],
  latestManifest?: PlatformCapabilityManifest,
): EvalCapabilityCoverageRow[] {
  const capMap = new Map<string, EvalCapabilityCoverageRow>();

  if (latestManifest) {
    for (const c of latestManifest.capabilities) {
      capMap.set(c.name, {
        capability: c.name,
        category: c.category,
        available: c.availability,
        invoked: false,
        verified: false,
        result: c.availability === "unavailable" ? "unavailable" : "untested",
        evidence:
          c.availability === "unavailable"
            ? c.unavailableReason || "Unavailable in current environment"
            : "Not yet invoked in recorded runs",
      });
    }
  }

  // Fold in evidence chronologically (oldest -> newest so latest verification wins, while preserving verified status)
  for (const run of [...runs].reverse()) {
    for (const row of run.capabilityCoverage ?? []) {
      const prev = capMap.get(row.capability);
      if (!prev) {
        capMap.set(row.capability, { ...row });
        continue;
      }
      const invoked = prev.invoked || row.invoked;
      const verified = prev.verified || row.verified;
      const result: EvalCapabilityCoverageRow["result"] = verified
        ? "verified"
        : invoked && row.result === "failed"
          ? "failed"
          : prev.available === "unavailable"
            ? "unavailable"
            : prev.result;
      const evidence =
        row.verified || (row.invoked && !prev.verified) ? row.evidence : prev.evidence;
      capMap.set(row.capability, {
        ...prev,
        invoked,
        verified,
        result,
        evidence,
      });
    }
  }

  return Array.from(capMap.values());
}

export class LiveRunTelemetryCollector {
  private readonly startedEpoch = Date.now();
  private readonly evalId = `eval-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  private firstVisibleTokenAt: number | null = null;
  private firstMeaningfulResponseAt: number | null = null;
  private lastChunkAt: number | null = null;
  private chunkGaps: number[] = [];
  private firstToolInvokeAt: number | null = null;
  private firstTerminalChunkAt: number | null = null;
  private previewReadyAt: number | null = null;

  private projectsTouched = new Set<string>();
  private plannedStages: string[] = [];
  private toolsInvoked: EvalToolEvent[] = [];
  private filesChanged: AgentEvaluationRecord["filesChanged"] = [];
  private commandsExecuted: AgentEvaluationRecord["commandsExecuted"] = [];
  private testsRun: AgentEvaluationRecord["testsRun"] = [];
  private previewsStarted: AgentEvaluationRecord["previewsStarted"] = [];
  private genUiRendered: AgentEvaluationRecord["genUiRendered"] = [];
  private errors: AgentEvaluationRecord["errors"] = [];
  private retryAttempts = 0;
  private finalProse = "";
  private usageSnapshot: TaskUsageSnapshot | undefined;
  private verificationSnapshot: VerificationLoopSnapshot | undefined;

  recordUsage(snapshot: TaskUsageSnapshot): void {
    this.usageSnapshot = snapshot;
  }

  recordVerification(snapshot: VerificationLoopSnapshot): void {
    this.verificationSnapshot = snapshot;
  }

  constructor(
    private readonly meta: {
      runId: string;
      userRequest: string;
      conversationId: string;
      primaryProjectSlug: string;
      activeModel: string;
      driver: string;
      mode: string;
      autonomy: string;
      intent: string;
      manifest: PlatformCapabilityManifest;
    },
  ) {
    this.projectsTouched.add(meta.primaryProjectSlug);
  }

  get id(): string {
    return this.evalId;
  }

  recordVisibleChunk(isMeaningfulProse = false): void {
    const now = Date.now();
    if (this.firstVisibleTokenAt === null) {
      this.firstVisibleTokenAt = now;
    }
    if (isMeaningfulProse && this.firstMeaningfulResponseAt === null) {
      this.firstMeaningfulResponseAt = now;
    }
    if (this.lastChunkAt !== null) {
      const gap = now - this.lastChunkAt;
      if (gap >= 0 && gap < 30_000) this.chunkGaps.push(gap);
    }
    this.lastChunkAt = now;
  }

  appendProse(delta: string): void {
    this.recordVisibleChunk(true);
    if (this.finalProse.length < 2000) {
      this.finalProse += delta;
    }
  }

  recordRetry(): void {
    this.retryAttempts += 1;
  }

  recordProjectTouched(slug: string): void {
    if (slug) this.projectsTouched.add(slug);
  }

  recordPlannedStages(stages: string[]): void {
    this.plannedStages = stages.slice(0, 20).map((s) => scrubSecretsFromTelemetry(s));
  }

  recordTerminalChunk(): void {
    if (this.firstTerminalChunkAt === null) {
      this.firstTerminalChunkAt = Date.now();
    }
  }

  recordToolExecution(params: {
    toolName: string;
    projectSlug: string;
    startedEpoch: number;
    ok: boolean;
    args: Record<string, unknown>;
    outputSummary: string;
  }): void {
    const now = Date.now();
    if (this.firstVisibleTokenAt === null) this.firstVisibleTokenAt = params.startedEpoch;
    if (this.firstMeaningfulResponseAt === null) this.firstMeaningfulResponseAt = params.startedEpoch;
    if (this.firstToolInvokeAt === null) this.firstToolInvokeAt = params.startedEpoch;
    this.recordProjectTouched(params.projectSlug);

    // Build safe args metadata without logging giant file contents or secrets
    const safeArgs: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(params.args)) {
      if (k === "content" || k === "edits") {
        safeArgs[k] = typeof v === "string" ? `[${v.length} chars]` : Array.isArray(v) ? `[${v.length} hunks]` : "[payload]";
      } else if (typeof v === "string") {
        safeArgs[k] = scrubSecretsFromTelemetry(v.slice(0, 160));
      } else {
        safeArgs[k] = v;
      }
    }

    this.toolsInvoked.push({
      toolName: params.toolName,
      projectSlug: params.projectSlug,
      startedAtOffsetMs: Math.max(0, params.startedEpoch - this.startedEpoch),
      durationMs: Math.max(0, now - params.startedEpoch),
      ok: params.ok,
      argsMeta: safeArgs,
      outputSummary: scrubSecretsFromTelemetry(params.outputSummary.slice(0, 260)),
    });

    if (!params.ok) {
      this.errors.push({
        message: scrubSecretsFromTelemetry(params.outputSummary.slice(0, 240)),
        category: classifyExecutionFailure(params.outputSummary, params.toolName),
        toolName: params.toolName,
      });
    }
  }

  recordFileChange(projectSlug: string, filePath: string, additions: number, deletions: number): void {
    this.recordProjectTouched(projectSlug);
    this.filesChanged.push({ projectSlug, path: filePath, additions, deletions });
  }

  recordCommand(projectSlug: string, command: string, exitCode: number, durationMs: number): void {
    this.recordProjectTouched(projectSlug);
    this.commandsExecuted.push({
      projectSlug,
      command: scrubSecretsFromTelemetry(command.slice(0, 220)),
      exitCode,
      durationMs,
    });
  }

  recordTestSuite(params: {
    projectSlug: string;
    runner: string;
    command: string;
    passed: boolean;
    exitCode: number;
    durationMs: number;
  }): void {
    this.recordProjectTouched(params.projectSlug);
    this.testsRun.push(params);
  }

  recordPreview(params: {
    projectSlug: string;
    port: number | null;
    ready: boolean;
    httpStatus: number | null;
    proxyPath: string;
  }): void {
    this.recordProjectTouched(params.projectSlug);
    if (params.ready && this.previewReadyAt === null) {
      this.previewReadyAt = Date.now();
    }
    this.previewsStarted.push(params);
  }

  recordGenUi(kind: string, title: string): void {
    this.genUiRendered.push({ kind, title: scrubSecretsFromTelemetry(title.slice(0, 120)) });
  }

  recordFatalError(message: string): void {
    this.errors.push({
      message: scrubSecretsFromTelemetry(message.slice(0, 300)),
      category: classifyExecutionFailure(message),
    });
  }

  getLiveStreamingSnapshot() {
    return {
      evalRunId: this.evalId,
      ttftMs: this.firstVisibleTokenAt !== null ? this.firstVisibleTokenAt - this.startedEpoch : undefined,
      ttfrMs:
        this.firstMeaningfulResponseAt !== null
          ? this.firstMeaningfulResponseAt - this.startedEpoch
          : undefined,
      toolCount: this.toolsInvoked.length,
    };
  }

  finalizeAndPersist(
    finalStatus: AgentEvaluationRecord["finalStatus"],
    activeModelOverride?: string,
  ): AgentEvaluationRecord {
    const completedEpoch = Date.now();
    const totalDeliveryMs = Math.max(1, completedEpoch - this.startedEpoch);

    const avgInterChunkMs =
      this.chunkGaps.length > 0
        ? Math.round(this.chunkGaps.reduce((a, b) => a + b, 0) / this.chunkGaps.length)
        : null;
    const maxInterChunkMs = this.chunkGaps.length > 0 ? Math.max(...this.chunkGaps) : null;

    const capabilityCoverage: EvalCapabilityCoverageRow[] = this.meta.manifest.capabilities.map((cap) => {
      const matchingCalls = this.toolsInvoked.filter((t) => t.toolName === cap.name);
      const invoked = matchingCalls.length > 0;
      const anyOk = matchingCalls.some((t) => t.ok);
      if (cap.availability === "unavailable") {
        return {
          capability: cap.name,
          category: cap.category,
          available: cap.availability,
          invoked: false,
          verified: false,
          result: "unavailable",
          evidence: cap.unavailableReason || "Capability unavailable",
        };
      }
      if (!invoked) {
        return {
          capability: cap.name,
          category: cap.category,
          available: cap.availability,
          invoked: false,
          verified: false,
          result: "untested",
          evidence: "Available, not invoked in this task",
        };
      }
      const lastCall = matchingCalls[matchingCalls.length - 1];
      return {
        capability: cap.name,
        category: cap.category,
        available: cap.availability,
        invoked: true,
        verified: anyOk,
        result: anyOk ? "verified" : "failed",
        evidence: `${matchingCalls.length} call(s) · last (${lastCall.durationMs}ms): ${lastCall.outputSummary.slice(0, 120)}`,
      };
    });

    const unresolvedErrors = this.errors
      .filter((e) => {
        if (!e.toolName) return true;
        // Check if a later call to the same tool succeeded (recovered!)
        const lastIdx = this.toolsInvoked.map((t) => t.toolName).lastIndexOf(e.toolName);
        return lastIdx === -1 || !this.toolsInvoked[lastIdx].ok;
      })
      .map((e) => `[${e.category}] ${e.message}`);

    const record: AgentEvaluationRecord = {
      id: this.evalId,
      runId: this.meta.runId,
      startedAt: new Date(this.startedEpoch).toISOString(),
      completedAt: new Date(completedEpoch).toISOString(),
      durationMs: totalDeliveryMs,
      userRequest: scrubSecretsFromTelemetry(this.meta.userRequest.slice(0, 800)),
      conversationId: this.meta.conversationId || "default",
      primaryProjectSlug: this.meta.primaryProjectSlug,
      projectsTouched: Array.from(this.projectsTouched),
      activeModel: activeModelOverride || this.meta.activeModel,
      driver: this.meta.driver,
      mode: this.meta.mode,
      autonomy: this.meta.autonomy,
      intent: this.meta.intent,
      availableCapabilities: this.meta.manifest.capabilities.map((c) => ({
        id: c.name,
        category: c.category,
        availability: c.availability,
      })),
      plannedStages: this.plannedStages,
      toolsSelected: Array.from(new Set(this.toolsInvoked.map((t) => t.toolName))),
      toolsInvoked: this.toolsInvoked,
      filesChanged: this.filesChanged,
      commandsExecuted: this.commandsExecuted,
      testsRun: this.testsRun,
      previewsStarted: this.previewsStarted,
      genUiRendered: this.genUiRendered,
      retryAttempts: this.retryAttempts,
      streamingLatency: {
        ttftMs: this.firstVisibleTokenAt !== null ? this.firstVisibleTokenAt - this.startedEpoch : null,
        ttfrMs:
          this.firstMeaningfulResponseAt !== null
            ? this.firstMeaningfulResponseAt - this.startedEpoch
            : null,
        avgInterChunkMs,
        maxInterChunkMs,
        firstToolInvokeMs:
          this.firstToolInvokeAt !== null ? this.firstToolInvokeAt - this.startedEpoch : null,
        firstTerminalOutputMs:
          this.firstTerminalChunkAt !== null ? this.firstTerminalChunkAt - this.startedEpoch : null,
        previewReadinessMs:
          this.previewReadyAt !== null ? this.previewReadyAt - this.startedEpoch : null,
        totalDeliveryMs,
      },
      errors: this.errors,
      capabilityCoverage,
      finalStatus,
      finalDeliveryExcerpt: scrubSecretsFromTelemetry(this.finalProse.trim().slice(0, 600)),
      remainingFailures: unresolvedErrors,
      ...(this.usageSnapshot ? { usage: this.usageSnapshot } : {}),
      ...(this.verificationSnapshot ? { verification: this.verificationSnapshot } : {}),
    };

    appendEvaluationRun(record);
    return record;
  }
}
