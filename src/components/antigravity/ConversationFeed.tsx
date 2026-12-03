"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDown, Check, Copy, ThumbsDown, ThumbsUp } from "lucide-react";
import type { ChatMessage, ContextTag, DemoMeta } from "@/src/lib/demoTypes";
import { useCodingStore } from "@/src/lib/workspaceStore";
import { GenUiRenderer } from "../gen-ui/GenUiRenderer";
import { WorkedActivityGroup } from "./WorkedActivityGroup";
import { RemoteComposer } from "./RemoteComposer";
import { NewChatCanvas } from "./NewChatCanvas";

/**
 * Renders inline backtick tokens and bold phrases cleanly as refined editorial prose.
 */
function FormattedProse({ text }: { text: string }) {
  const segments = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return (
    <p className="text-[14px] leading-[1.68] text-zinc-200 whitespace-pre-wrap break-words">
      {segments.map((seg, i) => {
        if (seg.startsWith("`") && seg.endsWith("`") && seg.length > 2) {
          return (
            <code
              key={i}
              className="mx-0.5 rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[12px] text-zinc-200"
            >
              {seg.slice(1, -1)}
            </code>
          );
        }
        if (seg.startsWith("**") && seg.endsWith("**") && seg.length > 4) {
          return (
            <strong key={i} className="font-semibold text-zinc-50">
              {seg.slice(2, -2)}
            </strong>
          );
        }
        return <span key={i}>{seg}</span>;
      })}
    </p>
  );
}

