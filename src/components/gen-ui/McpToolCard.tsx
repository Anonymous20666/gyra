"use client";

import { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Database,
  GitBranch,
  Layers,
  Loader2,
  Triangle,
} from "lucide-react";
import type { McpToolCardBlock } from "@/src/lib/demoTypes";

const PROVIDER_META: Record<
  McpToolCardBlock["provider"],
  { name: string; accent: string; Icon: typeof Layers }
> = {
  linear: { name: "Linear MCP", accent: "text-sky-300 bg-sky-500/12 border-sky-500/25", Icon: Layers },
  neon: { name: "Neon Postgres MCP", accent: "text-emerald-300 bg-emerald-500/12 border-emerald-500/25", Icon: Database },
  github: { name: "GitHub MCP", accent: "text-zinc-200 bg-white/[0.06] border-white/15", Icon: GitBranch },
  vercel: { name: "Vercel MCP", accent: "text-zinc-100 bg-white/[0.08] border-white/18", Icon: Triangle },
};

export function McpToolCard({ block }: { block: McpToolCardBlock }) {
  const [expanded, setExpanded] = useState(false);
  const meta = PROVIDER_META[block.provider];
  const Icon = meta.Icon;

  return (
    <div className="rounded-lg border border-white/10 bg-[#111113] overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left hover:bg-white/[0.025] transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
          )}
          <span
            className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium shrink-0 ${meta.accent}`}
          >
            <Icon className="h-3 w-3" />
            {meta.name}
          </span>
          <span className="truncate font-mono text-[11px] text-zinc-200">
            {block.action}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
            {block.latencyMs}ms
          </span>
          {block.status === "running" ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
          )}
        </div>
      </button>

      {expanded && (
        <div className="grid gap-2 border-t border-white/8 bg-[#09090B] p-3 md:grid-cols-2">
          <div>
            <div className="mb-1 font-mono text-[9.5px] uppercase tracking-wider text-zinc-500">
              Input Payload
            </div>
            <pre className="overflow-x-auto rounded border border-white/[0.06] bg-[#111113] p-2 font-mono text-[10.5px] leading-relaxed text-zinc-300">
              {JSON.stringify(block.inputJson, null, 2)}
            </pre>
          </div>
          <div>
            <div className="mb-1 font-mono text-[9.5px] uppercase tracking-wider text-zinc-500">
              Output Response
            </div>
            <pre className="overflow-x-auto rounded border border-white/[0.06] bg-[#111113] p-2 font-mono text-[10.5px] leading-relaxed text-emerald-200/90">
              {JSON.stringify(block.outputJson, null, 2)}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
