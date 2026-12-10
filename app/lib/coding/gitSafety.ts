import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { Octokit } from "@octokit/rest";
import { cloneGitHubRepoToWorkspace, getWorkspaceGitStatus, resolveGitHubToken } from "./devPack";
import { resolveProjectRoot, sanitizeProjectSlug } from "./vpsFs";

const execFileAsync = promisify(execFile);

export interface GitCheckpointRecord {
  id: string;
  label: string;
  commitSha: string;
  treeSha: string;
  ref: string;
  createdAt: string;
  fileCount: number;
}

const DEFAULT_GITIGNORE = [
  "node_modules/",
  ".next/",
  "dist/",
  ".env",
  ".env.*",
  ".gyra/vault*",
  ".npm/",
].join("\n") + "\n";

function buildGitAuthorEnv(extra?: Record<string, string | undefined>): NodeJS.ProcessEnv {
  return {
    NODE_ENV: process.env.NODE_ENV ?? "production",
    PATH: process.env.PATH || "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
    HOME: process.env.HOME || "/tmp",
    LANG: process.env.LANG || "C.UTF-8",
    GIT_AUTHOR_NAME: "Gyra Agent",
    GIT_AUTHOR_EMAIL: "agent@gyra.ng",
    GIT_COMMITTER_NAME: "Gyra Agent",
    GIT_COMMITTER_EMAIL: "agent@gyra.ng",
    GIT_TERMINAL_PROMPT: "0",
    ...(extra ?? {}),
  };
}

function buildGitAuthArgs(token: string | null): string[] {
  if (!token) return [];
  const basic = Buffer.from(`x-access-token:${token}`).toString("base64");
  return ["-c", `http.extraHeader=AUTHORIZATION: basic ${basic}`];
}

export async function ensureLocalGitRepo(rawSlug: string): Promise<{ initializedNow: boolean; branch: string }> {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  fs.mkdirSync(root, { recursive: true });
  const gitDir = path.join(root, ".git");
  const env = buildGitAuthorEnv();

  let initializedNow = false;
  if (!fs.existsSync(gitDir)) {
    await execFileAsync("git", ["init", "-b", "main"], { cwd: root, env, timeout: 10_000 }).catch(async () => {
      await execFileAsync("git", ["init"], { cwd: root, env, timeout: 10_000 });
      await execFileAsync("git", ["symbolic-ref", "HEAD", "refs/heads/main"], { cwd: root, env, timeout: 5_000 }).catch(
        () => null,
      );
    });
    initializedNow = true;
  }

  const gitignorePath = path.join(root, ".gitignore");
  if (!fs.existsSync(gitignorePath)) {
    fs.writeFileSync(gitignorePath, DEFAULT_GITIGNORE, "utf8");
  }

  const { stdout: branchOut } = await execFileAsync("git", ["symbolic-ref", "--short", "HEAD"], {
    cwd: root,
    env,
    timeout: 5_000,
  }).catch(() => ({ stdout: "main" }));

  return { initializedNow, branch: branchOut.trim() || "main" };
}

function checkpointsMetaPath(root: string): string {
  return path.join(root, ".git", "gyra-checkpoints.json");
}

