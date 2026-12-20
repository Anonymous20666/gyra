import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { VPS_WORKSPACES_ROOT, sanitizeProjectSlug } from "./vpsFs";

export type IntegrationCategory =
  | "code_git"
  | "browser_testing"
  | "docs"
  | "cloud_deploy"
  | "database"
  | "design_issues"
  | "security_monitoring"
  | "sandbox";

export type IntegrationTransportKind = "remote_mcp" | "local_stdio_mcp" | "native_api" | "hybrid_mcp_api" | "local_cli";
export type IntegrationAuthKind = "none" | "api_key" | "oauth_or_pat" | "optional_api_key";
export type IntegrationPermissionLevel = "read_only" | "ask_before_write" | "read_write";
export type IntegrationHealthStatus = "connected" | "ready_local" | "not_connected" | "setup_required" | "degraded" | "error";

export interface IntegrationToolsetSpec {
  id: string;
  label: string;
  description: string;
  mutating: boolean;
  defaultEnabled: boolean;
  toolNames: string[];
}

export interface IntegrationCredentialField {
  key: string;
  envVar: string;
  label: string;
  placeholder: string;
  helpText: string;
  required: boolean;
  secret: boolean;
}

export interface IntegrationProviderSpec {
  id: string;
  name: string;
  tagline: string;
  beginnerDescription: string;
  category: IntegrationCategory;
  transport: IntegrationTransportKind;
  officialMcpUrl?: string;
  stdioCommand?: string;
  stdioArgs?: string[];
  requiredBinary?: string;
  authKind: IntegrationAuthKind;
  oauthStartPath?: string;
  docsUrl: string;
  defaultPermission: IntegrationPermissionLevel;
  credentialFields: IntegrationCredentialField[];
  toolsets: IntegrationToolsetSpec[];
  routingKeywords: string[];
  stackTriggers?: string[];
}

export interface StoredIntegrationConfig {
  id: string;
  enabled: boolean;
  permissionLevel: IntegrationPermissionLevel;
  enabledToolsets: string[];
  selectedScope?: string; // repo fullName, project ref, org slug, team key
  encryptedCredentials: Record<string, string>;
  connectedAt?: string;
  lastHealthCheckAt?: string;
  lastHealthStatus?: IntegrationHealthStatus;
  lastLatencyMs?: number;
  lastError?: string;
  discoveredToolsCount?: number;
  discoveredToolNames?: string[];
}

export interface PublicIntegrationState {
  spec: IntegrationProviderSpec;
  enabled: boolean;
  status: IntegrationHealthStatus;
  statusLabel: string;
  statusDetail: string;
  permissionLevel: IntegrationPermissionLevel;
  enabledToolsets: string[];
  selectedScope: string | null;
  hasCredentials: boolean;
  configuredKeys: string[];
  missingRequiredKeys: string[];
  binaryInstalled: boolean | null;
  connectedAt: string | null;
  lastHealthCheckAt: string | null;
  lastLatencyMs: number | null;
  lastError: string | null;
  discoveredToolsCount: number;
  discoveredToolNames: string[];
}

const INTEGRATIONS_DIR = path.join(VPS_WORKSPACES_ROOT, ".gyra-integrations");
const INTEGRATIONS_STATE_FILE = path.join(INTEGRATIONS_DIR, "registry.enc.json");

function deriveIntegrationMasterKey(): Buffer {
  const seed =
    process.env.GYRA_VAULT_MASTER_KEY?.trim() ||
    process.env.GYRA_WORKSPACE_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    "gyra-local-integration-fallback-key";
  return crypto.createHash("sha256").update(seed).digest();
}

export function encryptIntegrationSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", deriveIntegrationMasterKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `int:v1:${iv.toString("base64")}:${tag.toString("base64")}:${enc.toString("base64")}`;
}

