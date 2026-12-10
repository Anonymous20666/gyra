import {
  deriveConversationTitle,
  detectFileLanguage,
  type AgentInlinePreview,
  type AgentRun,
  type ConversationThread,
  type ModelEndpoint,
  type ProjectWorkspaceBucket,
  type PrototypeProject,
  type QaCheckItem,
  type TerminalEntry,
  type TimelineStep,
  type WorkspaceFile,
} from "./prototypeEngine";

export interface VpsProjectRecord {
  id: string;
  name: string;
  slug: string;
  rootPath: string;
  port: number;
  status: string;
  updatedAt: string;
}

export interface VpsFileRecord {
  path: string;
  language?: string;
  content: string;
  isBinary?: boolean;
  byteSize?: number;
  mediaKind?: "image" | "video" | "audio" | "pdf";
}

export interface VpsLlmStatus {
  configured: boolean;
  provider: string | null;
  model: string | null;
  publicLabel?: string;
}

export interface VpsWorkspaceBootstrap {
  ok: boolean;
  activeProjectSlug: string;
  projects: VpsProjectRecord[];
  files: Record<string, VpsFileRecord>;
  directories?: string[];
  gitStatus?: Record<string, "M" | "A" | "U" | "D">;
  conversationWorkspace?: {
    conversationId: string;
    projectSlugs: string[];
    activeProjectSlug: string;
    allowCrossWorkspaceAccess?: boolean;
  } | null;
  ownerConversationWorkspace?: {
    conversationId: string;
    projectSlugs: string[];
    activeProjectSlug: string;
    allowCrossWorkspaceAccess?: boolean;
  } | null;
  runningPreviews?: Array<{
    slug: string;
    running: boolean;
    port: number | null;
    status: string;
    httpStatus: number | null;
    proxyPath: string;
  }>;
  llm: VpsLlmStatus;
}

export interface LiveBootstrapState {
  projects: PrototypeProject[];
  activeProjectId: string;
  buckets: Record<string, ProjectWorkspaceBucket>;
  conversations: ConversationThread[];
  activeConversationId: string;
  terminalEntries: TerminalEntry[];
}

export function cleanPublicWorkspaceRoot(slug: string, rawRoot?: string): string {
  if (!rawRoot || rawRoot.includes("/srv/workspaces")) {
    return `/workspace/${slug}`;
  }
  return rawRoot;
}

export function createInitialLiveState(): LiveBootstrapState {
  const starterProject: PrototypeProject = {
    id: "vps-gyra-starter",
    slug: "gyra-starter",
    name: "gyra-starter",
    category: "coding",
    summary: "Isolated cloud workspace at /workspace/gyra-starter.",
    runtime: "Gyra Cloud Runtime",
    status: "active",
    fileCount: 0,
    updatedAt: "live",
    lastRunTitle: "Ready for your first prompt",
  };

  const starterConv: ConversationThread = {
    id: "conv-live-initial",
    projectId: starterProject.id,
    title: "New Conversation",
    updatedLabel: "now",
    runs: [],
  };

  const starterBucket: ProjectWorkspaceBucket = {
    projectId: starterProject.id,
    rootFolder: "/workspace/gyra-starter",
    files: {},
    activeFilePath: "",
    checkpoints: [
      {
        id: "cp-live-baseline",
        label: "v1 Initial Workspace",
        timestamp: "live",
        note: "Loaded from cloud workspace",
        filesSnapshot: {},
      },
    ],
    activeCheckpointId: "cp-live-baseline",
  };

  return {
    projects: [starterProject],
    activeProjectId: starterProject.id,
    buckets: { [starterProject.id]: starterBucket },
    conversations: [starterConv],
    activeConversationId: starterConv.id,
    terminalEntries: [
      {
        id: "term-boot-live",
        kind: "info",
        text: "Connected to Gyra workspace shell (/workspace/gyra-starter). Run any command (ls -la, npm test, node --version).",
        timestamp: "live",
      },
    ],
  };
}

export function mapVpsFilesToWorkspaceFiles(
  vpsFiles: Record<string, VpsFileRecord>,
): Record<string, WorkspaceFile> {
  const out: Record<string, WorkspaceFile> = {};
  for (const [rawPath, file] of Object.entries(vpsFiles ?? {})) {
    const cleanPath = (file.path || rawPath).replace(/^\/+/, "");
    if (!cleanPath) continue;
    const content = typeof file.content === "string" ? file.content : "";
    out[cleanPath] = {
      path: cleanPath,
      language: detectFileLanguage(cleanPath),
      originalContent: content,
      content,
      isBinary: file.isBinary,
      byteSize: file.byteSize,
      mediaKind: file.mediaKind,
    };
  }
  return out;
}

