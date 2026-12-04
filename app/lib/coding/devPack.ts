import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { Octokit } from "@octokit/rest";
import {
  readWorkspaceFilesOnDisk,
  resolveProjectRoot,
  sanitizeProjectSlug,
  VPS_WORKSPACES_ROOT,
} from "./vpsFs";

const execFileAsync = promisify(execFile);

const DEVPACK_DIR = path.join(VPS_WORKSPACES_ROOT, ".gyra-devpack");
const MCP_REGISTRY_FILE = path.join(DEVPACK_DIR, "mcp-connectors.json");

export interface McpDiscoveredTool {
  name: string;
  description: string;
  inputSchema?: Record<string, unknown>;
}

export interface McpConnectorRecord {
  id: string;
  name: string;
  url: string;
  transport: "http" | "sse";
  enabled: boolean;
  authHeader?: string; // stored server-side only; masked in public responses
  createdAt: string;
  lastTestedAt?: string;
  lastStatus?: "connected" | "error" | "untested";
  lastError?: string;
  tools: McpDiscoveredTool[];
}

export interface PublicMcpConnector extends Omit<McpConnectorRecord, "authHeader"> {
  hasAuthHeader: boolean;
}

const NPM_PKG_REGEX =
  /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*(?:@[a-z0-9._^~-]+)?$/i;
const ENV_KEY_REGEX = /^[A-Z][A-Z0-9_]{0,63}$/;

/**
 * SSRF guard for external MCP / webhook URLs.
 * Only permits public HTTPS endpoints (blocks loopback, link-local metadata, and RFC1918 ranges).
 */
export function assertSafeExternalUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("Enter a valid HTTPS URL (for example https://mcp.example.com/mcp).");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("Only HTTPS connector endpoints are allowed.");
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "::1" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    /^0\./.test(host)
  ) {
    throw new Error("Private, loopback, and metadata host addresses are not allowed.");
  }
  return parsed;
}

function ensureDevPackDir() {
  fs.mkdirSync(DEVPACK_DIR, { recursive: true });
}