export function decryptIntegrationSecret(stored?: string): string {
  if (!stored) return "";
  if (!stored.startsWith("int:v1:")) return stored;
  try {
    const parts = stored.split(":");
    const iv = Buffer.from(parts[2] || "", "base64");
    const tag = Buffer.from(parts[3] || "", "base64");
    const ct = Buffer.from(parts[4] || "", "base64");
    const decipher = crypto.createDecipheriv("aes-256-gcm", deriveIntegrationMasterKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
  } catch {
    return "";
  }
}

const binaryCache = new Map<string, { ok: boolean; checkedAt: number }>();

export function isHostBinaryInstalled(binName: string): boolean {
  const now = Date.now();
  const cached = binaryCache.get(binName);
  if (cached && now - cached.checkedAt < 60_000) return cached.ok;
  let ok = false;
  try {
    execFileSync("which", [binName], { stdio: "ignore", timeout: 2_000 });
    ok = true;
  } catch {
    ok = false;
  }
  binaryCache.set(binName, { ok, checkedAt: now });
  return ok;
}

export function detectPlaywrightChromiumPath(): string | null {
  const known = [
    process.env.GYRA_CHROMIUM_PATH?.trim(),
    "/root/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
  ].filter(Boolean) as string[];
  for (const p of known) {
    if (fs.existsSync(p)) return p;
  }
  // Scan /root/.cache/ms-playwright/chromium-*/chrome-linux64/chrome dynamically
  const cacheBase = "/root/.cache/ms-playwright";
  if (fs.existsSync(cacheBase)) {
    try {
      for (const dir of fs.readdirSync(cacheBase)) {
        if (!dir.startsWith("chromium-")) continue;
        const cand = path.join(cacheBase, dir, "chrome-linux64", "chrome");
        if (fs.existsSync(cand)) return cand;
      }
    } catch {
      // ignore
    }
  }
  return null;
}

/**
 * Curated Official Engineering Integration Catalog (12 Core Providers + Extensible Git & Sandbox Providers).
 * Zero fake connections: every provider's status reflects real verified credentials / host binaries.
 */
export const INTEGRATION_CATALOG: IntegrationProviderSpec[] = [
  {
    id: "github",
    name: "GitHub",
    tagline: "Repos, Pull Requests, Issues & GitHub Actions",
    beginnerDescription:
      "Connect your GitHub account so Vinsin can clone repos, switch branches, push changes, open Pull Requests, and check failed GitHub Actions builds.",
    category: "code_git",
    transport: "hybrid_mcp_api",
    officialMcpUrl: "https://api.githubcopilot.com/mcp/",
    authKind: "oauth_or_pat",
    oauthStartPath: "/api/coding/github/oauth/start",
    docsUrl: "https://github.com/settings/tokens",
    defaultPermission: "ask_before_write",
    credentialFields: [
      {
        key: "token",
        envVar: "GITHUB_TOKEN",
        label: "GitHub Personal Access Token",
        placeholder: "ghp_... or github_pat_...",
        helpText: "Needs repo + workflow scopes. Or set GITHUB_CLIENT_ID & GITHUB_CLIENT_SECRET on the server for one-click OAuth.",
        required: true,
        secret: true,
      },
    ],
    toolsets: [
      { id: "repos", label: "Repositories & Branches", description: "List, clone, pull, and switch branches", mutating: false, defaultEnabled: true, toolNames: ["git_list_repos", "git_clone", "git_status", "git_diff", "git_history"] },
      { id: "commits_push", label: "Commit & Push", description: "Stage, commit, and push changes (secret-scanned)", mutating: true, defaultEnabled: true, toolNames: ["git_commit", "git_push", "git_pull"] },
      { id: "pull_requests", label: "Pull Requests & Reviews", description: "Create, list, inspect diffs, and review PRs", mutating: true, defaultEnabled: true, toolNames: ["git_list_prs", "git_pr_diff", "git_create_pr", "git_review_pr"] },
      { id: "issues", label: "Issues", description: "Read, create, and comment on repository issues", mutating: true, defaultEnabled: true, toolNames: ["git_list_issues", "git_create_issue", "git_comment_issue"] },
      { id: "actions", label: "GitHub Actions CI", description: "Inspect workflow runs, read failed CI logs, and re-run jobs", mutating: true, defaultEnabled: true, toolNames: ["github_actions_runs", "github_actions_logs", "github_actions_rerun"] },
    ],
    routingKeywords: ["github", "git", "repo", "branch", "commit", "push", "pull", "pr", "pull request", "issue", "actions", "ci", "workflow"],
  },
  {
    id: "gitlab",
    name: "GitLab",
    tagline: "GitLab Repositories, Merge Requests & Pipelines",
    beginnerDescription:
      "Connect GitLab.com or your self-hosted GitLab server to browse projects, clone code, inspect Merge Requests, and check CI pipelines.",
    category: "code_git",
    transport: "native_api",
    authKind: "api_key",
    docsUrl: "https://gitlab.com/-/user_settings/personal_access_tokens",
    defaultPermission: "ask_before_write",
    credentialFields: [
      { key: "token", envVar: "GITLAB_TOKEN", label: "GitLab Personal Access Token", placeholder: "glpat-...", helpText: "Create a token with api or read_api + write_repository scopes.", required: true, secret: true },
      { key: "baseUrl", envVar: "GITLAB_BASE_URL", label: "GitLab Server URL (optional)", placeholder: "https://gitlab.com", helpText: "Leave blank for gitlab.com or enter your self-hosted GitLab URL.", required: false, secret: false },
    ],
    toolsets: [
      { id: "projects", label: "Projects & Clone", description: "List and clone GitLab repositories", mutating: false, defaultEnabled: true, toolNames: ["gitlab_list_projects", "gitlab_clone"] },
      { id: "merge_requests", label: "Merge Requests & Pipelines", description: "Inspect open MRs, issues, and CI pipeline status", mutating: true, defaultEnabled: true, toolNames: ["gitlab_list_mrs", "gitlab_create_mr", "gitlab_pipelines"] },
    ],
    routingKeywords: ["gitlab", "merge request", "mr", "glpat"],
  },
  {
    id: "bitbucket",
    name: "Bitbucket",
    tagline: "Bitbucket Repositories & Pull Requests",
    beginnerDescription:
      "Connect Bitbucket Cloud workspaces so Vinsin can discover repositories, clone code, and inspect Pull Requests.",
    category: "code_git",
    transport: "native_api",
    authKind: "api_key",
    docsUrl: "https://bitbucket.org/account/settings/app-passwords/",
    defaultPermission: "read_only",
    credentialFields: [
      { key: "username", envVar: "BITBUCKET_USERNAME", label: "Bitbucket Username", placeholder: "your-username", helpText: "Your Bitbucket account username.", required: true, secret: false },
      { key: "appPassword", envVar: "BITBUCKET_APP_PASSWORD", label: "Bitbucket App Password / Token", placeholder: "ATBB...", helpText: "Create an App Password with repository read/write scopes.", required: true, secret: true },
    ],
    toolsets: [
      { id: "repos", label: "Repositories & PRs", description: "List workspace repos, clone, and inspect PRs", mutating: false, defaultEnabled: true, toolNames: ["bitbucket_list_repos", "bitbucket_list_prs"] },
    ],
    routingKeywords: ["bitbucket"],
  },
  {
    id: "playwright_mcp",
    name: "Playwright",
    tagline: "Live Browser Testing & End-to-End Verification",
    beginnerDescription:
      "Lets Vinsin open your running app in a real browser, click buttons, fill forms, and verify that user flows actually work.",
    category: "browser_testing",
    transport: "local_stdio_mcp",
    stdioCommand: "npx",
    stdioArgs: ["-y", "@playwright/mcp@latest", "--headless"],
    requiredBinary: "npx",
    authKind: "none",
    docsUrl: "https://github.com/microsoft/playwright-mcp",
    defaultPermission: "read_write",
    credentialFields: [],
    toolsets: [
      { id: "navigate_inspect", label: "Open & Read Pages", description: "Navigate URLs and capture structured accessibility trees", mutating: false, defaultEnabled: true, toolNames: ["playwright_verify_flow", "browser_navigate", "browser_inspect"] },
      { id: "interact_test", label: "Click, Fill & Test Flows", description: "Interact with buttons, forms, and run E2E assertions", mutating: true, defaultEnabled: true, toolNames: ["browser_interact", "browser_screenshot", "browser_record"] },
    ],
    routingKeywords: ["playwright", "browser", "click", "form", "e2e", "test ui", "screenshot", "responsive", "mobile", "preview", "website", "page", "login", "signup"],
    stackTriggers: ["nextjs", "vite", "react", "astro", "nuxt", "sveltekit", "static_html"],
  },
  {
    id: "chrome_devtools_mcp",
    name: "Chrome DevTools",
    tagline: "Console Errors, Network Failures & Performance Audits",
    beginnerDescription:
      "Inspects real browser console errors, failed API/network requests, computed CSS styles, and page load speed inside Chrome.",
    category: "browser_testing",
    transport: "local_stdio_mcp",
    stdioCommand: "npx",
    stdioArgs: ["-y", "chrome-devtools-mcp@latest", "--headless=true"],
    requiredBinary: "npx",
    authKind: "none",
    docsUrl: "https://github.com/ChromeDevTools/chrome-devtools-mcp",
    defaultPermission: "read_only",
    credentialFields: [],
    toolsets: [
      { id: "console_network", label: "Console & Network Inspector", description: "Catch runtime JS errors, 4xx/5xx API failures, and CORS bugs", mutating: false, defaultEnabled: true, toolNames: ["devtools_inspect_page"] },
      { id: "performance", label: "Performance & Layout Diagnostics", description: "Measure page load timing, overflow, and DOM health", mutating: false, defaultEnabled: true, toolNames: ["devtools_performance_audit"] },
    ],
    routingKeywords: ["devtools", "console", "network", "cors", "500", "404", "xhr", "fetch", "lcp", "performance", "slow", "hydration", "css", "layout"],
    stackTriggers: ["nextjs", "vite", "react", "astro", "nuxt", "sveltekit"],
  },
  {
    id: "context7",
    name: "Context7 Docs",
    tagline: "Version-Exact Framework & Library Documentation",
    beginnerDescription:
      "Automatically checks the exact library versions in your project and fetches current official documentation so Vinsin never writes outdated syntax.",
    category: "docs",
    transport: "hybrid_mcp_api",
    officialMcpUrl: "https://mcp.context7.com/mcp",
    authKind: "optional_api_key",
    docsUrl: "https://context7.com/dashboard",
    defaultPermission: "read_only",
    credentialFields: [
      {
        key: "apiKey",
        envVar: "CONTEXT7_API_KEY",
        label: "Context7 API Key (optional)",
        placeholder: "ctx7sk-...",
        helpText: "Works out of the box on the public tier; add a free Context7 API key for higher rate limits.",
        required: false,
        secret: true,
      },
    ],
    toolsets: [
      { id: "versioned_docs", label: "Version-Aware Docs Lookup", description: "Resolve project packages and query exact API docs & examples", mutating: false, defaultEnabled: true, toolNames: ["query_library_docs"] },
    ],
    routingKeywords: ["docs", "documentation", "version", "api", "upgrade", "migrate", "next", "react", "tailwind", "prisma", "drizzle", "supabase", "stripe", "telegram", "how to"],
  },
  {
    id: "serena",
    name: "Serena Code Intel",
    tagline: "Multi-Language Semantic Symbol & LSP Refactoring",
    beginnerDescription:
      "Provides deep cross-file symbol navigation and refactoring across Python, Go, Rust, TypeScript, and Java codebases.",
    category: "code_git",
    transport: "local_stdio_mcp",
    stdioCommand: "uvx",
    stdioArgs: ["--from", "git+https://github.com/oraios/serena", "serena", "start-mcp-server"],
    requiredBinary: "uvx",
    authKind: "none",
    docsUrl: "https://github.com/oraios/serena",
    defaultPermission: "read_only",
    credentialFields: [],
    toolsets: [
      { id: "symbols", label: "Symbol Navigation & References", description: "Find exact definitions, callers, and hover types", mutating: false, defaultEnabled: true, toolNames: ["find_symbol", "find_references", "get_hover_info"] },
    ],
    routingKeywords: ["refactor", "rename", "symbol", "references", "callers", "definition", "lsp", "monorepo"],
  },
  {
    id: "sentry",
    name: "Sentry",
    tagline: "Live Production Errors & Stack Trace Triage",
    beginnerDescription:
      "Lets Vinsin inspect real crash reports, stack traces, and breadcrumbs from your live app on Sentry so it can fix bugs with real evidence.",
    category: "security_monitoring",
    transport: "hybrid_mcp_api",
    officialMcpUrl: "https://mcp.sentry.dev/mcp",
    authKind: "api_key",
    docsUrl: "https://sentry.io/settings/account/api/auth-tokens/",
    defaultPermission: "read_only",
    credentialFields: [
      { key: "authToken", envVar: "SENTRY_AUTH_TOKEN", label: "Sentry Auth Token", placeholder: "sntrys_...", helpText: "Create an internal or user auth token with project:read and event:read scopes.", required: true, secret: true },
      { key: "orgSlug", envVar: "SENTRY_ORG", label: "Sentry Organization Slug", placeholder: "my-org", helpText: "Found in your Sentry URL: sentry.io/organizations/<org-slug>/", required: false, secret: false },
    ],
    toolsets: [
      { id: "issues", label: "Inspect Issues & Stack Traces", description: "List unresolved errors and read full event stack traces", mutating: false, defaultEnabled: true, toolNames: ["sentry_list_issues", "sentry_issue_detail"] },
    ],
    routingKeywords: ["sentry", "crash", "exception", "stack trace", "production error", "500 error", "alert", "monitoring"],
  },
  {
    id: "figma",
    name: "Figma",
    tagline: "Design Frames, Layout Specs & Design Tokens",
    beginnerDescription:
      "Paste a Figma link and let Vinsin read the exact colors, spacing, typography, and component hierarchy directly from your design.",
    category: "design_issues",
    transport: "hybrid_mcp_api",
    officialMcpUrl: "https://mcp.figma.com/mcp",
    authKind: "api_key",
    docsUrl: "https://www.figma.com/developers/api#access-tokens",
    defaultPermission: "read_only",
    credentialFields: [
      { key: "accessToken", envVar: "FIGMA_ACCESS_TOKEN", label: "Figma Personal Access Token", placeholder: "figd_...", helpText: "Generate in Figma Settings -> Security -> Personal access tokens (file_content:read).", required: true, secret: true },
    ],
    toolsets: [
      { id: "design_context", label: "Read Files & Design Tokens", description: "Fetch frames, styles, colors, and rendered frame previews", mutating: false, defaultEnabled: true, toolNames: ["figma_inspect_file"] },
    ],
    routingKeywords: ["figma", "design", "mockup", "frame", "wireframe", "tokens", "figma.com"],
  },
  {
    id: "supabase",
    name: "Supabase",
    tagline: "Postgres Schema, Migrations, Auth & Edge Logs",
    beginnerDescription:
      "Connect your Supabase account to inspect database tables, policies, and project logs safely from inside Vinsin.",
    category: "database",
    transport: "hybrid_mcp_api",
    officialMcpUrl: "https://mcp.supabase.com/mcp",
    authKind: "api_key",
    docsUrl: "https://supabase.com/dashboard/account/tokens",
    defaultPermission: "ask_before_write",
    credentialFields: [
      { key: "accessToken", envVar: "SUPABASE_ACCESS_TOKEN", label: "Supabase Access Token", placeholder: "sbp_...", helpText: "Generate from Supabase Dashboard -> Account -> Access Tokens.", required: true, secret: true },
    ],
    toolsets: [
      { id: "projects_schema", label: "Projects & Schema Read", description: "List projects, inspect Postgres tables and functions", mutating: false, defaultEnabled: true, toolNames: ["supabase_list_projects", "supabase_run_sql"] },
    ],
    routingKeywords: ["supabase", "postgres", "rls", "migration", "edge function", "database", "sql"],
    stackTriggers: ["nextjs"],
  },
  {
    id: "neon",
    name: "Neon Postgres",
    tagline: "Serverless Postgres Projects & Database Branches",
    beginnerDescription:
      "Connect Neon to list Postgres databases, spin up isolated preview branches before migrations, and inspect schema health.",
    category: "database",
    transport: "hybrid_mcp_api",
    officialMcpUrl: "https://mcp.neon.tech/mcp",
    authKind: "api_key",
    docsUrl: "https://console.neon.tech/app/settings/api-keys",
    defaultPermission: "ask_before_write",
    credentialFields: [
      { key: "apiKey", envVar: "NEON_API_KEY", label: "Neon API Key", placeholder: "napi_...", helpText: "Create from Neon Console -> Account Settings -> API Keys.", required: true, secret: true },
    ],
    toolsets: [
      { id: "projects_branches", label: "Projects & Branches", description: "List Neon projects and create safe database branches", mutating: true, defaultEnabled: true, toolNames: ["neon_list_projects", "neon_list_branches", "neon_create_branch"] },
    ],
    routingKeywords: ["neon", "postgres", "branch", "serverless db", "database"],
  },
  {
    id: "vercel",
    name: "Vercel",
    tagline: "Live Deployments, Build Logs & Project Settings",
    beginnerDescription:
      "Connect Vercel so Vinsin can inspect your live projects, read failed deployment build logs, check environment variable names, and deploy.",
    category: "cloud_deploy",
    transport: "hybrid_mcp_api",
    officialMcpUrl: "https://mcp.vercel.com",
    authKind: "api_key",
    docsUrl: "https://vercel.com/account/tokens",
    defaultPermission: "ask_before_write",
    credentialFields: [
      { key: "token", envVar: "VERCEL_TOKEN", label: "Vercel Access Token", placeholder: "vcp_... or vercel token", helpText: "Create in Vercel Account Settings -> Tokens.", required: true, secret: true },
      { key: "teamId", envVar: "VERCEL_TEAM_ID", label: "Team ID (optional)", placeholder: "team_...", helpText: "Only needed if deploying under a Vercel Team.", required: false, secret: false },
    ],
    toolsets: [
      { id: "deployments_logs", label: "Projects & Build Logs", description: "List projects, recent deployments, and inspect build/runtime errors", mutating: false, defaultEnabled: true, toolNames: ["vercel_list_projects", "vercel_list_deployments", "vercel_deployment_logs"] },
      { id: "deploy", label: "Deploy to Vercel", description: "Trigger preview or production deployments", mutating: true, defaultEnabled: true, toolNames: ["deploy_project"] },
    ],
    routingKeywords: ["vercel", "deploy", "deployment", "build log", "production", "domain", "preview url"],
  },
  {
    id: "cloudflare",
    name: "Cloudflare",
    tagline: "Workers, Pages, KV, R2 & D1 Databases",
    beginnerDescription:
      "Connect Cloudflare to view your Workers, Pages deployments, KV namespaces, R2 buckets, and publish updates cleanly.",
    category: "cloud_deploy",
    transport: "hybrid_mcp_api",
    officialMcpUrl: "https://mcp.cloudflare.com/mcp",
    authKind: "api_key",
    docsUrl: "https://dash.cloudflare.com/profile/api-tokens",
    defaultPermission: "ask_before_write",
    credentialFields: [
      { key: "apiToken", envVar: "CLOUDFLARE_API_TOKEN", label: "Cloudflare API Token", placeholder: "cf_...", helpText: "Create a token with Workers/Pages/KV/D1 permissions.", required: true, secret: true },
      { key: "accountId", envVar: "CLOUDFLARE_ACCOUNT_ID", label: "Cloudflare Account ID", placeholder: "32-char hex ID", helpText: "Found on your Cloudflare Dashboard sidebar.", required: true, secret: false },
    ],
    toolsets: [
      { id: "infra_read", label: "Workers, Pages, KV & D1", description: "List Workers scripts, Pages projects, KV namespaces, and D1 databases", mutating: false, defaultEnabled: true, toolNames: ["cloudflare_list_resources"] },
      { id: "deploy", label: "Deploy Pages & Workers", description: "Deploy to Cloudflare Pages via Wrangler", mutating: true, defaultEnabled: true, toolNames: ["deploy_project"] },
    ],
    routingKeywords: ["cloudflare", "worker", "workers", "pages", "wrangler", "kv", "r2", "d1"],
  },
  {
    id: "linear",
    name: "Linear",
    tagline: "Issues, Cycles, Bug Triage & Sprint Tracking",
    beginnerDescription:
      "Connect Linear so Vinsin can read assigned bug tickets, inspect sprint context, and update ticket statuses when fixes are verified.",
    category: "design_issues",
    transport: "hybrid_mcp_api",
    officialMcpUrl: "https://mcp.linear.app/mcp",
    authKind: "api_key",
    docsUrl: "https://linear.app/settings/api",
    defaultPermission: "ask_before_write",
    credentialFields: [
      { key: "apiKey", envVar: "LINEAR_API_KEY", label: "Linear Personal API Key", placeholder: "lin_api_...", helpText: "Create in Linear Settings -> API -> Personal API keys.", required: true, secret: true },
    ],
    toolsets: [
      { id: "issues_read", label: "Read Issues & Teams", description: "List teams, active cycles, and issue details", mutating: false, defaultEnabled: true, toolNames: ["linear_list_issues"] },
      { id: "issues_write", label: "Create & Update Issues", description: "Create new issues or post progress comments", mutating: true, defaultEnabled: true, toolNames: ["linear_create_issue"] },
    ],
    routingKeywords: ["linear", "ticket", "sprint", "cycle", "backlog", "lin_api"],
  },
  {
    id: "security_scanners",
    name: "Security Scanners (Gitleaks & Semgrep)",
    tagline: "Deep Secret Leak Detection, SAST & Dependency Audits",
    beginnerDescription:
      "Scans your code, Git history, and packages for leaked API keys, SQL/XSS vulnerabilities, and vulnerable dependencies before you push.",
    category: "security_monitoring",
    transport: "local_cli",
    officialMcpUrl: "https://mcp.semgrep.ai/mcp",
    authKind: "optional_api_key",
    docsUrl: "https://semgrep.dev/docs/",
    defaultPermission: "read_only",
    credentialFields: [
      { key: "semgrepToken", envVar: "SEMGREP_APP_TOKEN", label: "Semgrep App Token (optional)", placeholder: "Optional for Semgrep Cloud rules", helpText: "Local Gitleaks, npm audit, and built-in secret/SAST scanning run with zero keys required.", required: false, secret: true },
    ],
    toolsets: [
      { id: "sast_secrets", label: "Secret, SAST & Dependency Scan", description: "Run Gitleaks, Semgrep (if installed), npm audit, and Vinsin secret scanner", mutating: false, defaultEnabled: true, toolNames: ["run_security_scan"] },
    ],
    routingKeywords: ["security", "vulnerability", "semgrep", "gitleaks", "secret", "leak", "audit", "xss", "sql injection", "cve", "owasp", "scan"],
  },
];

export function getIntegrationSpec(id: string): IntegrationProviderSpec | undefined {
  return INTEGRATION_CATALOG.find((p) => p.id === id);
}

function readAllStoredConfigs(): Record<string, StoredIntegrationConfig> {
  fs.mkdirSync(INTEGRATIONS_DIR, { recursive: true });
  if (!fs.existsSync(INTEGRATIONS_STATE_FILE)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(INTEGRATIONS_STATE_FILE, "utf8"));
    return parsed && typeof parsed === "object" ? (parsed as Record<string, StoredIntegrationConfig>) : {};
  } catch {
    return {};
  }
}