export function mapVpsProjectsToPrototypeProjects(
  vpsProjects: VpsProjectRecord[],
  activeSlug: string,
  activeFileCount: number,
  existingBuckets?: Record<string, ProjectWorkspaceBucket>,
): PrototypeProject[] {
  return vpsProjects.map((proj) => {
    const isActive = proj.slug === activeSlug;
    const existingCount = existingBuckets?.[proj.id]
      ? Object.keys(existingBuckets[proj.id].files).length
      : 0;
    const cleanRoot = cleanPublicWorkspaceRoot(proj.slug, proj.rootPath);
    return {
      id: proj.id || `vps-${proj.slug}`,
      slug: proj.slug,
      name: proj.name || proj.slug,
      category: "coding",
      summary: `Isolated cloud workspace at ${cleanRoot}.`,
      runtime: "Gyra Cloud Runtime",
      status: proj.status === "running" || isActive ? "active" : "idle",
      fileCount: isActive ? activeFileCount : existingCount,
      port: proj.port,
      updatedAt: proj.updatedAt || "live",
      lastRunTitle: "Live cloud workspace",
    };
  });
}

export function buildLiveProjectBucket(
  project: PrototypeProject,
  files: Record<string, WorkspaceFile>,
  rootPath?: string,
  prevActiveFile?: string,
  extra?: {
    directories?: string[];
    gitStatus?: Record<string, "M" | "A" | "U" | "D">;
    prevOpenTabs?: string[];
  },
): ProjectWorkspaceBucket {
  const sortedPaths = Object.keys(files).sort();
  const activeFilePath =
    prevActiveFile && files[prevActiveFile] ? prevActiveFile : (sortedPaths[0] ?? "");
  const existingTabs = (extra?.prevOpenTabs ?? []).filter((t) => Boolean(files[t]));
  const openTabs = activeFilePath
    ? Array.from(new Set([...existingTabs, activeFilePath]))
    : existingTabs;
  const snapshot = Object.fromEntries(
    Object.entries(files).map(([k, v]) => [k, v.content]),
  );
  const cleanRoot = cleanPublicWorkspaceRoot(project.slug, rootPath);

  return {
    projectId: project.id,
    rootFolder: cleanRoot,
    files,
    directories: extra?.directories ?? [],
    gitStatus: extra?.gitStatus ?? {},
    openTabs,
    activeFilePath,
    checkpoints: [
      {
        id: `${project.id}-cp-v1`,
        label: "v1 Baseline",
        timestamp: project.updatedAt || "live",
        note: `Loaded from ${cleanRoot}`,
        filesSnapshot: snapshot,
      },
    ],
    activeCheckpointId: `${project.id}-cp-v1`,
  };
}

export interface AgUiParsedEvent {
  type: string;
  [key: string]: unknown;
}

export function parseAgUiSseEvents(rawBuffer: string): {
  events: AgUiParsedEvent[];
  remainder: string;
} {
  const chunks = rawBuffer.split("\n\n");
  const remainder = chunks.pop() ?? "";
  const events: AgUiParsedEvent[] = [];

  for (const chunk of chunks) {
    const lines = chunk.split("\n");
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const jsonText = trimmed.slice(5).trim();
      if (!jsonText) continue;
      try {
        const parsed = JSON.parse(jsonText) as AgUiParsedEvent;
        if (parsed && typeof parsed.type === "string") {
          events.push(parsed);
        }
      } catch {
        // Ignore malformed SSE frames
      }
    }
  }

  return { events, remainder };
}

export function createPendingLiveAgentRun(params: {
  id: string;
  prompt: string;
  mode: "build" | "plan";
  modelLabel: string;
}): AgentRun {
  return {
    id: params.id,
    title: deriveConversationTitle(params.prompt),
    prompt: params.prompt,
    mode: params.mode,
    status: "running",
    startedAt: new Date().toTimeString().slice(0, 5),
    durationSec: 1,
    modelUsed: params.modelLabel,
    summary: "",
    thoughtTrace: {
      durationSec: 1,
      text: "",
    },
    steps: [],
    exploredReads: [],
    diffSuggestions: [],
    deliverables: [],
    inlinePreviews: [],
    genUiBlocks: [],
  };
}

