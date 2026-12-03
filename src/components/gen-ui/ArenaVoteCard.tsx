"use client";

import { Award, CheckCircle2, Trophy } from "lucide-react";
import type { ArenaVoteBlock } from "@/src/lib/demoTypes";
import { useCodingStore } from "@/src/lib/workspaceStore";

export function ArenaVoteCard({
  messageId,
  block,
}: {
  messageId: string;
  block: ArenaVoteBlock;
}) {
  const updateBlock = useCodingStore((s) => s.updateBlock);
  const setArenaState = useCodingStore((s) => s.setArenaState);
  const upsertFile = useCodingStore((s) => s.upsertFile);
  const setActiveFilePath = useCodingStore((s) => s.setActiveFilePath);
  const setPreview = useCodingStore((s) => s.setPreview);
  const setActiveTab = useCodingStore((s) => s.setActiveTab);
  const captureFrame = useCodingStore((s) => s.captureFrame);

  const handleVote = (winner: "A" | "B") => {
    const arena = useCodingStore.getState().live.arenaState;
    if (!arena || block.status === "voted") return;

    const winningSide = winner === "A" ? arena.sideA : arena.sideB;

    updateBlock<ArenaVoteBlock>(messageId, block.id, (prev) => ({
      ...prev,
      status: "voted",
      winner,
    }));

    setArenaState((prev) =>
      prev
        ? {
            ...prev,
            votedWinner: winner,
            mergedToWorkspace: true,
          }
        : prev,
    );

    upsertFile({
      path: "src/components/PricingCalculator3D.tsx",
      language: "tsx",
      content: winningSide.code,
      modified: true,
      additions: winningSide.code.split("\n").length,
      deletions: 0,
    });
    setActiveFilePath("src/components/PricingCalculator3D.tsx");
    setPreview("arena_merged", 2, {
      winner,
      modelName: winningSide.revealedName,
    });
    captureFrame(`Merged Model ${winner} (${winningSide.revealedName})`);
  };

  return (
    <div className="rounded-lg border border-white/10 bg-[#111113] overflow-hidden">
      <div className="flex items-center justify-between border-b border-white/8 px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <Trophy className="h-3.5 w-3.5 text-amber-400" />
          <h4 className="text-[12.5px] font-semibold text-zinc-100">
            Arena Blind Evaluation
          </h4>
        </div>
        <span className="font-mono text-[10px] text-zinc-400">
          {block.status === "streaming"
            ? "Streaming both models..."
            : block.status === "ready"
              ? "Interactive previews ready"
              : `Winner: Model ${block.winner}`}
        </span>
      </div>

      {block.status === "voted" ? (
        <div className="p-3.5 space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            {(["A", "B"] as const).map((side) => {
              const isWinner = block.winner === side;
              const name = side === "A" ? block.modelAName : block.modelBName;
              const delta = side === "A" ? block.eloDeltaA : block.eloDeltaB;
              return (
                <div
                  key={side}
                  className={`rounded-md border p-2.5 ${
                    isWinner
                      ? "border-emerald-500/40 bg-emerald-500/[0.08]"
                      : "border-white/8 bg-[#0C0C0E]"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] text-zinc-500">
                      Model {side}
                    </span>
                    <span
                      className={`font-mono text-[10.5px] font-semibold tabular-nums ${
                        isWinner ? "text-emerald-300" : "text-rose-400"
                      }`}
                    >
                      {delta} Elo
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-[12px] font-semibold text-zinc-100">
                    {isWinner && <Award className="h-3.5 w-3.5 text-emerald-400 shrink-0" />}
                    <span className="truncate">{name}</span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between rounded-md border border-emerald-500/25 bg-emerald-500/[0.06] px-3 py-2 text-[11.5px] text-emerald-200">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Promoted Model {block.winner} to workspace editor
            </span>
            <button
              type="button"
              onClick={() => setActiveTab("preview")}
              className="rounded border border-emerald-400/30 px-2 py-0.5 font-mono text-[10px] hover:bg-emerald-500/20"
            >
              Open Preview
            </button>
          </div>
        </div>
      ) : (
        <div className="p-3.5 space-y-2.5">
          <p className="text-[11.5px] text-zinc-400 leading-relaxed">
            Both coders built and compiled inside isolated boxes above. Test each live interactive preview, then pick the winner to reveal identities and promote its code to your workspace.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={block.status !== "ready"}
              onClick={() => handleVote("A")}
              className="rounded-md border border-white/12 bg-white/[0.04] px-3 py-2 text-[11.5px] font-semibold text-zinc-100 hover:border-sky-400/50 hover:bg-sky-500/12 disabled:opacity-40 transition-colors cursor-pointer"
            >
              Vote &amp; Merge Model A
            </button>
            <button
              type="button"
              disabled={block.status !== "ready"}
              onClick={() => handleVote("B")}
              className="rounded-md border border-white/12 bg-white/[0.04] px-3 py-2 text-[11.5px] font-semibold text-zinc-100 hover:border-emerald-400/50 hover:bg-emerald-500/12 disabled:opacity-40 transition-colors cursor-pointer"
            >
              Vote &amp; Merge Model B
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
