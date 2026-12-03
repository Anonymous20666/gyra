import { NextRequest, NextResponse } from "next/server";
import {
  createVpsProjectOnDisk,
  deleteWorkspaceFileOnDisk,
  detectLiveLlmStatus,
  listVpsProjectsOnDisk,
  readWorkspaceFilesOnDisk,
  renameWorkspaceFileOnDisk,
  runVpsShellCommand,
  sanitizeProjectSlug,
  writeWorkspaceFileOnDisk,
} from "@/app/lib/coding/vpsFs";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const projects = listVpsProjectsOnDisk();
    const requested = req.nextUrl.searchParams.get("project");
    const activeSlug = requested
      ? sanitizeProjectSlug(requested)
      : projects[0]?.slug || "gyra-starter";
    const files = readWorkspaceFilesOnDisk(activeSlug);
    const llm = detectLiveLlmStatus();

    return NextResponse.json({
      ok: true,
      activeProjectSlug: activeSlug,
      projects,
      files,
      llm,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to load VPS workspace" },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action?: string;
      project?: string;
      name?: string;
      path?: string;
      newPath?: string;
      content?: string;
      command?: string;
    };

    const slug = sanitizeProjectSlug(body.project || "gyra-starter");

    switch (body.action) {
      case "create_project": {
        const created = createVpsProjectOnDisk(body.name || `app-${Date.now().toString().slice(-4)}`);
        const files = readWorkspaceFilesOnDisk(created.slug);
        return NextResponse.json({
          ok: true,
          project: created,
          projects: listVpsProjectsOnDisk(),
          files,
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
        });
      }

      case "rename_file": {
        if (!body.path || !body.newPath) {
          return NextResponse.json({ ok: false, error: "path and newPath are required" }, { status: 400 });
        }
        const nextPath = renameWorkspaceFileOnDisk(slug, body.path, body.newPath);
        return NextResponse.json({
          ok: true,
          path: nextPath,
          files: readWorkspaceFilesOnDisk(slug),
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
        });
      }

      default:
        return NextResponse.json(
          { ok: false, error: `Unsupported action: ${body.action}` },
          { status: 400 },
        );
    }
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "VPS action failed" },
      { status: 500 },
    );
  }
}