function describeToolCallStart(
  toolName: string,
  args: Record<string, unknown>,
): {
  kind: TimelineStep["kind"];
  title: string;
  detail: string;
  targetTab: TimelineStep["targetTab"];
  targetFile?: string;
  targetUrl?: string;
} {
  const projPrefix = typeof args.project === "string" && args.project.trim() ? `[${args.project.trim()}] ` : "";
  switch (toolName) {
    case "create_project":
      return {
        kind: "edit",
        title: `Create isolated project "${String(args.name ?? "project")}"`,
        detail: `Initializing workspace root (${String(args.template ?? "web_app")})`,
        targetTab: "code",
      };
    case "list_workspace_projects":
      return {
        kind: "read",
        title: "Inspect conversation workspace projects",
        detail: "Listing isolated project roots & active ports",
        targetTab: "code",
      };
    case "create_directory":
      return {
        kind: "edit",
        title: `${projPrefix}Create directory ${String(args.path ?? "folder")}`,
        detail: "Creating directory hierarchy",
        targetTab: "code",
      };
    case "move_file":
      return {
        kind: "edit",
        title: `${projPrefix}Move ${String(args.from ?? args.path ?? "file")} → ${String(args.to ?? args.newPath ?? "")}`,
        detail: "Relocating workspace path safely",
        targetTab: "code",
      };
    case "query_database":
      return {
        kind: "command",
        title: `${projPrefix}Execute SQL on ${String(args.dbPath ?? "database.db")}`,
        detail: String(args.sql ?? "Querying SQLite database").slice(0, 72),
        targetTab: "terminal",
      };
    case "web_search":
      return {
        kind: "browser",
        title: `Research: "${String(args.query ?? "")}"`,
        detail: args.mode === "npm" ? "Verifying live npm package registry" : "Searching current 2026/2027 technical references",
        targetTab: "browser",
      };
    case "inspect_project":
      return {
        kind: "read",
        title: `${projPrefix}Inspect project stack & configuration`,
        detail: "Detecting framework, scripts & structure",
        targetTab: "code",
      };
    case "list_files":
      return {
        kind: "read",
        title: "List workspace files",
        detail: "Scanning project directory",
        targetTab: "code",
      };
    case "read_file": {
      const fp = String(args.path ?? "file");
      const range =
        args.startLine || args.endLine
          ? `L${args.startLine ?? 1}-${args.endLine ?? "end"}`
          : "full";
      return {
        kind: "read",
        title: `Read ${fp}`,
        detail: `Inspecting lines (${range})`,
        targetTab: "code",
        targetFile: fp,
      };
    }
    case "search_code":
      return {
        kind: "read",
        title: `Search codebase for "${String(args.query ?? "")}"`,
        detail: "Running indexed ripgrep search",
        targetTab: "code",
      };
    case "find_symbol":
      return {
        kind: "read",
        title: args.query ? `Find symbol "${String(args.query)}"` : "Index project symbols",
        detail: "Scanning definitions, imports & exports",
        targetTab: "code",
      };
    case "edit_file": {
      const fp = String(args.path ?? "file");
      return {
        kind: "edit",
        title: `Edit ${fp}`,
        detail: "Applying surgical diff patch",
        targetTab: "code",
        targetFile: fp,
      };
    }
    case "write_file": {
      const fp = String(args.path ?? "file");
      return {
        kind: "edit",
        title: `Write ${fp}`,
        detail: "Writing file to workspace",
        targetTab: "code",
        targetFile: fp,
      };
    }
    case "delete_file": {
      const fp = String(args.path ?? "file");
      return {
        kind: "edit",
        title: `Delete ${fp}`,
        detail: "Removing file from workspace",
        targetTab: "code",
        targetFile: fp,
      };
    }
    case "run_diagnostics":
      return {
        kind: "command",
        title: "Run static diagnostics & syntax checks",
        detail: "Verifying compiler & syntax health",
        targetTab: "terminal",
      };
    case "run_tests":
      return {
        kind: "command",
        title: args.command ? `Run tests (${String(args.command)})` : "Run workspace test suite",
        detail: "Executing automated assertions",
        targetTab: "terminal",
      };
    case "run_command": {
      const cmd = String(args.command ?? "shell command");
      return {
        kind: "command",
        title: `Run ${cmd}`,
        detail: "Streaming shell output",
        targetTab: "terminal",
      };
    }
    case "manage_preview": {
      const act = String(args.action ?? "start");
      return {
        kind: "preview",
        title: `${act === "stop" ? "Stop" : act === "status" ? "Check" : "Start"} live preview server`,
        detail: "Managing isolated workspace port",
        targetTab: "preview",
      };
    }
    case "browser_navigate": {
      const url = typeof args.url === "string" ? args.url : undefined;
      return {
        kind: "browser",
        title: url ? `Open ${url}` : "Navigate Gyra Cloud Browser",
        detail: "Loading live page & capturing DOM",
        targetTab: "browser",
        targetUrl: url,
      };
    }
    case "browser_inspect":
      return {
        kind: "browser",
        title: "Inspect Cloud Browser DOM & console",
        detail: "Reading controls, console & network status",
        targetTab: "browser",
      };
    case "browser_interact": {
      const act = String(args.action ?? "interact");
      const target =
        args.elementIndex !== undefined
          ? `element [${String(args.elementIndex)}]`
          : String(args.selector ?? "page");
      return {
        kind: "browser",
        title: `Browser ${act} on ${target}`,
        detail: args.value ? `Value: "${String(args.value).slice(0, 32)}"` : "Interacting with live DOM",
        targetTab: "browser",
      };
    }
    case "crawl_url": {
      const url = String(args.url ?? "");
      return {
        kind: "browser",
        title: `Crawl ${url}`,
        detail: "Extracting clean Markdown & structure",
        targetTab: "crawler",
        targetUrl: url,
      };
    }
    case "manage_packages": {
      const act = String(args.action ?? "list");
      const pkgs = Array.isArray(args.packages) ? args.packages.join(", ") : String(args.query ?? "");
      return {
        kind: "command",
        title: `Packages: ${act}${pkgs ? ` (${pkgs})` : ""}`,
        detail: "Managing workspace dependencies",
        targetTab: "terminal",
      };
    }
    case "github_workflow": {
      const act = String(args.action ?? "status");
      return {
        kind: "command",
        title: `GitHub: ${act.replace(/_/g, " ")}`,
        detail: "Running repository workflow",
        targetTab: "changes",
      };
    }
    case "mcp_tools": {
      const act = String(args.action ?? "list");
      const tn = args.toolName ? ` · ${String(args.toolName)}` : "";
      return {
        kind: "read",
        title: `MCP ${act}${tn}`,
        detail: "Communicating with connected MCP server",
        targetTab: "code",
      };
    }
    case "propose_plan":
      return {
        kind: "plan",
        title: `Propose plan: ${String(args.title ?? "Implementation Plan")}`,
        detail: "Awaiting user review",
        targetTab: "code",
      };
    case "ask_clarification":
      return {
        kind: "plan",
        title: "Ask clarifying questions",
        detail: "Waiting for user choices",
        targetTab: "code",
      };
    case "render_genui":
      return {
        kind: "preview",
        title: `Render ${String(args.kind ?? "GenUI")}: ${String(args.title ?? "")}`,
        detail: "Presenting interactive visual block",
        targetTab: "preview",
      };
    case "expose_tunnel":
      return {
        kind: "preview",
        title: `${projPrefix}Expose public HTTPS tunnel`,
        detail: `Forwarding port :${String(args.port ?? 4100)}`,
        targetTab: "preview",
      };
    case "deploy_project":
      return {
        kind: "preview",
        title: `${projPrefix}Deploy project (${String(args.provider ?? "docker_export")})`,
        detail: "Packaging & publishing deployment",
        targetTab: "preview",
      };
    default:
      return {
        kind: "read",
        title: toolName,
        detail: "Executing workspace tool",
        targetTab: "code",
      };
  }
}

