"use client";

import { isValidElement, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeRaw from "rehype-raw";
import {
  copyTextWithFallback,
  createRemarkSmartLinksPlugin,
  formatCompactUrlDisplay,
  normalizeStreamingMarkdown,
} from "@/app/lib/coding/messageFormatting";
import {
  ArrowDown,
  Bot,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Loader2,
  Maximize2,
  MoreHorizontal,
  Pencil,
  RotateCcw,
  Share2,
  ThumbsDown,
  ThumbsUp,
  Volume2,
  VolumeX,
} from "lucide-react";
import GyraMark from "@/app/components/GyraMark";
import CodeBlock from "@/app/components/CodeBlock";
import {
  extractDomainLabel,
  sanitizeExternalUrl,
  type DashboardMessage,
} from "../types";

/**
 * Constant-cadence 60fps lazy stream pacer for live dashboard messages:
 * prevents fast SSE bursts from dumping all at once while leaving historical messages instant.
 */
function useDashboardLazyStream(
  targetText: string,
  wasLiveAtMount: boolean,
  hold: boolean,
  profile: "thought" | "prose",
  expedite = false,
): { displayed: string; isAnimating: boolean } {
  const [displayedLen, setDisplayedLen] = useState<number>(() =>
    wasLiveAtMount ? 0 : targetText.length,
  );
  const lenRef = useRef<number>(wasLiveAtMount ? 0 : targetText.length);
  const carryRef = useRef<number>(0);

  useEffect(() => {
    if (!wasLiveAtMount) {
      lenRef.current = targetText.length;
      carryRef.current = 0;
      return;
    }
    if (hold) return;
    if (targetText.length < lenRef.current) {
      lenRef.current = targetText.length;
      carryRef.current = 0;
    }
    if (lenRef.current >= targetText.length) return;

    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(50, Math.max(6, now - lastTs));
      lastTs = now;
      const current = lenRef.current;
      const total = targetText.length;
      const backlog = total - current;
      if (backlog <= 0) return;

      let charsPerSec: number;
      if (profile === "thought") {
        charsPerSec = expedite
          ? backlog <= 600
            ? 250
            : Math.min(420, 250 + (backlog - 600) * 0.2)
          : backlog <= 600
            ? 135
            : Math.min(240, 135 + (backlog - 600) * 0.14);
      } else if (backlog <= 320) {
        charsPerSec = 95;
      } else if (backlog <= 900) {
        charsPerSec = 95 + (backlog - 320) * 0.12;
      } else if (backlog <= 2200) {
        charsPerSec = 165 + (backlog - 900) * 0.1;
      } else {
        charsPerSec = Math.min(460, 295 + (backlog - 2200) * 0.06);
      }

      carryRef.current += (charsPerSec * dt) / 1000;
      const budget = Math.floor(carryRef.current);
      if (budget < 1) {
        rafId = window.requestAnimationFrame(tick);
        return;
      }

      let next = Math.min(total, current + budget);
      if (next < total) {
        const code = targetText.charCodeAt(next - 1);
        if (code >= 0xd800 && code <= 0xdbff) next += 1;
      }
      if (next < total && backlog < 420) {
        for (let look = next; look < Math.min(total, next + 3); look++) {
          const c = targetText[look];
          if (c === " " || c === "\n") {
            next = look + 1;
            break;
          }
        }
      }

      const advanced = next - current;
      carryRef.current = Math.max(-3, carryRef.current - advanced);
      lenRef.current = next;
      setDisplayedLen(next);
      if (next < total) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [expedite, hold, profile, targetText, wasLiveAtMount]);

  const effectiveLen = wasLiveAtMount ? Math.min(displayedLen, targetText.length) : targetText.length;
  return {
    displayed: targetText.slice(0, effectiveLen),
    isAnimating: wasLiveAtMount && !hold && effectiveLen < targetText.length,
  };
}

function AssistantStreamController({
  msg,
  isStreamingThis,
  isPanelOpen,
  children,
}: {
  msg: DashboardMessage;
  isStreamingThis: boolean;
  isPanelOpen: boolean;
  children: (state: {
    smoothReasoning: string;
    smoothContent: string;
    isThinkingLive: boolean;
    isVisuallyStreaming: boolean;
    elapsedSecText: string | null;
    reasoningBoxRef: React.RefObject<HTMLDivElement | null>;
  }) => ReactNode;
}) {
  const [wasLive] = useState<boolean>(() => isStreamingThis || (!msg.content && !msg.imageUrl));
  const reasoningBoxRef = useRef<HTMLDivElement | null>(null);
  const rawReasoning = msg.reasoning || "";
  const rawContent = msg.content || "";

  const { displayed: smoothReasoning, isAnimating: isReasoningAnimating } = useDashboardLazyStream(
    rawReasoning,
    wasLive,
    false,
    "thought",
    rawContent.trim().length > 0 && !isPanelOpen,
  );
  const minThoughtLead = Math.min(rawReasoning.length, isPanelOpen ? 240 : 110);
  const holdProse =
    wasLive &&
    rawReasoning.trim().length > 0 &&
    smoothReasoning.length < minThoughtLead;
  const { displayed: smoothContent, isAnimating: isContentAnimating } = useDashboardLazyStream(
    rawContent,
    wasLive,
    holdProse,
    "prose",
  );

  const isThinkingLive =
    smoothContent.trim().length === 0 && (isReasoningAnimating || isStreamingThis);
  const isVisuallyStreaming =
    isStreamingThis || isReasoningAnimating || holdProse || isContentAnimating;

  const mountTsRef = useRef<number | null>(null);
  const [elapsedTenths, setElapsedTenths] = useState<number>(1);
  useEffect(() => {
    if (!wasLive || !isThinkingLive) return;
    if (mountTsRef.current === null) {
      mountTsRef.current = Date.now();
    }
    const iv = window.setInterval(() => {
      const startTs = mountTsRef.current ?? Date.now();
      setElapsedTenths(Math.max(1, Math.round((Date.now() - startTs) / 100)));
    }, 100);
    return () => window.clearInterval(iv);
  }, [isThinkingLive, wasLive]);

  useEffect(() => {
    if (isPanelOpen && (isReasoningAnimating || isStreamingThis) && reasoningBoxRef.current) {
      reasoningBoxRef.current.scrollTop = reasoningBoxRef.current.scrollHeight;
    }
  }, [isPanelOpen, isReasoningAnimating, isStreamingThis, smoothReasoning]);

  const elapsedSecText = msg.totalTime
    ? `${msg.totalTime}s`
    : wasLive
      ? `${(elapsedTenths / 10).toFixed(1)}s`
      : null;

  return (
    <>
      {children({
        smoothReasoning,
        smoothContent,
        isThinkingLive,
        isVisuallyStreaming,
        elapsedSecText,
        reasoningBoxRef,
      })}
    </>
  );
}

type MessageListProps = {
  messages: DashboardMessage[];
  isLoading: boolean;
  liveStatus: string;
  liveAgent: string;
  readingProgress: number | null;
  readingFileName: string;
  speakingIndex: number | null;
  showScrollToBottom: boolean;
  onScrollToBottom: () => void;
  onCopyMessage: (content: string) => void;
  onEditUserMessage: (index: number, newContent: string) => void;
  onRegenerate: (assistantIndex: number) => void;
  onRateMessage: (index: number, rating: "up" | "down") => void;
  onToggleSpeak: (index: number, content: string) => void;
  onShareMessage: (content: string) => void;
  onOpenContextMenu: (index: number) => void;
  onOpenImageLightbox: (url: string) => void;
  onDownloadImage: (url: string) => void;
};

export default function MessageList({
  messages,
  isLoading,
  liveStatus,
  liveAgent,
  readingProgress,
  readingFileName,
  speakingIndex,
  showScrollToBottom,
  onScrollToBottom,
  onCopyMessage,
  onEditUserMessage,
  onRegenerate,
  onRateMessage,
  onToggleSpeak,
  onShareMessage,
  onOpenContextMenu,
  onOpenImageLightbox,
  onDownloadImage,
}: MessageListProps) {
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [expandedPanels, setExpandedPanels] = useState<Record<number, boolean>>({});
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingDraft, setEditingDraft] = useState("");
  const remarkSmartPlugins = useMemo(
    () => [remarkGfm, createRemarkSmartLinksPlugin({})],
    [],
  );

  const handleCopy = (index: number, content: string) => {
    void copyTextWithFallback(content);
    onCopyMessage(content);
    setCopiedIndex(index);
    setTimeout(() => {
      setCopiedIndex((prev) => (prev === index ? null : prev));
    }, 2000);
  };

  const togglePanel = (index: number, currentlyOpen: boolean) => {
    setExpandedPanels((prev) => ({ ...prev, [index]: !currentlyOpen }));
  };

  const startEdit = (index: number, content: string) => {
    setEditingIndex(index);
    setEditingDraft(content);
  };

  const submitEdit = (index: number) => {
    const trimmed = editingDraft.trim();
    setEditingIndex(null);
    if (!trimmed) return;
    onEditUserMessage(index, trimmed);
  };

  return (
    <div className="relative mx-auto w-full max-w-[780px] overflow-x-hidden px-4 sm:px-6 pt-5 pb-6 space-y-6">
      {messages.map((msg, index) => {
        const isLast = index === messages.length - 1;
        const isStreamingThis = isLoading && isLast && msg.role === "assistant";
        const isUser = msg.role === "user";

        if (isUser) {
          const isEditing = editingIndex === index;
          return (
            <div key={msg.id || `user-${index}`} className="group flex flex-col items-end">
              {msg.imageBase64 && (
                <button
                  type="button"
                  onClick={() => onOpenImageLightbox(msg.imageBase64!)}
                  className="mb-2 overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800 max-w-[240px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B9EC2]"
                >
                  <img
                    src={msg.imageBase64}
                    alt="Uploaded attachment"
                    className="max-h-56 w-auto object-cover"
                    referrerPolicy="no-referrer"
                  />
                </button>
              )}

              {msg.fileName && (
                <div className="mb-2 inline-flex items-center gap-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#121215] px-3 py-1.5 text-xs text-zinc-600 dark:text-zinc-300">
                  <FileText className="h-3.5 w-3.5 text-[#1F5B7C] dark:text-[#5B9EC2]" strokeWidth={1.75} />
                  <span className="max-w-[240px] truncate">{msg.fileName}</span>
                </div>
              )}

              {isEditing ? (
                <div className="w-full max-w-[90%] sm:max-w-[82%] rounded-2xl border border-[#5B9EC2] bg-white dark:bg-[#121215] p-3">
                  <textarea
                    value={editingDraft}
                    onChange={(e) => setEditingDraft(e.target.value)}
                    rows={3}
                    aria-label="Edit message"
                    className="w-full resize-none bg-transparent text-[15px] leading-relaxed text-zinc-900 dark:text-zinc-100 focus:outline-none"
                  />
                  <div className="mt-2.5 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingIndex(null)}
                      className="rounded-lg px-3 py-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => submitEdit(index)}
                      disabled={!editingDraft.trim()}
                      className="rounded-lg bg-zinc-900 dark:bg-zinc-100 px-3 py-1.5 text-xs font-medium text-white dark:text-zinc-950 hover:opacity-90 disabled:opacity-40"
                    >
                      Save & resend
                    </button>
                  </div>
                </div>
              ) : (
                <div className="max-w-[88%] sm:max-w-[78%] rounded-2xl border border-zinc-200/80 dark:border-zinc-800/80 bg-zinc-100/90 dark:bg-[#18181B] px-4 py-3 text-[15px] leading-relaxed text-zinc-900 dark:text-zinc-100 whitespace-pre-wrap break-words">
                  {msg.content}
                </div>
              )}

              {!isEditing && (
                <div className="mt-1.5 flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                  <button
                    type="button"
                    onClick={() => handleCopy(index, msg.content)}
                    aria-label="Copy prompt"
                    title="Copy"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-800 dark:hover:text-zinc-200 transition-colors"
                  >
                    {copiedIndex === index ? (
                      <Check className="h-3.5 w-3.5 text-emerald-500" strokeWidth={2} />
                    ) : (
                      <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                    )}
                  </button>
                  {!isLoading && (
                    <button
                      type="button"
                      onClick={() => startEdit(index, msg.content)}
                      aria-label="Edit and resend"
                      title="Edit"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-800 dark:hover:text-zinc-200 transition-colors"
                    >
                      <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        }

        const hasActivityDetails =
          Boolean(msg.reasoning) || (msg.agentLogs && msg.agentLogs.length > 0);
        const hasManualToggle = index in expandedPanels;
        const cleanSources = (msg.sources || [])
          .map((u) => ({ raw: u, safe: sanitizeExternalUrl(u) }))
          .filter((item): item is { raw: string; safe: string } => Boolean(item.safe));
        const isSpeaking = speakingIndex === index;

        return (
          <AssistantStreamController
            key={msg.id || `assistant-${index}`}
            msg={msg}
            isStreamingThis={isStreamingThis}
            isPanelOpen={Boolean(expandedPanels[index])}
          >
            {({
              smoothReasoning,
              smoothContent,
              isThinkingLive,
              isVisuallyStreaming,
              elapsedSecText,
              reasoningBoxRef,
            }) => {
              const isPanelOpen = hasManualToggle
                ? Boolean(expandedPanels[index])
                : isThinkingLive && smoothReasoning.trim().length > 0;
              return (
          <article
            className="group flex w-full max-w-full min-w-0 items-start gap-3 sm:gap-4 overflow-x-hidden"
          >
            <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215]">
              <GyraMark size={18} />
            </div>

            <div className="min-w-0 flex-1 space-y-3">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">Gyra</span>
                {msg.modeUsed === "agent" && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-[#1F5B7C] dark:text-[#7DD3FC]">
                      <Bot className="h-3 w-3" strokeWidth={1.75} />
                      Agent pipeline
                    </span>
                  </>
                )}
                {msg.totalTime && !isStreamingThis && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-[11px]">{msg.totalTime}s</span>
                  </>
                )}
              </div>

              {isLast && readingProgress !== null && (
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#121215] p-3">
                  <div className="flex items-center justify-between gap-2 text-xs text-zinc-600 dark:text-zinc-300">
                    <span className="inline-flex items-center gap-2 truncate">
                      <FileText className="h-3.5 w-3.5 shrink-0 text-[#5B9EC2]" strokeWidth={1.75} />
                      <span className="truncate">Reading {readingFileName || "attachment"}</span>
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-zinc-500">
                      {readingProgress}%
                    </span>
                  </div>
                  <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                    <div
                      className="h-full bg-[#1F5B7C] dark:bg-[#5B9EC2] transition-all duration-150"
                      style={{ width: `${readingProgress}%` }}
                    />
                  </div>
                </div>
              )}

              {(isThinkingLive || hasActivityDetails || isPanelOpen) && (
                <div className="rounded-xl border border-zinc-200/90 dark:border-zinc-800/90 bg-zinc-50/70 dark:bg-[#101014]">
                  <button
                    type="button"
                    onClick={() => togglePanel(index, isPanelOpen)}
                    aria-expanded={isPanelOpen}
                    className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-zinc-100 cursor-pointer select-none transition-colors"
                  >
                    <span className="inline-flex items-center gap-2 min-w-0">
                      {isThinkingLive ? (
                        <Loader2
                          className="h-3.5 w-3.5 animate-spin text-[#1F5B7C] dark:text-[#5B9EC2] shrink-0"
                          strokeWidth={2}
                        />
                      ) : (
                        <Brain className="h-3.5 w-3.5 shrink-0 text-zinc-500 dark:text-zinc-400" strokeWidth={1.75} />
                      )}
                      <span className={`shrink-0 ${isThinkingLive ? "text-[#1F5B7C] dark:text-[#7DD3FC]" : ""}`}>
                        {isThinkingLive
                          ? liveAgent && liveAgent !== "Gyra"
                            ? `${liveAgent} · Thinking…`
                            : "Thinking…"
                          : msg.agentLogs && msg.agentLogs.length > 1
                            ? `Thought (${msg.agentLogs.length} steps)`
                            : "Thought"}
                      </span>
                      {!isPanelOpen && isThinkingLive && (
                        <span className="hidden sm:inline-block max-w-[280px] truncate font-normal text-zinc-400 dark:text-zinc-500">
                          {smoothReasoning.trim()
                            ? `— ${smoothReasoning.trim().split("\n").pop()}`
                            : liveStatus
                              ? `— ${liveStatus}`
                              : ""}
                        </span>
                      )}
                    </span>
                    <span className="inline-flex items-center gap-1.5 shrink-0">
                      {elapsedSecText && (
                        <span className="font-mono tabular-nums text-[11px] text-zinc-400">
                          {elapsedSecText}
                        </span>
                      )}
                      {isPanelOpen ? (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                      )}
                    </span>
                  </button>

                  {isPanelOpen && (
                    <div className="border-t border-zinc-200/80 dark:border-zinc-800/80 px-3.5 py-3 space-y-3 text-xs">
                      {msg.agentLogs && msg.agentLogs.length > 0 && (
                        <ol className="space-y-1.5">
                          {msg.agentLogs.map((entry, idx) => (
                            <li
                              key={`${entry.agent}-${idx}`}
                              className="flex items-start gap-2 text-zinc-600 dark:text-zinc-400"
                            >
                              <span className="font-mono text-[11px] text-zinc-400 tabular-nums shrink-0 mt-0.5">
                                {String(idx + 1).padStart(2, "0")}.
                              </span>
                              <span className="font-medium text-zinc-800 dark:text-zinc-200 shrink-0">
                                {entry.agent}
                              </span>
                              <span className="text-zinc-500 dark:text-zinc-400">
                                {entry.status}
                              </span>
                            </li>
                          ))}
                        </ol>
                      )}

                      <div
                        ref={reasoningBoxRef}
                        className="max-h-48 overflow-y-auto rounded-lg border border-zinc-200/70 dark:border-zinc-800 bg-white dark:bg-[#0B0B0E] p-3 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300 whitespace-pre-wrap scroll-smooth"
                      >
                        {smoothReasoning.trim() ? (
                          <>
                            {smoothReasoning}
                            {isThinkingLive && (
                              <span className="ml-0.5 inline-block h-3 w-1 animate-pulse align-middle rounded-xs bg-[#1F5B7C] dark:bg-[#5B9EC2]" />
                            )}
                          </>
                        ) : isThinkingLive ? (
                          <span className="inline-flex items-center gap-1.5 text-zinc-400 dark:text-zinc-500">
                            <span>{liveStatus || "Reasoning through your request…"}</span>
                            <span className="inline-block h-3 w-1 animate-pulse align-middle rounded-xs bg-[#1F5B7C] dark:bg-[#5B9EC2]" />
                          </span>
                        ) : (
                          <span className="text-zinc-400 dark:text-zinc-500">
                            Direct response generated without extended reasoning steps.
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {cleanSources.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-400 dark:text-zinc-500">
                    <Globe className="h-3 w-3" strokeWidth={1.75} />
                    Sources
                  </span>
                  {cleanSources.map((src, sIdx) => (
                    <a
                      key={`${src.safe}-${sIdx}`}
                      href={src.safe}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-2.5 py-1 text-xs text-zinc-700 dark:text-zinc-300 hover:border-[#5B9EC2] hover:text-[#1F5B7C] dark:hover:text-[#7DD3FC] transition-colors"
                    >
                      <span className="max-w-[180px] truncate">
                        {extractDomainLabel(src.safe)}
                      </span>
                      <ExternalLink className="h-3 w-3 shrink-0 opacity-60" strokeWidth={1.75} />
                    </a>
                  ))}
                </div>
              )}

              {msg.imageUrl && (
                <div className="overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#121215] max-w-md">
                  <button
                    type="button"
                    onClick={() => onOpenImageLightbox(msg.imageUrl!)}
                    className="block w-full overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B9EC2]"
                  >
                    <img
                      src={msg.imageUrl}
                      alt="Generated by Gyra"
                      className="w-full h-auto object-cover"
                      referrerPolicy="no-referrer"
                    />
                  </button>
                  <div className="flex items-center justify-between border-t border-zinc-200 dark:border-zinc-800 px-3 py-2 text-xs text-zinc-500 dark:text-zinc-400">
                    <span>Generated image</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onOpenImageLightbox(msg.imageUrl!)}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
                      >
                        <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                        <span>View</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDownloadImage(msg.imageUrl!)}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
                      >
                        <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                        <span>Save</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {smoothContent.length > 0 && (
                <div className="gyra-prose w-full max-w-full min-w-0 overflow-x-hidden text-[15px] leading-[1.7] text-zinc-900 dark:text-zinc-100 break-words">
                  <ReactMarkdown
                    remarkPlugins={remarkSmartPlugins}
                    rehypePlugins={[rehypeRaw]}
                    components={{
                      h1: ({ children }) => (
                        <h1 className="mt-5 mb-2.5 text-xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50 break-words">
                          {children}
                        </h1>
                      ),
                      h2: ({ children }) => (
                        <h2 className="mt-5 mb-2 text-lg font-semibold tracking-tight text-zinc-950 dark:text-zinc-50 break-words">
                          {children}
                        </h2>
                      ),
                      h3: ({ children }) => (
                        <h3 className="mt-4 mb-1.5 text-base font-semibold text-zinc-950 dark:text-zinc-100 break-words">
                          {children}
                        </h3>
                      ),
                      p: ({ children }) => <p className="mb-3 last:mb-0 break-words">{children}</p>,
                      ul: ({ children }) => (
                        <ul className="mb-3 ml-5 list-disc space-y-1.5 marker:text-zinc-400">
                          {children}
                        </ul>
                      ),
                      ol: ({ children }) => (
                        <ol className="mb-3 ml-5 list-decimal space-y-1.5 marker:text-zinc-400">
                          {children}
                        </ol>
                      ),
                      li: ({ children }) => <li className="pl-0.5 break-words">{children}</li>,
                      hr: () => (
                        <hr className="my-5 border-zinc-200 dark:border-zinc-800" />
                      ),
                      blockquote: ({ children }) => (
                        <blockquote className="my-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#121215] px-4 py-3 text-zinc-700 dark:text-zinc-300">
                          {children}
                        </blockquote>
                      ),
                      a: ({ href, children }) => {
                        const safe = href ? sanitizeExternalUrl(href) : null;
                        if (!safe) return <span>{children}</span>;
                        const unwrapped =
                          Array.isArray(children) &&
                          children.length === 1 &&
                          typeof children[0] === "string"
                            ? children[0]
                            : children;
                        const isRawUrl =
                          typeof unwrapped === "string" && /^https?:\/\//i.test(unwrapped.trim());
                        const isMail = safe.toLowerCase().startsWith("mailto:");
                        return (
                          <a
                            href={safe}
                            target={isMail ? undefined : "_blank"}
                            rel={isMail ? undefined : "noopener noreferrer"}
                            title={safe}
                            className="inline-flex max-w-full items-center gap-1 rounded-md px-1 py-0.5 font-medium text-[#1D4ED8] dark:text-[#7DD3FC] underline decoration-[#5B9EC2]/45 underline-offset-2 hover:bg-blue-500/10 dark:hover:bg-sky-500/14 hover:decoration-current align-baseline transition-colors"
                          >
                            {isRawUrl ? (
                              <span className="max-w-[240px] sm:max-w-[380px] truncate font-mono text-[13px]">
                                {formatCompactUrlDisplay(safe, 44).compact}
                              </span>
                            ) : (
                              <span className="break-words [word-break:break-word]">{unwrapped}</span>
                            )}
                            <ExternalLink className="h-3 w-3 shrink-0 opacity-80" strokeWidth={2} />
                          </a>
                        );
                      },
                      table: ({ children }) => (
                        <div className="table-scroll-wrapper my-4 border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0D0E13]">
                          <table className="w-full min-w-[460px] border-collapse text-left text-sm tabular-nums">
                            {children}
                          </table>
                        </div>
                      ),
                      thead: ({ children }) => (
                        <thead className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#14151B] text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                          {children}
                        </thead>
                      ),
                      tbody: ({ children }) => (
                        <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800/70 [&>tr:nth-child(even)]:bg-zinc-50/70 dark:[&>tr:nth-child(even)]:bg-white/[0.025]">
                          {children}
                        </tbody>
                      ),
                      th: ({ children }) => (
                        <th className="min-w-[110px] px-3.5 py-2.5 font-semibold align-top">
                          {children}
                        </th>
                      ),
                      td: ({ children }) => (
                        <td className="min-w-[110px] px-3.5 py-2.5 text-zinc-700 dark:text-zinc-300 align-top break-words">
                          {children}
                        </td>
                      ),
                      pre: ({ node, children }) => {
                        const codeEl = node?.children?.[0] as
                          | {
                              tagName?: string;
                              properties?: { className?: unknown };
                              children?: Array<{ value?: string }>;
                            }
                          | undefined;
                        if (codeEl && codeEl.tagName === "code") {
                          const clsList = Array.isArray(codeEl.properties?.className)
                            ? codeEl.properties.className.map(String)
                            : typeof codeEl.properties?.className === "string"
                              ? [codeEl.properties.className]
                              : [];
                          const langClass =
                            clsList.find((c) => c.startsWith("language-")) || "";
                          const rawCode = (codeEl.children ?? [])
                            .map((c) => (typeof c.value === "string" ? c.value : ""))
                            .join("")
                            .replace(/\n$/, "");
                          return (
                            <CodeBlock
                              language={langClass.replace(/^language-/, "")}
                              code={rawCode}
                            />
                          );
                        }
                        if (isValidElement(children)) {
                          const childProps = children.props as {
                            className?: string;
                            children?: unknown;
                          };
                          return (
                            <CodeBlock
                              language={(childProps.className || "").replace(/^language-/, "")}
                              code={String(childProps.children ?? "").replace(/\n$/, "")}
                            />
                          );
                        }
                        return <CodeBlock code={String(children ?? "").replace(/\n$/, "")} />;
                      },
                      code({
                        className,
                        children,
                      }: {
                        className?: string;
                        children?: ReactNode;
                      }) {
                        const match = /language-(\w+)/.exec(className || "");
                        const codeString = String(children || "").replace(/\n$/, "");
                        if (match) {
                          return <CodeBlock language={match[1]} code={codeString} />;
                        }
                        return (
                          <code className="mx-0.5 inline rounded-md border border-zinc-200 dark:border-white/[0.12] bg-zinc-100 dark:bg-white/[0.075] px-1.5 py-0.5 font-mono text-[0.84em] font-medium text-zinc-900 dark:text-zinc-100 break-words [word-break:break-word]">
                            {children}
                          </code>
                        );
                      },
                    }}
                  >
                    {normalizeStreamingMarkdown(smoothContent, isVisuallyStreaming)}
                  </ReactMarkdown>

                  {isVisuallyStreaming && (
                    <span
                      aria-hidden="true"
                      className="ml-1 inline-block h-4 w-1.5 translate-y-0.5 rounded-xs bg-[#1F5B7C] dark:bg-[#5B9EC2] animate-pulse"
                    />
                  )}
                </div>
              )}

              {!isVisuallyStreaming && (msg.content || msg.imageUrl) && (
                <div className="flex flex-wrap items-center gap-1 pt-0.5 text-zinc-400 dark:text-zinc-500">
                  <button
                    type="button"
                    onClick={() => handleCopy(index, msg.content)}
                    title="Copy response"
                    aria-label="Copy response"
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs hover:bg-zinc-100 dark:hover:bg-zinc-800/80 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
                  >
                    {copiedIndex === index ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-500" strokeWidth={2} />
                        <span className="text-emerald-600 dark:text-emerald-400">Copied</span>
                      </>
                    ) : (
                      <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                    )}
                  </button>

                  {!isLoading && (
                    <button
                      type="button"
                      onClick={() => onRegenerate(index)}
                      title="Regenerate response"
                      aria-label="Regenerate response"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800/80 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
                    >
                      <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onRateMessage(index, "up")}
                    title="Good response"
                    aria-label="Good response"
                    aria-pressed={msg.feedback === "up"}
                    className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                      msg.feedback === "up"
                        ? "bg-zinc-100 dark:bg-zinc-800 text-[#1F5B7C] dark:text-[#7DD3FC]"
                        : "hover:bg-zinc-100 dark:hover:bg-zinc-800/80 hover:text-zinc-900 dark:hover:text-zinc-100"
                    }`}
                  >
                    <ThumbsUp className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>

                  <button
                    type="button"
                    onClick={() => onRateMessage(index, "down")}
                    title="Needs improvement"
                    aria-label="Needs improvement"
                    aria-pressed={msg.feedback === "down"}
                    className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                      msg.feedback === "down"
                        ? "bg-zinc-100 dark:bg-zinc-800 text-red-500 dark:text-red-400"
                        : "hover:bg-zinc-100 dark:hover:bg-zinc-800/80 hover:text-zinc-900 dark:hover:text-zinc-100"
                    }`}
                  >
                    <ThumbsDown className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>

                  <button
                    type="button"
                    onClick={() => onToggleSpeak(index, msg.content)}
                    title={isSpeaking ? "Stop reading" : "Read aloud"}
                    aria-label={isSpeaking ? "Stop reading" : "Read aloud"}
                    className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                      isSpeaking
                        ? "bg-zinc-100 dark:bg-zinc-800 text-[#1F5B7C] dark:text-[#7DD3FC]"
                        : "hover:bg-zinc-100 dark:hover:bg-zinc-800/80 hover:text-zinc-900 dark:hover:text-zinc-100"
                    }`}
                  >
                    {isSpeaking ? (
                      <VolumeX className="h-3.5 w-3.5" strokeWidth={1.75} />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => onShareMessage(msg.content)}
                    title="Share response"
                    aria-label="Share response"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800/80 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
                  >
                    <Share2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenContextMenu(index)}
                    title="More actions"
                    aria-label="More message actions"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800/80 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
                  >
                    <MoreHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                </div>
              )}
            </div>
          </article>
              );
            }}
          </AssistantStreamController>
        );
      })}

      {showScrollToBottom && (
        <div className="sticky bottom-3 flex justify-center pointer-events-none">
          <button
            type="button"
            onClick={onScrollToBottom}
            aria-label="Scroll to latest message"
            className="pointer-events-auto inline-flex h-9 w-9 items-center justify-center rounded-full border border-zinc-200 dark:border-zinc-700 bg-white/95 dark:bg-[#141418]/95 text-zinc-700 dark:text-zinc-200 shadow-lg backdrop-blur hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors"
          >
            <ArrowDown className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>
      )}
    </div>
  );
}
