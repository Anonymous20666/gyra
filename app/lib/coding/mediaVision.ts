import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { ResolvedModelRoute } from "@/app/lib/coding/modelRouter";
import { resolveProjectRoot, sanitizeProjectSlug } from "@/app/lib/coding/vpsFs";

const execFileAsync = promisify(execFile);

export interface VisionInspectionResult {
  ok: boolean;
  path: string;
  rawUrl: string;
  modelUsed?: string;
  analysis: string;
  frameCount?: number;
  durationSec?: number | null;
  width?: number | null;
  height?: number | null;
  error?: string;
}

function resolveSafeMediaPath(rawSlug: string, relPath: string): { slug: string; abs: string; rel: string; rawUrl: string } {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  const clean = relPath.replace(/^\/+/, "");
  const abs = path.resolve(root, clean);
  if (abs !== root && !abs.startsWith(root + path.sep)) {
    throw new Error("Path escapes workspace boundary.");
  }
  const base = path.basename(abs);
  if (base.startsWith(".env") || base === "vault.enc.json") {
    throw new Error("Access to secret files is blocked.");
  }
  const rel = path.relative(root, abs).replace(/\\/g, "/");
  const encodedRel = rel
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
  return {
    slug,
    abs,
    rel,
    rawUrl: `/api/coding/live/raw/${encodeURIComponent(slug)}/${encodedRel}`,
  };
}

async function normalizeImageToJpegBase64(absPath: string, maxWidth = 1280): Promise<string> {
  const tmpOut = path.join(
    os.tmpdir(),
    `gyra-vis-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.jpg`,
  );
  try {
    await execFileAsync(
      "ffmpeg",
      [
        "-y",
        "-i",
        absPath,
        "-vf",
        `scale='min(${maxWidth},iw)':-2`,
        "-frames:v",
        "1",
        "-q:v",
        "4",
        tmpOut,
      ],
      { timeout: 15_000 },
    );
    if (fs.existsSync(tmpOut) && fs.statSync(tmpOut).size > 0) {
      return fs.readFileSync(tmpOut).toString("base64");
    }
  } catch {
    // Fallback to raw bytes if ffmpeg cannot decode (e.g. tiny SVG or already-small PNG/JPG)
  } finally {
    try {
      if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut);
    } catch {
      // ignore cleanup error
    }
  }
  const buf = fs.readFileSync(absPath);
  if (buf.byteLength > 4 * 1024 * 1024) {
    throw new Error("Image is too large for vision inspection (>4 MB fallback).");
  }
  return buf.toString("base64");
}

async function probeVideoMeta(absPath: string): Promise<{
  durationSec: number | null;
  width: number | null;
  height: number | null;
}> {
  try {
    const { stdout } = await execFileAsync(
      "ffprobe",
      [
        "-v",
        "error",
        "-select_streams",
        "v:0",
        "-show_entries",
        "stream=width,height:format=duration",
        "-of",
        "json",
        absPath,
      ],
      { timeout: 10_000 },
    );
    const parsed = JSON.parse(stdout) as {
      streams?: Array<{ width?: number; height?: number }>;
      format?: { duration?: string };
    };
    const stream = parsed.streams?.[0];
    const dur = parsed.format?.duration ? Number.parseFloat(parsed.format.duration) : NaN;
    return {
      durationSec: Number.isFinite(dur) && dur > 0 ? Math.round(dur * 10) / 10 : null,
      width: typeof stream?.width === "number" ? stream.width : null,
      height: typeof stream?.height === "number" ? stream.height : null,
    };
  } catch {
    return { durationSec: null, width: null, height: null };
  }
}

