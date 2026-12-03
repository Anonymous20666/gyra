"use client";

import { useState } from "react";
import {
  AppWindow,
  Check,
  ChevronDown,
  ChevronRight,
  Maximize2,
  Play,
} from "lucide-react";
import type { InlinePreviewBlock } from "@/src/lib/demoTypes";
import { useCodingStore } from "@/src/lib/workspaceStore";

/**
 * Arena.ai-inspired clean inline preview card + collapsible dev server row.
 * Matte dark chrome (zero glassmorphism), real interactive preview controls,
 * click-to-expand into full workspace preview, and compact server command row.
 */
export function InlineArenaPreview({ block }: { block: InlinePreviewBlock }) {
  const openPreviewPanel = useCodingStore((s) => s.openPreviewPanel);
  const openFileInEditor = useCodingStore((s) => s.openFileInEditor);

  const [serverOpen, setServerOpen] = useState(false);
  const [segment, setSegment] = useState<"All" | "Enterprise" | "Mid-Market">("All");

  const kpi =
    segment === "Enterprise"
      ? { mrr: "$144.0k", churn: "0.5%", nrr: "128%" }
      : segment === "Mid-Market"
        ? { mrr: "$61.2k", churn: "1.6%", nrr: "112%" }
        : { mrr: "$228.6k", churn: "1.2%", nrr: "121%" };

  return (
    <div className="space-y-2">
      {/* Matte Inline Preview Container */}
      <div className="overflow-hidden rounded-xl border border-white/[0.09] bg-[#141416]">
        {/* Header Bar matching Arena's [WindowIcon Title] [LIVE/HTML] */}
        <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] bg-[#18181A] px-3 py-2">
          <div className="flex items-center gap-2 min-w-0">
            <AppWindow className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
            <span className="truncate text-[12.5px] font-medium text-zinc-200">
              {block.title}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="rounded border border-white/10 bg-[#111113] px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
              {block.badge}
            </span>
            <button
              type="button"
              onClick={openPreviewPanel}
              title="Open full preview"
              aria-label="Open full preview"
              className="rounded p-1 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100 cursor-pointer"
            >
              <Maximize2 className="h-3 w-3" />
            </button>
          </div>
        </div>

        {/* Real Interactive Compact Preview Surface */}
        <div className="bg-[#0D0D10] p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-mono text-[9.5px] uppercase tracking-wider text-sky-400">
                RevOps Live Preview
              </div>
              <div className="text-[14px] font-semibold text-zinc-100">
                Revenue &amp; Churn Command
              </div>
            </div>
            <div className="flex rounded-md border border-white/10 bg-[#141417] p-0.5">
              {(["All", "Enterprise", "Mid-Market"] as const).map((seg) => (
                <button
                  key={seg}
                  type="button"
                  onClick={() => setSegment(seg)}
                  className={`rounded px-2 py-0.5 font-mono text-[10px] cursor-pointer ${
                    segment === seg
                      ? "bg-white/12 text-white"
                      : "text-zinc-500 hover:text-zinc-300"
                  }`}
                >
                  {seg}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-lg border border-white/[0.07] bg-[#141417] p-2.5">
              <div className="text-[10px] text-zinc-500">MRR</div>
              <div className="mt-0.5 font-mono text-[15px] font-semibold text-zinc-100 tabular-nums">
                {kpi.mrr}
              </div>
            </div>
            <div className="rounded-lg border border-white/[0.07] bg-[#141417] p-2.5">
              <div className="text-[10px] text-zinc-500">Churn</div>
              <div className="mt-0.5 font-mono text-[15px] font-semibold text-emerald-300 tabular-nums">
                {kpi.churn}
              </div>
            </div>
            <div className="rounded-lg border border-white/[0.07] bg-[#141417] p-2.5">
              <div className="text-[10px] text-zinc-500">NRR</div>
              <div className="mt-0.5 font-mono text-[15px] font-semibold text-sky-300 tabular-nums">
                {kpi.nrr}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-white/[0.06] pt-2 text-[11px] text-zinc-400">
            <button
              type="button"
              onClick={() => openFileInEditor(block.entryFile)}
              className="rounded border border-white/10 bg-[#141417] px-2 py-0.5 font-mono text-[10.5px] text-zinc-300 hover:border-white/25 hover:text-white cursor-pointer"
            >
              {"{}"} {block.entryFile.split("/").pop()}
            </button>
            <button
              type="button"
              onClick={openPreviewPanel}
              className="font-mono text-[10.5px] text-sky-400 hover:text-sky-300 cursor-pointer"
            >
              Expand full preview →
            </button>
          </div>
        </div>
      </div>

      {/* Arena-style Compact Collapsible Server Row (▷ Start server :3000 ⌄ ✓) */}
      <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#141416]">
        <button
          type="button"
          onClick={() => setServerOpen((v) => !v)}
          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-[#19191C] transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Play className="h-3 w-3 text-zinc-400 shrink-0" />
            <span className="truncate text-[12px] text-zinc-300">
              {block.serverLabel}
            </span>
            <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
              :{block.port}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {serverOpen ? (
              <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-zinc-500" />
            )}
            <Check className="h-3.5 w-3.5 text-emerald-400" strokeWidth={2.2} />
          </div>
        </button>

        {serverOpen && (
          <div className="border-t border-white/[0.07] bg-[#101012] px-3 py-2 font-mono text-[11px] leading-relaxed">
            <div className="text-zinc-200">
              <span className="mr-1.5 text-zinc-500">$</span>
              {block.serverCommand}
            </div>
            <div className="mt-1 text-zinc-400 whitespace-pre-wrap">
              {block.serverOutput}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