export function readMcpConnectorsRaw(): McpConnectorRecord[] {
  ensureDevPackDir();
  if (!fs.existsSync(MCP_REGISTRY_FILE)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(MCP_REGISTRY_FILE, "utf8")) as McpConnectorRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeMcpConnectorsRaw(list: McpConnectorRecord[]) {
  ensureDevPackDir();
  fs.writeFileSync(MCP_REGISTRY_FILE, JSON.stringify(list, null, 2));
}

export function toPublicMcpConnector(rec: McpConnectorRecord): PublicMcpConnector {
  const { authHeader, ...rest } = rec;
  return { ...rest, hasAuthHeader: Boolean(authHeader && authHeader.trim()) };
}

export function listPublicMcpConnectors(): PublicMcpConnector[] {
  return readMcpConnectorsRaw().map(toPublicMcpConnector);
}

export function upsertMcpConnector(input: {
  id?: string;
  name: string;
  url: string;
  transport?: "http" | "sse";
  authHeader?: string;
  enabled?: boolean;
}): McpConnectorRecord {
  const safeUrl = assertSafeExternalUrl(input.url);
  const name = input.name.trim().slice(0, 64);
  if (!name) throw new Error("Connector name is required.");

  const list = readMcpConnectorsRaw();
  const existingIdx = input.id ? list.findIndex((c) => c.id === input.id) : -1;

  if (existingIdx >= 0) {
    const prev = list[existingIdx];
    const updated: McpConnectorRecord = {
      ...prev,
      name,
      url: safeUrl.toString(),
      transport: input.transport === "sse" ? "sse" : "http",
      enabled: input.enabled ?? prev.enabled,
      authHeader:
        input.authHeader !== undefined
          ? input.authHeader.trim() || undefined
          : prev.authHeader,
    };
    list[existingIdx] = updated;
    writeMcpConnectorsRaw(list);
    return updated;
  }

  const created: McpConnectorRecord = {
    id: `mcp-${crypto.randomBytes(4).toString("hex")}`,
    name,
    url: safeUrl.toString(),
    transport: input.transport === "sse" ? "sse" : "http",
    enabled: input.enabled ?? true,
    authHeader: input.authHeader?.trim() || undefined,
    createdAt: new Date().toISOString(),
    lastStatus: "untested",
    tools: [],
  };
  list.push(created);
  writeMcpConnectorsRaw(list);
  return created;
}

export function toggleMcpConnector(id: string, enabled: boolean): McpConnectorRecord | null {
  const list = readMcpConnectorsRaw();
  const idx = list.findIndex((c) => c.id === id);
  if (idx < 0) return null;
  list[idx] = { ...list[idx], enabled };
  writeMcpConnectorsRaw(list);
  return list[idx];
}

export function deleteMcpConnector(id: string): boolean {
  const list = readMcpConnectorsRaw();
  const next = list.filter((c) => c.id !== id);
  if (next.length === list.length) return false;
  writeMcpConnectorsRaw(next);
  return true;
}

async function withMcpClient<T>(
  connector: McpConnectorRecord,
  fn: (client: Client) => Promise<T>,
): Promise<T> {
  const safeUrl = assertSafeExternalUrl(connector.url);
  const headers: Record<string, string> = {};
  if (connector.authHeader?.trim()) {
    const raw = connector.authHeader.trim();
    headers.Authorization = /^bearer\s+/i.test(raw) || /^token\s+/i.test(raw) ? raw : `Bearer ${raw}`;
  }

  const client = new Client({ name: "gyra-workspace", version: "1.0.0" });

  const connectHttp = async () => {
    const transport = new StreamableHTTPClientTransport(safeUrl, {
      requestInit: Object.keys(headers).length ? { headers } : undefined,
    });
    await client.connect(transport);
    return transport;
  };

  const connectSse = async () => {
    const transport = new SSEClientTransport(safeUrl, {
      requestInit: Object.keys(headers).length ? { headers } : undefined,
    });
    await client.connect(transport);
    return transport;
  };

  let transport: StreamableHTTPClientTransport | SSEClientTransport;
  if (connector.transport === "sse") {
    transport = await connectSse();
  } else {
    try {
      transport = await connectHttp();
    } catch {
      transport = await connectSse();
    }
  }

  try {
    return await fn(client);
  } finally {
    await Promise.allSettled([client.close(), transport.close()]);
  }
}

export async function discoverMcpConnectorTools(id: string): Promise<{
  ok: boolean;
  connector?: PublicMcpConnector;
  latencyMs: number;
  error?: string;
}> {
  const list = readMcpConnectorsRaw();
  const idx = list.findIndex((c) => c.id === id);
  if (idx < 0) return { ok: false, latencyMs: 0, error: "Connector not found." };

  const started = Date.now();
  try {
    const discovered = await withMcpClient(list[idx], async (client) => {
      const res = await client.listTools();
      return (res.tools ?? []).map((t) => ({
        name: t.name,
        description: t.description ?? "",
        inputSchema: (t.inputSchema as Record<string, unknown> | undefined) ?? undefined,
      }));
    });

    list[idx] = {
      ...list[idx],
      lastTestedAt: new Date().toISOString(),
      lastStatus: "connected",
      lastError: undefined,
      tools: discovered,
    };
    writeMcpConnectorsRaw(list);
    return {
      ok: true,
      connector: toPublicMcpConnector(list[idx]),
      latencyMs: Date.now() - started,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unable to connect to MCP endpoint.";
    list[idx] = {
      ...list[idx],
      lastTestedAt: new Date().toISOString(),
      lastStatus: "error",
      lastError: msg.slice(0, 240),
    };
    writeMcpConnectorsRaw(list);
    return {
      ok: false,
      connector: toPublicMcpConnector(list[idx]),
      latencyMs: Date.now() - started,
      error: msg,
    };
  }
}

export async function callMcpConnectorTool(
  connectorIdOrName: string,
  toolName: string,
  args: Record<string, unknown>,
): Promise<{ ok: boolean; output: string; isError?: boolean }> {
  const list = readMcpConnectorsRaw().filter((c) => c.enabled);
  const target = list.find(
    (c) =>
      c.id === connectorIdOrName ||
      c.name.toLowerCase() === connectorIdOrName.toLowerCase() ||
      c.tools.some((t) => t.name === toolName),
  );
  if (!target) {
    return { ok: false, output: `No enabled MCP connector matched "${connectorIdOrName}".`, isError: true };
  }

  try {
    const result = await withMcpClient(target, async (client) => {
      return await client.callTool({ name: toolName, arguments: args });
    });

    const content = Array.isArray(result.content)
      ? result.content
          .map((item) => {
            if (item && typeof item === "object" && "text" in item && typeof item.text === "string") {
              return item.text;
            }
            return JSON.stringify(item);
          })
          .join("\n")
      : JSON.stringify(result);

    return {
      ok: !result.isError,
      output: content.slice(0, 24_000),
      isError: Boolean(result.isError),
    };
  } catch (err) {
    return {
      ok: false,
      output: err instanceof Error ? err.message : "MCP tool invocation failed.",
      isError: true,
    };
  }
}

// ============================================================================
// GitHub Integration (@octokit/rest + credential-safe git CLI)
// ============================================================================

export function resolveGitHubToken(req?: Request): { token: string | null; source: "session" | "server" | null } {
  const headerToken = req?.headers.get("x-gyra-github-token")?.trim();
  if (headerToken) return { token: headerToken, source: "session" };
  const envToken = process.env.GITHUB_TOKEN?.trim() || process.env.GH_TOKEN?.trim();
  if (envToken) return { token: envToken, source: "server" };
  return { token: null, source: null };
}

function buildGitAuthArgs(token: string | null): string[] {
  if (!token) return [];
  const basic = Buffer.from(`x-access-token:${token}`).toString("base64");
  return ["-c", `http.extraHeader=AUTHORIZATION: basic ${basic}`];
}

export async function getGitHubAccountInfo(token: string) {
  const octokit = new Octokit({ auth: token });
  const { data } = await octokit.users.getAuthenticated();
  return {
    login: data.login,
    name: data.name ?? data.login,
    avatarUrl: data.avatar_url,
    htmlUrl: data.html_url,
    publicRepos: data.public_repos,
    privateRepos: data.total_private_repos ?? 0,
  };
}

export async function listGitHubRepositories(token: string, query?: string) {
  const octokit = new Octokit({ auth: token });
  const { data } = await octokit.repos.listForAuthenticatedUser({
    sort: "updated",
    direction: "desc",
    per_page: 40,
    affiliation: "owner,collaborator,organization_member",
  });

  const q = query?.trim().toLowerCase() ?? "";
  return data
    .filter((r) => !q || r.full_name.toLowerCase().includes(q) || (r.description ?? "").toLowerCase().includes(q))
    .map((r) => ({
      id: r.id,
      name: r.name,
      fullName: r.full_name,
      private: r.private,
      defaultBranch: r.default_branch,
      language: r.language ?? "Mixed",
      description: r.description ?? "",
      htmlUrl: r.html_url,
      updatedAt: r.updated_at ?? "",
    }));
}

export async function cloneGitHubRepoToWorkspace(
  token: string | null,
  fullName: string,
  customSlug?: string,
) {
  const cleanedRepo = fullName.trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/i, "");
  if (!/^[a-z0-9_.-]+\/[a-z0-9_.-]+$/i.test(cleanedRepo)) {
    throw new Error("Repository must be in owner/repo format.");
  }

  const repoName = cleanedRepo.split("/")[1] || "repo";
  const slug = sanitizeProjectSlug(customSlug || repoName);
  const targetDir = resolveProjectRoot(slug);

  if (fs.existsSync(targetDir)) {
    fs.rmSync(targetDir, { recursive: true, force: true });
  }
  fs.mkdirSync(VPS_WORKSPACES_ROOT, { recursive: true });

  const cloneUrl = `https://github.com/${cleanedRepo}.git`;
  await execFileAsync(
    "git",
    [...buildGitAuthArgs(token), "clone", "--depth", "1", cloneUrl, targetDir],
    { timeout: 60_000, maxBuffer: 2_000_000 },
  );

  const files = readWorkspaceFilesOnDisk(slug);
  return { slug, fullName: cleanedRepo, fileCount: Object.keys(files).length, files };
}

export async function getWorkspaceGitStatus(slug: string) {
  const root = resolveProjectRoot(slug);
  if (!fs.existsSync(path.join(root, ".git"))) {
    return { initialized: false, branch: null, remoteUrl: null, repoFullName: null, changedFiles: [], lastCommit: null };
  }

  const runGit = async (args: string[]) => {
    try {
      const { stdout } = await execFileAsync("git", args, { cwd: root, timeout: 10_000 });
      return stdout.trim();
    } catch {
      return "";
    }
  };

  const [branch, rawRemote, statusRaw, lastCommit] = await Promise.all([
    runGit(["rev-parse", "--abbrev-ref", "HEAD"]),
    runGit(["remote", "get-url", "origin"]),
    runGit(["status", "--short"]),
    runGit(["log", "-1", "--pretty=%h %s"]),
  ]);

  const sanitizedRemote = rawRemote.replace(/https:\/\/[^@]+@github\.com/i, "https://github.com");
  const repoMatch = sanitizedRemote.match(/github\.com[:/]([a-z0-9_.-]+\/[a-z0-9_.-]+?)(?:\.git)?$/i);

  const changedFiles = statusRaw
    ? statusRaw
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, 60)
    : [];

  return {
    initialized: true,
    branch: branch || "main",
    remoteUrl: sanitizedRemote || null,
    repoFullName: repoMatch ? repoMatch[1] : null,
    changedFiles,
    lastCommit: lastCommit || null,
  };
}

