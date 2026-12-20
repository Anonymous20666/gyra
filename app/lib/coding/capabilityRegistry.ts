import { z } from "zod";
import { listPublicMcpConnectors, resolveGitHubToken } from "./devPack";
import { readWorkspaceMcpConfig } from "./mcpWorkspaceClient";
import { resolveCodingModelRoute } from "./modelRouter";
import { decryptWorkspaceSecretsMap } from "./secretsVault";
import { inspectWorkspaceProject, type WorkspaceProjectIntel } from "./workspaceIntel";

export type CapabilityAvailability = "available" | "degraded" | "unavailable";

export type ExecutionModeKind = "ask" | "plan" | "build" | "debug" | "review";

export interface CapabilityDescriptor {
  id: string;
  category:
    | "workspace"
    | "code_intel"
    | "terminal"
    | "preview"
    | "browser"
    | "crawler"
    | "research"
    | "database"
    | "git_github"
    | "packages"
    | "security"
    | "mcp"
    | "orchestration"
    | "deploy"
    | "genui"
    | "planning";
  name: string;
  purpose: string;
  inputSignature: string;
  executionLocation: "workspace_fs" | "workspace_shell" | "preview_daemon" | "cloud_browser" | "external_api" | "client_genui";
  availability: CapabilityAvailability;
  unavailableReason?: string;
  mutatesState: boolean;
  requiresApproval: "never" | "on_high_risk" | "always_in_supervised";
  allowedModes: ExecutionModeKind[];
  visualizableAs?: string;
}

export interface PlatformCapabilityManifest {
  timestamp: string;
  project: WorkspaceProjectIntel;
  model: {
    configured: boolean;
    label: string;
    driver: string | null;
    supportsVision: boolean;
  };
  services: {
    workspaceFs: boolean;
    terminal: boolean;
    previewProxy: boolean;
    cloudBrowser: { online: boolean; activeUrl?: string };
    github: { connected: boolean; gitInitialized: boolean };
    mcp: { enabledCount: number; totalTools: number; connectors: Array<{ id: string; name: string; toolCount: number }> };
  };
  capabilities: CapabilityDescriptor[];
  genUiCatalog: Array<{
    kind: string;
    purpose: string;
    requiredFields: string;
  }>;
}

const BROWSER_USE_BASE = process.env.GYRA_BROWSER_USE_URL || "http://127.0.0.1:3015";

