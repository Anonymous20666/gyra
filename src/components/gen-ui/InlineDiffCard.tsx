"use client";

import { ArrowUpRight, FileDiff } from "lucide-react";
import type { InlineDiffBlock } from "@/src/lib/demoTypes";
import { useCodingStore } from "@/src/lib/workspaceStore";

export function InlineDiffCard({ block }: { block: InlineDiffBlock }) {
  const setActiveTab = useCodingStore((s) => s.setActiveTab);
  const setActiveFilePath = useCodingStore((s) => s.setActiveFilePath);

  return (
    <div className="rounded-lg border border-white/8 bg-[#111113] overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-white/8 bg-[#0C0C0E] px-3 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <FileDiff className="h-3.5 w-3.5 text-sky-400 shrink-0" />
          <span className="truncate font-mono text-[11px] text-zinc-200">
            {block.filePath}
          </span>
          <span className="font-mono text-[10px] text-emerald-400 tabular-nums">
            +{block.additions}
          </span>
          <span className="font-mono text-[10px] text-rose-400 tabular-nums">
            -{block.deletions}
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            setActiveFilePath(block.filePath);
            setActiveTab("diff");
          }}
          className="inline-flex items-center gap-1 rounded border border-white/10 px-2 py-0.5 text-[10.5px] text-zinc-300 hover:border-white/20 hover:text-white transition-colors shrink-0"
        >
          Inspect
          <ArrowUpRight className="h-3 w-3" />
        </button>
      </div>

      <p className="border-b border-white/[0.05] px-3 py-1.5 text-[11px] text-zinc-400">
        {block.summary}
      </p>

      <div className="overflow-x-auto bg-[#09090B] py-1.5 font-mono text-[11px] leading-5">
        {block.lines.map((line, idx) => (
          <div
            key={`${block.id}-${idx}`}
            className={`flex px-3 ${
              line.type === "add"
                ? "bg-emerald-500/12 text-emerald-200"
                : line.type === "del"
                  ? "bg-rose-500/12 text-rose-200"
                  : "text-zinc-400"
            }`}
          >
            <span className="w-8 shrink-0 select-none text-right pr-3 text-zinc-600 tabular-nums">
              {line.lineNum}
            </span>
            <span className="w-4 shrink-0 select-none font-semibold">
              {line.type === "add" ? "+" : line.type === "del" ? "-" : " "}
            </span>
            <span className="whitespace-pre">{line.content}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
