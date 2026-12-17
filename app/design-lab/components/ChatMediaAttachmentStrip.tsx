"use client";

import { useState } from "react";
import { Download, ExternalLink, Film, Image as ImageIcon, Play, X } from "lucide-react";
import { buildRawWorkspaceUrl } from "./WorkspaceMediaAndHtmlStage";

export interface ChatMediaItem {
  id: string;
  kind: "image" | "video";
  name: string;
  meta: string;
  path?: string;
  rawUrl?: string;
  annotated?: boolean;
}

const CHAT_MEDIA_TOKEN_RE =
  /\[(Image|Video):\s*([^\]\n]+?)\]/gi;

function parseSingleMediaToken(
  kindRaw: string,
  inner: string,
  projectSlug: string | undefined,
  idx: number,
): ChatMediaItem {
  const kind: "image" | "video" = kindRaw.toLowerCase() === "video" ? "video" : "image";
  let rest = inner.trim();

  // Extract optional `at @path` (supports spaces-free workspace paths like uploads/foo.png or .gyra/screenshots/bar.png)
  let pathMatch = /\bat\s+@([^\s·\]]+)/i.exec(rest);
  let wsPath: string | undefined;
  if (pathMatch) {
    wsPath = pathMatch[1].replace(/^\/+/, "").replace(/[.,;)]+$/, "");
    rest = rest.replace(pathMatch[0], " ").trim();
  } else {
    // Also support bare workspace path like `@uploads/foo.png` or `uploads/foo.png`
    pathMatch = /@((?:uploads|\.gyra|public|assets)\/[^\s·\]]+)/i.exec(rest);
    if (pathMatch) {
      wsPath = pathMatch[1].replace(/^\/+/, "").replace(/[.,;)]+$/, "");
      rest = rest.replace(pathMatch[0], " ").trim();
    }
  }

  const annotated = /annotated|callout|cropped/i.test(rest);
  // Extract optional `(size · duration)` parenthetical
  let meta = "";
  const parenMatch = /\(([^)]+)\)/.exec(rest);
  if (parenMatch) {
    meta = parenMatch[1].trim();
    rest = rest.replace(parenMatch[0], " ").trim();
  }
  const cleanName =
    rest
      .split("·")[0]
      .replace(/\s+/g, " ")
      .trim() ||
    wsPath?.split("/").pop() ||
    (kind === "video" ? "video.mp4" : "image.png");

  const rawUrl =
    wsPath && projectSlug ? buildRawWorkspaceUrl(projectSlug, wsPath) : undefined;

  return {
    id: `cm-${kind}-${idx}-${wsPath || cleanName}`,
    kind,
    name: cleanName,
    meta,
    path: wsPath,
    rawUrl,
    annotated,
  };
}

/**
 * Extracts `[Image: ...]` and `[Video: ...]` attachment tokens out of chat messages
 * (both user prompts and AI replies) so they render as crisp visual preview boxes
 * attached alongside the text instead of raw bracketed text.
 */
export function extractChatMediaAttachments(
  text: string,
  projectSlug?: string,
): { cleanText: string; mediaItems: ChatMediaItem[] } {
  if (!text || (!text.includes("[Image:") && !text.includes("[Video:") && !text.includes("[image:") && !text.includes("[video:"))) {
    return { cleanText: text, mediaItems: [] };
  }

  const mediaItems: ChatMediaItem[] = [];
  let idx = 0;
  const stripped = text.replace(CHAT_MEDIA_TOKEN_RE, (_full, kindRaw: string, inner: string) => {
    mediaItems.push(parseSingleMediaToken(kindRaw, inner, projectSlug, idx++));
    return "";
  });

  const cleanText = stripped
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return { cleanText, mediaItems };
}

