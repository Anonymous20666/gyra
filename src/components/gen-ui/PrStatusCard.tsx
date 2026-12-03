"use client";

import { Check, GitBranch, GitPullRequest, Loader2, X } from "lucide-react";
import type { PrStatusBlock } from "@/src/lib/demoTypes";
import { useCodingStore } from "@/src/lib/workspaceStore";

export function PrStatusCard({ block }: { block: PrStatusBlock }) {
  const setActiveTab = useCodingStore((s) => s.setActiveTab);

  return (
    <div className="rounded-lg border border-emerald-500/25 bg-[#101412] overflow-hidden">
      <div className="flex items-start justify-between gap-2 border-b border-white/8 px-3.5 py-2.5">
        <div className="flex items-start gap-2 min-w-0">
          <GitPullRequest className="mt-0.5 h-4 w-4 text-emerald-400 shrink-0" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-mono text-[11px] text-emerald-300">
                {block.repo}#{block.prNumber}
              </span>
              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9.5px] text-emerald-300">
                Open · Ready
              </span>
            </div>
            <h4 className="mt-0.5 text-[12.5px] font-semibold text-zinc-100">
              {block.title}
            </h4>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setActiveTab("diff")}
          className="shrink-0 rounded border border-white/10 px-2 py-1 font-mono text-[10px] text-zinc-300 hover:bg-white/[0.06]"
        >
          View Diff
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] bg-[#0B0E0D] px-3.5 py-2 font-mono text-[10.5px]">
        <div className="flex items-center gap-1.5 text-zinc-400">
          <GitBranch className="h-3 w-3 text-zinc-500" />
          <span className="text-zinc-200">{block.branch}</span>
          <span>→</span>
          <span>{block.baseBranch}</span>
        </div>
        <div className="flex items-center gap-2 tabular-nums">
          <span className="text-zinc-400">{block.filesChanged} files</span>
          <span className="text-emerald-400">+{block.additions}</span>
          <span className="text-rose-400">-{block.deletions}</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 px-3.5 py-2.5">
        {block.checks.map((check) => (
          <span
            key={check.name}
            className={`inline-flex items-center gap-1.5 rounded border px-2 py-1 font-mono text-[10.5px] tabular-nums ${
              check.status === "passed"
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                : check.status === "running"
                  ? "border-sky-500/30 bg-sky-500/10 text-sky-200"
                  : "border-rose-500/30 bg-rose-500/10 text-rose-200"
            }`}
          >
            {check.status === "passed" ? (
              <Check className="h-3 w-3 text-emerald-400" strokeWidth={2.5} />
            ) : check.status === "running" ? (
              <Loader2 className="h-3 w-3 animate-spin text-sky-400" />
            ) : (
              <X className="h-3 w-3 text-rose-400" />
            )}
            <span>{check.name}</span>
            <span className="text-zinc-500">{check.duration}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
