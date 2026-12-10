"use client";

import { useState } from "react";
import { ArrowRight, Check, ChevronLeft, ChevronRight, X } from "lucide-react";
import type { ActiveQuestionFlow } from "../data/prototypeEngine";

/**
 * Ephemeral Paginated Q&A Suggestion Dock (elevated from Gyra's former coding workspace).
 * Docks cleanly onto the top edge of the prompt composer so beginners don't have to write
 * long prompts and experienced devs can override with custom rules in one click.
 */
export function QuestionSuggestionDock({
  flow,
  dark,
  onAnswer,
  onChangePage,
  onDismiss,
}: {
  flow: ActiveQuestionFlow;
  dark: boolean;
  onAnswer: (answerText: string) => void;
  onChangePage: (nextIndex: number) => void;
  onDismiss: () => void;
}) {
  const [customDraft, setCustomDraft] = useState("");

  const total = flow.questions.length;
  const idx = Math.min(flow.currentIndex, Math.max(0, total - 1));
  const current = flow.questions[idx];
  if (!current) return null;

  const existingAnswer = flow.answers[current.id];

  const handleChoose = (answerText: string) => {
    setCustomDraft("");
    onAnswer(answerText);
  };

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = customDraft.trim();
    if (!cleaned) return;
    handleChoose(cleaned);
  };

  const shellClass = dark
    ? "border-white/[0.13] bg-[#151821] text-[#F8FAFC]"
    : "border-[#D8D3C9] bg-[#F7F6F2] text-[#0C0E12]";
  const borderClass = dark ? "border-white/[0.09]" : "border-[#DFDBD2]";
  const muted = dark ? "text-[#B0B8C9]" : "text-[#424956]";

  return (
    <div
      role="region"
      aria-label="Clarifying questions from Gyra"
      className={`overflow-hidden rounded-2xl border shadow-xs ${shellClass}`}
    >
      {/* Header: Pagination + Question */}
      <div className={`flex items-start justify-between gap-2 border-b px-3.5 py-2.5 ${borderClass}`}>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            {total > 1 && (
              <span className={`shrink-0 font-mono text-[10.5px] font-semibold tabular-nums ${muted}`}>
                {idx + 1} / {total}
              </span>
            )}
            <span className="text-[12.5px] font-semibold leading-snug">{current.question}</span>
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {total > 1 && (
            <div className="mr-1 flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => onChangePage(Math.max(0, idx - 1))}
                disabled={idx === 0}
                aria-label="Previous question"
                className={`rounded-md p-1 disabled:opacity-30 cursor-pointer ${
                  dark ? "hover:bg-white/[0.08]" : "hover:bg-black/[0.06]"
                }`}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onChangePage(Math.min(total - 1, idx + 1))}
                disabled={idx >= total - 1}
                aria-label="Next question"
                className={`rounded-md p-1 disabled:opacity-30 cursor-pointer ${
                  dark ? "hover:bg-white/[0.08]" : "hover:bg-black/[0.06]"
                }`}
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss question suggestions"
            title="Dismiss suggestions"
            className={`rounded-md p-1 cursor-pointer ${muted} hover:text-current ${
              dark ? "hover:bg-white/[0.08]" : "hover:bg-black/[0.06]"
            }`}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Options */}
      <div className="p-2 space-y-1.5">
        {current.options.map((opt, optIdx) => {
          const isPicked = existingAnswer === opt.label;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => handleChoose(opt.label)}
              className={`group flex w-full items-center justify-between gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors cursor-pointer ${
                isPicked
                  ? dark
                    ? "border-sky-400/55 bg-sky-500/15 text-white"
                    : "border-[#134A6B]/55 bg-sky-50 text-[#0C0E12]"
                  : dark
                    ? "border-white/[0.09] bg-[#0F1219] text-[#F1F5F9] hover:border-white/25 hover:bg-[#191E2A]"
                    : "border-[#DFDBD2] bg-white text-[#0C0E12] hover:border-[#ABA599] hover:bg-[#FAF9F7]"
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <span
                  className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border font-mono text-[10px] font-semibold ${
                    dark
                      ? "border-white/18 bg-white/[0.06] text-[#CBD5E1]"
                      : "border-black/18 bg-black/[0.04] text-[#333A46]"
                  }`}
                >
                  {isPicked ? (
                    <Check className={`h-2.5 w-2.5 ${dark ? "text-sky-300" : "text-[#134A6B]"}`} strokeWidth={2.5} />
                  ) : (
                    optIdx + 1
                  )}
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] font-semibold leading-snug">
                    <span>{opt.label}</span>
                    {opt.recommended && (
                      <span
                        className={`font-mono text-[10px] font-semibold ${
                          dark ? "text-sky-300" : "text-[#0F5278]"
                        }`}
                      >
                        · Recommended
                      </span>
                    )}
                  </div>
                  {opt.description && (
                    <div className={`mt-0.5 text-[11px] leading-snug ${muted}`}>
                      {opt.description}
                    </div>
                  )}
                </div>
              </div>
              <ChevronRight className={`h-3.5 w-3.5 shrink-0 ${muted} opacity-70 group-hover:opacity-100`} />
            </button>
          );
        })}

        {/* Inline Custom Answer Input */}
        <form
          onSubmit={handleCustomSubmit}
          className={`flex items-center gap-2 rounded-xl border px-2.5 py-1.5 transition-colors ${
            dark
              ? "border-white/[0.11] bg-[#0C0F15] focus-within:border-white/28"
              : "border-[#D3CEC3] bg-white focus-within:border-[#134A6B]/55"
          }`}
        >
          <input
            type="text"
            value={customDraft}
            onChange={(e) => setCustomDraft(e.target.value)}
            placeholder={current.customPlaceholder ?? "Not listed? Type your own preference…"}
            aria-label="Custom preference answer"
            className={`flex-1 bg-transparent text-[12px] outline-none ${
              dark
                ? "text-[#F8FAFC] placeholder:text-[#8E98AB]"
                : "text-[#0C0E12] placeholder:text-[#586070]"
            }`}
          />
          <button
            type="submit"
            disabled={!customDraft.trim()}
            aria-label="Submit custom answer"
            className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg disabled:opacity-35 cursor-pointer transition-colors ${
              dark
                ? "bg-white/14 text-white hover:bg-white hover:text-zinc-950"
                : "bg-[#14171F] text-white hover:bg-[#134A6B]"
            }`}
          >
            <ArrowRight className="h-3 w-3" />
          </button>
        </form>
      </div>
    </div>
  );
}
