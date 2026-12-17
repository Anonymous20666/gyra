"use client";

import { useEffect, useRef, useState } from "react";
import { Download, ExternalLink, Eye, Globe } from "lucide-react";
import { FileTypeIcon } from "./BrandFileIcons";
import { workspaceClientHeaders } from "../data/liveWorkspaceAdapter";
import {
  formatCompactUrlDisplay,
  resolveWorkspaceFileToken,
  sanitizeLinkHref,
  stripTrailingUrlPunctuation,
} from "@/app/lib/coding/messageFormatting";

export interface LinkPreviewMetadata {
  url: string;
  title: string;
  description?: string;
  image?: string;
  siteName?: string;
  domain: string;
  favicon?: string;
}

// Client-side cache so hovering the same link never refetches
const linkPreviewClientCache = new Map<string, LinkPreviewMetadata | null>();

export async function fetchLinkPreviewClient(
  url: string,
): Promise<LinkPreviewMetadata | null> {
  const key = url.trim();
  if (!key) return null;
  if (linkPreviewClientCache.has(key)) {
    return linkPreviewClientCache.get(key) ?? null;
  }
  try {
    const res = await fetch("/api/coding/live/link-preview", {
      method: "POST",
      headers: workspaceClientHeaders(),
      body: JSON.stringify({ url: key }),
    });
    if (!res.ok) {
      linkPreviewClientCache.set(key, null);
      return null;
    }
    const data = (await res.json()) as {
      ok?: boolean;
      url?: string;
      title?: string;
      description?: string;
      image?: string;
      siteName?: string;
      domain?: string;
      favicon?: string;
    };
    if (data.ok && data.title) {
      const meta: LinkPreviewMetadata = {
        url: data.url || key,
        title: data.title,
        description: data.description,
        image: data.image,
        siteName: data.siteName,
        domain: data.domain || formatCompactUrlDisplay(key, 32).domain,
        favicon: data.favicon,
      };
      linkPreviewClientCache.set(key, meta);
      return meta;
    }
  } catch {
    // ignore offline/aborted preview
  }
  linkPreviewClientCache.set(key, null);
  return null;
}

