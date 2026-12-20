import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { Octokit } from "@octokit/rest";
import { scanWorkspaceFilesForSecrets } from "./secretScanner";
import {
  decryptWorkspaceSecretsMap,
  deleteVaultSecret,
  listMaskedVaultSecrets,
  setVaultSecret,
} from "./secretsVault";
import {
  readWorkspaceFilesOnDisk,
  resolveProjectRoot,
  sanitizeProjectSlug,
  VPS_WORKSPACES_ROOT,
} from "./vpsFs";

const execFileAsync = promisify(execFile);

const DEVPACK_DIR = path.join(VPS_WORKSPACES_ROOT, ".gyra-devpack");
const MCP_REGISTRY_FILE = path.join(DEVPACK_DIR, "mcp-connectors.json");
const GITHUB_TOKENS_FILE = path.join(DEVPACK_DIR, "github-tokens.enc.json");

function deriveDevPackKey(): Buffer {
  const seed =
    process.env.GYRA_VAULT_MASTER_KEY?.trim() ||
    process.env.GYRA_WORKSPACE_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    "gyra-local-devpack-fallback-key";
  return crypto.createHash("sha256").update(seed).digest();
}

function encryptSecretString(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", deriveDevPackKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString("base64")}:${tag.toString("base64")}:${enc.toString("base64")}`;
}

function decryptSecretString(stored?: string): string | undefined {
  if (!stored) return undefined;
  if (!stored.startsWith("enc:v1:")) {
    // Legacy plaintext migration path
    return stored;
  }
  try {
    const parts = stored.split(":");
    const iv = Buffer.from(parts[2] || "", "base64");
    const tag = Buffer.from(parts[3] || "", "base64");
    const ct = Buffer.from(parts[4] || "", "base64");
    const decipher = crypto.createDecipheriv("aes-256-gcm", deriveDevPackKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
  } catch {
    return undefined;
  }
}

export function saveEncryptedGitHubToken(userId: string, token: string): void {
  ensureDevPackDir();
  const key = (userId || "default").trim();
  let map: Record<string, string> = {};
  if (fs.existsSync(GITHUB_TOKENS_FILE)) {
    try {
      map = JSON.parse(fs.readFileSync(GITHUB_TOKENS_FILE, "utf8")) as Record<string, string>;
    } catch {
      map = {};
    }
  }
  map[key] = encryptSecretString(token.trim());
  fs.writeFileSync(GITHUB_TOKENS_FILE, JSON.stringify(map, null, 2), { mode: 0o600 });
}

export function readEncryptedGitHubToken(userId?: string): string | null {
  if (!fs.existsSync(GITHUB_TOKENS_FILE)) return null;
  try {
    const map = JSON.parse(fs.readFileSync(GITHUB_TOKENS_FILE, "utf8")) as Record<string, string>;
    const raw = (userId && map[userId]) || map.default;
    return decryptSecretString(raw) || null;
  } catch {
    return null;
  }
}

export function clearEncryptedGitHubToken(userId?: string): void {
  if (!fs.existsSync(GITHUB_TOKENS_FILE)) return;
  try {
    const map = JSON.parse(fs.readFileSync(GITHUB_TOKENS_FILE, "utf8")) as Record<string, string>;
    if (userId) delete map[userId];
    delete map.default;
    fs.writeFileSync(GITHUB_TOKENS_FILE, JSON.stringify(map, null, 2), { mode: 0o600 });
  } catch {
    // ignore
  }
}

/**
 * Executes a git command using an ephemeral 0o700 GIT_ASKPASS script rather than
 * passing tokens in CLI argv (`-c http.extraHeader=...`, which exposes tokens in `ps aux`).
 */
export async function withGitAskPass<T>(
  token: string | null,
  fn: (authEnv: Record<string, string>) => Promise<T>,
): Promise<T> {
  if (!token) {
    return fn({ GIT_TERMINAL_PROMPT: "0" });
  }
  const scriptPath = path.join(
    os.tmpdir(),
    `gyra-askpass-${process.pid}-${crypto.randomBytes(6).toString("hex")}.sh`,
  );
  const scriptBody = [
    "#!/bin/sh",
    'case "$1" in',
    '  *Username*) printf "%s\\n" "x-access-token" ;;',
    '  *) printf "%s\\n" "$GYRA_GIT_EPHEMERAL_TOKEN" ;;',
    "esac",
    "",
  ].join("\n");
  fs.writeFileSync(scriptPath, scriptBody, { mode: 0o700 });
  try {
    return await fn({
      GIT_TERMINAL_PROMPT: "0",
      GIT_ASKPASS: scriptPath,
      GYRA_GIT_EPHEMERAL_TOKEN: token,
    });
  } finally {
    if (fs.existsSync(scriptPath)) {
      fs.rmSync(scriptPath, { force: true });
    }
  }
}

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
  hasAuth: boolean;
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
  const encryptedList = list.map((item) => ({
    ...item,
    authHeader:
      item.authHeader && !item.authHeader.startsWith("enc:v1:")
        ? encryptSecretString(item.authHeader)
        : item.authHeader,
  }));
  fs.writeFileSync(MCP_REGISTRY_FILE, JSON.stringify(encryptedList, null, 2), { mode: 0o600 });
}

