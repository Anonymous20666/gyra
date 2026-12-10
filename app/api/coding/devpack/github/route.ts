import { NextRequest, NextResponse } from "next/server";
import { guardCodingRoute } from "@/app/lib/coding/authGuard";
import {
  cloneGitHubRepoToWorkspace,
  commitAndPushWorkspace,
  createGitHubPullRequest,
  getGitHubAccountInfo,
  getWorkspaceGitStatus,
  listGitHubRepositories,
  resolveGitHubToken,
} from "@/app/lib/coding/devPack";
import { listVpsProjectsOnDisk, sanitizeProjectSlug } from "@/app/lib/coding/vpsFs";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const guard = await guardCodingRoute(req, { bucket: "devpack-gh-read", limitPerMin: 60 });
  if (!guard.ok) return guard.response;
  try {
    const project = sanitizeProjectSlug(req.nextUrl.searchParams.get("project") || "gyra-starter");
    const query = req.nextUrl.searchParams.get("q") || "";
    const { token, source } = resolveGitHubToken(req);

    const gitStatus = await getWorkspaceGitStatus(project);
    if (!token) {
      return NextResponse.json({
        ok: true,
        connected: false,
        tokenSource: null,
        account: null,
        repos: [],
        gitStatus,
      });
    }

    try {
      const [account, repos] = await Promise.all([
        getGitHubAccountInfo(token),
        listGitHubRepositories(token, query),
      ]);
      return NextResponse.json({
        ok: true,
        connected: true,
        tokenSource: source,
        account,
        repos,
        gitStatus,
      });
    } catch (err) {
      return NextResponse.json(
        {
          ok: false,
          connected: false,
          tokenSource: source,
          account: null,
          repos: [],
          gitStatus,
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
    limitPerMin: 25,
    requireMutation: true,
  });
  if (!guard.ok) return guard.response;
  try {
    const body = (await req.json()) as {
      action?: "clone" | "commit_push" | "create_pr";
      project?: string;
      repo?: string;
      targetSlug?: string;
      message?: string;
      branch?: string;
      title?: string;
      prBody?: string;
      base?: string;
    };

    const { token } = resolveGitHubToken(req);
    const project = sanitizeProjectSlug(body.project || "gyra-starter");

    if (body.action === "clone") {
      if (!body.repo?.trim()) {
        return NextResponse.json({ ok: false, error: "Repository (owner/repo) is required." }, { status: 400 });
      }
      const cloned = await cloneGitHubRepoToWorkspace(token, body.repo, body.targetSlug);
      return NextResponse.json({
        ok: true,
        ...cloned,
        projects: listVpsProjectsOnDisk(),
        gitStatus: await getWorkspaceGitStatus(cloned.slug),
      });
    }

    if (!token) {
      return NextResponse.json(
        { ok: false, error: "Connect a GitHub personal access token first to push or open Pull Requests." },
        { status: 401 },
      );
    }

    if (body.action === "commit_push") {
      const pushed = await commitAndPushWorkspace(
        token,
        project,
        body.message || "Update workspace via Gyra",
        body.branch,
      );
      return NextResponse.json({
        ok: true,
        ...pushed,
        gitStatus: await getWorkspaceGitStatus(project),
      });
    }

    if (body.action === "create_pr") {
      const pr = await createGitHubPullRequest(
        token,
        project,
        body.title || "Update from Gyra",
        body.prBody,
        body.base,
      );
      return NextResponse.json({ ok: true, pr });
    }

    return NextResponse.json({ ok: false, error: "Unsupported GitHub action." }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "GitHub operation failed." },
      { status: 400 },
    );
  }
}
