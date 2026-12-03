"use client";

import { CheckCircle2, ExternalLink, Globe } from "lucide-react";
import type { DeployCardBlock } from "@/src/lib/demoTypes";
import { useCodingStore } from "@/src/lib/workspaceStore";

export function DeployCard({ block }: { block: DeployCardBlock }) {
  const setActiveTab = useCodingStore((s) => s.setActiveTab);

  return (
    <div className="rounded-lg border border-emerald-500/35 bg-[#0F1512] overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-emerald-500/20 px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          <h4 className="text-[12.5px] font-semibold text-emerald-100">
            Deployed to {block.environment}
          </h4>
        </div>
        <span className="rounded border border-emerald-400/35 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] text-emerald-200 tabular-nums">
          {block.buildTimeSec}s · {block.region}
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Globe className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
          <button
            type="button"
            onClick={() => setActiveTab("preview")}
            className="truncate font-mono text-[11.5px] text-sky-300 underline decoration-sky-400/40 underline-offset-2 hover:text-sky-200 cursor-pointer"
          >
            {block.url}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <span className="font-mono text-[10px] text-zinc-400">
            {block.commitSha}
          </span>
          <button
            type="button"
            onClick={() => setActiveTab("preview")}
            className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/25 cursor-pointer"
          >
            Open Live Status
            <ExternalLink className="h-3 w-3" />
          </button>
        </div>
      </div>
    </div>
  );
}