export function toPublicMcpConnector(rec: McpConnectorRecord): PublicMcpConnector {
  const { authHeader, ...rest } = rec;
  const has = Boolean(authHeader && authHeader.trim());
  return { ...rest, hasAuthHeader: has, hasAuth: has };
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
  const decryptedAuth = decryptSecretString(connector.authHeader);
  if (decryptedAuth?.trim()) {
    const raw = decryptedAuth.trim();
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

export function resolveGitHubToken(
  req?: Request,
  userId?: string,
): { token: string | null; source: "session" | "vault" | "server" | null } {
  const headerToken =
    req?.headers.get("x-gyra-github-token")?.trim() ||
    req?.headers.get("x-github-token")?.trim();
  if (headerToken) return { token: headerToken, source: "session" };
  const vaultToken = readEncryptedGitHubToken(userId);
  if (vaultToken) return { token: vaultToken, source: "vault" };
  const envToken = process.env.GITHUB_TOKEN?.trim() || process.env.GH_TOKEN?.trim();
  if (envToken) return { token: envToken, source: "server" };
  return { token: null, source: null };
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
  opts?: { overwrite?: boolean },
) {
  const cleanedRepo = fullName.trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/i, "");
  if (!/^[a-z0-9_.-]+\/[a-z0-9_.-]+$/i.test(cleanedRepo)) {
    throw new Error("Repository must be in owner/repo format.");
  }

  const repoName = cleanedRepo.split("/")[1] || "repo";
  let slug = sanitizeProjectSlug(customSlug || repoName);
  let targetDir = resolveProjectRoot(slug);

  // Never silently wipe an existing non-empty workspace on collision unless overwrite=true
  if (fs.existsSync(targetDir)) {
    const existingItems = fs.readdirSync(targetDir).filter((n) => !n.startsWith("."));
    if (opts?.overwrite) {
      fs.rmSync(targetDir, { recursive: true, force: true });
    } else if (existingItems.length > 0) {
      let suffix = 2;
      while (fs.existsSync(resolveProjectRoot(`${slug}-${suffix}`)) && suffix < 50) {
        suffix += 1;
      }
      slug = sanitizeProjectSlug(`${slug}-${suffix}`);
      targetDir = resolveProjectRoot(slug);
    } else {
      fs.rmSync(targetDir, { recursive: true, force: true });
    }
  }
  fs.mkdirSync(VPS_WORKSPACES_ROOT, { recursive: true });

  const cloneUrl = `https://github.com/${cleanedRepo}.git`;
  await withGitAskPass(token, async (authEnv) => {
    await execFileAsync("git", ["clone", "--depth", "1", cloneUrl, targetDir], {
      env: { ...process.env, ...authEnv },
      timeout: 60_000,
      maxBuffer: 2_000_000,
    });
  });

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

  const msg = commitMessage.trim().slice(0, 140) || "Update workspace via Vinsin";
  const gitEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: "Vinsin Agent",
    GIT_AUTHOR_EMAIL: "agent@gyra.ng",
    GIT_COMMITTER_NAME: "Vinsin Agent",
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

  // Pre-commit secret scan across workspace files before staging/committing
  const workspaceFiles = readWorkspaceFilesOnDisk(slug, 350);
  const secretScan = scanWorkspaceFilesForSecrets(workspaceFiles);
  if (!secretScan.clean) {
    const details = secretScan.findings
      .slice(0, 5)
      .map((f) => `${f.file || "file"}:${f.line} (${f.kind}: ${f.preview})`)
      .join("; ");
    throw new Error(
      `Push blocked by secret scanner: ${details}. Remove hardcoded credentials and store them in the Secrets Vault before committing.`,
    );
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

  await withGitAskPass(token, async (authEnv) => {
    await execFileAsync("git", ["push", "-u", "origin", activeBranch], {
      cwd: root,
      env: { ...gitEnv, ...authEnv },
      timeout: 45_000,
    });
  });

  const { stdout: sha } = await execFileAsync("git", ["rev-parse", "--short", "HEAD"], { cwd: root });
  return { branch: activeBranch, commitSha: sha.trim(), message: msg };
}

export async function getWorkspaceCommitHistory(slug: string, limit = 25) {
  const root = resolveProjectRoot(slug);
  if (!fs.existsSync(path.join(root, ".git"))) return [];
  const cap = Math.min(50, Math.max(1, limit));
  try {
    const { stdout } = await execFileAsync(
      "git",
      ["log", `-n${cap}`, "--pretty=format:%H%x1f%h%x1f%an%x1f%ar%x1f%s"],
      { cwd: root, timeout: 8_000 },
    );
    return stdout
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [sha, shortSha, author, relativeDate, subject] = line.split("\x1f");
        return { sha, shortSha, author, relativeDate, subject };
      });
  } catch {
    return [];
  }
}