export async function commitAndPushWorkspace(
  token: string,
  slug: string,
  commitMessage: string,
  branchName?: string,
) {
  const root = resolveProjectRoot(slug);
  if (!fs.existsSync(path.join(root, ".git"))) {
    throw new Error("This workspace is not linked to a Git repository yet. Clone a repo from GitHub first.");
  }

  const msg = commitMessage.trim().slice(0, 140) || "Update workspace via Gyra";
  const gitEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: "Gyra Agent",
    GIT_AUTHOR_EMAIL: "agent@gyra.ng",
    GIT_COMMITTER_NAME: "Gyra Agent",
    GIT_COMMITTER_EMAIL: "agent@gyra.ng",
  };

  if (branchName && /^[a-z0-9/_.-]+$/i.test(branchName.trim())) {
    const cleanBranch = branchName.trim();
    try {
      await execFileAsync("git", ["checkout", "-b", cleanBranch], { cwd: root, env: gitEnv });
    } catch {
      await execFileAsync("git", ["checkout", cleanBranch], { cwd: root, env: gitEnv });
    }
  }

  await execFileAsync("git", ["add", "-A"], { cwd: root, env: gitEnv });
  const { stdout: statusOut } = await execFileAsync("git", ["status", "--short"], { cwd: root });
  if (statusOut.trim()) {
    await execFileAsync("git", ["commit", "-m", msg], { cwd: root, env: gitEnv });
  }

  const { stdout: activeBranchRaw } = await execFileAsync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
    cwd: root,
  });
  const activeBranch = activeBranchRaw.trim() || "main";

  await execFileAsync(
    "git",
    [...buildGitAuthArgs(token), "push", "-u", "origin", activeBranch],
    { cwd: root, env: gitEnv, timeout: 45_000 },
  );

  const { stdout: sha } = await execFileAsync("git", ["rev-parse", "--short", "HEAD"], { cwd: root });
  return { branch: activeBranch, commitSha: sha.trim(), message: msg };
}

