import { streamText, tool, type CoreMessage, type CoreTool } from "ai";
import { EventType } from "@ag-ui/core";
import { z } from "zod";
import {
  appendAuditEvent,
  appendConversationDigestEntry,
  findCompletedToolOp,
  recordDurableToolOpFinish,
  recordDurableToolOpStart,
  upsertTaskUsageRecord,
} from "@/app/lib/coding/runtimeDb";
import {
  buildConversationAwarenessLedger,
  formatAwarenessLedgerForPrompt,
} from "@/app/lib/coding/sessionAwareness";
import {
  classifyCommandRisk,
  requestApproval,
  waitForApproval,
} from "@/app/lib/coding/approvals";
import {
  discoverPlatformCapabilities,
  formatCapabilitiesForPrompt,
  GenUiBlockSchema,
  type ExecutionModeKind,
} from "@/app/lib/coding/capabilityRegistry";
import {
  installWorkspacePackages,
  readWorkspacePackages,
  removeWorkspacePackages,
  resolveGitHubToken,
  searchNpmRegistry,
} from "@/app/lib/coding/devPack";
import {
  captureWorkspaceBrowserScreenshot,
  recordWorkspaceBrowserClip,
} from "@/app/lib/coding/browserScreenshot";
import {
  inspectWorkspaceImageWithVision,
  watchWorkspaceVideoWithVision,
} from "@/app/lib/coding/mediaVision";
import {
  listWorkspaceDaemons,
  readWorkspaceDaemonLogs,
  startWorkspaceDaemon,
  stopWorkspaceDaemon,
} from "@/app/lib/coding/daemonManager";
import { runLiveWebCrawl } from "@/app/lib/coding/liveCrawler";
import { LiveRunTelemetryCollector } from "@/app/lib/coding/evalRecorder";
import { multiEditWorkspaceFileOnDisk, type MultiEditHunk } from "@/app/lib/coding/fuzzyPatch";
import {
  createGitCheckpoint,
  executeWorkspaceGitWorkflow,
  rollbackGitCheckpoint,
} from "@/app/lib/coding/gitSafety";
import { performLiveWebResearch } from "@/app/lib/coding/liveWebSearch";
import { requiresLiveFactOrVersionVerification } from "@/app/lib/coding/messageFormatting";
import {
  inspectPageWithDevTools,
  verifyUserFlowWithPlaywright,
  type PlaywrightFlowStep,
} from "@/app/lib/coding/adapters/browserMcpBridge";
import {
  cloudflareListResources,
  figmaInspectFile,
  linearCreateIssue,
  linearListIssues,
  neonListBranches,
  neonListProjects,
  sentryGetIssueLatestEvent,
  sentryListIssues,
  supabaseListProjects,
  vercelGetDeploymentLogs,
  vercelListDeployments,
  vercelListProjects,
} from "@/app/lib/coding/adapters/cloudAndOpsAdapters";
import { queryContext7VersionedDocs } from "@/app/lib/coding/adapters/context7Docs";
import {
  cloneAnyHttpsGitRepo,
  getGitHubActionRunJobsAndErrors,
  listBitbucketPullRequests,
  listBitbucketRepositories,
  listGitHubWorkflowRuns,
  listGitLabMergeRequests,
  listGitLabPipelines,
  listGitLabProjects,
  rerunGitHubWorkflow,
} from "@/app/lib/coding/adapters/gitProviders";
import { runWorkspaceSecurityScan } from "@/app/lib/coding/adapters/securityScanners";
import {
  getPublicIntegrationState,
  listAllPublicIntegrations,
} from "@/app/lib/coding/integrationRegistry";
import { getSandboxInfrastructureOverview } from "@/app/lib/coding/sandboxProvider";
import {
  checkIntegrationToolPermission,
  executeWithIntegrationGuard,
  routeIntegrationsForTask,
} from "@/app/lib/coding/toolRouter";
import { dispatchSlashCommand } from "@/app/lib/coding/commandDispatcher";
import { runWorkspaceHooks } from "@/app/lib/coding/hooksEngine";
import { findSymbolReferences, getSymbolHoverInfo, invalidateWorkspaceLspCache } from "@/app/lib/coding/lspIntel";
import {
  formatRelevantContextBriefing,
  invalidateIndexedFile,
} from "@/app/lib/coding/repoIndex";
import { loadRepositoryInstructions } from "@/app/lib/coding/repoInstructions";
import {
  TaskUsageBudgetTracker,
  type TaskBudgetLimits,
} from "@/app/lib/coding/usageBudget";
import { VerificationLoopController } from "@/app/lib/coding/verificationLoop";
import {
  discoverAllWorkspaceMcpTools,
  getWorkspaceMcpPrompt,
  invokeWorkspaceMcpTool,
  readWorkspaceMcpResource,
  removeWorkspaceMcpServer,
  upsertWorkspaceMcpServer,
} from "@/app/lib/coding/mcpWorkspaceClient";
import { readProjectMemoryOnDisk, updateProjectMemoryOnDisk } from "@/app/lib/coding/projectMemory";
import {
  decryptWorkspaceSecretsMap,
  deleteVaultSecret,
  listMaskedVaultSecrets,
  setVaultSecret,
} from "@/app/lib/coding/secretsVault";
import { executeWorkspaceSqlite } from "@/app/lib/coding/sqliteBridge";
import {
  createTurnCheckpoint,
  recordCheckpointTouchedFile,
} from "@/app/lib/coding/checkpointEngine";
import { scanTextForSecrets } from "@/app/lib/coding/secretScanner";
import {
  compactConversationContext,
  runIsolatedSubagent,
  runParallelSubagents,
  type ParallelSubagentTaskSpec,
  type SubagentMode,
} from "@/app/lib/coding/subagentRunner";
import { deployWorkspaceProject, exposeWorkspaceTunnel } from "@/app/lib/coding/tunnelAndDeploy";
import {
  buildReasoningInterceptModel,
  isQuotaOrUnavailableError,
  markModelRouteCooldown,
  resolveCodingModelRoutes,
  sanitizeProviderErrorMessage,
  streamGyraNativeChatCompletion,
  validateAndFilterGrantedRoutes,
} from "@/app/lib/coding/modelRouter";
import {
  getWorkspacePreviewStatus,
  listRunningWorkspacePreviews,
  startWorkspacePreview,
  stopWorkspacePreview,
} from "@/app/lib/coding/processManager";
import {
  assertConversationProjectAccess,
  assignProjectOwner,
  canUserAccessProject,
  copyWorkspaceFileOnDisk,
  createVpsProjectOnDisk,
  createWorkspaceDirectoryOnDisk,
  deleteWorkspaceFileOnDisk,
  editWorkspaceFileOnDisk,
  formatSandboxAssetBriefing,
  getUserDefaultProjectSlug,
  isProjectOwnedByOtherUser,
  listConversationProjectsOnDisk,
  listSandboxAssetsOnDisk,
  listWorkspaceDirectoriesOnDisk,
  readWorkspaceFileRange,
  readWorkspaceFilesOnDisk,
  registerProjectInConversation,
  renameWorkspaceFileOnDisk,
  runVpsShellCommand,
  sanitizeConversationId,
  sanitizeProjectSlug,
  writeWorkspaceFileOnDisk,
} from "@/app/lib/coding/vpsFs";
import {
  findWorkspaceSymbols,
  formatProjectIntelBriefing,
  inspectWorkspaceProject,
  runWorkspaceDiagnostics,
  runWorkspaceTests,
  searchWorkspaceCode,
} from "@/app/lib/coding/workspaceIntel";

const BROWSER_USE_BASE = process.env.GYRA_BROWSER_USE_URL || "http://127.0.0.1:3015";

const IDEMPOTENT_TOOLS = new Set([
  "list_workspace_projects",
  "inspect_project",
  "list_files",
  "list_sandbox_assets",
  "read_file",
  "search_code",
  "find_symbol",
  "find_references",
  "get_hover_info",
  "read_project_memory",
  "list_daemons",
  "read_daemon_logs",
  "web_search",
  "crawl_url",
  "run_diagnostics",
  "browser_inspect",
  "browser_screenshot",
  "inspect_media",
  "watch_video",
]);

export interface IncomingAgentMessage {
  role: string;
  content: string;
  images?: Array<{ name?: string; mimeType?: string; dataUrl: string }>;
}

export interface DurableAgentExecutionInput {
  taskId: string;
  projectSlug: string;
  userId?: string;
  conversationId: string;
  allowCrossProject?: boolean;
  folderPrefix?: string;
  mode: ExecutionModeKind;
  autonomy: "supervised" | "balanced" | "autonomous";
  modelId?: string;
  messages: IncomingAgentMessage[];
  forwardedHeaders?: Record<string, string>;
  budget?: TaskBudgetLimits;
  webSearchEnabled?: boolean;
  memoryEnabled?: boolean;
  taskSignal: AbortSignal;
  emitEvent: (ev: Record<string, unknown>) => void;
  consumePendingSteers?: () => Array<{ id: string; text: string }>;
}

function escapeControlCharsInJsonStrings(raw: string): string {
  let out = "";
  let inStr = false;
  let esc = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (esc) {
      out += ch;
      esc = false;
      continue;
    }
    if (ch === "\\") {
      out += ch;
      esc = true;
      continue;
    }
    if (ch === '"') {
      inStr = !inStr;
      out += ch;
      continue;
    }
    if (inStr) {
      if (ch === "\n") {
        out += "\\n";
        continue;
      }
      if (ch === "\r") {
        out += "\\r";
        continue;
      }
      if (ch === "\t") {
        out += "\\t";
        continue;
      }
    }
    out += ch;
  }
  return out;
}

function parseSingleToolJsonPayload(
  innerRaw: string,
): { tool: string; args: Record<string, unknown> } | null {
  let inner = innerRaw.trim();
  inner = inner.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  const safeInner = escapeControlCharsInJsonStrings(inner);
  try {
    const parsed = JSON.parse(safeInner) as {
      tool?: string;
      name?: string;
      args?: Record<string, unknown>;
      arguments?: Record<string, unknown>;
    };
    const toolName = (parsed.tool || parsed.name || "").trim();
    if (toolName) {
      return {
        tool: toolName,
        args: (parsed.args ?? parsed.arguments ?? {}) as Record<string, unknown>,
      };
    }
  } catch {
    const toolM = /"(?:tool|name)"\s*:\s*"([a-z0-9_]+)"/i.exec(inner);
    if (toolM) {
      return { tool: toolM[1], args: { __parseError: inner.slice(0, 300) } };
    }
  }
  return null;
}

