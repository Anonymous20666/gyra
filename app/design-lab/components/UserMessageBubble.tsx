"use client";

import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Globe,
  Loader2,
  Pencil,
  RotateCcw,
  Send,
  X,
} from "lucide-react";
import { FileTypeIcon } from "./BrandFileIcons";
import {
  ChatMediaAttachmentStrip,
  extractChatMediaAttachments,
} from "./ChatMediaAttachmentStrip";
import {
  copyTextWithFallback,
  formatCompactUrlDisplay,
  sanitizeLinkHref,
  stripTrailingUrlPunctuation,
} from "@/app/lib/coding/messageFormatting";
import type { ExecutionMode, UserPromptDeliveryStatus } from "../data/prototypeEngine";

interface UserMessageBubbleProps {
  prompt: string;
  startedAt: string;
  mode: ExecutionMode;
  projectFolder: string;
  projectSlug?: string;
  dark: boolean;
  variant: "atelier" | "forge" | "conductor";
  deliveryStatus?: UserPromptDeliveryStatus;
  onRetryDelivery?: () => void;
  onEditResubmit?: (nextPrompt: string, mode: ExecutionMode) => void;
  onReversePrompt?: () => void;
  hasSubsequentTurns?: boolean;
  onClickFileMention?: (fileToken: string) => void;
}