export async function downloadWorkspaceFileFromChat(
  projectSlug: string,
  filePath: string,
): Promise<void> {
  if (!projectSlug || !filePath) return;
  const cleanPath = filePath.replace(/^\/+/, "");
  const dlUrl = `/api/coding/live/download?project=${encodeURIComponent(projectSlug)}&path=${encodeURIComponent(cleanPath)}`;
  try {
    const res = await fetch(dlUrl, {
      method: "GET",
      headers: workspaceClientHeaders(),
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = objUrl;
    a.download = cleanPath.split("/").pop() || "download";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(objUrl), 5_000);
  } catch {
    // ignore transient download error
  }
}

interface SmartLinkifiedTextProps {
  text: string;
  dark: boolean;
  knownFiles?: Set<string>;
  projectSlug?: string;
  onOpenFile?: (path: string, range?: { startLine: number; endLine?: number }) => void;
  onOpenPreview?: (url?: string) => void;
  className?: string;
}

const COMBINED_TOKEN_REGEX =
  /(`[^`\n]+`)|(\[([^\]\n]+)\]\(([^)\s]+)\))|(https?:\/\/[^\s<>"'`]+)|((?:\/workspace\/[a-zA-Z0-9_-]+\/|\.?\/)?[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*\.[a-zA-Z0-9]{1,8}(?::\d+(?::\d+)?|#L\d+(?:-L?\d+)?)?)/g;

/**
 * Antigravity-style inline clickable file / image / artifact chip with optional 1-click Download.
 */
export function ClickableWorkspaceFileChip({
  filePath,
  label,
  dark,
  projectSlug,
  lineRange,
  onOpenFile,
}: {
  filePath: string;
  label?: React.ReactNode;
  dark: boolean;
  projectSlug?: string;
  lineRange?: { startLine: number; endLine?: number };
  onOpenFile: (path: string, range?: { startLine: number; endLine?: number }) => void;
}) {
  const isMedia = /\.(png|jpe?g|webp|gif|svg|mp4|webm|mov|mp3|wav|pdf|zip)$/i.test(filePath);
  const displayName = label ?? (filePath.split("/").pop() || filePath);

  return (
    <span
      data-testid="chat-file-chip"
      data-file-path={filePath}
      className={`group/fchip mx-0.5 inline-flex max-w-full items-center rounded px-1 py-px align-baseline transition-colors ${
        dark
          ? "text-[#7EA6D8] hover:bg-white/[0.055] hover:text-[#A8C9EE]"
          : "text-[#1E4F85] hover:bg-black/[0.05] hover:text-[#14375E]"
      }`}
    >
      <button
        type="button"
        onClick={() => onOpenFile(filePath, lineRange)}
        title={
          lineRange
            ? `Jump to ${filePath} L${lineRange.startLine}${lineRange.endLine && lineRange.endLine > lineRange.startLine ? `–${lineRange.endLine}` : ""}`
            : isMedia
              ? `Preview ${filePath} in Workspace`
              : `Open ${filePath} in Workspace`
        }
        className="inline-flex max-w-full items-center gap-1 font-mono text-[12px] font-medium cursor-pointer touch-manipulation"
      >
        <FileTypeIcon path={filePath} size={12} dark={dark} />
        <span className="truncate max-w-[210px] sm:max-w-[320px] group-hover/fchip:underline underline-offset-2">
          {displayName}
        </span>
      </button>
      {projectSlug && (
        <button
          type="button"
          data-testid="chat-file-download-btn"
          onClick={(e) => {
            e.stopPropagation();
            void downloadWorkspaceFileFromChat(projectSlug, filePath);
          }}
          title={`Download ${filePath.split("/").pop() || filePath}`}
          aria-label={`Download ${filePath}`}
          className={`ml-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded cursor-pointer opacity-55 transition-opacity hover:opacity-100 ${
            dark ? "hover:bg-white/[0.08] text-[#9CC0E6]" : "hover:bg-black/[0.06] text-[#1E4F85]"
          }`}
        >
          <Download className="h-2.5 w-2.5" />
        </button>
      )}
    </span>
  );
}

export function ActionableUrlAnchor({
  href,
  label,
  dark,
  projectSlug,
  onOpenPreview,
  onOpenFile,
}: {
  href: string;
  label?: React.ReactNode;
  dark: boolean;
  projectSlug?: string;
  onOpenPreview?: (url?: string) => void;
  onOpenFile?: (path: string, range?: { startLine: number; endLine?: number }) => void;
}) {
  const [hoverOpen, setHoverOpen] = useState(false);
  const [previewMeta, setPreviewMeta] = useState<LinkPreviewMetadata | null>(null);
  const hoverTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current !== null) window.clearTimeout(hoverTimerRef.current);
    };
  }, []);

  const sanitized = sanitizeLinkHref(href);
  if (!sanitized) {
    return <span>{label ?? href}</span>;
  }

  if (sanitized.kind === "workspace_file" && sanitized.filePath) {
    const fp = sanitized.filePath;
    if (!onOpenFile) {
      return <code className="font-mono text-[11.5px]">{label ?? fp}</code>;
    }
    return (
      <ClickableWorkspaceFileChip
        filePath={fp}
        label={label}
        dark={dark}
        projectSlug={projectSlug}
        lineRange={
          sanitized.fileLine
            ? { startLine: sanitized.fileLine, endLine: sanitized.fileEndLine }
            : undefined
        }
        onOpenFile={onOpenFile}
      />
    );
  }

  if (sanitized.kind === "local_preview" && onOpenPreview) {
    const rawText = typeof label === "string" ? label : sanitized.safeHref;
    return (
      <button
        type="button"
        onClick={() => onOpenPreview(sanitized.safeHref)}
        title={`Open live workspace preview (${sanitized.safeHref})`}
        className={`mx-0.5 inline-flex max-w-full items-center gap-1 rounded px-1.5 py-px font-mono text-[11.5px] font-medium align-baseline cursor-pointer transition-colors touch-manipulation ${
          dark
            ? "bg-emerald-500/[0.09] text-emerald-300/90 hover:bg-emerald-500/[0.16]"
            : "bg-emerald-500/10 text-emerald-800 hover:bg-emerald-500/15"
        }`}
      >
        <Eye className="h-3 w-3 shrink-0" />
        <span className="truncate max-w-[220px] sm:max-w-[320px]">{rawText}</span>
      </button>
    );
  }

  const isRawUrlLabel =
    typeof label === "string" &&
    (label.trim() === href.trim() ||
      label.trim() === sanitized.safeHref ||
      /^https?:\/\//i.test(label.trim()));

  const compactInfo = isRawUrlLabel
    ? formatCompactUrlDisplay(sanitized.safeHref, 42)
    : null;

  const isExternalHttp = sanitized.kind === "external";

  const handleEnter = () => {
    if (!isExternalHttp) return;
    if (hoverTimerRef.current !== null) window.clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = window.setTimeout(() => {
      setHoverOpen(true);
      void fetchLinkPreviewClient(sanitized.safeHref).then((meta) => {
        if (meta) setPreviewMeta(meta);
      });
    }, 340);
  };

  const handleLeave = () => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    setHoverOpen(false);
  };

  return (
    <span
      className="relative inline-flex max-w-full align-baseline"
      onMouseEnter={handleEnter}
      onMouseLeave={handleLeave}
    >
      <a
        href={sanitized.safeHref}
        target={sanitized.kind === "mailto" ? undefined : "_blank"}
        rel={sanitized.kind === "mailto" ? undefined : "noopener noreferrer"}
        title={previewMeta?.title ? `${previewMeta.title} — ${sanitized.safeHref}` : sanitized.safeHref}
        className={`inline-flex max-w-full items-center gap-1 rounded-md px-1 py-0.5 font-medium underline decoration-current/35 underline-offset-2 align-baseline transition-colors touch-manipulation ${
          dark
            ? "text-[#8DB6E0] hover:bg-[#5D89B8]/14 hover:text-[#B4D1EE] hover:decoration-[#8DB6E0]"
            : "text-[#1E4F85] hover:bg-[#2B5D94]/10 hover:text-[#163A63] hover:decoration-[#1E4F85]"
        }`}
      >
        {compactInfo ? (
          <span className="max-w-[240px] sm:max-w-[380px] truncate font-mono text-[12px]">
            {previewMeta?.title || compactInfo.compact}
          </span>
        ) : (
          <span className="break-words [word-break:break-word]">{label ?? sanitized.safeHref}</span>
        )}
        <ExternalLink className="h-3 w-3 shrink-0 opacity-80" strokeWidth={2} />
      </a>

      {hoverOpen && previewMeta && (
        <span
          role="tooltip"
          data-testid="hover-link-preview-card"
          className={`pointer-events-none absolute bottom-[calc(100%+6px)] left-0 z-[75] w-64 rounded-xl border p-2.5 text-left shadow-xl ${
            dark
              ? "border-white/[0.11] bg-[#15161B] text-[#E6E7EC]"
              : "border-[#D6D2C9] bg-[#F7F5F0] text-[#17181C]"
          }`}
        >
          <span className="flex items-start gap-2">
            {previewMeta.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={previewMeta.image}
                alt=""
                className="h-10 w-10 shrink-0 rounded-md object-cover border border-white/10"
              />
            ) : (
              <span
                className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${
                  dark ? "bg-white/[0.06] text-zinc-300" : "bg-black/[0.05] text-zinc-600"
                }`}
              >
                <Globe className="h-3.5 w-3.5" />
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12px] font-semibold leading-snug">
                {previewMeta.title}
              </span>
              {previewMeta.description && (
                <span
                  className={`mt-0.5 line-clamp-2 block text-[11px] leading-snug ${
                    dark ? "text-[#9499A6]" : "text-[#585E6B]"
                  }`}
                >
                  {previewMeta.description}
                </span>
              )}
              <span
                className={`mt-1 block truncate font-mono text-[10px] ${
                  dark ? "text-[#7A808E]" : "text-[#6B7180]"
                }`}
              >
                {previewMeta.siteName || previewMeta.domain}
              </span>
            </span>
          </span>
        </span>
      )}
    </span>
  );
}

export function InlineCodePill({
  value,
  dark,
  knownFiles,
  projectSlug,
  onOpenFile,
  onOpenPreview,
}: {
  value: string;
  dark: boolean;
  knownFiles?: Set<string>;
  projectSlug?: string;
  onOpenFile?: (path: string, range?: { startLine: number; endLine?: number }) => void;
  onOpenPreview?: (url?: string) => void;
}) {
  const trimmed = value.trim();

  // 1. If inline code contains a single clean URL or local preview path, make it clickable!
  if (/^https?:\/\/\S+$/i.test(trimmed) || trimmed.startsWith("/api/coding/preview-proxy/")) {
    const { cleanUrl, trailing } = stripTrailingUrlPunctuation(trimmed);
    if (cleanUrl && sanitizeLinkHref(cleanUrl)) {
      return (
        <>
          <ActionableUrlAnchor
            href={cleanUrl}
            label={cleanUrl}
            dark={dark}
            projectSlug={projectSlug}
            onOpenPreview={onOpenPreview}
            onOpenFile={onOpenFile}
          />
          {trailing ? <span>{trailing}</span> : null}
        </>
      );
    }
  }

  // 2. If inline code references an existing workspace file/image (e.g. `src/server.js:12`, `logo.png`), jump to workspace + 1-click download!
  if (knownFiles && knownFiles.size > 0 && onOpenFile) {
    const resolved = resolveWorkspaceFileToken(trimmed, knownFiles, projectSlug);
    if (resolved) {
      return (
        <ClickableWorkspaceFileChip
          filePath={resolved.path}
          label={resolved.display}
          dark={dark}
          projectSlug={projectSlug}
          lineRange={
            resolved.line
              ? { startLine: resolved.line, endLine: resolved.endLine }
              : undefined
          }
          onOpenFile={onOpenFile}
        />
      );
    }
  }

  // 3. Quiet borderless inline code span matching Antigravity typography (`word-break: break-word`)
  return (
    <code
      className={`mx-0.5 inline rounded px-1.5 py-px font-mono text-[11.5px] font-normal break-words [word-break:break-word] ${
        dark
          ? "bg-white/[0.06] text-[#D8DCE5]"
          : "bg-black/[0.055] text-[#1A1D24]"
      }`}
    >
      {value}
    </code>
  );
}

export function SmartLinkifiedText({
  text,
  dark,
  knownFiles,
  projectSlug,
  onOpenFile,
  onOpenPreview,
  className = "",
}: SmartLinkifiedTextProps) {
  if (!text) return null;

  const nodes: React.ReactNode[] = [];
  const re = new RegExp(COMBINED_TOKEN_REGEX.source, "g");
  let lastIdx = 0;
  let match = re.exec(text);
  let keySeq = 0;

  while (match) {
    const full = match[0];
    const idx = match.index;

    if (match[1]) {
      if (idx > lastIdx) {
        nodes.push(<span key={`t-${keySeq++}`}>{text.slice(lastIdx, idx)}</span>);
      }
      nodes.push(
        <InlineCodePill
          key={`c-${keySeq++}`}
          value={full.slice(1, -1)}
          dark={dark}
          knownFiles={knownFiles}
          projectSlug={projectSlug}
          onOpenFile={onOpenFile}
          onOpenPreview={onOpenPreview}
        />,
      );
      lastIdx = idx + full.length;
    } else if (match[2] && match[3] && match[4]) {
      const labelText = match[3];
      const rawUrl = match[4];
      const safe = sanitizeLinkHref(rawUrl);
      if (safe) {
        if (idx > lastIdx) {
          nodes.push(<span key={`t-${keySeq++}`}>{text.slice(lastIdx, idx)}</span>);
        }
        nodes.push(
          <ActionableUrlAnchor
            key={`md-${keySeq++}`}
            href={safe.safeHref}
            label={labelText}
            dark={dark}
            projectSlug={projectSlug}
            onOpenPreview={onOpenPreview}
            onOpenFile={onOpenFile}
          />,
        );
        lastIdx = idx + full.length;
      }
    } else if (match[5]) {
      const { cleanUrl, trailing } = stripTrailingUrlPunctuation(full);
      if (cleanUrl && sanitizeLinkHref(cleanUrl)) {
        if (idx > lastIdx) {
          nodes.push(<span key={`t-${keySeq++}`}>{text.slice(lastIdx, idx)}</span>);
        }
        nodes.push(
          <ActionableUrlAnchor
            key={`u-${keySeq++}`}
            href={cleanUrl}
            label={cleanUrl}
            dark={dark}
            projectSlug={projectSlug}
            onOpenPreview={onOpenPreview}
            onOpenFile={onOpenFile}
          />,
        );
        if (trailing) {
          nodes.push(<span key={`tr-${keySeq++}`}>{trailing}</span>);
        }
        lastIdx = idx + full.length;
      }
    } else if (match[6] && knownFiles && knownFiles.size > 0 && onOpenFile) {
      const prevCh = idx > 0 ? text[idx - 1] : " ";
      if (/[\s([{"'`,;:]/.test(prevCh)) {
        const resolved = resolveWorkspaceFileToken(full, knownFiles, projectSlug);
        if (resolved) {
          if (idx > lastIdx) {
            nodes.push(<span key={`t-${keySeq++}`}>{text.slice(lastIdx, idx)}</span>);
          }
          nodes.push(
            <ClickableWorkspaceFileChip
              key={`f-${keySeq++}`}
              filePath={resolved.path}
              label={resolved.display}
              dark={dark}
              projectSlug={projectSlug}
              lineRange={
                resolved.line
                  ? { startLine: resolved.line, endLine: resolved.endLine }
                  : undefined
              }
              onOpenFile={onOpenFile}
            />,
          );
          lastIdx = idx + full.length;
        }
      }
    }

    match = re.exec(text);
  }

  if (lastIdx < text.length) {
    nodes.push(<span key={`t-${keySeq++}`}>{text.slice(lastIdx)}</span>);
  }

  return <span className={className}>{nodes}</span>;
}