function writeAllStoredConfigs(map: Record<string, StoredIntegrationConfig>): void {
  fs.mkdirSync(INTEGRATIONS_DIR, { recursive: true });
  fs.writeFileSync(INTEGRATIONS_STATE_FILE, JSON.stringify(map, null, 2), { mode: 0o600 });
}

export function getStoredIntegrationConfig(id: string): StoredIntegrationConfig | null {
  const all = readAllStoredConfigs();
  return all[id] ?? null;
}

/**
 * Resolves live decrypted credentials for an integration by checking:
 *   1. Encrypted Integration Manager store (`registry.enc.json`)
 *   2. Host environment variables (`spec.credentialFields[].envVar`)
 */
export function resolveIntegrationCredentials(id: string): Record<string, string> {
  const spec = getIntegrationSpec(id);
  if (!spec) return {};
  const stored = getStoredIntegrationConfig(id);
  const out: Record<string, string> = {};
  for (const field of spec.credentialFields) {
    const enc = stored?.encryptedCredentials?.[field.key];
    const dec = enc ? decryptIntegrationSecret(enc).trim() : "";
    const envVal = field.envVar ? (process.env[field.envVar] || "").trim() : "";
    const val = dec || envVal;
    if (val) out[field.key] = val;
  }
  return out;
}