function UserMessageBubble({ msg }: { msg: ChatMessage }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    void navigator.clipboard?.writeText(msg.text ?? "");
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="max-w-[88%] rounded-2xl border border-white/[0.07] bg-[#16161A] px-3.5 py-2.5">
        {msg.tags && msg.tags.length > 0 && (
          <div className="mb-1.5 flex flex-wrap gap-1">
            {msg.tags.map((tag) => (
              <span
                key={tag.label}
                className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10.5px] ${
                  tag.kind === "slash"
                    ? "border-sky-400/30 bg-sky-500/10 text-sky-300"
                    : "border-emerald-400/25 bg-emerald-500/10 text-emerald-300"
                }`}
              >
                {tag.label}
              </span>
            ))}
          </div>
        )}
        <p className="text-[13.5px] leading-relaxed text-zinc-100 whitespace-pre-wrap">
          {msg.text}
        </p>
      </div>
      <div className="flex items-center gap-2 pr-1 text-[11px] text-zinc-500">
        <span className="font-mono text-[10px] tabular-nums">{msg.timestamp}</span>
        <button
          type="button"
          onClick={handleCopy}
          title="Copy prompt"
          aria-label="Copy prompt"
          className="text-zinc-500 hover:text-zinc-300 transition-colors cursor-pointer"
        >
          {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
        </button>
      </div>
    </div>
  );
}

function AssistantFooterBar({ msg }: { msg: ChatMessage }) {
  const [copied, setCopied] = useState(false);
  const [vote, setVote] = useState<"up" | "down" | null>(null);

  if (msg.isStreaming || msg.worked?.isRunning || !msg.text) return null;

  const handleCopy = () => {
    void navigator.clipboard?.writeText(msg.text ?? "");
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="flex items-center gap-2.5 pt-0.5 text-zinc-600">
      <button
        type="button"
        onClick={handleCopy}
        title="Copy response"
        aria-label="Copy response"
        className="hover:text-zinc-300 transition-colors cursor-pointer"
      >
        {copied ? (
          <Check className="h-3.5 w-3.5 text-emerald-400" />
        ) : (
          <Copy className="h-3.5 w-3.5" />
        )}
      </button>
      <button
        type="button"
        onClick={() => setVote((v) => (v === "up" ? null : "up"))}
        title="Helpful"
        aria-label="Mark helpful"
        className={`transition-colors cursor-pointer ${
          vote === "up" ? "text-zinc-200" : "hover:text-zinc-300"
        }`}
      >
        <ThumbsUp className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => setVote((v) => (v === "down" ? null : "down"))}
        title="Needs improvement"
        aria-label="Mark needs improvement"
        className={`transition-colors cursor-pointer ${
          vote === "down" ? "text-rose-400" : "hover:text-zinc-300"
        }`}
      >
        <ThumbsDown className="h-3.5 w-3.5" />
      </button>
      <span className="font-mono text-[10.5px] text-zinc-600 tabular-nums">
        {msg.timestamp}
      </span>
    </div>
  );
}

/**
 * Antigravity-style conversation-first primary workspace.
 * Clean, calm, editorial activity groups + live-streaming expandable rows +
 * subtle bottom Working pulse + persistent composer with Mini Preview tile.
 */
export function ConversationFeed({
  currentDemo,
  onSubmitPrompt,
  onOpenPreview,
  previewExpanded,
  centered,
}: {
  currentDemo: DemoMeta;
  onSubmitPrompt: (prompt: string, tags: ContextTag[]) => void;
  onOpenPreview: () => void;
  previewExpanded: boolean;
  centered: boolean;
}) {
  const snapshot = useCodingStore((s) =>
    s.scrubIndex !== null && s.frames[s.scrubIndex]
      ? s.frames[s.scrubIndex].snapshot
      : s.live,
  );
  const telemetryState = useCodingStore((s) => s.telemetry.state);
  const openFileInEditor = useCodingStore((s) => s.openFileInEditor);
  const openDiffReview = useCodingStore((s) => s.openDiffReview);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [showJumpDown, setShowJumpDown] = useState(false);
  const userScrolledUpRef = useRef(false);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const isAway = distance > 80;
    userScrolledUpRef.current = isAway;
    setShowJumpDown(isAway);
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (el && !userScrolledUpRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [snapshot.messages]);

  const scrollToBottom = () => {
    const el = scrollRef.current;
    if (!el) return;
    userScrolledUpRef.current = false;
    setShowJumpDown(false);
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  };

  return (
    <section className="relative flex h-full min-h-0 flex-col bg-[#0B0B0D]">
      {/* Scrollable Conversation Stream OR Clean New Conversation Canvas */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-4 py-5 gyra-scroll"
      >
        {snapshot.messages.length === 0 ? (
          <NewChatCanvas onPickPrompt={onSubmitPrompt} />
        ) : (
        <div
          className={`space-y-5 ${
            centered ? "mx-auto max-w-[760px]" : "mx-auto max-w-full"
          }`}
        >
          {snapshot.messages.map((msg) =>
            msg.role === "user" ? (
              <UserMessageBubble key={msg.id} msg={msg} />
            ) : (
              <div key={msg.id} className="space-y-3">
                {/* Collapsible "Worked for Xs" activity group with live-streaming scrollable rows */}
                {msg.worked && (
                  <WorkedActivityGroup
                    group={msg.worked}
                    onOpenFile={openFileInEditor}
                    onOpenReview={openDiffReview}
                  />
                )}

                {/* Natural live agent commentary */}
                {msg.text && (
                  <div>
                    <FormattedProse text={msg.text} />
                    {msg.isStreaming && (
                      <span className="mt-1 inline-block h-3.5 w-1.5 bg-zinc-400 align-middle animate-pulse" />
                    )}
                  </div>
                )}

                {/* Interactive Gen-UI controls (inline previews, arena dual boxes, approvals, tables) */}
                {msg.blocks && msg.blocks.length > 0 && (
                  <GenUiRenderer messageId={msg.id} blocks={msg.blocks} />
                )}

                <AssistantFooterBar msg={msg} />
              </div>
            ),
          )}

          {telemetryState === "streaming" && (
            <div className="pt-1 text-[12.5px] text-zinc-500 animate-pulse">
              Working…
            </div>
          )}
        </div>
        )}
      </div>

      {/* Subtle Scroll-to-Bottom Button */}
      {showJumpDown && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[132px] z-20 flex justify-center">
          <button
            type="button"
            onClick={scrollToBottom}
            aria-label="Scroll to latest message"
            className="pointer-events-auto grid h-8 w-8 place-items-center rounded-full border border-white/12 bg-[#16161A] text-zinc-300 shadow-lg hover:bg-[#1E1E24] hover:text-white transition-colors cursor-pointer"
          >
            <ArrowDown className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Persistent Bottom Composer with Integrated Mini Preview Tile on the Left */}
      <div className={centered ? "mx-auto w-full max-w-[784px]" : "w-full"}>
        <RemoteComposer
          currentDemo={currentDemo}
          onSubmitPrompt={onSubmitPrompt}
          onOpenPreview={onOpenPreview}
          previewExpanded={previewExpanded}
        />
      </div>
    </section>
  );
}
