"use client";

import { motion } from "framer-motion";
import {
  CheckCircle2,
  GitBranch,
  GitMerge,
  Layers,
  Terminal,
  X,
} from "lucide-react";
import type { KanbanAgentTask, KanbanColumn } from "@/src/lib/demoTypes";
import { useCodingStore } from "@/src/lib/workspaceStore";

const COLUMNS: Array<{ id: KanbanColumn; label: string; dot: string }> = [
  { id: "queued", label: "Queued", dot: "bg-zinc-500" },
  { id: "running", label: "Running", dot: "bg-sky-400" },
  { id: "review", label: "Ready for Review", dot: "bg-amber-400" },
  { id: "merged", label: "Merged", dot: "bg-emerald-400" },
];

function ProgressRing({ progress, merged }: { progress: number; merged: boolean }) {
  const radius = 10;
  const circ = 2 * Math.PI * radius;
  const offset = circ - (progress / 100) * circ;
  return (
    <svg className="h-6 w-6 -rotate-90 shrink-0" viewBox="0 0 24 24">
      <circle
        cx="12"
        cy="12"
        r={radius}
        fill="none"
        stroke="rgba(255,255,255,0.08)"
        strokeWidth="2.5"
      />
      <circle
        cx="12"
        cy="12"
        r={radius}
        fill="none"
        stroke={merged ? "#10B981" : progress >= 100 ? "#F59E0B" : "#38BDF8"}
        strokeWidth="2.5"
        strokeDasharray={circ}
        strokeDashoffset={offset}
        strokeLinecap="round"
      />
    </svg>
  );
}