async function probeBrowserDaemon(slug: string): Promise<{ online: boolean; activeUrl?: string }> {
  try {
    const res = await fetch(`${BROWSER_USE_BASE}/health`, {
      cache: "no-store",
      signal: AbortSignal.timeout(1_800),
    });
    if (!res.ok) return { online: false };
    const stateRes = await fetch(`${BROWSER_USE_BASE}/session/state?session=${encodeURIComponent(slug)}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(1_800),
    }).catch(() => null);
    if (stateRes && stateRes.ok) {
      const st = (await stateRes.json()) as { url?: string };
      return { online: true, activeUrl: st.url };
    }
    return { online: true };
  } catch {
    return { online: false };
  }
}

export const GENUI_COMPONENT_CATALOG = [
  {
    kind: "chart",
    purpose: "Interactive multi-series area, bar, or line chart for numeric metrics, benchmarks, latency, or trends.",
    requiredFields: '{ kind: "chart", title: string, subtitle?: string, chartType?: "area"|"bar"|"line", xKey: string, series: [{ key: string, label: string }], data: Array<Record<string, string|number>> }',
  },
  {
    kind: "data_table",
    purpose: "Searchable, sortable data table with CSV export for structured records, endpoints, dependencies, or audit rows.",
    requiredFields: '{ kind: "data_table", title: string, subtitle?: string, columns: [{ key: string, label: string, numeric?: boolean }], rows: Array<Record<string, string|number|boolean>> }',
  },
  {
    kind: "comparison",
    purpose: "Structured side-by-side comparison matrix for architectural tradeoffs, libraries, or before/after benchmarks.",
    requiredFields: '{ kind: "comparison", title: string, columns: string[], items: [{ criterion: string, values: string[], winner?: string }] }',
  },
  {
    kind: "qa_report",
    purpose: "Verification summary card presenting build, typecheck, test suite, and browser inspection checks.",
    requiredFields: '{ kind: "qa_report", title: string, overallStatus: "passed"|"failed"|"warning", checks: [{ label: string, status: "pass"|"fail"|"warn", detail: string }] }',
  },
  {
    kind: "artifact_bundle",
    purpose: "Clickable collection of generated or modified project files and entrypoints.",
    requiredFields: '{ kind: "artifact_bundle", title: string, summary?: string, files: [{ path: string, role: string, lines?: number }] }',
  },
  {
    kind: "env_setup",
    purpose: "Interactive workspace secret/token setup card so users can paste API keys or bot tokens (e.g. TELEGRAM_BOT_TOKEN) directly in chat and auto-restart the live preview server.",
    requiredFields: '{ kind: "env_setup", title: string, subtitle?: string, keys: [{ key: string, label: string, placeholder?: string, required?: boolean }] }',
  },
  {
    kind: "diagram",
    purpose: "Interactive vector architecture, service-topology, data-flow, or ER diagram showing how components, projects, APIs, databases, and bots connect.",
    requiredFields: '{ kind: "diagram", title: string, subtitle?: string, diagramType?: "architecture"|"flow"|"er"|"sequence", nodes: [{ id: string, label: string, sublabel?: string, group?: "frontend"|"backend"|"database"|"bot"|"worker"|"external" }], edges: [{ from: string, to: string, label?: string }] }',
  },
  {
    kind: "api_reference",
    purpose: "Interactive API contract & live endpoint tester card where users can inspect REST endpoints and fire live test requests against the running workspace preview server.",
    requiredFields: '{ kind: "api_reference", title: string, projectSlug?: string, endpoints: [{ method: "GET"|"POST"|"PUT"|"PATCH"|"DELETE", path: string, summary: string, authRequired?: boolean, sampleBody?: string }] }',
  },
] as const;

export const GenUiBlockSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("chart"),
    title: z.string().min(1),
    subtitle: z.string().optional(),
    chartType: z.enum(["area", "bar", "line"]).default("area"),
    xKey: z.string().min(1),
    series: z
      .array(
        z.object({
          key: z.string().min(1),
          label: z.string().min(1),
          color: z.string().optional(),
        }),
      )
      .min(1),
    data: z.array(z.record(z.union([z.string(), z.number()]))).min(1),
  }),
  z.object({
    kind: z.literal("data_table"),
    title: z.string().min(1),
    subtitle: z.string().optional(),
    columns: z
      .array(
        z.object({
          key: z.string().min(1),
          label: z.string().min(1),
          numeric: z.boolean().optional(),
        }),
      )
      .min(1),
    rows: z.array(z.record(z.union([z.string(), z.number(), z.boolean(), z.null()]))).min(1),
  }),
  z.object({
    kind: z.literal("comparison"),
    title: z.string().min(1),
    columns: z.array(z.string().min(1)).min(2),
    items: z
      .array(
        z.object({
          criterion: z.string().min(1),
          values: z.array(z.string()),
          winner: z.string().optional(),
        }),
      )
      .min(1),
  }),
  z.object({
    kind: z.literal("qa_report"),
    title: z.string().min(1),
    overallStatus: z.enum(["passed", "failed", "warning"]),
    checks: z
      .array(
        z.object({
          label: z.string().min(1),
          status: z.enum(["pass", "fail", "warn"]),
          detail: z.string(),
        }),
      )
      .min(1),
  }),
  z.object({
    kind: z.literal("artifact_bundle"),
    title: z.string().min(1),
    summary: z.string().optional(),
    files: z
      .array(
        z.object({
          path: z.string().min(1),
          role: z.string(),
          lines: z.number().optional(),
        }),
      )
      .min(1),
  }),
  z.object({
    kind: z.literal("env_setup"),
    title: z.string().min(1),
    subtitle: z.string().optional(),
    keys: z
      .array(
        z.object({
          key: z.string().min(1),
          label: z.string().min(1),
          placeholder: z.string().optional(),
          required: z.boolean().optional(),
        }),
      )
      .min(1),
  }),
  z.object({
    kind: z.literal("diagram"),
    title: z.string().min(1),
    subtitle: z.string().optional(),
    diagramType: z.enum(["architecture", "flow", "er", "sequence"]).default("architecture"),
    nodes: z
      .array(
        z.object({
          id: z.string().min(1),
          label: z.string().min(1),
          sublabel: z.string().optional(),
          group: z.enum(["frontend", "backend", "database", "bot", "worker", "external"]).optional(),
        }),
      )
      .min(2),
    edges: z
      .array(
        z.object({
          from: z.string().min(1),
          to: z.string().min(1),
          label: z.string().optional(),
        }),
      )
      .min(1),
  }),
  z.object({
    kind: z.literal("api_reference"),
    title: z.string().min(1),
    baseUrl: z.string().optional(),
    projectSlug: z.string().optional(),
    endpoints: z
      .array(
        z.object({
          method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
          path: z.string().min(1),
          summary: z.string().min(1),
          authRequired: z.boolean().optional(),
          sampleBody: z.string().optional(),
        }),
      )
      .min(1),
  }),
]);

export type ValidatedGenUiBlock = z.infer<typeof GenUiBlockSchema> & { id: string };

export async function discoverPlatformCapabilities(
  slug: string,
  req: Request,
  activeMode: ExecutionModeKind = "build",
): Promise<PlatformCapabilityManifest> {
  const [project, browserProbe] = await Promise.all([
    inspectWorkspaceProject(slug),
    probeBrowserDaemon(slug),
  ]);
  const modelRoute = resolveCodingModelRoute(req);
  const vaultSecrets = decryptWorkspaceSecretsMap(slug);
  const { token: rawGhToken } = resolveGitHubToken(req);
  const ghToken = vaultSecrets.GITHUB_TOKEN || vaultSecrets.GH_TOKEN || rawGhToken;
  const mcpList = listPublicMcpConnectors().filter((c) => c.enabled);
  const wsMcpCfg = readWorkspaceMcpConfig(slug);
  const wsMcpNames = Object.keys(wsMcpCfg.mcpServers).filter((k) => wsMcpCfg.mcpServers[k]?.enabled !== false);
  const totalMcpTools = mcpList.reduce((acc, c) => acc + c.tools.length, 0);

  const allModes: ExecutionModeKind[] = ["ask", "plan", "build", "debug", "review"];
  const writeModes: ExecutionModeKind[] = ["build", "debug"];
  const isReadOnlyMode = activeMode === "ask" || activeMode === "plan" || activeMode === "review";

  const capabilities: CapabilityDescriptor[] = [
    {
      id: "create_project",
      category: "workspace",
      name: "create_project",
      purpose: "Create a new isolated project directory inside this conversation workspace with its own root, package.json, terminal context, and preview port.",
      inputSignature: '{ name: string, template?: "web_app"|"api_service"|"crawler_bot", setActive?: boolean }',
      executionLocation: "workspace_fs",
      availability: isReadOnlyMode ? "unavailable" : "available",
      unavailableReason: isReadOnlyMode ? `Workspace creation is disabled in ${activeMode.toUpperCase()} mode.` : undefined,
      mutatesState: true,
      requiresApproval: "never",
      allowedModes: writeModes,
    },
    {
      id: "list_workspace_projects",
      category: "workspace",
      name: "list_workspace_projects",
      purpose: "List all isolated projects belonging to this conversation workspace, including their slugs, file counts, running preview ports, and HTTP status.",
      inputSignature: "{}",
      executionLocation: "workspace_fs",
      availability: "available",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
    },
    {
      id: "inspect_project",
      category: "code_intel",
      name: "inspect_project",
      purpose: "Inspect workspace framework, package manager, scripts, dependencies, git branch, and directory tree (optional project slug).",
      inputSignature: "{ project?: string }",
      executionLocation: "workspace_fs",
      availability: "available",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
    },
    {
      id: "list_files",
      category: "workspace",
      name: "list_files",
      purpose: "List all files in the active workspace.",
      inputSignature: '{ prefix?: string }',
      executionLocation: "workspace_fs",
      availability: "available",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
    },
    {
      id: "read_file",
      category: "workspace",
      name: "read_file",
      purpose: "Read a file with line numbers (supports optional startLine and endLine range for large files).",
      inputSignature: '{ path: string, startLine?: number, endLine?: number }',
      executionLocation: "workspace_fs",
      availability: "available",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
    },
    {
      id: "search_code",
      category: "code_intel",
      name: "search_code",
      purpose: "Fast ripgrep search across all workspace source files by pattern or identifier.",
      inputSignature: '{ query: string, glob?: string, caseSensitive?: boolean }',
      executionLocation: "workspace_fs",
      availability: "available",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
    },
    {
      id: "find_symbol",
      category: "code_intel",
      name: "find_symbol",
      purpose: "Index and locate functions, classes, components, interfaces, types, imports, and exports.",
      inputSignature: '{ query?: string, project?: string }',
      executionLocation: "workspace_fs",
      availability: "available",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
    },
    {
      id: "find_references",
      category: "code_intel",
      name: "find_references",
      purpose: "Locate all cross-file usages, definitions, imports, exports, and call sites of a symbol using TypeScript LSP + ripgrep.",
      inputSignature: '{ symbol_name?: string, file?: string, line?: number, column?: number, project?: string }',
      executionLocation: "workspace_fs",
      availability: "available",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
    },
    {
      id: "get_hover_info",
      category: "code_intel",
      name: "get_hover_info",
      purpose: "Inspect real TypeScript/JS LSP inferred type signatures, JSDoc/docstrings, and definition location at file:line:column.",
      inputSignature: '{ file: string, line: number, column?: number, symbol_name?: string, project?: string }',
      executionLocation: "workspace_fs",
      availability: "available",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
    },
    {
      id: "multi_edit_file",
      category: "workspace",
      name: "multi_edit_file",
      purpose: "Atomically apply multiple hunks with 3-tier matching (exact, line-trimmed whitespace-normalized, indentation-preserving fuzzy block) and +/-5 line diagnostic context on mismatch.",
      inputSignature: '{ path: string, edits: Array<{ old_text: string, new_text: string, expected_replacements?: number }>, project?: string }',
      executionLocation: "workspace_fs",
      availability: activeMode === "plan" || activeMode === "review" ? "unavailable" : "available",
      unavailableReason: activeMode === "plan" ? "Disabled in Plan mode until plan is approved." : undefined,
      mutatesState: true,
      requiresApproval: "never",
      allowedModes: writeModes,
      visualizableAs: "unified_diff",
    },
    {
      id: "edit_file",
      category: "workspace",
      name: "edit_file",
      purpose: "Surgically modify an existing file via exact search-and-replace hunks while preserving unrelated code.",
      inputSignature: '{ path: string, edits: Array<{ find: string, replace: string }> }',
      executionLocation: "workspace_fs",
      availability: activeMode === "plan" || activeMode === "review" ? "unavailable" : "available",
      unavailableReason: activeMode === "plan" ? "Disabled in Plan mode until plan is approved." : undefined,
      mutatesState: true,
      requiresApproval: "never",
      allowedModes: writeModes,
      visualizableAs: "unified_diff",
    },
    {
      id: "write_file",
      category: "workspace",
      name: "write_file",
      purpose: "Create a new file or replace a small file completely.",
      inputSignature: '{ path: string, content: string }',
      executionLocation: "workspace_fs",
      availability: activeMode === "plan" || activeMode === "review" ? "unavailable" : "available",
      unavailableReason: activeMode === "plan" ? "Disabled in Plan mode until plan is approved." : undefined,
      mutatesState: true,
      requiresApproval: "never",
      allowedModes: writeModes,
      visualizableAs: "unified_diff",
    },
    {
      id: "delete_file",
      category: "workspace",
      name: "delete_file",
      purpose: "Delete a file or obsolete path inside the workspace.",
      inputSignature: '{ path: string, project?: string }',
      executionLocation: "workspace_fs",
      availability: activeMode === "plan" || activeMode === "review" ? "unavailable" : "available",
      mutatesState: true,
      requiresApproval: "always_in_supervised",
      allowedModes: writeModes,
    },
    {
      id: "create_directory",
      category: "workspace",
      name: "create_directory",
      purpose: "Create a nested directory path inside the active or specified project.",
      inputSignature: '{ path: string, project?: string }',
      executionLocation: "workspace_fs",
      availability: activeMode === "plan" || activeMode === "review" ? "unavailable" : "available",
      mutatesState: true,
      requiresApproval: "never",
      allowedModes: writeModes,
    },
    {
      id: "move_file",
      category: "workspace",
      name: "move_file",
      purpose: "Rename or move a file or directory safely within a project root.",
      inputSignature: '{ from: string, to: string, project?: string }',
      executionLocation: "workspace_fs",
      availability: activeMode === "plan" || activeMode === "review" ? "unavailable" : "available",
      mutatesState: true,
      requiresApproval: "never",
      allowedModes: writeModes,
    },
    {
      id: "copy_file",
      category: "workspace",
      name: "copy_file",
      purpose: "Copy any text or binary file (images, videos, audio, PDFs, fonts) or entire folder across directories in the sandbox (or from another project in the conversation).",
      inputSignature: '{ from: string, to: string, fromProject?: string, project?: string }',
      executionLocation: "workspace_fs",
      availability: activeMode === "plan" || activeMode === "review" ? "unavailable" : "available",
      mutatesState: true,
      requiresApproval: "never",
      allowedModes: writeModes,
    },
    {
      id: "list_sandbox_assets",
      category: "workspace",
      name: "list_sandbox_assets",
      purpose: "Discover and catalog ALL files, images, videos, audio, SVGs, fonts, PDFs, and uploads across the sandbox (up to 2,000 files) with folder counts, dimensions, byte sizes, and servable URLs.",
      inputSignature: '{ folder?: string, kind?: "all"|"image"|"svg"|"video"|"audio"|"pdf"|"font"|"archive"|"data"|"code", mediaOnly?: boolean, project?: string }',
      executionLocation: "workspace_fs",
      availability: "available",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
    },
    {
      id: "query_database",
      category: "database",
      name: "query_database",
      purpose: "Execute real SQLite DDL/DML/SELECT queries against a persistent SQLite database file (default data/app.db) in the workspace and return schema + rows.",
      inputSignature: '{ sql: string, dbPath?: string, params?: Array<string|number|boolean|null>, project?: string }',
      executionLocation: "workspace_fs",
      availability: isReadOnlyMode ? "unavailable" : "available",
      unavailableReason: isReadOnlyMode ? `Database execution is disabled in ${activeMode.toUpperCase()} mode.` : undefined,
      mutatesState: true,
      requiresApproval: "never",
      allowedModes: writeModes,
      visualizableAs: "data_table",
    },
    {
      id: "web_search",
      category: "research",
      name: "web_search",
      purpose: "Search current 2026/2027 technical documentation, official API references, or live npm registry versions/deprecations with verification timestamps and URL citations.",
      inputSignature: '{ query: string, mode?: "general"|"npm"|"docs" }',
      executionLocation: "external_api",
      availability: "available",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
    },
    {
      id: "run_diagnostics",
      category: "code_intel",
      name: "run_diagnostics",
      purpose: "Run real static analyzers (TypeScript tsc --noEmit, ESLint --format json, Pyright --outputjson, plus fast node --check & JSON fallbacks) into normalized { file, line, column, severity, code, message } diagnostics.",
      inputSignature: '{ project?: string }',
      executionLocation: "workspace_shell",
      availability: "available",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
      visualizableAs: "qa_report",
    },
    {
      id: "run_tests",
      category: "terminal",
      name: "run_tests",
      purpose: "Auto-detect and execute workspace tests (Vitest, Jest, Pytest, node --test, or npm test) with structured failure parsing.",
      inputSignature: '{ command?: string }',
      executionLocation: "workspace_shell",
      availability: "available",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
      visualizableAs: "qa_report",
    },
    {
      id: "run_command",
      category: "terminal",
      name: "run_command",
      purpose: "Execute a short-lived shell command inside the isolated workspace with live streaming stdout/stderr, vault secret injection, secret redaction, and exit code.",
      inputSignature: '{ command: string, timeoutMs?: number, project?: string }',
      executionLocation: "workspace_shell",
      availability: activeMode === "ask" || activeMode === "plan" ? "unavailable" : "available",
      unavailableReason:
        activeMode === "ask" || activeMode === "plan"
          ? `Terminal execution is disabled in ${activeMode.toUpperCase()} mode.`
          : undefined,
      mutatesState: true,
      requiresApproval: "on_high_risk",
      allowedModes: ["build", "debug", "review"],
      visualizableAs: "terminal_card",
    },
    {
      id: "start_daemon",
      category: "terminal",
      name: "start_daemon",
      purpose: "Spawn a non-blocking long-running background process (worker, watcher, Redis, secondary API) with PID tracking and 1,000-line stdout/stderr ring buffer.",
      inputSignature: '{ command: string, name?: string, project?: string }',
      executionLocation: "workspace_shell",
      availability: isReadOnlyMode ? "unavailable" : "available",
      mutatesState: true,
      requiresApproval: "on_high_risk",
      allowedModes: writeModes,
      visualizableAs: "terminal_card",
    },
    {
      id: "read_daemon_logs",
      category: "terminal",
      name: "read_daemon_logs",
      purpose: "Tail stdout/stderr ring buffer (up to 1,000 lines) and inspect PID/uptime/exit status of a background daemon.",
      inputSignature: '{ daemon_id: string, tail_lines?: number, stream?: "all"|"stdout"|"stderr", project?: string }',
      executionLocation: "workspace_shell",
      availability: "available",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
    },
    {
      id: "stop_daemon",
      category: "terminal",
      name: "stop_daemon",
      purpose: "Terminate a background daemon and its child process group cleanly.",
      inputSignature: '{ daemon_id: string, project?: string }',
      executionLocation: "workspace_shell",
      availability: activeMode === "plan" ? "unavailable" : "available",
      mutatesState: true,
      requiresApproval: "never",
      allowedModes: writeModes,
    },
    {
      id: "list_daemons",
      category: "terminal",
      name: "list_daemons",
      purpose: "List all tracked background daemons in the workspace with PIDs, exit codes, and uptimes.",
      inputSignature: '{ project?: string }',
      executionLocation: "workspace_shell",
      availability: "available",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
    },
    {
      id: "manage_preview",
      category: "preview",
      name: "manage_preview",
      purpose: "Start, stop, restart, or inspect logs/readiness of a background preview dev server on an isolated port with HTTPS proxy URL.",
      inputSignature: '{ action: "start"|"stop"|"status"|"logs", command?: string }',
      executionLocation: "preview_daemon",
      availability: activeMode === "plan" ? "unavailable" : "available",
      mutatesState: true,
      requiresApproval: "never",
      allowedModes: writeModes,
      visualizableAs: "preview_card",
    },
    {
      id: "browser_navigate",
      category: "browser",
      name: "browser_navigate",
      purpose: "Open a public URL or the active workspace preview server (http://127.0.0.1:41xx) in the isolated Vinsin Cloud Browser.",
      inputSignature: '{ url: string }',
      executionLocation: "cloud_browser",
      availability: browserProbe.online ? "available" : "unavailable",
      unavailableReason: browserProbe.online ? undefined : "Cloud Browser daemon is offline.",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
      visualizableAs: "browser_card",
    },
    {
      id: "browser_inspect",
      category: "browser",
      name: "browser_inspect",
      purpose: "Read the active browser page's title, visible text excerpt, indexed interactive DOM controls [1..N] (with input values), console errors, and failed HTTP requests.",
      inputSignature: "{}",
      executionLocation: "cloud_browser",
      availability: browserProbe.online ? "available" : "unavailable",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
      visualizableAs: "browser_card",
    },
    {
      id: "browser_interact",
      category: "browser",
      name: "browser_interact",
      purpose: "Click buttons/links, fill form inputs by elementIndex [N] or CSS selector, press keys, scroll, or wait for DOM state in the live browser.",
      inputSignature: '{ action: "click"|"fill"|"select"|"press_key"|"scroll"|"wait_for", elementIndex?: number, selector?: string, value?: string, pressEnter?: boolean, deltaY?: number, project?: string }',
      executionLocation: "cloud_browser",
      availability: browserProbe.online && activeMode !== "plan" ? "available" : "unavailable",
      mutatesState: true,
      requiresApproval: "never",
      allowedModes: ["build", "debug", "review"],
      visualizableAs: "browser_card",
    },
    {
      id: "browser_screenshot",
      category: "browser",
      name: "browser_screenshot",
      purpose: "Capture a PNG screenshot of a live preview, HTML page, or any Cloud Browser tab into .gyra/screenshots/, automatically run real multimodal vision QA on the pixels (catching contrast, dark-on-dark, overlap, or layout bugs), and return DOM overflow/console diagnostics.",
      inputSignature: '{ url?: string, selector?: string, full_page?: boolean, viewport?: { width: number, height: number }, question?: string, project?: string }',
      executionLocation: "cloud_browser",
      availability: browserProbe.online ? "available" : "unavailable",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
      visualizableAs: "browser_card",
    },
    {
      id: "browser_record",
      category: "browser",
      name: "browser_record",
      purpose: "Record a real H.264 MP4 screen recording of the Cloud Browser (optionally executing clicks/scrolls/inputs while recording) into .gyra/recordings/ and visually verify the motion/transitions.",
      inputSignature: '{ url?: string, duration_sec?: number, actions?: Array<{ action: string, selector?: string, value?: string, deltaY?: number, wait_ms?: number }>, watch_after?: boolean, question?: string, project?: string }',
      executionLocation: "cloud_browser",
      availability: browserProbe.online ? "available" : "unavailable",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
      visualizableAs: "browser_card",
    },
    {
      id: "inspect_media",
      category: "workspace",
      name: "inspect_media",
      purpose: "Visually inspect ANY image in the sandbox (user-uploaded annotated screenshots with arrows/circles/labels, .gyra/screenshots/, public/ images) using live multimodal vision.",
      inputSignature: '{ path: string, question?: string, project?: string }',
      executionLocation: "workspace_fs",
      availability: "available",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
    },
    {
      id: "watch_video",
      category: "workspace",
      name: "watch_video",
      purpose: "Watch ANY video or browser screen recording in the sandbox (.mp4/.webm/.mov in uploads/ or .gyra/recordings/) by extracting chronological keyframes via FFmpeg and inspecting them with live multimodal vision.",
      inputSignature: '{ path: string, question?: string, max_frames?: number, project?: string }',
      executionLocation: "workspace_fs",
      availability: "available",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
    },
    {
      id: "crawl_url",
      category: "crawler",
      name: "crawl_url",
      purpose: "Crawl a live documentation or reference URL (respecting robots.txt & SSRF guards) and extract clean Markdown + page structure.",
      inputSignature: '{ url: string, maxPages?: number, jsRender?: boolean }',
      executionLocation: "external_api",
      availability: "available",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
      visualizableAs: "crawler_card",
    },
    {
      id: "manage_packages",
      category: "packages",
      name: "manage_packages",
      purpose: "List installed packages, search npm, or install/remove dependencies in the active workspace.",
      inputSignature: '{ action: "list"|"search"|"install"|"remove", query?: string, packages?: string[], dev?: boolean }',
      executionLocation: "workspace_shell",
      availability: activeMode === "plan" ? "unavailable" : "available",
      mutatesState: true,
      requiresApproval: "always_in_supervised",
      allowedModes: writeModes,
    },
    {
      id: "github_workflow",
      category: "git_github",
      name: "github_workflow",
      purpose: "Full local & remote Git workflow: init, status, diff, branch, commit, push, pull, clone, commit_push, and create_pr (auto-detects local Git and falls back cleanly when remote token is unset).",
      inputSignature: '{ action: "init"|"status"|"diff"|"branch"|"commit"|"push"|"pull"|"clone"|"commit_push"|"create_pr", branch?: string, message?: string, repo?: string, remoteUrl?: string, title?: string, body?: string, base?: string, pathSpec?: string, project?: string }',
      executionLocation: "workspace_shell",
      availability: "available",
      mutatesState: true,
      requiresApproval: "on_high_risk",
      allowedModes: allModes,
      visualizableAs: "pr_card",
    },
    {
      id: "git_checkpoint",
      category: "git_github",
      name: "git_checkpoint",
      purpose: "Create a lightweight hidden Git ref snapshot (refs/gyra-checkpoints/<id>) of the workspace before multi-file edits without altering HEAD.",
      inputSignature: '{ label?: string, project?: string }',
      executionLocation: "workspace_shell",
      availability: activeMode === "plan" ? "unavailable" : "available",
      mutatesState: true,
      requiresApproval: "never",
      allowedModes: writeModes,
    },
    {
      id: "rollback_checkpoint",
      category: "git_github",
      name: "rollback_checkpoint",
      purpose: "Instantly revert workspace files back to a saved git_checkpoint ID.",
      inputSignature: '{ checkpoint_id: string, project?: string }',
      executionLocation: "workspace_shell",
      availability: activeMode === "plan" ? "unavailable" : "available",
      mutatesState: true,
      requiresApproval: "never",
      allowedModes: writeModes,
    },
    {
      id: "request_env_var",
      category: "security",
      name: "request_env_var",
      purpose: "Render an interactive Secrets Vault input card asking the user to supply required API keys/tokens directly into the AES-256-GCM vault without echoing raw secrets in chat.",
      inputSignature: '{ title?: string, keys: Array<{ name: string, description: string, required?: boolean }>, project?: string }',
      executionLocation: "client_genui",
      availability: "available",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
      visualizableAs: "genui_card",
    },
    {
      id: "manage_secrets",
      category: "security",
      name: "manage_secrets",
      purpose: "List masked secret keys, store encrypted secrets, or delete keys in the AES-256-GCM workspace Secrets Vault.",
      inputSignature: '{ action: "list"|"set"|"delete", name?: string, value?: string, description?: string, project?: string }',
      executionLocation: "workspace_fs",
      availability: "available",
      mutatesState: true,
      requiresApproval: "never",
      allowedModes: allModes,
    },
    {
      id: "mcp_tools",
      category: "mcp",
      name: "mcp_tools",
      purpose: "Configure per-workspace MCP servers (.gyra/mcp.json), dynamically discover tools (stdio, sse, streamable-http), and invoke MCP tools with injected vault secrets.",
      inputSignature: '{ action: "list"|"call"|"configure"|"remove", server?: string, connector?: string, toolName?: string, arguments?: Record<string, unknown>, transport?: "stdio"|"http"|"sse", command?: string, args?: string[], env?: Record<string, string>, url?: string, project?: string }',
      executionLocation: "external_api",
      availability: "available",
      mutatesState: true,
      requiresApproval: "never",
      allowedModes: allModes,
      visualizableAs: "connector_card",
    },
    {
      id: "read_project_memory",
      category: "orchestration",
      name: "read_project_memory",
      purpose: "Read GYRA.md persistent project memory (stack conventions, architecture decisions, test commands, user rules).",
      inputSignature: '{ section?: string, project?: string }',
      executionLocation: "workspace_fs",
      availability: "available",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
    },
    {
      id: "update_project_memory",
      category: "orchestration",
      name: "update_project_memory",
      purpose: "Create or update GYRA.md persistent project memory sections so conventions and decisions persist across sessions.",
      inputSignature: '{ content: string, section?: string, mode?: "upsert_section"|"append"|"replace", project?: string }',
      executionLocation: "workspace_fs",
      availability: activeMode === "plan" ? "unavailable" : "available",
      mutatesState: true,
      requiresApproval: "never",
      allowedModes: writeModes,
    },
    {
      id: "spawn_subagent",
      category: "orchestration",
      name: "spawn_subagent",
      purpose: "Delegate an isolated bounded subtask to a specialist child agent (explore, implement, frontend, backend, test, security, or review) and receive a concise structured summary + modified file list.",
      inputSignature: '{ task: string, mode: "explore"|"implement"|"frontend"|"backend"|"test"|"security"|"review", allowed_tools?: string[], target_files?: string[], project?: string }',
      executionLocation: "workspace_shell",
      availability: "available",
      mutatesState: true,
      requiresApproval: "never",
      allowedModes: allModes,
    },
    {
      id: "spawn_parallel_subagents",
      category: "orchestration",
      name: "spawn_parallel_subagents",
      purpose: "Execute up to 3 independent specialist sub-agents in parallel (e.g. frontend + backend + security review) with disjoint write-scope conflict checking and automatic post-edit diagnostics.",
      inputSignature: '{ tasks: Array<{ id?: string, task: string, mode: "explore"|"implement"|"frontend"|"backend"|"test"|"security"|"review", target_files?: string[], allowed_tools?: string[] }>, project?: string }',
      executionLocation: "workspace_shell",
      availability: "available",
      mutatesState: true,
      requiresApproval: "never",
      allowedModes: allModes,
    },
    {
      id: "query_library_docs",
      category: "research",
      name: "query_library_docs",
      purpose: "Fetch up-to-date, version-exact framework & library documentation via Context7 automatically matched to the dependency version installed in this workspace.",
      inputSignature: '{ library: string, topic: string, tokens?: number, project?: string }',
      executionLocation: "external_api",
      availability: "available",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
    },
    {
      id: "run_security_scan",
      category: "security",
      name: "run_security_scan",
      purpose: "Run real layered security scanning (Gitleaks Git+file secret scan, Semgrep SAST if installed, npm audit, and Vinsin SAST rules) inside the workspace.",
      inputSignature: '{ project?: string }',
      executionLocation: "workspace_shell",
      availability: "available",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
    },
    {
      id: "devtools_inspect_page",
      category: "browser",
      name: "devtools_inspect_page",
      purpose: "Inspect a running workspace preview or URL via Chrome DevTools/CDP to capture console errors, failed network requests (4xx/5xx/CORS), FCP/load timing, and mobile/desktop overflow.",
      inputSignature: '{ url?: string, viewport?: { width: number, height: number }, project?: string }',
      executionLocation: "cloud_browser",
      availability: "available",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
    },
    {
      id: "playwright_verify_flow",
      category: "browser",
      name: "playwright_verify_flow",
      purpose: "Run an automated multi-step Playwright E2E user flow (click, fill, press, wait_for_text, assert_visible) against the live preview and verify zero console/network failures.",
      inputSignature: '{ url?: string, steps: Array<{ action: "click"|"fill"|"press"|"wait_for_text"|"assert_visible", selector?: string, value?: string, text?: string }>, viewport?: { width: number, height: number }, project?: string }',
      executionLocation: "cloud_browser",
      availability: "available",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
    },
    {
      id: "discover_integrations",
      category: "mcp",
      name: "discover_integrations",
      purpose: "Inspect live connection status, enabled toolsets, permissions, and available sandboxes across all 15 engineering integrations (GitHub, GitLab, Bitbucket, Context7, Playwright, Chrome DevTools, Serena, Sentry, Figma, Supabase, Neon, Vercel, Cloudflare, Linear, Security Scanners).",
      inputSignature: '{ category?: string, project?: string }',
      executionLocation: "external_api",
      availability: "available",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
    },
    {
      id: "request_integration_auth",
      category: "mcp",
      name: "request_integration_auth",
      purpose: "Prompt the user cleanly to connect a specific integration (e.g. sentry, figma, supabase, neon, linear, vercel, cloudflare, github, gitlab) ONLY when their task genuinely requires it.",
      inputSignature: '{ integrationId: string, reason: string }',
      executionLocation: "client_genui",
      availability: "available",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
    },
    {
      id: "integration_action",
      category: "mcp",
      name: "integration_action",
      purpose: "Execute a permission-checked, timeout-and-retry guarded action on a connected provider (GitHub Actions runs/logs/rerun, GitLab projects/MRs/pipelines, Bitbucket repos/PRs, Vercel projects/deployments/logs, Cloudflare Workers/Pages/KV, Sentry issues/events, Linear issues, Figma files, Supabase projects, Neon projects/branches).",
      inputSignature: '{ provider: "github"|"gitlab"|"bitbucket"|"vercel"|"cloudflare"|"sentry"|"linear"|"figma"|"supabase"|"neon", action: string, params?: Record<string, unknown>, project?: string }',
      executionLocation: "external_api",
      availability: "available",
      mutatesState: true,
      requiresApproval: "on_high_risk",
      allowedModes: allModes,
    },
    {
      id: "expose_tunnel",
      category: "deploy",
      name: "expose_tunnel",
      purpose: "Expose a local workspace port via cloudflared as a temporary public HTTPS URL for live webhook testing.",
      inputSignature: '{ port: number, action?: "start"|"stop"|"status", project?: string }',
      executionLocation: "preview_daemon",
      availability: activeMode === "plan" ? "unavailable" : "available",
      mutatesState: true,
      requiresApproval: "never",
      allowedModes: writeModes,
    },
    {
      id: "deploy_project",
      category: "deploy",
      name: "deploy_project",
      purpose: "Package and deploy the workspace to Vercel, Cloudflare Pages, or export a production-ready Dockerfile + healthcheck release bundle.",
      inputSignature: '{ provider: "vercel"|"cloudflare"|"docker_export", prod?: boolean, project?: string }',
      executionLocation: "workspace_shell",
      availability: activeMode === "plan" ? "unavailable" : "available",
      mutatesState: true,
      requiresApproval: "on_high_risk",
      allowedModes: writeModes,
    },
    {
      id: "propose_plan",
      category: "planning",
      name: "propose_plan",
      purpose: "Present an editable step-by-step implementation plan and pause for user Proceed approval before editing files.",
      inputSignature: '{ title: string, steps: Array<{ title: string, detail: string }> }',
      executionLocation: "client_genui",
      availability: "available",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
      visualizableAs: "plan_gate",
    },
    {
      id: "ask_clarification",
      category: "planning",
      name: "ask_clarification",
      purpose: "Open a flexible docked clarification panel above the prompt composer with any number of questions (1-8), single-select or multi-select choices (0-8 options), optional custom input, and custom submit label.",
      inputSignature: '{ title: string, submitLabel?: string, questions: Array<{ question: string, hint?: string, multiSelect?: boolean, allowCustom?: boolean, customPlaceholder?: string, options?: Array<{ label: string, description?: string, recommended?: boolean }> }> }',
      executionLocation: "client_genui",
      availability: "available",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
      visualizableAs: "question_dock",
    },
    {
      id: "update_task_checklist",
      category: "planning",
      name: "update_task_checklist",
      purpose: "Show a live 3-6 step execution checklist to the user during multi-step builds, marking each step pending, in_progress, done, or failed.",
      inputSignature: '{ steps: Array<{ title: string, status: "pending" | "in_progress" | "done" | "failed" }> }',
      executionLocation: "client_genui",
      availability: "available",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
      visualizableAs: "checklist",
    },
    {
      id: "publish_walkthrough",
      category: "planning",
      name: "publish_walkthrough",
      purpose: "Attach a clean collapsible Walkthrough artifact card at the end of substantial multi-file or multi-project builds summarizing what changed and what was verified.",
      inputSignature: '{ title?: string, summary: string, highlights?: string[] }',
      executionLocation: "client_genui",
      availability: "available",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
      visualizableAs: "walkthrough_card",
    },
    {
      id: "render_genui",
      category: "genui",
      name: "render_genui",
      purpose: "Render an interactive validated GenUI card (chart, data_table, comparison, qa_report, artifact_bundle, env_setup, diagram, or api_reference) when visual structure communicates better than plain prose.",
      inputSignature: "GenUiBlockSchema (chart | data_table | comparison | qa_report | artifact_bundle | env_setup | diagram | api_reference)",
      executionLocation: "client_genui",
      availability: "available",
      mutatesState: false,
      requiresApproval: "never",
      allowedModes: allModes,
      visualizableAs: "genui_card",
    },
  ];

  return {
    timestamp: new Date().toISOString(),
    project,
    model: {
      configured: Boolean(modelRoute),
      label: modelRoute?.publicModelLabel ?? "Unconfigured",
      driver: modelRoute?.driver ?? null,
      supportsVision: modelRoute?.supportsVision ?? false,
    },
    services: {
      workspaceFs: true,
      terminal: true,
      previewProxy: true,
      cloudBrowser: browserProbe,
      github: {
        connected: Boolean(ghToken),
        gitInitialized: project.git.initialized,
      },
      mcp: {
        enabledCount: mcpList.length + wsMcpNames.length,
        totalTools: totalMcpTools,
        connectors: [
          ...wsMcpNames.map((name) => ({ id: `ws-mcp-${name}`, name, toolCount: 0 })),
          ...mcpList.map((c) => ({ id: c.id, name: c.name, toolCount: c.tools.length })),
        ],
      },
    },
    capabilities,
    genUiCatalog: [...GENUI_COMPONENT_CATALOG],
  };
}

export function formatCapabilitiesForPrompt(manifest: PlatformCapabilityManifest, mode: ExecutionModeKind): string {
  const usable = manifest.capabilities.filter(
    (c) => c.availability !== "unavailable" && c.allowedModes.includes(mode),
  );
  const unavailable = manifest.capabilities.filter((c) => c.availability === "unavailable");

  const toolLines = usable.map(
    (c) =>
      `- ${c.name}(${c.inputSignature}) — ${c.purpose.split(".")[0]}${c.availability === "degraded" ? " [local-only until token connected]" : ""}`,
  );

  const offlineLines =
    unavailable.length > 0
      ? `\nUNAVAILABLE (do not call): ${unavailable.map((c) => `${c.name} (${c.unavailableReason || "disabled"})`).join("; ")}`
      : "";

  const genUiLines =
    `\nGENUI SCHEMAS (for render_genui only):\n` +
    manifest.genUiCatalog.map((g) => `- ${g.kind}: ${g.requiredFields}`).join("\n");

  return `TOOLS (${mode.toUpperCase()}):\n${toolLines.join("\n")}${offlineLines}${genUiLines}`;
}
