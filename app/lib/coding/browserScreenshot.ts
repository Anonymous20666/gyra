import fs from "node:fs";
import path from "node:path";
import { publicWorkspacePath, resolveProjectRoot, sanitizeProjectSlug } from "./vpsFs";

const BROWSER_USE_BASE = process.env.GYRA_BROWSER_USE_URL || "http://127.0.0.1:3015";

export interface BrowserScreenshotLayoutMeta {
  viewport: { width: number; height: number; scrollWidth: number; scrollHeight: number };
  horizontalOverflowPx: number;
  overflowWarnings: string[];
  zeroSizeVisibleElements: Array<{ tag: string; selector: string; text: string }>;
  brokenImages: string[];
  consoleErrors: string[];
}

export interface BrowserScreenshotResult {
  ok: true;
  url: string;
  title: string;
  savedRelativePath: string;
  workspacePath: string;
  rawPreviewUrl: string;
  byteSize: number;
  mimeType: "image/png";
  dataUrl: string;
  base64Png: string;
  layout: BrowserScreenshotLayoutMeta;
}

export async function captureWorkspaceBrowserScreenshot(input: {
  slug: string;
  url?: string;
  selector?: string;
  fullPage?: boolean;
  viewport?: { width: number; height: number };
}): Promise<BrowserScreenshotResult> {
  const slug = sanitizeProjectSlug(input.slug);
  const root = resolveProjectRoot(slug);

  const res = await fetch(`${BROWSER_USE_BASE}/session/screenshot`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      session: slug,
      url: input.url || undefined,
      selector: input.selector || undefined,
      fullPage: Boolean(input.fullPage),
      width: input.viewport?.width,
      height: input.viewport?.height,
    }),
    signal: AbortSignal.timeout(30_000),
  });

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    detail?: string;
    error?: string;
    url?: string;
    title?: string;
    pngBase64?: string;
    layout?: BrowserScreenshotLayoutMeta;
  };

  if (!res.ok || !data.pngBase64) {
    throw new Error(data.detail || data.error || `Browser screenshot failed (HTTP ${res.status})`);
  }

  const shotsDir = path.join(root, ".gyra", "screenshots");
  fs.mkdirSync(shotsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const tag = (input.selector || "viewport").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24) || "page";
  const fileName = `${stamp}-${tag}.png`;
  const relPath = `.gyra/screenshots/${fileName}`;
  const absPath = path.join(shotsDir, fileName);

  const pngBuf = Buffer.from(data.pngBase64, "base64");
  fs.writeFileSync(absPath, pngBuf);

  return {
    ok: true,
    url: data.url || input.url || "about:blank",
    title: data.title || "Screenshot",
    savedRelativePath: relPath,
    workspacePath: publicWorkspacePath(slug, relPath),
    rawPreviewUrl: `/api/coding/live/raw/${encodeURIComponent(slug)}/.gyra/screenshots/${encodeURIComponent(fileName)}`,
    byteSize: pngBuf.byteLength,
    mimeType: "image/png",
    dataUrl: `data:image/png;base64,${data.pngBase64}`,
    base64Png: data.pngBase64,
    layout: data.layout ?? {
      viewport: {
        width: input.viewport?.width ?? 1280,
        height: input.viewport?.height ?? 800,
        scrollWidth: input.viewport?.width ?? 1280,
        scrollHeight: input.viewport?.height ?? 800,
      },
      horizontalOverflowPx: 0,
      overflowWarnings: [],
      zeroSizeVisibleElements: [],
      brokenImages: [],
      consoleErrors: [],
    },
  };
}