export function applyAgUiEventToRun(
  run: AgentRun,
  event: AgUiParsedEvent,
  projectSlug = "gyra-starter",
): AgentRun {
  const type = event.type;

  if (type === "RUN_STARTED") {
    const model = typeof event.model === "string" ? event.model : run.modelUsed;
    return {
      ...run,
      status: "running",
      modelUsed: model,
    };
  }

  if (type === "TEXT_MESSAGE_CONTENT" && typeof event.delta === "string") {
    const nextText = `${run.summary}${event.delta}`;
    return {
      ...run,
      summary: nextText,
      plainEnglishSummary: nextText,
    };
  }

  if (type === "TOOL_CALL_START") {
    const toolCallId = String(event.toolCallId ?? `tc-${Date.now()}`);
    const toolName = String(event.toolName ?? "tool");
    const args = (event.args as Record<string, unknown>) ?? {};
    const meta = describeToolCallStart(toolName, args);

    if (run.steps.some((s) => s.id === toolCallId)) {
      return run;
    }

    const nextStep: TimelineStep = {
      id: toolCallId,
      title: meta.title,
      kind: meta.kind,
      status: "running",
      detail: meta.detail,
      durationSec: 1,
      targetTab: meta.targetTab,
      targetFile: meta.targetFile,
      targetUrl: meta.targetUrl,
    };

    const nextReads =
      toolName === "read_file" && meta.targetFile
        ? [
            ...run.exploredReads.filter((r) => r.path !== meta.targetFile),
            {
              path: meta.targetFile,
              lineRange:
                args.startLine || args.endLine
                  ? `L${args.startLine ?? 1}-${args.endLine ?? "end"}`
                  : "live",
              note: "Read from workspace",
            },
          ]
        : run.exploredReads;

    const nextCmdRun =
      toolName === "run_command" && typeof args.command === "string"
        ? {
            command: args.command,
            output: "",
            passed: true,
            durationMs: 0,
          }
        : run.commandRun;

    return {
      ...run,
      steps: [...run.steps, nextStep],
      exploredReads: nextReads,
      commandRun: nextCmdRun,
    };
  }

  if (type === "TOOL_CALL_ARGS" && typeof event.delta === "string") {
    const toolCallId = String(event.toolCallId ?? "");
    const delta = event.delta;
    return {
      ...run,
      steps: run.steps.map((s) => {
        if (s.id !== toolCallId) return s;
        const rawCombined = `${(s as { rawArgsBuf?: string }).rawArgsBuf ?? ""}${delta}`.slice(-10_000);
        // Strip leading JSON wrapper (`{"tool":"write_file","args":{"path":"...","content":"` or `"replace":"`) so only pure source code streams in UI
        let codeExtract = rawCombined;
        const contentKeyMatch = /"(?:content|replace)"\s*:\s*"/.exec(rawCombined);
        if (contentKeyMatch) {
          codeExtract = rawCombined
            .slice(contentKeyMatch.index + contentKeyMatch[0].length)
            .replace(/"\s*\}[\s}\]]*$/, "");
        }
        const cleanedCode = codeExtract
          .replace(/\\n/g, "\n")
          .replace(/\\"/g, '"')
          .replace(/\\t/g, "  ")
          .replace(/\\\\/g, "\\");
        return {
          ...s,
          ...({ rawArgsBuf: rawCombined } as Record<string, unknown>),
          streamingCode: cleanedCode.slice(-6000),
        };
      }),
    };
  }

  if (type === "CUSTOM") {
    const name = String(event.name ?? "");
    const val = (event.value as Record<string, unknown>) ?? {};

    if (name === "gyra:reasoning_delta" && typeof val.delta === "string") {
      return {
        ...run,
        thoughtTrace: {
          durationSec: Math.max(1, run.thoughtTrace.durationSec),
          text: `${run.thoughtTrace.text}${val.delta}`,
        },
      };
    }

    if (name === "gyra:terminal_chunk" && typeof val.text === "string") {
      const cmd = String(val.command ?? run.commandRun?.command ?? "command");
      const tcId = String(val.toolCallId ?? "");
      const prevOut = run.commandRun?.output ?? "";
      const nextOut = `${prevOut}${val.text}`.slice(-12_000);
      return {
        ...run,
        commandRun: {
          command: cmd,
          output: nextOut,
          passed: run.commandRun?.passed ?? true,
          durationMs: run.commandRun?.durationMs ?? 0,
        },
        steps: run.steps.map((s) =>
          s.id === tcId ? { ...s, commandOutput: `${s.commandOutput ?? ""}${val.text}`.slice(-8000) } : s,
        ),
      };
    }

    if (name === "gyra:genui_block") {
      return {
        ...run,
        genUiBlocks: [...(run.genUiBlocks ?? []), val],
      };
    }

    if (name === "gyra:qa_checks" && Array.isArray(event.value)) {
      const incoming = event.value as QaCheckItem[];
      return {
        ...run,
        qaChecks: [...(run.qaChecks ?? []), ...incoming],
      };
    }

    if (name === "gyra:plan_proposed") {
      const title = String(val.title ?? "Implementation Plan");
      const steps = Array.isArray(val.steps)
        ? (val.steps as Array<{ id: string; title: string; detail: string }>)
        : [];
      return {
        ...run,
        status: "waiting_approval",
        proposedPlan: { title, steps },
      };
    }

    if (name === "gyra:approval_requested") {
      return {
        ...run,
        pendingApproval: {
          id: String(val.id ?? ""),
          kind: String(val.kind ?? "run_command"),
          title: String(val.title ?? "Approval Required"),
          detail: String(val.detail ?? ""),
          command: typeof val.command === "string" ? val.command : null,
          paths: Array.isArray(val.paths) ? val.paths.map(String) : [],
          status: "pending",
        },
      };
    }

    if (name === "gyra:approval_resolved") {
      const status =
        val.status === "approved" || val.status === "denied" || val.status === "expired"
          ? val.status
          : "denied";
      return {
        ...run,
        pendingApproval: run.pendingApproval
          ? { ...run.pendingApproval, status }
          : undefined,
      };
    }

    if (name === "gyra:exec_phase" && typeof val.phase === "string") {
      const phase = val.phase as AgentRun["executionPhase"];
      return {
        ...run,
        executionPhase: phase,
      };
    }

    if (name === "gyra:stream_metrics") {
      return {
        ...run,
        streamingMetrics: {
          ...(run.streamingMetrics ?? {}),
          ...(typeof val.ttftMs === "number" ? { ttftMs: val.ttftMs } : {}),
          ...(typeof val.ttfrMs === "number" ? { ttfrMs: val.ttfrMs } : {}),
          ...(typeof val.toolCount === "number" ? { toolCount: val.toolCount } : {}),
          ...(typeof val.evalRunId === "string" ? { evalRunId: val.evalRunId } : {}),
          ...(typeof val.activeProjectSlug === "string" ? { activeProjectSlug: val.activeProjectSlug } : {}),
        },
      };
    }

    if (name === "gyra:preview_ready") {
      const targetSlug = typeof val.slug === "string" && val.slug ? val.slug : projectSlug;
      const proxyPath = String(val.proxyPath ?? `/api/coding/preview-proxy/${targetSlug}/`);
      const running = Boolean(val.running || val.status === "running");
      if (!running) return run;
      const nextPreviews: AgentInlinePreview[] = [
        ...(run.inlinePreviews ?? []).filter((p) => !(p.kind === "deploy" && p.previewUrl === proxyPath)),
        {
          id: `prev-srv-${targetSlug}-${Date.now()}`,
          kind: "deploy",
          previewUrl: proxyPath,
          branch: `${targetSlug} · :${String(val.port ?? 4100)}`,
          buildTimeSec: Math.max(1, Number(val.uptimeSec ?? 1)),
          statusLabel: `Preview Live (${targetSlug}) · HTTP ${String(val.httpStatus ?? 200)}`,
          ctaLabel: "Open Live Preview",
        },
      ];
      return { ...run, inlinePreviews: nextPreviews };
    }

    if (name === "gyra:crawl_result") {
      const nextPreviews: AgentInlinePreview[] = [
        ...(run.inlinePreviews ?? []),
        {
          id: `prev-crawl-${Date.now()}`,
          kind: "crawler",
          url: String(val.targetUrl ?? ""),
          domain: String(val.domain ?? ""),
          pagesCrawled: Array.isArray(val.pages) ? val.pages.length : 1,
          tokensSavedPct: Number(val.tokenReductionPct ?? 80),
          savedFilePath: String(val.savedFilePath ?? ""),
          summaryExcerpt: `Crawled ${String(val.domain ?? "site")} (${Number(val.totalCleanTokens ?? 0)} clean tokens).`,
          ctaLabel: "Open Crawler",
        },
      ];
      return { ...run, inlinePreviews: nextPreviews };
    }

    if (name === "gyra:mcp_result") {
      const nextPreviews: AgentInlinePreview[] = [
        ...(run.inlinePreviews ?? []),
        {
          id: `prev-mcp-${Date.now()}`,
          kind: "connector",
          connectorId: String(val.connector ?? "mcp"),
          name: `${String(val.connector ?? "MCP")} · ${String(val.toolName ?? "tool")}`,
          description: String(val.output ?? "Executed MCP tool").slice(0, 140),
          connected: Boolean(val.ok),
          scopes: ["mcp:tools"],
          ctaLabel: "Open Connectors",
        },
      ];
      return { ...run, inlinePreviews: nextPreviews };
    }
  }

  if (type === "TOOL_CALL_RESULT") {
    const toolCallId = String(event.toolCallId ?? "");
    const toolName = String(event.toolName ?? "");
    const result = (event.result as Record<string, unknown>) ?? {};

    const discoveredUrls = new Set<string>();
    for (const urlField of [
      result.deploymentUrl,
      result.publicUrl,
      result.proxyPath,
      result.url,
      result.prUrl,
      result.localUrl,
    ]) {
      if (
        typeof urlField === "string" &&
        (urlField.startsWith("http://") ||
          urlField.startsWith("https://") ||
          urlField.startsWith("/api/coding/preview-proxy/"))
      ) {
        discoveredUrls.add(urlField.trim());
      }
    }
    if (Array.isArray(result.results)) {
      for (const r of result.results as Array<{ url?: unknown }>) {
        if (typeof r?.url === "string" && /^https?:\/\//i.test(r.url)) {
          discoveredUrls.add(r.url.trim());
        }
      }
    }

    const discoveredFile =
      typeof result.path === "string"
        ? result.path
        : typeof result.bundlePath === "string"
          ? result.bundlePath
          : typeof result.savedFilePath === "string"
            ? result.savedFilePath
            : undefined;

    const resultUrlList = Array.from(discoveredUrls);

    const updatedSteps: TimelineStep[] = run.steps.map((step) => {
      if (step.id !== toolCallId) return step;
      const mergedUrls =
        resultUrlList.length > 0
          ? resultUrlList
          : step.targetUrl
            ? [step.targetUrl]
            : step.resultUrls;
      const nextTargetFile = discoveredFile || step.targetFile;
      const nextTargetUrl = resultUrlList[0] || step.targetUrl;

      if (toolName === "write_file" || toolName === "edit_file" || toolName === "multi_edit_file") {
        const adds = Number(result.additions ?? 0);
        const dels = Number(result.deletions ?? 0);
        return {
          ...step,
          status: "done" as const,
          targetFile: nextTargetFile,
          detail: `Saved (+${adds} -${dels})`,
          additions: adds,
          deletions: dels,
        };
      }
      if (toolName === "run_command" || toolName === "run_tests") {
        const exitCode = Number(result.exitCode ?? 0);
        return {
          ...step,
          status: "done" as const,
          targetFile: nextTargetFile,
          targetUrl: nextTargetUrl,
          resultUrls: mergedUrls,
          exitCode,
          detail: exitCode === 0 ? "Exit 0" : `Exit ${exitCode}`,
        };
      }
      return {
        ...step,
        status: "done" as const,
        targetFile: nextTargetFile,
        targetUrl: nextTargetUrl,
        resultUrls: mergedUrls,
      };
    });

    let nextCmdRun = run.commandRun;
    const nextPreviews: AgentInlinePreview[] = [...(run.inlinePreviews ?? [])];

    if (toolName === "run_command") {
      const cmd = String(result.command ?? run.commandRun?.command ?? "");
      const out = [result.stdout, result.stderr]
        .filter((s) => typeof s === "string" && s.trim().length > 0)
        .join("\n")
        .trim();
      const exitCode = Number(result.exitCode ?? 0);
      const durationMs = Number(result.durationMs ?? 250);
      nextCmdRun = {
        command: cmd,
        output: out || "(no output)",
        passed: exitCode === 0,
        durationMs,
      };
      nextPreviews.push({
        id: `prev-cmd-${toolCallId}`,
        kind: "terminal",
        command: cmd,
        cwd: `/workspace/${projectSlug}`,
        exitCode,
        durationMs,
        lines: out ? out.split("\n").slice(0, 8) : ["(no output)"],
        ctaLabel: "Open Terminal",
      });
    } else if (
      toolName === "browser_inspect" ||
      toolName === "browser_navigate" ||
      toolName === "browser_interact"
    ) {
      const url = typeof result.url === "string" ? result.url : "about:blank";
      const title = typeof result.title === "string" ? result.title : "Gyra Cloud Browser";
      const errors = Number(result.consoleErrors ?? 0);
      // Replace earlier browser preview card so chat stays clean without duplicate browser boxes
      const filteredPreviews: AgentInlinePreview[] = nextPreviews.filter((p) => p.kind !== "browser");
      filteredPreviews.push({
        id: `prev-br-${toolCallId}`,
        kind: "browser",
        title,
        url,
        statusCode: 200,
        consoleErrors: errors,
        viewport: "1280×800",
        highlights: [
          { label: "Session", value: "Gyra Cloud Browser", tone: "ok" },
          {
            label: "Console",
            value: errors === 0 ? "0 errors" : `${errors} error(s)`,
            tone: errors === 0 ? "ok" : "warn",
          },
        ],
        ctaLabel: "Open Browser",
      });
      return {
        ...run,
        steps: updatedSteps,
        commandRun: nextCmdRun,
        inlinePreviews: filteredPreviews,
      };
    } else if (toolName === "manage_preview") {
      const targetSlug = typeof result.slug === "string" && result.slug ? result.slug : projectSlug;
      const proxyPath = String(result.proxyPath ?? `/api/coding/preview-proxy/${targetSlug}/`);
      const isRunning = Boolean(result.running || result.ready || result.status === "running");
      if (isRunning && !nextPreviews.some((p) => p.kind === "deploy" && p.previewUrl === proxyPath)) {
        nextPreviews.push({
          id: `prev-srv-${targetSlug}-${toolCallId}`,
          kind: "deploy",
          previewUrl: proxyPath,
          branch: `${targetSlug} · :${String(result.port ?? 4100)}`,
          buildTimeSec: Math.max(1, Number(result.uptimeSec ?? 1)),
          statusLabel: `Preview Live (${targetSlug}) · HTTP ${String(result.httpStatus ?? 200)}`,
          ctaLabel: "Open Live Preview",
        });
      }
    } else if (toolName === "expose_tunnel") {
      if (typeof result.publicUrl === "string" && result.publicUrl.trim()) {
        const pubUrl = result.publicUrl.trim();
        const filtered = nextPreviews.filter(
          (p) => !(p.kind === "url_result" && p.toolName === "expose_tunnel"),
        );
        filtered.push({
          id: `prev-tun-${toolCallId}`,
          kind: "url_result",
          toolName: "expose_tunnel",
          title: "Public HTTPS Tunnel Active",
          subtitle: `Forwarding isolated workspace port :${String(result.port ?? 4100)}`,
          primaryUrl: pubUrl,
          isLocalPreview: false,
        });
        return {
          ...run,
          steps: updatedSteps,
          commandRun: nextCmdRun,
          inlinePreviews: filtered,
        };
      }
    } else if (toolName === "deploy_project") {
      const deployUrl =
        typeof result.deploymentUrl === "string" && result.deploymentUrl.trim()
          ? result.deploymentUrl.trim()
          : "";
      const bundlePath =
        typeof result.bundlePath === "string" && result.bundlePath.trim()
          ? result.bundlePath.trim().replace(/^\/workspace\/[^/]+\//, "")
          : undefined;
      if (deployUrl || bundlePath) {
        nextPreviews.push({
          id: `prev-dep-${toolCallId}`,
          kind: "url_result",
          toolName: "deploy_project",
          title: deployUrl
            ? `Deployment Live (${String(result.provider ?? "cloud")})`
            : `Deployment Bundle Ready (${String(result.provider ?? "docker_export")})`,
          subtitle: result.mode ? `Mode: ${String(result.mode)}` : undefined,
          primaryUrl: deployUrl || `/api/coding/preview-proxy/${projectSlug}/`,
          isLocalPreview: !deployUrl,
          relatedFilePath: bundlePath,
        });
      }
    } else if (toolName === "web_search") {
      const searchHits = Array.isArray(result.results)
        ? (result.results as Array<{
            title?: string;
            url?: string;
            sourceType?: string;
            snippet?: string;
          }>).filter((h) => typeof h?.url === "string" && /^https?:\/\//i.test(h.url))
        : [];
      if (searchHits.length > 0) {
        const qLabel = typeof result.query === "string" && result.query ? result.query : "live web";
        nextPreviews.push({
          id: `prev-ws-${toolCallId}`,
          kind: "url_result",
          toolName: "web_search",
          title: `Verified Sources · ${qLabel}`,
          subtitle: result.npmLatest
            ? `npm latest: v${String(result.npmLatest)}`
            : `${searchHits.length} verified reference${searchHits.length === 1 ? "" : "s"}`,
          primaryUrl: String(searchHits[0].url),
          items: searchHits.slice(0, 5).map((h) => ({
            title: String(h.title || h.url),
            url: String(h.url),
            sourceType: h.sourceType ? String(h.sourceType) : undefined,
            snippet: h.snippet ? String(h.snippet) : undefined,
          })),
        });
      }
    } else if (toolName === "crawl_url") {
      const crawlUrl = typeof result.url === "string" ? result.url.trim() : "";
      if (
        crawlUrl &&
        !nextPreviews.some((p) => p.kind === "crawler" && p.url === crawlUrl)
      ) {
        nextPreviews.push({
          id: `prev-crawl-${toolCallId}`,
          kind: "crawler",
          url: crawlUrl,
          domain: String(result.domain || crawlUrl),
          pagesCrawled: Number(result.pagesCount ?? 1),
          tokensSavedPct: Number(result.tokenReductionPct ?? 80),
          savedFilePath: typeof result.savedFilePath === "string" ? result.savedFilePath : "",
          summaryExcerpt: `Extracted clean Markdown (${Number(result.cleanTokens ?? 0)} tokens).`,
          ctaLabel: "Open Crawler",
        });
      }
    }

    return {
      ...run,
      steps: updatedSteps,
      commandRun: nextCmdRun,
      inlinePreviews: nextPreviews,
    };
  }

  if (type === "RUN_ERROR") {
    const errMsg = typeof event.message === "string" ? event.message : "Agent execution stopped.";
    const combined = run.summary ? `${run.summary}\n\n${errMsg}` : errMsg;
    return {
      ...run,
      status: "error",
      pendingApproval: undefined,
      summary: combined,
      steps: run.steps.map((s) => (s.status === "running" ? { ...s, status: "done" as const } : s)),
    };
  }

  if (type === "RUN_FINISHED") {
    const isPaused = Boolean(event.pausedForApproval) || run.status === "waiting_approval";
    if (run.status === "error") {
      return run;
    }
    const finalText =
      run.summary ||
      (isPaused
        ? "Review the steps above and click Proceed when ready."
        : "Completed workspace operations.");
    return {
      ...run,
      status: isPaused ? "waiting_approval" : "completed",
      pendingApproval: undefined,
      summary: finalText,
      steps: run.steps.map((s) => (s.status === "running" ? { ...s, status: "done" as const } : s)),
    };
  }

  return run;
}

let activeSupabaseUserToken: string | null = null;

export function setWorkspaceUserAuthToken(token: string | null): void {
  activeSupabaseUserToken = token && token.trim() ? token.trim() : null;
}

export function getWorkspaceUserAuthToken(): string | null {
  return activeSupabaseUserToken;
}

export function workspaceClientHeaders(extra?: Record<string, string>): Record<string, string> {
  const authHeaders: Record<string, string> = activeSupabaseUserToken
    ? {
        Authorization: `Bearer ${activeSupabaseUserToken}`,
        "x-gyra-user-token": activeSupabaseUserToken,
      }
    : {};
  return {
    "Content-Type": "application/json",
    "x-gyra-client": "gyra-forge",
    ...authHeaders,
    ...(extra ?? {}),
  };
}

export function resolveLiveProviderHeaders(endpoint?: ModelEndpoint): Record<string, string> {
  const headers: Record<string, string> = workspaceClientHeaders();
  if (!endpoint) return headers;

  if (endpoint.modelId) {
    headers["x-gyra-model-id"] = endpoint.modelId;
  }
  if (endpoint.isCustom && endpoint.baseUrl) {
    headers["x-gyra-base-url"] = endpoint.baseUrl;
  }

  const rawKey = (endpoint.secretKey || endpoint.authHint || "").replace(/^Bearer\s+/i, "").trim();
  if (
    endpoint.authMode === "session_token" &&
    rawKey &&
    !rawKey.includes("••••") &&
    !rawKey.includes("…") &&
    !rawKey.startsWith("env:")
  ) {
    const p = endpoint.provider.toLowerCase();
    const b = endpoint.baseUrl.toLowerCase();
    let providerKey = "openai";
    if (rawKey.startsWith("gyra_") || b.includes("/api/v1/chat")) providerKey = "gyra";
    else if (p.includes("groq") || b.includes("groq")) providerKey = "groq";
    else if (p.includes("deepseek") || b.includes("deepseek")) providerKey = "deepseek";
    else if (p.includes("openrouter") || b.includes("openrouter")) providerKey = "openrouter";
    else if (p.includes("gemini") || b.includes("googleapis")) providerKey = "gemini";

    headers["x-gyra-provider"] = providerKey;
    headers["x-gyra-provider-key"] = rawKey;
  }

  return headers;
}
