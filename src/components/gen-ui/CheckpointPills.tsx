"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, Database, History, RotateCcw } from "lucide-react";
import type { CheckpointPillsBlock } from "@/src/lib/demoTypes";
import { useCodingStore } from "@/src/lib/workspaceStore";

export function CheckpointPills({
  messageId,
  block,
}: {
  messageId: string;
  block: CheckpointPillsBlock;
}) {
  const scrubIndex = useCodingStore((s) => s.scrubIndex);
  const frames = useCodingStore((s) => s.frames);
  const setScrubIndex = useCodingStore((s) => s.setScrubIndex);
  const restoreFrame = useCodingStore((s) => s.restoreFrame);
  const updateBlock = useCodingStore((s) => s.updateBlock);

  const [restoredNotice, setRestoredNotice] = useState<string | null>(null);

  const selectedCheckpoint =
    block.checkpoints.find((cp) => {
      if (scrubIndex !== null) {
        return cp.frameIndex === scrubIndex;
      }
      return cp.id === block.activeCheckpointId;
    }) ?? block.checkpoints[block.checkpoints.length - 1];

  const handleSelect = (frameIndex: number, cpId: string) => {
    const safeIdx = Math.min(frameIndex, Math.max(0, frames.length - 1));
    setScrubIndex(safeIdx);
    updateBlock<CheckpointPillsBlock>(messageId, block.id, (prev) => ({
      ...prev,
      activeCheckpointId: cpId,
    }));
    setRestoredNotice(null);
  };

  const toggleDb = () => {
    updateBlock<CheckpointPillsBlock>(messageId, block.id, (prev) => ({
      ...prev,
      includeDbState: !prev.includeDbState,
    }));
  };

  const handleRestore = () => {
    if (!selectedCheckpoint) return;
    const safeIdx = Math.min(selectedCheckpoint.frameIndex, Math.max(0, frames.length - 1));
    restoreFrame(
      safeIdx,
      `[checkpoint] Restored ${selectedCheckpoint.code} (${selectedCheckpoint.label})${
        block.includeDbState ? ` + Postgres snapshot ${selectedCheckpoint.dbStateVersion}` : " (code only)"
      }`,
    );
    setRestoredNotice(
      `Restored ${selectedCheckpoint.code}${block.includeDbState ? " + DB state" : ""}`,
    );
  };

  return (
    <div className="rounded-lg border border-white/10 bg-[#111113] overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-white/8 px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <History className="h-3.5 w-3.5 text-sky-400" />
          <h4 className="text-[12.5px] font-semibold text-zinc-100">{block.title}</h4>
        </div>
        <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
          {block.checkpoints.length} snapshots
        </span>
      </div>

      {/* Checkpoint pills */}
      <div className="flex flex-wrap gap-1.5 border-b border-white/[0.06] bg-[#0C0C0E] p-3">
        {block.checkpoints.map((cp) => {
          const isSelected = selectedCheckpoint?.id === cp.id;
          return (
            <button
              key={cp.id}
              type="button"
              onClick={() => handleSelect(cp.frameIndex, cp.id)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[10.5px] transition-colors cursor-pointer ${
                isSelected
                  ? cp.status === "broken"
                    ? "border-rose-400/60 bg-rose-500/18 text-rose-100"
                    : "border-sky-400/60 bg-sky-500/18 text-sky-100"
                  : cp.status === "broken"
                    ? "border-rose-500/25 bg-rose-500/[0.06] text-rose-300 hover:border-rose-400/50"
                    : "border-white/10 bg-white/[0.03] text-zinc-300 hover:border-white/25 hover:text-white"
              }`}
            >
              {cp.status === "broken" ? (
                <AlertTriangle className="h-3 w-3 text-rose-400" />
              ) : (
                <CheckCircle2 className="h-3 w-3 text-emerald-400" />
              )}
              <span className="font-semibold">{cp.code}:</span>
              <span>{cp.label}</span>
            </button>
          );
        })}
      </div>

      {/* Selected checkpoint detail */}
      {selectedCheckpoint && (
        <div className="px-3.5 py-2.5 space-y-2.5">
          <div className="flex items-start justify-between gap-2 text-[11.5px]">
            <div>
              <div className="font-medium text-zinc-200">
                {selectedCheckpoint.code} — {selectedCheckpoint.label}
              </div>
              <p className="mt-0.5 text-zinc-400">{selectedCheckpoint.summary}</p>
            </div>
            <span className="shrink-0 font-mono text-[10px] text-zinc-500 tabular-nums">
              {selectedCheckpoint.timestamp}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5">
            <label className="inline-flex items-center gap-2 text-[11.5px] text-zinc-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={block.includeDbState}
                onChange={toggleDb}
                className="h-3.5 w-3.5 accent-sky-400 rounded"
              />
              <Database className="h-3.5 w-3.5 text-zinc-400" />
              <span>Include DB State</span>
              <span className="font-mono text-[10px] text-zinc-500">
                ({selectedCheckpoint.dbStateVersion})
              </span>
            </label>

            <button
              type="button"
              onClick={handleRestore}
              className="inline-flex items-center gap-1.5 rounded-md bg-zinc-100 px-3 py-1.5 text-[11.5px] font-semibold text-zinc-950 hover:bg-white transition-colors cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              Restore This Checkpoint
            </button>
          </div>

          {restoredNotice && (
            <div className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 font-mono text-[10.5px] text-emerald-300">
              {restoredNotice}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