async function callVisionRoutes(params: {
  routes: ResolvedModelRoute[];
  systemPrompt: string;
  contentParts: Array<
    | { type: "text"; text: string }
    | { type: "image_url"; image_url: { url: string; detail?: "low" | "high" | "auto" } }
  >;
}): Promise<{ ok: boolean; modelUsed?: string; text: string; error?: string }> {
  const visionRoutes = params.routes.filter(
    (r) => r.driver === "ai_sdk_openai_compat" && Boolean(r.apiUrl) && Boolean(r.apiKey) && r.supportsVision,
  );
  if (visionRoutes.length === 0) {
    return {
      ok: false,
      text: "",
      error: "No multimodal vision model route is currently configured.",
    };
  }

  let lastErr = "Vision inspection failed";
  for (const route of visionRoutes.slice(0, 3)) {
    try {
      const res = await fetch(`${route.apiUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${route.apiKey}`,
        },
        body: JSON.stringify({
          model: route.upstreamModelId,
          max_tokens: 1600,
          temperature: 0.2,
          messages: [
            { role: "system", content: params.systemPrompt },
            { role: "user", content: params.contentParts },
          ],
        }),
        signal: AbortSignal.timeout(45_000),
      });
      if (!res.ok) {
        lastErr = `Vision route ${route.publicModelLabel} HTTP ${res.status}`;
        continue;
      }
      const data = (await res.json()) as {
        choices?: Array<{
          message?: { content?: string | null; reasoning?: string | null; reasoning_content?: string | null };
        }>;
      };
      const msg = data.choices?.[0]?.message;
      const content = (msg?.content || "").trim();
      if (content) {
        return { ok: true, modelUsed: route.publicModelLabel, text: content };
      }
      // Fallback if a reasoning model spent budget in reasoning field
      const fallbackReasoning = (msg?.reasoning || msg?.reasoning_content || "").trim();
      if (fallbackReasoning) {
        return {
          ok: true,
          modelUsed: route.publicModelLabel,
          text: fallbackReasoning.slice(0, 1200),
        };
      }
      lastErr = `Vision route ${route.publicModelLabel} returned empty content`;
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
  }
  return { ok: false, text: "", error: lastErr };
}

/**
 * Visually inspects ANY image or screenshot inside the sandbox using the live multimodal
 * vision model, reporting actual rendered UI quality, contrast/visibility bugs, broken visuals,
 * and any user-drawn arrows/circles/boxes/text callouts.
 */
export async function inspectWorkspaceImageWithVision(params: {
  slug: string;
  relPath: string;
  question?: string;
  routes: ResolvedModelRoute[];
  isAppScreenshot?: boolean;
}): Promise<VisionInspectionResult> {
  const { abs, rel, rawUrl } = resolveSafeMediaPath(params.slug, params.relPath);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    return {
      ok: false,
      path: rel,
      rawUrl,
      analysis: "",
      error: `Image file not found: ${rel}`,
    };
  }

  const ext = path.extname(rel).toLowerCase();
  const mime = ext === ".png" ? "image/png" : "image/jpeg";
  const b64 = await normalizeImageToJpegBase64(abs, 1280);
  const dataUrl = `data:${ext === ".svg" ? "image/jpeg" : mime === "image/png" ? "image/jpeg" : mime};base64,${b64}`;

  const systemPrompt = params.isAppScreenshot
    ? [
        "You are a strict senior UI/UX & visual QA engineer inspecting a real browser screenshot of an app you just built.",
        "Describe ONLY what is genuinely visible in the pixels—never assume or invent elements.",
        "Explicitly check and report:",
        "1. Contrast & Visibility: Are 3D models, SVGs, canvases, text, buttons, or dark-on-dark surfaces clearly visible, well-lit, and distinct from the background? Call out anything too dark, muddy, flat, or hard to see!",
        "2. Layout & Alignment: Any overlapping elements, clipped text, broken images, awkward empty gaps, or cramped mobile controls.",
        "3. Visual Craft & Verdict: State clearly PASS or NEEDS_FIX, and if NEEDS_FIX list exact actionable CSS/lighting/layout fixes.",
      ].join("\n")
    : [
        "You are a senior software engineer visually inspecting an image from a user's coding workspace.",
        "Describe accurately what is visible in the image. Pay special attention to any user-drawn red/colored arrows, circles, rectangles, freehand marks, or text callout labels pointing to specific UI defects or areas to change.",
        "Be concise, concrete, and actionable.",
      ].join("\n");

  const userPrompt =
    params.question?.trim() ||
    (params.isAppScreenshot
      ? `Inspect this live screenshot (${rel}) for visual quality, contrast/lighting visibility, layout issues, and broken visuals. Give an honest PASS or NEEDS_FIX verdict with exact fixes.`
      : `Inspect this image (${rel}). Describe what it shows and any highlighted/annotated areas or issues to fix.`);

  const res = await callVisionRoutes({
    routes: params.routes,
    systemPrompt,
    contentParts: [
      { type: "text", text: userPrompt },
      { type: "image_url", image_url: { url: dataUrl, detail: "high" } },
    ],
  });

  return {
    ok: res.ok,
    path: rel,
    rawUrl,
    modelUsed: res.modelUsed,
    analysis: res.text,
    error: res.error,
  };
}

