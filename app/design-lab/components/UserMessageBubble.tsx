"use client";

import { useState } from "react";
import { Check, Copy, ExternalLink, RotateCcw, Send, X } from "lucide-react";
import { FileTypeIcon } from "./BrandFileIcons";
import {
  copyTextWithFallback,
  formatCompactUrlDisplay,
  sanitizeLinkHref,
  stripTrailingUrlPunctuation,
} from "@/app/lib/coding/messageFormatting";
import type { ExecutionMode } from "../data/prototypeEngine";

interface UserMessageBubbleProps {
  prompt: string;
  startedAt: string;
  mode: ExecutionMode;
  projectFolder: string;
  dark: boolean;
  variant: "atelier" | "forge" | "conductor";
  onEditResubmit?: (nextPrompt: string, mode: ExecutionMode) => void;
  onClickFileMention?: (fileToken: string) => void;
}

const TOKEN_SPLIT_RE =
  /(https?:\/\/[^\s<>"'`]+|@?[a-zA-Z0-9_./-]+\.(?:tsx|ts|jsx|js|py|json|css|html|md|sql|go|rs|yml|yaml|sh)\b|\/(?:diff|plan|crawl|ask|qa|test)\b|\bDockerfile\b)/g;

/**
 * Clean, minimal right-aligned user prompt bubble inspired by modern obsidian agent studios:
 * breathable prose inside a soft matte surface, with quiet timestamp + copy + undo/edit underneath.
 */
export function UserMessageBubble({
  prompt,
  startedAt,
  mode,
  projectFolder: _projectFolder,
  dark,
  variant,
  onEditResubmit,
  onClickFileMention,
}: UserMessageBubbleProps) {
  void _projectFolder;
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(prompt);

  const handleCopy = () => {
    void copyTextWithFallback(prompt).then((ok) => {
      if (ok) {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      }
    });
  };

  const handleSaveEdit = () => {
    const clean = draft.trim();
    if (!clean) return;
    setEditing(false);
    onEditResubmit?.(clean, mode);
  };

  const bubbleStyle =
    variant === "forge"
      ? dark
        ? "bg-[#1D1D21] border-white/[0.07] text-[#F4F4F6]"
        : "bg-[#EAECEF] border-slate-200/90 text-[#0C0E12]"
      : variant === "conductor"
        ? dark
          ? "bg-[#191F2B] border-white/[0.08] text-[#F4F4F6]"
          : "bg-[#E9F1FA] border-[#C5D8EE] text-[#0C0E12]"
        : dark
          ? "bg-[#1C1C20] border-white/[0.08] text-[#F4F4F6]"
          : "bg-[#EFECE5] border-[#DDD7CB] text-[#0C0E12]";

  const muted = dark ? "text-[#8B8F9A]" : "text-[#4D5462]";
  const iconHover = dark
    ? "text-[#8B8F9A] hover:text-[#F4F4F6] hover:bg-white/[0.07]"
    : "text-[#4D5462] hover:text-[#0C0E12] hover:bg-black/[0.06]";

  const tokenChip = dark
    ? "bg-white/[0.08] text-[#F4F4F6] hover:bg-white/[0.14]"
    : "bg-white/90 border border-[#CFCAC0] text-[#0C0E12] hover:bg-white";

  const parts = prompt.split(TOKEN_SPLIT_RE);

  return (
    <div className="flex w-full max-w-full min-w-0 justify-end overflow-x-hidden">
      <div className="group w-full max-w-[90%] min-w-0 space-y-1.5">
        {/* Clean compact user bubble — zero noisy header bars inside */}
        <div
          className={`relative w-full max-w-full overflow-hidden rounded-2xl border px-3.5 py-2.5 transition-colors ${bubbleStyle}`}
        >
          {editing ? (
            <div className="space-y-2">
              <textarea
                rows={3}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    handleSaveEdit();
                  }
                  if (e.key === "Escape") setEditing(false);
                }}
                aria-label="Edit prompt text"
                autoFocus
                className={`w-full resize-none rounded-xl border px-3 py-2 text-[13px] leading-relaxed outline-none ${
                  dark
                    ? "border-white/15 bg-[#0D0D10] text-[#F4F4F6]"
                    : "border-[#BDB8AE] bg-white text-[#0C0E12]"
                }`}
              />
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium cursor-pointer ${muted} hover:text-current`}
                >
                  <X className="h-3 w-3" />
                  <span>Cancel</span>
                </button>
                <button
                  type="button"
                  onClick={handleSaveEdit}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#2563EB] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#1D4ED8] cursor-pointer"
                >
                  <Send className="h-3 w-3" />
                  <span>Re-run</span>
                </button>
              </div>
            </div>
          ) : (
            <p className="text-[13px] font-normal leading-[1.58] tracking-[-0.005em] break-words [overflow-wrap:anywhere]">
              {parts.map((part, idx) => {
                if (!part) return null;
                if (/^https?:\/\//i.test(part)) {
                  const { cleanUrl, trailing } = stripTrailingUrlPunctuation(part);
                  const safe = sanitizeLinkHref(cleanUrl);
                  if (safe) {
                    return (
                      <span key={idx}>
                        <a
                          href={safe.safeHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={safe.safeHref}
                          className={`inline-flex max-w-full items-center gap-1 underline underline-offset-2 align-baseline ${
                            dark ? "text-[#7DD3FC] hover:text-[#BAE6FD]" : "text-[#1D4ED8] hover:text-[#1E3A8A]"
                          }`}
                        >
                          <span className="max-w-[230px] sm:max-w-[340px] truncate font-mono text-[12px]">
                            {formatCompactUrlDisplay(safe.safeHref, 40).compact}
                          </span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                        {trailing}
                      </span>
                    );
                  }
                }
                if (/^\/(?:diff|plan|crawl|ask|qa|test)$/.test(part)) {
                  return (
                    <span
                      key={idx}
                      className={`mx-0.5 inline-flex items-center rounded px-1.5 py-0.5 font-mono text-[11.5px] font-medium ${
                        dark
                          ? "bg-sky-500/15 text-sky-300"
                          : "bg-sky-50 text-[#0F4C75]"
                      }`}
                    >
                      {part}
                    </span>
                  );
                }
                const FRAMEWORK_PROPER_NOUNS =
                  /^(node|next|react|vue|nuxt|three|express|nest|chart|discord|solid|alpine|ember|electron|nw|p5|d3|anime|tone|babylon|pixi|hls|video|pdf|fuse|day)\.js$/i;
                if (
                  !FRAMEWORK_PROPER_NOUNS.test(part.replace(/^@/, "")) &&
                  (/^@?[a-zA-Z0-9_./-]+\.(?:tsx|ts|jsx|js|py|json|css|html|md|sql|go|rs|yml|yaml|sh)$/.test(
                    part,
                  ) ||
                    part === "Dockerfile")
                ) {
                  const cleanFile = part.replace(/^@/, "");
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => onClickFileMention?.(cleanFile)}
                      className={`mx-0.5 inline-flex items-center gap-1 rounded px-1.5 py-0.5 align-baseline font-mono text-[11.5px] font-medium cursor-pointer transition-colors ${tokenChip}`}
                    >
                      <FileTypeIcon path={cleanFile} size={12} dark={dark} />
                      <span>{cleanFile}</span>
                    </button>
                  );
                }
                return <span key={idx}>{part}</span>;
              })}
            </p>
          )}
        </div>

        {/* Quiet metadata + ghost Copy & Undo/Edit actions right below bubble */}
        {!editing && (
          <div className="flex items-center justify-end gap-1.5 px-1">
            {mode === "plan" && (
              <span className={`font-mono text-[10.5px] ${dark ? "text-amber-300" : "text-amber-700"}`}>
                Plan ·
              </span>
            )}
            <span className={`text-[11px] tabular-nums ${muted}`}>{startedAt}</span>
            <button
              type="button"
              onClick={handleCopy}
              title="Copy prompt"
              aria-label="Copy prompt"
              className={`flex h-5 w-5 items-center justify-center rounded cursor-pointer transition-colors ${iconHover}`}
            >
              {copied ? (
                <Check className={`h-3 w-3 ${dark ? "text-emerald-400" : "text-emerald-700"}`} />
              ) : (
                <Copy className="h-3 w-3" />
              )}
            </button>
            {onEditResubmit && (
              <button
                type="button"
                onClick={() => {
                  setDraft(prompt);
                  setEditing(true);
                }}
                title="Edit & re-run prompt"
                aria-label="Edit and re-run prompt"
                className={`flex h-5 w-5 items-center justify-center rounded cursor-pointer transition-colors ${iconHover}`}
              >
                <RotateCcw className="h-3 w-3" />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
