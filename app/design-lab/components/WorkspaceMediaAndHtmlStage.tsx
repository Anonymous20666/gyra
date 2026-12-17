"use client";

import { useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Film,
  Grid,
  Image as ImageIcon,
  MessageSquarePlus,
  Music,
  Pencil,
  RefreshCw,
  Repeat,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { copyTextWithFallback } from "@/app/lib/coding/messageFormatting";
import { workspaceClientHeaders } from "../data/liveWorkspaceAdapter";
import { MediaAnnotatorModal, type MediaAnnotatorSaveResult } from "./MediaAnnotatorModal";
import type { WorkspaceFile } from "../data/prototypeEngine";

export type WorkspacePreviewableKind =
  | "image"
  | "svg"
  | "video"
  | "audio"
  | "pdf"
  | "html"
  | "markdown"
  | "code";

export function classifyWorkspaceFileMedia(
  filePath: string,
  file?: WorkspaceFile | null,
): WorkspacePreviewableKind {
  const lower = (filePath || "").toLowerCase();
  const ext = lower.includes(".") ? `.${lower.split(".").pop()}` : "";
  if (ext === ".svg") return "svg";
  if (ext === ".html" || ext === ".htm") return "html";
  if (ext === ".md" || ext === ".markdown") return "markdown";
  if (file?.mediaKind === "image" || [".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".ico", ".bmp"].includes(ext)) {
    return "image";
  }
  if (file?.mediaKind === "video" || [".mp4", ".webm", ".mov", ".m4v", ".ogv"].includes(ext)) {
    return "video";
  }
  if (file?.mediaKind === "audio" || [".mp3", ".wav", ".ogg", ".m4a", ".aac"].includes(ext)) {
    return "audio";
  }
  if (file?.mediaKind === "pdf" || ext === ".pdf") {
    return "pdf";
  }
  return "code";
}

export function formatFileBytes(bytes?: number): string {
  if (typeof bytes !== "number" || Number.isNaN(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function buildRawWorkspaceUrl(slug: string, filePath: string, query?: string): string {
  const encodedSegments = filePath
    .replace(/^\/+/, "")
    .split("/")
    .filter(Boolean)
    .map((s) => encodeURIComponent(s))
    .join("/");
  return `/api/coding/live/raw/${encodeURIComponent(slug)}/${encodedSegments}${query ? `?${query}` : ""}`;
}

export function buildStandaloneHtmlSrcDoc(
  htmlContent: string,
  slug: string,
  relFilePath: string,
): string {
  const cleanRel = relFilePath.replace(/^\/+/, "");
  const parts = cleanRel.split("/");
  parts.pop();
  const dir = parts.join("/");
  const rootBase = `/api/coding/live/raw/${encodeURIComponent(slug)}/`;
  const dirBase = dir ? `${rootBase}${dir}/` : rootBase;
  const publicPrefix = cleanRel.startsWith("public/") ? `${rootBase}public/` : rootBase;

  let out = htmlContent.replace(
    /\b(src|href|action|poster)=(["'])\/(?!\/|api\/coding\/)([^"']*)\2/gi,
    (_m, attr: string, quote: string, rest: string) => `${attr}=${quote}${publicPrefix}${rest}${quote}`,
  );
  if (!/<base\s/i.test(out)) {
    const baseTag = `<base href="${dirBase}">`;
    if (/<head[^>]*>/i.test(out)) {
      out = out.replace(/<head([^>]*)>/i, `<head$1>${baseTag}`);
    } else {
      out = `${baseTag}\n${out}`;
    }
  }
  return out;
}

export function WorkspaceMediaViewer({
  dark,
  projectSlug,
  file,
  kind,
  onAskAgent,
}: {
  dark: boolean;
  projectSlug: string;
  file: WorkspaceFile;
  kind: "image" | "svg" | "video" | "audio" | "pdf";
  onAskAgent?: (prompt: string) => void;
}) {
  const [zoomPct, setZoomPct] = useState<number | "fit">("fit");
  const [checkerboard, setCheckerboard] = useState(true);
  const [dimensions, setDimensions] = useState<{ w: number; h: number } | null>(null);
  const [durationSec, setDurationSec] = useState<number | null>(null);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [loopMedia, setLoopMedia] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [annotatingOpen, setAnnotatingOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const rawUrl = useMemo(
    () => buildRawWorkspaceUrl(projectSlug, file.path, `v=${reloadNonce}`),
    [file.path, projectSlug, reloadNonce],
  );
  const downloadUrl = useMemo(
    () => buildRawWorkspaceUrl(projectSlug, file.path, "download=1"),
    [file.path, projectSlug],
  );

  const svgDataUri = useMemo(() => {
    if (kind !== "svg" || file.isBinary || !file.content.trim().startsWith("<")) return null;
    return `data:image/svg+xml;utf8,${encodeURIComponent(file.content)}`;
  }, [file.content, file.isBinary, kind]);

  const barBg = dark ? "border-white/8 bg-[#0E1015] text-zinc-200" : "border-zinc-200 bg-zinc-50 text-zinc-800";
  const muted = dark ? "text-zinc-400" : "text-zinc-500";
  const btnCls = dark
    ? "border-white/10 bg-white/[0.04] text-zinc-200 hover:bg-white/[0.1]"
    : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100";

  const applyRate = (nextRate: number) => {
    setPlaybackRate(nextRate);
    if (videoRef.current) videoRef.current.playbackRate = nextRate;
    if (audioRef.current) audioRef.current.playbackRate = nextRate;
  };

  return (
    <div className="flex flex-1 min-h-0 flex-col">
      {/* Media Studio Toolbar */}
      <div className={`flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5 text-[11px] ${barBg}`}>
        <div className="flex items-center gap-2 min-w-0">
          {kind === "video" ? (
            <Film className="h-3.5 w-3.5 text-sky-400 shrink-0" />
          ) : kind === "audio" ? (
            <Music className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
          ) : (
            <ImageIcon className="h-3.5 w-3.5 text-amber-400 shrink-0" />
          )}
          <span className="font-mono font-medium truncate">{file.path}</span>
          {dimensions && (
            <span className={`font-mono tabular-nums ${muted}`}>
              · {dimensions.w} × {dimensions.h}px
            </span>
          )}
          {durationSec !== null && Number.isFinite(durationSec) && (
            <span className={`font-mono tabular-nums ${muted}`}>
              · {durationSec.toFixed(1)}s
            </span>
          )}
          {typeof file.byteSize === "number" && (
            <span className={`font-mono tabular-nums ${muted}`}>
              · {formatFileBytes(file.byteSize)}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {(kind === "image" || kind === "svg") && (
            <>
              <button
                type="button"
                onClick={() =>
                  setZoomPct((z) => (z === "fit" ? 75 : Math.max(25, z - 25)))
                }
                title="Zoom out"
                className={`inline-flex items-center rounded border px-1.5 py-0.5 cursor-pointer ${btnCls}`}
              >
                <ZoomOut className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => setZoomPct("fit")}
                className={`rounded border px-2 py-0.5 font-mono text-[10.5px] cursor-pointer ${btnCls}`}
              >
                {zoomPct === "fit" ? "Fit" : `${zoomPct}%`}
              </button>
              <button
                type="button"
                onClick={() =>
                  setZoomPct((z) => (z === "fit" ? 125 : Math.min(400, z + 25)))
                }
                title="Zoom in"
                className={`inline-flex items-center rounded border px-1.5 py-0.5 cursor-pointer ${btnCls}`}
              >
                <ZoomIn className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => setCheckerboard((v) => !v)}
                title="Toggle transparency grid"
                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 cursor-pointer ${
                  checkerboard
                    ? dark
                      ? "border-sky-500/40 bg-sky-500/15 text-sky-300"
                      : "border-sky-600/30 bg-sky-50 text-sky-800"
                    : btnCls
                }`}
              >
                <Grid className="h-3 w-3" />
                <span>Grid</span>
              </button>
            </>
          )}

          {(kind === "video" || kind === "audio") && (
            <>
              {[0.5, 1, 1.5, 2].map((rate) => (
                <button
                  key={rate}
                  type="button"
                  onClick={() => applyRate(rate)}
                  className={`rounded border px-1.5 py-0.5 font-mono text-[10.5px] cursor-pointer ${
                    playbackRate === rate
                      ? dark
                        ? "border-sky-500/40 bg-sky-500/15 text-sky-300"
                        : "border-sky-600/30 bg-sky-50 text-sky-800"
                      : btnCls
                  }`}
                >
                  {rate}×
                </button>
              ))}
              <button
                type="button"
                onClick={() => setLoopMedia((v) => !v)}
                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 cursor-pointer ${
                  loopMedia
                    ? dark
                      ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                      : "border-emerald-600/30 bg-emerald-50 text-emerald-800"
                    : btnCls
                }`}
              >
                <Repeat className="h-3 w-3" />
                <span>Loop</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            title="Reload asset"
            className={`inline-flex items-center rounded border px-1.5 py-0.5 cursor-pointer ${btnCls}`}
          >
            <RefreshCw className="h-3 w-3" />
          </button>

          <a
            href={rawUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="open-media-in-browser-btn"
            title="Open file directly in Chrome / new browser tab"
            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 cursor-pointer ${btnCls}`}
          >
            <ExternalLink className="h-3 w-3" />
            <span>Open</span>
          </a>

          <a
            href={downloadUrl}
            download={file.path.split("/").pop() || "asset"}
            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 cursor-pointer ${btnCls}`}
          >
            <Download className="h-3 w-3" />
            <span>Download</span>
          </a>

          {(kind === "image" || kind === "video") && (
            <button
              type="button"
              data-testid="workspace-media-annotate-btn"
              onClick={() => setAnnotatingOpen(true)}
              title={kind === "video" ? "Cut & annotate video for AI" : "Crop & annotate image for AI"}
              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 cursor-pointer ${btnCls}`}
            >
              <Pencil className="h-3 w-3" />
              <span>Edit</span>
            </button>
          )}

          {onAskAgent && (
            <button
              type="button"
              onClick={() =>
                onAskAgent(
                  `Inspect media asset @${file.path} (${kind}${
                    dimensions ? `, ${dimensions.w}x${dimensions.h}px` : ""
                  }) in ${projectSlug} and help me integrate or optimize it.`,
                )
              }
              className="inline-flex items-center gap-1 rounded border border-sky-500/40 bg-sky-500/15 px-2 py-0.5 font-medium text-sky-300 hover:bg-sky-500/25 cursor-pointer"
            >
              <MessageSquarePlus className="h-3 w-3" />
              <span>Ask Agent</span>
            </button>
          )}
        </div>
      </div>

      {/* Media Canvas */}
      <div
        className={`flex-1 min-h-0 overflow-auto flex items-center justify-center p-6 ${
          checkerboard && (kind === "image" || kind === "svg")
            ? dark
              ? "bg-[radial-gradient(#27272a_1px,transparent_1px)] [background-size:16px_16px] bg-[#090B0E]"
              : "bg-[radial-gradient(#d4d4d8_1px,transparent_1px)] [background-size:16px_16px] bg-[#F6F6F4]"
            : dark
              ? "bg-[#090B0E]"
              : "bg-[#F4F3EE]"
        }`}
      >
        {(kind === "image" || kind === "svg") && (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={svgDataUri ?? rawUrl}
            alt={file.path}
            onLoad={(e) => {
              const el = e.currentTarget;
              if (el.naturalWidth && el.naturalHeight) {
                setDimensions({ w: el.naturalWidth, h: el.naturalHeight });
              }
            }}
            style={
              zoomPct === "fit"
                ? { maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }
                : { width: `${zoomPct}%`, height: "auto" }
            }
            className="rounded-md shadow-sm transition-all"
          />
        )}

        {kind === "video" && (
          <video
            ref={videoRef}
            key={rawUrl}
            src={rawUrl}
            controls
            playsInline
            loop={loopMedia}
            preload="metadata"
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              if (v.videoWidth && v.videoHeight) {
                setDimensions({ w: v.videoWidth, h: v.videoHeight });
              }
              if (Number.isFinite(v.duration)) {
                setDurationSec(v.duration);
              }
            }}
            className="max-h-full max-w-full rounded-lg border border-white/10 bg-black shadow-lg"
          />
        )}

        {kind === "audio" && (
          <div
            className={`w-full max-w-md rounded-xl border p-6 text-center space-y-4 ${
              dark ? "border-white/10 bg-[#111319]" : "border-zinc-200 bg-white"
            }`}
          >
            <Music className="mx-auto h-8 w-8 text-emerald-400" />
            <div className="font-mono text-xs truncate">{file.path}</div>
            <audio
              ref={audioRef}
              key={rawUrl}
              src={rawUrl}
              controls
              loop={loopMedia}
              onLoadedMetadata={(e) => {
                if (Number.isFinite(e.currentTarget.duration)) {
                  setDurationSec(e.currentTarget.duration);
                }
              }}
              className="w-full"
            />
          </div>
        )}

        {kind === "pdf" && (
          <iframe
            key={rawUrl}
            src={rawUrl}
            title={file.path}
            className="h-full w-full rounded-lg border border-white/10 bg-white"
          />
        )}
      </div>

      {annotatingOpen && (kind === "image" || kind === "video") && (
        <MediaAnnotatorModal
          target={{
            kind,
            id: file.path,
            name: file.path.split("/").pop() || file.path,
            srcUrl: rawUrl,
            mimeType: kind === "video" ? "video/mp4" : "image/png",
            uploadedWorkspacePath: file.path,
            durationSec,
          }}
          projectSlug={projectSlug}
          dark={dark}
          onClose={() => setAnnotatingOpen(false)}
          onSave={async (result: MediaAnnotatorSaveResult) => {
            setAnnotatingOpen(false);
            if (result.kind === "image" && result.blob) {
              const form = new FormData();
              form.append("project", projectSlug);
              form.append("file", result.blob, result.name);
              const headers = workspaceClientHeaders();
              delete headers["Content-Type"];
              const res = await fetch("/api/coding/live/upload", {
                method: "POST",
                headers,
                body: form,
              });
              const data = (await res.json().catch(() => ({}))) as { ok?: boolean; path?: string };
              const savedPath = data.ok && data.path ? data.path : file.path;
              onAskAgent?.(
                `Inspect annotated image @${savedPath} (${result.annotationCount} visual callout${result.annotationCount === 1 ? "" : "s"}) and address what I marked.`,
              );
            } else if (result.kind === "video") {
              const targetPath = result.uploadedWorkspacePath || file.path;
              onAskAgent?.(
                `Inspect edited video @${targetPath}${result.annotationCount > 0 ? " with my visual annotations" : ""} and help with what I highlighted.`,
              );
            }
          }}
        />
      )}
    </div>
  );
}

export function WorkspaceHtmlPreviewPane({
  dark,
  projectSlug,
  file,
  isDirty = false,
}: {
  dark: boolean;
  projectSlug: string;
  file: WorkspaceFile;
  isDirty?: boolean;
}) {
  const [reloadNonce, setReloadNonce] = useState(0);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const rawHtmlUrl = useMemo(
    () => buildRawWorkspaceUrl(projectSlug, file.path, `v=${reloadNonce}`),
    [file.path, projectSlug, reloadNonce],
  );
  const cleanBrowserUrl = useMemo(
    () => buildRawWorkspaceUrl(projectSlug, file.path),
    [file.path, projectSlug],
  );

  const liveSrcDoc = useMemo(
    () => (isDirty ? buildStandaloneHtmlSrcDoc(file.content, projectSlug, file.path) : null),
    [file.content, file.path, isDirty, projectSlug],
  );

  const barBg = dark ? "border-white/8 bg-[#0E1015] text-zinc-300" : "border-zinc-200 bg-zinc-50 text-zinc-700";

  return (
    <div data-testid="workspace-html-preview-pane" className="flex flex-1 min-h-0 flex-col">
      <div className={`flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5 text-[11px] ${barBg}`}>
        <div className="flex items-center gap-2 min-w-0">
          <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
          <span className="font-mono truncate">HTML Preview · {file.path}</span>
          {isDirty && (
            <span className="rounded bg-amber-500/15 px-1.5 py-0.2 font-mono text-[10px] text-amber-400">
              Live Draft
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            title="Reload HTML preview"
            className="inline-flex items-center gap-1 rounded border border-current/15 px-2 py-0.5 cursor-pointer hover:opacity-80"
          >
            <RefreshCw className="h-3 w-3" />
            <span className="hidden sm:inline">Reload</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const full =
                typeof window !== "undefined"
                  ? `${window.location.origin}${cleanBrowserUrl}`
                  : cleanBrowserUrl;
              void copyTextWithFallback(full).then((ok) => {
                if (ok) {
                  setCopiedUrl(true);
                  window.setTimeout(() => setCopiedUrl(false), 1800);
                }
              });
            }}
            title="Copy live HTML URL"
            className="inline-flex items-center gap-1 rounded border border-current/15 px-2 py-0.5 cursor-pointer hover:opacity-80"
          >
            {copiedUrl ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
            <span className="hidden md:inline">{copiedUrl ? "Copied" : "Copy URL"}</span>
          </button>
          <a
            href={cleanBrowserUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="open-html-in-browser-btn"
            title="Open live HTML file directly in Chrome / external browser"
            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-medium cursor-pointer transition-colors ${
              dark
                ? "border-sky-400/35 bg-sky-500/12 text-sky-300 hover:bg-sky-500/20"
                : "border-blue-600/30 bg-blue-50 text-blue-700 hover:bg-blue-100"
            }`}
          >
            <ExternalLink className="h-3 w-3" />
            <span>Open in Browser</span>
          </a>
        </div>
      </div>

      {liveSrcDoc !== null ? (
        <iframe
          key={`srcdoc-${file.path}-${reloadNonce}-${liveSrcDoc.length}`}
          srcDoc={liveSrcDoc}
          title={`HTML Preview ${file.path}`}
          sandbox="allow-scripts allow-forms allow-same-origin allow-popups"
          className="w-full flex-1 border-0 bg-white"
        />
      ) : (
        <iframe
          key={`raw-${rawHtmlUrl}`}
          src={rawHtmlUrl}
          title={`HTML Preview ${file.path}`}
          sandbox="allow-scripts allow-forms allow-same-origin allow-popups"
          className="w-full flex-1 border-0 bg-white"
        />
      )}
    </div>
  );
}

export function WorkspaceMarkdownPreviewPane({
  dark,
  projectSlug,
  file,
}: {
  dark: boolean;
  projectSlug: string;
  file: WorkspaceFile;
}) {
  const rawUrl = useMemo(
    () => buildRawWorkspaceUrl(projectSlug, file.path),
    [file.path, projectSlug],
  );
  const barBg = dark ? "border-white/8 bg-[#0E1015] text-zinc-300" : "border-zinc-200 bg-zinc-50 text-zinc-700";

  return (
    <div data-testid="workspace-markdown-preview-pane" className="flex flex-1 min-h-0 flex-col">
      <div className={`flex items-center justify-between gap-2 border-b px-3 py-1.5 text-[11px] ${barBg}`}>
        <div className="flex items-center gap-2 min-w-0">
          <FileText className="h-3.5 w-3.5 text-sky-400 shrink-0" />
          <span className="font-mono truncate">Document Preview · {file.path}</span>
        </div>
        <a
          href={rawUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 rounded border border-current/15 px-2 py-0.5 cursor-pointer hover:opacity-80"
        >
          <ExternalLink className="h-3 w-3" />
          <span>Open Raw</span>
        </a>
      </div>
      <div
        className={`flex-1 min-h-0 overflow-y-auto px-6 py-5 text-[14px] leading-relaxed ${
          dark ? "bg-[#0B0C0F] text-[#E4E6EC]" : "bg-[#FAF9F5] text-[#17191E]"
        }`}
      >
        <div className="mx-auto max-w-3xl space-y-3 [&_h1]:text-xl [&_h1]:font-semibold [&_h1]:mt-2 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:mt-5 [&_h3]:text-base [&_h3]:font-semibold [&_h3]:mt-4 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_code]:rounded [&_code]:bg-current/10 [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[12px] [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:border [&_pre]:border-current/10 [&_pre]:p-3 [&_pre]:font-mono [&_pre]:text-[12px] [&_table]:w-full [&_table]:border-collapse [&_th]:border-b [&_th]:border-current/15 [&_th]:px-2 [&_th]:py-1.5 [&_th]:text-left [&_td]:border-b [&_td]:border-current/10 [&_td]:px-2 [&_td]:py-1.5 [&_a]:text-sky-400 [&_a]:underline">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{file.content || ""}</ReactMarkdown>
        </div>
      </div>
    </div>
  );
}
