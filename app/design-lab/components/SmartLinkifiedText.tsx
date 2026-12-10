"use client";

import { ExternalLink, Eye } from "lucide-react";
import { FileTypeIcon } from "./BrandFileIcons";
import {
  formatCompactUrlDisplay,
  resolveWorkspaceFileToken,
  sanitizeLinkHref,
  stripTrailingUrlPunctuation,
} from "@/app/lib/coding/messageFormatting";

interface SmartLinkifiedTextProps {
  text: string;
  dark: boolean;
  knownFiles?: Set<string>;
  projectSlug?: string;
  onOpenFile?: (path: string) => void;
  onOpenPreview?: (url?: string) => void;
  className?: string;
}

const COMBINED_TOKEN_REGEX =
  /(`[^`\n]+`)|(\[([^\]\n]+)\]\(([^)\s]+)\))|(https?:\/\/[^\s<>"'`]+)|((?:\/workspace\/[a-zA-Z0-9_-]+\/|\.?\/)?[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*\.[a-zA-Z0-9]{1,8}(?::\d+(?::\d+)?|#L\d+(?:-L?\d+)?)?)/g;

export function ActionableUrlAnchor({
  href,
  label,
  dark,
  onOpenPreview,
  onOpenFile,
}: {
  href: string;
  label?: React.ReactNode;
  dark: boolean;
  onOpenPreview?: (url?: string) => void;
  onOpenFile?: (path: string) => void;
}) {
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
      <button
        type="button"
        onClick={() => onOpenFile(fp)}
        title={`Open ${fp} in workspace inspector`}
        className={`mx-0.5 inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[11.5px] font-medium align-baseline cursor-pointer transition-colors touch-manipulation ${
          dark
            ? "border-sky-400/30 bg-sky-500/12 text-sky-200 hover:border-sky-400/55 hover:bg-sky-500/20"
            : "border-[#2563EB]/30 bg-sky-50 text-[#1D4ED8] hover:border-[#2563EB]/55 hover:bg-sky-100"
        }`}
      >
        <FileTypeIcon path={fp} size={12} dark={dark} />
        <span className="truncate max-w-[230px] sm:max-w-[340px]">
          {label ?? fp}
        </span>
      </button>
    );
  }

  if (sanitized.kind === "local_preview" && onOpenPreview) {
    const rawText = typeof label === "string" ? label : sanitized.safeHref;
    return (
      <button
        type="button"
        onClick={() => onOpenPreview(sanitized.safeHref)}
        title={`Open live workspace preview (${sanitized.safeHref})`}
        className={`mx-0.5 inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[11.5px] font-semibold align-baseline cursor-pointer transition-colors touch-manipulation ${
          dark
            ? "border-emerald-400/35 bg-emerald-500/12 text-emerald-300 hover:bg-emerald-500/22"
            : "border-emerald-700/30 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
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

  return (
    <a
      href={sanitized.safeHref}
      target={sanitized.kind === "mailto" ? undefined : "_blank"}
      rel={sanitized.kind === "mailto" ? undefined : "noopener noreferrer"}
      title={sanitized.safeHref}
      className={`inline-flex max-w-full items-center gap-1 rounded-md px-1 py-0.5 font-medium underline decoration-current/40 underline-offset-2 align-baseline transition-colors touch-manipulation ${
        dark
          ? "text-[#7DD3FC] hover:bg-sky-500/14 hover:text-[#BAE6FD] hover:decoration-[#7DD3FC] active:bg-sky-500/22"
          : "text-[#1D4ED8] hover:bg-blue-500/10 hover:text-[#1E3A8A] hover:decoration-[#1D4ED8] active:bg-blue-500/16"
      }`}
    >
      {compactInfo ? (
        <span className="max-w-[240px] sm:max-w-[380px] truncate font-mono text-[12px]">
          {compactInfo.compact}
        </span>
      ) : (
        <span className="break-words [word-break:break-word]">{label ?? sanitized.safeHref}</span>
      )}
      <ExternalLink className="h-3 w-3 shrink-0 opacity-85" strokeWidth={2} />
    </a>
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
  onOpenFile?: (path: string) => void;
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
            onOpenPreview={onOpenPreview}
            onOpenFile={onOpenFile}
          />
          {trailing ? <span>{trailing}</span> : null}
        </>
      );
    }
  }

  // 2. If inline code references an existing workspace file (e.g. `src/server.js:12`), jump to inspector!
  if (knownFiles && knownFiles.size > 0 && onOpenFile) {
    const resolved = resolveWorkspaceFileToken(trimmed, knownFiles, projectSlug);
    if (resolved) {
      return (
        <button
          type="button"
          onClick={() => onOpenFile(resolved.path)}
          title={`Open ${resolved.path} in workspace inspector`}
          className={`mx-0.5 inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[11.5px] font-medium align-baseline cursor-pointer transition-colors touch-manipulation ${
            dark
              ? "border-sky-400/30 bg-sky-500/12 text-sky-200 hover:border-sky-400/55 hover:bg-sky-500/20"
              : "border-[#2563EB]/30 bg-sky-50 text-[#1D4ED8] hover:border-[#2563EB]/55 hover:bg-sky-100"
          }`}
        >
          <FileTypeIcon path={resolved.path} size={12} dark={dark} />
          <span className="break-all sm:break-normal">{resolved.display}</span>
        </button>
      );
    }
  }

  // 3. Distinct mobile-safe inline code pill badge (`word-break: break-word`)
  return (
    <code
      className={`mx-0.5 inline rounded-md border px-1.5 py-0.5 font-mono text-[11.5px] font-medium break-words [word-break:break-word] ${
        dark
          ? "border-white/[0.13] bg-white/[0.075] text-[#F1F5F9]"
          : "border-[#D5D0C5] bg-[#F1EFEA] text-[#0C0E12]"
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
      // Backtick span: `token`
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
      // Markdown link: [label](url)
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
            onOpenPreview={onOpenPreview}
            onOpenFile={onOpenFile}
          />,
        );
        lastIdx = idx + full.length;
      }
    } else if (match[5]) {
      // Bare URL: https://...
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
            <button
              key={`f-${keySeq++}`}
              type="button"
              onClick={() => onOpenFile(resolved.path)}
              title={`Open ${resolved.path} in workspace inspector`}
              className={`mx-0.5 inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[11.5px] font-medium align-baseline cursor-pointer transition-colors touch-manipulation ${
                dark
                  ? "border-sky-400/30 bg-sky-500/12 text-sky-200 hover:border-sky-400/55 hover:bg-sky-500/20"
                  : "border-[#2563EB]/30 bg-sky-50 text-[#1D4ED8] hover:border-[#2563EB]/55 hover:bg-sky-100"
              }`}
            >
              <FileTypeIcon path={resolved.path} size={12} dark={dark} />
              <span className="break-all sm:break-normal">{resolved.display}</span>
            </button>,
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
