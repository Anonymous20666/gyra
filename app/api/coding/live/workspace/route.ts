import { NextRequest, NextResponse } from "next/server";
import { guardCodingRoute } from "@/app/lib/coding/authGuard";
import { listWorkspaceCheckpoints } from "@/app/lib/coding/checkpointEngine";
import { listAvailableSlashCommands } from "@/app/lib/coding/commandDispatcher";
import {
  runtimeControlPreview,
  runtimeListPreviews,
  runtimeWakeSandbox,
} from "@/app/lib/coding/runtimeClient";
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
  duplicateVpsPath,
  editWorkspaceFileOnDisk,
  findProjectOwnerConversation,
  getConversationWorkspace,
  getProjectOwner,
  getUserDefaultProjectSlug,
  getWorkspaceGitStatusOnDisk,
  isProjectOwnedByOtherUser,
  listConversationProjectsOnDisk,
  listSandboxAssetsOnDisk,
  listUserProjectsOnDisk,
  listVpsProjectsOnDisk,
  listWorkspaceDirectoriesOnDisk,
  provisionConversationSandbox,
  readWorkspaceFilesOnDisk,
  registerProjectInConversation,
  renameWorkspaceFileOnDisk,
  restoreWorkspaceSnapshotOnDisk,
  runVpsShellCommand,
  sanitizeProjectSlug,
  writeWorkspaceFileOnDisk,
} from "@/app/lib/coding/vpsFs";
import {
  assertWorkspaceAccess,
  buildAccessDeniedResponse,
} from "@/app/lib/coding/workspaceAccess";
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

    const runningPreviewsAll = await runtimeListPreviews();
    const scopedUserId = guard.ctx.userId;
    const isUnboundAnonymousSession =
      !guard.ctx.scopedProject && !scopedUserId && guard.ctx.authMethod !== "internal";
    const rawProjects = guard.ctx.scopedProject
      ? listVpsProjectsOnDisk().filter(
          (p) => p.slug === sanitizeProjectSlug(guard.ctx.scopedProject!),
        )
      : scopedUserId
        ? listUserProjectsOnDisk(scopedUserId)
        : isUnboundAnonymousSession
          ? listVpsProjectsOnDisk().filter((p) => !getProjectOwner(p.slug))
          : listVpsProjectsOnDisk();
    const allowedSlugs = new Set(rawProjects.map((p) => p.slug));
    const runningPreviews = runningPreviewsAll.filter((p) => allowedSlugs.has(p.slug));
    const allProjects = enrichProjectsWithLiveRuntime(rawProjects, runningPreviews);

    let activeSlug = guard.ctx.scopedProject
      ? sanitizeProjectSlug(guard.ctx.scopedProject)
      : requested
        ? sanitizeProjectSlug(requested)
        : allProjects[0]?.slug ||
          (scopedUserId ? getUserDefaultProjectSlug(scopedUserId) : "gyra-starter");

    if (requested) {
      const accessCheck = assertWorkspaceAccess(guard.ctx, {
        projectSlug: activeSlug,
        conversationId: convId,
        requireMutate: false,
        allowCrossConversation: allowCross,
        autoAttachIfUnowned: true,
      });
      if (!accessCheck.ok) {
        return buildAccessDeniedResponse(accessCheck);
      }
    } else if (scopedUserId && !canUserAccessProject(scopedUserId, activeSlug)) {
      activeSlug = allProjects[0]?.slug || getUserDefaultProjectSlug(scopedUserId);
    } else if (isUnboundAnonymousSession && getProjectOwner(activeSlug)) {
      activeSlug = allProjects[0]?.slug || "gyra-starter";
    }

    if (convId && !requested) {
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
    const slashCommands = listAvailableSlashCommands(activeSlug);
    const checkpoints = listWorkspaceCheckpoints(activeSlug).slice(0, 20);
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
      slashCommands,
      checkpoints,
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
      title?: string;
      environmentMode?: "sandbox" | "vps";
      importFromSlug?: string;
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

    const isProvisioningAction =
      body.action === "create_project" || body.action === "provision_conversation_sandbox";

    if (!isProvisioningAction) {
      const access = assertWorkspaceAccess(guard.ctx, {
        projectSlug: slug,
        conversationId: body.conversationId,
        requireMutate: true,
        allowCrossConversation: body.allowCrossProject,
      });
      if (!access.ok) {
        return buildAccessDeniedResponse(access);
      }
    }

    switch (body.action) {
      case "provision_conversation_sandbox": {
        if (!body.conversationId) {
          return NextResponse.json(
            { ok: false, error: "conversationId is required to provision an isolated sandbox." },
            { status: 400 },
          );
        }
        if (body.importFromSlug) {
          const importAccess = assertWorkspaceAccess(guard.ctx, {
            projectSlug: body.importFromSlug,
            requireMutate: false,
          });
          if (!importAccess.ok) {
            return buildAccessDeniedResponse(importAccess);
          }
        }
        const provisioned = provisionConversationSandbox({
          conversationId: body.conversationId,
          userId: scopedUserId,
          title: body.title,
          environmentMode: body.environmentMode ?? "sandbox",
          importFromSlug: body.importFromSlug,
        });
        const files = readWorkspaceFilesOnDisk(provisioned.project.slug);
        const directories = listWorkspaceDirectoriesOnDisk(provisioned.project.slug);
        const gitStatus = getWorkspaceGitStatusOnDisk(provisioned.project.slug);
        const nextProjectList = scopedUserId
          ? listUserProjectsOnDisk(scopedUserId)
          : guard.ctx.authMethod === "internal"
            ? listVpsProjectsOnDisk()
            : listVpsProjectsOnDisk().filter((p) => !getProjectOwner(p.slug));
        const latestPreviews = (await runtimeListPreviews()).filter((p) =>
          nextProjectList.some((proj) => proj.slug === p.slug),
        );
        return NextResponse.json({
          ok: true,
          created: provisioned.created,
          recovered: provisioned.recovered,
          project: provisioned.project,
          projects: enrichProjectsWithLiveRuntime(nextProjectList, latestPreviews),
          conversationWorkspace: provisioned.record,
          files,
          directories,
          gitStatus,
        });
      }

      case "create_project": {
        const requestedName = body.name || `app-${Date.now().toString().slice(-4)}`;
        const candidateSlug = sanitizeProjectSlug(requestedName);
        if (isProjectOwnedByOtherUser(scopedUserId, candidateSlug)) {
          return NextResponse.json(
            {
              ok: false,
              error: `Project slug "${candidateSlug}" is already owned by another account. Choose a different name.`,
            },
            { status: 403 },
          );
        }
        const created = createVpsProjectOnDisk(requestedName, body.template);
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
          : guard.ctx.authMethod === "internal"
            ? listVpsProjectsOnDisk()
            : listVpsProjectsOnDisk().filter((p) => !getProjectOwner(p.slug));
        const latestPreviews = (await runtimeListPreviews()).filter((p) =>
          nextProjectList.some((proj) => proj.slug === p.slug),
        );
        return NextResponse.json({
          ok: true,
          project: created,
          projects: enrichProjectsWithLiveRuntime(nextProjectList, latestPreviews),
          conversationWorkspace,
          files,
          directories,
        });
      }

      case "duplicate_path": {
        if (!body.path) {
          return NextResponse.json({ ok: false, error: "path is required" }, { status: 400 });
        }
        const dup = duplicateVpsPath(slug, body.path, body.newPath);
        return NextResponse.json({
          ok: true,
          ...dup,
          files: readWorkspaceFilesOnDisk(slug),
          directories: listWorkspaceDirectoriesOnDisk(slug),
          gitStatus: getWorkspaceGitStatusOnDisk(slug),
        });
      }

      case "restart_sandbox": {
        const wake = await runtimeWakeSandbox(slug);
        const restart = await runtimeControlPreview({ slug, action: "restart" });
        return NextResponse.json({
          ok: true,
          sandbox: wake,
          preview: restart.preview,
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