export async function createGitHubPullRequest(
  token: string,
  slug: string,
  title: string,
  body?: string,
  base?: string,
) {
  const gitStatus = await getWorkspaceGitStatus(slug);
  if (!gitStatus.initialized || !gitStatus.repoFullName || !gitStatus.branch) {
    throw new Error("Workspace must be cloned from GitHub before opening a Pull Request.");
  }
  const [owner, repo] = gitStatus.repoFullName.split("/");
  const octokit = new Octokit({ auth: token });
  const { data: repoMeta } = await octokit.repos.get({ owner, repo });
  const targetBase = base?.trim() || repoMeta.default_branch || "main";

  if (gitStatus.branch === targetBase) {
    throw new Error(`Currently on "${targetBase}". Commit & push to a feature branch first to open a Pull Request.`);
  }

  const { data: pr } = await octokit.pulls.create({
    owner,
    repo,
    title: title.trim() || `Update from Gyra (${gitStatus.branch})`,
    body: body?.trim() || "Created from Gyra Coding Workspace.",
    head: gitStatus.branch,
    base: targetBase,
  });

  return { number: pr.number, url: pr.html_url, title: pr.title, head: gitStatus.branch, base: targetBase };
}

// ============================================================================
// Workspace Package Manager (strictly isolated to /srv/workspaces/<slug>)
// ============================================================================

export function validatePackageSpec(raw: string): string {
  const cleaned = raw.trim();
  if (!cleaned || cleaned.length > 120 || !NPM_PKG_REGEX.test(cleaned)) {
    throw new Error(`Invalid package name: "${raw}"`);
  }
  return cleaned;
}

export function readWorkspacePackages(slug: string): {
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  scripts: Record<string, string>;
} {
  const root = resolveProjectRoot(slug);
  const pkgPath = path.join(root, "package.json");
  if (!fs.existsSync(pkgPath)) {
    return { dependencies: {}, devDependencies: {}, scripts: {} };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
      scripts?: Record<string, string>;
    };
    return {
      dependencies: parsed.dependencies ?? {},
      devDependencies: parsed.devDependencies ?? {},
      scripts: parsed.scripts ?? {},
    };
  } catch {
    return { dependencies: {}, devDependencies: {}, scripts: {} };
  }
}