const TOKEN_SPLIT_RE =
  /(\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>"'`]+|@?[a-zA-Z0-9_./-]+\.(?:tsx|ts|jsx|js|py|json|css|html|md|sql|go|rs|yml|yaml|sh|png|jpe?g|webp|gif|svg|mp4|webm|pdf|zip)\b|\/(?:diff|plan|crawl|ask|qa|test)\b|\bDockerfile\b)/g;

const COLLAPSED_MAX_PX = 122;
const COLLAPSE_CHAR_THRESHOLD = 260;
const COLLAPSE_LINE_THRESHOLD = 5;

/**
 * Clean, minimal right-aligned user prompt bubble:
 * - Preserves exact paragraph & line-break formatting on pasted text (`whitespace-pre-wrap`)
 * - Long prompts stay compact with a matched bottom fade; tapping expands the bubble taller
 *   and makes the full prompt smoothly scrollable inside the bubble itself
 * - Displays restrained network delivery state (`Sending…`, `Pending delivery`, `Retry send`, `Accepted`)
 */
function UserMessageBubbleInner({
  prompt,
  startedAt,
  mode,
  projectFolder: _projectFolder,
  projectSlug,
  dark,
  variant,
  deliveryStatus,
  onRetryDelivery,
  onEditResubmit,
  onReversePrompt,
  hasSubsequentTurns = false,
  onClickFileMention,
}: UserMessageBubbleProps) {
  void _projectFolder;
  const [copied, setCopied] = useState(false);
  const [confirmingReverse, setConfirmingReverse] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(prompt);
  const [expanded, setExpanded] = useState(false);
  const [measuredOverflow, setMeasuredOverflow] = useState(false);
  const [canScrollDown, setCanScrollDown] = useState(false);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const lastScrollTsRef = useRef(0);

  const { cleanText: displayPromptText, mediaItems } = extractChatMediaAttachments(
    prompt,
    projectSlug,
  );
  const effectiveText = mediaItems.length > 0 ? displayPromptText : prompt;

  const lineCount = effectiveText.split("\n").length;
  const heuristicLong =
    effectiveText.length > COLLAPSE_CHAR_THRESHOLD || lineCount > COLLAPSE_LINE_THRESHOLD;
  const isLongPrompt = measuredOverflow || heuristicLong;
  const isCollapsed = isLongPrompt && !expanded;

  const updateScrollCue = useCallback(() => {
    const el = contentRef.current;
    if (!el) return;
    if (el.scrollHeight > COLLAPSED_MAX_PX + 10) {
      setMeasuredOverflow(true);
    } else if (!heuristicLong) {
      setMeasuredOverflow(false);
    }
    const remaining = el.scrollHeight - el.scrollTop - el.clientHeight;
    setCanScrollDown(remaining > 8);
  }, [heuristicLong]);

  useLayoutEffect(() => {
    if (editing) return;
    updateScrollCue();
  }, [effectiveText, expanded, editing, updateScrollCue]);

  useEffect(() => {
    if (editing || typeof ResizeObserver === "undefined") return;
    const el = contentRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => updateScrollCue());
    ro.observe(el);
    return () => ro.disconnect();
  }, [editing, updateScrollCue]);

  const handleToggleExpand = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isLongPrompt || editing) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("a, button")) return;
    if (Date.now() - lastScrollTsRef.current < 240) return;
    const sel = typeof window !== "undefined" ? window.getSelection()?.toString() : "";
    if (sel && sel.trim().length > 0) return;
    setExpanded((prev) => {
      const next = !prev;
      if (!next && contentRef.current) {
        contentRef.current.scrollTop = 0;
      }
      return next;
    });
  };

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
        ? "bg-[#1A1B20] border-white/[0.06] text-[#F0F1F4]"
        : "bg-[#EFECE6] border-black/[0.06] text-[#14161A]"
      : variant === "conductor"
        ? dark
          ? "bg-[#191D26] border-white/[0.06] text-[#F0F1F4]"
          : "bg-[#EAEFF6] border-black/[0.06] text-[#14161A]"
        : dark
          ? "bg-[#1A1B20] border-white/[0.06] text-[#F0F1F4]"
          : "bg-[#EFECE6] border-black/[0.06] text-[#14161A]";

  const fadeBg =
    variant === "forge"
      ? dark
        ? "from-[#1A1B20] via-[#1A1B20]/85 to-transparent"
        : "from-[#EFECE6] via-[#EFECE6]/85 to-transparent"
      : variant === "conductor"
        ? dark
          ? "from-[#191D26] via-[#191D26]/85 to-transparent"
          : "from-[#EAEFF6] via-[#EAEFF6]/85 to-transparent"
        : dark
          ? "from-[#1A1B20] via-[#1A1B20]/85 to-transparent"
          : "from-[#EFECE6] via-[#EFECE6]/85 to-transparent";

  const muted = dark ? "text-[#8B8F9A]" : "text-[#4D5462]";
  const iconHover = dark
    ? "text-[#8B8F9A] hover:text-[#F4F4F6] hover:bg-white/[0.07]"
    : "text-[#4D5462] hover:text-[#0C0E12] hover:bg-black/[0.06]";

  const tokenChip = dark
    ? "bg-white/[0.08] text-[#F4F4F6] hover:bg-white/[0.14]"
    : "bg-white/90 border border-[#CFCAC0] text-[#0C0E12] hover:bg-white";

  const parts = effectiveText.split(TOKEN_SPLIT_RE);

  const hasUrgentDeliveryState =
    deliveryStatus === "sending" ||
    deliveryStatus === "pending_delivery" ||
    deliveryStatus === "failed_submission";

  return (
    <div className="flex w-full max-w-full min-w-0 justify-end overflow-x-hidden">
      <div
        className={`group flex flex-col items-end min-w-0 space-y-1 ${
          editing
            ? "w-full max-w-[92%]"
            : "w-fit max-w-[80%] sm:max-w-[76%]"
        }`}
      >
        {/* Compact visual image / video preview boxes attached directly to the prompt */}
        {!editing && mediaItems.length > 0 && (
          <ChatMediaAttachmentStrip
            items={mediaItems}
            dark={dark}
            align="right"
            onOpenFile={onClickFileMention}
          />
        )}

        {/* Clean fit-content user prompt bubble: compact preview by default, tap to expand & scroll inside */}
        {(editing || effectiveText.trim().length > 0 || mediaItems.length === 0) && (
        <div
          data-user-message-bubble="true"
          data-user-bubble-expanded={isLongPrompt ? (expanded ? "true" : "false") : undefined}
          onClick={handleToggleExpand}
          onKeyDown={(e) => {
            if (!isLongPrompt || editing) return;
            if (e.key === "Enter" || e.key === " ") {
              const target = e.target as HTMLElement | null;
              if (target?.closest("a, button, textarea")) return;
              e.preventDefault();
              setExpanded((prev) => !prev);
            }
          }}
          role={isLongPrompt && !editing ? "button" : undefined}
          tabIndex={isLongPrompt && !editing ? 0 : undefined}
          aria-expanded={isLongPrompt && !editing ? expanded : undefined}
          title={
            isLongPrompt && !editing
              ? expanded
                ? "Scroll inside or tap to collapse"
                : "Tap to expand and scroll full prompt"
              : undefined
          }
          className={`relative max-w-full overflow-hidden rounded-[16px] sm:rounded-[18px] rounded-br-[5px] border px-3.5 py-2.5 sm:px-4 sm:py-3 transition-[border-color,background-color] ${
            editing ? "w-full" : "w-fit"
          } ${
            isLongPrompt && !editing
              ? dark
                ? "cursor-pointer hover:border-white/[0.13]"
                : "cursor-pointer hover:border-black/[0.14]"
              : ""
          } ${bubbleStyle}`}
        >
          {editing ? (
            <div className="space-y-2">
              <textarea
                rows={Math.min(10, Math.max(3, lineCount))}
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
                className={`w-full resize-y rounded-xl border px-3 py-2 text-[13px] leading-relaxed outline-none ${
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
            <div className="relative">
              <div
                ref={contentRef}
                data-user-prompt-content="true"
                onScroll={() => {
                  lastScrollTsRef.current = Date.now();
                  updateScrollCue();
                }}
                className={`text-[13px] sm:text-[14px] font-normal leading-[1.52] sm:leading-[1.58] tracking-[-0.006em] whitespace-pre-wrap break-words [overflow-wrap:anywhere] transition-[max-height] duration-200 ease-out ${
                  isCollapsed
                    ? "max-h-[122px] overflow-hidden"
                    : isLongPrompt
                      ? "gyra-scroll max-h-[340px] sm:max-h-[400px] overflow-y-auto overscroll-contain touch-pan-y [-webkit-overflow-scrolling:touch] pr-1"
                      : ""
                }`}
              >
                {parts.map((part, idx) => {
                  if (!part) return null;
                  const mdLinkMatch = /^\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(part);
                  if (mdLinkMatch) {
                    const linkTitle = mdLinkMatch[1].trim();
                    const rawHref = mdLinkMatch[2].trim();
                    const safe = sanitizeLinkHref(rawHref);
                    if (safe) {
                      const dom = formatCompactUrlDisplay(safe.safeHref, 32).domain;
                      return (
                        <a
                          key={idx}
                          href={safe.safeHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid="user-smart-link-chip"
                          title={`${linkTitle} — ${safe.safeHref}`}
                          className={`mx-0.5 inline-flex max-w-full items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[12.5px] font-medium align-baseline transition-colors ${
                            dark
                              ? "bg-white/[0.06] text-[#8DB6E0] hover:bg-white/[0.11] hover:text-white"
                              : "bg-black/[0.05] text-[#1E4F85] hover:bg-black/[0.09]"
                          }`}
                        >
                          <Globe className="h-3 w-3 shrink-0 opacity-75" />
                          <span className="max-w-[210px] sm:max-w-[290px] truncate">{linkTitle}</span>
                          <span className={`hidden sm:inline font-mono text-[10.5px] opacity-65`}>
                            {dom}
                          </span>
                          <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-75" />
                        </a>
                      );
                    }
                  }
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
                              dark ? "text-[#8DB6E0] hover:text-[#B4D1EE]" : "text-[#1E4F85] hover:text-[#163A63]"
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
                            ? "bg-white/[0.08] text-[#D7DBE4]"
                            : "bg-black/[0.06] text-[#1D2026]"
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
                    (/^@?[a-zA-Z0-9_./-]+\.(?:tsx|ts|jsx|js|py|json|css|html|md|sql|go|rs|yml|yaml|sh|png|jpe?g|webp|gif|svg|mp4|webm|pdf|zip)$/.test(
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
              </div>

              {(isCollapsed || (isLongPrompt && expanded && canScrollDown)) && (
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t ${
                    isCollapsed ? "h-12" : "h-8"
                  } ${fadeBg}`}
                />
              )}
            </div>
          )}
        </div>
        )}

        {/* Quiet metadata + delivery state + Copy, Reverse & Edit actions right below bubble */}
        {!editing && (
          <div
            className={`flex flex-wrap items-center justify-end gap-1.5 px-1 transition-opacity duration-150 ${
              hasUrgentDeliveryState || confirmingReverse || copied
                ? "opacity-100"
                : "opacity-80 sm:opacity-65 sm:group-hover:opacity-100 sm:focus-within:opacity-100"
            }`}
          >
            {deliveryStatus === "sending" && (
              <span
                data-delivery-status="sending"
                className={`inline-flex items-center gap-1 font-mono text-[10.5px] ${muted}`}
              >
                <Loader2 className="h-2.5 w-2.5 animate-spin" />
                <span>Sending…</span>
              </span>
            )}
            {deliveryStatus === "pending_delivery" && (
              <span
                data-delivery-status="pending_delivery"
                className="inline-flex items-center gap-1 font-mono text-[10.5px] text-amber-400"
              >
                <Clock className="h-2.5 w-2.5" />
                <span>Pending delivery · retrying when online</span>
              </span>
            )}
            {deliveryStatus === "failed_submission" && (
              <span
                data-delivery-status="failed_submission"
                className="inline-flex items-center gap-1.5 font-mono text-[10.5px] text-rose-400"
              >
                <AlertCircle className="h-3 w-3" />
                <span>Not sent</span>
                {onRetryDelivery && (
                  <button
                    type="button"
                    onClick={onRetryDelivery}
                    className="rounded border border-rose-400/40 px-1.5 py-0.5 font-sans text-[10.5px] font-semibold text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                  >
                    Retry send
                  </button>
                )}
              </span>
            )}
            {deliveryStatus === "accepted" && (
              <span
                data-delivery-status="accepted"
                className="inline-flex items-center gap-1 font-mono text-[10.5px] text-emerald-400"
              >
                <Check className="h-2.5 w-2.5" />
                <span>Accepted</span>
              </span>
            )}
            {mode === "plan" && (
              <span className={`font-mono text-[10.5px] ${dark ? "text-amber-300" : "text-amber-700"}`}>
                Plan ·
              </span>
            )}
            <span className={`text-[11px] tabular-nums ${muted}`}>{startedAt}</span>
            <button
              type="button"
              data-testid="user-prompt-copy-btn"
              onClick={handleCopy}
              title="Copy prompt"
              aria-label="Copy prompt"
              className={`inline-flex h-5 items-center gap-1 rounded px-1.5 text-[10.5px] font-medium cursor-pointer transition-colors ${iconHover}`}
            >
              {copied ? (
                <>
                  <Check className={`h-3 w-3 ${dark ? "text-emerald-400" : "text-emerald-700"}`} />
                  <span className={dark ? "text-emerald-400" : "text-emerald-700"}>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  <span className="hidden sm:inline">Copy</span>
                </>
              )}
            </button>
            {onReversePrompt && !confirmingReverse && (
              <button
                type="button"
                data-testid="user-prompt-reverse-btn"
                onClick={() => setConfirmingReverse(true)}
                title="Reverse prompt & undo all AI edits from this turn"
                aria-label="Reverse prompt"
                className={`inline-flex h-5 items-center gap-1 rounded px-1.5 text-[10.5px] font-medium cursor-pointer transition-colors ${iconHover}`}
              >
                <RotateCcw className="h-3 w-3" />
                <span className="hidden sm:inline">Reverse</span>
              </button>
            )}
            {onReversePrompt && confirmingReverse && (
              <span
                data-testid="user-prompt-reverse-confirm"
                className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px] ${
                  dark
                    ? "border-white/[0.11] bg-[#16171C] text-[#D8DCE5]"
                    : "border-black/[0.1] bg-[#F5F3EE] text-[#1A1D24]"
                }`}
              >
                <span>{hasSubsequentTurns ? "Undo from here?" : "Undo turn?"}</span>
                <button
                  type="button"
                  data-testid="user-prompt-reverse-confirm-btn"
                  onClick={() => {
                    setConfirmingReverse(false);
                    onReversePrompt();
                  }}
                  className={`rounded px-1.5 py-px font-semibold cursor-pointer ${
                    dark
                      ? "bg-white/[0.1] text-white hover:bg-white/[0.18]"
                      : "bg-black/[0.08] text-black hover:bg-black/[0.14]"
                  }`}
                >
                  Undo
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingReverse(false)}
                  aria-label="Cancel reverse"
                  className="inline-flex h-4 w-4 items-center justify-center rounded opacity-70 hover:opacity-100 cursor-pointer"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </span>
            )}
            {onEditResubmit && !confirmingReverse && (
              <button
                type="button"
                onClick={() => {
                  setDraft(prompt);
                  setEditing(true);
                }}
                title="Edit & re-run from here"
                aria-label="Edit prompt"
                className={`flex h-5 w-5 items-center justify-center rounded cursor-pointer transition-colors ${iconHover}`}
              >
                <Pencil className="h-3 w-3" />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export const UserMessageBubble = memo(
  UserMessageBubbleInner,
  (prev, next) =>
    prev.prompt === next.prompt &&
    prev.startedAt === next.startedAt &&
    prev.mode === next.mode &&
    prev.projectSlug === next.projectSlug &&
    prev.dark === next.dark &&
    prev.variant === next.variant &&
    prev.deliveryStatus === next.deliveryStatus &&
    prev.hasSubsequentTurns === next.hasSubsequentTurns &&
    Boolean(prev.onReversePrompt) === Boolean(next.onReversePrompt),
);