export async function listWorkspaceBranches(slug: string) {
  const root = resolveProjectRoot(slug);
  if (!fs.existsSync(path.join(root, ".git"))) return { current: null, branches: [] as string[] };
  try {
    const [{ stdout: listOut }, { stdout: currOut }] = await Promise.all([
      execFileAsync("git", ["branch", "--list"], { cwd: root, timeout: 6_000 }),
      execFileAsync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: root, timeout: 6_000 }),
    ]);
    return {
      current: currOut.trim() || "main",
      branches: listOut
        .split("\n")
        .map((b) => b.replace(/^\*\s*/, "").trim())
        .filter(Boolean),
    };
  } catch {
    return { current: null, branches: [] as string[] };
  }
}

export async function listGitHubPullRequests(token: string, slug: string, state: "open" | "closed" | "all" = "open") {
  const gitStatus = await getWorkspaceGitStatus(slug);
  if (!gitStatus.repoFullName) throw new Error("Workspace is not linked to a GitHub repository.");
  const [owner, repo] = gitStatus.repoFullName.split("/");
  const octokit = new Octokit({ auth: token });
  const { data } = await octokit.pulls.list({ owner, repo, state, per_page: 25 });
  return data.map((pr) => ({
    number: pr.number,
    title: pr.title,
    state: pr.state,
    url: pr.html_url,
    author: pr.user?.login ?? "unknown",
    head: pr.head.ref,
    base: pr.base.ref,
    draft: Boolean(pr.draft),
    updatedAt: pr.updated_at,
  }));
}

export async function getGitHubPullRequestDiff(token: string, slug: string, pullNumber: number) {
  const gitStatus = await getWorkspaceGitStatus(slug);
  if (!gitStatus.repoFullName) throw new Error("Workspace is not linked to a GitHub repository.");
  const [owner, repo] = gitStatus.repoFullName.split("/");
  const octokit = new Octokit({ auth: token });
  const [{ data: pr }, { data: files }] = await Promise.all([
    octokit.pulls.get({ owner, repo, pull_number: pullNumber }),
    octokit.pulls.listFiles({ owner, repo, pull_number: pullNumber, per_page: 50 }),
  ]);
  return {
    number: pr.number,
    title: pr.title,
    body: pr.body ?? "",
    state: pr.state,
    url: pr.html_url,
    head: pr.head.ref,
    base: pr.base.ref,
    mergeable: pr.mergeable,
    files: files.map((f) => ({
      filename: f.filename,
      status: f.status,
      additions: f.additions,
      deletions: f.deletions,
      patch: (f.patch ?? "").slice(0, 4_000),
    })),
  };
}