export async function searchNpmRegistry(query: string) {
  const q = query.trim();
  if (!q) return [];
  const res = await fetch(
    `https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(q)}&size=10`,
    { cache: "no-store", signal: AbortSignal.timeout(7000) },
  );
  if (!res.ok) return [];
  const json = (await res.json()) as {
    objects?: Array<{
      package?: { name?: string; version?: string; description?: string; links?: { npm?: string } };
    }>;
  };
  return (json.objects ?? [])
    .filter((o) => o.package?.name)
    .map((o) => ({
      name: o.package!.name!,
      version: o.package!.version ?? "latest",
      description: (o.package!.description ?? "").slice(0, 140),
    }));
}

export async function installWorkspacePackages(
  slug: string,
  packages: string[],
  dev = false,
): Promise<{ output: string; packages: ReturnType<typeof readWorkspacePackages> }> {
  const root = resolveProjectRoot(slug);
  const validated = packages.slice(0, 10).map(validatePackageSpec);
  if (validated.length === 0) throw new Error("At least one package name is required.");

  const cleanEnv: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: "development" };

  const { stdout, stderr } = await execFileAsync(
    "npm",
    ["install", "--include=dev", "--no-audit", "--no-fund", ...(dev ? ["--save-dev"] : []), ...validated],
    { cwd: root, env: cleanEnv, timeout: 90_000, maxBuffer: 2_000_000 },
  );

  return {
    output: `${stdout}\n${stderr}`.trim().slice(0, 8000),
    packages: readWorkspacePackages(slug),
  };
}

export async function removeWorkspacePackages(
  slug: string,
  packages: string[],
): Promise<{ output: string; packages: ReturnType<typeof readWorkspacePackages> }> {
  const root = resolveProjectRoot(slug);
  const validated = packages.slice(0, 10).map(validatePackageSpec);
  if (validated.length === 0) throw new Error("At least one package name is required.");

  const cleanEnv: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: "development" };

  const { stdout, stderr } = await execFileAsync(
    "npm",
    ["uninstall", "--no-audit", "--no-fund", ...validated],
    { cwd: root, env: cleanEnv, timeout: 60_000, maxBuffer: 2_000_000 },
  );

  return {
    output: `${stdout}\n${stderr}`.trim().slice(0, 8000),
    packages: readWorkspacePackages(slug),
  };
}

// ============================================================================
// Project-Scoped Isolated .env Manager (/srv/workspaces/<slug>/.env)
// ============================================================================

export function parseWorkspaceEnvMap(slug: string): Record<string, string> {
  const root = resolveProjectRoot(slug);
  const envPath = path.join(root, ".env");
  if (!fs.existsSync(envPath)) return {};
  const map: Record<string, string> = {};
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (ENV_KEY_REGEX.test(key)) {
      map[key] = val;
    }
  }
  return map;
}

export function listMaskedWorkspaceEnv(slug: string) {
  const map = parseWorkspaceEnvMap(slug);
  return Object.entries(map).map(([key, val]) => ({
    key,
    masked: val.length <= 4 ? "••••" : `${val.slice(0, 2)}${"•".repeat(Math.min(10, val.length - 4))}${val.slice(-2)}`,
    length: val.length,
  }));
}

export function upsertWorkspaceEnvVar(slug: string, rawKey: string, value: string) {
  const key = rawKey.trim().toUpperCase();
  if (!ENV_KEY_REGEX.test(key)) {
    throw new Error("Environment variable name must use uppercase letters, digits, and underscores (e.g. API_URL).");
  }
  const map = parseWorkspaceEnvMap(slug);
  map[key] = value.replace(/\r?\n/g, "");
  const root = resolveProjectRoot(slug);
  const out = Object.entries(map)
    .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
    .join("\n");
  fs.writeFileSync(path.join(root, ".env"), out ? `${out}\n` : "", { mode: 0o600 });
  return listMaskedWorkspaceEnv(slug);
}

export function deleteWorkspaceEnvVar(slug: string, rawKey: string) {
  const key = rawKey.trim().toUpperCase();
  const map = parseWorkspaceEnvMap(slug);
  delete map[key];
  const root = resolveProjectRoot(slug);
  const out = Object.entries(map)
    .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
    .join("\n");
  fs.writeFileSync(path.join(root, ".env"), out ? `${out}\n` : "", { mode: 0o600 });
  return listMaskedWorkspaceEnv(slug);
}
