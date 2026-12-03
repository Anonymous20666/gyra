"use client";

import { useMemo, useState } from "react";
import { Columns2, FileDiff, MessageSquareCode, Rows2 } from "lucide-react";
import { useCodingStore } from "@/src/lib/workspaceStore";

export function DiffWorkspacePane() {
  const snapshot = useCodingStore((s) =>
    s.scrubIndex !== null && s.frames[s.scrubIndex]
      ? s.frames[s.scrubIndex].snapshot
      : s.live,
  );

  const [scope, setScope] = useState<"branch" | "last-turn">("branch");
  const [layout, setLayout] = useState<"unified" | "split">("unified");
  const [selectedPath, setSelectedPath] = useState<string | null>(null);

  const visibleDiffs = useMemo(() => {
    if (scope === "branch") return snapshot.diffs;
    const turnOnly = snapshot.diffs.filter((d) => d.scope === "last-turn");
    return turnOnly.length > 0 ? turnOnly : snapshot.diffs;
  }, [snapshot.diffs, scope]);

  const activeDiff =
    visibleDiffs.find((d) => d.path === selectedPath) ?? visibleDiffs[0] ?? null;

  const totals = useMemo(
    () =>
      visibleDiffs.reduce(
        (acc, d) => ({ add: acc.add + d.additions, del: acc.del + d.deletions }),
        { add: 0, del: 0 },
      ),
    [visibleDiffs],
  );

  if (snapshot.diffs.length === 0) {
    return (
      <div className="grid h-full place-items-center bg-[#09090B] px-6 text-center">
        <div className="max-w-sm space-y-2">
          <FileDiff className="mx-auto h-6 w-6 text-zinc-600" />
          <p className="text-[13px] font-medium text-zinc-300">No file diffs yet</p>
          <p className="text-[11.5px] text-zinc-500">
            As the agent modifies code or migrations, file-by-file diffs and AI review comments appear here.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col bg-[#09090B]">
      {/* Diff toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 bg-[#111113] px-3 py-2">
        <div className="flex items-center gap-2">
          <div className="flex rounded-md border border-white/10 bg-[#09090B] p-0.5">
            {(
              [
                { id: "last-turn", label: "Last Turn" },
                { id: "branch", label: "Full Branch" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setScope(opt.id)}
                className={`rounded px-2.5 py-1 font-mono text-[10.5px] transition-colors cursor-pointer ${
                  scope === opt.id
                    ? "bg-white/12 text-white"
                    : "text-zinc-500 hover:text-zinc-300"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
            {visibleDiffs.length} files{" "}
            <span className="text-emerald-400">+{totals.add}</span>{" "}
            <span className="text-rose-400">-{totals.del}</span>
          </span>
        </div>

        <div className="flex rounded-md border border-white/10 bg-[#09090B] p-0.5">
          <button
            type="button"
            onClick={() => setLayout("unified")}
            className={`inline-flex items-center gap-1 rounded px-2 py-1 font-mono text-[10.5px] cursor-pointer ${
              layout === "unified" ? "bg-white/12 text-white" : "text-zinc-500 hover:text-zinc-300"
            }`}
          >
            <Rows2 className="h-3 w-3" /> Unified
          </button>
          <button
            type="button"
            onClick={() => setLayout("split")}
            className={`inline-flex items-center gap-1 rounded px-2 py-1 font-mono text-[10.5px] cursor-pointer ${
              layout === "split" ? "bg-white/12 text-white" : "text-zinc-500 hover:text-zinc-300"
            }`}
          >
            <Columns2 className="h-3 w-3" /> Split
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        {/* Changed files list */}
        <aside className="hidden md:flex w-56 shrink-0 flex-col border-r border-white/8 bg-[#0C0C0E] overflow-y-auto gyra-scroll">
          {visibleDiffs.map((diff) => {
            const selected = activeDiff?.path === diff.path;
            return (
              <button
                key={diff.path}
                type="button"
                onClick={() => setSelectedPath(diff.path)}
                className={`flex items-center justify-between gap-2 border-b border-white/[0.04] px-3 py-2 text-left transition-colors cursor-pointer ${
                  selected ? "bg-white/[0.07] text-zinc-100" : "text-zinc-400 hover:bg-white/[0.03]"
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate font-mono text-[11px]">
                    {diff.path.split("/").pop()}
                  </div>
                  <div className="truncate font-mono text-[9.5px] text-zinc-600">
                    {diff.path}
                  </div>
                </div>
                <div className="shrink-0 font-mono text-[10px] tabular-nums space-x-1">
                  <span className="text-emerald-400">+{diff.additions}</span>
                  <span className="text-rose-400">-{diff.deletions}</span>
                </div>
              </button>
            );
          })}
        </aside>

        {/* Diff lines */}
        <div className="min-w-0 flex-1 overflow-auto gyra-scroll">
          {activeDiff && (
            <div>
              <div className="sticky top-0 z-10 flex items-center justify-between border-b border-white/8 bg-[#111113] px-3.5 py-1.5 font-mono text-[11px]">
                <span className="text-zinc-200">{activeDiff.path}</span>
                <span className="rounded border border-white/10 px-1.5 py-0.5 text-[9.5px] uppercase text-zinc-400">
                  {activeDiff.status}
                </span>
              </div>

              {layout === "unified" ? (
                <div className="font-mono text-[11.5px] leading-6">
                  {activeDiff.lines.map((line, i) => (
                    <div key={i}>
                      <div
                        className={`flex px-3 ${
                          line.type === "add"
                            ? "bg-emerald-500/12 text-emerald-200"
                            : line.type === "del"
                              ? "bg-rose-500/12 text-rose-200"
                              : "text-zinc-400"
                        }`}
                      >
                        <span className="w-9 shrink-0 select-none text-right pr-2 text-zinc-600 tabular-nums">
                          {line.oldLine ?? ""}
                        </span>
                        <span className="w-9 shrink-0 select-none text-right pr-3 text-zinc-600 tabular-nums">
                          {line.newLine ?? ""}
                        </span>
                        <span className="w-4 shrink-0 select-none font-bold">
                          {line.type === "add" ? "+" : line.type === "del" ? "-" : " "}
                        </span>
                        <span className="whitespace-pre">{line.content}</span>
                      </div>

                      {line.reviewComment && (
                        <div className="mx-4 my-1.5 rounded-md border border-sky-500/30 bg-sky-500/[0.08] px-3 py-2 font-sans text-[11.5px]">
                          <div className="flex items-center gap-1.5 font-mono text-[10px] font-semibold text-sky-300">
                            <MessageSquareCode className="h-3 w-3" />
                            {line.reviewComment.author}
                            <span className="rounded bg-sky-500/20 px-1 py-0 uppercase text-[9px]">
                              {line.reviewComment.severity}
                            </span>
                          </div>
                          <p className="mt-1 text-zinc-300">{line.reviewComment.body}</p>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-2 divide-x divide-white/8 font-mono text-[11px] leading-6">
                  {/* Left (old) */}
                  <div>
                    {activeDiff.lines.map((line, i) => (
                      <div
                        key={`l-${i}`}
                        className={`flex px-2.5 min-h-[24px] ${
                          line.type === "del"
                            ? "bg-rose-500/12 text-rose-200"
                            : line.type === "add"
                              ? "bg-white/[0.015] text-transparent select-none"
                              : "text-zinc-400"
                        }`}
                      >
                        <span className="w-8 shrink-0 text-right pr-2 text-zinc-600 tabular-nums">
                          {line.type !== "add" ? line.oldLine ?? "" : ""}
                        </span>
                        <span className="whitespace-pre overflow-x-hidden">
                          {line.type !== "add" ? line.content : " "}
                        </span>
                      </div>
                    ))}
                  </div>
                  {/* Right (new) */}
                  <div>
                    {activeDiff.lines.map((line, i) => (
                      <div
                        key={`r-${i}`}
                        className={`flex px-2.5 min-h-[24px] ${
                          line.type === "add"
                            ? "bg-emerald-500/12 text-emerald-200"
                            : line.type === "del"
                              ? "bg-white/[0.015] text-transparent select-none"
                              : "text-zinc-400"
                        }`}
                      >
                        <span className="w-8 shrink-0 text-right pr-2 text-zinc-600 tabular-nums">
                          {line.type !== "del" ? line.newLine ?? "" : ""}
                        </span>
                        <span className="whitespace-pre overflow-x-hidden">
                          {line.type !== "del" ? line.content : " "}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
