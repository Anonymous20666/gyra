import { execFile } from "node:child_process";
import fs from "node:fs";
import { promisify } from "node:util";
import { Octokit } from "@octokit/rest";
import {
  getWorkspaceGitStatus,
  readEncryptedGitHubToken,
  withGitAskPass,
} from "../devPack";
import { resolveIntegrationCredentials } from "../integrationRegistry";
import {
  readWorkspaceFilesOnDisk,
  resolveProjectRoot,
  sanitizeProjectSlug,
  VPS_WORKSPACES_ROOT,
} from "../vpsFs";

const execFileAsync = promisify(execFile);

/* ==================== GITHUB ACTIONS CI ADAPTER ==================== */

function getEffectiveGitHubToken(reqToken?: string | null, userId?: string): string {
  const tok =
    reqToken?.trim() ||
    resolveIntegrationCredentials("github").token ||
    readEncryptedGitHubToken(userId) ||
    process.env.GITHUB_TOKEN?.trim() ||
    process.env.GH_TOKEN?.trim() ||
    "";
  if (!tok) {
    throw new Error("GitHub is not connected. Add a GitHub token or sign in with OAuth in Integration Manager.");
  }
  return tok;
}

async function resolveOwnerRepo(slug: string, explicitRepo?: string): Promise<{ owner: string; repo: string }> {
  const clean = explicitRepo?.trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/i, "");
  if (clean && /^[a-z0-9_.-]+\/[a-z0-9_.-]+$/i.test(clean)) {
    const [owner, repo] = clean.split("/");
    return { owner, repo };
  }
  const st = await getWorkspaceGitStatus(slug);
  if (!st.repoFullName) {
    throw new Error("Workspace is not linked to a GitHub repository. Pass repo='owner/name' or clone a GitHub repo first.");
  }
  const [owner, repo] = st.repoFullName.split("/");
  return { owner, repo };
}

export async function listGitHubWorkflowRuns(params: {
  slug: string;
  repo?: string;
  branch?: string;
  token?: string | null;
  limit?: number;
}) {
  const token = getEffectiveGitHubToken(params.token);
  const { owner, repo } = await resolveOwnerRepo(params.slug, params.repo);
  const octokit = new Octokit({ auth: token });
  const { data } = await octokit.actions.listWorkflowRunsForRepo({
    owner,
    repo,
    ...(params.branch ? { branch: params.branch } : {}),
    per_page: Math.min(20, Math.max(1, params.limit ?? 10)),
  });
  return {
    repo: `${owner}/${repo}`,
    totalCount: data.total_count,
    runs: data.workflow_runs.map((r) => ({
      id: r.id,
      name: r.name || r.display_title || "Workflow",
      event: r.event,
      branch: r.head_branch,
      sha: r.head_sha.slice(0, 7),
      status: r.status,
      conclusion: r.conclusion,
      url: r.html_url,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    })),
  };
}

export async function getGitHubActionRunJobsAndErrors(params: {
  slug: string;
  runId: number;
  repo?: string;
  token?: string | null;
}) {
  const token = getEffectiveGitHubToken(params.token);
  const { owner, repo } = await resolveOwnerRepo(params.slug, params.repo);
  const octokit = new Octokit({ auth: token });
  const { data } = await octokit.actions.listJobsForWorkflowRun({
    owner,
    repo,
    run_id: params.runId,
    per_page: 25,
  });

  const jobs = await Promise.all(
    data.jobs.map(async (job) => {
      let failedLogExcerpt: string | null = null;
      if (job.conclusion === "failure" || job.conclusion === "timed_out") {
        try {
          const logRes = await fetch(
            `https://api.github.com/repos/${owner}/${repo}/actions/jobs/${job.id}/logs`,
            {
              headers: {
                Authorization: `Bearer ${token}`,
                Accept: "application/vnd.github+json",
              },
              signal: AbortSignal.timeout(12_000),
            },
          );
          if (logRes.ok) {
            const fullLog = await logRes.text();
            failedLogExcerpt = fullLog.slice(-4_000);
          }
        } catch {
          failedLogExcerpt = "(Log download unavailable for this job)";
        }
      }
      return {
        id: job.id,
        name: job.name,
        status: job.status,
        conclusion: job.conclusion,
        url: job.html_url,
        failedSteps: (job.steps ?? [])
          .filter((s) => s.conclusion === "failure")
          .map((s) => ({ number: s.number, name: s.name, conclusion: s.conclusion })),
        failedLogExcerpt,
      };
    }),
  );

  return { repo: `${owner}/${repo}`, runId: params.runId, jobs };
}