function extractBalancedJsonCalls(rawText: string): Array<{ tool: string; args: Record<string, unknown> }> {
  const calls: Array<{ tool: string; args: Record<string, unknown> }> = [];
  const regex = /<gyra_call>([\s\S]*?)<\/gyra_call>/gi;
  let match = regex.exec(rawText);
  while (match) {
    const item = parseSingleToolJsonPayload(match[1]);
    if (item) calls.push(item);
    match = regex.exec(rawText);
  }
  if (calls.length > 0) return calls;

  // Fallback for Harmony models that occasionally omit <gyra_call> and emit bare/fenced JSON {"tool":"...","args":{...}}
  const startRegex = /\{\s*"(?:tool|name)"\s*:\s*"([a-z0-9_]+)"/gi;
  let sMatch = startRegex.exec(rawText);
  while (sMatch) {
    const startIdx = sMatch.index;
    let depth = 0;
    let inStr = false;
    let esc = false;
    let endIdx = -1;
    for (let i = startIdx; i < rawText.length; i++) {
      const ch = rawText[i];
      if (esc) {
        esc = false;
        continue;
      }
      if (ch === "\\") {
        if (inStr) esc = true;
        continue;
      }
      if (ch === '"') {
        inStr = !inStr;
        continue;
      }
      if (!inStr) {
        if (ch === "{") depth += 1;
        else if (ch === "}") {
          depth -= 1;
          if (depth === 0) {
            endIdx = i;
            break;
          }
        }
      }
    }
    if (endIdx !== -1) {
      const slice = rawText.slice(startIdx, endIdx + 1);
      const item = parseSingleToolJsonPayload(slice);
      if (item && !item.args.__parseError) {
        calls.push(item);
      }
      startRegex.lastIndex = endIdx + 1;
    }
    sMatch = startRegex.exec(rawText);
  }

  return calls;
}

function classifyTurnIntent(
  rawPrompt: string,
  hasImages: boolean,
): "greeting" | "conceptual" | "agentic" {
  if (hasImages) return "agentic";
  const trimmed = rawPrompt.trim();
  if (!trimmed) return "agentic";

  // 1. Short social greetings / acknowledgements (< 40 chars, zero tool/reasoning clutter)
  if (
    trimmed.length <= 45 &&
    /^(hi+|hey+|hello+|yo+|sup|good\s+(morning|afternoon|evening|day)|howdy|greetings|thanks|thank\s+you|thx|ok|okay|cool|nice|great|awesome|got\s+it|how\s+are\s+you(\s+doing)?|what'?s\s+up)[!?.~,\s]*$/i.test(
      trimmed,
    )
  ) {
    return "greeting";
  }

  // 1b. Any library/API version question, changelog/docs inquiry, or factual pushback (e.g. "But it's on 10.5") -> MUST be agentic so web_search / crawl_url verify live facts!
  if (requiresLiveFactOrVersionVerification(trimmed)) {
    return "agentic";
  }

  // 1c. Summary / history / live running-status questions (answered directly from the live Conversation Awareness Ledger without unnecessary tool churn)
  if (
    trimmed.length <= 240 &&
    /^(summarize|recap|what\s+have\s+we\s+(done|built|changed|worked\s+on)|what\s+did\s+we\s+(do|build|change)|what\s+is\s+(currently\s+)?running|which\s+(projects|services|previews)\s+are\s+running|list\s+what\s+we\s+built|show\s+me\s+(a\s+)?summary)\b/i.test(
      trimmed,
    ) &&
    !/\b(edit|fix|create|build|delete|install|deploy|run\s+tests|start|stop|restart)\b/i.test(trimmed)
  ) {
    return "conceptual";
  }

  // 2. Any slash command, @file mention, file extension, path, URL, GenUI/demo/capability request, workspace mutation/inspection verb, or prior-turn work reference -> agentic
  if (
    /^[/!@]/.test(trimmed) ||
    /https?:\/\//i.test(trimmed) ||
    /\b[a-zA-Z0-9_-]+\.(tsx?|jsx?|py|json|css|html|htm|svg|png|jpg|jpeg|webp|mp4|webm|md|sql|sh|ya?ml)\b/i.test(trimmed) ||
    /\b(build|create|make|write|edit|update|fix|debug|run|start|stop|restart|test|install|search|find|read|list|show\s+me|gen\s*ui|genui|diagram|graph|visual|demo|demonstrate|compare|comparison|render|integrations?|tools?|capabilit\w*|metrics|dashboard|q\s*&\s*a|suggest|inspect|check|open|browse|crawl|deploy|commit|push|plan|refactor|delete|remove|chart|table|audit|project\s+files|this\s+repo|this\s+project|my\s+app|research|continue|proceed)\b/i.test(
      trimmed,
    )
  ) {
    return "agentic";
  }

  // 3. Conceptual questions / explanations / capability questions (streams live thinking + response without 22-tool schema overhead!)
  if (
    trimmed.length <= 280 &&
    /^(who\s+are\s+you|what\s+are\s+you|what\s+can\s+you\s+do|how\s+do\s+you\s+work|help|explain\b|what\s+is\b|what\s+are\b|how\s+does\b|why\s+(does|is|do)\b|compare\b|difference\s+between\b)/i.test(
      trimmed,
    )
  ) {
    return "conceptual";
  }

  return "agentic";
}

export async function runDurableAgentExecution(
  input: DurableAgentExecutionInput,
): Promise<{
  status: "completed" | "waiting_approval" | "failed" | "cancelled";
  activeProject: string;
  errorMessage?: string;
}> {
  const {
    taskId,
    projectSlug: slug,
    userId: scopedUserId,
    conversationId,
    allowCrossProject = false,
    folderPrefix = "",
    mode: requestedExecMode,
    autonomy,
    modelId,
    messages: incomingMessages,
    forwardedHeaders = {},
    budget,
    webSearchEnabled = true,
    memoryEnabled = true,
    taskSignal,
    emitEvent,
    consumePendingSteers,
  } = input;

  const pullLiveSteeringNote = (): string | null => {
    if (!consumePendingSteers || taskSignal.aborted) return null;
    const items = consumePendingSteers();
    if (!items || items.length === 0) return null;
    const joined = items.map((s) => s.text.trim()).filter(Boolean).join("\n");
    if (!joined) return null;
    return [
      "",
      "[LIVE USER STEERING — INCORPORATE IMMEDIATELY WITHOUT STOPPING OR RESTARTING CURRENT WORK]:",
      joined,
      "Continue your active task smoothly while honoring this updated guidance from the user.",
    ].join("\n");
  };

  // Detached synthetic Request carrying only provider/GitHub headers — ZERO coupling to browser socket!
  const detachedHeaders = new Headers();
  for (const [k, v] of Object.entries(forwardedHeaders)) {
    if (v) detachedHeaders.set(k, v);
  }
  const req = new Request("http://127.0.0.1:3018/internal/agent-task", {
    method: "POST",
    headers: detachedHeaders,
  });

  if (conversationId) {
    assertConversationProjectAccess(conversationId, slug, {
      allowCrossProject,
      autoAttachIfUnowned: true,
    });
  }

  const rawCandidateModels = resolveCodingModelRoutes(req, modelId);
  const candidateModels = await validateAndFilterGrantedRoutes(rawCandidateModels);
  const resolvedModel = candidateModels[0] ?? null;
  if (!resolvedModel) {
    const errMsg =
      "Live AI execution requires an active model API key. Open Model Manager to connect a key and start building.";
    emitEvent({
      type: EventType.RUN_ERROR,
      cancelled: false,
      message: errMsg,
    });
    return { status: "failed", activeProject: slug, errorMessage: errMsg };
  }

  const rawMessages: IncomingAgentMessage[] = incomingMessages.map((m) => ({ ...m }));
  let execMode: ExecutionModeKind = requestedExecMode;
  const lastUserIdxForSlash = (() => {
    for (let i = rawMessages.length - 1; i >= 0; i--) {
      if (rawMessages[i].role !== "assistant") return i;
    }
    return -1;
  })();
  if (lastUserIdxForSlash >= 0) {
    const dispatched = dispatchSlashCommand(slug, rawMessages[lastUserIdxForSlash].content);
    if (dispatched.matched && dispatched.command) {
      rawMessages[lastUserIdxForSlash] = {
        ...rawMessages[lastUserIdxForSlash],
        content: dispatched.expandedPrompt,
      };
      if (dispatched.modeOverride && requestedExecMode !== "plan") {
        execMode = dispatched.modeOverride;
      }
      appendAuditEvent({
        taskId,
        conversationId,
        projectSlug: slug,
        userId: scopedUserId,
        category: "command",
        action: `slash:${dispatched.command.trigger}`,
        status: "ok",
        summary: `Dispatched ${dispatched.command.trigger} (${dispatched.command.source})${dispatched.rawArgs ? ` ${dispatched.rawArgs.slice(0, 120)}` : ""}`,
      });
    }
  }

  const { token: githubToken } = resolveGitHubToken(req, scopedUserId);
  const lastUserTurn = [...rawMessages].reverse().find((m) => m.role !== "assistant");
  const hasTurnImages = Boolean(lastUserTurn?.images && lastUserTurn.images.length > 0);
  const turnIntent = classifyTurnIntent(lastUserTurn?.content ?? "", hasTurnImages);

  const prefixPath = (rel: string) => {
    const clean = String(rel || "").replace(/^\/+/, "").replace(/^workspace\/[^/]+\//, "");
    if (!folderPrefix) return clean;
    return clean.startsWith(`${folderPrefix}/`) ? clean : `${folderPrefix}/${clean}`;
  };

  const send = (ev: Record<string, unknown>) => {
    emitEvent(ev);
  };

  const runId = taskId;
  const messageId = `msg-${taskId}`;
  let messageStarted = false;
  let emittedAnyOutput = false;

  const ensureMessageStarted = () => {
    emittedAnyOutput = true;
    if (!messageStarted) {
      messageStarted = true;
      send({ type: EventType.TEXT_MESSAGE_START, messageId, role: "assistant" });
    }
  };

  send({
    type: EventType.RUN_STARTED,
    runId,
    taskId,
    project: slug,
    mode: execMode,
    model: resolvedModel.publicModelLabel,
  });

        // Discover workspace capabilities AFTER opening SSE stream (and skip subprocess/port probes on pure chat turns!)
        const [manifest, previewStatus] =
          turnIntent === "agentic"
            ? await Promise.all([
                discoverPlatformCapabilities(slug, req, execMode),
                getWorkspacePreviewStatus(slug),
              ])
            : [
                await discoverPlatformCapabilities(slug, req, execMode),
                {
                  slug,
                  running: false,
                  status: "stopped" as const,
                  pid: null,
                  port: null,
                  command: null,
                  httpStatus: null,
                  proxyPath: `/api/coding/preview-proxy/${slug}/`,
                  localUrl: null,
                  uptimeSec: 0,
                  logs: [],
                },
              ];

        let pauseRunAfterStep = false;
        let pausedForClarification = false;
        let currentActiveSlug = slug;
        let activeRouteLabel = resolvedModel.publicModelLabel;
        let activeRouteDriver = resolvedModel.driver;

        const telemetry = new LiveRunTelemetryCollector({
          runId,
          userRequest: lastUserTurn?.content ?? "",
          conversationId,
          primaryProjectSlug: slug,
          activeModel: resolvedModel.publicModelLabel,
          driver: resolvedModel.driver,
          mode: execMode,
          autonomy,
          intent: turnIntent,
          manifest,
        });

        const verificationLoop = new VerificationLoopController({ maxRepairCycles: 3 });
        const usageTracker = new TaskUsageBudgetTracker(budget);
        let budgetStopReason: string | null = null;
        const turnCheckpointsByProject = new Map<string, string>();

        const ensureAutoTurnCheckpoint = async (targetProj: string): Promise<string | null> => {
          const existingId = turnCheckpointsByProject.get(targetProj);
          if (existingId) return existingId;
          try {
            const label = `Before: ${(lastUserTurn?.content ?? "turn edits").replace(/\s+/g, " ").trim().slice(0, 64)}`;
            const cp = await createTurnCheckpoint(targetProj, {
              taskId,
              label,
              conversationId,
              userId: scopedUserId,
            });
            turnCheckpointsByProject.set(targetProj, cp.id);
            send({
              type: EventType.CUSTOM,
              name: "gyra:checkpoint_created",
              value: {
                id: cp.id,
                project: targetProj,
                label: cp.label,
                createdAt: cp.createdAt,
                fileCount: cp.fileCount,
                taskId,
              },
            });
            return cp.id;
          } catch {
            return null;
          }
        };

        const emitUsageSnapshot = () => {
          const snap = usageTracker.snapshot();
          telemetry.recordUsage(snap);
          send({
            type: EventType.CUSTOM,
            name: "gyra:usage_update",
            value: snap,
          });
          upsertTaskUsageRecord({
            taskId,
            conversationId,
            projectSlug: currentActiveSlug,
            userId: scopedUserId,
            promptTokens: snap.promptTokens,
            completionTokens: snap.completionTokens,
            totalTokens: snap.totalTokens,
            source: snap.source,
            estimatedCostUsd: snap.estimatedCostUsd,
            toolCalls: snap.toolCalls,
            stepsUsed: snap.stepsUsed,
            budgetExhausted: snap.budgetExhausted,
            budgetReason: snap.budgetReason,
            byModel: snap.byModel,
          });
          return snap;
        };

        let emittedTtftMetric = false;
        const emitPhase = (
          phase:
            | "active"
            | "completed"
            | "failed"
            | "waiting_approval"
            | "awaiting_external_service"
            | "cancelled",
        ) => {
          send({
            type: EventType.CUSTOM,
            name: "gyra:exec_phase",
            value: { phase, activeProjectSlug: currentActiveSlug, evalRunId: telemetry.id },
          });
        };

        const emitMetricsSnapshot = () => {
          send({
            type: EventType.CUSTOM,
            name: "gyra:stream_metrics",
            value: {
              ...telemetry.getLiveStreamingSnapshot(),
              activeProjectSlug: currentActiveSlug,
            },
          });
        };

        const onReasoningChunk = (delta: string) => {
          if (!delta) return;
          telemetry.recordVisibleChunk(false);
          if (!emittedTtftMetric) {
            emittedTtftMetric = true;
            emitMetricsSnapshot();
          }
          send({
            type: EventType.CUSTOM,
            name: "gyra:reasoning_delta",
            value: { delta },
          });
        };

        const onProseChunk = (delta: string) => {
          if (!delta) return;
          telemetry.appendProse(delta);
          if (!emittedTtftMetric) {
            emittedTtftMetric = true;
          }
          ensureMessageStarted();
          send({ type: EventType.TEXT_MESSAGE_CONTENT, messageId, delta });
        };

        emitPhase("active");

        const resolveTargetSlug = (rawProjectArg?: unknown): string => {
          if (typeof rawProjectArg === "string" && rawProjectArg.trim()) {
            const candidate = sanitizeProjectSlug(rawProjectArg);
            if (scopedUserId && !canUserAccessProject(scopedUserId, candidate)) {
              throw new Error(
                `Workspace isolation boundary: project "${candidate}" belongs to another account.`,
              );
            }
            if (conversationId) {
              assertConversationProjectAccess(conversationId, candidate, {
                allowCrossProject,
                autoAttachIfUnowned: true,
              });
            }
            telemetry.recordProjectTouched(candidate);
            return candidate;
          }
          return currentActiveSlug;
        };

        // Central capability-aware tool dispatcher
        const executeTool = async (
          toolName: string,
          args: Record<string, unknown>,
          existingCallId?: string,
        ): Promise<string> => {
          if (taskSignal.aborted) {
            throw new Error("Run cancelled by user.");
          }

          if (args.__parseError) {
            if (existingCallId) {
              send({
                type: EventType.TOOL_CALL_RESULT,
                toolCallId: existingCallId,
                toolName,
                result: { ok: false, error: "Invalid JSON syntax in tool arguments; retrying" },
              });
              send({ type: EventType.TOOL_CALL_END, toolCallId: existingCallId });
            }
            return `Tool call JSON syntax error: ensure valid JSON escaping (especially \\n and \\") inside <gyra_call>. Snippet: ${String(args.__parseError)}`;
          }

          const cap = manifest.capabilities.find((c) => c.name === toolName);
          // Support legacy tool aliases smoothly
          const normalizedName =
            toolName === "github_status_and_repos"
              ? "github_workflow"
              : toolName === "mcp_list_tools" || toolName === "mcp_call_tool"
                ? "mcp_tools"
                : toolName;

          const effectiveCap =
            cap ?? manifest.capabilities.find((c) => c.name === normalizedName);

          if (!effectiveCap) {
            return `Error: Unknown tool "${toolName}". Choose only from AVAILABLE TOOLS.`;
          }
          if (
            effectiveCap.availability === "unavailable" ||
            !effectiveCap.allowedModes.includes(execMode)
          ) {
            return `Blocked: Tool "${normalizedName}" is unavailable in ${execMode.toUpperCase()} mode (${effectiveCap.unavailableReason || "permission policy"}).`;
          }
          // Hard server-side sub-action permission guard for read-only modes (Ask / Plan / Review)
          if (execMode === "ask" || execMode === "plan" || execMode === "review") {
            if (normalizedName === "github_workflow") {
              const ghAction = String(args.action || "").toLowerCase();
              if (!["status", "diff", "log", "branches", "list_prs", "list_issues", "pr_diff"].includes(ghAction)) {
                return `Blocked: github_workflow action "${ghAction}" mutates repository state and is disabled in ${execMode.toUpperCase()} mode.`;
              }
            } else if (normalizedName === "manage_secrets") {
              const secAction = String(args.action || "list").toLowerCase();
              if (secAction !== "list") {
                return `Blocked: manage_secrets action "${secAction}" is disabled in ${execMode.toUpperCase()} mode.`;
              }
            } else if (normalizedName === "mcp_tools") {
              const mcpAction = String(args.action || "list").toLowerCase();
              if (mcpAction !== "list") {
                return `Blocked: mcp_tools action "${mcpAction}" is disabled in ${execMode.toUpperCase()} mode.`;
              }
            } else if (normalizedName === "integration_action") {
              return `Blocked: integration_action is disabled in ${execMode.toUpperCase()} mode.`;
            } else if (normalizedName === "run_command" && execMode === "review") {
              const cmd = String(args.command || "").trim();
              const isReadOnlyCheck =
                /^(git\s+(status|diff|log|branch|show)|ls\b|cat\b|head\b|tail\b|wc\b|rg\b|grep\b|find\b|pwd\b|npx\s+(tsc\s+--noEmit|eslint)|npm\s+run\s+(lint|typecheck|check|test)|node\s+--check|pytest\b|pyright\b)/i.test(
                  cmd,
                ) && !/[>;]|&&\s*(rm|mv|cp|mkdir|touch|git\s+(commit|push|reset|checkout)|npm\s+i)/i.test(cmd);
              if (!isReadOnlyCheck) {
                return `Blocked: In REVIEW mode, run_command only permits read-only inspection or static check commands (git status/diff/log, tsc --noEmit, eslint, rg, node --check, tests). Switch to Agent or Debug mode to run mutating commands.`;
              }
            }
          }
          if (!webSearchEnabled && (normalizedName === "web_search" || normalizedName === "crawl_url")) {
            return `Blocked: Web Search is disabled in workspace settings. Answer from local workspace files or ask the user to enable Web Search.`;
          }
          if (!memoryEnabled && (normalizedName === "read_project_memory" || normalizedName === "update_project_memory")) {
            return `Blocked: Project Memory is disabled in workspace settings.`;
          }

          const budgetState = usageTracker.checkBudget();
          if (budgetState.exceeded) {
            budgetStopReason = budgetState.reason;
            appendAuditEvent({
              taskId,
              conversationId,
              projectSlug: currentActiveSlug,
              userId: scopedUserId,
              category: "budget",
              action: normalizedName,
              status: "blocked",
              summary: budgetState.reason || "Execution budget exhausted",
            });
            return `Budget limit reached: ${budgetState.reason}. Stopping further tool calls cleanly with workspace preserved.`;
          }

          const repeatCheck = verificationLoop.checkBeforeTool(normalizedName, args);
          if (repeatCheck.blocked) {
            appendAuditEvent({
              taskId,
              conversationId,
              projectSlug: currentActiveSlug,
              userId: scopedUserId,
              category: "recovery",
              action: normalizedName,
              status: "blocked",
              summary: repeatCheck.reason || "Blocked identical failing retry",
            });
            return repeatCheck.reason || "Blocked repeated identical failing tool call.";
          }

          // Run configured `.gyra/hooks.json` preToolUse hooks (if any)
          const preHook = await runWorkspaceHooks({
            slug: currentActiveSlug,
            event: "preToolUse",
            toolName: normalizedName,
            autonomy,
            filePath: typeof args.path === "string" ? args.path : undefined,
            taskId,
            conversationId,
            userId: scopedUserId,
          });
          if (preHook.blocked) {
            return preHook.blockReason || `Blocked by preToolUse hook on ${normalizedName}.`;
          }
          usageTracker.recordToolCall();

          const callStartedEpoch = Date.now();
          let targetSlug = currentActiveSlug;
          try {
            targetSlug = resolveTargetSlug(args.project);
          } catch (isolationErr) {
            const isoMsg =
              isolationErr instanceof Error
                ? isolationErr.message
                : "Cross-conversation workspace access blocked.";
            telemetry.recordToolExecution({
              toolName: normalizedName,
              projectSlug: currentActiveSlug,
              startedEpoch: callStartedEpoch,
              ok: false,
              args,
              outputSummary: isoMsg,
            });
            return `Blocked: ${isoMsg}`;
          }

          const safePublicArgs =
            normalizedName === "manage_secrets" && typeof args.value === "string"
              ? { ...args, value: "[ENCRYPTED_IN_VAULT]" }
              : args;

          // Tool-level idempotency guard: prevent duplicate execution of already-completed mutating ops on retry/fallback
          if (!IDEMPOTENT_TOOLS.has(normalizedName)) {
            const priorCompleted = findCompletedToolOp(taskId, normalizedName, safePublicArgs);
            if (priorCompleted) {
              return `[Deduplicated — already completed earlier in this task]: ${priorCompleted.resultSummary || `${normalizedName} succeeded`}`;
            }
          }

          const callId = existingCallId || `tc-${normalizedName}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          emittedAnyOutput = true;
          recordDurableToolOpStart({
            id: callId,
            taskId,
            toolName: normalizedName,
            projectSlug: targetSlug,
            args: safePublicArgs,
            idempotent: IDEMPOTENT_TOOLS.has(normalizedName),
          });
          send({
            type: EventType.TOOL_CALL_START,
            toolCallId: callId,
            toolName: normalizedName,
            args: safePublicArgs,
          });

          const finishTool = (resultObj: Record<string, unknown>, textReturn: string) => {
            const ok = resultObj.ok !== false && resultObj.passed !== false;
            verificationLoop.recordToolOutcome(normalizedName, args, ok, ok ? undefined : textReturn);
            recordDurableToolOpFinish({
              id: callId,
              ok,
              resultSummary: textReturn,
            });
            const auditCat =
              normalizedName === "run_command"
                ? "command"
                : normalizedName === "write_file" ||
                    normalizedName === "edit_file" ||
                    normalizedName === "multi_edit_file" ||
                    normalizedName === "delete_file" ||
                    normalizedName === "move_file"
                  ? "file"
                  : normalizedName === "run_tests" || normalizedName === "run_diagnostics"
                    ? "test"
                    : normalizedName === "git_checkpoint" || normalizedName === "rollback_checkpoint"
                      ? "checkpoint"
                      : normalizedName === "spawn_subagent" || normalizedName === "spawn_parallel_subagents"
                        ? "subagent"
                        : "tool";
            appendAuditEvent({
              taskId,
              conversationId,
              projectSlug: targetSlug,
              userId: scopedUserId,
              category: auditCat,
              action: normalizedName,
              status: ok ? "ok" : "error",
              summary: textReturn.slice(0, 320),
              details: {
                toolCallId: callId,
                durationMs: Date.now() - callStartedEpoch,
                args: safePublicArgs,
              },
            });
            telemetry.recordToolExecution({
              toolName: normalizedName,
              projectSlug: targetSlug,
              startedEpoch: callStartedEpoch,
              ok,
              args,
              outputSummary: textReturn,
            });
            emitMetricsSnapshot();
            send({
              type: EventType.TOOL_CALL_RESULT,
              toolCallId: callId,
              toolName: normalizedName,
              result: { project: targetSlug, ...resultObj },
            });
            send({ type: EventType.TOOL_CALL_END, toolCallId: callId });
            // Fire non-blocking postEdit / postToolUse hooks when `.gyra/hooks.json` exists
            if (ok && (normalizedName === "write_file" || normalizedName === "edit_file" || normalizedName === "multi_edit_file")) {
              void runWorkspaceHooks({
                slug: targetSlug,
                event: "postEdit",
                toolName: normalizedName,
                autonomy,
                filePath: typeof resultObj.path === "string" ? resultObj.path : undefined,
                taskId,
                conversationId,
                userId: scopedUserId,
              }).catch(() => null);
            }
            const liveSteerNote = pullLiveSteeringNote();
            return liveSteerNote ? `${textReturn}\n${liveSteerNote}` : textReturn;
          };

          try {
            switch (normalizedName) {
              case "create_project": {
                const rawName = String(args.name ?? `project-${Date.now().toString().slice(-4)}`);
                const validTemplates = new Set([
                  "web_app",
                  "api_service",
                  "crawler_bot",
                  "blank",
                  "python_service",
                  "fullstack_monorepo",
                ]);
                const tmpl = (
                  typeof args.template === "string" && validTemplates.has(args.template)
                    ? args.template
                    : "web_app"
                ) as
                  | "web_app"
                  | "api_service"
                  | "crawler_bot"
                  | "blank"
                  | "python_service"
                  | "fullstack_monorepo";
                const shouldActivate = args.setActive !== false;
                let safeCreateName = rawName;
                if (isProjectOwnedByOtherUser(scopedUserId, safeCreateName)) {
                  safeCreateName = `${sanitizeProjectSlug(rawName)}-${(scopedUserId || "ws").slice(0, 6)}`;
                }
                const created = createVpsProjectOnDisk(safeCreateName, tmpl);
                if (scopedUserId) {
                  assignProjectOwner(created.slug, scopedUserId);
                }
                if (conversationId) {
                  registerProjectInConversation(conversationId, created.slug, {
                    setActive: shouldActivate,
                  });
                }
                if (shouldActivate) {
                  currentActiveSlug = created.slug;
                }
                targetSlug = created.slug;
                telemetry.recordProjectTouched(created.slug);
                const createdFiles = readWorkspaceFilesOnDisk(created.slug);
                const createdDirs = listWorkspaceDirectoriesOnDisk(created.slug);
                send({
                  type: EventType.CUSTOM,
                  name: "gyra:project_created",
                  value: {
                    project: created,
                    files: createdFiles,
                    directories: createdDirs,
                    setActive: shouldActivate,
                    conversationId,
                  },
                });
                return finishTool(
                  {
                    ok: true,
                    slug: created.slug,
                    rootPath: created.rootPath,
                    active: currentActiveSlug === created.slug,
                  },
                  `Created isolated project "${created.slug}" at ${created.rootPath} (template: ${tmpl}).${
                    shouldActivate
                      ? ` Active project is now "${created.slug}".`
                      : ` Pass project="${created.slug}" to operate on it.`
                  }`,
                );
              }

              case "list_workspace_projects": {
                const convProjects = listConversationProjectsOnDisk(conversationId || undefined, currentActiveSlug);
                const runningMap = new Map(listRunningWorkspacePreviews().map((p) => [p.slug, p]));
                const rows = convProjects.map((p) => {
                  const live = runningMap.get(p.slug);
                  const fileCount = Object.keys(readWorkspaceFilesOnDisk(p.slug, 150)).length;
                  return {
                    slug: p.slug,
                    rootPath: p.rootPath,
                    isActive: p.slug === currentActiveSlug,
                    files: fileCount,
                    serverStatus: live?.running ? `RUNNING on ${live.localUrl} (HTTP ${live.httpStatus ?? 200}, proxy ${live.proxyPath})` : "STOPPED",
                    port: live?.port ?? null,
                  };
                });
                const summaryLines = rows
                  .map(
                    (r) =>
                      `- ${r.slug}${r.isActive ? " [ACTIVE]" : ""} (${r.rootPath}, ${r.files} files) — ${r.serverStatus}`,
                  )
                  .join("\n");
                return finishTool(
                  { ok: true, count: rows.length, projects: rows },
                  `Conversation Workspace Projects (${rows.length}):\n${summaryLines || "(none)"}`,
                );
              }

              case "create_directory": {
                const target = prefixPath(String(args.path ?? ""));
                const createdRel = createWorkspaceDirectoryOnDisk(targetSlug, target);
                send({
                  type: EventType.CUSTOM,
                  name: "gyra:directory_created",
                  value: { project: targetSlug, path: createdRel },
                });
                return finishTool(
                  { ok: true, path: createdRel },
                  `Created directory ${createdRel} in /workspace/${targetSlug}`,
                );
              }

              case "move_file": {
                const fromPath = prefixPath(String(args.from ?? args.path ?? ""));
                const toPath = prefixPath(String(args.to ?? args.newPath ?? ""));
                const movedRel = renameWorkspaceFileOnDisk(targetSlug, fromPath, toPath);
                send({
                  type: EventType.CUSTOM,
                  name: "gyra:file_moved",
                  value: { project: targetSlug, from: fromPath, to: movedRel },
                });
                return finishTool(
                  { ok: true, from: fromPath, to: movedRel },
                  `Moved ${fromPath} -> ${movedRel} in /workspace/${targetSlug}`,
                );
              }

              case "copy_file": {
                const fromPath = prefixPath(String(args.from ?? args.path ?? ""));
                const toPath = prefixPath(String(args.to ?? args.newPath ?? ""));
                const fromProjRaw = typeof args.fromProject === "string" && args.fromProject.trim()
                  ? sanitizeProjectSlug(args.fromProject.trim())
                  : undefined;
                if (fromProjRaw && scopedUserId && !canUserAccessProject(scopedUserId, fromProjRaw)) {
                  return finishTool(
                    { ok: false, error: "Access denied to source project." },
                    `Access denied to source project /workspace/${fromProjRaw}`,
                  );
                }
                const copied = copyWorkspaceFileOnDisk(targetSlug, fromPath, toPath, fromProjRaw);
                send({
                  type: EventType.CUSTOM,
                  name: "gyra:file_written",
                  value: { project: targetSlug, path: copied.to },
                });
                return finishTool(
                  { ok: true, ...copied },
                  `Copied ${copied.fromProject}/${copied.from} -> /workspace/${copied.toProject}/${copied.to}${
                    copied.isDirectory ? " (directory)" : ` (${(copied.byteSize / 1024).toFixed(1)} KB)`
                  }`,
                );
              }

              case "list_sandbox_assets": {
                const folder = typeof args.folder === "string" ? args.folder : undefined;
                const kind = typeof args.kind === "string" ? args.kind : undefined;
                const mediaOnly = Boolean(args.mediaOnly);
                const maxAssets = typeof args.limit === "number" ? args.limit : 400;
                const scan = listSandboxAssetsOnDisk(targetSlug, {
                  folder,
                  kind,
                  mediaOnly,
                  maxAssets,
                });
                const summaryLines = Object.entries(scan.folderSummary)
                  .slice(0, 24)
                  .map(([dir, counts]) => {
                    const desc = Object.entries(counts)
                      .map(([k, n]) => `${n} ${k}`)
                      .join(", ");
                    return `  ${dir}/: ${desc}`;
                  });
                const assetLines = scan.assets.slice(0, 200).map((a) => {
                  const dim = a.width && a.height ? ` ${a.width}x${a.height}` : "";
                  const kb = (a.byteSize / 1024).toFixed(1);
                  return `- ${a.path} [${a.kind}${dim}, ${kb} KB] raw=${a.rawUrl}${a.publicHref ? ` web=${a.publicHref}` : ""}`;
                });
                const body = [
                  `Sandbox /workspace/${targetSlug}: ${scan.totalScanned} total files scanned (${scan.assets.length} matching assets).`,
                  summaryLines.length > 0 ? `Folders:\n${summaryLines.join("\n")}` : "",
                  assetLines.length > 0 ? `Assets:\n${assetLines.join("\n")}` : "(no matching assets found)",
                ]
                  .filter(Boolean)
                  .join("\n\n");
                return finishTool(
                  {
                    ok: true,
                    totalScanned: scan.totalScanned,
                    count: scan.assets.length,
                    folderSummary: scan.folderSummary,
                    assets: scan.assets.slice(0, 120),
                  },
                  body,
                );
              }

              case "query_database": {
                const sql = String(args.sql ?? "");
                const dbPath = typeof args.dbPath === "string" ? args.dbPath : "data/app.db";
                const qParams = Array.isArray(args.params)
                  ? (args.params as Array<string | number | boolean | null>)
                  : undefined;
                const dbRes = await executeWorkspaceSqlite({
                  projectSlug: targetSlug,
                  dbPath,
                  sql,
                  queryParams: qParams,
                });
                if (!dbRes.ok) {
                  return finishTool(
                    { ok: false, dbPath: dbRes.dbPath, error: dbRes.error },
                    `SQLite error on ${dbRes.publicDbPath}: ${dbRes.error}`,
                  );
                }
                const tableNames = dbRes.tables.map((t) => t.name).join(", ") || "(no tables)";
                const rowsText =
                  dbRes.statementType === "select"
                    ? `Returned ${dbRes.rowCount} row(s):\n${JSON.stringify(dbRes.rows.slice(0, 40), null, 2)}`
                    : `Executed ${dbRes.statementType} (${dbRes.changes} change(s)).`;
                return finishTool(
                  {
                    ok: true,
                    dbPath: dbRes.dbPath,
                    statementType: dbRes.statementType,
                    rowCount: dbRes.rowCount,
                    changes: dbRes.changes,
                    tables: dbRes.tables.map((t) => t.name),
                  },
                  `Database: ${dbRes.publicDbPath} (${dbRes.durationMs}ms)\nTables: ${tableNames}\n${rowsText}`,
                );
              }

              case "web_search": {
                const q = String(args.query ?? "");
                const mode =
                  args.mode === "npm" || args.mode === "docs" ? args.mode : "general";
                emitPhase("awaiting_external_service");
                const research = await performLiveWebResearch({ query: q, mode });
                emitPhase("active");
                const npmLine = research.npmPackage
                  ? `NPM Registry Check (${research.verifiedAt}): ${research.npmPackage.name}@${research.npmPackage.latestVersion ?? "unknown"}${
                      research.npmPackage.deprecated
                        ? ` [DEPRECATED: ${research.npmPackage.deprecated}]`
                        : " [Active / Not Deprecated]"
                    }${research.npmPackage.publishedAt ? ` (published ${research.npmPackage.publishedAt.slice(0, 10)})` : ""}\n`
                  : "";
                const hitLines =
                  research.results.length > 0
                    ? research.results
                        .map(
                          (h, idx) =>
                            `${idx + 1}. [${h.sourceType}] ${h.title}\n   URL: ${h.url}\n   ${h.snippet}`,
                        )
                        .join("\n")
                    : "No external search results returned.";
                return finishTool(
                  {
                    ok: research.ok,
                    query: q,
                    verifiedAt: research.verifiedAt,
                    resultCount: research.results.length,
                    npmLatest: research.npmPackage?.latestVersion ?? null,
                    results: research.results.slice(0, 6).map((h) => ({
                      title: h.title,
                      url: h.url,
                      sourceType: h.sourceType,
                      snippet: h.snippet,
                    })),
                  },
                  `Web Research Verified At ${research.verifiedAt} for "${q}":\n${npmLine}${hitLines}`,
                );
              }

              case "inspect_project": {
                const intel = await inspectWorkspaceProject(targetSlug);
                return finishTool(
                  {
                    framework: intel.frameworkLabel,
                    files: intel.totalFiles,
                    packageManager: intel.packageManager,
                    scripts: Object.keys(intel.scripts),
                  },
                  formatProjectIntelBriefing(intel),
                );
              }

              case "list_files": {
                const pref = typeof args.prefix === "string" ? args.prefix.replace(/^\/+/, "") : "";
                const scan = listSandboxAssetsOnDisk(targetSlug, {
                  folder: pref || undefined,
                  maxAssets: 800,
                });
                const files = readWorkspaceFilesOnDisk(targetSlug, 500);
                const entries = scan.assets.map((a) => {
                  const vf = files[a.path];
                  if (a.kind === "code" || a.kind === "data") {
                    const lineCount = vf && !vf.isBinary ? vf.content.split("\n").length : 0;
                    return lineCount > 0
                      ? `${a.path} (${lineCount} lines)`
                      : `${a.path} (${(a.byteSize / 1024).toFixed(1)} KB)`;
                  }
                  const dim = a.width && a.height ? ` ${a.width}x${a.height}` : "";
                  return `${a.path} [${a.kind}${dim}, ${(a.byteSize / 1024).toFixed(1)} KB -> ${a.rawUrl}]`;
                });
                return finishTool(
                  { count: entries.length, totalScanned: scan.totalScanned, files: entries.slice(0, 300) },
                  entries.length > 0 ? entries.slice(0, 300).join("\n") : "(empty workspace)",
                );
              }

              case "read_file": {
                const target = prefixPath(String(args.path ?? ""));
                const startLine = typeof args.startLine === "number" ? args.startLine : undefined;
                const endLine = typeof args.endLine === "number" ? args.endLine : undefined;
                const binAsset = listSandboxAssetsOnDisk(targetSlug, {
                  folder: target,
                  maxAssets: 5,
                }).assets.find((a) => a.path === target);
                if (
                  binAsset &&
                  ["image", "video", "audio", "pdf", "font", "archive"].includes(binAsset.kind)
                ) {
                  const dim = binAsset.width && binAsset.height ? `${binAsset.width}x${binAsset.height}px` : "unknown dimensions";
                  const kb = (binAsset.byteSize / 1024).toFixed(1);
                  return finishTool(
                    {
                      path: binAsset.path,
                      exists: true,
                      isBinary: true,
                      kind: binAsset.kind,
                      byteSize: binAsset.byteSize,
                      width: binAsset.width ?? null,
                      height: binAsset.height ?? null,
                      rawUrl: binAsset.rawUrl,
                      publicHref: binAsset.publicHref ?? null,
                    },
                    `Binary ${binAsset.kind} asset: /workspace/${targetSlug}/${binAsset.path} (${dim}, ${kb} KB)\nServable URL: ${binAsset.rawUrl}${
                      binAsset.publicHref ? `\nPublic web path: ${binAsset.publicHref}` : ""
                    }\nTip: Use copy_file/move_file to place it under public/ if needed, or reference ${binAsset.publicHref ?? binAsset.rawUrl} directly.`,
                  );
                }
                const res = readWorkspaceFileRange(targetSlug, target, startLine, endLine);
                if (!res.exists) {
                  return finishTool({ path: target, exists: false }, `File not found: ${target}`);
                }
                return finishTool(
                  {
                    path: res.path,
                    exists: true,
                    lines: res.totalLines,
                    range: `${res.startLine}-${res.endLine}`,
                  },
                  `File: /workspace/${targetSlug}/${res.path} (lines ${res.startLine}-${res.endLine} of ${res.totalLines})\n${res.formatted}`,
                );
              }

              case "search_code": {
                const q = String(args.query ?? "");
                const res = await searchWorkspaceCode(targetSlug, q, {
                  glob: typeof args.glob === "string" ? args.glob : undefined,
                  caseSensitive: Boolean(args.caseSensitive),
                });
                const formatted =
                  res.matches.length > 0
                    ? res.matches.map((m) => `${m.file}:${m.line}:${m.column}: ${m.text}`).join("\n")
                    : `No matches found for "${q}".`;
                return finishTool(
                  { query: q, totalMatches: res.totalMatches },
                  formatted.slice(0, 10_000),
                );
              }

              case "find_symbol": {
                const q = typeof args.query === "string" ? args.query : undefined;
                const res = findWorkspaceSymbols(targetSlug, q);
                const formatted =
                  res.symbols.length > 0
                    ? res.symbols
                        .slice(0, 50)
                        .map((s) => `${s.kind} ${s.name} — ${s.file}:${s.line} (${s.signature})`)
                        .join("\n")
                    : "No matching symbols found.";
                return finishTool({ totalSymbols: res.totalSymbols }, formatted);
              }

              case "edit_file": {
                const target = prefixPath(String(args.path ?? ""));
                const rawEdits = Array.isArray(args.edits)
                  ? (args.edits as Array<{ find?: string; replace?: string }>)
                  : typeof args.find === "string"
                    ? [{ find: String(args.find), replace: String(args.replace ?? "") }]
                    : [];
                if (rawEdits.length === 0) {
                  return finishTool({ ok: false, path: target }, "Error: edit_file requires edits: [{ find, replace }].");
                }
                const cleanEdits = rawEdits.map((e) => ({
                  find: String(e.find ?? ""),
                  replace: String(e.replace ?? ""),
                }));
                for (const ed of cleanEdits) {
                  const secScan = scanTextForSecrets(ed.replace, target);
                  if (!secScan.clean) {
                    const summary = secScan.findings
                      .slice(0, 4)
                      .map((f) => `${f.kind} (${f.preview}) at line ${f.line}`)
                      .join("; ");
                    appendAuditEvent({
                      taskId,
                      conversationId,
                      projectSlug: targetSlug,
                      userId: scopedUserId,
                      category: "security",
                      action: "secret_leak_blocked",
                      status: "blocked",
                      summary: `Blocked hardcoded secret in edit_file(${target}): ${summary}`,
                    });
                    return finishTool(
                      { ok: false, path: target, securityBlocked: true, findings: secScan.findings },
                      `Blocked: Hardcoded secret(s) detected in edit to ${target}: ${summary}. Never hardcode API keys, private keys, or credentials in source files—reference process.env.<KEY> and use request_env_var or manage_secrets instead.`,
                    );
                  }
                }
                const cpId = await ensureAutoTurnCheckpoint(targetSlug);
                const existingCheck = readWorkspaceFileRange(targetSlug, target, 1, 5);
                const info =
                  !existingCheck.exists && cleanEdits.length === 1 && cleanEdits[0].find === ""
                    ? {
                        ...writeWorkspaceFileOnDisk(targetSlug, target, cleanEdits[0].replace),
                        content: cleanEdits[0].replace,
                      }
                    : editWorkspaceFileOnDisk(targetSlug, target, cleanEdits);
                if (cpId) recordCheckpointTouchedFile(targetSlug, cpId, info.path);
                telemetry.recordFileChange(targetSlug, info.path, info.additions, info.deletions);
                verificationLoop.recordCodeMutation(info.path);
                invalidateIndexedFile(targetSlug, info.path);
                invalidateWorkspaceLspCache(targetSlug);
                send({
                  type: EventType.CUSTOM,
                  name: "gyra:file_updated",
                  value: {
                    project: targetSlug,
                    path: info.path,
                    content: info.content,
                    additions: info.additions,
                    deletions: info.deletions,
                    diff: info.diff,
                  },
                });
                const postDiag = /\.(m?js|cjs|tsx?|json|py)$/i.test(info.path)
                  ? await runWorkspaceDiagnostics(targetSlug)
                  : null;
                if (postDiag) {
                  verificationLoop.recordDiagnosticsResult(
                    postDiag.errorCount,
                    postDiag.diagnostics
                      .slice(0, 12)
                      .map((d) => `${d.file}:${d.line} ${d.message}`)
                      .join("\n"),
                  );
                }
                const fileErrs = postDiag
                  ? postDiag.diagnostics.filter((d) => d.file === info.path && d.severity === "error")
                  : [];
                const diagSuffix =
                  fileErrs.length > 0
                    ? `\n⚠️ SYNTAX DIAGNOSTIC IN ${info.path}: ${fileErrs.map((d) => `line ${d.line}: ${d.message}`).join("; ")}\nCurrent file lines:\n${readWorkspaceFileRange(targetSlug, info.path, 1, 120).formatted}\nFix the syntax error immediately.`
                    : "";
                return finishTool(
                  {
                    ok: true,
                    path: info.path,
                    additions: info.additions,
                    deletions: info.deletions,
                    diff: info.diff,
                    syntaxClean: fileErrs.length === 0,
                  },
                  `Edited /workspace/${targetSlug}/${info.path} (+${info.additions} -${info.deletions})\n${info.diff.slice(0, 2600)}${diagSuffix}`,
                );
              }

              case "write_file": {
                const target = prefixPath(String(args.path ?? ""));
                const content = String(args.content ?? "");
                const secScan = scanTextForSecrets(content, target);
                if (!secScan.clean) {
                  const summary = secScan.findings
                    .slice(0, 4)
                    .map((f) => `${f.kind} (${f.preview}) at line ${f.line}`)
                    .join("; ");
                  appendAuditEvent({
                    taskId,
                    conversationId,
                    projectSlug: targetSlug,
                    userId: scopedUserId,
                    category: "security",
                    action: "secret_leak_blocked",
                    status: "blocked",
                    summary: `Blocked hardcoded secret in write_file(${target}): ${summary}`,
                  });
                  return finishTool(
                    { ok: false, path: target, securityBlocked: true, findings: secScan.findings },
                    `Blocked: Hardcoded secret(s) detected in ${target}: ${summary}. Reference process.env.<KEY> and use request_env_var or manage_secrets to store real values in the encrypted Secrets Vault.`,
                  );
                }
                const cpId = await ensureAutoTurnCheckpoint(targetSlug);
                const info = writeWorkspaceFileOnDisk(targetSlug, target, content);
                if (cpId) recordCheckpointTouchedFile(targetSlug, cpId, info.path);
                telemetry.recordFileChange(targetSlug, info.path, info.additions, info.deletions);
                verificationLoop.recordCodeMutation(info.path);
                invalidateIndexedFile(targetSlug, info.path);
                invalidateWorkspaceLspCache(targetSlug);
                send({
                  type: EventType.CUSTOM,
                  name: "gyra:file_updated",
                  value: {
                    project: targetSlug,
                    path: info.path,
                    content,
                    additions: info.additions,
                    deletions: info.deletions,
                    diff: info.diff,
                  },
                });
                const postDiag = /\.(m?js|cjs|tsx?|json|py)$/i.test(info.path)
                  ? await runWorkspaceDiagnostics(targetSlug)
                  : null;
                if (postDiag) {
                  verificationLoop.recordDiagnosticsResult(
                    postDiag.errorCount,
                    postDiag.diagnostics
                      .slice(0, 12)
                      .map((d) => `${d.file}:${d.line} ${d.message}`)
                      .join("\n"),
                  );
                }
                const fileErrs = postDiag
                  ? postDiag.diagnostics.filter((d) => d.file === info.path && d.severity === "error")
                  : [];
                const diagSuffix =
                  fileErrs.length > 0
                    ? `\n⚠️ SYNTAX DIAGNOSTIC IN ${info.path}: ${fileErrs.map((d) => `line ${d.line}: ${d.message}`).join("; ")} — fix immediately.`
                    : "";
                return finishTool(
                  {
                    ok: true,
                    path: info.path,
                    additions: info.additions,
                    deletions: info.deletions,
                    diff: info.diff,
                    syntaxClean: fileErrs.length === 0,
                  },
                  `Wrote /workspace/${targetSlug}/${info.path} (+${info.additions} -${info.deletions})${diagSuffix}`,
                );
              }

              case "delete_file": {
                const target = prefixPath(String(args.path ?? ""));
                if (autonomy === "supervised") {
                  emitPhase("waiting_approval");
                  const reqItem = requestApproval({
                    projectSlug: targetSlug,
                    kind: "delete_file",
                    title: `Delete ${target}`,
                    detail: "Supervised mode requires approval before deleting workspace files.",
                    paths: [target],
                  });
                  send({ type: EventType.CUSTOM, name: "gyra:approval_requested", value: reqItem });
                  const decision = await waitForApproval(reqItem.id, 120_000, taskSignal);
                  emitPhase("active");
                  if (!decision || decision.status !== "approved") {
                    return finishTool(
                      { ok: false, path: target, denied: true },
                      `User denied deletion of ${target} (${decision?.status ?? "expired"}).`,
                    );
                  }
                }
                deleteWorkspaceFileOnDisk(targetSlug, target);
                send({ type: EventType.CUSTOM, name: "gyra:file_deleted", value: { project: targetSlug, path: target } });
                return finishTool({ ok: true, path: target, deleted: true }, `Deleted /workspace/${targetSlug}/${target}`);
              }

              case "run_diagnostics": {
                const diag = await runWorkspaceDiagnostics(targetSlug);
                const details =
                  diag.diagnostics.length === 0
                    ? `Diagnostics passed in ${targetSlug} (${diag.checkedTools.join(", ") || "clean"}): 0 errors.`
                    : diag.diagnostics
                        .map((d) => `[${d.source} ${d.severity}] ${d.file}:${d.line}:${d.column} — ${d.message}`)
                        .join("\n");
                verificationLoop.recordDiagnosticsResult(diag.errorCount, details);
                const qaChecks = [
                  {
                    id: `qa-diag-${Date.now()}`,
                    label: `Static Analysis (${targetSlug})`,
                    status: diag.passed ? "pass" : "warn",
                    detail: diag.passed
                      ? "0 errors"
                      : `${diag.errorCount} error(s), ${diag.warningCount} warning(s)`,
                  },
                ];
                send({ type: EventType.CUSTOM, name: "gyra:qa_checks", value: qaChecks });
                return finishTool(
                  {
                    passed: diag.passed,
                    errorCount: diag.errorCount,
                    warningCount: diag.warningCount,
                    checkedTools: diag.checkedTools,
                  },
                  details.slice(0, 8_000),
                );
              }

              case "run_tests": {
                const customCmd = typeof args.command === "string" ? args.command : undefined;
                const suite = await runWorkspaceTests(targetSlug, customCmd);
                verificationLoop.recordTestResult({
                  passed: suite.passed,
                  skipped: suite.skipped,
                  failedCount: suite.failedCount,
                  summary: suite.rawOutput,
                });
                telemetry.recordTestSuite({
                  projectSlug: targetSlug,
                  runner: suite.runner,
                  command: suite.command,
                  passed: suite.skipped ? true : suite.passed,
                  exitCode: suite.exitCode,
                  durationMs: suite.durationMs,
                });
                send({
                  type: EventType.CUSTOM,
                  name: "gyra:qa_checks",
                  value: [
                    {
                      id: `qa-test-${Date.now()}`,
                      label: `Tests (${targetSlug} · ${suite.runner})`,
                      status: suite.skipped ? "info" : suite.passed ? "pass" : "warn",
                      detail: suite.skipped
                        ? "No test runner configured (skipped)"
                        : suite.passed
                          ? `Exit 0 (${suite.durationMs}ms)`
                          : `${suite.failedCount} failed (Exit ${suite.exitCode})`,
                    },
                  ],
                });
                return finishTool(
                  {
                    ok: suite.skipped ? true : suite.passed,
                    passed: suite.passed,
                    skipped: Boolean(suite.skipped),
                    runner: suite.runner,
                    command: suite.command,
                    exitCode: suite.exitCode,
                    durationMs: suite.durationMs,
                  },
                  `[${targetSlug}] Test Runner: ${suite.runner} (${suite.command || "none"})\nStatus: ${
                    suite.skipped ? "SKIPPED (no test runner configured)" : suite.passed ? "PASSED" : "FAILED"
                  } (Exit ${suite.exitCode} in ${suite.durationMs}ms)\n${suite.rawOutput.slice(0, 7_000)}`,
                );
              }

              case "run_command": {
                const cmd = String(args.command ?? "").trim();
                const timeoutMs = typeof args.timeoutMs === "number" ? args.timeoutMs : 60_000;
                const risk = classifyCommandRisk(cmd, autonomy);
                if (risk.blocked) {
                  return finishTool(
                    { ok: false, command: cmd, exitCode: 126, stderr: risk.reason },
                    `Blocked command: ${risk.reason}`,
                  );
                }
                if (risk.requiresApproval) {
                  emitPhase("waiting_approval");
                  const reqItem = requestApproval({
                    projectSlug: targetSlug,
                    kind: "run_command",
                    title: `Approve shell command (${targetSlug})`,
                    detail: risk.reason || "Operator approval required.",
                    command: cmd,
                  });
                  send({ type: EventType.CUSTOM, name: "gyra:approval_requested", value: reqItem });
                  const decision = await waitForApproval(reqItem.id, 120_000, taskSignal);
                  emitPhase("active");
                  send({ type: EventType.CUSTOM, name: "gyra:approval_resolved", value: decision });
                  if (!decision || decision.status !== "approved") {
                    return finishTool(
                      { ok: false, command: cmd, exitCode: 126, denied: true },
                      `Command "${cmd}" was not approved by user (${decision?.status ?? "denied"}). Do not re-run without user consent.`,
                    );
                  }
                }

                const res = await runVpsShellCommand(targetSlug, cmd, {
                  timeoutMs,
                  abortSignal: taskSignal,
                  onChunk: (streamKind, text) => {
                    telemetry.recordTerminalChunk();
                    send({
                      type: EventType.CUSTOM,
                      name: "gyra:terminal_chunk",
                      value: { toolCallId: callId, project: targetSlug, command: cmd, stream: streamKind, text },
                    });
                  },
                });
                telemetry.recordCommand(targetSlug, cmd, res.exitCode, res.durationMs);
                return finishTool(
                  {
                    ok: res.exitCode === 0,
                    command: cmd,
                    stdout: res.stdout,
                    stderr: res.stderr,
                    exitCode: res.exitCode,
                    durationMs: res.durationMs,
                    timedOut: res.timedOut,
                  },
                  `[${targetSlug}] Command: ${cmd}\nExit: ${res.exitCode}${res.timedOut ? " (TIMED OUT)" : ""} (${res.durationMs}ms)\n${[res.stdout, res.stderr].filter(Boolean).join("\n").slice(0, 8_000) || "(no output)"}`,
                );
              }

              case "manage_preview": {
                const act = String(args.action ?? "status");
                const customCmd = typeof args.command === "string" ? args.command : undefined;
                if (act === "stop") {
                  const st = stopWorkspacePreview(targetSlug);
                  send({ type: EventType.CUSTOM, name: "gyra:preview_ready", value: st });
                  return finishTool({ ...st }, `Stopped preview server for ${targetSlug}.`);
                }
                if (act === "start" || act === "restart") {
                  const st = await startWorkspacePreview(targetSlug, customCmd);
                  telemetry.recordPreview({
                    projectSlug: targetSlug,
                    port: st.port,
                    ready: st.ready,
                    httpStatus: st.httpStatus,
                    proxyPath: st.proxyPath,
                  });
                  send({ type: EventType.CUSTOM, name: "gyra:preview_ready", value: st });
                  const logTail = st.logs.slice(-20).join("\n");
                  if (!st.ready) {
                    return finishTool(
                      { ...st, ok: false, error: st.error },
                      `Preview server for ${targetSlug} failed readiness check: ${st.error}\nRecent logs:\n${logTail}`,
                    );
                  }
                  return finishTool(
                    { ...st, ok: true },
                    `Preview server for "${targetSlug}" RUNNING on port ${st.port} (HTTP ${st.httpStatus})!\n- Local service/browser URL: ${st.localUrl}\n- User preview URL in Vinsin Preview tab: ${st.proxyPath}\nLogs:\n${logTail}`,
                  );
                }
                const st = await getWorkspacePreviewStatus(targetSlug);
                return finishTool(
                  { ...st },
                  `[${targetSlug}] Preview Status: ${st.status} · Port: ${st.port ?? "none"} · Local URL: ${st.localUrl ?? "none"}\nLogs:\n${st.logs.slice(-25).join("\n")}`,
                );
              }

              case "browser_navigate": {
                let targetUrl = String(args.url ?? "").trim();
                const currentPreview = await getWorkspacePreviewStatus(targetSlug);
                // Convenience rewrite if model passes relative path or proxy path or wrong localhost port
                if (
                  currentPreview.localUrl &&
                  (targetUrl.startsWith("/") ||
                    targetUrl.includes("/api/coding/preview-proxy/") ||
                    /^https?:\/\/(localhost|127\.0\.0\.1)(:3000)?(\/|$)/i.test(targetUrl))
                ) {
                  const parsedPath = targetUrl.startsWith("/")
                    ? targetUrl.replace(`/api/coding/preview-proxy/${targetSlug}`, "")
                    : new URL(targetUrl).pathname + new URL(targetUrl).search;
                  targetUrl = `${currentPreview.localUrl}${parsedPath.startsWith("/") ? parsedPath : `/${parsedPath}`}`;
                }

                const res = await fetch(`${BROWSER_USE_BASE}/session/navigate`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ url: targetUrl, session: targetSlug }),
                });
                const data = (await res.json()) as {
                  url?: string;
                  title?: string;
                  frame?: string;
                  visibleText?: string;
                  elements?: Array<Record<string, unknown>>;
                  consoleLogs?: Array<{ level: string; message: string }>;
                  networkRequests?: Array<{ status: number; url: string; method: string }>;
                  detail?: string;
                };
                if (!res.ok) {
                  return finishTool({ ok: false, url: targetUrl, error: data.detail }, `Navigation failed: ${data.detail}`);
                }
                const errs = (data.consoleLogs ?? []).filter((c) => c.level === "error");
                const failedNet = (data.networkRequests ?? []).filter((n) => n.status >= 400);
                send({
                  type: EventType.CUSTOM,
                  name: "gyra:browser_frame",
                  value: {
                    project: targetSlug,
                    url: data.url,
                    title: data.title,
                    frame: data.frame,
                    elementsCount: (data.elements ?? []).length,
                    consoleErrors: errs.length,
                  },
                });
                const elemLines = (data.elements ?? [])
                  .slice(0, 30)
                  .map(
                    (e) =>
                      `[${e.index}] <${e.tag}${e.type ? ` type="${e.type}"` : ""}> "${e.label}"${e.value ? ` value="${e.value}"` : ""}`,
                  )
                  .join("\n");
                return finishTool(
                  {
                    ok: true,
                    url: data.url,
                    title: data.title,
                    consoleErrors: errs.length,
                    failedRequests: failedNet.length,
                  },
                  `Opened ${data.url} — Title: "${data.title}"\nConsole Errors: ${errs.length}${errs.length ? ` (${errs.map((e) => e.message).join("; ")})` : ""}\nFailed HTTP Requests: ${failedNet.length}\nVisible Text:\n${(data.visibleText ?? "").slice(0, 1400)}\n\nInteractive Elements:\n${elemLines || "(none)"}`,
                );
              }

              case "browser_inspect": {
                const res = await fetch(
                  `${BROWSER_USE_BASE}/session/state?session=${encodeURIComponent(targetSlug)}`,
                  { cache: "no-store" },
                );
                const data = (await res.json()) as {
                  url?: string;
                  title?: string;
                  frame?: string;
                  visibleText?: string;
                  elements?: Array<Record<string, unknown>>;
                  consoleLogs?: Array<{ level: string; message: string }>;
                  networkRequests?: Array<{ status: number; url: string; method: string }>;
                };
                const errs = (data.consoleLogs ?? []).filter((c) => c.level === "error");
                const failedNet = (data.networkRequests ?? []).filter((n) => n.status >= 400);
                send({
                  type: EventType.CUSTOM,
                  name: "gyra:browser_frame",
                  value: {
                    project: targetSlug,
                    url: data.url,
                    title: data.title,
                    frame: data.frame,
                    elementsCount: (data.elements ?? []).length,
                    consoleErrors: errs.length,
                  },
                });
                const elemLines = (data.elements ?? [])
                  .slice(0, 35)
                  .map(
                    (e) =>
                      `[${e.index}] <${e.tag}${e.type ? ` type="${e.type}"` : ""}${e.name ? ` name="${e.name}"` : ""}> "${e.label}"${e.value ? ` value="${e.value}"` : ""}`,
                  )
                  .join("\n");
                return finishTool(
                  {
                    url: data.url,
                    title: data.title,
                    elementsCount: (data.elements ?? []).length,
                    consoleErrors: errs.length,
                    failedRequests: failedNet.length,
                  },
                  `Current Page: ${data.url} ("${data.title}")\nConsole Errors (${errs.length}): ${errs.map((e) => e.message).join(" | ") || "none"}\nFailed Requests (${failedNet.length}): ${failedNet.map((n) => `${n.method} ${n.url} -> ${n.status}`).join(" | ") || "none"}\nVisible Text:\n${(data.visibleText ?? "").slice(0, 1500)}\n\nInteractive Elements:\n${elemLines || "(none)"}`,
                );
              }

              case "browser_interact": {
                const res = await fetch(`${BROWSER_USE_BASE}/session/interact`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    session: targetSlug,
                    action: String(args.action ?? "click"),
                    elementIndex: typeof args.elementIndex === "number" ? args.elementIndex : undefined,
                    selector: typeof args.selector === "string" ? args.selector : undefined,
                    value: typeof args.value === "string" ? args.value : undefined,
                    pressEnter: Boolean(args.pressEnter),
                    deltaY: typeof args.deltaY === "number" ? args.deltaY : 360,
                  }),
                });
                const data = (await res.json()) as {
                  url?: string;
                  title?: string;
                  frame?: string;
                  visibleText?: string;
                  elements?: Array<Record<string, unknown>>;
                  consoleLogs?: Array<{ level: string; message: string }>;
                  detail?: string;
                };
                if (!res.ok) {
                  return finishTool(
                    { ok: false, action: args.action, error: data.detail },
                    `Browser interaction failed: ${data.detail}`,
                  );
                }
                const errs = (data.consoleLogs ?? []).filter((c) => c.level === "error");
                send({
                  type: EventType.CUSTOM,
                  name: "gyra:browser_frame",
                  value: {
                    project: targetSlug,
                    url: data.url,
                    title: data.title,
                    frame: data.frame,
                    elementsCount: (data.elements ?? []).length,
                    consoleErrors: errs.length,
                  },
                });
                const elemLines = (data.elements ?? [])
                  .slice(0, 25)
                  .map(
                    (e) =>
                      `[${e.index}] <${e.tag}${e.type ? ` type="${e.type}"` : ""}> "${e.label}"${e.value ? ` value="${e.value}"` : ""}`,
                  )
                  .join("\n");
                return finishTool(
                  {
                    ok: true,
                    action: args.action,
                    url: data.url,
                    title: data.title,
                    consoleErrors: errs.length,
                  },
                  `Executed browser ${String(args.action)} -> URL: ${data.url} ("${data.title}")\nConsole Errors: ${errs.length}${errs.length ? ` (${errs.map((e) => e.message).join("; ")})` : ""}\nVisible Text Now:\n${(data.visibleText ?? "").slice(0, 1400)}\n\nInteractive Elements:\n${elemLines}`,
                );
              }

              case "crawl_url": {
                const url = String(args.url ?? "");
                emitPhase("awaiting_external_service");
                const crawl = await runLiveWebCrawl({
                  url,
                  maxPages: typeof args.maxPages === "number" ? args.maxPages : 3,
                  jsRender: Boolean(args.jsRender),
                });
                emitPhase("active");
                send({ type: EventType.CUSTOM, name: "gyra:crawl_result", value: crawl });
                return finishTool(
                  {
                    url: crawl.targetUrl || url,
                    domain: crawl.domain,
                    pagesCount: crawl.pages.length,
                    cleanTokens: crawl.totalCleanTokens,
                    tokenReductionPct: crawl.tokenReductionPct,
                    savedFilePath: crawl.savedFilePath,
                  },
                  crawl.markdown.slice(0, 9_000),
                );
              }

              case "manage_packages": {
                const action = String(args.action ?? "list");
                if (action === "list") {
                  const out = readWorkspacePackages(targetSlug);
                  return finishTool({ ok: true, action }, JSON.stringify(out, null, 2));
                }
                if (action === "search") {
                  const out = await searchNpmRegistry(String(args.query ?? ""));
                  return finishTool({ ok: true, action }, JSON.stringify(out.slice(0, 8), null, 2));
                }
                const pkgs = Array.isArray(args.packages) ? args.packages.map(String) : [];
                if (action === "install") {
                  const out = await installWorkspacePackages(targetSlug, pkgs, Boolean(args.dev));
                  return finishTool({ ok: true, action, packages: pkgs }, `Installed ${pkgs.join(", ")} in ${targetSlug}\n${out.output.slice(0, 2000)}`);
                }
                const out = await removeWorkspacePackages(targetSlug, pkgs);
                return finishTool({ ok: true, action, packages: pkgs }, `Removed ${pkgs.join(", ")} in ${targetSlug}\n${out.output.slice(0, 2000)}`);
              }

              case "github_workflow": {
                const action = String(args.action ?? "status") as
                  | "init"
                  | "status"
                  | "diff"
                  | "branch"
                  | "commit"
                  | "push"
                  | "pull"
                  | "clone"
                  | "commit_push"
                  | "create_pr"
                  | "history"
                  | "list_prs"
                  | "pr_diff"
                  | "review_pr"
                  | "list_issues"
                  | "create_issue"
                  | "comment_issue";
                const vaultSecrets = decryptWorkspaceSecretsMap(targetSlug);
                const vaultGh = vaultSecrets.GITHUB_TOKEN || vaultSecrets.GH_TOKEN || githubToken;
                const res = await executeWorkspaceGitWorkflow({
                  slug: targetSlug,
                  action,
                  req,
                  vaultGithubToken: vaultGh,
                  branch: typeof args.branch === "string" ? args.branch : undefined,
                  message: typeof args.message === "string" ? args.message : undefined,
                  repo: typeof args.repo === "string" ? args.repo : undefined,
                  remoteUrl: typeof args.remoteUrl === "string" ? args.remoteUrl : undefined,
                  title: typeof args.title === "string" ? args.title : undefined,
                  body: typeof args.body === "string" ? args.body : undefined,
                  base: typeof args.base === "string" ? args.base : undefined,
                  pathSpec: typeof args.pathSpec === "string" ? args.pathSpec : undefined,
                  pullNumber: typeof args.pullNumber === "number" ? args.pullNumber : undefined,
                  issueNumber: typeof args.issueNumber === "number" ? args.issueNumber : undefined,
                  reviewEvent:
                    args.reviewEvent === "APPROVE" ||
                    args.reviewEvent === "REQUEST_CHANGES" ||
                    args.reviewEvent === "COMMENT"
                      ? args.reviewEvent
                      : undefined,
                });
                if (action === "create_pr" && res.ok) {
                  send({ type: EventType.CUSTOM, name: "gyra:pr_created", value: res });
                }
                return finishTool(
                  { ok: Boolean(res.ok), action, project: targetSlug },
                  JSON.stringify(res, null, 2).slice(0, 12_000),
                );
              }

              case "git_checkpoint": {
                const label = typeof args.label === "string" ? args.label : undefined;
                const cp = await createGitCheckpoint(targetSlug, label);
                return finishTool(
                  { ok: true, checkpoint_id: cp.id, commitSha: cp.commitSha, fileCount: cp.fileCount },
                  `Created Git checkpoint "${cp.id}" (${cp.label}) capturing ${cp.fileCount} files at ref ${cp.ref}.`,
                );
              }

              case "rollback_checkpoint": {
                const cpId = String(args.checkpoint_id ?? "").trim();
                const restored = await rollbackGitCheckpoint(targetSlug, cpId);
                send({
                  type: EventType.CUSTOM,
                  name: "gyra:workspace_mutated",
                  value: { project: targetSlug, checkpointRestored: restored.restored.id },
                });
                return finishTool(
                  {
                    ok: true,
                    checkpoint_id: restored.restored.id,
                    restoredCount: restored.restoredFiles.length,
                    removedExtraCount: restored.removedExtraFiles.length,
                  },
                  `Rolled back ${targetSlug} to checkpoint "${restored.restored.id}" (${restored.restored.label}): restored ${restored.restoredFiles.length} file(s), removed ${restored.removedExtraFiles.length} newer file(s).`,
                );
              }

              case "multi_edit_file": {
                const relPath = prefixPath(String(args.path ?? ""));
                const rawEdits = Array.isArray(args.edits) ? (args.edits as MultiEditHunk[]) : [];
                const hunks: MultiEditHunk[] = rawEdits.map((h) => ({
                  old_text: String(h.old_text ?? ""),
                  new_text: String(h.new_text ?? ""),
                  ...(typeof h.expected_replacements === "number"
                    ? { expected_replacements: h.expected_replacements }
                    : {}),
                }));
                for (const h of hunks) {
                  const secScan = scanTextForSecrets(h.new_text, relPath);
                  if (!secScan.clean) {
                    const summary = secScan.findings
                      .slice(0, 4)
                      .map((f) => `${f.kind} (${f.preview}) at line ${f.line}`)
                      .join("; ");
                    appendAuditEvent({
                      taskId,
                      conversationId,
                      projectSlug: targetSlug,
                      userId: scopedUserId,
                      category: "security",
                      action: "secret_leak_blocked",
                      status: "blocked",
                      summary: `Blocked hardcoded secret in multi_edit_file(${relPath}): ${summary}`,
                    });
                    return finishTool(
                      { ok: false, path: relPath, securityBlocked: true, findings: secScan.findings },
                      `Blocked: Hardcoded secret(s) detected in multi_edit_file(${relPath}): ${summary}. Use process.env.<KEY> and the Secrets Vault instead.`,
                    );
                  }
                }
                const cpId = await ensureAutoTurnCheckpoint(targetSlug);
                const res = multiEditWorkspaceFileOnDisk(targetSlug, relPath, hunks);
                if (res.ok && cpId) recordCheckpointTouchedFile(targetSlug, cpId, res.path);
                if (!res.ok) {
                  return finishTool(
                    {
                      ok: false,
                      path: res.path,
                      failedHunkIndex: res.failedHunkIndex,
                      nearestLine: res.nearestLine,
                    },
                    `multi_edit_file aborted atomically on ${res.path} (hunk #${res.failedHunkIndex + 1}): ${res.reason}\nSurrounding context (+/-5 lines near line ${res.nearestLine}):\n${res.surroundingContext}`,
                  );
                }
                telemetry.recordFileChange(targetSlug, res.path, res.additions, res.deletions);
                verificationLoop.recordCodeMutation(res.path);
                invalidateIndexedFile(targetSlug, res.path);
                invalidateWorkspaceLspCache(targetSlug);
                send({
                  type: EventType.CUSTOM,
                  name: "gyra:file_written",
                  value: {
                    project: targetSlug,
                    path: res.path,
                    additions: res.additions,
                    deletions: res.deletions,
                    diff: res.diff,
                    content: res.content,
                  },
                });
                const postMultiDiag = /\.(m?js|cjs|tsx?|json|py)$/i.test(res.path)
                  ? await runWorkspaceDiagnostics(targetSlug)
                  : null;
                const multiFileErrs = postMultiDiag
                  ? postMultiDiag.diagnostics.filter((d) => d.file === res.path && d.severity === "error")
                  : [];
                if (postMultiDiag) {
                  verificationLoop.recordDiagnosticsResult(
                    postMultiDiag.errorCount,
                    postMultiDiag.diagnostics
                      .slice(0, 12)
                      .map((d) => `${d.file}:${d.line} ${d.message}`)
                      .join("\n"),
                  );
                }
                const multiDiagSuffix =
                  multiFileErrs.length > 0
                    ? `\n⚠️ SYNTAX DIAGNOSTIC IN ${res.path}: ${multiFileErrs.map((d) => `line ${d.line}: ${d.message}`).join("; ")} — fix immediately.`
                    : "";
                const tierSummary = res.appliedHunks
                  .map((h) => `#${h.hunkIndex + 1}:${h.tier}(L${h.startLine}-L${h.endLine})`)
                  .join(", ");
                return finishTool(
                  {
                    ok: true,
                    path: res.path,
                    additions: res.additions,
                    deletions: res.deletions,
                    diff: res.diff,
                    appliedHunks: res.appliedHunks,
                    syntaxClean: multiFileErrs.length === 0,
                  },
                  `Edited /workspace/${targetSlug}/${res.path} (+${res.additions} -${res.deletions}) [${tierSummary}]\n${res.diff.slice(0, 4_000)}${multiDiagSuffix}`,
                );
              }

              case "find_references": {
                const res = await findSymbolReferences(targetSlug, {
                  symbol_name: typeof args.symbol_name === "string" ? args.symbol_name : undefined,
                  file: typeof args.file === "string" ? prefixPath(args.file) : undefined,
                  line: typeof args.line === "number" ? args.line : undefined,
                  column: typeof args.column === "number" ? args.column : undefined,
                });
                return finishTool(
                  { ok: true, symbol: res.symbol, totalReferences: res.totalReferences, engine: res.engine },
                  JSON.stringify(res, null, 2).slice(0, 10_000),
                );
              }

              case "get_hover_info": {
                const res = await getSymbolHoverInfo(targetSlug, {
                  file: prefixPath(String(args.file ?? "")),
                  line: Number(args.line ?? 1),
                  column: typeof args.column === "number" ? args.column : undefined,
                  symbol_name: typeof args.symbol_name === "string" ? args.symbol_name : undefined,
                });
                return finishTool(
                  { ok: true, symbol: res.symbol, engine: res.engine, signature: res.signature },
                  JSON.stringify(res, null, 2),
                );
              }

              case "start_daemon": {
                const cmd = String(args.command ?? "").trim();
                const name = typeof args.name === "string" ? args.name : undefined;
                const risk = classifyCommandRisk(cmd, autonomy);
                if (risk.blocked) {
                  return finishTool(
                    { ok: false, command: cmd, exitCode: 126, stderr: risk.reason },
                    `Blocked daemon command: ${risk.reason}`,
                  );
                }
                if (risk.requiresApproval) {
                  emitPhase("waiting_approval");
                  const reqItem = requestApproval({
                    projectSlug: targetSlug,
                    kind: "run_command",
                    title: `Approve background daemon (${targetSlug})`,
                    detail: risk.reason || "Operator approval required.",
                    command: cmd,
                  });
                  send({ type: EventType.CUSTOM, name: "gyra:approval_requested", value: reqItem });
                  const decision = await waitForApproval(reqItem.id, 120_000, taskSignal);
                  emitPhase("active");
                  send({ type: EventType.CUSTOM, name: "gyra:approval_resolved", value: decision });
                  if (!decision || decision.status !== "approved") {
                    return finishTool(
                      { ok: false, command: cmd, exitCode: 126, denied: true },
                      `User declined background daemon command: ${cmd}`,
                    );
                  }
                }
                const started = await startWorkspaceDaemon({ slug: targetSlug, command: cmd, name });
                return finishTool(
                  { ok: true, daemon: started.daemon },
                  JSON.stringify(started, null, 2),
                );
              }

              case "read_daemon_logs": {
                const daemonId = String(args.daemon_id ?? args.name ?? "").trim();
                const tailLines = typeof args.tail_lines === "number" ? args.tail_lines : 120;
                const streamKind =
                  args.stream === "stdout" || args.stream === "stderr" ? args.stream : "all";
                const logs = readWorkspaceDaemonLogs(targetSlug, daemonId, {
                  tailLines,
                  stream: streamKind,
                });
                return finishTool(
                  { ok: true, daemon: logs.daemon, lineCount: logs.lines.length },
                  `Daemon ${logs.daemon.id} (${logs.daemon.name}, status=${logs.daemon.status}, pid=${logs.daemon.pid}, uptime=${logs.daemon.uptimeSec}s):\n${logs.formatted || "(no output yet)"}`,
                );
              }

              case "stop_daemon": {
                const daemonId = String(args.daemon_id ?? args.name ?? "").trim();
                const stopped = await stopWorkspaceDaemon(targetSlug, daemonId);
                return finishTool(
                  { ok: true, ...stopped },
                  `Stopped daemon ${stopped.daemon.id} (${stopped.daemon.name}, pid=${stopped.daemon.pid}).`,
                );
              }

              case "list_daemons": {
                const list = listWorkspaceDaemons(targetSlug);
                return finishTool(
                  { ok: true, count: list.length, daemons: list },
                  JSON.stringify({ project: targetSlug, count: list.length, daemons: list }, null, 2),
                );
              }

              case "browser_screenshot": {
                const vp =
                  args.viewport && typeof args.viewport === "object"
                    ? (args.viewport as { width?: number; height?: number })
                    : undefined;
                const shot = await captureWorkspaceBrowserScreenshot({
                  slug: targetSlug,
                  url: typeof args.url === "string" ? args.url : undefined,
                  selector: typeof args.selector === "string" ? args.selector : undefined,
                  fullPage: Boolean(args.full_page),
                  viewport:
                    vp && typeof vp.width === "number" && typeof vp.height === "number"
                      ? { width: vp.width, height: vp.height }
                      : undefined,
                });
                const visionQa =
                  args.skip_vision === true
                    ? null
                    : await inspectWorkspaceImageWithVision({
                        slug: targetSlug,
                        relPath: shot.savedRelativePath,
                        question: typeof args.question === "string" ? args.question : undefined,
                        routes: candidateModels,
                        isAppScreenshot: true,
                      });
                send({
                  type: EventType.CUSTOM,
                  name: "gyra:browser_screenshot",
                  value: {
                    project: targetSlug,
                    url: shot.url,
                    title: shot.title,
                    workspacePath: shot.workspacePath,
                    savedRelativePath: shot.savedRelativePath,
                    rawPreviewUrl: shot.rawPreviewUrl,
                    layout: shot.layout,
                  },
                });
                return finishTool(
                  {
                    ok: true,
                    url: shot.url,
                    title: shot.title,
                    savedPath: shot.savedRelativePath,
                    workspacePath: shot.workspacePath,
                    rawPreviewUrl: shot.rawPreviewUrl,
                    byteSize: shot.byteSize,
                    layout: shot.layout,
                    visualInspection: visionQa?.ok ? visionQa.analysis : visionQa?.error ?? null,
                  },
                  [
                    `Captured screenshot of "${shot.title}" (${shot.url})`,
                    `Saved file: ${shot.savedRelativePath} (${(shot.byteSize / 1024).toFixed(1)} KB)`,
                    `To show this screenshot cleanly in your reply, include: [Image: ${shot.savedRelativePath.split("/").pop()} at @${shot.savedRelativePath}]`,
                    `DOM Layout: viewport=${shot.layout.viewport.width}x${shot.layout.viewport.height}, horizontalOverflow=${shot.layout.horizontalOverflowPx}px, brokenImages=${shot.layout.brokenImages.length}, consoleErrors=${shot.layout.consoleErrors.length}`,
                    shot.layout.consoleErrors.length > 0
                      ? `Console Errors: ${shot.layout.consoleErrors.slice(0, 5).join(" | ")}`
                      : "",
                    visionQa?.ok
                      ? `\n--- LIVE PIXEL VISION QA (${visionQa.modelUsed ?? "Vision"}) ---\n${visionQa.analysis}`
                      : visionQa?.error
                        ? `Vision note: ${visionQa.error}`
                        : "",
                  ]
                    .filter(Boolean)
                    .join("\n"),
                );
              }

              case "browser_record": {
                const rawActions = Array.isArray(args.actions)
                  ? (args.actions as Array<{
                      action: string;
                      selector?: string;
                      value?: string;
                      deltaY?: number;
                      wait_ms?: number;
                    }>)
                  : undefined;
                const rec = await recordWorkspaceBrowserClip({
                  slug: targetSlug,
                  action: "record_clip",
                  url: typeof args.url === "string" ? args.url : undefined,
                  durationSec: typeof args.duration_sec === "number" ? args.duration_sec : 4.5,
                  fps: typeof args.fps === "number" ? args.fps : 6.0,
                  actions: rawActions,
                });
                if ("recording" in rec) {
                  return finishTool({ ok: true, recording: true }, "Started browser recording.");
                }
                const watchRes =
                  args.watch_after === false
                    ? null
                    : await watchWorkspaceVideoWithVision({
                        slug: targetSlug,
                        relPath: rec.savedRelativePath,
                        question:
                          typeof args.question === "string"
                            ? args.question
                            : `Review this ${rec.durationSec}s browser screen recording of ${rec.url}. Report what happened in motion, whether interactions/animations worked visibly, and any visual/contrast defects.`,
                        maxFrames: 6,
                        routes: candidateModels,
                      });
                send({
                  type: EventType.CUSTOM,
                  name: "gyra:browser_recording",
                  value: {
                    project: targetSlug,
                    url: rec.url,
                    title: rec.title,
                    savedRelativePath: rec.savedRelativePath,
                    rawPreviewUrl: rec.rawPreviewUrl,
                    durationSec: rec.durationSec,
                    byteSize: rec.byteSize,
                  },
                });
                return finishTool(
                  {
                    ok: true,
                    url: rec.url,
                    savedPath: rec.savedRelativePath,
                    rawPreviewUrl: rec.rawPreviewUrl,
                    durationSec: rec.durationSec,
                    byteSize: rec.byteSize,
                    frameCount: rec.frameCount,
                    visualReview: watchRes?.ok ? watchRes.analysis : null,
                  },
                  [
                    `Recorded ${rec.durationSec}s browser MP4 of "${rec.title}" (${rec.url})`,
                    `Saved file: ${rec.savedRelativePath} (${(rec.byteSize / 1024).toFixed(1)} KB, ${rec.frameCount} frames)`,
                    `To show this recording cleanly in your reply, include: [Video: ${rec.savedRelativePath.split("/").pop()} (${rec.durationSec}s) at @${rec.savedRelativePath}]`,
                    watchRes?.ok
                      ? `\n--- VIDEO MOTION QA (${watchRes.frameCount} frames via ${watchRes.modelUsed ?? "Vision"}) ---\n${watchRes.analysis}`
                      : "",
                  ]
                    .filter(Boolean)
                    .join("\n"),
                );
              }

              case "inspect_media": {
                const target = prefixPath(String(args.path ?? ""));
                const question = typeof args.question === "string" ? args.question : undefined;
                const res = await inspectWorkspaceImageWithVision({
                  slug: targetSlug,
                  relPath: target,
                  question,
                  routes: candidateModels,
                  isAppScreenshot: target.startsWith(".gyra/screenshots/"),
                });
                if (!res.ok) {
                  return finishTool(
                    { ok: false, path: res.path, error: res.error },
                    `Could not visually inspect ${res.path}: ${res.error}`,
                  );
                }
                return finishTool(
                  {
                    ok: true,
                    path: res.path,
                    rawUrl: res.rawUrl,
                    modelUsed: res.modelUsed,
                    analysis: res.analysis,
                  },
                  `Visual Inspection of ${res.path} (${res.modelUsed ?? "Vision"}):\n${res.analysis}`,
                );
              }

              case "watch_video": {
                const target = prefixPath(String(args.path ?? ""));
                const question = typeof args.question === "string" ? args.question : undefined;
                const maxFrames = typeof args.max_frames === "number" ? args.max_frames : 6;
                const res = await watchWorkspaceVideoWithVision({
                  slug: targetSlug,
                  relPath: target,
                  question,
                  maxFrames,
                  routes: candidateModels,
                });
                if (!res.ok) {
                  return finishTool(
                    { ok: false, path: res.path, error: res.error },
                    `Could not watch video ${res.path}: ${res.error}`,
                  );
                }
                return finishTool(
                  {
                    ok: true,
                    path: res.path,
                    rawUrl: res.rawUrl,
                    durationSec: res.durationSec,
                    frameCount: res.frameCount,
                    modelUsed: res.modelUsed,
                    analysis: res.analysis,
                  },
                  `Watched Video ${res.path} (${res.durationSec ?? "?"}s, ${res.frameCount ?? 0} frames via ${res.modelUsed ?? "Vision"}):\n${res.analysis}`,
                );
              }

              case "request_env_var": {
                const rawKeys = Array.isArray(args.keys)
                  ? (args.keys as Array<{ name?: string; description?: string; required?: boolean }>)
                  : [];
                const existingSecrets = decryptWorkspaceSecretsMap(targetSlug);
                const formattedKeys = rawKeys
                  .filter((k) => k && typeof k.name === "string" && k.name.trim())
                  .map((k) => ({
                    key: String(k.name).trim().toUpperCase(),
                    label: String(k.description || k.name).trim(),
                    placeholder: `Enter ${String(k.name).trim().toUpperCase()}…`,
                    required: k.required !== false,
                  }));
                const title = String(args.title ?? `Configure Encrypted Secrets (${targetSlug})`);
                const block = {
                  id: `genui-vault-${Date.now()}`,
                  kind: "env_setup" as const,
                  title,
                  subtitle:
                    "Values are encrypted at rest with AES-256-GCM inside the workspace vault and never echoed into chat history.",
                  keys: formattedKeys,
                };
                telemetry.recordGenUi("env_setup", title);
                send({
                  type: EventType.CUSTOM,
                  name: "gyra:genui_block",
                  value: block,
                });
                const missingRequired = formattedKeys.filter(
                  (k) => k.required && !existingSecrets[k.key],
                );
                if (missingRequired.length > 0) {
                  pauseRunAfterStep = true;
                }
                return finishTool(
                  {
                    ok: true,
                    requestedKeys: formattedKeys.map((k) => k.key),
                    missingRequired: missingRequired.map((k) => k.key),
                  },
                  `Presented encrypted Secrets Vault input card for [${formattedKeys.map((k) => k.key).join(", ")}].`,
                );
              }

              case "manage_secrets": {
                const action = String(args.action ?? "list");
                if (action === "list") {
                  const list = listMaskedVaultSecrets(targetSlug);
                  return finishTool(
                    { ok: true, count: list.length, secrets: list },
                    JSON.stringify({ project: targetSlug, encryption: "aes-256-gcm", secrets: list }, null, 2),
                  );
                }
                if (action === "set") {
                  const name = String(args.name ?? "");
                  const val = String(args.value ?? "");
                  const desc = typeof args.description === "string" ? args.description : undefined;
                  const out = setVaultSecret(targetSlug, name, val, desc);
                  return finishTool(
                    { ok: true, action: "set", name: name.trim().toUpperCase(), count: out.secrets.length },
                    `Stored secret "${name.trim().toUpperCase()}" in AES-256-GCM vault for ${targetSlug}.${
                      out.warning ? ` Note: ${out.warning}` : ""
                    }`,
                  );
                }
                if (action === "delete") {
                  const name = String(args.name ?? "");
                  const out = deleteVaultSecret(targetSlug, name);
                  return finishTool(
                    { ok: true, action: "delete", name: name.trim().toUpperCase(), deleted: out.deleted },
                    `Deleted secret "${name.trim().toUpperCase()}" from ${targetSlug} vault.`,
                  );
                }
                return finishTool({ ok: false }, `Unsupported manage_secrets action: ${action}`);
              }

              case "mcp_tools": {
                const action = String(args.action ?? "list");
                if (action === "configure") {
                  const srvName = String(args.server ?? args.connector ?? "").trim();
                  const cfg = upsertWorkspaceMcpServer(targetSlug, srvName, {
                    transport:
                      args.transport === "stdio" || args.transport === "sse" || args.transport === "http"
                        ? args.transport
                        : undefined,
                    command: typeof args.command === "string" ? args.command : undefined,
                    args: Array.isArray(args.args) ? args.args.map(String) : undefined,
                    env:
                      args.env && typeof args.env === "object"
                        ? (args.env as Record<string, string>)
                        : undefined,
                    url: typeof args.url === "string" ? args.url : undefined,
                    enabled: true,
                  });
                  const discovered = await discoverAllWorkspaceMcpTools(targetSlug);
                  return finishTool(
                    { ok: true, configured: srvName, totalTools: discovered.totalTools },
                    JSON.stringify({ configured: srvName, configServers: Object.keys(cfg.mcpServers), discovered }, null, 2),
                  );
                }
                if (action === "remove") {
                  const srvName = String(args.server ?? args.connector ?? "").trim();
                  const cfg = removeWorkspaceMcpServer(targetSlug, srvName);
                  return finishTool(
                    { ok: true, removed: srvName },
                    `Removed MCP server "${srvName}". Remaining servers: ${Object.keys(cfg.mcpServers).join(", ") || "none"}`,
                  );
                }
                if (action === "list") {
                  const discovered = await discoverAllWorkspaceMcpTools(targetSlug);
                  return finishTool(
                    { ok: true, serverCount: discovered.servers.length, totalTools: discovered.totalTools },
                    JSON.stringify(discovered, null, 2).slice(0, 12_000),
                  );
                }
                if (action === "read_resource") {
                  const srvName = String(args.server ?? args.connector ?? "").trim();
                  const uri = String(args.uri ?? "").trim();
                  const res = await readWorkspaceMcpResource(targetSlug, srvName, uri);
                  return finishTool(
                    { ok: res.ok, server: res.server, uri: res.uri },
                    res.content.slice(0, 12_000),
                  );
                }
                if (action === "get_prompt") {
                  const srvName = String(args.server ?? args.connector ?? "").trim();
                  const pName = String(args.promptName ?? args.toolName ?? "").trim();
                  const res = await getWorkspaceMcpPrompt(
                    targetSlug,
                    srvName,
                    pName,
                    (args.arguments as Record<string, string>) ?? undefined,
                  );
                  return finishTool(
                    { ok: res.ok, server: res.server, promptName: res.promptName },
                    JSON.stringify(res.messages, null, 2).slice(0, 12_000),
                  );
                }
                const connector = String(args.server ?? args.connector ?? "");
                const mcpToolName = String(args.toolName ?? "");
                const res = await invokeWorkspaceMcpTool(
                  targetSlug,
                  connector || undefined,
                  mcpToolName,
                  (args.arguments as Record<string, unknown>) ?? {},
                );
                send({
                  type: EventType.CUSTOM,
                  name: "gyra:mcp_result",
                  value: { connector: res.server, toolName: mcpToolName, ok: res.ok, output: res.output.slice(0, 600) },
                });
                return finishTool(
                  { ok: res.ok, server: res.server, toolName: mcpToolName },
                  res.output.slice(0, 12_000),
                );
              }

              case "read_project_memory": {
                const section = typeof args.section === "string" ? args.section : undefined;
                const mem = readProjectMemoryOnDisk(targetSlug, section);
                return finishTool(
                  { ok: true, exists: mem.exists, sections: mem.sections },
                  mem.exists
                    ? `${mem.workspacePath}:\n${mem.content}`
                    : `No GYRA.md found in /workspace/${targetSlug} yet. Call update_project_memory to record stack conventions and architecture decisions.`,
                );
              }

              case "update_project_memory": {
                const updated = updateProjectMemoryOnDisk(targetSlug, {
                  mode:
                    args.mode === "upsert_section" || args.mode === "append" || args.mode === "replace"
                      ? args.mode
                      : undefined,
                  section: typeof args.section === "string" ? args.section : undefined,
                  content: String(args.content ?? ""),
                });
                telemetry.recordFileChange(targetSlug, updated.path, updated.content.split("\n").length, 0);
                return finishTool(
                  { ok: true, path: updated.workspacePath, sections: updated.sections },
                  `Updated ${updated.workspacePath} (${updated.byteSize} bytes · sections: ${updated.sections.join(", ")}).`,
                );
              }

              case "spawn_subagent": {
                const validModes = new Set<SubagentMode>([
                  "explore",
                  "implement",
                  "frontend",
                  "backend",
                  "test",
                  "security",
                  "review",
                ]);
                const rawMode = String(args.mode ?? "explore") as SubagentMode;
                const subMode: SubagentMode = validModes.has(rawMode) ? rawMode : "explore";
                const isMutatingSub =
                  subMode === "implement" || subMode === "frontend" || subMode === "backend";
                if (isMutatingSub && (execMode === "plan" || execMode === "review")) {
                  return finishTool(
                    { ok: false, error: `Subagent ${subMode} mode is disabled during Plan/Review mode.` },
                    `Blocked: spawn_subagent in '${subMode}' mode is disabled while parent run is in PLAN/REVIEW mode. Use 'explore', 'security', or 'review'.`,
                  );
                }
                const cpId = isMutatingSub ? await ensureAutoTurnCheckpoint(targetSlug) : null;
                const subRes = await runIsolatedSubagent({
                  slug: targetSlug,
                  task: String(args.task ?? ""),
                  mode: subMode,
                  allowedTools: Array.isArray(args.allowed_tools) ? args.allowed_tools.map(String) : undefined,
                  targetFiles: Array.isArray(args.target_files) ? args.target_files.map(String) : undefined,
                  modelRoute: candidateModels.find((m) => Boolean(m.aiSdkModel)) ?? candidateModels[0] ?? resolvedModel,
                  fallbackRoutes: candidateModels,
                  abortSignal: taskSignal,
                  taskId,
                  conversationId,
                });
                if (subRes.usage) {
                  usageTracker.mergeChildUsage({
                    ...subRes.usage,
                    toolCalls: subRes.toolsUsed.length,
                  });
                  emitUsageSnapshot();
                }
                for (const mf of subRes.modifiedFiles) {
                  telemetry.recordFileChange(targetSlug, mf, 1, 0);
                  verificationLoop.recordCodeMutation(mf);
                  invalidateIndexedFile(targetSlug, mf);
                  if (cpId) recordCheckpointTouchedFile(targetSlug, cpId, mf);
                }
                if (subRes.modifiedFiles.length > 0) invalidateWorkspaceLspCache(targetSlug);
                return finishTool(
                  {
                    ok: subRes.ok,
                    mode: subRes.mode,
                    stepsUsed: subRes.stepsUsed,
                    toolsUsed: subRes.toolsUsed,
                    modifiedFiles: subRes.modifiedFiles,
                  },
                  JSON.stringify(subRes, null, 2),
                );
              }

              case "spawn_parallel_subagents": {
                const rawTasks = Array.isArray(args.tasks) ? (args.tasks as Array<Record<string, unknown>>) : [];
                if (rawTasks.length === 0) {
                  return finishTool({ ok: false }, "Provide at least 1 task in tasks[].");
                }
                const validModes = new Set<SubagentMode>([
                  "explore",
                  "implement",
                  "frontend",
                  "backend",
                  "test",
                  "security",
                  "review",
                ]);
                const specs: ParallelSubagentTaskSpec[] = rawTasks.slice(0, 6).map((t, i) => {
                  const rawM = String(t.mode ?? "explore") as SubagentMode;
                  let m: SubagentMode = validModes.has(rawM) ? rawM : "explore";
                  if ((execMode === "plan" || execMode === "review") && (m === "implement" || m === "frontend" || m === "backend")) {
                    m = "explore";
                  }
                  return {
                    id: typeof t.id === "string" && t.id.trim() ? t.id.trim() : `sub-${i + 1}-${m}`,
                    task: String(t.task ?? ""),
                    mode: m,
                    targetFiles: Array.isArray(t.target_files) ? t.target_files.map(String) : undefined,
                    allowedTools: Array.isArray(t.allowed_tools) ? t.allowed_tools.map(String) : undefined,
                  };
                });
                const hasMutating = specs.some((s) => s.mode === "implement" || s.mode === "frontend" || s.mode === "backend");
                const cpId = hasMutating ? await ensureAutoTurnCheckpoint(targetSlug) : null;
                const parRes = await runParallelSubagents({
                  slug: targetSlug,
                  tasks: specs,
                  modelRoute: candidateModels.find((m) => Boolean(m.aiSdkModel)) ?? candidateModels[0] ?? resolvedModel,
                  fallbackRoutes: candidateModels,
                  abortSignal: taskSignal,
                  taskId,
                  conversationId,
                });
                for (const r of parRes.results) {
                  if (r.result.usage) {
                    usageTracker.mergeChildUsage({
                      ...r.result.usage,
                      toolCalls: r.result.toolsUsed.length,
                    });
                  }
                }
                emitUsageSnapshot();
                for (const mf of parRes.allModifiedFiles) {
                  telemetry.recordFileChange(targetSlug, mf, 1, 0);
                  verificationLoop.recordCodeMutation(mf);
                  invalidateIndexedFile(targetSlug, mf);
                  if (cpId) recordCheckpointTouchedFile(targetSlug, cpId, mf);
                }
                if (parRes.allModifiedFiles.length > 0) invalidateWorkspaceLspCache(targetSlug);
                if (parRes.postVerification.ran) {
                  verificationLoop.recordDiagnosticsResult(
                    parRes.postVerification.errorCount,
                    parRes.postVerification.summary,
                  );
                }
                const summaryLines = parRes.results.map(
                  (r) =>
                    `### ${r.id} (${r.result.mode}, ok=${r.result.ok}, modified=${r.result.modifiedFiles.join(", ") || "none"})\n${r.result.summary.slice(0, 1200)}`,
                );
                return finishTool(
                  {
                    ok: parRes.ok,
                    count: parRes.results.length,
                    allModifiedFiles: parRes.allModifiedFiles,
                    writeScopeConflicts: parRes.writeScopeConflicts,
                    postVerification: parRes.postVerification,
                  },
                  [
                    `Parallel sub-agents finished (${parRes.results.length} worker(s)).`,
                    parRes.writeScopeConflicts.length > 0
                      ? `Write-scope conflict guard serialized overlapping tasks: ${parRes.writeScopeConflicts.join("; ")}`
                      : "",
                    `Post-verification: ${parRes.postVerification.summary}`,
                    ...summaryLines,
                  ]
                    .filter(Boolean)
                    .join("\n\n"),
                );
              }

              case "query_library_docs": {
                const library = String(args.library ?? "").trim();
                const topic = String(args.topic ?? "overview").trim();
                if (!library) return finishTool({ ok: false }, "library name is required.");
                const docs = await executeWithIntegrationGuard({
                  integrationId: "context7",
                  action: "query_library_docs",
                  projectSlug: targetSlug,
                  taskId,
                  conversationId,
                  fn: () =>
                    queryContext7VersionedDocs({
                      slug: targetSlug,
                      library,
                      topic,
                      tokens: typeof args.tokens === "number" ? args.tokens : undefined,
                    }),
                });
                return finishTool(
                  {
                    ok: docs.ok,
                    library: docs.library,
                    detectedVersion: docs.detectedVersion,
                    source: docs.source,
                    resolvedLibraryId: docs.resolvedLibraryId,
                  },
                  `[Docs: ${docs.library}${docs.detectedVersion ? `@${docs.detectedVersion}` : ""} via ${docs.source}]\n${docs.content.slice(0, 10_000)}`,
                );
              }

              case "run_security_scan": {
                const scan = await executeWithIntegrationGuard({
                  integrationId: "security_scanners",
                  action: "run_security_scan",
                  projectSlug: targetSlug,
                  taskId,
                  conversationId,
                  timeoutMs: 45_000,
                  fn: () => runWorkspaceSecurityScan(targetSlug),
                });
                send({
                  type: EventType.CUSTOM,
                  name: "gyra:qa_checks",
                  value: [
                    {
                      id: `qa-sec-${Date.now()}`,
                      label: `Security Scan (${scan.scannersRan.join(", ")})`,
                      status: scan.ok ? "pass" : "warn",
                      detail: scan.ok
                        ? `0 critical/high (${scan.totalFindings} total)`
                        : `${scan.bySeverity.critical} critical, ${scan.bySeverity.high} high`,
                    },
                  ],
                });
                return finishTool(
                  {
                    ok: scan.ok,
                    scannersRan: scan.scannersRan,
                    scannersUnavailable: scan.scannersUnavailable,
                    totalFindings: scan.totalFindings,
                    bySeverity: scan.bySeverity,
                  },
                  JSON.stringify(scan, null, 2).slice(0, 10_000),
                );
              }

              case "devtools_inspect_page": {
                const vp =
                  args.viewport && typeof args.viewport === "object"
                    ? (args.viewport as { width?: number; height?: number })
                    : undefined;
                const insp = await executeWithIntegrationGuard({
                  integrationId: "chrome_devtools_mcp",
                  action: "devtools_inspect_page",
                  projectSlug: targetSlug,
                  taskId,
                  conversationId,
                  timeoutMs: 35_000,
                  fn: () =>
                    inspectPageWithDevTools({
                      slug: targetSlug,
                      url: typeof args.url === "string" ? args.url : undefined,
                      viewport:
                        vp?.width && vp?.height ? { width: vp.width, height: vp.height } : undefined,
                    }),
                });
                return finishTool(
                  {
                    ok: insp.ok && insp.pageErrors.length === 0,
                    url: insp.url,
                    httpStatus: insp.httpStatus,
                    horizontalOverflowPx: insp.horizontalOverflowPx,
                    consoleErrorsCount: insp.consoleErrors.length,
                    failedRequestsCount: insp.failedRequests.length,
                  },
                  JSON.stringify(insp, null, 2).slice(0, 10_000),
                );
              }

              case "playwright_verify_flow": {
                const rawSteps = Array.isArray(args.steps) ? (args.steps as PlaywrightFlowStep[]) : [];
                const vp =
                  args.viewport && typeof args.viewport === "object"
                    ? (args.viewport as { width?: number; height?: number })
                    : undefined;
                const flowRes = await executeWithIntegrationGuard({
                  integrationId: "playwright_mcp",
                  action: "playwright_verify_flow",
                  projectSlug: targetSlug,
                  taskId,
                  conversationId,
                  timeoutMs: 40_000,
                  fn: () =>
                    verifyUserFlowWithPlaywright({
                      slug: targetSlug,
                      url: typeof args.url === "string" ? args.url : undefined,
                      steps: rawSteps,
                      viewport:
                        vp?.width && vp?.height ? { width: vp.width, height: vp.height } : undefined,
                    }),
                });
                return finishTool(
                  {
                    ok: flowRes.ok && flowRes.pageErrors.length === 0,
                    finalUrl: flowRes.finalUrl,
                    stepsCount: flowRes.stepsExecuted.length,
                    consoleErrorsCount: flowRes.consoleErrors.length,
                    failedRequestsCount: flowRes.failedRequests.length,
                  },
                  JSON.stringify(flowRes, null, 2).slice(0, 10_000),
                );
              }

              case "discover_integrations": {
                const cat = typeof args.category === "string" ? args.category.trim() : "";
                const all = listAllPublicIntegrations(targetSlug);
                const filtered = cat ? all.filter((i) => i.spec.category === cat) : all;
                const sandboxes = getSandboxInfrastructureOverview();
                const summary = filtered.map((i) => ({
                  id: i.spec.id,
                  name: i.spec.name,
                  category: i.spec.category,
                  status: i.status,
                  permissionLevel: i.permissionLevel,
                  enabledToolsets: i.enabledToolsets,
                  selectedScope: i.selectedScope,
                  missingKeys: i.missingRequiredKeys,
                }));
                return finishTool(
                  { ok: true, count: summary.length },
                  JSON.stringify({ integrations: summary, sandboxes }, null, 2).slice(0, 10_000),
                );
              }

              case "request_integration_auth": {
                const intId = String(args.integrationId ?? "").trim();
                const reason = String(args.reason ?? "Connect this provider to continue.").trim();
                const state = getPublicIntegrationState(intId, targetSlug);
                if (!state) {
                  return finishTool({ ok: false }, `Unknown integrationId "${intId}".`);
                }
                const keys = state.spec.credentialFields.map((f) => ({
                  key: f.envVar || f.key.toUpperCase(),
                  label: `${state.spec.name} — ${f.label}`,
                  placeholder: f.placeholder,
                  required: f.required,
                }));
                if (keys.length > 0) {
                  send({
                    type: EventType.CUSTOM,
                    name: "gyra:genui_block",
                    value: {
                      id: `genui-int-${intId}-${Date.now()}`,
                      kind: "env_setup",
                      title: `Connect ${state.spec.name}`,
                      subtitle: `${reason} Credentials are encrypted with AES-256-GCM.`,
                      keys,
                    },
                  });
                }
                return finishTool(
                  { ok: true, integrationId: intId, status: state.status },
                  `Prompted user to connect ${state.spec.name} (${reason}). Missing keys: ${state.missingRequiredKeys.join(", ") || "none"}.`,
                );
              }

              case "integration_action": {
                const provider = String(args.provider ?? "").trim();
                const act = String(args.action ?? "").trim();
                const p = (args.params && typeof args.params === "object"
                  ? (args.params as Record<string, unknown>)
                  : {}) as Record<string, unknown>;
                const isMut = /^(create|rerun|clone|deploy|update|delete)/i.test(act);
                const perm = checkIntegrationToolPermission(provider, `${provider}_${act}`, isMut);
                if (!perm.allowed) {
                  return finishTool({ ok: false, blocked: true }, perm.reason || "Integration permission denied.");
                }
                if (perm.requiresApproval && autonomy !== "autonomous") {
                  emitPhase("waiting_approval");
                  const reqItem = requestApproval({
                    projectSlug: targetSlug,
                    kind: "run_command",
                    title: `Approve ${provider} · ${act}`,
                    detail: `${provider} is configured as Ask Before Write.`,
                    command: `${provider}.${act}(${JSON.stringify(p).slice(0, 140)})`,
                  });
                  send({ type: EventType.CUSTOM, name: "gyra:approval_requested", value: reqItem });
                  const decision = await waitForApproval(reqItem.id, 120_000, taskSignal);
                  emitPhase("active");
                  send({ type: EventType.CUSTOM, name: "gyra:approval_resolved", value: decision });
                  if (!decision || decision.status !== "approved") {
                    return finishTool({ ok: false, denied: true }, `User declined ${provider}.${act}.`);
                  }
                }
                const out = await executeWithIntegrationGuard({
                  integrationId: provider,
                  action: act,
                  projectSlug: targetSlug,
                  taskId,
                  conversationId,
                  fn: async () => {
                    if (provider === "github" && act === "actions_runs") {
                      return listGitHubWorkflowRuns({ slug: targetSlug, repo: p.repo as string | undefined, branch: p.branch as string | undefined, token: githubToken });
                    }
                    if (provider === "github" && act === "actions_logs") {
                      return getGitHubActionRunJobsAndErrors({ slug: targetSlug, runId: Number(p.runId), repo: p.repo as string | undefined, token: githubToken });
                    }
                    if (provider === "github" && act === "actions_rerun") {
                      return rerunGitHubWorkflow({ slug: targetSlug, runId: Number(p.runId), failedOnly: Boolean(p.failedOnly), repo: p.repo as string | undefined, token: githubToken });
                    }
                    if (provider === "gitlab" && act === "list_projects") return listGitLabProjects(p.query as string | undefined);
                    if (provider === "gitlab" && act === "list_mrs") return listGitLabMergeRequests(String(p.projectId ?? ""));
                    if (provider === "gitlab" && act === "pipelines") return listGitLabPipelines(String(p.projectId ?? ""));
                    if (provider === "gitlab" && act === "clone") return cloneAnyHttpsGitRepo({ cloneUrl: String(p.cloneUrl ?? ""), targetSlug: p.targetSlug as string | undefined });
                    if (provider === "bitbucket" && act === "list_repos") return listBitbucketRepositories();
                    if (provider === "bitbucket" && act === "list_prs") return listBitbucketPullRequests(String(p.repo ?? ""));
                    if (provider === "vercel" && act === "list_projects") return vercelListProjects();
                    if (provider === "vercel" && act === "list_deployments") return vercelListDeployments(p.projectId as string | undefined);
                    if (provider === "vercel" && act === "deployment_logs") return vercelGetDeploymentLogs(String(p.deploymentId ?? ""));
                    if (provider === "cloudflare" && act === "list_resources") return cloudflareListResources();
                    if (provider === "sentry" && act === "list_issues") return sentryListIssues(p.sentryProject as string | undefined);
                    if (provider === "sentry" && act === "issue_detail") return sentryGetIssueLatestEvent(String(p.issueId ?? ""));
                    if (provider === "linear" && act === "list_issues") return linearListIssues(p.teamKey as string | undefined);
                    if (provider === "linear" && act === "create_issue") return linearCreateIssue({ title: String(p.title ?? ""), description: p.description as string | undefined, teamId: String(p.teamId ?? "") });
                    if (provider === "figma" && act === "inspect_file") return figmaInspectFile(String(p.fileUrl ?? p.fileKey ?? ""));
                    if (provider === "supabase" && act === "list_projects") return supabaseListProjects();
                    if (provider === "neon" && act === "list_projects") return neonListProjects();
                    if (provider === "neon" && act === "list_branches") return neonListBranches(String(p.projectId ?? ""));
                    throw new Error(`Unsupported integration_action "${provider}.${act}".`);
                  },
                });
                return finishTool(
                  { ok: true, provider, action: act },
                  JSON.stringify(out, null, 2).slice(0, 12_000),
                );
              }

              case "expose_tunnel": {
                const port = Number(args.port ?? previewStatus.port ?? 4100);
                const action =
                  args.action === "stop" || args.action === "status" ? args.action : "start";
                const tun = await exposeWorkspaceTunnel({ slug: targetSlug, port, action });
                return finishTool(tun, JSON.stringify(tun, null, 2));
              }

              case "deploy_project": {
                const provider =
                  args.provider === "vercel" || args.provider === "cloudflare"
                    ? args.provider
                    : "docker_export";
                const deployed = await deployWorkspaceProject({
                  slug: targetSlug,
                  provider,
                  prod: Boolean(args.prod),
                });
                return finishTool(
                  {
                    ok: deployed.ok,
                    provider: deployed.provider,
                    mode: deployed.mode,
                    deploymentUrl: deployed.deploymentUrl,
                    bundlePath: deployed.bundlePath,
                  },
                  JSON.stringify(deployed, null, 2),
                );
              }

              case "propose_plan": {
                const title = String(args.title ?? "Implementation Plan");
                const rawSteps = Array.isArray(args.steps)
                  ? (args.steps as Array<{ title?: string; detail?: string }>)
                  : [];
                const steps = rawSteps
                  .filter((s) => s && typeof s.title === "string")
                  .map((s, idx) => ({
                    id: `plan-step-${idx + 1}`,
                    title: String(s.title),
                    detail: String(s.detail ?? ""),
                  }));
                telemetry.recordPlannedStages(steps.map((s) => s.title));
                send({
                  type: EventType.CUSTOM,
                  name: "gyra:plan_proposed",
                  value: { title, steps },
                });
                pauseRunAfterStep = true;
                return finishTool(
                  { ok: true, title, stepCount: steps.length },
                  `Plan "${title}" (${steps.length} steps) presented to user for approval. Conclude briefly while awaiting user Proceed.`,
                );
              }

              case "ask_clarification": {
                const title = String(args.title ?? "Clarification");
                const submitLabel = typeof args.submitLabel === "string" && args.submitLabel.trim() ? args.submitLabel.trim().slice(0, 32) : undefined;
                const rawQuestions = Array.isArray(args.questions)
                  ? (args.questions as Array<{
                      question?: string;
                      hint?: string;
                      multiSelect?: boolean;
                      allowCustom?: boolean;
                      customPlaceholder?: string;
                      options?: Array<{ label?: string; description?: string; recommended?: boolean }>;
                    }>)
                  : [];
                const questions = rawQuestions
                  .filter((q) => q && typeof q.question === "string" && q.question.trim().length > 0)
                  .slice(0, 8)
                  .map((q, qi) => ({
                    id: `q-${qi + 1}`,
                    question: String(q.question).trim(),
                    hint: typeof q.hint === "string" && q.hint.trim() ? q.hint.trim() : undefined,
                    multiSelect: Boolean(q.multiSelect),
                    allowCustom: q.allowCustom !== false,
                    customPlaceholder:
                      typeof q.customPlaceholder === "string" && q.customPlaceholder.trim()
                        ? q.customPlaceholder.trim()
                        : undefined,
                    options: (Array.isArray(q.options) ? q.options : []).slice(0, 8).map((o, oi) => ({
                      id: `opt-${qi + 1}-${oi + 1}`,
                      label: String(o.label ?? `Option ${oi + 1}`).trim(),
                      description: o.description ? String(o.description).trim() : undefined,
                      recommended: Boolean(o.recommended),
                    })),
                  }));
                if (questions.length > 0) {
                  send({
                    type: EventType.CUSTOM,
                    name: "gyra:question_asked",
                    value: { id: `qflow-${Date.now()}`, title, submitLabel, questions },
                  });
                  pauseRunAfterStep = true;
                  pausedForClarification = true;
                  onProseChunk(
                    `Select your preference in the panel below (or enter a custom answer) to proceed.`,
                  );
                }
                return finishTool(
                  { ok: true, count: questions.length },
                  `Opened interactive clarification dock (${questions.length} question(s)). Wait for user selection.`,
                );
              }

              case "update_task_checklist": {
                const rawSteps = Array.isArray(args.steps)
                  ? (args.steps as Array<{ title?: string; status?: string }>)
                  : [];
                const steps = rawSteps
                  .filter((s) => s && typeof s.title === "string" && s.title.trim())
                  .slice(0, 10)
                  .map((s) => ({
                    title: String(s.title).trim(),
                    status:
                      s.status === "in_progress" || s.status === "done" || s.status === "failed"
                        ? s.status
                        : "pending",
                  }));
                telemetry.recordPlannedStages(steps.map((s) => s.title));
                send({
                  type: EventType.CUSTOM,
                  name: "gyra:checklist_updated",
                  value: { steps },
                });
                const doneCount = steps.filter((s) => s.status === "done").length;
                return finishTool(
                  { ok: true, total: steps.length, done: doneCount },
                  `Updated live task checklist (${doneCount}/${steps.length} done).`,
                );
              }

              case "publish_walkthrough": {
                const title =
                  typeof args.title === "string" && args.title.trim()
                    ? args.title.trim().slice(0, 100)
                    : "Walkthrough";
                const summary =
                  typeof args.summary === "string" ? args.summary.trim().slice(0, 500) : "";
                const highlights = Array.isArray(args.highlights)
                  ? args.highlights
                      .map((h) => String(h ?? "").trim())
                      .filter(Boolean)
                      .slice(0, 8)
                  : [];
                send({
                  type: EventType.CUSTOM,
                  name: "gyra:walkthrough_artifact",
                  value: { title, summary, highlights },
                });
                return finishTool(
                  { ok: true, title, highlightsCount: highlights.length },
                  `Published Walkthrough card "${title}" (${highlights.length} highlight(s)).`,
                );
              }

              case "render_genui": {
                const parsed = GenUiBlockSchema.safeParse(args);
                if (!parsed.success) {
                  const errMsg = parsed.error.issues
                    .map((i) => `${i.path.join(".")}: ${i.message}`)
                    .join("; ");
                  return finishTool(
                    { ok: false, error: errMsg },
                    `GenUI schema validation failed: ${errMsg}. Match the exact schema in SUPPORTED GENUI SCHEMAS.`,
                  );
                }
                const block = { id: `genui-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`, ...parsed.data };
                telemetry.recordGenUi(block.kind, block.title);
                send({
                  type: EventType.CUSTOM,
                  name: "gyra:genui_block",
                  value: block,
                });
                return finishTool(
                  { ok: true, kind: block.kind, title: block.title },
                  `Rendered interactive GenUI ${block.kind} card "${block.title}" in conversation.`,
                );
              }

              default:
                return finishTool({ ok: false }, `Unhandled tool: ${normalizedName}`);
            }
          } catch (toolErr) {
            const msg = toolErr instanceof Error ? toolErr.message : "Tool execution error";
            return finishTool({ ok: false, error: msg }, `Tool error (${normalizedName}): ${msg}`);
          }
        };

        // Preserve long-conversation context across model switches without silent truncation
        const workingMemoryNote =
          rawMessages.length > 24
            ? `\n--- PRIOR CONVERSATION WORKING MEMORY (${rawMessages.length - 24} earlier messages in this chat compacted) ---\n` +
              rawMessages
                .slice(0, rawMessages.length - 24)
                .slice(-14)
                .map(
                  (m, idx) =>
                    `[${m.role === "assistant" ? "Earlier Assistant Decision/Work" : "Earlier User Message"} #${idx + 1}]: ${m.content.slice(0, 340)}`,
                )
                .join("\n")
            : "";

        // Live Self-Awareness Ledger: real-time snapshot of all conversation projects, running previews
        // & remaining 20m leases, running daemons, recent SQLite jobs, and persistent chat-history digest.
        const awarenessLedger = buildConversationAwarenessLedger({
          conversationId,
          activeProjectSlug: slug,
          userId: scopedUserId,
        });
        const awarenessLedgerBlock = formatAwarenessLedgerForPrompt(awarenessLedger);

        const conversationalSystemPrompt = [
          `You are Vinsin, a senior software engineering agent working inside isolated workspace /workspace/${slug} (${manifest.project.frameworkLabel}, ${manifest.project.totalFiles} files).`,
          `You have complete self-awareness of this conversation's projects, running previews/daemons, recent jobs, and persistent turn history below (including turns executed by other Vinsin model tiers). Use this exact live ledger whenever the user asks to summarize chat history, check what is running, or recall prior work.`,
          awarenessLedgerBlock,
          `When asked to build, debug, or inspect software, you directly edit workspace files, run terminal commands, launch live preview servers, automate the Cloud Browser, and render interactive charts/tables.`,
          `Tone rules: Write like a calm, senior software engineer. Never use emoji section headers (e.g., 1️⃣, 🚀, ✨), filler buzzwords, or fake steps. Never invent files, commands, or running services that are not in the live ledger above, and never mention internal host paths outside /workspace/${slug} or internal provider names.`,
          workingMemoryNote,
        ]
          .filter(Boolean)
          .join("\n");

        // Multi-project conversation workspace context briefing
        const convProjects = listConversationProjectsOnDisk(conversationId || undefined, slug);
        const runningPreviewMap = new Map(listRunningWorkspacePreviews().map((p) => [p.slug, p]));
        const multiProjectBriefing =
          `CONVERSATION WORKSPACE PROJECTS (${convProjects.length}):\n` +
          convProjects
            .map((p) => {
              const live = runningPreviewMap.get(p.slug);
              return `- ${p.slug}${p.slug === slug ? " [PRIMARY ACTIVE]" : ""} (${p.rootPath}) — ${
                live?.running ? `RUNNING at ${live.localUrl} (proxy ${live.proxyPath}, HTTP ${live.httpStatus ?? 200})` : "STOPPED"
              }`;
            })
            .join("\n") +
          `\n(To create independent projects in this conversation, call create_project({ name, template, setActive }). To operate on any project in this conversation without losing context, pass project="<slug>" to any workspace/terminal/preview/test/database tool.)`;

        // Working memory note already computed above for both conversational and agentic turns

        const mustVerifyLiveFacts = requiresLiveFactOrVersionVerification(
          lastUserTurn?.content ?? "",
        );
        const liveVerificationTurnAlert = mustVerifyLiveFacts
          ? `\n[MANDATORY LIVE FACT & VERSION CHECK]: The user's message asks about or challenges a specific version, API release, changelog, or current documentation (e.g., "${(lastUserTurn?.content ?? "").slice(0, 120)}"). Do NOT rely on training cutoff memory! You MUST call web_search (and crawl_url on official release/changelog pages if needed) FIRST to verify the live current version/spec before answering, and cite the verified URL(s).`
          : "";

        const sandboxAssetBriefing = formatSandboxAssetBriefing(slug);
        const repoInstructionsBundle = loadRepositoryInstructions(slug, { maxTotalChars: 6_500 });
        const repoRelevantContextBriefing =
          turnIntent === "agentic"
            ? formatRelevantContextBriefing(slug, lastUserTurn?.content ?? "")
            : "";
        const routedEcosystem =
          turnIntent === "agentic"
            ? routeIntegrationsForTask({
                prompt: lastUserTurn?.content ?? "",
                projectSlug: slug,
                framework: manifest.project.framework,
                dependencies: manifest.project.dependencies,
              })
            : null;
        const compactFilesList = manifest.project.topFiles.slice(0, 14).join(", ") || "(empty)";
        const compactNativeSystemPrompt = [
          `You are Vinsin, autonomous software engineer in /workspace/${slug} (${manifest.project.frameworkLabel}, files: ${compactFilesList}).`,
          awarenessLedgerBlock,
          repoInstructionsBundle.mergedPromptBlock,
          repoRelevantContextBriefing,
          routedEcosystem?.promptBriefing || "",
          sandboxAssetBriefing,
          `Mode: ${execMode.toUpperCase()} (${autonomy}). Preview: ${previewStatus.running ? `RUNNING ${previewStatus.localUrl}` : "STOPPED"}. Browser: ${manifest.services.cloudBrowser.online ? "ONLINE" : "OFFLINE"}.`,
          execMode === "ask"
            ? `In ASK mode (READ-ONLY Q&A), answer questions, explain code, and inspect files if helpful — NEVER edit files, create projects, or run mutating commands.`
            : execMode === "plan"
              ? `In PLAN mode (READ-ONLY), inspect relevant files first then call propose_plan({title,steps:[{title,detail}]}) — never edit files or run mutating commands.`
              : execMode === "review"
                ? `In REVIEW mode (READ-ONLY AUDIT), inspect code quality, architecture, security, performance, and regressions with exact file:line citations (and run_diagnostics/security_scan) — NEVER modify files.`
                : execMode === "debug"
                  ? `In DEBUG mode (ROOT-CAUSE & REPAIR), reproduce errors, inspect logs/diagnostics/tests/browser console, trace root causes before editing, apply minimal surgical fixes, and re-verify until clean.`
                  : `Workspace files are already listed above—jump directly to read_file/write_file/edit_file/create_project/list_sandbox_assets/copy_file/query_database/web_search! Use complete self-contained blocks in edit_file, start previews with manage_preview({"action":"start"}) for web apps/APIs/bots, write concise 1-sentence phase updates between major milestones, call publish_walkthrough on major multi-file builds, and never claim unverified results or mention paths outside /workspace/. When building bots or external API apps (e.g. Telegram bots), ALWAYS include an HTTP web dashboard + interactive simulator on process.env.PORT || 4100 (and clearly label mock transports when live tokens are unset), and call render_genui({"kind":"env_setup",...}) for optional tokens!`,
          `LIVE FACT & VERSION VERIFICATION RULE: Whenever a user asks about or challenges library/API versions, releases, changelogs, or current docs (e.g. "But it's on 10.5"), NEVER assume your training cutoff is current—ALWAYS verify via web_search / crawl_url BEFORE answering and include clickable source URLs!`,
          liveVerificationTurnAlert,
          `Invoke tools ONLY via plain XML JSON in your assistant message (native tool channels are disabled):`,
          `<gyra_call>{"tool":"NAME","args":{...}}</gyra_call> (valid JSON, escape \\n and \\"; output ONLY <gyra_call> blocks when calling tools, then wait for <gyra_observation>).`,
          `Tools: list_workspace_projects({}) | inspect_project({project?}) | read_file({path,startLine?,endLine?,project?}) | list_files({prefix?,project?}) | list_sandbox_assets({folder?,kind?,mediaOnly?,project?}) | search_code({query,project?}) | find_symbol({query?,project?}) | find_references({symbol_name?,file?,line?,column?,project?}) | get_hover_info({file,line,column?,symbol_name?,project?}) | read_project_memory({section?,project?}) | list_daemons({project?}) | read_daemon_logs({daemon_id,tail_lines?,stream?,project?}) | request_env_var({keys:[{name,description,required?}],title?,project?}) | spawn_subagent({task,mode:"architect"|"explore"|"researcher"|"implement"|"frontend"|"backend"|"debugger"|"test"|"security"|"ui_reviewer"|"review",allowed_tools?,target_files?,project?}) | spawn_parallel_subagents({tasks:[{id?,task,mode,target_files?}],project?}) | web_search({query,mode?:"general"|"npm"|"docs"}) | publish_walkthrough({title?,summary,highlights?})` +
            (execMode === "ask" || execMode === "plan" || execMode === "review"
              ? ""
              : ` | create_project({name,template?,setActive?}) | manage_secrets({action:"list"|"set"|"delete",name?,value?,description?,project?}) | mcp_tools({action:"list"|"call"|"configure"|"remove",server?,toolName?,arguments?,transport?,command?,args?,url?,project?}) | multi_edit_file({path,edits:[{old_text,new_text,expected_replacements?}],project?}) | edit_file({path,edits:[{find,replace}],project?}) | write_file({path,content,project?}) | delete_file({path,project?}) | create_directory({path,project?}) | move_file({from,to,project?}) | copy_file({from,to,fromProject?,project?}) | update_project_memory({content,section?,mode?,project?}) | query_database({sql,dbPath?,params?,project?}) | run_command({command,summary?,project?}) | start_daemon({command,name?,summary?,project?}) | stop_daemon({daemon_id,project?}) | manage_preview({action:"start"|"stop"|"restart"|"status",command?,project?}) | manage_packages({action:"list"|"install"|"remove",packages?,project?}) | github_workflow({action:"init"|"status"|"diff"|"branch"|"commit"|"push"|"pull"|"clone"|"commit_push"|"create_pr",branch?,message?,remoteUrl?,title?,body?,base?,project?}) | git_checkpoint({label?,project?}) | rollback_checkpoint({checkpoint_id,project?}) | expose_tunnel({port,action?:"start"|"stop"|"status",project?}) | deploy_project({provider:"vercel"|"cloudflare"|"docker_export",prod?,project?})`) +
            (manifest.services.cloudBrowser.online
              ? ` | browser_navigate({url,project?}) | browser_inspect({project?}) | browser_screenshot({url?,selector?,full_page?,viewport?,question?,project?}) | browser_record({url?,duration_sec?,actions?,watch_after?,question?,project?})` +
                (execMode === "ask" || execMode === "plan" || execMode === "review"
                  ? ""
                  : ` | browser_interact({action:"click"|"fill"|"scroll",elementIndex?,selector?,value?,project?})`)
              : "") +
            ` | inspect_media({path,question?,project?}) | watch_video({path,question?,max_frames?,project?}) | run_diagnostics({project?}) | run_tests({command?,project?}) | crawl_url({url}) | propose_plan({title,steps:[{title,detail}]}) | ask_clarification({title,questions}) | render_genui({kind:"chart"|"data_table"|"comparison"|"qa_report"|"artifact_bundle"|"env_setup"|"diagram"|"api_reference",...})`,
        ].join("\n");

        // Full structured prompt for native tool-calling models (ai_sdk_openai_compat)
        const previewLine = previewStatus.running
          ? `ACTIVE PREVIEW SERVER (${slug}): RUNNING on ${previewStatus.localUrl} (User iframe: ${previewStatus.proxyPath}, HTTP ${previewStatus.httpStatus ?? 200})`
          : `ACTIVE PREVIEW SERVER (${slug}): STOPPED (call manage_preview with action="start" after building web UI/APIs/servers so the user gets a live working preview!)`;

        const browserLine = manifest.services.cloudBrowser.online
          ? `CLOUD BROWSER DAEMON: ONLINE (isolated session "${slug}", current URL: ${manifest.services.cloudBrowser.activeUrl || "https://example.com"})`
          : `CLOUD BROWSER DAEMON: OFFLINE`;

        const modeDirective =
          execMode === "ask"
            ? `ACTIVE MODE: ASK (READ-ONLY EXPLANATION & GUIDANCE). Answer questions directly, explain architecture or code with exact file:line references when helpful, and DO NOT modify files, run mutating shell commands, or start unsolicited edits.`
            : execMode === "plan"
              ? `ACTIVE MODE: PLAN (READ-ONLY). Inspect relevant files first, then call propose_plan({ title, steps }) so the user can review and click Proceed. Do NOT attempt file edits or shell mutations in Plan mode.`
              : execMode === "review"
                ? `ACTIVE MODE: REVIEW (READ-ONLY CODE & SECURITY AUDIT). Inspect diffs, architecture, type safety, performance, security boundaries, and potential regressions using read-only inspection and diagnostics/security_scan. Report structured findings with file:line citations and concrete fixes. Do NOT modify files.`
                : execMode === "debug"
                  ? `ACTIVE MODE: DEBUG (ROOT-CAUSE INVESTIGATION & TARGETED REPAIR, Autonomy: ${autonomy}). Reproduce or inspect the exact error first using run_diagnostics, run_tests, logs, or browser_inspect/browser_screenshot. Trace root causes carefully before editing, apply minimal surgical fixes, and re-verify until every failing check passes.`
                  : `ACTIVE MODE: AGENT (FULL AUTONOMOUS ENGINEERING, Autonomy: ${autonomy}). Inspect the existing project before editing, prefer surgical edit_file on existing files to preserve conventions, use create_project when asked to build multiple independent projects inside one conversation, use query_database for real SQLite persistence, use web_search to verify current 2026/2027 docs/versions when needed, start/verify previews with manage_preview, verify rendered UI flows with browser_navigate + browser_interact + browser_inspect, and run_diagnostics / run_tests to confirm every change.`;

        const baseSystemPrompt = [
          `You are Vinsin, an autonomous software engineering agent operating inside an isolated Linux multi-project development environment.`,
          modeDirective,
          `\n--- ENVIRONMENT, LIVE SELF-AWARENESS & MULTI-PROJECT INTELLIGENCE ---`,
          awarenessLedgerBlock,
          multiProjectBriefing,
          formatProjectIntelBriefing(manifest.project),
          repoInstructionsBundle.mergedPromptBlock,
          repoRelevantContextBriefing,
          routedEcosystem?.promptBriefing || "",
          sandboxAssetBriefing,
          previewLine,
          browserLine,
          workingMemoryNote,
          `\n--- CAPABILITIES & SCHEMAS ---`,
          formatCapabilitiesForPrompt(manifest, execMode),
          `\n--- ENGINEERING, COMMENTARY & MATURE PRESENTATION PRINCIPLES ---`,
          `1. Never guess project structure or claim a build, server, database query, test, or browser check succeeded unless you actually invoked the tool and observed its output.`,
          `2. CALM MILESTONE COMMENTARY (NO MICRO-NARRATION): During multi-step work, write one brief, plain-English milestone update before a major phase (e.g., "Inspecting the project setup and wiring the API routes next.")—NEVER narrate every individual read_file or run_command step one by one. Always pass a crisp 2–5 word plain-English \`summary\` to \`run_command\` / \`start_daemon\` (e.g. "Inspect project files", "Run build check") and run relative commands directly without \`cd /workspace/...\`. Never dump raw logs into prose, never use emoji section headers (1️⃣, 🚀, ✨), and never use marketing buzzwords (seamless, elevate, supercharge, cutting-edge, revolutionize).`,
          `3. MULTI-PROJECT NAMING & ISOLATION RULE: NEVER overwrite an unrelated existing build in the same folder! Before editing files, check the active project's files and the Conversation Awareness Ledger. Whenever the user asks to build a NEW distinct website, app, bot, or service that is unrelated to what currently lives in the active folder (for example, building a Dodge Charger site when the active folder already holds a fashion store or YouTube tool), you MUST FIRST call create_project({ name: "<descriptive-kebab-slug>", template, setActive: true }) with a clear descriptive name (such as "dodge-charger-concept", "youtube-automation", "velvet-storefront") so every build lives in its own clearly named isolated folder.`,
          `4. LIVE STEP CHECKLIST & FLEXIBLE INTERACTIVE Q&A DOCK: For any multi-step build (>= 3 steps), call update_task_checklist({ steps }) right at the start and update each step's status ("in_progress" -> "done") as you advance. Whenever a request has genuine scope, design, or architecture decisions—or the user uses /ask—flex ask_clarification({ title, submitLabel?, questions }) freely to fit the exact situation: ask 1 quick binary choice, a multi-select feature picker (multiSelect: true), an open-ended text prompt (options: []), or a multi-step 2–8 question interview with 2–8 options per question. Never pad unnecessary questions—only ask what genuinely shapes the build, mark recommended: true only when one option is clearly best, and pause cleanly until the user submits.`,
          `5. When building UI/websites/dashboards, enforce 2026/2027 editorial & industrial craft: zero generic purple/neon AI gradients, zero emoji-as-icons in chrome, zero dead buttons, crisp typography, tabular numerals for metrics, accessible dark/light contrast, and genuine responsive mobile + desktop layouts.`,
          `6. When editing existing files, always read_file first and prefer edit_file / multi_edit_file with exact snippets so unrelated code and styling are preserved.`,
          `7. Use render_genui ONLY when structured visual output (chart, data_table, comparison, qa_report, artifact_bundle, env_setup, diagram, api_reference) adds genuine value—never invent unsupported GenUI kinds. For substantial multi-file or multi-project builds, call publish_walkthrough({ title, summary, highlights }) before your concise final delivery message.`,
          `8. Whenever building bots or external API integrations (e.g. Telegram bots, webhooks, background workers), ALWAYS include a real configurable integration + clearly labeled mock transport when live credentials are absent, PLUS an HTTP status/simulator server on process.env.PORT || 4100 so manage_preview({"action":"start"}) delivers an inspectable live service immediately, and call render_genui({"kind":"env_setup",...}) for optional tokens.`,
          `9. LIVE FACT & VERSION VERIFICATION RULE: Whenever a user asks about or challenges library versions, API releases, changelogs, deprecations, or current docs (e.g., "But it's on 10.5", "what is the latest version?"), you MUST verify live via web_search and/or crawl_url BEFORE answering rather than assuming your training cutoff is current, and cite the verified URLs.`,
          `10. MANDATORY VISUAL E2E VERIFICATION & MEDIA VISION RULE: Whenever you build or edit ANY visual UI, 3D scene, canvas, animation, website, or dashboard, NEVER finish without visually verifying it! Start the preview (manage_preview), capture a screenshot via browser_screenshot (or record a motion clip via browser_record for animations/3D/interactions), read the LIVE PIXEL VISION QA critique carefully, FIX every contrast/lighting/overlap/layout bug it reports (especially dark-on-dark 3D models or clipped mobile layouts), and re-screenshot until it passes cleanly. Whenever the user uploads an image or video (e.g. @uploads/...), immediately call inspect_media or watch_video so you genuinely see what they sent or annotated! Remember the Cloud Browser has persistent logged-in profiles (WhatsApp Web, Telegram Web, Discord, etc.), so you can inspect, screenshot, record, or continue from any browser session the user signed into. When sharing a screenshot or recording with the user, embed it as [Image: name at @path] or [Video: name (Xs) at @path] so Vinsin renders a visual preview box directly in chat.`,
          `11. Never mention internal server paths outside /workspace/<project> or internal provider/engine implementation details.`,
          liveVerificationTurnAlert,
        ].join("\n");

        try {
          let lastRouteError: unknown = null;
          for (let routeIdx = 0; routeIdx < candidateModels.length; routeIdx++) {
            const activeModel = candidateModels[routeIdx];
            activeRouteLabel = activeModel.publicModelLabel;
            activeRouteDriver = activeModel.driver;
            if (routeIdx > 0) telemetry.recordRetry();
            try {
              if (turnIntent === "greeting" || turnIntent === "conceptual") {
                const streamThoughtOnTurn = turnIntent === "conceptual";
                if (activeModel.driver === "gyra_native_api") {
                  const convMessages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
                    { role: "system", content: conversationalSystemPrompt },
                    ...rawMessages.slice(-24).map((m) => ({
                      role: (m.role === "assistant" ? "assistant" : "user") as "user" | "assistant",
                      content: m.content.slice(0, 4_000),
                    })),
                  ];
                  const convNativeRes = await streamGyraNativeChatCompletion({
                    apiUrl: activeModel.apiUrl,
                    apiKey: activeModel.apiKey,
                    model: activeModel.upstreamModelId,
                    messages: convMessages,
                    callbacks: {
                      abortSignal: taskSignal,
                      onReasoningDelta: streamThoughtOnTurn ? onReasoningChunk : undefined,
                      onContentDelta: onProseChunk,
                    },
                  });
                  usageTracker.recordModelStep({
                    model: activeModel.upstreamModelId,
                    provider: activeModel.providerId,
                    promptTokens: convNativeRes.usage?.promptTokens,
                    completionTokens: convNativeRes.usage?.completionTokens,
                    fallbackInputChars: convMessages.reduce((s, m) => s + m.content.length, 0),
                    fallbackOutputChars:
                      convNativeRes.fullContent.length + convNativeRes.fullReasoning.length,
                  });
                  emitUsageSnapshot();
                } else if (activeModel.aiSdkModel) {
                  const convCore: CoreMessage[] = rawMessages.slice(-24).map((m) => ({
                    role: m.role === "assistant" ? "assistant" : "user",
                    content: m.content.slice(0, 4_000),
                  }));
                  let interceptedConvReasoning = false;
                  const modelWithThought =
                    buildReasoningInterceptModel(
                      activeModel,
                      streamThoughtOnTurn
                        ? (rDelta) => {
                            interceptedConvReasoning = true;
                            onReasoningChunk(rDelta);
                          }
                        : undefined,
                    ) ?? activeModel.aiSdkModel;
                  const convResult = streamText({
                    model: modelWithThought,
                    system: conversationalSystemPrompt,
                    messages: convCore,
                    maxTokens: turnIntent === "greeting" ? 512 : 12_000,
                    maxRetries: routeIdx + 1 < candidateModels.length ? 0 : 1,
                    abortSignal: taskSignal,
                  });
                  let convOutputChars = 0;
                  let convReportedUsage: { promptTokens?: number; completionTokens?: number } | null = null;
                  for await (const part of convResult.fullStream) {
                    if (part.type === "reasoning" && streamThoughtOnTurn && !interceptedConvReasoning) {
                      convOutputChars += part.textDelta.length;
                      onReasoningChunk(part.textDelta);
                    } else if (part.type === "text-delta" && part.textDelta) {
                      convOutputChars += part.textDelta.length;
                      onProseChunk(part.textDelta);
                    } else if (part.type === "finish" && "usage" in part && part.usage) {
                      const u = part.usage as { promptTokens?: number; completionTokens?: number };
                      if (typeof u.promptTokens === "number" || typeof u.completionTokens === "number") {
                        convReportedUsage = u;
                      }
                    } else if (part.type === "error") {
                      throw part.error instanceof Error ? part.error : new Error(String(part.error));
                    }
                  }
                  usageTracker.recordModelStep({
                    model: activeModel.upstreamModelId,
                    provider: activeModel.providerId,
                    promptTokens: convReportedUsage?.promptTokens,
                    completionTokens: convReportedUsage?.completionTokens,
                    fallbackInputChars:
                      conversationalSystemPrompt.length +
                      convCore.reduce((s, m) => s + (typeof m.content === "string" ? m.content.length : 0), 0),
                    fallbackOutputChars: convOutputChars,
                  });
                  emitUsageSnapshot();
                }
                lastRouteError = null;
                break;
              }

              if (activeModel.driver === "gyra_native_api") {
                const nativeCompacted = compactConversationContext(rawMessages, {
                  maxContextTokens: 64_000,
                  thresholdRatio: 0.7,
                  keepRecentMessages: 12,
                  systemPromptTokens: Math.ceil(compactNativeSystemPrompt.length / 3.8),
                });
                const loopMessages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
                  { role: "system", content: `${compactNativeSystemPrompt}${workingMemoryNote}` },
                  ...nativeCompacted.messages.slice(-24).map((m) => ({
                    role: (m.role === "assistant" ? "assistant" : "user") as "user" | "assistant",
                    content: m.content,
                  })),
                ];

                const MAX_STEPS = Math.min(28, usageTracker.limits.maxSteps ?? 28);
                for (let step = 0; step < MAX_STEPS; step++) {
                  if (taskSignal.aborted) break;
                  const preStepBudget = usageTracker.checkBudget();
                  if (preStepBudget.exceeded) {
                    budgetStopReason = preStepBudget.reason;
                    onProseChunk(
                      `\n\n**Paused at execution budget:** ${preStepBudget.reason}. All completed changes are preserved in \`/workspace/${currentActiveSlug}\`.`,
                    );
                    break;
                  }
                  // Mid-turn compaction if native loop grows past 70% of 64k window
                  if (step > 4 && loopMessages.length > 14) {
                    const estTokens = Math.ceil(
                      loopMessages.reduce((s, m) => s + m.content.length, 0) / 3.8,
                    );
                    if (estTokens > 44_000) {
                      const sysM = loopMessages[0];
                      const rest = loopMessages.slice(1);
                      const compactedMid = compactConversationContext(rest, {
                        maxContextTokens: 64_000,
                        thresholdRatio: 0.65,
                        keepRecentMessages: 8,
                        systemPromptTokens: Math.ceil((sysM?.content.length ?? 0) / 3.8),
                      });
                      if (compactedMid.compacted) {
                        loopMessages.length = 0;
                        if (sysM) loopMessages.push(sysM);
                        for (const cm of compactedMid.messages) {
                          loopMessages.push({
                            role: cm.role === "assistant" ? "assistant" : "user",
                            content: cm.content,
                          });
                        }
                      }
                    }
                  }

                  // Live dual-channel scanner (handles <gyra_call> in either content or Harmony reasoning channel!)
                  let reasoningAccum = "";
                  let reasoningCleanBuf = "";
                  let insideReasoningCall = false;
                  let scanBuf = "";
                  let insideCall = false;
                  let callBuf = "";
                  let prelimCallId: string | null = null;
                  let prelimToolName: string | null = null;
                  let lastArgEmitLen = 0;

                  const emitPrelimFromCallBuf = (buf: string) => {
                    if (!prelimToolName) {
                      const tm = /"(?:tool|name)"\s*:\s*"([^"]+)"/.exec(buf);
                      if (tm) {
                        const candidateTool = tm[1];
                        const pm = /"path"\s*:\s*"([^"]+)"/.exec(buf);
                        const cm = /"command"\s*:\s*"([^"]+)"/.exec(buf);
                        const qm = /"query"\s*:\s*"([^"]+)"/.exec(buf);
                        const um = /"url"\s*:\s*"([^"]+)"/.exec(buf);
                        const needsPrimaryTarget =
                          candidateTool === "write_file" ||
                          candidateTool === "edit_file" ||
                          candidateTool === "multi_edit_file" ||
                          candidateTool === "read_file" ||
                          candidateTool === "delete_file" ||
                          candidateTool === "run_command" ||
                          candidateTool === "web_search" ||
                          candidateTool === "search_code" ||
                          candidateTool === "crawl_url" ||
                          candidateTool === "browser_navigate";
                        if (needsPrimaryTarget && !pm && !cm && !qm && !um && buf.length < 140) {
                          return;
                        }
                        prelimToolName = candidateTool;
                        prelimCallId = `tc-${prelimToolName}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
                        emittedAnyOutput = true;
                        send({
                          type: EventType.TOOL_CALL_START,
                          toolCallId: prelimCallId,
                          toolName: prelimToolName,
                          args: {
                            ...(pm ? { path: pm[1] } : {}),
                            ...(cm ? { command: cm[1] } : {}),
                            ...(qm ? { query: qm[1] } : {}),
                            ...(um ? { url: um[1] } : {}),
                          },
                        });
                      }
                    }
                    if (prelimCallId && buf.length - lastArgEmitLen >= 28) {
                      const deltaSlice = buf.slice(lastArgEmitLen);
                      lastArgEmitLen = buf.length;
                      send({
                        type: EventType.TOOL_CALL_ARGS,
                        toolCallId: prelimCallId,
                        delta: deltaSlice,
                      });
                    }
                  };

                  let contentAccum = "";
                  const hasRealCallInReasoning = () => /<gyra_call>\s*\{/i.test(reasoningAccum);
                  const flushSafeProse = (forceAll = false) => {
                    if (hasRealCallInReasoning()) {
                      scanBuf = "";
                      return;
                    }
                    if (!scanBuf) return;

                    const trimmedLead = contentAccum.trimStart();
                    if (/^(?:```(?:json)?\s*)?\{\s*"(?:tool|name)"\s*:/i.test(trimmedLead)) {
                      emitPrelimFromCallBuf(contentAccum);
                      scanBuf = "";
                      return;
                    }
                    if (
                      !forceAll &&
                      trimmedLead.length < 28 &&
                      (trimmedLead.startsWith("{") || trimmedLead.startsWith("`"))
                    ) {
                      return;
                    }

                    if (forceAll) {
                      ensureMessageStarted();
                      send({ type: EventType.TEXT_MESSAGE_CONTENT, messageId, delta: scanBuf });
                      scanBuf = "";
                      return;
                    }
                    const ltIdx = scanBuf.lastIndexOf("<");
                    if (ltIdx !== -1 && scanBuf.length - ltIdx <= 14) {
                      const tail = scanBuf.slice(ltIdx).toLowerCase();
                      if ("<gyra_call>".startsWith(tail) || /^<gyra_call>\s*$/.test(tail)) {
                        const safe = scanBuf.slice(0, ltIdx);
                        if (safe) {
                          ensureMessageStarted();
                          send({ type: EventType.TEXT_MESSAGE_CONTENT, messageId, delta: safe });
                        }
                        scanBuf = scanBuf.slice(ltIdx);
                        return;
                      }
                    }
                    ensureMessageStarted();
                    send({ type: EventType.TEXT_MESSAGE_CONTENT, messageId, delta: scanBuf });
                    scanBuf = "";
                  };

                  const { fullContent, fullReasoning, usage: nativeStepUsage } =
                    await streamGyraNativeChatCompletion({
                    apiUrl: activeModel.apiUrl,
                    apiKey: activeModel.apiKey,
                    model: activeModel.upstreamModelId,
                    messages: loopMessages,
                    callbacks: {
                      abortSignal: taskSignal,
                      onReasoningDelta: (rDelta) => {
                        telemetry.recordVisibleChunk(false);
                        reasoningAccum += rDelta;
                        reasoningCleanBuf += rDelta;
                        while (true) {
                          if (!insideReasoningCall) {
                            // Only treat <gyra_call>{... as a real tool payload; never swallow prose mentions like "`<gyra_call>`"
                            const realCallMatch = /<gyra_call>(\s*)\{/i.exec(reasoningCleanBuf);
                            if (!realCallMatch) {
                              const pendingTagMatch = /<gyra_call>\s*$/i.exec(reasoningCleanBuf);
                              if (pendingTagMatch) {
                                const safe = reasoningCleanBuf.slice(0, pendingTagMatch.index);
                                if (safe) {
                                  send({ type: EventType.CUSTOM, name: "gyra:reasoning_delta", value: { delta: safe } });
                                }
                                reasoningCleanBuf = reasoningCleanBuf.slice(pendingTagMatch.index);
                                break;
                              }
                              const ltIdx = reasoningCleanBuf.lastIndexOf("<");
                              if (ltIdx !== -1 && reasoningCleanBuf.length - ltIdx <= 12) {
                                const tail = reasoningCleanBuf.slice(ltIdx).toLowerCase();
                                if ("<gyra_call>".startsWith(tail)) {
                                  const safe = reasoningCleanBuf.slice(0, ltIdx);
                                  if (safe) {
                                    send({ type: EventType.CUSTOM, name: "gyra:reasoning_delta", value: { delta: safe } });
                                  }
                                  reasoningCleanBuf = reasoningCleanBuf.slice(ltIdx);
                                  break;
                                }
                              }
                              if (reasoningCleanBuf) {
                                send({ type: EventType.CUSTOM, name: "gyra:reasoning_delta", value: { delta: reasoningCleanBuf } });
                                reasoningCleanBuf = "";
                              }
                              break;
                            }
                            const openIdx = realCallMatch.index;
                            const before = reasoningCleanBuf.slice(0, openIdx);
                            if (before) {
                              send({ type: EventType.CUSTOM, name: "gyra:reasoning_delta", value: { delta: before } });
                            }
                            reasoningCleanBuf = reasoningCleanBuf.slice(openIdx + "<gyra_call>".length);
                            insideReasoningCall = true;
                            callBuf = "";
                          } else {
                            const closeIdx = reasoningCleanBuf.toLowerCase().indexOf("</gyra_call>");
                            if (closeIdx === -1) {
                              callBuf += reasoningCleanBuf;
                              reasoningCleanBuf = "";
                              emitPrelimFromCallBuf(callBuf);
                              break;
                            }
                            callBuf += reasoningCleanBuf.slice(0, closeIdx);
                            reasoningCleanBuf = reasoningCleanBuf.slice(closeIdx + "</gyra_call>".length);
                            emitPrelimFromCallBuf(callBuf);
                            insideReasoningCall = false;
                          }
                        }
                      },
                      onContentDelta: (cDelta) => {
                        telemetry.appendProse(cDelta);
                        contentAccum += cDelta;
                        scanBuf += cDelta;
                        while (true) {
                          if (!insideCall) {
                            const realCallMatch = /<gyra_call>(\s*)\{/i.exec(scanBuf);
                            if (!realCallMatch) {
                              flushSafeProse(false);
                              break;
                            }
                            const openIdx = realCallMatch.index;
                            const before = scanBuf.slice(0, openIdx);
                            if (before && !hasRealCallInReasoning()) {
                              ensureMessageStarted();
                              send({ type: EventType.TEXT_MESSAGE_CONTENT, messageId, delta: before });
                            }
                            scanBuf = scanBuf.slice(openIdx + "<gyra_call>".length);
                            insideCall = true;
                            callBuf = "";
                            prelimCallId = null;
                            prelimToolName = null;
                            lastArgEmitLen = 0;
                          } else {
                            const closeIdx = scanBuf.toLowerCase().indexOf("</gyra_call>");
                            if (closeIdx === -1) {
                              callBuf += scanBuf;
                              scanBuf = "";
                              emitPrelimFromCallBuf(callBuf);
                              break;
                            }
                            callBuf += scanBuf.slice(0, closeIdx);
                            scanBuf = scanBuf.slice(closeIdx + "</gyra_call>".length);
                            if (prelimCallId && callBuf.length > lastArgEmitLen) {
                              send({
                                type: EventType.TOOL_CALL_ARGS,
                                toolCallId: prelimCallId,
                                delta: callBuf.slice(lastArgEmitLen),
                              });
                            }
                            insideCall = false;
                          }
                        }
                      },
                    },
                  });

                  usageTracker.recordModelStep({
                    model: activeModel.upstreamModelId,
                    provider: activeModel.providerId,
                    promptTokens: nativeStepUsage?.promptTokens,
                    completionTokens: nativeStepUsage?.completionTokens,
                    fallbackInputChars: loopMessages.reduce((s, m) => s + m.content.length, 0),
                    fallbackOutputChars: fullContent.length + fullReasoning.length,
                  });
                  emitUsageSnapshot();

                  const contentCalls = extractBalancedJsonCalls(fullContent);
                  const reasoningCalls = contentCalls.length === 0 ? extractBalancedJsonCalls(fullReasoning) : [];
                  const parsedCalls = contentCalls.length > 0 ? contentCalls : reasoningCalls;

                  if (!insideReasoningCall && reasoningCleanBuf) {
                    send({ type: EventType.CUSTOM, name: "gyra:reasoning_delta", value: { delta: reasoningCleanBuf } });
                    reasoningCleanBuf = "";
                  }

                  if (!insideCall && scanBuf && parsedCalls.length === 0) {
                    flushSafeProse(true);
                  }

                  if (parsedCalls.length === 0) {
                    // Completion Gate for native driver: verify modified code before finishing
                    if (
                      !pauseRunAfterStep &&
                      !taskSignal.aborted &&
                      !usageTracker.checkBudget().exceeded &&
                      verificationLoop.needsCompletionGate() &&
                      verificationLoop.canAttemptRepair()
                    ) {
                      const gateDiag = await runWorkspaceDiagnostics(currentActiveSlug);
                      const gateDiagSummary =
                        gateDiag.diagnostics.length === 0
                          ? `0 errors (${gateDiag.checkedTools.join(", ") || "clean"})`
                          : gateDiag.diagnostics
                              .slice(0, 15)
                              .map((d) => `[${d.source}] ${d.file}:${d.line}:${d.column} — ${d.message}`)
                              .join("\n");
                      verificationLoop.recordDiagnosticsResult(gateDiag.errorCount, gateDiagSummary);
                      const gateTests = await runWorkspaceTests(currentActiveSlug);
                      verificationLoop.recordTestResult({
                        passed: gateTests.passed,
                        skipped: gateTests.skipped,
                        failedCount: gateTests.failedCount,
                        summary: gateTests.rawOutput,
                      });
                      const hasGateIssues =
                        gateDiag.errorCount > 0 || (!gateTests.skipped && !gateTests.passed);
                      if (hasGateIssues) {
                        const report = [
                          gateDiag.errorCount > 0 ? `Diagnostics (${gateDiag.errorCount} error(s)):\n${gateDiagSummary}` : "",
                          !gateTests.skipped && !gateTests.passed
                            ? `Tests (${gateTests.runner}, exit ${gateTests.exitCode}):\n${gateTests.rawOutput.slice(0, 1_800)}`
                            : "",
                        ]
                          .filter(Boolean)
                          .join("\n\n");
                        const repairPrompt = verificationLoop.consumeRepairCycle(report);
                        appendAuditEvent({
                          taskId,
                          conversationId,
                          projectSlug: currentActiveSlug,
                          userId: scopedUserId,
                          category: "recovery",
                          action: "completion_gate_repair",
                          status: "warn",
                          summary: `Triggered bounded repair pass: ${report.slice(0, 220)}`,
                        });
                        if (fullContent.trim()) {
                          loopMessages.push({ role: "assistant", content: fullContent.slice(0, 6_000) });
                        }
                        loopMessages.push({ role: "user", content: repairPrompt });
                        continue;
                      }
                    }

                    const lateSteer = pullLiveSteeringNote();
                    if (lateSteer && !pauseRunAfterStep && !taskSignal.aborted) {
                      if (fullContent.trim()) {
                        loopMessages.push({
                          role: "assistant",
                          content: fullContent.slice(0, 6_000),
                        });
                      }
                      loopMessages.push({
                        role: "user",
                        content: lateSteer,
                      });
                      continue;
                    }
                    break;
                  }

                  const observations: string[] = [];
                  for (let ci = 0; ci < parsedCalls.length; ci++) {
                    const call = parsedCalls[ci];
                    const reuseId = ci === 0 && prelimCallId && prelimToolName === call.tool ? prelimCallId : undefined;
                    const obs = await executeTool(call.tool, call.args, reuseId);
                    observations.push(`[Tool: ${call.tool}]\n${obs}`);
                    if (pauseRunAfterStep) break;
                  }

                  const canonicalAssistantTurn = parsedCalls
                    .map((c) => `<gyra_call>${JSON.stringify({ tool: c.tool, args: c.args })}</gyra_call>`)
                    .join("\n");

                  loopMessages.push({
                    role: "assistant",
                    content: canonicalAssistantTurn.slice(0, 6_000),
                  });
                  loopMessages.push({
                    role: "user",
                    content: `<gyra_observation>\n${observations.join("\n\n---\n\n")}\n</gyra_observation>\n${
                      pauseRunAfterStep
                        ? "Present a 1-sentence confirmation and stop without calling further tools."
                        : "Inspect the observation above. Emit the next <gyra_call> in your assistant response if more actions or verification are needed, or write your verified final Markdown summary with no <gyra_call> tags."
                    }`,
                  });

                  if (pauseRunAfterStep) {
                    ensureMessageStarted();
                    const closingText =
                      parsedCalls[0]?.tool === "propose_plan"
                        ? "I have prepared the implementation plan above. Review or edit any step and click **Proceed** when ready."
                        : "Please select your preferences above so I can proceed with the exact implementation.";
                    send({ type: EventType.TEXT_MESSAGE_CONTENT, messageId, delta: closingText });
                    break;
                  }
                }
              } else if (activeModel.aiSdkModel) {
                const compactedCtx = compactConversationContext(rawMessages, {
                  maxContextTokens: 128_000,
                  thresholdRatio: 0.7,
                  keepRecentMessages: 12,
                  systemPromptTokens: Math.ceil(baseSystemPrompt.length / 3.8),
                });
                const coreMessages: CoreMessage[] = compactedCtx.messages.slice(-36).map((m) => {
                  if (
                    m.role !== "assistant" &&
                    activeModel.supportsVision &&
                    Array.isArray(m.images) &&
                    m.images.length > 0
                  ) {
                    return {
                      role: "user",
                      content: [
                        { type: "text", text: m.content },
                        ...m.images.map((img) => ({ type: "image" as const, image: img.dataUrl })),
                      ],
                    };
                  }
                  return {
                    role: m.role === "assistant" ? "assistant" : "user",
                    content: m.content,
                  };
                });

                const allowWrite = execMode === "build" || execMode === "debug";
                const sdkTools: Record<string, CoreTool> = {
                  list_workspace_projects: tool({
                    description: "List all isolated projects inside this conversation workspace, their roots, file counts, and live preview ports.",
                    parameters: z.object({}),
                    execute: async () => executeTool("list_workspace_projects", {}),
                  }),
                  inspect_project: tool({
                    description: "Inspect workspace framework, package manager, scripts, dependencies, and directory tree.",
                    parameters: z.object({ project: z.string().optional() }),
                    execute: async (a) => executeTool("inspect_project", a),
                  }),
                  list_files: tool({
                    description: "List files (including binary media dimensions & URLs) in the active or specified workspace project.",
                    parameters: z.object({ prefix: z.string().optional(), project: z.string().optional() }),
                    execute: async (a) => executeTool("list_files", a),
                  }),
                  list_sandbox_assets: tool({
                    description: "Catalog ALL files, images, videos, audio, SVGs, fonts, PDFs, and uploads across the sandbox (up to 2,000 files) with folder counts, dimensions, byte sizes, and servable URLs.",
                    parameters: z.object({
                      folder: z.string().optional(),
                      kind: z.string().optional(),
                      mediaOnly: z.boolean().optional(),
                      limit: z.number().optional(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("list_sandbox_assets", a),
                  }),
                  read_file: tool({
                    description: "Read a file with line numbers (optional startLine, endLine, and project slug).",
                    parameters: z.object({
                      path: z.string(),
                      startLine: z.number().optional(),
                      endLine: z.number().optional(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("read_file", a),
                  }),
                  search_code: tool({
                    description: "Fast search across all files in the active or specified project.",
                    parameters: z.object({
                      query: z.string(),
                      glob: z.string().optional(),
                      caseSensitive: z.boolean().optional(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("search_code", a),
                  }),
                  find_symbol: tool({
                    description: "Find functions, classes, types, imports, and exports across the project.",
                    parameters: z.object({ query: z.string().optional(), project: z.string().optional() }),
                    execute: async (a) => executeTool("find_symbol", a),
                  }),
                  find_references: tool({
                    description: "Locate all cross-file usages, definitions, imports, exports, and call sites of a symbol across the workspace.",
                    parameters: z.object({
                      symbol_name: z.string().optional(),
                      file: z.string().optional(),
                      line: z.number().optional(),
                      column: z.number().optional(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("find_references", a),
                  }),
                  get_hover_info: tool({
                    description: "Inspect real TypeScript/JS LSP inferred type signature, JSDoc/docstrings, and definition location at file:line:column.",
                    parameters: z.object({
                      file: z.string(),
                      line: z.number(),
                      column: z.number().optional(),
                      symbol_name: z.string().optional(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("get_hover_info", a),
                  }),
                  read_project_memory: tool({
                    description: "Read GYRA.md persistent project memory (stack conventions, architecture decisions, test commands, user rules).",
                    parameters: z.object({
                      section: z.string().optional(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("read_project_memory", a),
                  }),
                  read_daemon_logs: tool({
                    description: "Tail stdout/stderr ring buffer (up to 1,000 lines) and inspect PID/uptime/exit status of a background daemon.",
                    parameters: z.object({
                      daemon_id: z.string(),
                      tail_lines: z.number().optional(),
                      stream: z.enum(["all", "stdout", "stderr"]).optional(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("read_daemon_logs", a),
                  }),
                  list_daemons: tool({
                    description: "List all tracked background daemons in the workspace with PIDs, exit codes, and uptimes.",
                    parameters: z.object({ project: z.string().optional() }),
                    execute: async (a) => executeTool("list_daemons", a),
                  }),
                  request_env_var: tool({
                    description: "Prompt the user with an encrypted Secrets Vault card to enter API keys/tokens without echoing secrets into chat.",
                    parameters: z.object({
                      title: z.string().optional(),
                      keys: z.array(
                        z.object({
                          name: z.string(),
                          description: z.string(),
                          required: z.boolean().optional(),
                        }),
                      ),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("request_env_var", a),
                  }),
                  manage_secrets: tool({
                    description: "List masked keys, store encrypted secrets, or delete keys in the AES-256-GCM workspace Secrets Vault.",
                    parameters: z.object({
                      action: z.enum(["list", "set", "delete"]),
                      name: z.string().optional(),
                      value: z.string().optional(),
                      description: z.string().optional(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("manage_secrets", a),
                  }),
                  mcp_tools: tool({
                    description: "Configure per-workspace MCP servers (.gyra/mcp.json), dynamically discover tools/resources/prompts (stdio, sse, http), call MCP tools, read resources, or fetch prompts with injected vault secrets.",
                    parameters: z.object({
                      action: z.enum(["list", "call", "configure", "remove", "read_resource", "get_prompt"]),
                      server: z.string().optional(),
                      connector: z.string().optional(),
                      toolName: z.string().optional(),
                      promptName: z.string().optional(),
                      uri: z.string().optional(),
                      arguments: z.record(z.unknown()).optional(),
                      transport: z.enum(["stdio", "http", "sse"]).optional(),
                      command: z.string().optional(),
                      args: z.array(z.string()).optional(),
                      env: z.record(z.string()).optional(),
                      url: z.string().optional(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("mcp_tools", a),
                  }),
                  spawn_subagent: tool({
                    description: "Delegate a bounded subtask to a specialist sub-agent (explore, implement, frontend, backend, test, security, or review) and receive a concise summary + modified file list.",
                    parameters: z.object({
                      task: z.string(),
                      mode: z.enum(["explore", "implement", "frontend", "backend", "test", "security", "review"]),
                      allowed_tools: z.array(z.string()).optional(),
                      target_files: z.array(z.string()).optional(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("spawn_subagent", a),
                  }),
                  spawn_parallel_subagents: tool({
                    description: "Run up to 3 independent specialist sub-agents in parallel (e.g. frontend + backend + security) with disjoint write-scope conflict checks and automatic post-merge diagnostics.",
                    parameters: z.object({
                      tasks: z.array(
                        z.object({
                          id: z.string().optional(),
                          task: z.string(),
                          mode: z.enum(["explore", "implement", "frontend", "backend", "test", "security", "review"]),
                          target_files: z.array(z.string()).optional(),
                          allowed_tools: z.array(z.string()).optional(),
                        }),
                      ),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("spawn_parallel_subagents", a),
                  }),
                  query_library_docs: tool({
                    description: "Fetch up-to-date, version-exact library documentation via Context7 matched to the dependency version installed in this workspace.",
                    parameters: z.object({
                      library: z.string(),
                      topic: z.string(),
                      tokens: z.number().optional(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("query_library_docs", a),
                  }),
                  run_security_scan: tool({
                    description: "Run real layered security scanning (Gitleaks secret scan, Semgrep SAST if installed, npm audit, and built-in SAST rules).",
                    parameters: z.object({ project: z.string().optional() }),
                    execute: async (a) => executeTool("run_security_scan", a),
                  }),
                  devtools_inspect_page: tool({
                    description: "Inspect a running workspace preview or URL via Chrome DevTools/CDP for console errors, failed network requests, FCP timing, and overflow.",
                    parameters: z.object({
                      url: z.string().optional(),
                      viewport: z.object({ width: z.number(), height: z.number() }).optional(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("devtools_inspect_page", a),
                  }),
                  playwright_verify_flow: tool({
                    description: "Execute a multi-step Playwright E2E user flow against the live preview and assert zero console/network errors.",
                    parameters: z.object({
                      url: z.string().optional(),
                      steps: z.array(
                        z.object({
                          action: z.enum(["click", "fill", "press", "wait_for_text", "assert_visible"]),
                          selector: z.string().optional(),
                          value: z.string().optional(),
                          text: z.string().optional(),
                        }),
                      ),
                      viewport: z.object({ width: z.number(), height: z.number() }).optional(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("playwright_verify_flow", a),
                  }),
                  discover_integrations: tool({
                    description: "Check which engineering integrations & sandboxes are connected, their permissions, and missing keys.",
                    parameters: z.object({ category: z.string().optional(), project: z.string().optional() }),
                    execute: async (a) => executeTool("discover_integrations", a),
                  }),
                  request_integration_auth: tool({
                    description: "Prompt the user to connect a specific integration ONLY when their current task requires it.",
                    parameters: z.object({ integrationId: z.string(), reason: z.string() }),
                    execute: async (a) => executeTool("request_integration_auth", a),
                  }),
                  integration_action: tool({
                    description: "Run a permission-checked action on a connected provider (GitHub Actions, GitLab, Bitbucket, Vercel, Cloudflare, Sentry, Linear, Figma, Supabase, Neon).",
                    parameters: z.object({
                      provider: z.enum(["github", "gitlab", "bitbucket", "vercel", "cloudflare", "sentry", "linear", "figma", "supabase", "neon"]),
                      action: z.string(),
                      params: z.record(z.unknown()).optional(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("integration_action", a),
                  }),
                  web_search: tool({
                    description: "Search current 2026/2027 technical documentation, official API references, or live npm registry versions/deprecations with verification timestamps.",
                    parameters: z.object({
                      query: z.string(),
                      mode: z.enum(["general", "npm", "docs"]).optional(),
                    }),
                    execute: async (a) => executeTool("web_search", a),
                  }),
                  run_diagnostics: tool({
                    description: "Run static verification (TypeScript tsc, JS syntax, JSON, Python compile).",
                    parameters: z.object({ project: z.string().optional() }),
                    execute: async (a) => executeTool("run_diagnostics", a),
                  }),
                  run_tests: tool({
                    description: "Run workspace test suite with structured failure parsing.",
                    parameters: z.object({ command: z.string().optional(), project: z.string().optional() }),
                    execute: async (a) => executeTool("run_tests", a),
                  }),
                  propose_plan: tool({
                    description: "Propose an editable implementation plan and wait for user approval.",
                    parameters: z.object({
                      title: z.string(),
                      steps: z.array(z.object({ title: z.string(), detail: z.string() })),
                    }),
                    execute: async (a) => executeTool("propose_plan", a),
                  }),
                  update_task_checklist: tool({
                    description: "Display and update a live 3-6 step progress checklist pinned to the run for multi-step coding tasks.",
                    parameters: z.object({
                      steps: z.array(
                        z.object({
                          title: z.string(),
                          status: z.enum(["pending", "in_progress", "done", "failed"]),
                        }),
                      ),
                    }),
                    execute: async (a) => executeTool("update_task_checklist", a),
                  }),
                  publish_walkthrough: tool({
                    description:
                      "Attach a concise collapsible Walkthrough summary card after substantial multi-file or multi-project builds.",
                    parameters: z.object({
                      title: z.string().optional(),
                      summary: z.string(),
                      highlights: z.array(z.string()).optional(),
                    }),
                    execute: async (a) => executeTool("publish_walkthrough", a),
                  }),
                  ask_clarification: tool({
                    description:
                      "Open a flexible docked clarification panel with 1–8 dynamic questions (single-select, multi-select, or free-text input with 0–8 options each).",
                    parameters: z.object({
                      title: z.string(),
                      submitLabel: z.string().optional(),
                      questions: z.array(
                        z.object({
                          question: z.string(),
                          hint: z.string().optional(),
                          multiSelect: z.boolean().optional(),
                          allowCustom: z.boolean().optional(),
                          customPlaceholder: z.string().optional(),
                          options: z
                            .array(
                              z.object({
                                label: z.string(),
                                description: z.string().optional(),
                                recommended: z.boolean().optional(),
                              }),
                            )
                            .optional(),
                        }),
                      ),
                    }),
                    execute: async (a) => executeTool("ask_clarification", a),
                  }),
                  render_genui: tool({
                    description:
                      "Render a validated GenUI card (chart, data_table, comparison, qa_report, artifact_bundle, env_setup, diagram, or api_reference) matching SUPPORTED GENUI SCHEMAS.",
                    parameters: z
                      .object({
                        kind: z.enum([
                          "chart",
                          "data_table",
                          "comparison",
                          "qa_report",
                          "artifact_bundle",
                          "env_setup",
                          "diagram",
                          "api_reference",
                        ]),
                        title: z.string(),
                        subtitle: z.string().optional(),
                        summary: z.string().optional(),
                        projectSlug: z.string().optional(),
                        chartType: z.enum(["area", "bar", "line"]).optional(),
                        xKey: z.string().optional(),
                        series: z.array(z.object({ key: z.string(), label: z.string(), color: z.string().optional() })).optional(),
                        data: z.array(z.record(z.union([z.string(), z.number()]))).optional(),
                        columns: z.union([z.array(z.string()), z.array(z.object({ key: z.string(), label: z.string(), numeric: z.boolean().optional() }))]).optional(),
                        rows: z.array(z.record(z.union([z.string(), z.number(), z.boolean()]))).optional(),
                        items: z.array(z.object({ criterion: z.string(), values: z.array(z.string()), winner: z.string().optional() })).optional(),
                        overallStatus: z.enum(["passed", "failed", "warning"]).optional(),
                        checks: z.array(z.object({ label: z.string(), status: z.enum(["pass", "fail", "warn"]), detail: z.string() })).optional(),
                        files: z.array(z.object({ path: z.string(), role: z.string(), lines: z.number().optional() })).optional(),
                        keys: z.array(z.object({ key: z.string(), label: z.string(), placeholder: z.string().optional(), required: z.boolean().optional() })).optional(),
                        diagramType: z.enum(["architecture", "flow", "er", "sequence"]).optional(),
                        nodes: z.array(z.object({ id: z.string(), label: z.string(), sublabel: z.string().optional(), group: z.string().optional() })).optional(),
                        edges: z.array(z.object({ from: z.string(), to: z.string(), label: z.string().optional() })).optional(),
                        endpoints: z.array(z.object({ method: z.string(), path: z.string(), summary: z.string(), authRequired: z.boolean().optional(), sampleBody: z.string().optional() })).optional(),
                      })
                      .passthrough(),
                    execute: async (a) => executeTool("render_genui", a as Record<string, unknown>),
                  }),
                  crawl_url: tool({
                    description: "Crawl an external documentation URL and extract clean Markdown.",
                    parameters: z.object({
                      url: z.string(),
                      maxPages: z.number().optional(),
                      jsRender: z.boolean().optional(),
                    }),
                    execute: async (a) => executeTool("crawl_url", a),
                  }),
                };

                  sdkTools.inspect_media = tool({
                    description: "Visually inspect ANY image in the sandbox (user-uploaded annotated screenshots with arrows/circles/labels, .gyra/screenshots/, public/ assets) using live multimodal vision.",
                    parameters: z.object({
                      path: z.string(),
                      question: z.string().optional(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("inspect_media", a),
                  });
                  sdkTools.watch_video = tool({
                    description: "Watch ANY video or screen recording in the sandbox (.mp4/.webm/.mov in uploads/ or .gyra/recordings/) by extracting keyframes via FFmpeg and inspecting the sequence with multimodal vision.",
                    parameters: z.object({
                      path: z.string(),
                      question: z.string().optional(),
                      max_frames: z.number().optional(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("watch_video", a),
                  });

                  // Always register browser tools so transient browser-daemon restarts never crash the
                  // SDK with NoSuchToolError ("Model tried to call unavailable tool 'browser_navigate'").
                  sdkTools.browser_navigate = tool({
                    description: "Navigate the persistent isolated workspace Cloud Browser to a URL or active preview server.",
                    parameters: z.object({ url: z.string(), project: z.string().optional() }),
                    execute: async (a) => executeTool("browser_navigate", a),
                  });
                  sdkTools.browser_inspect = tool({
                    description: "Inspect the active Cloud Browser page DOM elements, visible text, console errors, and network failures.",
                    parameters: z.object({ project: z.string().optional() }),
                    execute: async (a) => executeTool("browser_inspect", a),
                  });
                  sdkTools.browser_screenshot = tool({
                    description: "Capture a PNG screenshot into .gyra/screenshots/, automatically run live multimodal pixel QA (detecting contrast/visibility/overlap issues), and return DOM overflow/console diagnostics.",
                    parameters: z.object({
                      url: z.string().optional(),
                      selector: z.string().optional(),
                      full_page: z.boolean().optional(),
                      viewport: z.object({ width: z.number(), height: z.number() }).optional(),
                      question: z.string().optional(),
                      skip_vision: z.boolean().optional(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("browser_screenshot", a),
                  });
                  sdkTools.browser_record = tool({
                    description: "Record a real H.264 MP4 screen recording of the Cloud Browser (with optional scripted click/fill/scroll steps during capture) into .gyra/recordings/ and visually review the motion.",
                    parameters: z.object({
                      url: z.string().optional(),
                      duration_sec: z.number().optional(),
                      fps: z.number().optional(),
                      actions: z
                        .array(
                          z.object({
                            action: z.enum(["click", "fill", "scroll", "press_key"]),
                            selector: z.string().optional(),
                            value: z.string().optional(),
                            deltaY: z.number().optional(),
                            wait_ms: z.number().optional(),
                          }),
                        )
                        .optional(),
                      watch_after: z.boolean().optional(),
                      question: z.string().optional(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("browser_record", a),
                  });
                  if (allowWrite) {
                    sdkTools.browser_interact = tool({
                      description: "Interact with the Cloud Browser page (click, fill, select, press_key, scroll, wait_for) by elementIndex or CSS selector.",
                      parameters: z.object({
                        action: z.enum(["click", "fill", "select", "press_key", "scroll", "wait_for"]),
                        elementIndex: z.number().optional(),
                        selector: z.string().optional(),
                        value: z.string().optional(),
                        pressEnter: z.boolean().optional(),
                        deltaY: z.number().optional(),
                        project: z.string().optional(),
                      }),
                      execute: async (a) => executeTool("browser_interact", a),
                    });
                  }

                if (allowWrite) {
                  sdkTools.create_project = tool({
                    description: "Create a new isolated project directory inside this conversation workspace.",
                    parameters: z.object({
                      name: z.string(),
                      template: z
                        .enum([
                          "web_app",
                          "api_service",
                          "crawler_bot",
                          "blank",
                          "python_service",
                          "fullstack_monorepo",
                        ])
                        .optional(),
                      setActive: z.boolean().optional(),
                    }),
                    execute: async (a) => executeTool("create_project", a),
                  });
                  sdkTools.create_directory = tool({
                    description: "Create a nested directory inside the active or specified project.",
                    parameters: z.object({ path: z.string(), project: z.string().optional() }),
                    execute: async (a) => executeTool("create_directory", a),
                  });
                  sdkTools.move_file = tool({
                    description: "Move or rename a file or directory within a project.",
                    parameters: z.object({
                      from: z.string(),
                      to: z.string(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("move_file", a),
                  });
                  sdkTools.copy_file = tool({
                    description: "Copy any text or binary file (images, videos, audio, PDFs, fonts) or entire folder within the sandbox or from another permitted project.",
                    parameters: z.object({
                      from: z.string(),
                      to: z.string(),
                      fromProject: z.string().optional(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("copy_file", a),
                  });
                  sdkTools.query_database = tool({
                    description: "Execute real SQLite DDL/DML/SELECT queries against a persistent SQLite database file (default data/app.db) in the workspace.",
                    parameters: z.object({
                      sql: z.string(),
                      dbPath: z.string().optional(),
                      params: z.array(z.union([z.string(), z.number(), z.boolean(), z.null()])).optional(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("query_database", a),
                  });
                  sdkTools.multi_edit_file = tool({
                    description: "Atomically apply multiple hunks with 3-tier matching (exact, line-trimmed whitespace, indentation-preserving fuzzy block) and +/-5 line diagnostic context on failure.",
                    parameters: z.object({
                      path: z.string(),
                      edits: z.array(
                        z.object({
                          old_text: z.string(),
                          new_text: z.string(),
                          expected_replacements: z.number().optional(),
                        }),
                      ),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("multi_edit_file", a),
                  });
                  sdkTools.edit_file = tool({
                    description: "Surgically edit an existing file using exact search-and-replace blocks.",
                    parameters: z.object({
                      path: z.string(),
                      edits: z.array(z.object({ find: z.string(), replace: z.string() })),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("edit_file", a),
                  });
                  sdkTools.write_file = tool({
                    description: "Create a new file or replace a file completely.",
                    parameters: z.object({
                      path: z.string(),
                      content: z.string(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("write_file", a),
                  });
                  sdkTools.delete_file = tool({
                    description: "Delete a file from the workspace.",
                    parameters: z.object({ path: z.string(), project: z.string().optional() }),
                    execute: async (a) => executeTool("delete_file", a),
                  });
                  sdkTools.run_command = tool({
                    description:
                      "Execute a shell command inside the active project root (cwd is already the project root — run relative commands directly without `cd /workspace/...`). Provide a concise 2–5 word plain-English `summary` describing what the command does.",
                    parameters: z.object({
                      command: z.string(),
                      summary: z
                        .string()
                        .optional()
                        .describe("Concise 2–5 word human-readable title, e.g. 'Inspect project files' or 'Run build check'."),
                      timeoutMs: z.number().optional(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("run_command", a),
                  });
                  sdkTools.manage_preview = tool({
                    description: "Start, stop, restart, or check a project's background preview/API server on an isolated port.",
                    parameters: z.object({
                      action: z.enum(["start", "stop", "restart", "status"]),
                      command: z.string().optional(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("manage_preview", a),
                  });
                  sdkTools.manage_packages = tool({
                    description: "List, search, install, or remove npm packages in the workspace.",
                    parameters: z.object({
                      action: z.enum(["list", "search", "install", "remove"]),
                      query: z.string().optional(),
                      packages: z.array(z.string()).optional(),
                      dev: z.boolean().optional(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("manage_packages", a),
                  });
                  sdkTools.github_workflow = tool({
                    description: "Full local & remote Git workflow: init, status, diff, branch, commit, push, pull, clone, commit_push, and create_pr.",
                    parameters: z.object({
                      action: z.enum([
                        "init",
                        "status",
                        "diff",
                        "branch",
                        "commit",
                        "push",
                        "pull",
                        "clone",
                        "commit_push",
                        "create_pr",
                      ]),
                      repo: z.string().optional(),
                      remoteUrl: z.string().optional(),
                      branch: z.string().optional(),
                      message: z.string().optional(),
                      title: z.string().optional(),
                      body: z.string().optional(),
                      base: z.string().optional(),
                      pathSpec: z.string().optional(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("github_workflow", a),
                  });
                  sdkTools.git_checkpoint = tool({
                    description: "Create a lightweight hidden Git ref snapshot (refs/gyra-checkpoints/<id>) of the workspace before destructive edits.",
                    parameters: z.object({
                      label: z.string().optional(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("git_checkpoint", a),
                  });
                  sdkTools.rollback_checkpoint = tool({
                    description: "Instantly revert workspace files back to a saved git_checkpoint ID.",
                    parameters: z.object({
                      checkpoint_id: z.string(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("rollback_checkpoint", a),
                  });
                  sdkTools.start_daemon = tool({
                    description: "Spawn a non-blocking background daemon process with PID tracking and 1,000-line stdout/stderr ring buffer.",
                    parameters: z.object({
                      command: z.string(),
                      name: z.string().optional(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("start_daemon", a),
                  });
                  sdkTools.stop_daemon = tool({
                    description: "Stop a background daemon and its child process group cleanly.",
                    parameters: z.object({
                      daemon_id: z.string(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("stop_daemon", a),
                  });
                  sdkTools.update_project_memory = tool({
                    description: "Create or update GYRA.md persistent project memory sections.",
                    parameters: z.object({
                      content: z.string(),
                      section: z.string().optional(),
                      mode: z.enum(["upsert_section", "append", "replace"]).optional(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("update_project_memory", a),
                  });
                  sdkTools.expose_tunnel = tool({
                    description: "Expose a local preview port via cloudflared as a temporary public HTTPS URL for webhook testing.",
                    parameters: z.object({
                      port: z.number(),
                      action: z.enum(["start", "stop", "status"]).optional(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("expose_tunnel", a),
                  });
                  sdkTools.deploy_project = tool({
                    description: "Deploy workspace to Vercel, Cloudflare Pages, or export a production Dockerfile + healthcheck bundle.",
                    parameters: z.object({
                      provider: z.enum(["vercel", "cloudflare", "docker_export"]),
                      prod: z.boolean().optional(),
                      project: z.string().optional(),
                    }),
                    execute: async (a) => executeTool("deploy_project", a),
                  });
                }

                let interceptedAgenticReasoning = false;
                const agenticModelWithThought =
                  buildReasoningInterceptModel(activeModel, (rDelta) => {
                    interceptedAgenticReasoning = true;
                    onReasoningChunk(rDelta);
                  }) ?? activeModel.aiSdkModel;

                let pendingStreamCallId: string | undefined;
                const consumeStreamCallId = () => {
                  const id = pendingStreamCallId;
                  pendingStreamCallId = undefined;
                  return id;
                };

                // Progressive tool-pack scoping: keep a crisp core toolset (~16 tools) and activate
                // specialized packs on-demand by prompt/workspace intent to prevent 45-tool schema dilution.
                const promptText = String(lastUserTurn?.content ?? "");
                const promptLower = promptText.toLowerCase();
                const CORE_TOOL_NAMES = new Set([
                  "list_workspace_projects",
                  "create_project",
                  "inspect_project",
                  "list_files",
                  "list_sandbox_assets",
                  "read_file",
                  "search_code",
                  "copy_file",
                  "move_file",
                  "multi_edit_file",
                  "edit_file",
                  "write_file",
                  "delete_file",
                  "run_command",
                  "run_diagnostics",
                  "run_tests",
                  "manage_preview",
                  "browser_navigate",
                  "browser_inspect",
                  "browser_screenshot",
                  "browser_record",
                  "browser_interact",
                  "inspect_media",
                  "watch_video",
                  "web_search",
                  "update_task_checklist",
                  "publish_walkthrough",
                  "propose_plan",
                  "ask_clarification",
                  "render_genui",
                ]);
                const needBrowserPack =
                  /\b(browser|screenshot|visual|layout|responsive|ui|page|website|landing|dashboard|preview|crawl|docs|http|https|url|verify|click|form|login|register|signup)\b/i.test(
                    promptLower,
                  );
                const needGitPack =
                  /\b(git|github|commit|branch|push|pull|pr|checkpoint|rollback|revert|diff)\b/i.test(
                    promptLower,
                  );
                const needWorkspaceMultiPack =
                  convProjects.length > 1 ||
                  /\b(project|folder|directory|move|rename|package|npm|install|dependency|memory|vinsin\.md|gyra\.md|multi|workspace|separate|ecosystem|startup)\b/i.test(
                    promptLower,
                  );
                const needLspDeepPack =
                  /\b(reference|references|hover|type|symbol|refactor|rename|typescript|tsconfig|lsp|import|definition|bug|crash|debug)\b/i.test(
                    promptLower,
                  );
                const needOpsSecurityPack =
                  /\b(daemon|background|worker|bot|telegram|webhook|secret|env|vault|token|api key|mcp|sql|sqlite|database|db|table|subagent|delegate|tunnel|cloudflared|deploy|vercel|docker|cloudflare)\b/i.test(
                    promptLower,
                  );

                const activeToolEntries = Object.entries(sdkTools).filter(([toolName]) => {
                  if (!webSearchEnabled && (toolName === "web_search" || toolName === "crawl_url")) {
                    return false;
                  }
                  if (
                    !memoryEnabled &&
                    (toolName === "read_project_memory" || toolName === "update_project_memory")
                  ) {
                    return false;
                  }
                  if (CORE_TOOL_NAMES.has(toolName)) return true;
                  // Always expose core workspace, Git/GitHub, MCP, LSP, and sub-agent capabilities
                  // rather than hiding them behind brittle prompt keyword regexes.
                  if (
                    toolName === "github_workflow" ||
                    toolName === "git_checkpoint" ||
                    toolName === "rollback_checkpoint" ||
                    toolName === "mcp_tools" ||
                    toolName === "query_library_docs" ||
                    toolName === "run_security_scan" ||
                    toolName === "devtools_inspect_page" ||
                    toolName === "playwright_verify_flow" ||
                    toolName === "discover_integrations" ||
                    toolName === "request_integration_auth" ||
                    toolName === "integration_action" ||
                    toolName === "spawn_subagent" ||
                    toolName === "spawn_parallel_subagents" ||
                    toolName === "list_workspace_projects" ||
                    toolName === "create_project" ||
                    toolName === "create_directory" ||
                    toolName === "move_file" ||
                    toolName === "manage_packages" ||
                    toolName === "read_project_memory" ||
                    toolName === "update_project_memory" ||
                    toolName === "find_symbol" ||
                    toolName === "find_references" ||
                    toolName === "get_hover_info"
                  ) {
                    return true;
                  }
                  // Always include any tool explicitly referenced by name in the user prompt
                  if (promptLower.includes(toolName.toLowerCase())) return true;
                  if (
                    needBrowserPack &&
                    (toolName.startsWith("browser_") || toolName === "crawl_url")
                  ) {
                    return true;
                  }
                  if (
                    needOpsSecurityPack &&
                    (toolName.includes("daemon") ||
                      toolName === "request_env_var" ||
                      toolName === "manage_secrets" ||
                      toolName === "query_database" ||
                      toolName === "expose_tunnel" ||
                      toolName === "deploy_project")
                  ) {
                    return true;
                  }
                  return false;
                });

                const wrappedTools = Object.fromEntries(
                  activeToolEntries.map(([k, t]) => [
                    k,
                    {
                      ...t,
                      execute: t.execute
                        ? async (args: unknown, opts: Parameters<NonNullable<typeof t.execute>>[1]) =>
                            executeTool(k, (args ?? {}) as Record<string, unknown>, consumeStreamCallId() ?? opts?.toolCallId)
                        : undefined,
                    },
                  ]),
                ) as Record<string, CoreTool>;

                const runSdkStreamWithTokenBudget = async (
                  tokenBudget: number | undefined,
                  messagesForRun: CoreMessage[] = coreMessages,
                ) => {
                  const localStepAbort = new AbortController();
                  let pausedCleanlyByTool = false;
                  let stalledByLag = false;
                  let streamedAssistantText = "";
                  const STREAM_STALL_TIMEOUT_MS = 110_000;
                  let stallTimer: NodeJS.Timeout | null = null;
                  const resetStallTimer = () => {
                    if (stallTimer) clearTimeout(stallTimer);
                    stallTimer = setTimeout(() => {
                      stalledByLag = true;
                      localStepAbort.abort();
                    }, STREAM_STALL_TIMEOUT_MS);
                  };
                  const onParentAbort = () => localStepAbort.abort();
                  if (taskSignal.aborted) {
                    localStepAbort.abort();
                  } else {
                    taskSignal.addEventListener("abort", onParentAbort, { once: true });
                  }

                  try {
                    resetStallTimer();
                    const remainingSteps = Math.max(
                      1,
                      (usageTracker.limits.maxSteps ?? 120) - usageTracker.snapshot().stepsUsed,
                    );
                    const result = streamText({
                      model: agenticModelWithThought,
                      system: baseSystemPrompt,
                      messages: messagesForRun,
                      tools: wrappedTools,
                      experimental_toolCallStreaming: true,
                      ...(typeof tokenBudget === "number" ? { maxTokens: tokenBudget } : {}),
                      maxRetries: routeIdx + 1 < candidateModels.length ? 0 : 1,
                      maxSteps: remainingSteps,
                      abortSignal: localStepAbort.signal,
                    });

                    let stepOutputChars = 0;
                    for await (const part of result.fullStream) {
                      resetStallTimer();
                      if (part.type === "reasoning" && !interceptedAgenticReasoning) {
                        stepOutputChars += part.textDelta.length;
                        onReasoningChunk(part.textDelta);
                      } else if (part.type === "tool-call-streaming-start") {
                        pendingStreamCallId = part.toolCallId;
                        emittedAnyOutput = true;
                        telemetry.recordVisibleChunk(false);
                        send({
                          type: EventType.TOOL_CALL_START,
                          toolCallId: part.toolCallId,
                          toolName: part.toolName,
                          args: {},
                        });
                      } else if (part.type === "tool-call-delta") {
                        stepOutputChars += part.argsTextDelta.length;
                        telemetry.recordVisibleChunk(false);
                        send({
                          type: EventType.TOOL_CALL_ARGS,
                          toolCallId: part.toolCallId,
                          delta: part.argsTextDelta,
                        });
                      } else if (part.type === "text-delta" && part.textDelta) {
                        stepOutputChars += part.textDelta.length;
                        streamedAssistantText += part.textDelta;
                        onProseChunk(part.textDelta);
                      } else if (part.type === "step-finish") {
                        const u =
                          "usage" in part && part.usage
                            ? (part.usage as { promptTokens?: number; completionTokens?: number })
                            : undefined;
                        usageTracker.recordModelStep({
                          model: activeModel.upstreamModelId,
                          provider: activeModel.providerId,
                          promptTokens: u?.promptTokens,
                          completionTokens: u?.completionTokens,
                          fallbackInputChars: baseSystemPrompt.length + 1_600,
                          fallbackOutputChars: stepOutputChars,
                        });
                        stepOutputChars = 0;
                        const usageSnap = emitUsageSnapshot();
                        if (usageSnap.budgetExhausted) {
                          budgetStopReason = usageSnap.budgetReason;
                          pausedCleanlyByTool = true;
                          onProseChunk(
                            `\n\n**Paused at execution budget:** ${usageSnap.budgetReason}. All completed edits are preserved in \`/workspace/${currentActiveSlug}\`.`,
                          );
                          localStepAbort.abort();
                          break;
                        }
                        if (pauseRunAfterStep) {
                          // Immediately stop multi-step loop after ask_clarification / propose_plan
                          // so the agent waits for the user's Q&A selection or Plan approval!
                          pausedCleanlyByTool = true;
                          localStepAbort.abort();
                          break;
                        }
                      } else if (part.type === "error") {
                        if (pausedCleanlyByTool) break;
                        throw part.error instanceof Error ? part.error : new Error(String(part.error));
                      }
                    }
                    if (stalledByLag && !taskSignal.aborted) {
                      throw new Error(
                        "Upstream model paused due to lag or timeout. Everything built so far is saved right where Vinsin stopped — click Continue to pick up from here.",
                      );
                    }
                  } catch (streamErr) {
                    if (stalledByLag && !taskSignal.aborted) {
                      throw new Error(
                        "Upstream model paused due to lag or timeout. Everything built so far is saved right where Vinsin stopped — click Continue to pick up from here.",
                      );
                    }
                    if (!pausedCleanlyByTool) throw streamErr;
                  } finally {
                    if (stallTimer) clearTimeout(stallTimer);
                    taskSignal.removeEventListener("abort", onParentAbort);
                  }
                  return streamedAssistantText;
                };

                // No artificial application-level output token ceiling; only fall back to a bounded
                // budget if an upstream model explicitly rejects unbounded max_tokens.
                let sdkBudgetUsed: number | undefined = undefined;
                let lastSdkText = "";
                try {
                  lastSdkText = await runSdkStreamWithTokenBudget(sdkBudgetUsed, coreMessages);
                } catch (budgetErr) {
                  const bMsg = budgetErr instanceof Error ? budgetErr.message : String(budgetErr);
                  if (!emittedAnyOutput && /max_tokens|token_rate_limit|credit_hold/i.test(bMsg)) {
                    telemetry.recordRetry();
                    sdkBudgetUsed = 16_384;
                    lastSdkText = await runSdkStreamWithTokenBudget(sdkBudgetUsed, coreMessages);
                  } else {
                    throw budgetErr;
                  }
                }

                // Automatic Verification & Bounded Repair Completion Gate (max 3 repair cycles):
                // If code files were edited and diagnostics/tests are unrun or failed, verify automatically
                // and run bounded repair passes before declaring completion.
                const sdkConversation: CoreMessage[] = [...coreMessages];
                while (
                  !pauseRunAfterStep &&
                  !taskSignal.aborted &&
                  !usageTracker.checkBudget().exceeded &&
                  verificationLoop.needsCompletionGate() &&
                  verificationLoop.canAttemptRepair()
                ) {
                  const gateDiag = await runWorkspaceDiagnostics(currentActiveSlug);
                  const gateDiagSummary =
                    gateDiag.diagnostics.length === 0
                      ? `0 errors (${gateDiag.checkedTools.join(", ") || "clean"})`
                      : gateDiag.diagnostics
                          .slice(0, 15)
                          .map((d) => `[${d.source}] ${d.file}:${d.line}:${d.column} — ${d.message}`)
                          .join("\n");
                  verificationLoop.recordDiagnosticsResult(gateDiag.errorCount, gateDiagSummary);
                  send({
                    type: EventType.CUSTOM,
                    name: "gyra:qa_checks",
                    value: [
                      {
                        id: `qa-gate-diag-${Date.now()}`,
                        label: `Auto Verification (${currentActiveSlug})`,
                        status: gateDiag.passed ? "pass" : "warn",
                        detail: gateDiag.passed
                          ? "0 errors"
                          : `${gateDiag.errorCount} error(s) — auto-repairing`,
                      },
                    ],
                  });

                  const gateTests = await runWorkspaceTests(currentActiveSlug);
                  verificationLoop.recordTestResult({
                    passed: gateTests.passed,
                    skipped: gateTests.skipped,
                    failedCount: gateTests.failedCount,
                    summary: gateTests.rawOutput,
                  });
                  if (!gateTests.skipped) {
                    send({
                      type: EventType.CUSTOM,
                      name: "gyra:qa_checks",
                      value: [
                        {
                          id: `qa-gate-test-${Date.now()}`,
                          label: `Auto Tests (${currentActiveSlug} · ${gateTests.runner})`,
                          status: gateTests.passed ? "pass" : "warn",
                          detail: gateTests.passed
                            ? `Exit 0 (${gateTests.durationMs}ms)`
                            : `${gateTests.failedCount} failed — auto-repairing`,
                        },
                      ],
                    });
                  }

                  const hasGateIssues =
                    gateDiag.errorCount > 0 || (!gateTests.skipped && !gateTests.passed);
                  if (!hasGateIssues) break;

                  const report = [
                    gateDiag.errorCount > 0
                      ? `Diagnostics (${gateDiag.errorCount} error(s)):\n${gateDiagSummary}`
                      : "",
                    !gateTests.skipped && !gateTests.passed
                      ? `Tests (${gateTests.runner}, exit ${gateTests.exitCode}):\n${gateTests.rawOutput.slice(0, 1_800)}`
                      : "",
                  ]
                    .filter(Boolean)
                    .join("\n\n");
                  const repairPrompt = verificationLoop.consumeRepairCycle(report);
                  appendAuditEvent({
                    taskId,
                    conversationId,
                    projectSlug: currentActiveSlug,
                    userId: scopedUserId,
                    category: "recovery",
                    action: "completion_gate_repair",
                    status: "warn",
                    summary: `Triggered bounded repair pass: ${report.slice(0, 220)}`,
                  });
                  if (lastSdkText.trim()) {
                    sdkConversation.push({ role: "assistant", content: lastSdkText.slice(0, 8_000) });
                    onProseChunk("\n\n");
                  }
                  sdkConversation.push({ role: "user", content: repairPrompt });
                  lastSdkText = await runSdkStreamWithTokenBudget(sdkBudgetUsed, sdkConversation);
                }

                // If the user sent a live steer while final prose was streaming (after the last tool call),
                // absorb it seamlessly in-flight without dropping it or aborting the active run.
                let steerContinues = 0;
                while (!pauseRunAfterStep && !taskSignal.aborted && !usageTracker.checkBudget().exceeded && steerContinues < 3) {
                  const trailingSteer = pullLiveSteeringNote();
                  if (!trailingSteer) break;
                  steerContinues += 1;
                  if (lastSdkText.trim()) {
                    sdkConversation.push({ role: "assistant", content: lastSdkText.slice(0, 8_000) });
                    onProseChunk("\n\n");
                  }
                  sdkConversation.push({ role: "user", content: trailingSteer });
                  lastSdkText = await runSdkStreamWithTokenBudget(sdkBudgetUsed, sdkConversation);
                }
              }

              lastRouteError = null;
              break;
            } catch (routeErr) {
              lastRouteError = routeErr;
              const errMsg = routeErr instanceof Error ? routeErr.message : String(routeErr);
              console.warn(
                `[gyra-agent] route ${activeModel.upstreamModelId} failed (emitted=${emittedAnyOutput}):`,
                errMsg.slice(0, 260),
              );
              const isRecoverableRouteFailure =
                isQuotaOrUnavailableError(errMsg) ||
                /timeout|timed.?out|stalled|502|503|504|ECONNRESET|fetch failed/i.test(errMsg);
              if (
                !taskSignal.aborted &&
                routeIdx + 1 < candidateModels.length &&
                isRecoverableRouteFailure
              ) {
                markModelRouteCooldown(activeModel, errMsg);
                // If partial work already happened on the previous route, hand off cleanly to the
                // next healthy model in the pool so the task finishes instead of stopping mid-job.
                if (emittedAnyOutput) {
                  rawMessages.push({
                    role: "user",
                    content:
                      "The previous model hit a temporary limit mid-task. Inspect the current workspace state if needed and continue seamlessly from where work paused without repeating already-completed edits.",
                  });
                }
                continue;
              }
              throw routeErr;
            }
          }
          if (lastRouteError) {
            throw lastRouteError;
          }

          if (messageStarted) {
            send({ type: EventType.TEXT_MESSAGE_END, messageId });
          }

          const needsPlanApproval = pauseRunAfterStep && !pausedForClarification;
          emitPhase(needsPlanApproval ? "waiting_approval" : "completed");
          telemetry.recordVerification(verificationLoop.snapshot());
          const finalUsageSnap = emitUsageSnapshot();
          emitMetricsSnapshot();
          void activeRouteDriver;
          void budgetStopReason;
          const evalRecord = telemetry.finalizeAndPersist(
            needsPlanApproval ? "waiting_approval" : "completed",
            activeRouteLabel,
          );

          // Emit real-time count of running background previews + daemons for this conversation
          const postAwareness = buildConversationAwarenessLedger({
            conversationId,
            activeProjectSlug: currentActiveSlug,
            userId: scopedUserId,
          });
          const runningBgCount =
            postAwareness.activePreviewsCount + postAwareness.activeDaemonsCount;
          send({
            type: EventType.CUSTOM,
            name: "gyra:active_jobs_status",
            value: { count: runningBgCount },
          });

          // Persist concise structured turn digest in SQLite so future turns & model switches
          // accurately recall chat history, files changed, and verified commands.
          if (conversationId) {
            try {
              appendConversationDigestEntry(conversationId, {
                taskId,
                timestamp: new Date().toISOString(),
                projectSlug: currentActiveSlug,
                projectsTouched: evalRecord.projectsTouched,
                modelLabel: activeRouteLabel,
                status: needsPlanApproval ? "waiting_approval" : "completed",
                userGoal: evalRecord.userRequest.slice(0, 220),
                filesChanged: evalRecord.filesChanged.map((f) => f.path).slice(0, 12),
                commandsVerified: evalRecord.commandsExecuted
                  .filter((c) => c.exitCode === 0)
                  .map((c) => c.command.slice(0, 80))
                  .slice(0, 6),
                outcomeSummary: (evalRecord.finalDeliveryExcerpt || "Completed workspace turn.")
                  .replace(/\s+/g, " ")
                  .slice(0, 260),
              });
            } catch {
              // Non-fatal: never interrupt run completion if digest persistence fails
            }
          }

          send({
            type: EventType.STATE_SNAPSHOT,
            project: currentActiveSlug,
            files: readWorkspaceFilesOnDisk(currentActiveSlug),
          });
          send({
            type: EventType.RUN_FINISHED,
            runId,
            taskId,
            evalRunId: telemetry.id,
            activeProject: currentActiveSlug,
            pausedForApproval: needsPlanApproval,
            usage: finalUsageSnap,
            verification: verificationLoop.snapshot(),
          });
          return {
            status: needsPlanApproval ? "waiting_approval" : "completed",
            activeProject: currentActiveSlug,
          };
        } catch (err) {
          // STRICT USER-STOP RULE: Only mark as user-stopped (`cancelled: true`) when the user
          // actually clicked Stop (`taskSignal.aborted`). Upstream AbortErrors / dropped sockets
          // are real connection/timeout interruptions and must explain why the run paused.
          const isUserStop = Boolean(taskSignal.aborted);
          const rawMsg = err instanceof Error ? err.message : String(err || "");
          if (!isUserStop) {
            console.warn(
              `[gyra-agent] task ${taskId} failed on ${activeRouteLabel}:`,
              rawMsg.slice(0, 320),
            );
          }
          const cleanErr = isUserStop
            ? "Run stopped by user."
            : sanitizeProviderErrorMessage(rawMsg);
          if (!isUserStop) {
            telemetry.recordFatalError(cleanErr);
          }
          if (messageStarted) {
            send({ type: EventType.TEXT_MESSAGE_END, messageId });
          }
          emitPhase(isUserStop ? "cancelled" : "failed");
          emitMetricsSnapshot();
          const interruptedEval = telemetry.finalizeAndPersist(
            isUserStop ? "cancelled" : "failed",
            activeRouteLabel,
          );

          // CRITICAL: Always snapshot all files already written on disk BEFORE emitting RUN_ERROR
          // so partial work is frozen exactly where the AI stopped and NEVER cleared!
          try {
            const preservedFiles = readWorkspaceFilesOnDisk(currentActiveSlug);
            if (Object.keys(preservedFiles).length > 0) {
              send({
                type: EventType.STATE_SNAPSHOT,
                project: currentActiveSlug,
                files: preservedFiles,
              });
            }
          } catch {
            // non-fatal
          }

          // Persist partial turn progress into SQLite digest so Continue or model switch knows
          // every file already written and every command already verified before the pause.
          if (conversationId) {
            try {
              appendConversationDigestEntry(conversationId, {
                taskId,
                timestamp: new Date().toISOString(),
                projectSlug: currentActiveSlug,
                projectsTouched: interruptedEval.projectsTouched,
                modelLabel: activeRouteLabel,
                status: isUserStop ? "cancelled" : "failed",
                userGoal: interruptedEval.userRequest.slice(0, 220),
                filesChanged: interruptedEval.filesChanged.map((f) => f.path).slice(0, 12),
                commandsVerified: interruptedEval.commandsExecuted
                  .filter((c) => c.exitCode === 0)
                  .map((c) => c.command.slice(0, 80))
                  .slice(0, 6),
                outcomeSummary: `Paused mid-task (${cleanErr.slice(0, 140)}). Preserved ${interruptedEval.filesChanged.length} modified file(s). Ready to continue.`,
              });
            } catch {
              // non-fatal
            }
          }

          send({
            type: EventType.RUN_ERROR,
            cancelled: isUserStop,
            evalRunId: telemetry.id,
            message: cleanErr,
          });
          return {
            status: isUserStop ? "cancelled" : "failed",
            activeProject: currentActiveSlug,
            errorMessage: cleanErr,
          };
        }
}
