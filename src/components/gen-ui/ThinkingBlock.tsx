"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { ThoughtTrace } from "@/src/lib/demoTypes";

/**
 * Antigravity Remote-style live-streaming AI thought commentary block.
 * Quiet, hairline-indented, auto-expanded while thinking, cleanly collapsible once complete.
 */
export function ThinkingBlock({ thought }: { thought: ThoughtTrace }) {
  const [userExpanded, setUserExpanded] = useState<boolean | null>(null);
  const isOpen = userExpanded !== null ? userExpanded : thought.isStreaming;

  const headerLabel = thought.isStreaming
    ? thought.label ?? "Thinking"
    : `Thought for ${thought.durationSec.toFixed(1)}s`;

  return (
    <div className="my-1">
      <button
        type="button"
        onClick={() => setUserExpanded(!isOpen)}
        className="group inline-flex items-center gap-1.5 rounded py-0.5 text-[11.5px] font-medium text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer select-none"
      >
        {isOpen ? (
          <ChevronDown className="h-3.5 w-3.5 text-zinc-500 group-hover:text-zinc-300" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 text-zinc-500 group-hover:text-zinc-300" />
        )}
        <span
          className={
            thought.isStreaming
              ? "text-zinc-300"
              : "text-zinc-500 group-hover:text-zinc-300"
          }
        >
          {headerLabel}
        </span>
        {thought.isStreaming && (
          <span className="inline-flex items-center gap-0.5 ml-0.5">
            <span className="h-1 w-1 rounded-full bg-sky-400 animate-pulse" />
            <span className="h-1 w-1 rounded-full bg-sky-400/70 animate-pulse [animation-delay:180ms]" />
            <span className="h-1 w-1 rounded-full bg-sky-400/40 animate-pulse [animation-delay:360ms]" />
          </span>
        )}
      </button>

      {isOpen && thought.text && (
        <div className="mt-1 ml-1.5 border-l border-white/10 pl-3 py-0.5 text-[11.5px] leading-relaxed text-zinc-400/90 whitespace-pre-wrap">
          {thought.text}
          {thought.isStreaming && (
            <span className="ml-0.5 inline-block h-3 w-1 bg-sky-400/80 align-middle animate-pulse" />
          )}
        </div>
      )}
    </div>
  );
}
