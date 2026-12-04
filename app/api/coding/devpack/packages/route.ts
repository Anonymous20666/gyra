import { NextRequest, NextResponse } from "next/server";
import {
  installWorkspacePackages,
  readWorkspacePackages,
  removeWorkspacePackages,
  searchNpmRegistry,
} from "@/app/lib/coding/devPack";
import { sanitizeProjectSlug } from "@/app/lib/coding/vpsFs";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const project = sanitizeProjectSlug(req.nextUrl.searchParams.get("project") || "gyra-starter");
    const q = req.nextUrl.searchParams.get("q") || "";

    const [installed, searchResults] = await Promise.all([
      Promise.resolve(readWorkspacePackages(project)),
      q.trim() ? searchNpmRegistry(q) : Promise.resolve([]),
    ]);

    return NextResponse.json({
      ok: true,
      project,
      installed,
      searchResults,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Package lookup failed." },
      { status: 400 },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action?: "install" | "remove";
      project?: string;
      packages?: string[];
      dev?: boolean;
    };

    const project = sanitizeProjectSlug(body.project || "gyra-starter");
    const pkgs = Array.isArray(body.packages) ? body.packages : [];

    if (body.action === "install") {
      const res = await installWorkspacePackages(project, pkgs, Boolean(body.dev));
      return NextResponse.json({ ok: true, ...res });
    }

    if (body.action === "remove") {
      const res = await removeWorkspacePackages(project, pkgs);
      return NextResponse.json({ ok: true, ...res });
    }

    return NextResponse.json({ ok: false, error: "Unsupported package action." }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Package operation failed." },
      { status: 400 },
    );
  }
}
