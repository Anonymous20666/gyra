import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { guardCodingRoute } from "@/app/lib/coding/authGuard";
import { resolveProjectRoot, sanitizeProjectSlug } from "@/app/lib/coding/vpsFs";
import {
  assertWorkspaceAccess,
  buildAccessDeniedResponse,
} from "@/app/lib/coding/workspaceAccess";

export const dynamic = "force-dynamic";

const MIME_BY_EXT: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".cjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".bmp": "image/bmp",
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".ogv": "video/ogg",
  ".ogg": "audio/ogg",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".pdf": "application/pdf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};

function resolveSafeRawFile(rawSlug: string, pathParts?: string[]): { slug: string; abs: string; rel: string } | null {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  const joined = (pathParts ?? []).join("/").replace(/^\/+/, "");
  if (!joined) return null;
  const abs = path.resolve(root, joined);
  if (abs !== root && !abs.startsWith(root + path.sep)) {
    return null;
  }
  const base = path.basename(abs);
  const rel = path.relative(root, abs).replace(/\\/g, "/");
  if (
    base.startsWith(".env") ||
    rel === ".gyra" ||
    rel.startsWith(".gyra/") ||
    rel === ".git" ||
    rel.startsWith(".git/")
  ) {
    return null;
  }
  return { slug, abs, rel };
}