export async function rerunGitHubWorkflow(params: {
  slug: string;
  runId: number;
  failedOnly?: boolean;
  repo?: string;
  token?: string | null;
}) {
  const token = getEffectiveGitHubToken(params.token);
  const { owner, repo } = await resolveOwnerRepo(params.slug, params.repo);
  const octokit = new Octokit({ auth: token });
  if (params.failedOnly) {
    await octokit.actions.reRunWorkflowFailedJobs({ owner, repo, run_id: params.runId });
  } else {
    await octokit.actions.reRunWorkflow({ owner, repo, run_id: params.runId });
  }
  return { ok: true, repo: `${owner}/${repo}`, runId: params.runId, failedOnly: Boolean(params.failedOnly) };
}

/* ==================== GITLAB EXTENSIBLE ADAPTER ==================== */

function resolveGitLabAuth() {
  const creds = resolveIntegrationCredentials("gitlab");
  const token = creds.token || process.env.GITLAB_TOKEN?.trim() || "";
  const baseUrl = (creds.baseUrl || process.env.GITLAB_BASE_URL || "https://gitlab.com")
    .trim()
    .replace(/\/+$/, "");
  if (!token) throw new Error("GitLab is not connected. Add GITLAB_TOKEN in Integration Manager.");
  return { token, baseUrl };
}

