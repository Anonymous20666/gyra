"use client";

import { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  Wrench,
} from "lucide-react";
import type { ToolTimelineBlock } from "@/src/lib/demoTypes";

export function ToolCallTimeline({ block }: { block: ToolTimelineBlock }) {
  const [expanded, setExpanded] = useState(true);
  const doneCount = block.steps.filter((s) => s.status === "done").length;
  const hasRunning = block.steps.some((s) => s.status === "running");

  return (
    <div className="rounded-lg border border-white/8 bg-[#111113] overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((e) => !e)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-white/[0.02] transition-colors"
      >
        <div className="flex items-center gap-2 min-w-0">
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
          )}
          <Wrench className="h-3.5 w-3.5 text-zinc-400 shrink-0" strokeWidth={1.7} />
          <span className="truncate text-[12px] font-medium text-zinc-200">
            {block.title}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {hasRunning && (
            <span className="h-1.5 w-1.5 rounded-full bg-sky-400 animate-pulse" />
          )}
          <span className="font-mono text-[10.5px] text-zinc-500 tabular-nums">
            {doneCount}/{block.steps.length}
          </span>
        </div>
      </button>

      {expanded && (
        <div className="border-t border-white/[0.06] px-3 py-2 space-y-1.5">
          {block.steps.map((step) => (
            <div
              key={step.id}
              className="flex items-start justify-between gap-2 text-[11.5px]"
            >
              <div className="flex items-start gap-2 min-w-0">
                <span className="mt-0.5 shrink-0">
                  {step.status === "done" ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                  ) : step.status === "error" ? (
                    <AlertCircle className="h-3.5 w-3.5 text-rose-400" />
                  ) : (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
                  )}
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-mono text-[10.5px] font-medium text-zinc-300">
                      {step.tool}
                    </span>
                    <span className="font-mono text-[10.5px] text-zinc-500 truncate">
                      {step.target}
                    </span>
                  </div>
                  {step.detail && (
                    <p className="text-[11px] text-zinc-500 mt-0.5">{step.detail}</p>
                  )}
                </div>
              </div>
              {step.durationMs !== undefined && (
                <span className="shrink-0 font-mono text-[10px] text-zinc-500 tabular-nums">
                  {step.durationMs}ms
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
