"use client";

import { useState } from "react";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Edit3,
  FileText,
  Loader2,
  Plus,
} from "lucide-react";
import type { PlanCardBlock } from "@/src/lib/demoTypes";
import { useCodingStore } from "@/src/lib/workspaceStore";

/**
 * Antigravity-style compact Implementation Plan artifact.
 * Replaces bulky Replit-style execution cards with a quiet, expandable plan
 * artifact featuring inline task editing and a clean Proceed approval control.
 */
export function PlanCard({
  messageId,
  block,
}: {
  messageId: string;
  block: PlanCardBlock;
}) {
  const updateBlock = useCodingStore((s) => s.updateBlock);
  const orchestrator = useCodingStore((s) => s.orchestrator);

  const [expanded, setExpanded] = useState(block.gateStatus === "waiting");
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [newTaskText, setNewTaskText] = useState("");
  const [addingTask, setAddingTask] = useState(false);

  const enabledCount = block.tasks.filter((t) => t.enabled).length;
  const doneCount = block.tasks.filter((t) => t.status === "done").length;
  const canEdit = block.gateStatus === "waiting";
  const isOpen = canEdit ? expanded : expanded;

  const toggleTask = (taskId: string) => {
    if (!canEdit) return;
    updateBlock<PlanCardBlock>(messageId, block.id, (prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === taskId ? { ...t, enabled: !t.enabled } : t,
      ),
    }));
  };

  const commitEdit = (taskId: string) => {
    const trimmed = editDraft.trim();
    if (trimmed) {
      updateBlock<PlanCardBlock>(messageId, block.id, (prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === taskId ? { ...t, title: trimmed } : t,
        ),
      }));
    }
    setEditingTaskId(null);
  };

  const addCustomTask = () => {
    const trimmed = newTaskText.trim();
    if (!trimmed) return;
    updateBlock<PlanCardBlock>(messageId, block.id, (prev) => ({
      ...prev,
      tasks: [
        ...prev.tasks,
        {
          id: `custom-${Date.now()}`,
          title: trimmed,
          detail: "Custom step",
          enabled: true,
          status: "pending",
          estimateSec: 4,
        },
      ],
    }));
    setNewTaskText("");
    setAddingTask(false);
  };

  const handleApprove = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!canEdit || enabledCount === 0) return;
    setExpanded(false);
    updateBlock<PlanCardBlock>(messageId, block.id, (prev) => ({
      ...prev,
      gateStatus: "approved",
    }));
    orchestrator.resolveGate(block.gateId, { approved: true, tasks: block.tasks });
  };

  return (
    <div className="rounded-xl border border-white/[0.09] bg-[#121215] overflow-hidden">
      {/* Compact Artifact Header Row */}
      <div className="flex items-center justify-between gap-2 px-3 py-2.5">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
        >
          <FileText className="h-3.5 w-3.5 text-zinc-400 shrink-0" strokeWidth={1.7} />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate text-[13px] font-medium text-zinc-100">
                Implementation Plan
              </span>
              <span className="font-mono text-[10.5px] text-zinc-500 tabular-nums shrink-0">
                {block.gateStatus === "completed"
                  ? `${doneCount}/${enabledCount} done`
                  : `${enabledCount} steps`}
              </span>
            </div>
          </div>
          {isOpen ? (
            <ChevronDown className="h-3.5 w-3.5 text-zinc-500 shrink-0 ml-0.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-zinc-500 shrink-0 ml-0.5" />
          )}
        </button>

        {canEdit ? (
          <button
            type="button"
            onClick={handleApprove}
            disabled={enabledCount === 0}
            className="shrink-0 rounded-lg bg-zinc-100 px-3 py-1 text-[12px] font-medium text-zinc-950 hover:bg-white disabled:opacity-40 transition-colors cursor-pointer"
          >
            Proceed
          </button>
        ) : (
          <span
            className={`shrink-0 font-mono text-[10.5px] ${
              block.gateStatus === "completed" ? "text-emerald-400" : "text-sky-400"
            }`}
          >
            {block.gateStatus === "completed" ? "Completed" : "Building…"}
          </span>
        )}
      </div>

      {/* Expandable Compact Step List */}
      {isOpen && (
        <div className="border-t border-white/[0.06] bg-[#0E0E11] px-3 py-2 space-y-1.5">
          {block.tasks.map((task) => {
            const isEditing = editingTaskId === task.id;
            return (
              <div
                key={task.id}
                className={`group flex items-center gap-2 py-0.5 text-[12.5px] ${
                  task.enabled ? "" : "opacity-45"
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleTask(task.id)}
                  disabled={!canEdit}
                  aria-label={`Toggle ${task.title}`}
                  className="shrink-0 text-zinc-400 hover:text-zinc-100 disabled:cursor-default cursor-pointer"
                >
                  {task.status === "done" ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                  ) : task.status === "running" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
                  ) : task.enabled ? (
                    <span className="flex h-3.5 w-3.5 items-center justify-center rounded-[3px] border border-sky-400/60 bg-sky-500/15 text-sky-300">
                      <Check className="h-2.5 w-2.5" strokeWidth={2.5} />
                    </span>
                  ) : (
                    <Circle className="h-3.5 w-3.5 text-zinc-600" />
                  )}
                </button>

                <div className="min-w-0 flex-1">
                  {isEditing ? (
                    <input
                      type="text"
                      value={editDraft}
                      onChange={(e) => setEditDraft(e.target.value)}
                      onBlur={() => commitEdit(task.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitEdit(task.id);
                        if (e.key === "Escape") setEditingTaskId(null);
                      }}
                      autoFocus
                      className="w-full rounded border border-white/20 bg-[#09090B] px-1.5 py-0.5 text-[12px] text-zinc-100 outline-none"
                    />
                  ) : (
                    <span
                      className={`block truncate ${
                        task.enabled ? "text-zinc-300" : "line-through text-zinc-500"
                      }`}
                    >
                      {task.title}
                    </span>
                  )}
                </div>

                {canEdit && !isEditing && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingTaskId(task.id);
                      setEditDraft(task.title);
                    }}
                    title="Edit step"
                    className="opacity-0 group-hover:opacity-100 text-zinc-500 hover:text-zinc-200 transition-opacity cursor-pointer"
                  >
                    <Edit3 className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          })}

          {canEdit && (
            <div className="pt-1">
              {addingTask ? (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newTaskText}
                    onChange={(e) => setNewTaskText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") addCustomTask();
                      if (e.key === "Escape") setAddingTask(false);
                    }}
                    placeholder="Add step..."
                    autoFocus
                    className="flex-1 rounded border border-white/10 bg-[#09090B] px-2 py-1 text-[11.5px] text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-white/25"
                  />
                  <button
                    type="button"
                    onClick={addCustomTask}
                    className="rounded border border-white/10 bg-white/[0.06] px-2 py-1 text-[11px] text-zinc-200 hover:bg-white/[0.1] cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setAddingTask(true)}
                  className="inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-zinc-300 transition-colors cursor-pointer"
                >
                  <Plus className="h-3 w-3" /> Add step
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
