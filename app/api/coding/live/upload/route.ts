import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { guardCodingRoute } from "@/app/lib/coding/authGuard";
import {
  canUserAccessProject,
  getUserDefaultProjectSlug,
  resolveProjectRoot,
  sanitizeProjectSlug,
} from "@/app/lib/coding/vpsFs";

export const dynamic = "force-dynamic";

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB ceiling per uploaded media file

function sanitizeUploadFileName(rawName: string): string {
  const base = path.basename(rawName || "upload.bin").replace(/[\0/\\]/g, "");
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/^\.+/, "");
  return cleaned.slice(0, 120) || `upload-${Date.now()}.bin`;
}

export async function POST(req: NextRequest): Promise<Response> {
  const guard = await guardCodingRoute(req, {
    bucket: "workspace-upload",
    limitPerMin: 60,
    requireMutation: true,
  });
  if (!guard.ok) return guard.response;

  try {
    const form = await req.formData();
    const fileField = form.get("file");
    if (!fileField || typeof fileField === "string") {
      return NextResponse.json(
        { ok: false, error: "Missing multipart 'file' field." },
        { status: 400 },
      );
    }

    const rawProject = typeof form.get("project") === "string" ? String(form.get("project")) : "";
    const scopedUserId = guard.ctx.userId;
    const fallbackSlug = scopedUserId ? getUserDefaultProjectSlug(scopedUserId) : "gyra-starter";
    const slug = sanitizeProjectSlug(
      rawProject && (!scopedUserId || rawProject !== "gyra-starter") ? rawProject : fallbackSlug,
    );

    if (scopedUserId && !canUserAccessProject(scopedUserId, slug)) {
      return NextResponse.json(
        { ok: false, error: "You do not have permission to upload into this workspace." },
        { status: 403 },
      );
    }

    if (fileField.size <= 0) {
      return NextResponse.json({ ok: false, error: "Uploaded file is empty." }, { status: 400 });
    }
    if (fileField.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { ok: false, error: "File exceeds the 50 MB workspace upload limit." },
        { status: 413 },
      );
    }

    const safeName = sanitizeUploadFileName(fileField.name);
    if (safeName.startsWith(".env")) {
      return NextResponse.json(
        { ok: false, error: "Uploading .env files directly is blocked; use Secrets Vault." },
        { status: 400 },
      );
    }

    const root = resolveProjectRoot(slug);
    const uploadsDir = path.resolve(root, "uploads");
    if (!uploadsDir.startsWith(root + path.sep)) {
      return NextResponse.json({ ok: false, error: "Invalid upload directory." }, { status: 400 });
    }
    fs.mkdirSync(uploadsDir, { recursive: true });

    // Avoid overwriting an existing file with the same name by appending a short suffix if needed
    const parsed = path.parse(safeName);
    let targetName = safeName;
    let targetAbs = path.resolve(uploadsDir, targetName);
    if (fs.existsSync(targetAbs)) {
      const suffix = Date.now().toString(36).slice(-4);
      targetName = `${parsed.name}-${suffix}${parsed.ext}`;
      targetAbs = path.resolve(uploadsDir, targetName);
    }

    if (!targetAbs.startsWith(uploadsDir + path.sep)) {
      return NextResponse.json({ ok: false, error: "Invalid upload target path." }, { status: 400 });
    }

    const arrayBuffer = await fileField.arrayBuffer();
    fs.writeFileSync(targetAbs, Buffer.from(arrayBuffer));

    const relPath = `uploads/${targetName}`;
    return NextResponse.json({
      ok: true,
      project: slug,
      path: relPath,
      name: targetName,
      sizeBytes: fileField.size,
      mimeType: fileField.type || "application/octet-stream",
      rawUrl: `/api/coding/live/raw/${slug}/${relPath}`,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Upload failed.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