export function KanbanBoardPane() {
  const snapshot = useCodingStore((s) =>
    s.scrubIndex !== null && s.frames[s.scrubIndex]
      ? s.frames[s.scrubIndex].snapshot
      : s.live,
  );
  const setKanbanState = useCodingStore((s) => s.setKanbanState);
  const appendTerminalLine = useCodingStore((s) => s.appendTerminalLine);
  const captureFrame = useCodingStore((s) => s.captureFrame);

  const kanban = snapshot.kanbanState;
  if (!kanban) {
    return (
      <div className="grid h-full place-items-center bg-[#09090B] text-[12px] text-zinc-500">
        Multi-Agent Task Board activates in Demo 5 (Parallel Sub-Agents).
      </div>
    );
  }

  const selectedTask: KanbanAgentTask | null =
    kanban.tasks.find((t) => t.id === kanban.selectedTaskId) ?? null;

  const mergeTask = (task: KanbanAgentTask) => {
    setKanbanState((prev) =>
      prev
        ? {
            ...prev,
            tasks: prev.tasks.map((t) =>
              t.id === task.id
                ? {
                    ...t,
                    column: "merged",
                    progress: 100,
                    logs: [
                      ...t.logs,
                      `[git] Fast-forward merged ${t.branch} → main (0 conflicts)`,
                    ],
                  }
                : t,
            ),
          }
        : prev,
    );
    appendTerminalLine({
      id: `merge-${task.id}-${Date.now()}`,
      text: `✓ Merged ${task.branch} into main (+${task.additions}/-${task.deletions})`,
      kind: "success",
      timestamp: new Date().toTimeString().slice(0, 8),
    });
    captureFrame(`Merged ${task.branch} to main`);
  };

  return (
    <div className="relative flex h-full flex-col bg-[#09090B]">
      {/* Board header */}
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-white/8 bg-[#111113] px-3.5">
        <div className="flex items-center gap-2">
          <Layers className="h-3.5 w-3.5 text-sky-400" />
          <span className="text-[12px] font-semibold text-zinc-100">
            Parallel Sub-Agent Execution Board
          </span>
        </div>
        <span className="font-mono text-[10.5px] text-zinc-400 tabular-nums">
          {kanban.tasks.filter((t) => t.column === "merged").length}/{kanban.tasks.length} merged
        </span>
      </div>

      {/* 4 Columns */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-2.5 overflow-auto p-3 md:grid-cols-2 xl:grid-cols-4 gyra-scroll">
        {COLUMNS.map((col) => {
          const colTasks = kanban.tasks.filter((t) => t.column === col.id);
          return (
            <div
              key={col.id}
              className="flex flex-col rounded-lg border border-white/8 bg-[#0D0D10] min-h-[180px]"
            >
              <div className="flex items-center justify-between border-b border-white/[0.06] px-3 py-2">
                <div className="flex items-center gap-2">
                  <span className={`h-2 w-2 rounded-full ${col.dot}`} />
                  <span className="text-[11.5px] font-medium text-zinc-200">
                    {col.label}
                  </span>
                </div>
                <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
                  {colTasks.length}
                </span>
              </div>

              <div className="flex-1 space-y-2 p-2">
                {colTasks.map((task) => (
                  <motion.div
                    layout
                    key={task.id}
                    onClick={() =>
                      setKanbanState((prev) =>
                        prev ? { ...prev, selectedTaskId: task.id } : prev,
                      )
                    }
                    className={`rounded-md border p-2.5 transition-colors cursor-pointer ${
                      kanban.selectedTaskId === task.id
                        ? "border-sky-400/50 bg-[#15171C]"
                        : "border-white/8 bg-[#111113] hover:border-white/20"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[12px] font-semibold text-zinc-100 leading-snug">
                          {task.title}
                        </div>
                        <div className="mt-1 inline-flex items-center gap-1 rounded bg-white/[0.04] px-1.5 py-0.5 font-mono text-[9.5px] text-zinc-400">
                          <GitBranch className="h-2.5 w-2.5 text-sky-400" />
                          {task.branch}
                        </div>
                      </div>
                      <ProgressRing
                        progress={task.progress}
                        merged={task.column === "merged"}
                      />
                    </div>

                    <div className="mt-2 rounded bg-[#09090B] px-2 py-1.5 font-mono text-[10px] text-zinc-400 truncate">
                      {task.logs[task.logs.length - 1] ?? "Initializing sandbox..."}
                    </div>

                    <div className="mt-2 flex items-center justify-between text-[10px] font-mono text-zinc-500 tabular-nums">
                      <span>{task.agentName}</span>
                      <span>
                        <span className="text-emerald-400">+{task.additions}</span>{" "}
                        <span className="text-rose-400">-{task.deletions}</span>
                      </span>
                    </div>

                    {task.column === "review" && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          mergeTask(task);
                        }}
                        className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded bg-emerald-500 py-1.5 text-[11px] font-semibold text-zinc-950 hover:bg-emerald-400 transition-colors cursor-pointer"
                      >
                        <GitMerge className="h-3 w-3" />
                        Merge to Main
                      </button>
                    )}

                    {task.column === "merged" && (
                      <div className="mt-2 flex items-center gap-1 font-mono text-[10px] text-emerald-400">
                        <CheckCircle2 className="h-3 w-3" /> Merged into main
                      </div>
                    )}
                  </motion.div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Selected task diff & log inspector drawer */}
      {selectedTask && (
        <div className="shrink-0 border-t border-white/10 bg-[#111113] p-3">
          <div className="flex items-center justify-between gap-2 pb-2">
            <div className="flex items-center gap-2 min-w-0">
              <Terminal className="h-3.5 w-3.5 text-sky-400 shrink-0" />
              <span className="truncate text-[12px] font-semibold text-zinc-100">
                {selectedTask.title}
              </span>
              <span className="font-mono text-[10px] text-zinc-400">
                ({selectedTask.branch})
              </span>
            </div>
            <div className="flex items-center gap-2">
              {selectedTask.column === "review" && (
                <button
                  type="button"
                  onClick={() => mergeTask(selectedTask)}
                  className="inline-flex items-center gap-1 rounded bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-emerald-400 cursor-pointer"
                >
                  <GitMerge className="h-3 w-3" />
                  Merge to Main
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  setKanbanState((prev) => (prev ? { ...prev, selectedTaskId: null } : prev))
                }
                aria-label="Close task inspector"
                className="rounded p-1 text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="grid gap-2.5 md:grid-cols-2">
            <div className="rounded border border-white/8 bg-[#09090B] p-2.5 font-mono text-[10.5px] leading-5 max-h-32 overflow-y-auto gyra-scroll">
              {selectedTask.logs.map((line, idx) => (
                <div key={idx} className="text-zinc-300">
                  {line}
                </div>
              ))}
            </div>
            <div className="rounded border border-white/8 bg-[#09090B] p-2.5 space-y-1.5 max-h-32 overflow-y-auto gyra-scroll">
              {selectedTask.diffSummary.map((d) => (
                <div key={d.file} className="font-mono text-[10.5px]">
                  <div className="flex items-center justify-between">
                    <span className="text-zinc-200">{d.file}</span>
                    <span className="tabular-nums">
                      <span className="text-emerald-400">+{d.add}</span>{" "}
                      <span className="text-rose-400">-{d.del}</span>
                    </span>
                  </div>
                  <div className="text-zinc-500 truncate">{d.snippet}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
