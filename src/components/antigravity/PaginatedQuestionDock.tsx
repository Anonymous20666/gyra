"use client";

import { useState } from "react";
import { ArrowRight, Check, ChevronLeft, ChevronRight, X } from "lucide-react";
import type { ActiveQuestionFlow } from "@/src/lib/demoTypes";
import { useCodingStore } from "@/src/lib/workspaceStore";

/**
 * Ephemeral, solid matte paginated AI Question / Suggestion Box docked cleanly
 * onto the top edge of the prompt composer.
 *
 * - Appears ONLY when the AI asks clarifying questions or decisions; leaves cleanly
 *   the moment all questions are answered or dismissed (never stagnant).
 * - Zero glassmorphism: crisp solid dark surfaces matching Arena & Antigravity.
 * - Built-in pagination (1 / N) — picking an option advances to the next question.
 * - Built-in inline custom mini prompt input right below the options inside the
 *   same box in case none of the suggestions fit.
 */
export function PaginatedQuestionDock({
  flow,
  onCompleted,
}: {
  flow: ActiveQuestionFlow;
  onCompleted?: (answers: Record<string, string>) => void;
}) {
  const answerCurrentQuestion = useCodingStore((s) => s.answerCurrentQuestion);
  const setQuestionPage = useCodingStore((s) => s.setQuestionPage);
  const dismissQuestionFlow = useCodingStore((s) => s.dismissQuestionFlow);

  const [customDraft, setCustomDraft] = useState("");

  const total = flow.questions.length;
  const idx = Math.min(flow.currentIndex, Math.max(0, total - 1));
  const current = flow.questions[idx];
  if (!current) return null;

  const existingAnswer = flow.answers[current.id];

  const handleChoose = (answerText: string) => {
    setCustomDraft("");
    const result = answerCurrentQuestion(answerText);
    if (result.finished && onCompleted) {
      onCompleted(result.answers);
    }
  };

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = customDraft.trim();
    if (!cleaned) return;
    handleChoose(cleaned);
  };

  return (
    <div className="overflow-hidden rounded-t-2xl border border-b-0 border-white/10 bg-[#18181A]">
      {/* Header: Question text + pagination controls + dismiss */}
      <div className="flex items-start justify-between gap-2 border-b border-white/[0.07] px-3.5 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            {total > 1 && (
              <span className="shrink-0 font-mono text-[10.5px] text-zinc-400 tabular-nums">
                {idx + 1} / {total}
              </span>
            )}
            <span className="text-[13px] font-medium text-zinc-100 leading-snug">
              {current.question}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {total > 1 && (
            <div className="mr-1 flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => setQuestionPage(idx - 1)}
                disabled={idx === 0}
                aria-label="Previous question"
                className="rounded p-1 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100 disabled:opacity-30 cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setQuestionPage(idx + 1)}
                disabled={idx >= total - 1}
                aria-label="Next question"
                className="rounded p-1 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100 disabled:opacity-30 cursor-pointer"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={dismissQuestionFlow}
            title="Dismiss suggestions"
            aria-label="Dismiss suggestions"
            className="rounded p-1 text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Solid matte selectable options */}
      <div className="p-2 space-y-1.5">
        {current.options.map((opt, optIdx) => {
          const isPicked = existingAnswer === opt.label;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => handleChoose(opt.label)}
              className={`group flex w-full items-center justify-between gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors cursor-pointer ${
                isPicked
                  ? "border-sky-400/50 bg-[#1D232C] text-zinc-50"
                  : "border-white/[0.07] bg-[#121214] text-zinc-200 hover:border-white/18 hover:bg-[#1E1E22]"
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border border-white/12 bg-[#1A1A1D] font-mono text-[10px] text-zinc-400 group-hover:text-zinc-200">
                  {isPicked ? (
                    <Check className="h-2.5 w-2.5 text-sky-400" strokeWidth={2.5} />
                  ) : (
                    optIdx + 1
                  )}
                </span>
                <div className="min-w-0">
                  <div className="text-[12.5px] font-medium leading-snug">
                    {opt.label}
                  </div>
                  {opt.description && (
                    <div className="mt-0.5 text-[11px] text-zinc-500 leading-snug">
                      {opt.description}
                    </div>
                  )}
                </div>
              </div>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-600 group-hover:text-zinc-300" />
            </button>
          );
        })}

        {/* Inline custom mini prompt box inside the same suggestion dock */}
        <form
          onSubmit={handleCustomSubmit}
          className="flex items-center gap-2 rounded-lg border border-white/[0.08] bg-[#111113] px-2.5 py-1.5 focus-within:border-white/22 transition-colors"
        >
          <input
            type="text"
            value={customDraft}
            onChange={(e) => setCustomDraft(e.target.value)}
            placeholder={
              current.customPlaceholder ??
              "Not listed? Type your own preference or add details…"
            }
            className="flex-1 bg-transparent text-[12px] text-zinc-100 placeholder:text-zinc-500 outline-none"
          />
          <button
            type="submit"
            disabled={!customDraft.trim()}
            aria-label="Submit custom preference"
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white/[0.08] text-zinc-200 hover:bg-zinc-100 hover:text-zinc-950 disabled:opacity-30 transition-colors cursor-pointer"
          >
            <ArrowRight className="h-3 w-3" />
          </button>
        </form>
      </div>
    </div>
  );
}