export function ChatMediaAttachmentStrip({
  items,
  dark,
  align = "left",
  onOpenFile,
}: {
  items: ChatMediaItem[];
  dark: boolean;
  align?: "left" | "right";
  onOpenFile?: (path: string) => void;
}) {
  const [lightboxItem, setLightboxItem] = useState<ChatMediaItem | null>(null);

  if (!items || items.length === 0) return null;

  const cardBg = dark
    ? "border-white/[0.08] bg-[#131419] hover:border-white/[0.16]"
    : "border-[#D8D4CB] bg-[#F5F3EE] hover:border-[#BDB8AE]";
  const muted = dark ? "text-[#8B909D]" : "text-[#585E6B]";

  return (
    <>
      <div
        data-testid="chat-media-attachment-strip"
        className={`flex flex-wrap items-center gap-2 max-w-full ${
          align === "right" ? "justify-end" : "justify-start"
        }`}
      >
        {items.map((item) => (
          <div
            key={item.id}
            data-testid={`chat-media-box-${item.kind}`}
            className={`group/mbox relative flex w-[144px] sm:w-[164px] shrink-0 flex-col overflow-hidden rounded-xl border transition-colors ${cardBg}`}
          >
            <button
              type="button"
              onClick={() => {
                if (item.rawUrl) {
                  setLightboxItem(item);
                } else if (item.path && onOpenFile) {
                  onOpenFile(item.path);
                }
              }}
              title={
                item.kind === "video"
                  ? `Play ${item.name}`
                  : `Preview ${item.name}`
              }
              className="relative flex h-[92px] sm:h-[104px] w-full items-center justify-center overflow-hidden bg-black/55 cursor-pointer"
            >
              {item.kind === "image" && item.rawUrl ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={item.rawUrl}
                  alt={item.name}
                  loading="lazy"
                  className="h-full w-full object-cover transition-transform duration-200 group-hover/mbox:scale-[1.03]"
                />
              ) : item.kind === "video" && item.rawUrl ? (
                <>
                  <video
                    src={`${item.rawUrl}#t=0.1`}
                    muted
                    playsInline
                    preload="metadata"
                    className="h-full w-full object-cover opacity-90"
                  />
                  <span className="absolute inset-0 flex items-center justify-center bg-black/25 transition-colors group-hover/mbox:bg-black/15">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-black/70 text-white shadow-md">
                      <Play className="h-3.5 w-3.5 translate-x-px fill-white" />
                    </span>
                  </span>
                </>
              ) : (
                <span className={`flex flex-col items-center gap-1 ${muted}`}>
                  {item.kind === "video" ? (
                    <Film className="h-5 w-5" />
                  ) : (
                    <ImageIcon className="h-5 w-5" />
                  )}
                  <span className="font-mono text-[10px]">
                    {item.kind === "video" ? "Video" : "Image"}
                  </span>
                </span>
              )}

              {item.annotated && (
                <span className="absolute left-1.5 top-1.5 rounded bg-black/75 px-1.5 py-px font-mono text-[9px] font-medium text-[#9CC0E6]">
                  Edited
                </span>
              )}
              {item.kind === "video" && item.meta && (
                <span className="absolute bottom-1 right-1 rounded bg-black/75 px-1.5 py-px font-mono text-[9px] text-white tabular-nums">
                  {item.meta.split("·").pop()?.trim() || item.meta}
                </span>
              )}
            </button>

            <div
              className={`flex items-center justify-between gap-1 border-t px-2 py-1 text-[10.5px] ${
                dark ? "border-white/[0.06]" : "border-[#E3DFD7]"
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  if (item.path && onOpenFile) onOpenFile(item.path);
                  else if (item.rawUrl) setLightboxItem(item);
                }}
                className="min-w-0 flex-1 truncate text-left font-mono hover:underline cursor-pointer"
                title={item.path || item.name}
              >
                {item.name}
              </button>
              {item.rawUrl && (
                <a
                  href={`${item.rawUrl}?download=1`}
                  download={item.name}
                  onClick={(e) => e.stopPropagation()}
                  title={`Download ${item.name}`}
                  aria-label={`Download ${item.name}`}
                  className={`shrink-0 rounded p-0.5 opacity-70 hover:opacity-100 ${muted}`}
                >
                  <Download className="h-2.5 w-2.5" />
                </a>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Clean Matte Lightbox / Video Player Modal */}
      {lightboxItem && lightboxItem.rawUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Preview ${lightboxItem.name}`}
          data-testid="chat-media-lightbox"
          onClick={() => setLightboxItem(null)}
          className="fixed inset-0 z-[125] flex items-center justify-center bg-black/82 p-3 sm:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border shadow-2xl ${
              dark
                ? "border-white/[0.12] bg-[#111216] text-[#ECEEF2]"
                : "border-[#D6D2C9] bg-[#F7F6F2] text-[#14161A]"
            }`}
          >
            <div
              className={`flex items-center justify-between gap-2 border-b px-3.5 py-2.5 text-[12px] ${
                dark ? "border-white/[0.08]" : "border-[#E1DDD5]"
              }`}
            >
              <div className="flex min-w-0 items-center gap-2">
                {lightboxItem.kind === "video" ? (
                  <Film className="h-3.5 w-3.5 shrink-0 text-[#7EA6D8]" />
                ) : (
                  <ImageIcon className="h-3.5 w-3.5 shrink-0 text-[#7EA6D8]" />
                )}
                <span className="truncate font-mono font-medium">{lightboxItem.path || lightboxItem.name}</span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {lightboxItem.path && onOpenFile && (
                  <button
                    type="button"
                    onClick={() => {
                      const p = lightboxItem.path!;
                      setLightboxItem(null);
                      onOpenFile(p);
                    }}
                    className={`rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer ${
                      dark
                        ? "border-white/[0.1] hover:bg-white/[0.07]"
                        : "border-black/[0.1] hover:bg-black/[0.05]"
                    }`}
                  >
                    Open in Workspace
                  </button>
                )}
                <a
                  href={lightboxItem.rawUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Open in new browser tab"
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium ${
                    dark
                      ? "border-white/[0.1] hover:bg-white/[0.07]"
                      : "border-black/[0.1] hover:bg-black/[0.05]"
                  }`}
                >
                  <ExternalLink className="h-3 w-3" />
                  <span className="hidden sm:inline">Open</span>
                </a>
                <a
                  href={`${lightboxItem.rawUrl}?download=1`}
                  download={lightboxItem.name}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium ${
                    dark
                      ? "border-white/[0.1] hover:bg-white/[0.07]"
                      : "border-black/[0.1] hover:bg-black/[0.05]"
                  }`}
                >
                  <Download className="h-3 w-3" />
                </a>
                <button
                  type="button"
                  onClick={() => setLightboxItem(null)}
                  aria-label="Close preview"
                  className="flex h-7 w-7 items-center justify-center rounded-md opacity-75 hover:opacity-100 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex flex-1 min-h-0 items-center justify-center overflow-auto bg-black p-2 sm:p-4">
              {lightboxItem.kind === "video" ? (
                <video
                  src={lightboxItem.rawUrl}
                  controls
                  autoPlay
                  playsInline
                  className="max-h-[74dvh] max-w-full rounded-lg"
                />
              ) : (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={lightboxItem.rawUrl}
                  alt={lightboxItem.name}
                  className="max-h-[74dvh] max-w-full object-contain rounded-lg"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
