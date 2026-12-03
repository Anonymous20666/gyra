"use client";

import { useState } from "react";
import { CheckCircle2, GitPullRequest, RotateCcw, ShieldAlert } from "lucide-react";
import type { ApprovalGateBlock } from "@/src/lib/demoTypes";
import { useCodingStore } from "@/src/lib/workspaceStore";

export function ApprovalGateCard({
  messageId,
  block,
}: {
  messageId: string;
  block: ApprovalGateBlock;
}) {
  const updateBlock = useCodingStore((s) => s.updateBlock);
  const orchestrator = useCodingStore((s) => s.orchestrator);

  const [showRevisionInput, setShowRevisionInput] = useState(false);
  const [revisionText, setRevisionText] = useState("");

  const handleApprove = () => {
    updateBlock<ApprovalGateBlock>(messageId, block.id, (prev) => ({
      ...prev,
      decision: "approved",
    }));
    orchestrator.resolveGate(block.gateId, { decision: "approved" });
  };

  const handleRevision = () => {
    const note = revisionText.trim() || "Add CONCURRENTLY to index creation to prevent write locks.";
    updateBlock<ApprovalGateBlock>(messageId, block.id, (prev) => ({
      ...prev,
      decision: "revision",
      revisionNote: note,
    }));
    setShowRevisionInput(false);
    orchestrator.resolveGate(block.gateId, { decision: "revision", note });
  };

  return (
    <div className="rounded-lg border border-amber-500/35 bg-[#12110E] overflow-hidden">
      <div className="flex items-start justify-between gap-2 border-b border-amber-500/20 bg-amber-500/[0.06] px-3.5 py-2.5">
        <div className="flex items-start gap-2">
          <ShieldAlert className="mt-0.5 h-4 w-4 text-amber-400 shrink-0" />
          <div>
            <h4 className="text-[12.5px] font-semibold text-amber-100">
              {block.title}
            </h4>
            <p className="mt-0.5 text-[11.5px] text-amber-200/70">
              {block.description}
            </p>
          </div>
        </div>
        <span className="shrink-0 rounded border border-amber-400/40 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[9.5px] uppercase tracking-wider text-amber-200">
          Safety Gate
        </span>
      </div>

      {/* Impact bullets */}
      <div className="border-b border-white/[0.06] px-3.5 py-2 space-y-1">
        {block.impactSummary.map((item, i) => (
          <div key={i} className="flex items-center gap-2 text-[11.5px] text-zinc-300">
            <span className="h-1 w-1 rounded-full bg-amber-400 shrink-0" />
            <span>{item}</span>
          </div>
        ))}
      </div>

      {/* SQL diff preview */}
      <div className="overflow-x-auto bg-[#09090B] py-2 font-mono text-[11px] leading-5">
        {block.sqlPreview.map((line, idx) => (
          <div
            key={idx}
            className={`px-3.5 whitespace-pre ${
              line.type === "add"
                ? "bg-emerald-500/12 text-emerald-200"
                : line.type === "del"
                  ? "bg-rose-500/12 text-rose-200"
                  : "text-zinc-400"
            }`}
          >
            {line.type === "add" ? "+ " : line.type === "del" ? "- " : "  "}
            {line.content}
          </div>
        ))}
      </div>

      {/* Action footer */}
      <div className="border-t border-white/8 bg-[#0C0C0E] px-3.5 py-2.5">
        {block.decision === "pending" ? (
          <>
            {showRevisionInput && (
              <div className="mb-2.5 flex items-center gap-2">
                <input
                  type="text"
                  value={revisionText}
                  onChange={(e) => setRevisionText(e.target.value)}
                  placeholder="Revision instruction (e.g. use CREATE INDEX CONCURRENTLY)..."
                  autoFocus
                  className="flex-1 rounded border border-white/10 bg-[#09090B] px-2.5 py-1 text-[11.5px] text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-amber-400/60"
                />
                <button
                  type="button"
                  onClick={handleRevision}
                  className="rounded bg-amber-400/20 border border-amber-400/40 px-2.5 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-400/30"
                >
                  Send
                </button>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowRevisionInput((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/12 bg-white/[0.03] px-3 py-1.5 text-[11.5px] font-medium text-zinc-300 hover:bg-white/[0.08] cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                Request Revision
              </button>
              <button
                type="button"
                onClick={handleApprove}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500 px-3 py-1.5 text-[11.5px] font-semibold text-zinc-950 hover:bg-emerald-400 transition-colors cursor-pointer"
              >
                <GitPullRequest className="h-3.5 w-3.5" />
                Approve &amp; Push PR
              </button>
            </div>
          </>
        ) : block.decision === "approved" ? (
          <div className="flex items-center gap-2 text-[11.5px] text-emerald-300 font-medium">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Approved by operator — migration pushed and PR checks triggered.
          </div>
        ) : (
          <div className="space-y-1 text-[11.5px] text-amber-300">
            <div className="font-medium">Revision requested:</div>
            <p className="font-mono text-[10.5px] text-zinc-400">{block.revisionNote}</p>
          </div>
        )}
      </div>
    </div>
  );
}
