"use client";

import { useEffect, useRef } from "react";
import { ArrowRight, Check, ChevronLeft, ChevronRight, X } from "lucide-react";
import {
  formatQuestionAnswerValue,
  type ActiveQuestionFlow,
} from "../data/prototypeEngine";

/**
 * Slim, hairline-divided Q&A clarification panel docked seamlessly above the prompt box.
 * Supports 1-8 dynamic questions, single-select or multi-select, open-ended custom inputs,
 * visible persistent selection marks across pages, and full reload/offline recovery.
 */
export function QuestionSuggestionDock({
  flow,
  dark,
  onUpdateFlow,
  onSubmitFlow,
  onDismiss,
}: {
  flow: ActiveQuestionFlow;
  dark: boolean;
  onUpdateFlow: (nextFlow: ActiveQuestionFlow) => void;
  onSubmitFlow: (finalFlow: ActiveQuestionFlow) => void;
  onDismiss: () => void;
}) {
  const autoAdvanceTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (autoAdvanceTimerRef.current !== null) {
        window.clearTimeout(autoAdvanceTimerRef.current);
      }
    };
  }, []);

  const total = flow.questions.length;
  const idx = Math.min(flow.currentIndex, Math.max(0, total - 1));
  const current = flow.questions[idx];
  if (!current) return null;

  const currentAnswer = flow.answers[current.id];
  const selectedSet = new Set<string>(
    Array.isArray(currentAnswer)
      ? currentAnswer
      : typeof currentAnswer === "string" && currentAnswer.trim()
        ? [currentAnswer]
        : [],
  );
  const customDraft = flow.customDrafts?.[current.id] ?? "";
  const isMulti = Boolean(current.multiSelect);
  const allowCustom = current.allowCustom !== false || current.options.length === 0;

  const answeredCount = flow.questions.filter((q) => {
    const ans = formatQuestionAnswerValue(flow.answers[q.id]);
    const cust = (flow.customDrafts?.[q.id] ?? "").trim();
    return Boolean(ans || cust);
  }).length;
  const progressPct = total > 0 ? Math.round((answeredCount / total) * 100) : 0;

  const goToPage = (nextIdx: number) => {
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
    const clamped = Math.max(0, Math.min(total - 1, nextIdx));
    onUpdateFlow({ ...flow, currentIndex: clamped });
  };

  const handleToggleOption = (label: string) => {
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }

    if (isMulti) {
      const nextList = selectedSet.has(label)
        ? Array.from(selectedSet).filter((item) => item !== label)
        : [...Array.from(selectedSet), label];
      onUpdateFlow({
        ...flow,
        answers: { ...flow.answers, [current.id]: nextList },
      });
      return;
    }

    // Single-select: visibly mark the selected row right away (clicking again toggles off)
    const alreadyPicked = selectedSet.has(label);
    const nextAnswers: Record<string, string | string[]> = { ...flow.answers };
    if (alreadyPicked) {
      delete nextAnswers[current.id];
      onUpdateFlow({ ...flow, answers: nextAnswers });
      return;
    }

    nextAnswers[current.id] = label;
    const updated: ActiveQuestionFlow = { ...flow, answers: nextAnswers };
    onUpdateFlow(updated);

    // Smoothly advance to the next unanswered question after a short visual confirmation
    if (idx < total - 1) {
      autoAdvanceTimerRef.current = window.setTimeout(() => {
        autoAdvanceTimerRef.current = null;
        onUpdateFlow({ ...updated, currentIndex: idx + 1 });
      }, 240);
    }
  };

  const handleCustomChange = (value: string) => {
    onUpdateFlow({
      ...flow,
      customDrafts: {
        ...(flow.customDrafts ?? {}),
        [current.id]: value,
      },
    });
  };

  const handleFooterAction = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
    const cleanedCustom = customDraft.trim();
    const nextAnswers: Record<string, string | string[]> = { ...flow.answers };
    if (cleanedCustom && !isMulti && selectedSet.size === 0) {
      nextAnswers[current.id] = cleanedCustom;
    }
    const nextFlow: ActiveQuestionFlow = {
      ...flow,
      answers: nextAnswers,
      customDrafts: {
        ...(flow.customDrafts ?? {}),
        [current.id]: cleanedCustom,
      },
    };

    if (idx < total - 1) {
      onUpdateFlow({ ...nextFlow, currentIndex: idx + 1 });
      return;
    }

    // Final step: require at least one selection or custom text across the flow
    const hasAny = nextFlow.questions.some((q) => {
      const a = formatQuestionAnswerValue(nextFlow.answers[q.id]);
      const c = (nextFlow.customDrafts?.[q.id] ?? "").trim();
      return Boolean(a || c);
    });
    if (!hasAny) return;
    onSubmitFlow(nextFlow);
  };

  const isLast = idx >= total - 1;
  const currentHasValue = selectedSet.size > 0 || customDraft.trim().length > 0;
  const canSubmitFinal = answeredCount > 0 || customDraft.trim().length > 0;

  const shellClass = dark
    ? "border-white/[0.09] bg-[#111216] text-[#ECEEF2]"
    : "border-[#D7D2C8] bg-[#F7F6F2] text-[#111317]";
  const hairline = dark ? "border-white/[0.065]" : "border-[#E3DFD6]";
  const dividerClass = dark ? "divide-white/[0.06]" : "divide-[#E6E2DA]";
  const muted = dark ? "text-[#8E95A5]" : "text-[#5C6472]";

  return (
    <div
      role="region"
      aria-label="Clarifying questions"
      data-testid="question-suggestion-dock"
      className={`overflow-hidden rounded-xl border ${shellClass}`}
    >
      {/* Subtle 2px completion progress bar for multi-question flows */}
      {total > 1 && (
        <div className={`h-[2px] w-full ${dark ? "bg-white/[0.05]" : "bg-black/[0.06]"}`}>
          <div
            className={`h-full transition-all duration-200 ${
              dark ? "bg-zinc-200/75" : "bg-zinc-800/75"
            }`}
            style={{ width: `${Math.max(8, progressPct)}%` }}
          />
        </div>
      )}

      {/* Slim Single-Row Header */}
      <div className={`flex items-center justify-between gap-2 border-b px-3 py-2 ${hairline}`}>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            {total > 1 && (
              <span
                className={`shrink-0 rounded-full border px-1.5 py-[1px] font-mono text-[10px] font-medium tabular-nums ${
                  dark
                    ? "border-white/[0.09] bg-white/[0.04] text-[#B6BCCB]"
                    : "border-black/[0.09] bg-black/[0.04] text-[#3F4652]"
                }`}
              >
                {idx + 1}/{total}
              </span>
            )}
            <span className="truncate text-[12px] sm:text-[12.5px] font-medium leading-snug">
              {current.question}
            </span>
          </div>
          {(current.hint || isMulti) && (
            <div className={`mt-0.5 text-[10.5px] leading-tight ${muted}`}>
              {current.hint || "Select one or more options"}
            </div>
          )}
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {total > 1 && (
            <>
              <button
                type="button"
                onClick={() => goToPage(idx - 1)}
                disabled={idx === 0}
                aria-label="Previous question"
                className={`flex h-6 w-6 items-center justify-center rounded-full disabled:opacity-30 cursor-pointer transition-colors ${
                  dark ? "hover:bg-white/[0.08]" : "hover:bg-black/[0.06]"
                }`}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => goToPage(idx + 1)}
                disabled={idx >= total - 1}
                aria-label="Next question"
                className={`flex h-6 w-6 items-center justify-center rounded-full disabled:opacity-30 cursor-pointer transition-colors ${
                  dark ? "hover:bg-white/[0.08]" : "hover:bg-black/[0.06]"
                }`}
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close clarification panel"
            title="Close"
            className={`flex h-6 w-6 items-center justify-center rounded-full cursor-pointer transition-colors ${muted} hover:text-current ${
              dark ? "hover:bg-white/[0.08]" : "hover:bg-black/[0.06]"
            }`}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Slim Hairline-Divided Option Rows (Zero Nested Cards) */}
      {current.options.length > 0 && (
        <div
          role={isMulti ? "group" : "radiogroup"}
          aria-label={current.question}
          className={`max-h-[210px] overflow-y-auto divide-y ${dividerClass}`}
        >
          {current.options.map((opt) => {
            const isPicked = selectedSet.has(opt.label);
            return (
              <button
                key={opt.id}
                type="button"
                role={isMulti ? "checkbox" : "radio"}
                aria-checked={isPicked}
                data-testid="question-option-row"
                data-selected={isPicked ? "true" : "false"}
                onClick={() => handleToggleOption(opt.label)}
                className={`group flex w-full items-start gap-2.5 px-3 py-2 text-left transition-colors cursor-pointer touch-manipulation ${
                  isPicked
                    ? dark
                      ? "bg-white/[0.06] text-white"
                      : "bg-black/[0.045] text-[#0C0E12]"
                    : dark
                      ? "text-[#D4D8E2] hover:bg-white/[0.03] hover:text-white"
                      : "text-[#262B35] hover:bg-black/[0.025] hover:text-[#0C0E12]"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`mt-[2px] flex h-3.5 w-3.5 shrink-0 items-center justify-center border transition-colors ${
                    isMulti ? "rounded-[4px]" : "rounded-full"
                  } ${
                    isPicked
                      ? dark
                        ? "border-zinc-100 bg-zinc-100 text-zinc-950"
                        : "border-zinc-900 bg-zinc-900 text-white"
                      : dark
                        ? "border-white/25 bg-transparent group-hover:border-white/45"
                        : "border-black/25 bg-transparent group-hover:border-black/45"
                  }`}
                >
                  {isPicked && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-[12px] sm:text-[12.5px] font-medium leading-snug">
                    <span>{opt.label}</span>
                    {opt.recommended && (
                      <span
                        className={`rounded-full px-1.5 py-[0.5px] text-[9.5px] font-medium ${
                          dark
                            ? "bg-white/[0.08] text-[#C8CDD8]"
                            : "bg-black/[0.06] text-[#3F4652]"
                        }`}
                      >
                        Default
                      </span>
                    )}
                  </div>
                  {opt.description && (
                    <div className={`mt-0.5 text-[11px] leading-snug ${muted}`}>
                      {opt.description}
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Slim Integrated Custom Input + Pill Action Footer */}
      <form
        onSubmit={handleFooterAction}
        className={`flex items-center gap-2 border-t px-2.5 py-1.5 ${hairline} ${
          dark ? "bg-[#0C0D10]" : "bg-white/75"
        }`}
      >
        {allowCustom ? (
          <input
            type="text"
            value={customDraft}
            onChange={(e) => handleCustomChange(e.target.value)}
            placeholder={
              current.customPlaceholder ??
              (current.options.length === 0 ? "Type your answer…" : "Other (optional)…")
            }
            aria-label="Custom answer"
            data-testid="question-custom-input"
            className={`min-w-0 flex-1 bg-transparent px-1 py-0.5 text-[12px] outline-none ${
              dark
                ? "text-[#F3F4F6] placeholder:text-[#6E7585]"
                : "text-[#111317] placeholder:text-[#6B7280]"
            }`}
          />
        ) : (
          <div className={`flex-1 px-1 text-[11px] ${muted}`}>
            {total > 1 ? `${answeredCount} of ${total} answered` : isMulti ? `${selectedSet.size} selected` : ""}
          </div>
        )}

        <button
          type="submit"
          data-testid="question-submit-btn"
          disabled={isLast ? !canSubmitFinal : !currentHasValue}
          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-35 ${
            dark
              ? "bg-zinc-100 text-zinc-950 hover:bg-white"
              : "bg-zinc-900 text-white hover:bg-zinc-800"
          }`}
        >
          <span>
            {isLast
              ? total > 1 && answeredCount > 0
                ? `${flow.submitLabel || "Continue"} (${answeredCount}/${total})`
                : flow.submitLabel || "Continue"
              : "Next"}
          </span>
          <ArrowRight className="h-3 w-3" />
        </button>
      </form>
    </div>
  );
}