/**
 * Watches ANY video or browser screen recording inside the sandbox by extracting evenly spaced
 * keyframes with FFmpeg and analyzing the full motion sequence with the live multimodal vision model.
 */
export async function watchWorkspaceVideoWithVision(params: {
  slug: string;
  relPath: string;
  question?: string;
  maxFrames?: number;
  routes: ResolvedModelRoute[];
}): Promise<VisionInspectionResult> {
  const { abs, rel, rawUrl } = resolveSafeMediaPath(params.slug, params.relPath);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    return {
      ok: false,
      path: rel,
      rawUrl,
      analysis: "",
      error: `Video file not found: ${rel}`,
    };
  }

  const meta = await probeVideoMeta(abs);
  const frameCount = Math.max(2, Math.min(8, params.maxFrames ?? 6));
  const duration = meta.durationSec && meta.durationSec > 0 ? meta.durationSec : 4.0;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "gyra-watch-"));

  try {
    const timestamps: number[] = [];
    for (let i = 0; i < frameCount; i += 1) {
      const ratio = frameCount === 1 ? 0.5 : i / (frameCount - 1);
      const ts = Math.max(0, Math.min(Math.max(0, duration - 0.1), ratio * Math.max(0.1, duration - 0.15)));
      timestamps.push(Math.round(ts * 100) / 100);
    }

    const extractedFrames: Array<{ ts: number; b64: string }> = [];
    for (let i = 0; i < timestamps.length; i += 1) {
      const ts = timestamps[i];
      const outPath = path.join(tmpDir, `f-${i}.jpg`);
      try {
        await execFileAsync(
          "ffmpeg",
          [
            "-y",
            "-ss",
            ts.toFixed(2),
            "-i",
            abs,
            "-vf",
            "scale='min(960,iw)':-2",
            "-frames:v",
            "1",
            "-q:v",
            "5",
            outPath,
          ],
          { timeout: 15_000 },
        );
        if (fs.existsSync(outPath) && fs.statSync(outPath).size > 0) {
          extractedFrames.push({
            ts,
            b64: fs.readFileSync(outPath).toString("base64"),
          });
        }
      } catch {
        // skip unreadable timestamp safely
      }
    }

    if (extractedFrames.length === 0) {
      return {
        ok: false,
        path: rel,
        rawUrl,
        durationSec: meta.durationSec,
        width: meta.width,
        height: meta.height,
        analysis: "",
        error: "Could not extract video frames via FFmpeg.",
      };
    }

    const contentParts: Array<
      | { type: "text"; text: string }
      | { type: "image_url"; image_url: { url: string; detail?: "low" | "high" | "auto" } }
    > = [
      {
        type: "text",
        text:
          params.question?.trim() ||
          `Watch this ${duration.toFixed(1)}s video (${rel}) across these ${extractedFrames.length} chronological frames. Describe what happens step by step, note any UI/animation/contrast/layout bugs or user annotations (arrows, circles, boxes, labels), and state what needs fixing.`,
      },
    ];

    for (let i = 0; i < extractedFrames.length; i += 1) {
      const fr = extractedFrames[i];
      contentParts.push({
        type: "text",
        text: `Frame ${i + 1}/${extractedFrames.length} @ ${fr.ts.toFixed(1)}s:`,
      });
      contentParts.push({
        type: "image_url",
        image_url: { url: `data:image/jpeg;base64,${fr.b64}`, detail: "low" },
      });
    }

    const res = await callVisionRoutes({
      routes: params.routes,
      systemPrompt:
        "You are a senior software & QA engineer watching chronological frames extracted from a video or browser screen recording. Trace state changes across frames accurately, catch visual/interaction/contrast bugs, read any user-drawn arrows/circles/boxes/labels, and give concrete findings.",
      contentParts,
    });

    return {
      ok: res.ok,
      path: rel,
      rawUrl,
      modelUsed: res.modelUsed,
      frameCount: extractedFrames.length,
      durationSec: meta.durationSec,
      width: meta.width,
      height: meta.height,
      analysis: res.text,
      error: res.error,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
