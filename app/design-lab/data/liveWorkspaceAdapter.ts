import {
  deriveConversationTitle,
  detectFileLanguage,
  type AgentInlinePreview,
  type AgentRun,
  type AgentTimelineItem,
  type ConversationThread,
  type ExecutionMode,
  type ModelEndpoint,
  type ProjectWorkspaceBucket,
  type PrototypeProject,
  type PrototypeSettingsState,
  type QaCheckItem,
  type StageTab,
  type TerminalEntry,
  type TimelineStep,
  type TimelineToolCategory,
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
  threads?: {
    conversations?: ConversationThread[] | null;
    settings?: Partial<PrototypeSettingsState> | null;
  };
}

export interface LiveBootstrapState {
  projects: PrototypeProject[];
  activeProjectId: string;
  buckets: Record<string, ProjectWorkspaceBucket>;
  conversations: ConversationThread[];
  activeConversationId: string;
  terminalEntries: TerminalEntry[];
}

/**
 * Turns raw shell commands (e.g. `cd /workspace/bailey && ls -lh public/ && grep -n ...`)
 * into crisp, human-readable 2–6 word Antigravity-style titles while honoring any explicit
 * `summary` supplied by the model.
 */
export function humanizeShellSummary(command?: string, explicitSummary?: string): string {
  const cleanExplicit = (explicitSummary || "").trim().replace(/\s+/g, " ");
  if (
    cleanExplicit &&
    cleanExplicit.length <= 72 &&
    !/^(?:cd\s+\/|ls\s+-|grep\s+-|cat\s+|echo\s+|npm\s+|npx\s+|node\s+|python\s+|bash\s+)/i.test(
      cleanExplicit,
    ) &&
    !cleanExplicit.includes("&&") &&
    !cleanExplicit.includes("|")
  ) {
    return cleanExplicit.charAt(0).toUpperCase() + cleanExplicit.slice(1);
  }

  const raw = (command || explicitSummary || "").trim();
  if (!raw) return "Run workspace command";

  // Strip leading `cd /workspace/... &&` or `cd ... &&` boilerplate so we classify the real intent
  const stripped = raw
    .replace(/^\s*cd\s+[^&;]+&&\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();

  if (/\b(?:tsc|typecheck)\b/i.test(stripped)) return "Run TypeScript check";
  if (/\bnext\s+build\b|\bvite\s+build\b|\bnpm\s+run\s+build\b|\bpnpm\s+build\b/i.test(stripped)) {
    return "Build production bundle";
  }
  if (/\b(?:npm|pnpm|yarn|bun)\s+(?:install|i|add|ci)\b|\bpip\s+install\b/i.test(stripped)) {
    return "Install dependencies";
  }
  if (/\b(?:vitest|jest|pytest|playwright|npm\s+test|npm\s+run\s+test)\b/i.test(stripped)) {
    return "Run automated tests";
  }
  if (/\beslint\b|\blint\b/i.test(stripped)) return "Run linter checks";
  if (/\bgit\s+status\b/i.test(stripped)) return "Check git status";
  if (/\bgit\s+diff\b/i.test(stripped)) return "Inspect git diff";
  if (/\bgit\s+(?:commit|push|pull|checkout|branch)\b/i.test(stripped)) return "Run git workflow";
  if (/\bcurl\b|\bwget\b/i.test(stripped)) return "Check live endpoint";
  if (/\b(?:rg|grep)\b/i.test(stripped) && /\b(?:ls|find)\b/i.test(stripped)) {
    return "Inspect files and search code";
  }
  if (/\b(?:rg|grep)\b/i.test(stripped)) return "Search workspace code";
  if (/\b(?:ls|find|tree)\b/i.test(stripped)) return "Inspect workspace files";
  if (/\b(?:cat|head|tail|sed|awk|nl)\b/i.test(stripped)) return "Inspect file contents";
  if (/\bnode\s+--check\b/i.test(stripped)) return "Verify JavaScript syntax";
  if (/\b(?:node|tsx|ts-node|python3?)\b/i.test(stripped)) return "Run workspace script";
  if (/\b(?:systemctl|pm2|kill|pkill)\b/i.test(stripped)) return "Manage background process";

  const firstClause = stripped.split(/&&|\|\||;/)[0]?.trim() || stripped;
  const concise = firstClause.length > 52 ? `${firstClause.slice(0, 49).trimEnd()}…` : firstClause;
  return `Run ${concise}`;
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
    runtime: "Vinsin Cloud Runtime",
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
        text: "Connected to Vinsin workspace shell (/workspace/gyra-starter). Run any command (ls -la, npm test, node --version).",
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
      runtime: "Vinsin Cloud Runtime",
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
  seq?: number;
  taskId?: string;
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
    let frameIdSeq: number | undefined;
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.startsWith("id:")) {
        const parsedId = Number(trimmed.slice(3).trim());
        if (Number.isFinite(parsedId) && parsedId > 0) {
          frameIdSeq = parsedId;
        }
        continue;
      }
      if (!trimmed.startsWith("data:")) continue;
      const jsonText = trimmed.slice(5).trim();
      if (!jsonText) continue;
      try {
        const parsed = JSON.parse(jsonText) as AgUiParsedEvent;
        if (parsed && typeof parsed.type === "string") {
          if (frameIdSeq !== undefined && typeof parsed.seq !== "number") {
            parsed.seq = frameIdSeq;
          }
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
  mode: ExecutionMode;
  modelLabel: string;
}): AgentRun {
  const approvedPlanMatch = /^proceed\s+with\s+(?:the\s+)?approved\s+plan(?::\s*([^\n]+))?/i.exec(
    params.prompt.trim(),
  );
  const approvedPlanTitle = approvedPlanMatch
    ? (approvedPlanMatch[1]?.trim() || "Implementation Plan")
    : undefined;
  return {
    id: params.id,
    title: deriveConversationTitle(params.prompt),
    prompt: params.prompt,
    mode: params.mode,
    status: "running",
    approvedPlanTitle,
    startedAt: new Date().toTimeString().slice(0, 5),
    durationSec: 1,
    modelUsed: params.modelLabel,
    summary: "",
    timelineItems: [],
    nextTimelineSeq: 1,
    pendingToolStarts: {},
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

interface DescribedToolMeta {
  kind: TimelineStep["kind"];
  toolCategory: TimelineToolCategory;
  label: string;
  target: string;
  hasValidTarget: boolean;
  title: string;
  detail: string;
  targetTab: StageTab;
  targetFile?: string;
  targetUrl?: string;
  command?: string;
}

function cleanPathArg(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.trim().replace(/^\/+/, "").replace(/^workspace\/[^/]+\//, "");
}

function extractDomainShort(rawUrl: string): string {
  try {
    return new URL(rawUrl).host.replace(/^www\./i, "");
  } catch {
    return rawUrl.trim();
  }
}

function extractPartialArgsFromJsonStream(rawBuf: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const strFields = ["path", "command", "query", "url", "name", "action", "file", "symbol_name", "provider"];
  for (const key of strFields) {
    const re = new RegExp(`"${key}"\\s*:\\s*"((?:\\\\.|[^"\\\\])+)"`);
    const m = re.exec(rawBuf);
    if (m && m[1]) {
      out[key] = m[1]
        .replace(/\\n/g, "\n")
        .replace(/\\"/g, '"')
        .replace(/\\\\/g, "\\");
    }
  }
  return out;
}

function describeToolCallStart(
  toolName: string,
  args: Record<string, unknown>,
): DescribedToolMeta {
  const projPrefix =
    typeof args.project === "string" && args.project.trim() ? `[${args.project.trim()}] ` : "";

  switch (toolName) {
    case "create_project": {
      const nm = typeof args.name === "string" ? args.name.trim() : "";
      return {
        kind: "edit",
        toolCategory: "edit",
        label: "Create",
        target: nm || "workspace project",
        hasValidTarget: Boolean(nm),
        title: `Create isolated project "${nm || "project"}"`,
        detail: `Initializing workspace root (${String(args.template ?? "web_app")})`,
        targetTab: "code",
      };
    }
    case "list_workspace_projects":
      return {
        kind: "read",
        toolCategory: "read",
        label: "Inspect",
        target: "workspace projects",
        hasValidTarget: true,
        title: "Inspect conversation workspace projects",
        detail: "Listing isolated project roots & active ports",
        targetTab: "code",
      };
    case "create_directory": {
      const dp = cleanPathArg(args.path);
      return {
        kind: "edit",
        toolCategory: "edit",
        label: "Mkdir",
        target: `${projPrefix}${dp}`,
        hasValidTarget: Boolean(dp),
        title: `${projPrefix}Create directory ${dp || "folder"}`,
        detail: "Creating directory hierarchy",
        targetTab: "code",
      };
    }
    case "move_file": {
      const fromP = cleanPathArg(args.from ?? args.path);
      const toP = cleanPathArg(args.to ?? args.newPath);
      return {
        kind: "edit",
        toolCategory: "edit",
        label: "Move",
        target: fromP && toP ? `${fromP} → ${toP}` : fromP,
        hasValidTarget: Boolean(fromP && toP),
        title: `${projPrefix}Move ${fromP || "file"} → ${toP}`,
        detail: "Relocating workspace path safely",
        targetTab: "code",
        targetFile: toP || fromP || undefined,
      };
    }
    case "query_database": {
      const sql = typeof args.sql === "string" ? args.sql.trim() : "";
      const db = cleanPathArg(args.dbPath) || "database.db";
      return {
        kind: "command",
        toolCategory: "shell",
        label: "SQL",
        target: sql ? `${db} · ${sql.slice(0, 64)}` : db,
        hasValidTarget: Boolean(sql),
        title: `${projPrefix}Execute SQL on ${db}`,
        detail: (sql || "Querying SQLite database").slice(0, 72),
        targetTab: "terminal",
        command: sql || undefined,
      };
    }
    case "web_search": {
      const q = typeof args.query === "string" ? args.query.trim() : "";
      return {
        kind: "browser",
        toolCategory: "research",
        label: "Research",
        target: q,
        hasValidTarget: Boolean(q),
        title: q ? `Research: "${q}"` : "Researching live web",
        detail:
          args.mode === "npm"
            ? "Verifying live npm package registry"
            : "Searching current technical references",
        targetTab: "browser",
      };
    }
    case "inspect_project":
      return {
        kind: "read",
        toolCategory: "read",
        label: "Inspect",
        target: `${projPrefix}project stack & scripts`.trim(),
        hasValidTarget: true,
        title: `${projPrefix}Inspect project stack & configuration`,
        detail: "Detecting framework, scripts & structure",
        targetTab: "code",
      };
    case "list_files": {
      const pref = cleanPathArg(args.prefix);
      return {
        kind: "read",
        toolCategory: "read",
        label: "Glob",
        target: pref ? `${pref}/**` : "workspace files",
        hasValidTarget: true,
        title: pref ? `List files in ${pref}` : "List workspace files",
        detail: "Scanning project directory",
        targetTab: "code",
      };
    }
    case "read_file": {
      const fp = cleanPathArg(args.path);
      const range =
        args.startLine || args.endLine
          ? `L${args.startLine ?? 1}-${args.endLine ?? "end"}`
          : "";
      return {
        kind: "read",
        toolCategory: "read",
        label: "Read",
        target: fp,
        hasValidTarget: Boolean(fp),
        title: `Read ${fp || "file"}`,
        detail: range || "full",
        targetTab: "code",
        targetFile: fp || undefined,
      };
    }
    case "search_code": {
      const q = typeof args.query === "string" ? args.query.trim() : "";
      return {
        kind: "read",
        toolCategory: "search",
        label: "Grep",
        target: q,
        hasValidTarget: Boolean(q),
        title: q ? `Search codebase for "${q}"` : "Search codebase",
        detail: "Indexed ripgrep search",
        targetTab: "code",
      };
    }
    case "find_symbol": {
      const q = typeof args.query === "string" ? args.query.trim() : "";
      return {
        kind: "read",
        toolCategory: "search",
        label: "Symbols",
        target: q || "workspace index",
        hasValidTarget: true,
        title: q ? `Find symbol "${q}"` : "Index project symbols",
        detail: "Scanning definitions, imports & exports",
        targetTab: "code",
      };
    }
    case "find_references": {
      const sym =
        typeof args.symbol_name === "string" && args.symbol_name.trim()
          ? args.symbol_name.trim()
          : cleanPathArg(args.file);
      return {
        kind: "read",
        toolCategory: "search",
        label: "Refs",
        target: sym || "symbol references",
        hasValidTarget: Boolean(sym),
        title: `Find references for ${sym || "symbol"}`,
        detail: "Cross-file LSP reference lookup",
        targetTab: "code",
        targetFile: cleanPathArg(args.file) || undefined,
      };
    }
    case "get_hover_info": {
      const fp = cleanPathArg(args.file);
      return {
        kind: "read",
        toolCategory: "read",
        label: "Inspect",
        target: fp ? `${fp}:${String(args.line ?? 1)}` : "",
        hasValidTarget: Boolean(fp),
        title: `Inspect type info at ${fp}`,
        detail: "LSP signature & diagnostics",
        targetTab: "code",
        targetFile: fp || undefined,
      };
    }
    case "edit_file":
    case "multi_edit_file": {
      const fp = cleanPathArg(args.path);
      return {
        kind: "edit",
        toolCategory: "edit",
        label: "Edit",
        target: fp,
        hasValidTarget: Boolean(fp),
        title: `Edit ${fp || "file"}`,
        detail: "Applying surgical diff patch",
        targetTab: "code",
        targetFile: fp || undefined,
      };
    }
    case "write_file": {
      const fp = cleanPathArg(args.path);
      return {
        kind: "edit",
        toolCategory: "edit",
        label: "Write",
        target: fp,
        hasValidTarget: Boolean(fp),
        title: `Write ${fp || "file"}`,
        detail: "Writing file to workspace",
        targetTab: "code",
        targetFile: fp || undefined,
      };
    }
    case "delete_file": {
      const fp = cleanPathArg(args.path);
      return {
        kind: "edit",
        toolCategory: "edit",
        label: "Delete",
        target: fp,
        hasValidTarget: Boolean(fp),
        title: `Delete ${fp || "file"}`,
        detail: "Removing file from workspace",
        targetTab: "code",
        targetFile: fp || undefined,
      };
    }
    case "run_diagnostics":
      return {
        kind: "command",
        toolCategory: "shell",
        label: "Check",
        target: `${projPrefix}static diagnostics`.trim(),
        hasValidTarget: true,
        title: "Run static diagnostics & syntax checks",
        detail: "Compiler & syntax health",
        targetTab: "terminal",
      };
    case "run_tests": {
      const cmd = typeof args.command === "string" ? args.command.trim() : "";
      return {
        kind: "command",
        toolCategory: "shell",
        label: "Shell",
        target: cmd || "workspace test suite",
        hasValidTarget: true,
        title: cmd ? `Run tests (${cmd})` : "Run workspace test suite",
        detail: "Automated test assertions",
        targetTab: "terminal",
        command: cmd || "npm test",
      };
    }
    case "run_command":
    case "start_daemon": {
      const cmd = typeof args.command === "string" ? args.command.trim() : "";
      const explicitSummary =
        typeof args.summary === "string"
          ? args.summary.trim()
          : typeof args.name === "string"
            ? args.name.trim()
            : "";
      const friendlyTitle = humanizeShellSummary(cmd, explicitSummary);
      return {
        kind: "command",
        toolCategory: "shell",
        label: toolName === "start_daemon" ? "Daemon" : "Command",
        target: friendlyTitle,
        hasValidTarget: Boolean(cmd),
        title: friendlyTitle,
        detail: "Streaming shell output",
        targetTab: "terminal",
        command: cmd || undefined,
      };
    }
    case "manage_preview": {
      const act = String(args.action ?? "start");
      const labelVerb = act === "stop" ? "stop server" : act === "status" ? "check status" : "start live server";
      return {
        kind: "preview",
        toolCategory: "preview",
        label: "Preview",
        target: `${projPrefix}${labelVerb}`.trim(),
        hasValidTarget: true,
        title: `${act === "stop" ? "Stop" : act === "status" ? "Check" : "Start"} live preview server`,
        detail: "Isolated workspace port",
        targetTab: "preview",
      };
    }
    case "browser_navigate": {
      const url = typeof args.url === "string" ? args.url.trim() : "";
      return {
        kind: "browser",
        toolCategory: "browser",
        label: "Browser",
        target: url,
        hasValidTarget: Boolean(url),
        title: url ? `Open ${url}` : "Navigate Cloud Browser",
        detail: "Loading live page & DOM",
        targetTab: "browser",
        targetUrl: url || undefined,
      };
    }
    case "browser_inspect":
    case "browser_screenshot":
      return {
        kind: "browser",
        toolCategory: "browser",
        label: "Browser",
        target: toolName === "browser_screenshot" ? "capture screenshot" : "inspect DOM & console",
        hasValidTarget: true,
        title: "Inspect Cloud Browser DOM & console",
        detail: "Controls, console & network",
        targetTab: "browser",
      };
    case "browser_interact": {
      const act = String(args.action ?? "interact");
      const target =
        args.elementIndex !== undefined
          ? `${act} element [${String(args.elementIndex)}]`
          : `${act} ${String(args.selector ?? "page")}`;
      return {
        kind: "browser",
        toolCategory: "browser",
        label: "Browser",
        target,
        hasValidTarget: true,
        title: `Browser ${target}`,
        detail: args.value ? `"${String(args.value).slice(0, 32)}"` : "DOM interaction",
        targetTab: "browser",
      };
    }
    case "crawl_url": {
      const url = typeof args.url === "string" ? args.url.trim() : "";
      return {
        kind: "browser",
        toolCategory: "crawl",
        label: "Crawl",
        target: url ? extractDomainShort(url) : "",
        hasValidTarget: Boolean(url),
        title: url ? `Crawl ${url}` : "Crawl page",
        detail: "Extracting clean Markdown",
        targetTab: "crawler",
        targetUrl: url || undefined,
      };
    }
    case "manage_packages": {
      const act = String(args.action ?? "list");
      const pkgs = Array.isArray(args.packages) ? args.packages.join(" ") : String(args.query ?? "");
      return {
        kind: "command",
        toolCategory: "shell",
        label: "Packages",
        target: `${act}${pkgs ? ` ${pkgs}` : ""}`.trim(),
        hasValidTarget: true,
        title: `Packages: ${act}${pkgs ? ` (${pkgs})` : ""}`,
        detail: "Workspace dependencies",
        targetTab: "terminal",
      };
    }
    case "github_workflow":
    case "git_checkpoint":
    case "rollback_checkpoint": {
      const act = String(args.action ?? args.label ?? toolName.replace(/_/g, " "));
      return {
        kind: "command",
        toolCategory: "shell",
        label: "Git",
        target: act.replace(/_/g, " "),
        hasValidTarget: true,
        title: `Git: ${act.replace(/_/g, " ")}`,
        detail: "Repository workflow",
        targetTab: "changes",
      };
    }
    case "mcp_tools": {
      const act = String(args.action ?? "list");
      const tn = args.toolName ? ` ${String(args.toolName)}` : "";
      return {
        kind: "read",
        toolCategory: "other",
        label: "MCP",
        target: `${act}${tn}`.trim(),
        hasValidTarget: true,
        title: `MCP ${act}${tn}`,
        detail: "Connected MCP server",
        targetTab: "code",
      };
    }
    case "update_task_checklist":
      return {
        kind: "plan",
        toolCategory: "plan",
        label: "Steps",
        target: "Updated checklist",
        hasValidTarget: false,
        title: "Update execution checklist",
        detail: "Synchronized task progress",
        targetTab: "code",
      };
    case "publish_walkthrough":
      return {
        kind: "plan",
        toolCategory: "plan",
        label: "Walkthrough",
        target: typeof args.title === "string" && args.title.trim() ? args.title.trim() : "Walkthrough",
        hasValidTarget: false,
        title: `Walkthrough: ${String(args.title ?? "Summary")}`,
        detail: "Published structured engineering summary",
        targetTab: "code",
      };
    case "propose_plan":
      return {
        kind: "plan",
        toolCategory: "plan",
        label: "Plan",
        target: String(args.title ?? "Implementation Plan"),
        hasValidTarget: true,
        title: `Propose plan: ${String(args.title ?? "Implementation Plan")}`,
        detail: "Awaiting user review",
        targetTab: "code",
      };
    case "ask_clarification":
      return {
        kind: "plan",
        toolCategory: "plan",
        label: "Clarify",
        target: String(args.title ?? "Quick choices"),
        hasValidTarget: true,
        title: "Ask clarifying questions",
        detail: "Waiting for user choices",
        targetTab: "code",
      };
    case "render_genui": {
      const gTitle = typeof args.title === "string" ? args.title.trim() : "";
      const gKind = typeof args.kind === "string" ? args.kind.trim() : "";
      return {
        kind: "preview",
        toolCategory: "genui",
        label: "Present",
        target: gTitle || gKind,
        hasValidTarget: Boolean(gTitle || gKind),
        title: `Render ${gKind || "GenUI"}${gTitle ? `: ${gTitle}` : ""}`,
        detail: "Interactive visual block",
        targetTab: "preview",
      };
    }
    case "expose_tunnel":
      return {
        kind: "preview",
        toolCategory: "preview",
        label: "Tunnel",
        target: `port :${String(args.port ?? 4100)}`,
        hasValidTarget: true,
        title: `${projPrefix}Expose public HTTPS tunnel`,
        detail: `Forwarding port :${String(args.port ?? 4100)}`,
        targetTab: "preview",
      };
    case "deploy_project":
      return {
        kind: "preview",
        toolCategory: "preview",
        label: "Deploy",
        target: String(args.provider ?? "docker_export"),
        hasValidTarget: true,
        title: `${projPrefix}Deploy project (${String(args.provider ?? "docker_export")})`,
        detail: "Packaging & publishing deployment",
        targetTab: "preview",
      };
    default: {
      const fallbackArg =
        cleanPathArg(args.path ?? args.file) ||
        (typeof args.query === "string" ? args.query.trim() : "") ||
        (typeof args.name === "string" ? args.name.trim() : "") ||
        "workspace";
      return {
        kind: "read",
        toolCategory: "other",
        label: toolName.replace(/_/g, " "),
        target: fallbackArg,
        hasValidTarget: true,
        title: toolName,
        detail: "Executing workspace tool",
        targetTab: "code",
      };
    }
  }
}

function closeStreamingProseAndThoughts(items: AgentTimelineItem[]): AgentTimelineItem[] {
  let changed = false;
  const next = items.map((item) => {
    if ((item.kind === "thought" || item.kind === "prose") && item.status === "streaming") {
      changed = true;
      return { ...item, status: "done" as const };
    }
    return item;
  });
  return changed ? next : items;
}

function collectSeenSourceUrls(items: AgentTimelineItem[]): Set<string> {
  const seen = new Set<string>();
  for (const item of items) {
    if (item.kind !== "tool" || !item.inlineArtifact) continue;
    const art = item.inlineArtifact;
    if (art.kind === "url_result") {
      if (art.primaryUrl) seen.add(art.primaryUrl.replace(/\/+$/, ""));
      for (const hit of art.items ?? []) {
        if (hit.url) seen.add(hit.url.replace(/\/+$/, ""));
      }
    } else if (art.kind === "crawler" && art.url) {
      seen.add(art.url.replace(/\/+$/, ""));
    }
  }
  return seen;
}

/**
 * Deterministically builds a strict top-to-bottom chronological `AgentTimelineItem[]`
 * list for any `AgentRun` (including legacy persisted threads saved before `timelineItems`).
 */
export function deriveChronologicalTimeline(run: AgentRun): AgentTimelineItem[] {
  if (Array.isArray(run.timelineItems) && run.timelineItems.length > 0) {
    return run.timelineItems;
  }

  const derived: AgentTimelineItem[] = [];
  let seq = 1;

  if (run.thoughtTrace?.text?.trim()) {
    derived.push({
      id: `${run.id}-thought-0`,
      seq: seq++,
      kind: "thought",
      text: run.thoughtTrace.text,
      status: run.status === "running" && !run.summary.trim() ? "streaming" : "done",
      durationSec: run.thoughtTrace.durationSec || run.durationSec,
    });
  }

  const remainingPreviews = [...(run.inlinePreviews ?? [])];
  const takeMatchingPreview = (step: TimelineStep): AgentInlinePreview | undefined => {
    const idx = remainingPreviews.findIndex((p) => {
      if (step.kind === "command" && p.kind === "terminal") return true;
      if (step.kind === "preview" && (p.kind === "deploy" || p.kind === "url_result")) return true;
      if (step.kind === "browser") {
        if (step.title.toLowerCase().startsWith("research") && p.kind === "url_result" && p.toolName === "web_search") {
          return true;
        }
        if (step.title.toLowerCase().startsWith("crawl") && p.kind === "crawler") return true;
        if (p.kind === "browser") return true;
      }
      return false;
    });
    if (idx === -1) return undefined;
    return remainingPreviews.splice(idx, 1)[0];
  };

  for (const step of run.steps) {
    // Filter out legacy blank noise rows like `Research: ""`
    if (/^(?:Research|Search codebase for):\s*""\s*$/i.test(step.title.trim())) {
      continue;
    }
    const lowerTitle = step.title.toLowerCase();
    const category: TimelineToolCategory =
      step.kind === "edit"
        ? "edit"
        : step.kind === "command"
          ? "shell"
          : step.kind === "preview"
            ? "preview"
            : lowerTitle.startsWith("research")
              ? "research"
              : lowerTitle.startsWith("crawl")
                ? "crawl"
                : step.kind === "browser"
                  ? "browser"
                  : lowerTitle.startsWith("search") || lowerTitle.startsWith("find")
                    ? "search"
                    : "read";

    const label =
      category === "edit"
        ? lowerTitle.startsWith("write")
          ? "Write"
          : "Edit"
        : category === "shell"
          ? "Shell"
          : category === "research"
            ? "Research"
            : category === "crawl"
              ? "Crawl"
              : category === "browser"
                ? "Browser"
                : category === "preview"
                  ? "Preview"
                  : category === "search"
                    ? "Grep"
                    : "Read";

    const cleanedTarget =
      step.targetFile ||
      step.title
        .replace(/^(?:Read|Edit|Write|Run|Crawl|Open|Research:?|Search codebase for)\s+/i, "")
        .replace(/^"|"$/g, "")
        .trim() ||
      step.title;

    if (!cleanedTarget) continue;

    const matchedPreview = takeMatchingPreview(step);
    derived.push({
      id: step.id,
      seq: seq++,
      kind: "tool",
      toolName: category,
      toolCategory: category,
      status: step.status === "running" ? "running" : "done",
      label,
      target: cleanedTarget,
      readFiles: category === "read" && step.targetFile ? [step.targetFile] : undefined,
      meta: step.detail,
      targetTab: step.targetTab,
      targetFile: step.targetFile,
      targetUrl: step.targetUrl,
      resultUrls: step.resultUrls,
      command:
        category === "shell"
          ? matchedPreview?.kind === "terminal"
            ? matchedPreview.command
            : run.commandRun?.command || cleanedTarget
          : undefined,
      commandOutput:
        step.commandOutput ||
        (matchedPreview?.kind === "terminal"
          ? matchedPreview.lines.join("\n")
          : category === "shell"
            ? run.commandRun?.output
            : undefined),
      exitCode: step.exitCode,
      additions: step.additions,
      deletions: step.deletions,
      streamingCode: step.streamingCode,
      inlineArtifact: matchedPreview?.kind === "terminal" ? undefined : matchedPreview,
    });
  }

  for (const leftover of remainingPreviews) {
    if (leftover.kind === "terminal") {
      derived.push({
        id: leftover.id,
        seq: seq++,
        kind: "tool",
        toolName: "run_command",
        toolCategory: "shell",
        status: leftover.exitCode === 0 ? "done" : "failed",
        label: "Shell",
        target: leftover.command,
        meta: `${leftover.exitCode === 0 ? "Exit 0" : `Exit ${leftover.exitCode}`} · ${leftover.durationMs}ms`,
        targetTab: "terminal",
        command: leftover.command,
        commandOutput: leftover.lines.join("\n"),
        exitCode: leftover.exitCode,
        durationMs: leftover.durationMs,
      });
    } else {
      const label =
        leftover.kind === "crawler"
          ? "Crawl"
          : leftover.kind === "url_result" && leftover.toolName === "web_search"
            ? "Research"
            : leftover.kind === "browser"
              ? "Browser"
              : "Preview";
      const target =
        leftover.kind === "crawler"
          ? leftover.domain || leftover.url
          : leftover.kind === "url_result"
            ? leftover.title
            : leftover.kind === "browser"
              ? leftover.url
              : leftover.kind === "deploy"
                ? leftover.statusLabel
                : leftover.kind;
      derived.push({
        id: leftover.id,
        seq: seq++,
        kind: "tool",
        toolName: leftover.kind,
        toolCategory:
          leftover.kind === "crawler"
            ? "crawl"
            : leftover.kind === "browser"
              ? "browser"
              : "preview",
        status: "done",
        label,
        target,
        targetTab: leftover.kind === "browser" ? "browser" : "preview",
        inlineArtifact: leftover,
      });
    }
  }

  for (let gi = 0; gi < (run.genUiBlocks ?? []).length; gi++) {
    const blk = run.genUiBlocks![gi];
    derived.push({
      id: String(blk.id ?? `${run.id}-genui-${gi}`),
      seq: seq++,
      kind: "tool",
      toolName: "render_genui",
      toolCategory: "genui",
      status: "done",
      label: "Present",
      target: String(blk.title ?? blk.kind ?? "Visual Block"),
      targetTab: "preview",
      genUiBlock: blk,
    });
  }

  const proseText = (run.summary || run.plainEnglishSummary || "").trim();
  if (proseText && !(run.status === "error" && proseText === run.errorMessage)) {
    derived.push({
      id: `${run.id}-prose-0`,
      seq: seq++,
      kind: "prose",
      text: run.summary || run.plainEnglishSummary || "",
      status: run.status === "running" ? "streaming" : "done",
    });
  }

  if (run.status === "error") {
    const errMsg = run.errorMessage || (!proseText ? "Request interrupted." : "");
    if (errMsg) {
      derived.push({
        id: `${run.id}-err-0`,
        seq: seq++,
        kind: "error",
        message: errMsg,
        isStopped: errMsg === "Stopped.",
      });
    }
  }

  return derived;
}

function upsertChronologicalToolItem(
  run: AgentRun,
  toolCallId: string,
  toolName: string,
  meta: DescribedToolMeta,
  extraPatch?: Partial<Extract<AgentTimelineItem, { kind: "tool" }>>,
): { items: AgentTimelineItem[]; nextSeq: number } {
  const currentItems = run.timelineItems ?? [];
  let nextSeq = run.nextTimelineSeq ?? currentItems.length + 1;

  const existingIdx = currentItems.findIndex((it) => it.kind === "tool" && it.id === toolCallId);
  if (existingIdx !== -1) {
    const existing = currentItems[existingIdx] as Extract<AgentTimelineItem, { kind: "tool" }>;
    const updated: Extract<AgentTimelineItem, { kind: "tool" }> = {
      ...existing,
      label: meta.hasValidTarget ? meta.label : existing.label,
      target: meta.hasValidTarget && meta.target ? meta.target : existing.target,
      targetFile: meta.targetFile || existing.targetFile,
      targetUrl: meta.targetUrl || existing.targetUrl,
      command: meta.command || existing.command,
      ...(extraPatch ?? {}),
    };
    const copy = [...currentItems];
    copy[existingIdx] = updated;
    return { items: copy, nextSeq };
  }

  const closedItems = closeStreamingProseAndThoughts(currentItems);

  // Merge back-to-back completed `read_file` rows into `Read  fileA.tsx, fileB.tsx`
  const lastItem = closedItems[closedItems.length - 1];
  if (
    toolName === "read_file" &&
    meta.targetFile &&
    !extraPatch?.inlineArtifact &&
    lastItem &&
    lastItem.kind === "tool" &&
    lastItem.toolName === "read_file"
  ) {
    const prevFiles = lastItem.readFiles ?? (lastItem.targetFile ? [lastItem.targetFile] : []);
    const mergedFiles = prevFiles.includes(meta.targetFile)
      ? prevFiles
      : [...prevFiles, meta.targetFile];
    const updatedLast: Extract<AgentTimelineItem, { kind: "tool" }> = {
      ...lastItem,
      id: toolCallId,
      status: extraPatch?.status ?? "running",
      readFiles: mergedFiles,
      target: mergedFiles.join(", "),
      targetFile: meta.targetFile,
      meta: `${mergedFiles.length} files`,
    };
    return {
      items: [...closedItems.slice(0, -1), updatedLast],
      nextSeq,
    };
  }

  const created: Extract<AgentTimelineItem, { kind: "tool" }> = {
    id: toolCallId,
    seq: nextSeq++,
    kind: "tool",
    toolName,
    toolCategory: meta.toolCategory,
    status: "running",
    label: meta.label,
    target: meta.target,
    readFiles: toolName === "read_file" && meta.targetFile ? [meta.targetFile] : undefined,
    meta: meta.detail,
    targetTab: meta.targetTab,
    targetFile: meta.targetFile,
    targetUrl: meta.targetUrl,
    command: meta.command,
    ...(extraPatch ?? {}),
  };

  return {
    items: [...closedItems, created],
    nextSeq,
  };
}

/**
 * Safely merges an authoritative server task snapshot onto a local run without EVER
 * wiping preserved prior timeline items, steps, or summary from an earlier interrupted
 * attempt when continuing where Vinsin stopped.
 */
export function mergePreservedRunSnapshot(
  localRun: AgentRun,
  incomingSnap: AgentRun,
  opts?: { taskId?: string; lastAckSeq?: number; connectionState?: AgentRun["connectionState"] },
): AgentRun {
  const prefixItems = localRun.preservedTimelinePrefix ?? [];
  const prefixSummary = localRun.preservedSummaryPrefix ?? "";
  const snapItems = incomingSnap.timelineItems ?? [];

  let mergedTimeline = snapItems;
  if (prefixItems.length > 0) {
    const prefixIds = new Set(prefixItems.map((it) => it.id));
    const tailItems = snapItems.filter((it) => !prefixIds.has(it.id));
    mergedTimeline = [...prefixItems, ...tailItems].map((it, idx) => ({
      ...it,
      seq: idx + 1,
    }));
  } else if (
    snapItems.length === 0 &&
    (localRun.timelineItems?.length ?? 0) > 0 &&
    incomingSnap.status === "running"
  ) {
    mergedTimeline = localRun.timelineItems ?? [];
  }

  const snapSummary = incomingSnap.summary ?? "";
  const mergedSummary =
    prefixSummary && snapSummary && !snapSummary.startsWith(prefixSummary)
      ? `${prefixSummary}\n\n${snapSummary}`
      : snapSummary || prefixSummary || localRun.summary;

  const mergedSteps =
    localRun.steps.length > 0 && incomingSnap.steps.length === 0 && incomingSnap.status === "running"
      ? localRun.steps
      : incomingSnap.steps.length > 0
        ? [
            ...localRun.steps.filter(
              (ls) => ls.status === "done" && !incomingSnap.steps.some((ns) => ns.id === ls.id),
            ),
            ...incomingSnap.steps,
          ]
        : localRun.steps;

  const mergedDeliverables =
    incomingSnap.deliverables.length > 0
      ? [
          ...localRun.deliverables.filter(
            (ld) => !incomingSnap.deliverables.some((nd) => nd.path && nd.path === ld.path),
          ),
          ...incomingSnap.deliverables,
        ]
      : localRun.deliverables;

  return {
    ...incomingSnap,
    id: localRun.id,
    taskId: opts?.taskId ?? incomingSnap.taskId ?? localRun.taskId,
    clientRequestId: localRun.clientRequestId ?? incomingSnap.clientRequestId,
    lastAckSeq: opts?.lastAckSeq ?? incomingSnap.lastAckSeq ?? localRun.lastAckSeq,
    connectionState:
      opts?.connectionState ?? (incomingSnap.status === "running" ? "catching_up" : "live"),
    deliveryStatus: "executing",
    preservedTimelinePrefix: localRun.preservedTimelinePrefix,
    preservedSummaryPrefix: localRun.preservedSummaryPrefix,
    smartSuggestions: incomingSnap.smartSuggestions ?? localRun.smartSuggestions,
    timelineItems: mergedTimeline,
    nextTimelineSeq: Math.max(
      incomingSnap.nextTimelineSeq ?? 1,
      mergedTimeline.length + 1,
      localRun.nextTimelineSeq ?? 1,
    ),
    steps: mergedSteps,
    deliverables: mergedDeliverables,
    summary: mergedSummary,
    plainEnglishSummary: mergedSummary || incomingSnap.plainEnglishSummary,
  };
}

export function applyAgUiEventToRun(
  run: AgentRun,
  event: AgUiParsedEvent,
  projectSlug = "gyra-starter",
): AgentRun {
  const type = event.type;
  const incomingSeq = typeof event.seq === "number" && event.seq > 0 ? event.seq : 0;

  // Handle durable control frames first (task acceptance & authoritative snapshot restore)
  if (type === "CUSTOM" && event.name === "gyra:task_accepted") {
    const val = (event.value as Record<string, unknown>) ?? {};
    const tid = typeof val.taskId === "string" ? val.taskId : run.taskId;
    const reqId = typeof val.clientRequestId === "string" ? val.clientRequestId : run.clientRequestId;
    return {
      ...run,
      taskId: tid,
      clientRequestId: reqId,
      connectionState: "live",
      deliveryStatus:
        run.deliveryStatus === "executing" ? "executing" : "accepted",
    };
  }

  if (type === "CUSTOM" && event.name === "gyra:task_snapshot") {
    const val = (event.value as Record<string, unknown>) ?? {};
    const snap = val.snapshot as AgentRun | undefined;
    const snapSeq = typeof val.lastSeq === "number" ? val.lastSeq : run.lastAckSeq ?? 0;
    if (snap && snapSeq >= (run.lastAckSeq ?? 0)) {
      return mergePreservedRunSnapshot(run, snap, {
        taskId: typeof val.taskId === "string" ? val.taskId : undefined,
        lastAckSeq: snapSeq,
      });
    }
    return run;
  }

  if (type === "CUSTOM" && event.name === "gyra:checklist_updated") {
    const val = (event.value as {
      steps?: Array<{ title?: string; status?: string }>;
    }) ?? {};
    const parsedSteps = Array.isArray(val.steps)
      ? val.steps
          .filter((s) => s && typeof s.title === "string" && s.title.trim())
          .map((s) => ({
            title: String(s.title).trim(),
            status: (
              s.status === "in_progress" || s.status === "done" || s.status === "failed"
                ? s.status
                : "pending"
            ) as "pending" | "in_progress" | "done" | "failed",
          }))
      : [];
    return {
      ...run,
      ...(incomingSeq > 0 ? { lastAckSeq: incomingSeq } : {}),
      connectionState: "live",
      checklistSteps: parsedSteps,
    };
  }

  // Strict sequence-based deduplication: never re-apply already acknowledged events on reconnect!
  if (incomingSeq > 0 && incomingSeq <= (run.lastAckSeq ?? 0)) {
    return run;
  }

  const baseRun: AgentRun =
    incomingSeq > 0
      ? {
          ...run,
          taskId: typeof event.taskId === "string" ? event.taskId : run.taskId,
          lastAckSeq: incomingSeq,
          connectionState: "live",
        }
      : { ...run, connectionState: "live" };
  // eslint-disable-next-line no-param-reassign
  run = baseRun;

  const currentItems = baseRun.timelineItems ?? [];
  let nextSeq = baseRun.nextTimelineSeq ?? currentItems.length + 1;

  if (type === "RUN_STARTED") {
    const model = typeof event.model === "string" ? event.model : baseRun.modelUsed;
    return {
      ...baseRun,
      taskId: typeof event.taskId === "string" ? event.taskId : baseRun.taskId,
      deliveryStatus: "executing",
      status: "running",
      modelUsed: model,
    };
  }

  if (type === "TEXT_MESSAGE_CONTENT" && typeof event.delta === "string") {
    const delta = event.delta;
    if (!delta) return baseRun;
    const nextText = `${baseRun.summary}${delta}`;

    // Close any trailing streaming thought, then append to active prose item or open a new chronological prose item
    let items = currentItems.map((it) =>
      it.kind === "thought" && it.status === "streaming" ? { ...it, status: "done" as const } : it,
    );
    const last = items[items.length - 1];
    if (last && last.kind === "prose" && last.status === "streaming") {
      items = [
        ...items.slice(0, -1),
        { ...last, text: `${last.text}${delta}` },
      ];
    } else if (delta.trim().length > 0) {
      items = [
        ...items,
        {
          id: `prose-${nextSeq}`,
          seq: nextSeq++,
          kind: "prose",
          text: delta,
          status: "streaming",
        },
      ];
    }

    return {
      ...baseRun,
      deliveryStatus: "executing",
      summary: nextText,
      plainEnglishSummary: nextText,
      timelineItems: items,
      nextTimelineSeq: nextSeq,
    };
  }

  if (type === "TOOL_CALL_START") {
    const toolCallId = String(event.toolCallId ?? `tc-${Date.now()}`);
    const toolName = String(event.toolName ?? "tool");
    const incomingArgs = (event.args as Record<string, unknown>) ?? {};
    const pendingEntry = run.pendingToolStarts?.[toolCallId];
    const mergedArgs = {
      ...(pendingEntry?.args ?? {}),
      ...incomingArgs,
    };
    const meta = describeToolCallStart(toolName, mergedArgs);

    // Filter out empty / noise tool rows until valid primary args arrive!
    if (!meta.hasValidTarget) {
      return {
        ...run,
        pendingToolStarts: {
          ...(run.pendingToolStarts ?? {}),
          [toolCallId]: {
            toolName,
            rawArgsBuf: pendingEntry?.rawArgsBuf ?? "",
            args: mergedArgs,
          },
        },
      };
    }

    const nextPending = { ...(run.pendingToolStarts ?? {}) };
    delete nextPending[toolCallId];

    const upserted = upsertChronologicalToolItem(run, toolCallId, toolName, meta);

    const existingStepIdx = run.steps.findIndex((s) => s.id === toolCallId);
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
    const nextSteps =
      existingStepIdx !== -1
        ? run.steps.map((s, idx) => (idx === existingStepIdx ? { ...s, ...nextStep, status: s.status } : s))
        : [...run.steps, nextStep];

    const nextReads =
      toolName === "read_file" && meta.targetFile
        ? [
            ...run.exploredReads.filter((r) => r.path !== meta.targetFile),
            {
              path: meta.targetFile,
              lineRange:
                mergedArgs.startLine || mergedArgs.endLine
                  ? `L${mergedArgs.startLine ?? 1}-${mergedArgs.endLine ?? "end"}`
                  : "live",
              note: "Read from workspace",
            },
          ]
        : run.exploredReads;

    const nextCmdRun =
      toolName === "run_command" && typeof mergedArgs.command === "string" && mergedArgs.command.trim()
        ? {
            command: mergedArgs.command.trim(),
            output: "",
            passed: true,
            durationMs: 0,
          }
        : run.commandRun;

    return {
      ...run,
      steps: nextSteps,
      exploredReads: nextReads,
      commandRun: nextCmdRun,
      timelineItems: upserted.items,
      nextTimelineSeq: upserted.nextSeq,
      pendingToolStarts: nextPending,
    };
  }

  if (type === "TOOL_CALL_ARGS" && typeof event.delta === "string") {
    const toolCallId = String(event.toolCallId ?? "");
    const delta = event.delta;

    // 1. Check if this toolCallId was buffered waiting for valid primary arguments
    const pendingEntry = run.pendingToolStarts?.[toolCallId];
    if (pendingEntry) {
      const rawCombined = `${pendingEntry.rawArgsBuf}${delta}`.slice(-12_000);
      const parsedPartial = {
        ...(pendingEntry.args ?? {}),
        ...extractPartialArgsFromJsonStream(rawCombined),
      };
      const meta = describeToolCallStart(pendingEntry.toolName, parsedPartial);
      if (!meta.hasValidTarget) {
        return {
          ...run,
          pendingToolStarts: {
            ...(run.pendingToolStarts ?? {}),
            [toolCallId]: {
              ...pendingEntry,
              rawArgsBuf: rawCombined,
              args: parsedPartial,
            },
          },
        };
      }

      // Valid target arrived! Materialize into timelineItems & steps right now
      const nextPending = { ...(run.pendingToolStarts ?? {}) };
      delete nextPending[toolCallId];

      let streamingCode: string | undefined;
      const contentKeyMatch = /"(?:content|replace|new_text)"\s*:\s*"/.exec(rawCombined);
      if (contentKeyMatch) {
        streamingCode = rawCombined
          .slice(contentKeyMatch.index + contentKeyMatch[0].length)
          .replace(/"\s*\}[\s}\]]*$/, "")
          .replace(/\\n/g, "\n")
          .replace(/\\"/g, '"')
          .replace(/\\t/g, "  ")
          .replace(/\\\\/g, "\\")
          .slice(-6000);
      }

      const upserted = upsertChronologicalToolItem(
        run,
        toolCallId,
        pendingEntry.toolName,
        meta,
        streamingCode ? { streamingCode } : undefined,
      );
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
        streamingCode,
      };
      return {
        ...run,
        steps: [...run.steps, nextStep],
        timelineItems: upserted.items,
        nextTimelineSeq: upserted.nextSeq,
        pendingToolStarts: nextPending,
      };
    }

    // 2. Otherwise update existing step + timelineItem streamingCode in place
    let extractedStreamingCode: string | undefined;
    let updatedPartialArgs: Record<string, unknown> = {};
    const updatedSteps = run.steps.map((s) => {
      if (s.id !== toolCallId) return s;
      const rawCombined = `${(s as { rawArgsBuf?: string }).rawArgsBuf ?? ""}${delta}`.slice(-12_000);
      updatedPartialArgs = extractPartialArgsFromJsonStream(rawCombined);
      let codeExtract = "";
      const contentKeyMatch = /"(?:content|replace|new_text)"\s*:\s*"/.exec(rawCombined);
      if (contentKeyMatch) {
        codeExtract = rawCombined
          .slice(contentKeyMatch.index + contentKeyMatch[0].length)
          .replace(/"\s*\}[\s}\]]*$/, "");
      }
      if (codeExtract) {
        extractedStreamingCode = codeExtract
          .replace(/\\n/g, "\n")
          .replace(/\\"/g, '"')
          .replace(/\\t/g, "  ")
          .replace(/\\\\/g, "\\")
          .slice(-6000);
      }
      return {
        ...s,
        ...({ rawArgsBuf: rawCombined } as Record<string, unknown>),
        ...(extractedStreamingCode ? { streamingCode: extractedStreamingCode } : {}),
      };
    });

    const updatedTimeline = currentItems.map((it) => {
      if (it.kind !== "tool" || it.id !== toolCallId) return it;
      const refreshedMeta =
        Object.keys(updatedPartialArgs).length > 0
          ? describeToolCallStart(it.toolName, updatedPartialArgs)
          : null;
      return {
        ...it,
        ...(refreshedMeta?.hasValidTarget && refreshedMeta.target
          ? { target: refreshedMeta.target, targetFile: refreshedMeta.targetFile || it.targetFile }
          : {}),
        ...(extractedStreamingCode ? { streamingCode: extractedStreamingCode } : {}),
      };
    });

    return {
      ...run,
      steps: updatedSteps,
      timelineItems: updatedTimeline,
    };
  }

  if (type === "CUSTOM") {
    const name = String(event.name ?? "");
    const val = (event.value as Record<string, unknown>) ?? {};

    if (name === "gyra:reasoning_delta" && typeof val.delta === "string") {
      const rDelta = val.delta;
      if (!rDelta) return run;

      let items = currentItems.map((it) =>
        it.kind === "prose" && it.status === "streaming" ? { ...it, status: "done" as const } : it,
      );
      const last = items[items.length - 1];
      if (last && last.kind === "thought" && last.status === "streaming") {
        items = [
          ...items.slice(0, -1),
          { ...last, text: `${last.text}${rDelta}` },
        ];
      } else if (rDelta.trim().length > 0) {
        items = [
          ...items,
          {
            id: `thought-${nextSeq}`,
            seq: nextSeq++,
            kind: "thought",
            text: rDelta.trimStart(),
            status: "streaming",
          },
        ];
      }

      return {
        ...run,
        thoughtTrace: {
          durationSec: Math.max(1, run.thoughtTrace.durationSec),
          text: `${run.thoughtTrace.text}${rDelta}`,
        },
        timelineItems: items,
        nextTimelineSeq: nextSeq,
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
        timelineItems: currentItems.map((it) =>
          it.kind === "tool" && (it.id === tcId || (!tcId && it.toolCategory === "shell" && it.status === "running"))
            ? {
                ...it,
                command: it.command || cmd,
                commandOutput: `${it.commandOutput ?? ""}${val.text}`.slice(-10_000),
              }
            : it,
        ),
      };
    }

    if ((name === "gyra:file_updated" || name === "gyra:file_written") && typeof val.path === "string") {
      const cleanP = cleanPathArg(val.path);
      const diffStr = typeof val.diff === "string" ? val.diff : undefined;
      const adds = typeof val.additions === "number" ? val.additions : undefined;
      const dels = typeof val.deletions === "number" ? val.deletions : undefined;
      // Update the latest matching edit/write timeline item in place
      let matchedIdx = -1;
      for (let i = currentItems.length - 1; i >= 0; i--) {
        const it = currentItems[i];
        if (it.kind === "tool" && it.toolCategory === "edit" && (it.targetFile === cleanP || !it.targetFile)) {
          matchedIdx = i;
          break;
        }
      }
      if (matchedIdx !== -1) {
        const updated = [...currentItems];
        const targetItem = updated[matchedIdx] as Extract<AgentTimelineItem, { kind: "tool" }>;
        updated[matchedIdx] = {
          ...targetItem,
          target: cleanP || targetItem.target,
          targetFile: cleanP || targetItem.targetFile,
          ...(diffStr ? { unifiedDiff: diffStr } : {}),
          ...(adds !== undefined ? { additions: adds } : {}),
          ...(dels !== undefined ? { deletions: dels } : {}),
        };
        return { ...run, timelineItems: updated };
      }
      return run;
    }

    if (name === "gyra:genui_block") {
      let matchedIdx = -1;
      for (let i = currentItems.length - 1; i >= 0; i--) {
        const it = currentItems[i];
        if (it.kind === "tool" && it.toolName === "render_genui" && !it.genUiBlock) {
          matchedIdx = i;
          break;
        }
      }
      let nextTimeline = currentItems;
      if (matchedIdx !== -1) {
        nextTimeline = [...currentItems];
        const targetItem = nextTimeline[matchedIdx] as Extract<AgentTimelineItem, { kind: "tool" }>;
        nextTimeline[matchedIdx] = {
          ...targetItem,
          status: "done",
          target: String(val.title ?? targetItem.target),
          genUiBlock: val,
        };
      } else {
        const closed = closeStreamingProseAndThoughts(currentItems);
        nextTimeline = [
          ...closed,
          {
            id: String(val.id ?? `genui-${nextSeq}`),
            seq: nextSeq++,
            kind: "tool",
            toolName: "render_genui",
            toolCategory: "genui",
            status: "done",
            label: "Present",
            target: String(val.title ?? val.kind ?? "Visual Block"),
            targetTab: "preview",
            genUiBlock: val,
          },
        ];
      }
      return {
        ...run,
        genUiBlocks: [...(run.genUiBlocks ?? []), val],
        timelineItems: nextTimeline,
        nextTimelineSeq: nextSeq,
      };
    }

    if (name === "gyra:steer_applied") {
      const steerText = typeof val.text === "string" ? val.text.trim() : "";
      const steerIds = Array.isArray(val.steerIds) ? val.steerIds.map(String) : [];
      const primarySteerId = steerIds[0] || `steer-${nextSeq}`;
      if (!steerText) return run;
      if (
        currentItems.some(
          (it) => it.kind === "steer" && it.steerId && steerIds.includes(it.steerId),
        )
      ) {
        return run;
      }
      const closed = closeStreamingProseAndThoughts(currentItems);
      return {
        ...run,
        timelineItems: [
          ...closed,
          {
            id: `steer-${primarySteerId}`,
            seq: nextSeq++,
            kind: "steer",
            text: steerText,
            steerId: primarySteerId,
          },
        ],
        nextTimelineSeq: nextSeq,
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

    if (name === "gyra:usage_update") {
      return {
        ...run,
        usage: {
          promptTokens: Number(val.promptTokens ?? 0),
          completionTokens: Number(val.completionTokens ?? 0),
          totalTokens: Number(val.totalTokens ?? 0),
          source:
            val.source === "reported" || val.source === "mixed" ? val.source : "estimated",
          estimatedCostUsd: Number(val.estimatedCostUsd ?? 0),
          toolCalls: Number(val.toolCalls ?? 0),
          stepsUsed: Number(val.stepsUsed ?? 0),
          budgetExhausted: Boolean(val.budgetExhausted),
          budgetReason: typeof val.budgetReason === "string" ? val.budgetReason : null,
        },
      };
    }

    if (name === "gyra:checkpoint_created" && typeof val.id === "string") {
      return {
        ...run,
        checkpointId: val.id,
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
      const previewArtifact: AgentInlinePreview = {
        id: `prev-srv-${targetSlug}-${Date.now()}`,
        kind: "deploy",
        previewUrl: proxyPath,
        branch: `${targetSlug} · :${String(val.port ?? 4100)}`,
        buildTimeSec: Math.max(1, Number(val.uptimeSec ?? 1)),
        statusLabel: `Preview Live (${targetSlug}) · HTTP ${String(val.httpStatus ?? 200)}`,
        ctaLabel: "Open Live Preview",
      };
      const nextPreviews: AgentInlinePreview[] = [
        ...(run.inlinePreviews ?? []).filter((p) => !(p.kind === "deploy" && p.previewUrl === proxyPath)),
        previewArtifact,
      ];

      // Attach inline onto the active manage_preview timeline item in place!
      let attached = false;
      const updatedTimeline = currentItems.map((it) => {
        if (!attached && it.kind === "tool" && it.toolName === "manage_preview" && !it.inlineArtifact) {
          attached = true;
          return { ...it, inlineArtifact: previewArtifact };
        }
        return it;
      });

      return { ...run, inlinePreviews: nextPreviews, timelineItems: updatedTimeline };
    }

    if (name === "gyra:crawl_result") {
      const crawlUrl = String(val.targetUrl ?? "");
      const crawlArtifact: AgentInlinePreview = {
        id: `prev-crawl-${Date.now()}`,
        kind: "crawler",
        url: crawlUrl,
        domain: String(val.domain ?? extractDomainShort(crawlUrl)),
        pagesCrawled: Array.isArray(val.pages) ? val.pages.length : 1,
        tokensSavedPct: Number(val.tokenReductionPct ?? 80),
        savedFilePath: String(val.savedFilePath ?? ""),
        summaryExcerpt: `Crawled ${String(val.domain ?? "site")} (${Number(val.totalCleanTokens ?? 0)} clean tokens).`,
        ctaLabel: "Open Crawler",
      };
      const nextPreviews: AgentInlinePreview[] = [...(run.inlinePreviews ?? []), crawlArtifact];
      let attached = false;
      const updatedTimeline = currentItems.map((it) => {
        if (!attached && it.kind === "tool" && it.toolName === "crawl_url" && !it.inlineArtifact) {
          attached = true;
          return { ...it, inlineArtifact: crawlArtifact };
        }
        return it;
      });
      return { ...run, inlinePreviews: nextPreviews, timelineItems: updatedTimeline };
    }

    if (name === "gyra:walkthrough_artifact") {
      const title =
        typeof val.title === "string" && val.title.trim() ? val.title.trim() : "Walkthrough";
      const summary =
        typeof val.summary === "string" ? val.summary.trim() : "";
      const highlights = Array.isArray(val.highlights)
        ? val.highlights.map((h) => String(h ?? "").trim()).filter(Boolean).slice(0, 8)
        : undefined;
      const fileCount =
        typeof val.fileCount === "number" && Number.isFinite(val.fileCount)
          ? val.fileCount
          : undefined;
      return {
        ...run,
        walkthroughArtifact: {
          title,
          summary,
          ...(highlights && highlights.length > 0 ? { highlights } : {}),
          ...(fileCount !== undefined ? { fileCount } : {}),
        },
      };
    }

    if (name === "gyra:active_jobs_status") {
      const count =
        typeof val.count === "number" && Number.isFinite(val.count)
          ? Math.max(0, Math.floor(val.count))
          : 0;
      return {
        ...run,
        activeBackgroundTasks: count,
      };
    }

    if (name === "gyra:mcp_result") {
      const mcpArtifact: AgentInlinePreview = {
        id: `prev-mcp-${Date.now()}`,
        kind: "connector",
        connectorId: String(val.connector ?? "mcp"),
        name: `${String(val.connector ?? "MCP")} · ${String(val.toolName ?? "tool")}`,
        description: String(val.output ?? "Executed MCP tool").slice(0, 140),
        connected: Boolean(val.ok),
        scopes: ["mcp:tools"],
        ctaLabel: "Open Connectors",
      };
      const nextPreviews: AgentInlinePreview[] = [...(run.inlinePreviews ?? []), mcpArtifact];
      let attached = false;
      const updatedTimeline = currentItems.map((it) => {
        if (!attached && it.kind === "tool" && it.toolName === "mcp_tools" && !it.inlineArtifact) {
          attached = true;
          return { ...it, inlineArtifact: mcpArtifact };
        }
        return it;
      });
      return { ...run, inlinePreviews: nextPreviews, timelineItems: updatedTimeline };
    }
  }

  if (type === "TOOL_CALL_RESULT") {
    const toolCallId = String(event.toolCallId ?? "");
    const toolName = String(event.toolName ?? "");
    const result = (event.result as Record<string, unknown>) ?? {};
    const toolSucceeded = result.ok !== false && result.passed !== false;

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
        ? cleanPathArg(result.path)
        : typeof result.bundlePath === "string"
          ? cleanPathArg(result.bundlePath)
          : typeof result.savedFilePath === "string"
            ? cleanPathArg(result.savedFilePath)
            : undefined;

    const resultUrlList = Array.from(discoveredUrls);

    // If this tool call was still buffered in pendingToolStarts, materialize it now using result fields
    let workingRun = run;
    if (run.pendingToolStarts?.[toolCallId]) {
      const pending = run.pendingToolStarts[toolCallId];
      const fallbackArgs: Record<string, unknown> = {
        ...(pending.args ?? {}),
        ...(discoveredFile ? { path: discoveredFile } : {}),
        ...(typeof result.query === "string" ? { query: result.query } : {}),
        ...(typeof result.url === "string" ? { url: result.url } : {}),
        ...(typeof result.command === "string" ? { command: result.command } : {}),
      };
      const meta = describeToolCallStart(toolName || pending.toolName, fallbackArgs);
      const nextPending = { ...(run.pendingToolStarts ?? {}) };
      delete nextPending[toolCallId];
      if (meta.hasValidTarget || meta.target) {
        const upserted = upsertChronologicalToolItem(run, toolCallId, toolName || pending.toolName, {
          ...meta,
          hasValidTarget: true,
          target: meta.target || toolName,
        });
        workingRun = {
          ...run,
          timelineItems: upserted.items,
          nextTimelineSeq: upserted.nextSeq,
          pendingToolStarts: nextPending,
        };
      } else {
        workingRun = { ...run, pendingToolStarts: nextPending };
      }
    }

    const workingTimeline = workingRun.timelineItems ?? [];
    const seenUrls = collectSeenSourceUrls(workingTimeline);

    const updatedSteps: TimelineStep[] = workingRun.steps.map((step) => {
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

    let nextCmdRun = workingRun.commandRun;
    let nextPreviews: AgentInlinePreview[] = [...(workingRun.inlinePreviews ?? [])];
    let stepInlineArtifact: AgentInlinePreview | undefined;
    let stepMetaPatch: string | undefined;
    let stepCommandOut: string | undefined;
    let stepExitCode: number | undefined;
    let stepDurationMs: number | undefined;
    let stepDiff: string | undefined;
    let stepAdds: number | undefined;
    let stepDels: number | undefined;

    if (toolName === "write_file" || toolName === "edit_file" || toolName === "multi_edit_file") {
      stepAdds = Number(result.additions ?? 0);
      stepDels = Number(result.deletions ?? 0);
      stepDiff = typeof result.diff === "string" ? result.diff : undefined;
      stepMetaPatch = `+${stepAdds} -${stepDels}`;
    } else if (toolName === "read_file") {
      if (typeof result.range === "string") {
        stepMetaPatch = `L${result.range}`;
      }
    } else if (toolName === "search_code") {
      if (typeof result.totalMatches === "number") {
        stepMetaPatch = `${result.totalMatches} ${result.totalMatches === 1 ? "match" : "matches"}`;
      }
    } else if (toolName === "run_command" || toolName === "run_tests") {
      const cmd = String(result.command ?? workingRun.commandRun?.command ?? (toolName === "run_tests" ? "npm test" : ""));
      const out = [result.stdout, result.stderr, result.summary]
        .filter((s) => typeof s === "string" && s.trim().length > 0)
        .join("\n")
        .trim();
      const exitCode = Number(result.exitCode ?? (result.passed === false ? 1 : 0));
      const durationMs = Number(result.durationMs ?? 250);
      stepCommandOut = out || "(no output)";
      stepExitCode = exitCode;
      stepDurationMs = durationMs;
      stepMetaPatch = `${exitCode === 0 ? "Exit 0" : `Exit ${exitCode}`} · ${durationMs}ms`;
      nextCmdRun = {
        command: cmd,
        output: stepCommandOut,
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
      const title = typeof result.title === "string" ? result.title : "Vinsin Cloud Browser";
      const errors = Number(result.consoleErrors ?? 0);
      stepMetaPatch = errors === 0 ? "200 OK · 0 errors" : `${errors} console error(s)`;
      stepInlineArtifact = {
        id: `prev-br-${toolCallId}`,
        kind: "browser",
        title,
        url,
        statusCode: 200,
        consoleErrors: errors,
        viewport: "1280×800",
        highlights: [
          { label: "Session", value: "Vinsin Cloud Browser", tone: "ok" },
          {
            label: "Console",
            value: errors === 0 ? "0 errors" : `${errors} error(s)`,
            tone: errors === 0 ? "ok" : "warn",
          },
        ],
        ctaLabel: "Open Browser",
      };
      nextPreviews = [...nextPreviews.filter((p) => p.kind !== "browser"), stepInlineArtifact];
    } else if (toolName === "manage_preview") {
      const targetSlug = typeof result.slug === "string" && result.slug ? result.slug : projectSlug;
      const proxyPath = String(result.proxyPath ?? `/api/coding/preview-proxy/${targetSlug}/`);
      const isRunning = Boolean(result.running || result.ready || result.status === "running");
      if (isRunning) {
        stepMetaPatch = `:${String(result.port ?? 4100)} · HTTP ${String(result.httpStatus ?? 200)}`;
        stepInlineArtifact = {
          id: `prev-srv-${targetSlug}-${toolCallId}`,
          kind: "deploy",
          previewUrl: proxyPath,
          branch: `${targetSlug} · :${String(result.port ?? 4100)}`,
          buildTimeSec: Math.max(1, Number(result.uptimeSec ?? 1)),
          statusLabel: `Preview Live (${targetSlug}) · HTTP ${String(result.httpStatus ?? 200)}`,
          ctaLabel: "Open Live Preview",
        };
        if (!nextPreviews.some((p) => p.kind === "deploy" && p.previewUrl === proxyPath)) {
          nextPreviews.push(stepInlineArtifact);
        }
      }
    } else if (toolName === "expose_tunnel") {
      if (typeof result.publicUrl === "string" && result.publicUrl.trim()) {
        const pubUrl = result.publicUrl.trim();
        stepMetaPatch = "HTTPS active";
        stepInlineArtifact = {
          id: `prev-tun-${toolCallId}`,
          kind: "url_result",
          toolName: "expose_tunnel",
          title: "Public HTTPS Tunnel Active",
          subtitle: `Forwarding isolated workspace port :${String(result.port ?? 4100)}`,
          primaryUrl: pubUrl,
          isLocalPreview: false,
        };
        nextPreviews = [
          ...nextPreviews.filter((p) => !(p.kind === "url_result" && p.toolName === "expose_tunnel")),
          stepInlineArtifact,
        ];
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
        stepMetaPatch = deployUrl ? "Live URL" : "Bundle exported";
        stepInlineArtifact = {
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
        };
        nextPreviews.push(stepInlineArtifact);
      }
    } else if (toolName === "web_search") {
      const rawHits = Array.isArray(result.results)
        ? (result.results as Array<{
            title?: string;
            url?: string;
            sourceType?: string;
            snippet?: string;
          }>).filter((h) => typeof h?.url === "string" && /^https?:\/\//i.test(h.url))
        : [];
      // Deduplicate URLs both within this search call AND against earlier steps in this turn!
      const localSeen = new Set<string>(seenUrls);
      const uniqueHits: typeof rawHits = [];
      for (const h of rawHits) {
        const key = String(h.url).replace(/\/+$/, "");
        if (!localSeen.has(key)) {
          localSeen.add(key);
          uniqueHits.push(h);
        }
      }
      stepMetaPatch = result.npmLatest
        ? `npm v${String(result.npmLatest)}`
        : `${rawHits.length} ${rawHits.length === 1 ? "source" : "sources"}`;

      if (uniqueHits.length > 0) {
        const qLabel = typeof result.query === "string" && result.query ? result.query : "live web";
        stepInlineArtifact = {
          id: `prev-ws-${toolCallId}`,
          kind: "url_result",
          toolName: "web_search",
          title: `Verified Sources · ${qLabel}`,
          subtitle: result.npmLatest
            ? `npm latest: v${String(result.npmLatest)}`
            : `${uniqueHits.length} verified reference${uniqueHits.length === 1 ? "" : "s"}`,
          primaryUrl: String(uniqueHits[0].url),
          items: uniqueHits.slice(0, 5).map((h) => ({
            title: String(h.title || h.url),
            url: String(h.url),
            sourceType: h.sourceType ? String(h.sourceType) : undefined,
            snippet: h.snippet ? String(h.snippet) : undefined,
          })),
        };
        nextPreviews.push(stepInlineArtifact);
      }
    } else if (toolName === "crawl_url") {
      const crawlUrl = typeof result.url === "string" ? result.url.trim() : "";
      stepMetaPatch = `${Number(result.pagesCount ?? 1)} page(s) · ${Number(result.tokenReductionPct ?? 80)}% clean`;
      if (crawlUrl && !seenUrls.has(crawlUrl.replace(/\/+$/, ""))) {
        stepInlineArtifact = {
          id: `prev-crawl-${toolCallId}`,
          kind: "crawler",
          url: crawlUrl,
          domain: String(result.domain || extractDomainShort(crawlUrl)),
          pagesCrawled: Number(result.pagesCount ?? 1),
          tokensSavedPct: Number(result.tokenReductionPct ?? 80),
          savedFilePath: typeof result.savedFilePath === "string" ? result.savedFilePath : "",
          summaryExcerpt: `Extracted clean Markdown (${Number(result.cleanTokens ?? 0)} tokens).`,
          ctaLabel: "Open Crawler",
        };
        if (!nextPreviews.some((p) => p.kind === "crawler" && p.url === crawlUrl)) {
          nextPreviews.push(stepInlineArtifact);
        }
      }
    }

    // Update the exact matching chronological timeline item IN PLACE (Rule of Gravity)
    const updatedTimeline = workingTimeline.map((it) => {
      if (it.kind !== "tool" || it.id !== toolCallId) return it;
      return {
        ...it,
        status: (toolSucceeded ? "done" : "failed") as "done" | "failed",
        targetFile: discoveredFile || it.targetFile,
        targetUrl: resultUrlList[0] || it.targetUrl,
        resultUrls: resultUrlList.length > 0 ? resultUrlList : it.resultUrls,
        meta: stepMetaPatch ?? it.meta,
        ...(stepCommandOut !== undefined
          ? {
              commandOutput: stepCommandOut,
              exitCode: stepExitCode,
              durationMs: stepDurationMs,
            }
          : {}),
        ...(stepDiff !== undefined ? { unifiedDiff: stepDiff } : {}),
        ...(stepAdds !== undefined ? { additions: stepAdds } : {}),
        ...(stepDels !== undefined ? { deletions: stepDels } : {}),
        ...(stepInlineArtifact && !it.inlineArtifact ? { inlineArtifact: stepInlineArtifact } : {}),
      };
    });

    return {
      ...workingRun,
      steps: updatedSteps,
      commandRun: nextCmdRun,
      inlinePreviews: nextPreviews,
      timelineItems: updatedTimeline,
    };
  }

  if (type === "RUN_ERROR") {
    const errMsg = typeof event.message === "string" ? event.message : "Agent execution stopped.";
    // Freeze completed rows above as-is; transition any running items to done/interrupted, and append error banner at VERY BOTTOM
    const frozenItems: AgentTimelineItem[] = currentItems.map((it) => {
      if ((it.kind === "thought" || it.kind === "prose") && it.status === "streaming") {
        return { ...it, status: "done" as const };
      }
      if (it.kind === "tool" && it.status === "running") {
        return { ...it, status: "failed" as const, meta: "interrupted" };
      }
      return it;
    });

    const hasSameTrailingError =
      frozenItems.length > 0 &&
      frozenItems[frozenItems.length - 1].kind === "error" &&
      (frozenItems[frozenItems.length - 1] as Extract<AgentTimelineItem, { kind: "error" }>).message === errMsg;

    const finalTimeline: AgentTimelineItem[] = hasSameTrailingError
      ? frozenItems
      : [
          ...frozenItems,
          {
            id: `err-${nextSeq}`,
            seq: nextSeq++,
            kind: "error",
            message: errMsg,
            isStopped:
              Boolean(event.cancelled) ||
              /^(stopped\.?|run stopped by user\.?|agent run stopped\.?|cancelled\.?)$/i.test(
                errMsg.trim(),
              ),
          },
        ];

    return {
      ...run,
      status: "error",
      errorMessage: errMsg,
      pendingApproval: undefined,
      pendingToolStarts: {},
      timelineItems: finalTimeline,
      nextTimelineSeq: nextSeq,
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

    let finalizedItems: AgentTimelineItem[] = currentItems.map((it) => {
      if ((it.kind === "thought" || it.kind === "prose") && it.status === "streaming") {
        return { ...it, status: "done" as const };
      }
      if (it.kind === "tool" && it.status === "running") {
        return { ...it, status: "done" as const };
      }
      return it;
    });

    if (
      !run.summary &&
      !finalizedItems.some((it) => it.kind === "prose" || it.kind === "tool")
    ) {
      finalizedItems = [
        ...finalizedItems,
        {
          id: `prose-${nextSeq}`,
          seq: nextSeq++,
          kind: "prose",
          text: finalText,
          status: "done",
        },
      ];
    }

    return {
      ...run,
      status: isPaused ? "waiting_approval" : "completed",
      pendingApproval: undefined,
      pendingToolStarts: {},
      summary: finalText,
      timelineItems: finalizedItems,
      nextTimelineSeq: nextSeq,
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
  if (endpoint.reasoningEffort && endpoint.reasoningEffort !== "auto") {
    headers["x-gyra-reasoning-effort"] = endpoint.reasoningEffort;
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
    else if (p.includes("anthropic") || b.includes("anthropic.com")) providerKey = "anthropic";
    else if (p.includes("groq") || b.includes("groq")) providerKey = "groq";
    else if (p.includes("deepseek") || b.includes("deepseek")) providerKey = "deepseek";
    else if (p.includes("openrouter") || b.includes("openrouter")) providerKey = "openrouter";
    else if (p.includes("gemini") || b.includes("googleapis")) providerKey = "gemini";

    headers["x-gyra-provider"] = providerKey;
    headers["x-gyra-provider-key"] = rawKey;
  }

  return headers;
}
