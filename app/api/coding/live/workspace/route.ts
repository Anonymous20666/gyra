import { NextRequest, NextResponse } from "next/server";
import { guardCodingRoute } from "@/app/lib/coding/authGuard";
import { runtimeListPreviews } from "@/app/lib/coding/runtimeClient";
import { readPersistedProjectThreads } from "@/app/lib/coding/threadStore";
import type { PublicPreviewStatus } from "@/app/lib/coding/processManager";
import {
  assertConversationProjectAccess,
  assignProjectOwner,
  canUserAccessProject,
  copyWorkspaceFileOnDisk,
  createVpsProjectOnDisk,
  createWorkspaceDirectoryOnDisk,
  deleteWorkspaceFileOnDisk,
  detectLiveLlmStatus,
  editWorkspaceFileOnDisk,
  findProjectOwnerConversation,
  getConversationWorkspace,
  getUserDefaultProjectSlug,
  getWorkspaceGitStatusOnDisk,
  listConversationProjectsOnDisk,
  listSandboxAssetsOnDisk,
  listUserProjectsOnDisk,
  listVpsProjectsOnDisk,
  listWorkspaceDirectoriesOnDisk,
  readWorkspaceFilesOnDisk,
  registerProjectInConversation,
  renameWorkspaceFileOnDisk,
  restoreWorkspaceSnapshotOnDisk,
  runVpsShellCommand,
  sanitizeProjectSlug,
  writeWorkspaceFileOnDisk,
} from "@/app/lib/coding/vpsFs";
import { searchWorkspaceCode } from "@/app/lib/coding/workspaceIntel";
import type { VpsProjectSummary } from "@/src/lib/demoTypes";

export const dynamic = "force-dynamic";

function enrichProjectsWithLiveRuntime(
  projects: VpsProjectSummary[],
  runningPreviews: PublicPreviewStatus[],
): VpsProjectSummary[] {
  const runningMap = new Map(runningPreviews.map((p) => [p.slug, p]));
  return projects.map((proj) => {
    const live = runningMap.get(proj.slug);
    if (live && live.running) {
      return {
        ...proj,
        port: live.port ?? proj.port,
        status: "running",
      };
    }
    return {
      ...proj,
      status: "idle",
    };
  });
}