export async function verifyGitLabConnection() {
  const { token, baseUrl } = resolveGitLabAuth();
  const res = await fetch(`${baseUrl}/api/v4/user`, {
    headers: { "PRIVATE-TOKEN": token },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`GitLab auth failed (HTTP ${res.status})`);
  const user = (await res.json()) as { username?: string; name?: string; web_url?: string };
  return { username: user.username || "gitlab-user", name: user.name || "", url: user.web_url || baseUrl };
}

export async function listGitLabProjects(query?: string) {
  const { token, baseUrl } = resolveGitLabAuth();
  const url = new URL(`${baseUrl}/api/v4/projects`);
  url.searchParams.set("membership", "true");
  url.searchParams.set("order_by", "last_activity_at");
  url.searchParams.set("per_page", "25");
  if (query?.trim()) url.searchParams.set("search", query.trim());
  const res = await fetch(url.toString(), {
    headers: { "PRIVATE-TOKEN": token },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`GitLab projects request failed (HTTP ${res.status})`);
  const data = (await res.json()) as Array<{
    id: number;
    path_with_namespace: string;
    http_url_to_repo: string;
    default_branch?: string;
    visibility?: string;
    web_url: string;
  }>;
  return data.map((p) => ({
    id: p.id,
    fullName: p.path_with_namespace,
    cloneUrl: p.http_url_to_repo,
    defaultBranch: p.default_branch || "main",
    visibility: p.visibility || "private",
    url: p.web_url,
  }));
}

export async function listGitLabMergeRequests(projectIdOrPath: string) {
  const { token, baseUrl } = resolveGitLabAuth();
  const encoded = encodeURIComponent(projectIdOrPath.trim());
  const res = await fetch(`${baseUrl}/api/v4/projects/${encoded}/merge_requests?state=opened&per_page=20`, {
    headers: { "PRIVATE-TOKEN": token },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`GitLab MRs request failed (HTTP ${res.status})`);
  const data = (await res.json()) as Array<{
    iid: number;
    title: string;
    state: string;
    source_branch: string;
    target_branch: string;
    web_url: string;
    author?: { username?: string };
  }>;
  return data.map((mr) => ({
    number: mr.iid,
    title: mr.title,
    state: mr.state,
    sourceBranch: mr.source_branch,
    targetBranch: mr.target_branch,
    author: mr.author?.username || "unknown",
    url: mr.web_url,
  }));
}

export async function listGitLabPipelines(projectIdOrPath: string) {
  const { token, baseUrl } = resolveGitLabAuth();
  const encoded = encodeURIComponent(projectIdOrPath.trim());
  const res = await fetch(`${baseUrl}/api/v4/projects/${encoded}/pipelines?per_page=15`, {
    headers: { "PRIVATE-TOKEN": token },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`GitLab pipelines request failed (HTTP ${res.status})`);
  const data = (await res.json()) as Array<{
    id: number;
    status: string;
    ref: string;
    sha: string;
    web_url: string;
    updated_at: string;
  }>;
  return data.map((pl) => ({
    id: pl.id,
    status: pl.status,
    branch: pl.ref,
    sha: pl.sha.slice(0, 7),
    url: pl.web_url,
    updatedAt: pl.updated_at,
  }));
}

/* ==================== BITBUCKET EXTENSIBLE ADAPTER ==================== */

function resolveBitbucketAuth() {
  const creds = resolveIntegrationCredentials("bitbucket");
  const username = creds.username || process.env.BITBUCKET_USERNAME?.trim() || "";
  const appPassword = creds.appPassword || process.env.BITBUCKET_APP_PASSWORD?.trim() || "";
  if (!username || !appPassword) {
    throw new Error("Bitbucket is not connected. Add username & App Password in Integration Manager.");
  }
  const basic = Buffer.from(`${username}:${appPassword}`).toString("base64");
  return { username, header: `Basic ${basic}` };
}

export async function listBitbucketRepositories() {
  const { header } = resolveBitbucketAuth();
  const res = await fetch("https://api.bitbucket.org/2.0/repositories?role=member&pagelen=25&sort=-updated_on", {
    headers: { Authorization: header, Accept: "application/json" },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`Bitbucket API error (HTTP ${res.status})`);
  const data = (await res.json()) as {
    values?: Array<{
      full_name: string;
      is_private?: boolean;
      mainbranch?: { name?: string };
      links?: { html?: { href?: string }; clone?: Array<{ name: string; href: string }> };
    }>;
  };
  return (data.values ?? []).map((r) => ({
    fullName: r.full_name,
    private: Boolean(r.is_private),
    defaultBranch: r.mainbranch?.name || "main",
    url: r.links?.html?.href || "",
    cloneUrl: r.links?.clone?.find((c) => c.name === "https")?.href || "",
  }));
}

export async function listBitbucketPullRequests(fullName: string) {
  const { header } = resolveBitbucketAuth();
  const clean = fullName.trim().replace(/^\/+|\/+$/g, "");
  const res = await fetch(`https://api.bitbucket.org/2.0/repositories/${clean}/pullrequests?state=OPEN&pagelen=20`, {
    headers: { Authorization: header, Accept: "application/json" },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`Bitbucket PRs error (HTTP ${res.status})`);
  const data = (await res.json()) as {
    values?: Array<{
      id: number;
      title: string;
      state: string;
      source?: { branch?: { name?: string } };
      destination?: { branch?: { name?: string } };
      links?: { html?: { href?: string } };
    }>;
  };
  return (data.values ?? []).map((pr) => ({
    number: pr.id,
    title: pr.title,
    state: pr.state,
    head: pr.source?.branch?.name || "",
    base: pr.destination?.branch?.name || "",
    url: pr.links?.html?.href || "",
  }));
}

/* ==================== SELF-HOSTED / ANY HTTPS GIT CLONE ==================== */

export async function cloneAnyHttpsGitRepo(params: {
  cloneUrl: string;
  token?: string | null;
  targetSlug?: string;
}) {
  const parsed = new URL(params.cloneUrl.trim());
  if (parsed.protocol !== "https:") {
    throw new Error("Only HTTPS Git repository URLs are permitted.");
  }
  const baseName = parsed.pathname.split("/").filter(Boolean).pop()?.replace(/\.git$/i, "") || "git-repo";
  let slug = sanitizeProjectSlug(params.targetSlug || baseName);
  let targetDir = resolveProjectRoot(slug);
  if (fs.existsSync(targetDir) && fs.readdirSync(targetDir).filter((n) => !n.startsWith(".")).length > 0) {
    let suffix = 2;
    while (fs.existsSync(resolveProjectRoot(`${slug}-${suffix}`)) && suffix < 50) suffix += 1;
    slug = sanitizeProjectSlug(`${slug}-${suffix}`);
    targetDir = resolveProjectRoot(slug);
  }
  fs.mkdirSync(VPS_WORKSPACES_ROOT, { recursive: true });
  await withGitAskPass(params.token ?? null, async (authEnv) => {
    await execFileAsync("git", ["clone", "--depth", "1", parsed.toString(), targetDir], {
      env: { ...process.env, ...authEnv },
      timeout: 60_000,
      maxBuffer: 2_000_000,
    });
  });
  const files = readWorkspaceFilesOnDisk(slug);
  return { slug, cloneUrl: parsed.toString(), fileCount: Object.keys(files).length };
}