export async function reviewGitHubPullRequest(
  token: string,
  slug: string,
  pullNumber: number,
  event: "APPROVE" | "REQUEST_CHANGES" | "COMMENT",
  body: string,
) {
  const gitStatus = await getWorkspaceGitStatus(slug);
  if (!gitStatus.repoFullName) throw new Error("Workspace is not linked to a GitHub repository.");
  const [owner, repo] = gitStatus.repoFullName.split("/");
  const octokit = new Octokit({ auth: token });
  const { data } = await octokit.pulls.createReview({
    owner,
    repo,
    pull_number: pullNumber,
    event,
    body: body.trim() || "Reviewed via Vinsin Coding Workspace.",
  });
  return { id: data.id, state: data.state, url: data.html_url };
}

export async function listGitHubIssues(token: string, slug: string, state: "open" | "closed" | "all" = "open") {
  const gitStatus = await getWorkspaceGitStatus(slug);
  if (!gitStatus.repoFullName) throw new Error("Workspace is not linked to a GitHub repository.");
  const [owner, repo] = gitStatus.repoFullName.split("/");
  const octokit = new Octokit({ auth: token });
  const { data } = await octokit.issues.listForRepo({ owner, repo, state, per_page: 25 });
  return data
    .filter((i) => !i.pull_request)
    .map((i) => ({
      number: i.number,
      title: i.title,
      state: i.state,
      url: i.html_url,
      author: i.user?.login ?? "unknown",
      labels: i.labels.map((l) => (typeof l === "string" ? l : l.name ?? "")).filter(Boolean),
      comments: i.comments,
      updatedAt: i.updated_at,
    }));
}

export async function createGitHubIssue(token: string, slug: string, title: string, body?: string) {
  const gitStatus = await getWorkspaceGitStatus(slug);
  if (!gitStatus.repoFullName) throw new Error("Workspace is not linked to a GitHub repository.");
  const [owner, repo] = gitStatus.repoFullName.split("/");
  const octokit = new Octokit({ auth: token });
  const { data } = await octokit.issues.create({
    owner,
    repo,
    title: title.trim() || "Issue from Vinsin",
    body: body?.trim() || "",
  });
  return { number: data.number, title: data.title, url: data.html_url };
}

export async function commentOnGitHubIssue(token: string, slug: string, issueNumber: number, body: string) {
  const gitStatus = await getWorkspaceGitStatus(slug);
  if (!gitStatus.repoFullName) throw new Error("Workspace is not linked to a GitHub repository.");
  const [owner, repo] = gitStatus.repoFullName.split("/");
  const octokit = new Octokit({ auth: token });
  const { data } = await octokit.issues.createComment({
    owner,
    repo,
    issue_number: issueNumber,
    body: body.trim(),
  });
  return { id: data.id, url: data.html_url };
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
    title: title.trim() || `Update from Vinsin (${gitStatus.branch})`,
    body: body?.trim() || "Created from Vinsin Coding Workspace.",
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
// Project-Scoped Encrypted Secrets Vault + Legacy .env Bridge
// ============================================================================

export function parseWorkspaceEnvMap(slug: string): Record<string, string> {
  return decryptWorkspaceSecretsMap(slug);
}

export function listMaskedWorkspaceEnv(slug: string) {
  return listMaskedVaultSecrets(slug).map((s) => ({
    key: s.name,
    masked: s.masked,
    length: s.length,
    storage: s.storage,
    description: s.description,
  }));
}

export function upsertWorkspaceEnvVar(slug: string, rawKey: string, value: string, description?: string) {
  setVaultSecret(slug, rawKey, value, description);
  return listMaskedWorkspaceEnv(slug);
}

export function deleteWorkspaceEnvVar(slug: string, rawKey: string) {
  deleteVaultSecret(slug, rawKey);
  return listMaskedWorkspaceEnv(slug);
}