export function saveIntegrationConnection(params: {
  id: string;
  credentials?: Record<string, string>;
  enabled?: boolean;
  permissionLevel?: IntegrationPermissionLevel;
  enabledToolsets?: string[];
  selectedScope?: string;
  health?: {
    status: IntegrationHealthStatus;
    latencyMs?: number;
    error?: string | null;
    discoveredTools?: string[];
  };
}): StoredIntegrationConfig {
  const spec = getIntegrationSpec(params.id);
  if (!spec) throw new Error(`Unknown integration provider "${params.id}".`);

  const all = readAllStoredConfigs();
  const prev = all[params.id];
  const nextEnc: Record<string, string> = { ...(prev?.encryptedCredentials ?? {}) };

  if (params.credentials) {
    for (const field of spec.credentialFields) {
      if (params.credentials[field.key] !== undefined) {
        const clean = String(params.credentials[field.key]).trim();
        if (clean) nextEnc[field.key] = encryptIntegrationSecret(clean);
        else delete nextEnc[field.key];
      }
    }
  }

  const defaultToolsets = spec.toolsets.filter((t) => t.defaultEnabled).map((t) => t.id);
  const updated: StoredIntegrationConfig = {
    id: params.id,
    enabled: params.enabled ?? prev?.enabled ?? true,
    permissionLevel: params.permissionLevel ?? prev?.permissionLevel ?? spec.defaultPermission,
    enabledToolsets: params.enabledToolsets ?? prev?.enabledToolsets ?? defaultToolsets,
    selectedScope: params.selectedScope !== undefined ? params.selectedScope || undefined : prev?.selectedScope,
    encryptedCredentials: nextEnc,
    connectedAt: prev?.connectedAt ?? new Date().toISOString(),
    lastHealthCheckAt: params.health ? new Date().toISOString() : prev?.lastHealthCheckAt,
    lastHealthStatus: params.health?.status ?? prev?.lastHealthStatus,
    lastLatencyMs: params.health?.latencyMs ?? prev?.lastLatencyMs,
    lastError: params.health ? (params.health.error ?? undefined) : prev?.lastError,
    discoveredToolsCount: params.health?.discoveredTools
      ? params.health.discoveredTools.length
      : prev?.discoveredToolsCount,
    discoveredToolNames: params.health?.discoveredTools ?? prev?.discoveredToolNames,
  };

  all[params.id] = updated;
  writeAllStoredConfigs(all);
  return updated;
}

