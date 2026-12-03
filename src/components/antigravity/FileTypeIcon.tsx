"use client";

import {
  Database,
  FileCode2,
  FileImage,
  FileJson,
  FileText,
  Palette,
} from "lucide-react";

/**
 * Crisp file-type vector icons matching Antigravity's quiet file activity rows.
 * Zero emoji-as-icons; consistent stroke weight and subtle semantic color.
 */
export function FileTypeIcon({
  filePath,
  className = "h-3.5 w-3.5",
}: {
  filePath: string;
  className?: string;
}) {
  const lower = filePath.toLowerCase();

  if (lower.endsWith(".tsx") || lower.endsWith(".jsx")) {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className={`${className} text-sky-400 shrink-0`}
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="2.1" fill="currentColor" />
        <ellipse
          cx="12"
          cy="12"
          rx="9.5"
          ry="3.8"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <ellipse
          cx="12"
          cy="12"
          rx="9.5"
          ry="3.8"
          stroke="currentColor"
          strokeWidth="1.5"
          transform="rotate(60 12 12)"
        />
        <ellipse
          cx="12"
          cy="12"
          rx="9.5"
          ry="3.8"
          stroke="currentColor"
          strokeWidth="1.5"
          transform="rotate(120 12 12)"
        />
      </svg>
    );
  }

  if (lower.endsWith(".ts") || lower.endsWith(".mts")) {
    return (
      <span
        className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] bg-sky-500/20 font-mono text-[8px] font-bold tracking-tighter text-sky-300"
        aria-hidden="true"
      >
        TS
      </span>
    );
  }

  if (lower.endsWith(".sql")) {
    return <Database className={`${className} text-emerald-400 shrink-0`} strokeWidth={1.7} />;
  }

  if (lower.endsWith(".css") || lower.endsWith(".scss")) {
    return <Palette className={`${className} text-sky-300 shrink-0`} strokeWidth={1.7} />;
  }

  if (lower.endsWith(".json")) {
    return <FileJson className={`${className} text-amber-300 shrink-0`} strokeWidth={1.7} />;
  }

  if (lower.endsWith(".png") || lower.endsWith(".jpg") || lower.endsWith(".webp")) {
    return <FileImage className={`${className} text-zinc-300 shrink-0`} strokeWidth={1.7} />;
  }

  if (lower.endsWith(".md") || lower.endsWith(".txt")) {
    return <FileText className={`${className} text-zinc-400 shrink-0`} strokeWidth={1.7} />;
  }

  return <FileCode2 className={`${className} text-zinc-400 shrink-0`} strokeWidth={1.7} />;
}