function resolveHtmlRootRelativeAssets(html: string, slug: string, relFilePath: string): string {
  const rootBase = `/api/coding/live/raw/${slug}/`;
  const dir = path.posix.dirname(relFilePath);
  const dirBase = dir && dir !== "." ? `${rootBase}${dir}/` : rootBase;

  // For standalone HTML files placed inside `public/` that reference `/styles.css` or `/assets/...`,
  // rewrite root-relative paths to either `public/<rest>` (if inside `public/`) or workspace root.
  const publicPrefix = relFilePath.startsWith("public/") ? `${rootBase}public/` : rootBase;

  let out = html.replace(
    /\b(src|href|action|poster)=(["'])\/(?!\/|api\/coding\/)([^"']*)\2/gi,
    (_m, attr: string, quote: string, rest: string) => `${attr}=${quote}${publicPrefix}${rest}${quote}`,
  );

  const telemetryShim = `<script>(function(){function emit(kind,msg,extra){try{if(window.parent&&window.parent!==window){window.parent.postMessage({type:"vinsin:preview_telemetry",kind:kind,message:String(msg||"").slice(0,800),extra:extra||null,ts:Date.now()},"*");}}catch(_){}}var ce=console.error,cw=console.warn;console.error=function(){emit("console_error",Array.prototype.slice.call(arguments).map(function(a){try{return typeof a==="string"?a:JSON.stringify(a);}catch(_){return String(a);}}).join(" "));return ce.apply(console,arguments);};console.warn=function(){emit("console_warn",Array.prototype.slice.call(arguments).map(function(a){try{return typeof a==="string"?a:JSON.stringify(a);}catch(_){return String(a);}}).join(" "));return cw.apply(console,arguments);};window.addEventListener("error",function(ev){emit("runtime_error",(ev&&ev.message)||"Uncaught error",{file:ev&&ev.filename,line:ev&&ev.lineno});});window.addEventListener("unhandledrejection",function(ev){var r=ev&&ev.reason;emit("runtime_error","Unhandled rejection: "+(r&&r.message?r.message:String(r)));});})();</script>`;
  const headInject = (!/<base\s/i.test(out) ? `<base href="${dirBase}">` : "") + telemetryShim;
  if (/<head[^>]*>/i.test(out)) {
    out = out.replace(/<head([^>]*)>/i, `<head$1>${headInject}`);
  } else {
    out = `${headInject}\n${out}`;
  }
  return out;
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string; path?: string[] }> },
): Promise<Response> {
  const guard = await guardCodingRoute(req, {
    bucket: "raw-workspace-file",
    limitPerMin: 360,
    requireCsrfHeader: false,
  });
  if (!guard.ok) return guard.response;

  const { slug: rawSlug, path: pathParts } = await context.params;
  const access = assertWorkspaceAccess(guard.ctx, {
    projectSlug: rawSlug,
    requireMutate: false,
    autoAttachIfUnowned: false,
  });
  if (!access.ok) return buildAccessDeniedResponse(access);
  const resolved = resolveSafeRawFile(rawSlug, pathParts);
  if (!resolved || !fs.existsSync(resolved.abs) || !fs.statSync(resolved.abs).isFile()) {
    return new Response("Workspace file not found", { status: 404 });
  }

  const stat = fs.statSync(resolved.abs);
  const ext = path.extname(resolved.abs).toLowerCase();
  const contentType = MIME_BY_EXT[ext] || "application/octet-stream";
  const download = req.nextUrl.searchParams.get("download") === "1";

  const baseHeaders = new Headers({
    "Content-Type": contentType,
    "Cache-Control": "no-store",
    "Accept-Ranges": "bytes",
    "X-Content-Type-Options": "nosniff",
  });
  if (download) {
    baseHeaders.set(
      "Content-Disposition",
      `attachment; filename="${encodeURIComponent(path.basename(resolved.abs))}"`,
    );
  }

  // Standalone HTML file preview rendering (resolves relative & root-relative CSS/JS/images/videos cleanly)
  if (!download && (ext === ".html" || ext === ".htm")) {
    const rawHtml = fs.readFileSync(resolved.abs, "utf8");
    const rendered = resolveHtmlRootRelativeAssets(rawHtml, resolved.slug, resolved.rel);
    return new Response(rendered, { status: 200, headers: baseHeaders });
  }

  // Byte-range support (206 Partial Content) for smooth HTML5 <video> and <audio> scrubbing
  const rangeHeader = req.headers.get("range");
  if (rangeHeader && stat.size > 0) {
    const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader);
    if (match) {
      const start = match[1] ? Number.parseInt(match[1], 10) : 0;
      const end = match[2] ? Math.min(stat.size - 1, Number.parseInt(match[2], 10)) : stat.size - 1;
      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= stat.size) {
        baseHeaders.set("Content-Range", `bytes */${stat.size}`);
        return new Response(null, { status: 416, headers: baseHeaders });
      }
      const chunkSize = end - start + 1;
      const buf = Buffer.alloc(chunkSize);
      const fd = fs.openSync(resolved.abs, "r");
      try {
        fs.readSync(fd, buf, 0, chunkSize, start);
      } finally {
        fs.closeSync(fd);
      }
      baseHeaders.set("Content-Range", `bytes ${start}-${end}/${stat.size}`);
      baseHeaders.set("Content-Length", String(chunkSize));
      return new Response(buf, { status: 206, headers: baseHeaders });
    }
  }

  const fullBuf = fs.readFileSync(resolved.abs);
  baseHeaders.set("Content-Length", String(fullBuf.byteLength));
  return new Response(fullBuf, { status: 200, headers: baseHeaders });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string; path?: string[] }> },
): Promise<Response> {
  const guard = await guardCodingRoute(req, {
    bucket: "raw-workspace-upload",
    limitPerMin: 90,
    requireMutation: true,
  });
  if (!guard.ok) return guard.response;

  const { slug: rawSlug, path: pathParts } = await context.params;
  const access = assertWorkspaceAccess(guard.ctx, {
    projectSlug: rawSlug,
    requireMutate: true,
    autoAttachIfUnowned: false,
  });
  if (!access.ok) return buildAccessDeniedResponse(access);
  const resolved = resolveSafeRawFile(rawSlug, pathParts);
  if (!resolved) {
    return NextResponse.json({ ok: false, error: "Invalid destination file path." }, { status: 400 });
  }

  const arrayBuf = await req.arrayBuffer();
  if (arrayBuf.byteLength > 60 * 1024 * 1024) {
    return NextResponse.json({ ok: false, error: "File exceeds 60 MB upload limit." }, { status: 413 });
  }

  fs.mkdirSync(path.dirname(resolved.abs), { recursive: true });
  fs.writeFileSync(resolved.abs, Buffer.from(arrayBuf));
  return NextResponse.json({
    ok: true,
    path: resolved.rel,
    byteSize: arrayBuf.byteLength,
  });
}
