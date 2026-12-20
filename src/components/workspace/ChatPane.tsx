"use client";

import { useEffect, useRef } from "react";
import { Cpu, Gauge, RotateCcw, Zap } from "lucide-react";
import type { ContextTag, DemoMeta } from "@/src/lib/demoTypes";
import { useCodingStore } from "@/src/lib/workspaceStore";
import { GenUiRenderer } from "../gen-ui/GenUiRenderer";
import { ThinkingBlock } from "../gen-ui/ThinkingBlock";
import { AntigravityComposer } from "./AntigravityComposer";

export function ChatPane({
  currentDemo,
  onReplayDemo,
  onSubmitPrompt,
}: {
  currentDemo: DemoMeta;
  onReplayDemo: () => void;
  onSubmitPrompt: (prompt: string, tags: ContextTag[]) => void;
}) {
  const snapshot = useCodingStore((s) =>
    s.scrubIndex !== null && s.frames[s.scrubIndex]
      ? s.frames[s.scrubIndex].snapshot
      : s.live,
  );
  const telemetry = useCodingStore((s) => s.telemetry);
  const modelTier = useCodingStore((s) => s.modelTier);
  const humanTakeover = useCodingStore((s) => s.humanTakeover);

  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [snapshot.messages]);

  return (
    <section className="flex h-full flex-col bg-[#09090B]">
      {/* Quiet Antigravity-style Session Header */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-white/8 bg-[#0B0B0E] px-3.5">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`h-2 w-2 rounded-full shrink-0 ${
              humanTakeover
                ? "bg-amber-400"
                : telemetry.state === "streaming"
                  ? "bg-sky-400 animate-pulse"
                  : telemetry.state === "waiting_gate"
                    ? "bg-amber-400 animate-pulse"
                    : "bg-emerald-400"
            }`}
          />
          <span className="truncate font-mono text-[11px] font-medium text-zinc-200">
            {currentDemo.styleReference}
          </span>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 font-mono text-[10px] text-zinc-400 tabular-nums">
          <span className="inline-flex items-center gap-1 text-sky-300">
            <Zap className="h-3 w-3" />
            {telemetry.tokensPerSec > 0 ? `${telemetry.tokensPerSec} tok/s` : "Idle"}
          </span>
          {telemetry.ttftMs !== null && (
            <span className="hidden sm:inline-flex items-center gap-1">
              <Gauge className="h-3 w-3 text-zinc-500" />
              {telemetry.ttftMs}ms
            </span>
          )}
          <button
            type="button"
            onClick={onReplayDemo}
            title="Replay demo"
            className="rounded border border-white/8 p-1 text-zinc-400 hover:border-white/20 hover:text-zinc-100 cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Clean Editorial Conversation & Live Commentary Stream */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto px-4 py-4 space-y-5 gyra-scroll pb-16 lg:pb-4"
      >
        {snapshot.messages.map((msg) =>
          msg.role === "user" ? (
            <div key={msg.id} className="flex justify-end">
              <div className="max-w-[92%] rounded-2xl border border-white/10 bg-[#151519] px-3.5 py-2.5">
                {msg.tags && msg.tags.length > 0 && (
                  <div className="mb-1.5 flex flex-wrap gap-1">
                    {msg.tags.map((tag) => (
                      <span
                        key={tag.label}
                        className={`rounded border px-1.5 py-0.5 font-mono text-[9.5px] ${
                          tag.kind === "slash"
                            ? "border-sky-400/35 bg-sky-500/12 text-sky-200"
                            : "border-emerald-400/30 bg-emerald-500/10 text-emerald-200"
                        }`}
                      >
                        {tag.label}
                      </span>
                    ))}
                  </div>
                )}
                <p className="text-[13px] leading-relaxed text-zinc-100">
                  {msg.text}
                </p>
              </div>
            </div>
          ) : (
            <div key={msg.id} className="space-y-2.5">
              {/* Quiet agent attribution line */}
              <div className="flex items-center gap-2 font-mono text-[10px] text-zinc-500">
                <span className="inline-flex h-4 w-4 items-center justify-center rounded border border-white/10 bg-[#111113] text-sky-400">
                  <Cpu className="h-2.5 w-2.5" />
                </span>
                <span className="font-medium text-zinc-300">
                  {msg.modelLabel ?? `Vinsin (${modelTier})`}
                </span>
                <span className="tabular-nums">{msg.timestamp}</span>
              </div>

              {/* Antigravity-style Collapsible Live AI Thought Commentary */}
              {msg.thought && <ThinkingBlock thought={msg.thought} />}

              {/* Assistant prose */}
              {msg.text && (
                <p className="text-[13px] leading-relaxed text-zinc-200/95">
                  {msg.text}
                  {msg.isStreaming && (
                    <span className="ml-0.5 inline-block h-3.5 w-1.5 bg-sky-400 align-middle animate-pulse" />
                  )}
                </p>
              )}

              {/* Typed Generative UI Blocks */}
              {msg.blocks && msg.blocks.length > 0 && (
                <GenUiRenderer messageId={msg.id} blocks={msg.blocks} />
              )}
            </div>
          ),
        )}
      </div>

      {/* Antigravity Remote Docked Prompt Box + Suggestions + Live Steps */}
      <AntigravityComposer
        currentDemo={currentDemo}
        liveSteps={snapshot.liveSteps}
        onSubmitPrompt={onSubmitPrompt}
      />
    </section>
  );
}