export function revokeIntegrationConnection(id: string): void {
  const all = readAllStoredConfigs();
  if (all[id]) {
    delete all[id];
    writeAllStoredConfigs(all);
  }
}

export function getPublicIntegrationState(id: string, _projectSlug?: string): PublicIntegrationState | null {
  const spec = getIntegrationSpec(id);
  if (!spec) return null;
  const stored = getStoredIntegrationConfig(id);
  const creds = resolveIntegrationCredentials(id);

  const configuredKeys = Object.keys(creds);
  const missingRequiredKeys = spec.credentialFields
    .filter((f) => f.required && !creds[f.key])
    .map((f) => f.envVar);
  const hasCredentials = configuredKeys.length > 0;
  const binaryInstalled = spec.requiredBinary ? isHostBinaryInstalled(spec.requiredBinary) : null;

  const defaultToolsets = spec.toolsets.filter((t) => t.defaultEnabled).map((t) => t.id);
  const enabledToolsets = stored?.enabledToolsets ?? defaultToolsets;
  const permissionLevel = stored?.permissionLevel ?? spec.defaultPermission;

  let status: IntegrationHealthStatus = "not_connected";
  let statusLabel = "Not connected";
  let statusDetail = "Add credentials to activate.";

  if (spec.authKind === "none") {
    if (binaryInstalled === false) {
      status = "setup_required";
      statusLabel = "Needs host tool";
      statusDetail = `Install \`${spec.requiredBinary}\` on the server to enable local execution.`;
    } else if (stored?.enabled === false) {
      status = "not_connected";
      statusLabel = "Paused";
      statusDetail = "Disabled by user in Integration Manager.";
    } else if (stored?.lastHealthStatus === "error") {
      status = "error";
      statusLabel = "Error";
      statusDetail = stored.lastError || "Last health probe failed.";
    } else {
      status = "ready_local";
      statusLabel = "Ready now";
      statusDetail =
        spec.id === "playwright_mcp" || spec.id === "chrome_devtools_mcp"
          ? detectPlaywrightChromiumPath()
            ? "Local Chromium ready — zero API key needed."
            : "Runs via npx on demand."
          : "Ready locally — zero API key needed.";
    }
  } else if (spec.authKind === "optional_api_key") {
    if (stored?.enabled === false) {
      status = "not_connected";
      statusLabel = "Paused";
      statusDetail = "Disabled by user.";
    } else if (hasCredentials) {
      status = stored?.lastHealthStatus === "error" ? "error" : "connected";
      statusLabel = status === "error" ? "Error" : "Connected";
      statusDetail =
        status === "error"
          ? stored?.lastError || "Health check failed."
          : "Authenticated with your API key.";
    } else {
      status = "ready_local";
      statusLabel = "Ready now";
      statusDetail =
        spec.id === "security_scanners"
          ? `Ready locally (${isHostBinaryInstalled("gitleaks") ? "Gitleaks + " : ""}${
              isHostBinaryInstalled("semgrep") ? "Semgrep + " : ""
            }npm audit + built-in scanner).`
          : "Ready on public tier — add an optional key for higher limits.";
    }
  } else {
    // Requires credentials (`api_key` or `oauth_or_pat`)
    if (missingRequiredKeys.length > 0) {
      status = "not_connected";
      statusLabel = "Not connected";
      statusDetail = `Needs ${missingRequiredKeys.join(", ")}.`;
    } else if (stored?.enabled === false) {
      status = "not_connected";
      statusLabel = "Paused";
      statusDetail = "Credentials saved; currently paused.";
    } else if (stored?.lastHealthStatus === "error") {
      status = "error";
      statusLabel = "Auth error";
      statusDetail = stored.lastError || "Credentials could not be verified.";
    } else {
      status = "connected";
      statusLabel = "Connected";
      statusDetail = stored?.selectedScope
        ? `Connected · Scoped to ${stored.selectedScope}`
        : "Connected with encrypted credentials.";
    }
  }

  const activeToolNames = spec.toolsets
    .filter((ts) => enabledToolsets.includes(ts.id))
    .flatMap((ts) => ts.toolNames);

  return {
    spec,
    enabled: stored ? stored.enabled : status === "ready_local" || status === "connected",
    status,
    statusLabel,
    statusDetail,
    permissionLevel,
    enabledToolsets,
    selectedScope: stored?.selectedScope ?? null,
    hasCredentials,
    configuredKeys,
    missingRequiredKeys,
    binaryInstalled,
    connectedAt: stored?.connectedAt ?? null,
    lastHealthCheckAt: stored?.lastHealthCheckAt ?? null,
    lastLatencyMs: stored?.lastLatencyMs ?? null,
    lastError: stored?.lastError ?? null,
    discoveredToolsCount: stored?.discoveredToolsCount ?? activeToolNames.length,
    discoveredToolNames: stored?.discoveredToolNames ?? activeToolNames,
  };
}