export async function GET(req: NextRequest) {
  const guard = await guardCodingRoute(req, { bucket: "workspace-read", limitPerMin: 180 });
  if (!guard.ok) return guard.response;

  try {
    const convId = req.nextUrl.searchParams.get("conversationId");
    const scopeOnly = req.nextUrl.searchParams.get("scope") === "conversation";
    const requested = req.nextUrl.searchParams.get("project");
    const allowCross = req.nextUrl.searchParams.get("allowCrossProject") === "1";
    const includeThreads = req.nextUrl.searchParams.get("includeThreads") === "1";

    const runningPreviews = await runtimeListPreviews();
    const scopedUserId = guard.ctx.userId;
    const rawProjects = scopedUserId
      ? listUserProjectsOnDisk(scopedUserId)
      : listVpsProjectsOnDisk();
    const allProjects = enrichProjectsWithLiveRuntime(rawProjects, runningPreviews);

    let activeSlug = requested
      ? sanitizeProjectSlug(requested)
      : allProjects[0]?.slug ||
        (scopedUserId ? getUserDefaultProjectSlug(scopedUserId) : "gyra-starter");

    if (scopedUserId && !canUserAccessProject(scopedUserId, activeSlug)) {
      activeSlug = allProjects[0]?.slug || getUserDefaultProjectSlug(scopedUserId);
    }

    if (convId) {
      assertConversationProjectAccess(convId, activeSlug, {
        allowCrossProject: allowCross,
        autoAttachIfUnowned: true,
      });
    }

    const projects = scopeOnly && convId
      ? enrichProjectsWithLiveRuntime(
          listConversationProjectsOnDisk(convId, activeSlug),
          runningPreviews,
        )
      : allProjects;

    const files = readWorkspaceFilesOnDisk(activeSlug);
    const directories = listWorkspaceDirectoriesOnDisk(activeSlug);
    const gitStatus = getWorkspaceGitStatusOnDisk(activeSlug);
    const conversationWorkspace = convId ? getConversationWorkspace(convId, activeSlug) : null;
    const ownerConversationWorkspace = findProjectOwnerConversation(activeSlug);
    const llm = detectLiveLlmStatus();
    const threads = includeThreads
      ? readPersistedProjectThreads(activeSlug, scopedUserId)
      : undefined;

    return NextResponse.json({
      ok: true,
      activeProjectSlug: activeSlug,
      projects,
      files,
      directories,
      gitStatus,
      conversationWorkspace,
      ownerConversationWorkspace,
      runningPreviews,
      llm,
      ...(threads ? { threads } : {}),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to load VPS workspace";
    const isForbidden = msg.includes("Workspace isolation boundary");
    return NextResponse.json({ ok: false, error: msg }, { status: isForbidden ? 403 : 500 });
  }
}

export async function POST(req: NextRequest) {
  const guard = await guardCodingRoute(req, {
    bucket: "workspace-mutate",
    limitPerMin: 150,
    requireMutation: true,
  });
  if (!guard.ok) return guard.response;

  try {
    const body = (await req.json()) as {
      action?: string;
      project?: string;
      conversationId?: string;
      allowCrossProject?: boolean;
      name?: string;
      template?: "web_app" | "api_service" | "crawler_bot";
      path?: string;
      newPath?: string;
      fromProject?: string;
      content?: string;
      edits?: Array<{ find: string; replace: string }>;
      command?: string;
      query?: string;
      folder?: string;
      kind?: string;
      snapshotFiles?: Record<string, string>;
      existingPaths?: string[];
    };

    const scopedUserId = guard.ctx.userId;
    const fallbackSlug = scopedUserId
      ? getUserDefaultProjectSlug(scopedUserId)
      : "gyra-starter";
    const slug = sanitizeProjectSlug(
      body.project && (!scopedUserId || body.project !== "gyra-starter")
        ? body.project
        : fallbackSlug,
    );

    if (scopedUserId && body.action !== "create_project" && !canUserAccessProject(scopedUserId, slug)) {
      return NextResponse.json(
        { ok: false, error: "You do not have permission to modify this workspace." },
        { status: 403 },
      );
    }

    if (body.action !== "create_project" && body.conversationId) {
      assertConversationProjectAccess(body.conversationId, slug, {
        allowCrossProject: body.allowCrossProject,
      });
    }

    switch (body.action) {
      case "create_project": {
        const requestedName = body.name || `app-${Date.now().toString().slice(-4)}`;
        const effectiveName =
          scopedUserId && !requestedName.startsWith(`ws-${scopedUserId.slice(0, 6)}`)
            ? requestedName
            : requestedName;
        const created = createVpsProjectOnDisk(effectiveName, body.template);
        if (scopedUserId) {
          assignProjectOwner(created.slug, scopedUserId);
        }
        const conversationWorkspace = body.conversationId
          ? registerProjectInConversation(body.conversationId, created.slug, { setActive: true })
          : null;
        const files = readWorkspaceFilesOnDisk(created.slug);
        const directories = listWorkspaceDirectoriesOnDisk(created.slug);
        const nextProjectList = scopedUserId
          ? listUserProjectsOnDisk(scopedUserId)
          : listVpsProjectsOnDisk();
        const latestPreviews = await runtimeListPreviews();
        return NextResponse.json({
          ok: true,
          project: created,
          projects: enrichProjectsWithLiveRuntime(nextProjectList, latestPreviews),
          conversationWorkspace,
          files,
          directories,
        });
      }

      case "authorize_cross_project": {
        if (!body.conversationId) {
          return NextResponse.json({ ok: false, error: "conversationId is required" }, { status: 400 });
        }
        const conversationWorkspace = registerProjectInConversation(body.conversationId, slug, {
          setActive: false,
          allowCrossWorkspaceAccess: Boolean(body.allowCrossProject),
        });
        return NextResponse.json({
          ok: true,
          conversationWorkspace,
        });
      }

      case "create_directory": {
        if (!body.path) {
          return NextResponse.json({ ok: false, error: "path is required" }, { status: 400 });
        }
        const dirPath = createWorkspaceDirectoryOnDisk(slug, body.path);
        return NextResponse.json({
          ok: true,
          path: dirPath,
          files: readWorkspaceFilesOnDisk(slug),
          directories: listWorkspaceDirectoriesOnDisk(slug),
        });
      }

      case "edit_file": {
        if (!body.path || !Array.isArray(body.edits)) {
          return NextResponse.json({ ok: false, error: "path and edits[] are required" }, { status: 400 });
        }
        const info = editWorkspaceFileOnDisk(slug, body.path, body.edits);
        return NextResponse.json({
          ok: true,
          ...info,
          files: readWorkspaceFilesOnDisk(slug),
          directories: listWorkspaceDirectoriesOnDisk(slug),
          gitStatus: getWorkspaceGitStatusOnDisk(slug),
        });
      }

      case "write_file": {
        if (!body.path) {
          return NextResponse.json({ ok: false, error: "path is required" }, { status: 400 });
        }
        const info = writeWorkspaceFileOnDisk(slug, body.path, body.content ?? "");
        return NextResponse.json({
          ok: true,
          ...info,
          files: readWorkspaceFilesOnDisk(slug),
          directories: listWorkspaceDirectoriesOnDisk(slug),
          gitStatus: getWorkspaceGitStatusOnDisk(slug),
        });
      }

      case "delete_file": {
        if (!body.path) {
          return NextResponse.json({ ok: false, error: "path is required" }, { status: 400 });
        }
        deleteWorkspaceFileOnDisk(slug, body.path);
        return NextResponse.json({
          ok: true,
          files: readWorkspaceFilesOnDisk(slug),
          directories: listWorkspaceDirectoriesOnDisk(slug),
          gitStatus: getWorkspaceGitStatusOnDisk(slug),
        });
      }

      case "rename_file":
      case "move_file": {
        if (!body.path || !body.newPath) {
          return NextResponse.json({ ok: false, error: "path and newPath are required" }, { status: 400 });
        }
        const nextPath = renameWorkspaceFileOnDisk(slug, body.path, body.newPath);
        return NextResponse.json({
          ok: true,
          path: nextPath,
          files: readWorkspaceFilesOnDisk(slug),
          directories: listWorkspaceDirectoriesOnDisk(slug),
          gitStatus: getWorkspaceGitStatusOnDisk(slug),
        });
      }

      case "copy_file": {
        if (!body.path || !body.newPath) {
          return NextResponse.json({ ok: false, error: "path and newPath are required" }, { status: 400 });
        }
        const fromSlug = body.fromProject ? sanitizeProjectSlug(body.fromProject) : slug;
        if (scopedUserId && fromSlug !== slug && !canUserAccessProject(scopedUserId, fromSlug)) {
          return NextResponse.json({ ok: false, error: "No permission to read source project." }, { status: 403 });
        }
        const copied = copyWorkspaceFileOnDisk(slug, body.path, body.newPath, fromSlug);
        return NextResponse.json({
          ok: true,
          ...copied,
          files: readWorkspaceFilesOnDisk(slug),
          directories: listWorkspaceDirectoriesOnDisk(slug),
          gitStatus: getWorkspaceGitStatusOnDisk(slug),
        });
      }

      case "list_assets": {
        const result = listSandboxAssetsOnDisk(slug, {
          folder: body.folder,
          kind: body.kind,
        });
        return NextResponse.json({ ok: true, ...result });
      }

      case "restore_snapshot": {
        const restored = restoreWorkspaceSnapshotOnDisk(
          slug,
          body.snapshotFiles ?? {},
          Array.isArray(body.existingPaths) ? body.existingPaths : undefined,
        );
        return NextResponse.json({
          ok: true,
          ...restored,
          files: readWorkspaceFilesOnDisk(slug),
          directories: listWorkspaceDirectoriesOnDisk(slug),
          gitStatus: getWorkspaceGitStatusOnDisk(slug),
        });
      }

      case "search_workspace": {
        if (!body.query?.trim()) {
          return NextResponse.json({ ok: true, query: "", totalMatches: 0, matches: [] });
        }
        const result = await searchWorkspaceCode(slug, body.query.trim());
        return NextResponse.json({
          ok: true,
          ...result,
        });
      }

      case "exec_command": {
        if (!body.command?.trim()) {
          return NextResponse.json({ ok: false, error: "command is required" }, { status: 400 });
        }
        const result = await runVpsShellCommand(slug, body.command);
        return NextResponse.json({
          ok: true,
          ...result,
          files: readWorkspaceFilesOnDisk(slug),
          directories: listWorkspaceDirectoriesOnDisk(slug),
          gitStatus: getWorkspaceGitStatusOnDisk(slug),
        });
      }

      default:
        return NextResponse.json(
          { ok: false, error: `Unsupported action: ${body.action}` },
          { status: 400 },
        );
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "VPS action failed";
    const isForbidden = msg.includes("Workspace isolation boundary");
    return NextResponse.json({ ok: false, error: msg }, { status: isForbidden ? 403 : 500 });
  }
}