export function listGitCheckpoints(rawSlug: string): GitCheckpointRecord[] {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  const fp = checkpointsMetaPath(root);
  if (!fs.existsSync(fp)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(fp, "utf8")) as GitCheckpointRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveGitCheckpoints(root: string, list: GitCheckpointRecord[]): void {
  const fp = checkpointsMetaPath(root);
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  fs.writeFileSync(fp, JSON.stringify(list.slice(-50), null, 2), { mode: 0o600 });
}

/**
 * Captures an exact snapshot of tracked + untracked workspace files into a hidden Git ref
 * (`refs/gyra-checkpoints/<id>`) using a temporary index file so the user's real Git index
 * and HEAD branch remain untouched.
 */
export async function createGitCheckpoint(
  rawSlug: string,
  label?: string,
): Promise<GitCheckpointRecord> {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  await ensureLocalGitRepo(slug);

  const cpId = `cp-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;
  const cleanLabel = (label || "Pre-edit checkpoint").trim().slice(0, 120);
  const tmpIndex = path.join(root, ".git", `gyra-idx-${cpId}`);
  const env = buildGitAuthorEnv({ GIT_INDEX_FILE: tmpIndex });

  try {
    // Stage working tree (respecting .gitignore) into isolated temporary index
    await execFileAsync("git", ["add", "-A"], { cwd: root, env, timeout: 15_000 });
    const { stdout: treeOut } = await execFileAsync("git", ["write-tree"], { cwd: root, env, timeout: 10_000 });
    const treeSha = treeOut.trim();

    const { stdout: filesOut } = await execFileAsync("git", ["ls-tree", "-r", "--name-only", treeSha], {
      cwd: root,
      env: buildGitAuthorEnv(),
      timeout: 10_000,
    });
    const fileCount = filesOut.trim() ? filesOut.trim().split("\n").length : 0;

    let parentArgs: string[] = [];
    const headCheck = await execFileAsync("git", ["rev-parse", "--verify", "HEAD"], {
      cwd: root,
      env: buildGitAuthorEnv(),
      timeout: 5_000,
    }).catch(() => null);
    if (headCheck?.stdout?.trim()) {
      parentArgs = ["-p", headCheck.stdout.trim()];
    }

    const { stdout: commitOut } = await execFileAsync(
      "git",
      ["commit-tree", treeSha, ...parentArgs, "-m", `[gyra-checkpoint] ${cpId}: ${cleanLabel}`],
      { cwd: root, env: buildGitAuthorEnv(), timeout: 10_000 },
    );
    const commitSha = commitOut.trim();
    const ref = `refs/gyra-checkpoints/${cpId}`;

    await execFileAsync("git", ["update-ref", ref, commitSha], {
      cwd: root,
      env: buildGitAuthorEnv(),
      timeout: 5_000,
    });

    const rec: GitCheckpointRecord = {
      id: cpId,
      label: cleanLabel,
      commitSha,
      treeSha,
      ref,
      createdAt: new Date().toISOString(),
      fileCount,
    };
    const existing = listGitCheckpoints(slug);
    existing.push(rec);
    saveGitCheckpoints(root, existing);
    return rec;
  } finally {
    if (fs.existsSync(tmpIndex)) {
      fs.rmSync(tmpIndex, { force: true });
    }
  }
}

export async function rollbackGitCheckpoint(
  rawSlug: string,
  checkpointId: string,
): Promise<{
  restored: GitCheckpointRecord;
  restoredFiles: string[];
  removedExtraFiles: string[];
}> {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  const cleanId = checkpointId.trim();
  if (!cleanId) throw new Error("checkpoint_id is required.");

  const list = listGitCheckpoints(slug);
  let target = list.find((c) => c.id === cleanId || c.commitSha.startsWith(cleanId));
  const refCandidate = `refs/gyra-checkpoints/${cleanId}`;

  if (!target) {
    const rev = await execFileAsync("git", ["rev-parse", "--verify", refCandidate], {
      cwd: root,
      env: buildGitAuthorEnv(),
      timeout: 5_000,
    }).catch(() => null);
    if (!rev?.stdout?.trim()) {
      throw new Error(
        `Checkpoint "${cleanId}" not found in ${slug}. Available checkpoints: ${
          list.map((c) => c.id).join(", ") || "none"
        }`,
      );
    }
    const commitSha = rev.stdout.trim();
    const { stdout: treeOut } = await execFileAsync("git", ["rev-parse", `${commitSha}^{tree}`], {
      cwd: root,
      env: buildGitAuthorEnv(),
    });
    target = {
      id: cleanId,
      label: "Recovered git ref checkpoint",
      commitSha,
      treeSha: treeOut.trim(),
      ref: refCandidate,
      createdAt: new Date().toISOString(),
      fileCount: 0,
    };
  }

  // Enumerate files inside checkpoint tree
  const { stdout: cpFilesRaw } = await execFileAsync("git", ["ls-tree", "-r", "--name-only", target.treeSha], {
    cwd: root,
    env: buildGitAuthorEnv(),
    timeout: 10_000,
  });
  const cpFileSet = new Set(
    cpFilesRaw
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean),
  );

  // Enumerate current non-ignored workspace files so any newly created files since checkpoint are removed cleanly
  const { stdout: currentFilesRaw } = await execFileAsync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard"],
    { cwd: root, env: buildGitAuthorEnv(), timeout: 10_000 },
  );
  const removedExtraFiles: string[] = [];
  for (const rel of currentFilesRaw.split("\n").map((l) => l.trim()).filter(Boolean)) {
    if (!cpFileSet.has(rel) && !rel.startsWith(".env") && !rel.startsWith(".gyra/")) {
      const abs = path.resolve(root, rel);
      if (abs.startsWith(root + path.sep) && fs.existsSync(abs)) {
        fs.rmSync(abs, { force: true });
        removedExtraFiles.push(rel);
      }
    }
  }

  // Materialize exact tree contents into working directory without moving HEAD
  const tmpIndex = path.join(root, ".git", `gyra-restore-${Date.now()}`);
  const env = buildGitAuthorEnv({ GIT_INDEX_FILE: tmpIndex });
  try {
    await execFileAsync("git", ["read-tree", target.treeSha], { cwd: root, env, timeout: 10_000 });
    await execFileAsync("git", ["checkout-index", "-a", "-f"], { cwd: root, env, timeout: 15_000 });
  } finally {
    if (fs.existsSync(tmpIndex)) fs.rmSync(tmpIndex, { force: true });
  }

  return {
    restored: { ...target, fileCount: cpFileSet.size },
    restoredFiles: Array.from(cpFileSet),
    removedExtraFiles,
  };
}

export interface GitWorkflowActionInput {
  slug: string;
  action:
    | "init"
    | "status"
    | "diff"
    | "branch"
    | "commit"
    | "push"
    | "pull"
    | "clone"
    | "commit_push"
    | "create_pr";
  req?: Request;
  vaultGithubToken?: string | null;
  branch?: string;
  message?: string;
  repo?: string;
  remoteUrl?: string;
  title?: string;
  body?: string;
  base?: string;
  pathSpec?: string;
}

export async function executeWorkspaceGitWorkflow(input: GitWorkflowActionInput): Promise<Record<string, unknown>> {
  const slug = sanitizeProjectSlug(input.slug);
  const root = resolveProjectRoot(slug);
  const resolvedAuth = resolveGitHubToken(input.req);
  const token = input.vaultGithubToken?.trim() || resolvedAuth.token || null;
  const env = buildGitAuthorEnv();

  switch (input.action) {
    case "init": {
      const res = await ensureLocalGitRepo(slug);
      if (input.remoteUrl && /^https:\/\/github\.com\/[a-z0-9_.-]+\/[a-z0-9_.-]+/i.test(input.remoteUrl.trim())) {
        await execFileAsync("git", ["remote", "remove", "origin"], { cwd: root, env }).catch(() => null);
        await execFileAsync("git", ["remote", "add", "origin", input.remoteUrl.trim()], { cwd: root, env });
      }
      const status = await getWorkspaceGitStatus(slug);
      return { ok: true, mode: token ? "remote_ready" : "local_git", ...res, status };
    }

    case "status": {
      const gitExists = fs.existsSync(path.join(root, ".git"));
      const status = await getWorkspaceGitStatus(slug);
      const checkpoints = gitExists ? listGitCheckpoints(slug) : [];
      return {
        ok: true,
        mode: token ? "github_connected" : "local_git",
        githubConnected: Boolean(token),
        gitInitialized: status.initialized,
        status,
        checkpoints: checkpoints.slice(-10).map((c) => ({ id: c.id, label: c.label, createdAt: c.createdAt })),
      };
    }

    case "diff": {
      await ensureLocalGitRepo(slug);
      const args = ["diff"];
      if (input.branch && /^[a-z0-9/_.~^-]+$/i.test(input.branch)) {
        args.push(input.branch);
      }
      if (input.pathSpec) {
        args.push("--", input.pathSpec.replace(/^\/+/, ""));
      }
      const { stdout: unstaged } = await execFileAsync("git", args, {
        cwd: root,
        env,
        timeout: 15_000,
        maxBuffer: 2_000_000,
      }).catch(() => ({ stdout: "" }));
      const { stdout: staged } = await execFileAsync("git", ["diff", "--staged"], {
        cwd: root,
        env,
        timeout: 10_000,
        maxBuffer: 1_000_000,
      }).catch(() => ({ stdout: "" }));
      const { stdout: shortStat } = await execFileAsync("git", ["status", "--short"], {
        cwd: root,
        env,
        timeout: 5_000,
      }).catch(() => ({ stdout: "" }));
      return {
        ok: true,
        changedFiles: shortStat.trim() ? shortStat.trim().split("\n") : [],
        diff: [staged, unstaged].filter(Boolean).join("\n").slice(0, 32_000),
      };
    }

    case "branch": {
      await ensureLocalGitRepo(slug);
      if (input.branch && /^[a-z0-9/_.-]+$/i.test(input.branch.trim())) {
        const target = input.branch.trim();
        await execFileAsync("git", ["checkout", "-B", target], { cwd: root, env, timeout: 10_000 });
      }
      const { stdout: listOut } = await execFileAsync("git", ["branch", "--list"], {
        cwd: root,
        env,
        timeout: 5_000,
      }).catch(() => ({ stdout: "" }));
      const { stdout: currOut } = await execFileAsync("git", ["symbolic-ref", "--short", "HEAD"], {
        cwd: root,
        env,
        timeout: 5_000,
      }).catch(() => ({ stdout: "main" }));
      return {
        ok: true,
        currentBranch: currOut.trim() || "main",
        branches: listOut
          .split("\n")
          .map((b) => b.replace(/^\*\s*/, "").trim())
          .filter(Boolean),
      };
    }

    case "commit": {
      await ensureLocalGitRepo(slug);
      if (input.branch && /^[a-z0-9/_.-]+$/i.test(input.branch.trim())) {
        await execFileAsync("git", ["checkout", "-B", input.branch.trim()], { cwd: root, env, timeout: 10_000 });
      }
      await execFileAsync("git", ["add", "-A"], { cwd: root, env, timeout: 15_000 });
      const { stdout: statusOut } = await execFileAsync("git", ["status", "--porcelain"], {
        cwd: root,
        env,
        timeout: 8_000,
      });
      if (!statusOut.trim()) {
        return { ok: true, committed: false, note: "Working tree is already clean; nothing to commit." };
      }
      const msg = (input.message || "Checkpoint commit via Gyra Agent").trim().slice(0, 200);
      await execFileAsync("git", ["commit", "-m", msg], { cwd: root, env, timeout: 15_000 });
      const { stdout: sha } = await execFileAsync("git", ["rev-parse", "--short", "HEAD"], {
        cwd: root,
        env,
        timeout: 5_000,
      });
      return { ok: true, committed: true, commitSha: sha.trim(), message: msg };
    }

    case "push":
    case "commit_push": {
      if (input.action === "commit_push" || input.message) {
        await executeWorkspaceGitWorkflow({ ...input, action: "commit" });
      }
      const status = await getWorkspaceGitStatus(slug);
      if (!status.remoteUrl) {
        return {
          ok: false,
          mode: "local_only",
          committedLocally: input.action === "commit_push",
          error: "Local Git commit succeeded, but no remote 'origin' URL is configured for this workspace.",
        };
      }
      if (!token) {
        return {
          ok: false,
          mode: "local_only",
          committedLocally: input.action === "commit_push",
          error: "Local Git commit succeeded. Add GITHUB_TOKEN via request_env_var / manage_secrets to push to remote.",
        };
      }
      const activeBranch = input.branch?.trim() || status.branch || "main";
      await execFileAsync(
        "git",
        [...buildGitAuthArgs(token), "push", "-u", "origin", activeBranch],
        { cwd: root, env, timeout: 45_000 },
      );
      return { ok: true, pushed: true, branch: activeBranch, remoteUrl: status.remoteUrl };
    }

    case "pull": {
      await ensureLocalGitRepo(slug);
      const status = await getWorkspaceGitStatus(slug);
      if (!status.remoteUrl) {
        return { ok: false, mode: "local_only", error: "No remote 'origin' configured to pull from." };
      }
      const activeBranch = input.branch?.trim() || status.branch || "main";
      const { stdout } = await execFileAsync(
        "git",
        [...buildGitAuthArgs(token), "pull", "--ff-only", "origin", activeBranch],
        { cwd: root, env, timeout: 45_000 },
      );
      return { ok: true, branch: activeBranch, output: stdout.trim().slice(0, 4000) };
    }

    case "clone": {
      if (!input.repo) throw new Error("repo ('owner/name') is required for clone.");
      const cloned = await cloneGitHubRepoToWorkspace(token, input.repo, slug);
      return { ok: true, ...cloned };
    }

    case "create_pr": {
      const status = await getWorkspaceGitStatus(slug);
      if (!token) {
        return {
          ok: false,
          mode: "local_only",
          error: "GITHUB_TOKEN is required to open a GitHub Pull Request. Use request_env_var({ keys: [{ name: 'GITHUB_TOKEN', description: 'GitHub Personal Access Token (repo scope)', required: true }] }).",
        };
      }
      if (!status.repoFullName || !status.branch) {
        throw new Error("Workspace must have a GitHub 'origin' remote before opening a Pull Request.");
      }
      const [owner, repo] = status.repoFullName.split("/");
      const octokit = new Octokit({ auth: token });
      const { data: repoMeta } = await octokit.repos.get({ owner, repo });
      const targetBase = input.base?.trim() || repoMeta.default_branch || "main";
      if (status.branch === targetBase) {
        throw new Error(`Switch to a feature branch first (currently on base branch "${targetBase}").`);
      }
      const { data: pr } = await octokit.pulls.create({
        owner,
        repo,
        title: (input.title || `Update from Gyra (${status.branch})`).trim(),
        body: (input.body || "Automated PR created from Gyra Coding Workspace.").trim(),
        head: status.branch,
        base: targetBase,
      });
      return { ok: true, number: pr.number, url: pr.html_url, head: status.branch, base: targetBase };
    }
  }
}
