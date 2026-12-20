import { NextRequest, NextResponse } from "next/server";
import { guardCodingRoute } from "@/app/lib/coding/authGuard";
import {
  clearEncryptedGitHubToken,
  cloneGitHubRepoToWorkspace,
  commentOnGitHubIssue,
  commitAndPushWorkspace,
  createGitHubIssue,
  createGitHubPullRequest,
  getGitHubAccountInfo,
  getGitHubPullRequestDiff,
  getWorkspaceCommitHistory,
  getWorkspaceGitStatus,
  listGitHubIssues,
  listGitHubPullRequests,
  listGitHubRepositories,
  listWorkspaceBranches,
  resolveGitHubToken,
  reviewGitHubPullRequest,
  saveEncryptedGitHubToken,
} from "@/app/lib/coding/devPack";
import { executeWorkspaceGitWorkflow } from "@/app/lib/coding/gitSafety";
import {
  assignProjectOwner,
  isProjectOwnedByOtherUser,
  listUserProjectsOnDisk,
  listVpsProjectsOnDisk,
  sanitizeProjectSlug,
} from "@/app/lib/coding/vpsFs";
import {
  assertWorkspaceAccess,
  buildAccessDeniedResponse,
} from "@/app/lib/coding/workspaceAccess";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const guard = await guardCodingRoute(req, { bucket: "devpack-gh-read", limitPerMin: 90 });
  if (!guard.ok) return guard.response;
  try {
    const project = sanitizeProjectSlug(req.nextUrl.searchParams.get("project") || "gyra-starter");
    const access = assertWorkspaceAccess(guard.ctx, {
      projectSlug: project,
      requireMutate: false,
      autoAttachIfUnowned: false,
    });
    if (!access.ok) return buildAccessDeniedResponse(access);
    const query = req.nextUrl.searchParams.get("q") || "";
    const includeDetails = req.nextUrl.searchParams.get("details") === "1";
    const { token, source } = resolveGitHubToken(req, guard.ctx.userId);
    const oauthConfigured = Boolean(
      process.env.GITHUB_CLIENT_ID?.trim() && process.env.GITHUB_CLIENT_SECRET?.trim(),
    );

    const [gitStatus, branches, history] = await Promise.all([
      getWorkspaceGitStatus(project),
      listWorkspaceBranches(project),
      getWorkspaceCommitHistory(project, 20),
    ]);

    if (!token) {
      return NextResponse.json({
        ok: true,
        connected: false,
        oauthConfigured,
        tokenSource: null,
        account: null,
        repos: [],
        gitStatus: { ...gitStatus, changes: gitStatus.changedFiles },
        branches: branches.branches,
        history,
        pullRequests: [],
        issues: [],
      });
    }

    try {
      const [account, repos, pullRequests, issues] = await Promise.all([
        getGitHubAccountInfo(token),
        listGitHubRepositories(token, query),
        includeDetails && gitStatus.repoFullName
          ? listGitHubPullRequests(token, project, "open").catch(() => [])
          : Promise.resolve([]),
        includeDetails && gitStatus.repoFullName
          ? listGitHubIssues(token, project, "open").catch(() => [])
          : Promise.resolve([]),
      ]);
      return NextResponse.json({
        ok: true,
        connected: true,
        oauthConfigured,
        tokenSource: source,
        account,
        repos,
        gitStatus: { ...gitStatus, changes: gitStatus.changedFiles },
        branches: branches.branches,
        history,
        pullRequests,
        issues,
      });
    } catch (err) {
      return NextResponse.json(
        {
          ok: false,
          connected: false,
          oauthConfigured,
          tokenSource: source,
          account: null,
          repos: [],
          gitStatus: { ...gitStatus, changes: gitStatus.changedFiles },
          branches: branches.branches,
          history,
          error:
            err instanceof Error
              ? `GitHub authentication failed: ${err.message}`
              : "Invalid or expired GitHub token.",
        },
        { status: 401 },
      );
    }
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "GitHub status check failed." },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  const guard = await guardCodingRoute(req, {
    bucket: "devpack-gh-mutate",
    limitPerMin: 35,
    requireMutation: true,
  });
  if (!guard.ok) return guard.response;
  try {
    const body = (await req.json()) as {
      action?:
        | "save_token"
        | "disconnect"
        | "clone"
        | "branch"
        | "pull"
        | "commit_push"
        | "create_pr"
        | "list_prs"
        | "pr_diff"
        | "review_pr"
        | "list_issues"
        | "create_issue"
        | "comment_issue";
      token?: string;
      project?: string;
      repo?: string;
      targetSlug?: string;
      message?: string;
      branch?: string;
      title?: string;
      prBody?: string;
      body?: string;
      base?: string;
      pullNumber?: number;
      issueNumber?: number;
      reviewEvent?: "APPROVE" | "REQUEST_CHANGES" | "COMMENT";
    };

    if (body.action === "save_token") {
      const rawTok = (body.token || "").trim();
      if (!rawTok) {
        return NextResponse.json({ ok: false, error: "GitHub token is required." }, { status: 400 });
      }
      const account = await getGitHubAccountInfo(rawTok);
      saveEncryptedGitHubToken(guard.ctx.userId || "default", rawTok);
      return NextResponse.json({ ok: true, connected: true, account });
    }

    if (body.action === "disconnect") {
      clearEncryptedGitHubToken(guard.ctx.userId || "default");
      return NextResponse.json({ ok: true, connected: false });
    }

    const { token } = resolveGitHubToken(req, guard.ctx.userId);
    const project = sanitizeProjectSlug(body.project || "gyra-starter");

    if (body.action === "clone") {
      if (!body.repo?.trim()) {
        return NextResponse.json({ ok: false, error: "Repository (owner/repo) is required." }, { status: 400 });
      }
      const desiredSlug = body.targetSlug
        ? sanitizeProjectSlug(body.targetSlug)
        : sanitizeProjectSlug(body.repo.split("/").pop() || "repo");
      if (isProjectOwnedByOtherUser(guard.ctx.userId, desiredSlug)) {
        return NextResponse.json(
          { ok: false, error: `Workspace slug "${desiredSlug}" belongs to another account.` },
          { status: 403 },
        );
      }
      const cloned = await cloneGitHubRepoToWorkspace(token, body.repo, body.targetSlug);
      if (guard.ctx.userId) {
        assignProjectOwner(cloned.slug, guard.ctx.userId);
      }
      const st = await getWorkspaceGitStatus(cloned.slug);
      return NextResponse.json({
        ok: true,
        ...cloned,
        projects: guard.ctx.userId ? listUserProjectsOnDisk(guard.ctx.userId) : listVpsProjectsOnDisk(),
        gitStatus: { ...st, changes: st.changedFiles },
      });
    }

    const access = assertWorkspaceAccess(guard.ctx, {
      projectSlug: project,
      requireMutate: true,
      autoAttachIfUnowned: false,
    });
    if (!access.ok) return buildAccessDeniedResponse(access);

    if (body.action === "branch") {
      const res = await executeWorkspaceGitWorkflow({
        slug: project,
        action: "branch",
        branch: body.branch,
        vaultGithubToken: token,
      });
      const st = await getWorkspaceGitStatus(project);
      return NextResponse.json({ ...res, gitStatus: { ...st, changes: st.changedFiles } });
    }

    if (body.action === "pull") {
      const res = await executeWorkspaceGitWorkflow({
        slug: project,
        action: "pull",
        branch: body.branch,
        vaultGithubToken: token,
      });
      const st = await getWorkspaceGitStatus(project);
      return NextResponse.json({ ...res, gitStatus: { ...st, changes: st.changedFiles } });
    }

    if (!token) {
      return NextResponse.json(
        { ok: false, error: "Connect your GitHub account (OAuth or Personal Access Token) first." },
        { status: 401 },
      );
    }

    if (body.action === "commit_push") {
      const pushed = await commitAndPushWorkspace(
        token,
        project,
        body.message || "Update workspace via Vinsin",
        body.branch,
      );
      const st = await getWorkspaceGitStatus(project);
      return NextResponse.json({
        ok: true,
        ...pushed,
        gitStatus: { ...st, changes: st.changedFiles },
      });
    }

    if (body.action === "create_pr") {
      const pr = await createGitHubPullRequest(
        token,
        project,
        body.title || "Update from Vinsin",
        body.prBody ?? body.body,
        body.base,
      );
      return NextResponse.json({ ok: true, pr, url: pr.url, number: pr.number });
    }

    if (body.action === "list_prs") {
      const pullRequests = await listGitHubPullRequests(token, project, "open");
      return NextResponse.json({ ok: true, pullRequests });
    }

    if (body.action === "pr_diff" && body.pullNumber) {
      const detail = await getGitHubPullRequestDiff(token, project, body.pullNumber);
      return NextResponse.json({ ok: true, detail });
    }

    if (body.action === "review_pr" && body.pullNumber) {
      const review = await reviewGitHubPullRequest(
        token,
        project,
        body.pullNumber,
        body.reviewEvent || "COMMENT",
        body.body || "",
      );
      return NextResponse.json({ ok: true, review });
    }

    if (body.action === "list_issues") {
      const issues = await listGitHubIssues(token, project, "open");
      return NextResponse.json({ ok: true, issues });
    }

    if (body.action === "create_issue") {
      const issue = await createGitHubIssue(token, project, body.title || "Issue", body.body);
      return NextResponse.json({ ok: true, issue });
    }

    if (body.action === "comment_issue" && body.issueNumber) {
      const comment = await commentOnGitHubIssue(token, project, body.issueNumber, body.body || "");
      return NextResponse.json({ ok: true, comment });
    }

    return NextResponse.json({ ok: false, error: "Unsupported GitHub action." }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "GitHub operation failed." },
      { status: 400 },
    );
  }
}
