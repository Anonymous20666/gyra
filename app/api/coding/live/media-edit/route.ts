import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { NextRequest, NextResponse } from "next/server";
import { guardCodingRoute } from "@/app/lib/coding/authGuard";
import {
  canUserAccessProject,
  getUserDefaultProjectSlug,
  resolveProjectRoot,
  sanitizeProjectSlug,
} from "@/app/lib/coding/vpsFs";

export const dynamic = "force-dynamic";

const execFileAsync = promisify(execFile);
const MAX_VIDEO_BYTES = 60 * 1024 * 1024;
const MAX_OVERLAY_BYTES = 12 * 1024 * 1024;

function sanitizeBaseName(raw: string): string {
  const base = path.parse(path.basename(raw || "clip")).name;
  const clean = base.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/^\.+/, "");
  return clean.slice(0, 64) || "clip";
}

async function probeDurationSeconds(filePath: string): Promise<number | null> {
  try {
    const { stdout } = await execFileAsync(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        filePath,
      ],
      { timeout: 10_000 },
    );
    const val = Number.parseFloat(stdout.trim());
    return Number.isFinite(val) && val > 0 ? Math.round(val * 10) / 10 : null;
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  const guard = await guardCodingRoute(req, {
    bucket: "workspace-media-edit",
    limitPerMin: 40,
    requireMutation: true,
  });
  if (!guard.ok) return guard.response;

  const tmpFiles: string[] = [];

  try {
    const form = await req.formData();
    const rawProject = typeof form.get("project") === "string" ? String(form.get("project")) : "";
    const scopedUserId = guard.ctx.userId;
    const fallbackSlug = scopedUserId ? getUserDefaultProjectSlug(scopedUserId) : "gyra-starter";
    const slug = sanitizeProjectSlug(
      rawProject && (!scopedUserId || rawProject !== "gyra-starter") ? rawProject : fallbackSlug,
    );

    if (scopedUserId && !canUserAccessProject(scopedUserId, slug)) {
      return NextResponse.json(
        { ok: false, error: "You do not have permission to edit media in this workspace." },
        { status: 403 },
      );
    }

    const root = resolveProjectRoot(slug);
    const uploadsDir = path.resolve(root, "uploads");
    if (!uploadsDir.startsWith(root + path.sep)) {
      return NextResponse.json({ ok: false, error: "Invalid uploads directory." }, { status: 400 });
    }
    fs.mkdirSync(uploadsDir, { recursive: true });

    const sourcePathField = form.get("sourcePath");
    const fileField = form.get("file");
    let inputAbs = "";
    let sourceName = "clip.mp4";

    if (typeof sourcePathField === "string" && sourcePathField.trim()) {
      const cleanRel = sourcePathField.trim().replace(/^\/+/, "");
      const resolvedSrc = path.resolve(root, cleanRel);
      if (
        !resolvedSrc.startsWith(root + path.sep) ||
        !fs.existsSync(resolvedSrc) ||
        !fs.statSync(resolvedSrc).isFile()
      ) {
        return NextResponse.json(
          { ok: false, error: "Source video file not found in workspace." },
          { status: 404 },
        );
      }
      inputAbs = resolvedSrc;
      sourceName = path.basename(resolvedSrc);
    } else if (fileField && typeof fileField !== "string") {
      if (fileField.size <= 0 || fileField.size > MAX_VIDEO_BYTES) {
        return NextResponse.json(
          { ok: false, error: "Video file must be between 1 B and 60 MB." },
          { status: 400 },
        );
      }
      sourceName = fileField.name || "clip.mp4";
      const ext = path.extname(sourceName).replace(/[^a-zA-Z0-9.]/g, "") || ".mp4";
      const tmpIn = path.join(os.tmpdir(), `gyra-in-${Date.now()}-${Math.random().toString(36).slice(2, 6)}${ext}`);
      fs.writeFileSync(tmpIn, Buffer.from(await fileField.arrayBuffer()));
      tmpFiles.push(tmpIn);
      inputAbs = tmpIn;
    } else {
      return NextResponse.json(
        { ok: false, error: "Provide either 'sourcePath' or multipart 'file'." },
        { status: 400 },
      );
    }

    const rawStart = Number.parseFloat(String(form.get("startSec") ?? "0"));
    const rawEnd = Number.parseFloat(String(form.get("endSec") ?? "0"));
    const startSec = Number.isFinite(rawStart) && rawStart >= 0 ? rawStart : 0;
    const endSec = Number.isFinite(rawEnd) && rawEnd > startSec ? rawEnd : 0;
    const duration = endSec > startSec ? Math.max(0.2, endSec - startSec) : 0;

    const burnOverlay = String(form.get("burnOverlay") ?? "0") === "1";
    const overlayField = form.get("overlay");
    let overlayAbs: string | null = null;
    if (burnOverlay && overlayField && typeof overlayField !== "string" && overlayField.size > 0) {
      if (overlayField.size > MAX_OVERLAY_BYTES) {
        return NextResponse.json({ ok: false, error: "Overlay image too large." }, { status: 413 });
      }
      const tmpOv = path.join(os.tmpdir(), `gyra-ov-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.png`);
      fs.writeFileSync(tmpOv, Buffer.from(await overlayField.arrayBuffer()));
      tmpFiles.push(tmpOv);
      overlayAbs = tmpOv;
    }

    const outName = `edited-${sanitizeBaseName(sourceName)}-${Date.now().toString(36).slice(-5)}.mp4`;
    const outAbs = path.resolve(uploadsDir, outName);
    if (!outAbs.startsWith(uploadsDir + path.sep)) {
      return NextResponse.json({ ok: false, error: "Invalid output path." }, { status: 400 });
    }

    const ffArgs: string[] = ["-y"];
    if (startSec > 0) {
      ffArgs.push("-ss", startSec.toFixed(3));
    }
    ffArgs.push("-i", inputAbs);
    if (overlayAbs) {
      ffArgs.push("-i", overlayAbs);
    }
    if (duration > 0) {
      ffArgs.push("-t", duration.toFixed(3));
    }

    if (overlayAbs) {
      ffArgs.push(
        "-filter_complex",
        "[1:v][0:v]scale2ref[ov][base];[base][ov]overlay=0:0:eof_action=repeat,scale=trunc(iw/2)*2:trunc(ih/2)*2",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "23",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-movflags",
        "+faststart",
      );
    } else {
      ffArgs.push(
        "-vf",
        "scale=trunc(iw/2)*2:trunc(ih/2)*2",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "22",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-movflags",
        "+faststart",
      );
    }
    ffArgs.push(outAbs);

    await execFileAsync("ffmpeg", ffArgs, { timeout: 45_000 });

    if (!fs.existsSync(outAbs)) {
      return NextResponse.json({ ok: false, error: "FFmpeg did not produce an output video." }, { status: 500 });
    }

    const stat = fs.statSync(outAbs);
    const outDuration = await probeDurationSeconds(outAbs);
    const relPath = `uploads/${outName}`;
    const rawUrl = `/api/coding/live/raw/${encodeURIComponent(slug)}/uploads/${encodeURIComponent(outName)}`;

    return NextResponse.json({
      ok: true,
      project: slug,
      path: relPath,
      name: outName,
      url: rawUrl,
      byteSize: stat.size,
      durationSec: outDuration ?? (duration > 0 ? Math.round(duration * 10) / 10 : null),
      burnedOverlay: Boolean(overlayAbs),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Video edit failed";
    return NextResponse.json({ ok: false, error: msg.slice(0, 320) }, { status: 500 });
  } finally {
    for (const f of tmpFiles) {
      try {
        if (fs.existsSync(f)) fs.unlinkSync(f);
      } catch {
        // ignore temp cleanup errors
      }
    }
  }
}