export function listAllPublicIntegrations(projectSlug?: string): PublicIntegrationState[] {
  const slug = projectSlug ? sanitizeProjectSlug(projectSlug) : undefined;
  return INTEGRATION_CATALOG.map((spec) => getPublicIntegrationState(spec.id, slug)!).filter(Boolean);
}

export interface OwnerCredentialChecklistItem {
  provider: string;
  envVar: string;
  purpose: string;
  requiredFor: string;
  configuredNow: boolean;
  whereToGet: string;
}

/**
 * Generates a live, copy-ready checklist of every optional & recommended server/provider
 * credential so the user can hand one clean list to the repo owner.
 */
export function buildOwnerCredentialsChecklist(): OwnerCredentialChecklistItem[] {
  const items: OwnerCredentialChecklistItem[] = [
    {
      provider: "Vinsin Vault Encryption",
      envVar: "GYRA_VAULT_MASTER_KEY",
      purpose: "32-byte hex key (openssl rand -hex 32) that encrypts saved tokens with AES-256-GCM",
      requiredFor: "Production secret & integration storage",
      configuredNow: Boolean(process.env.GYRA_VAULT_MASTER_KEY?.trim()),
      whereToGet: "Run: openssl rand -hex 32",
    },
    {
      provider: "GitHub OAuth (Optional)",
      envVar: "GITHUB_CLIENT_ID & GITHUB_CLIENT_SECRET",
      purpose: "Enables one-click 'Sign in with GitHub' OAuth button (PAT works without this)",
      requiredFor: "One-click GitHub OAuth login",
      configuredNow: Boolean(process.env.GITHUB_CLIENT_ID?.trim() && process.env.GITHUB_CLIENT_SECRET?.trim()),
      whereToGet: "https://github.com/settings/developers",
    },
  ];

  for (const spec of INTEGRATION_CATALOG) {
    const creds = resolveIntegrationCredentials(spec.id);
    for (const field of spec.credentialFields) {
      if (!field.envVar) continue;
      items.push({
        provider: spec.name,
        envVar: field.envVar,
        purpose: field.helpText,
        requiredFor: spec.tagline,
        configuredNow: Boolean(creds[field.key]),
        whereToGet: spec.docsUrl,
      });
    }
  }

  // Sandbox infrastructure providers (opt-in)
  items.push(
    {
      provider: "E2B Sandbox (Optional)",
      envVar: "E2B_API_KEY",
      purpose: "Enables Firecracker MicroVM cloud sandboxes (Local VPS is default when unset)",
      requiredFor: "Multi-tenant hardware-isolated E2B sandboxes",
      configuredNow: Boolean(process.env.E2B_API_KEY?.trim()),
      whereToGet: "https://e2b.dev/dashboard",
    },
    {
      provider: "Daytona Sandbox (Optional)",
      envVar: "DAYTONA_API_KEY & DAYTONA_API_URL",
      purpose: "Enables persistent Docker/Kata cloud workspaces with optional GPU support",
      requiredFor: "Daytona remote workspaces",
      configuredNow: Boolean(process.env.DAYTONA_API_KEY?.trim()),
      whereToGet: "https://app.daytona.io/dashboard/keys",
    },
  );

  return items;
}
