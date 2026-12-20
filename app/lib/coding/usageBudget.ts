export interface TaskBudgetLimits {
  /** Optional hard total-token ceiling (input + output). Undefined = advisory only. */
  maxTokens?: number;
  /** Optional hard USD spend ceiling for this task. Undefined = advisory only. */
  maxCostUsd?: number;
  /** Hard agent reasoning/tool step cap (default 120, configurable). */
  maxSteps?: number;
}

export interface ModelUsageEntry {
  model: string;
  provider: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  source: "reported" | "estimated";
  estimatedCostUsd: number;
  calls: number;
}

export interface TaskUsageSnapshot {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  /** "reported" when 100% came from provider API usage; "mixed" or "estimated" otherwise */
  source: "reported" | "mixed" | "estimated";
  estimatedCostUsd: number;
  toolCalls: number;
  stepsUsed: number;
  budget: TaskBudgetLimits;
  budgetExhausted: boolean;
  budgetReason: string | null;
  byModel: ModelUsageEntry[];
}

interface ModelRatePerMillion {
  inputUsd: number;
  outputUsd: number;
}

/**
 * Published per-1M-token USD reference rates used strictly for cost estimation.
 * Free routes (`:free` / Vinsin Cloud managed / local Ollama) explicitly price at $0.00.
 */
function lookupModelRate(modelId: string, providerId: string): ModelRatePerMillion {
  const m = (modelId || "").toLowerCase();
  const p = (providerId || "").toLowerCase();

  if (m.includes(":free") || p === "ollama" || p === "gyra" || p === "gyra-ai") {
    return { inputUsd: 0, outputUsd: 0 };
  }
  if (m.includes("claude-opus")) return { inputUsd: 15, outputUsd: 75 };
  if (m.includes("claude-sonnet") || m.includes("claude-3-7") || m.includes("claude-3.5-sonnet")) {
    return { inputUsd: 3, outputUsd: 15 };
  }
  if (m.includes("claude-haiku")) return { inputUsd: 0.8, outputUsd: 4 };
  if (m.includes("gpt-4.1-mini") || m.includes("gpt-4o-mini") || m.includes("o4-mini")) {
    return { inputUsd: 0.4, outputUsd: 1.6 };
  }
  if (m.includes("gpt-4.1") || m.includes("gpt-4o") || m.includes("o3")) {
    return { inputUsd: 2.5, outputUsd: 10 };
  }
  if (m.includes("gemini-2.5-pro")) return { inputUsd: 1.25, outputUsd: 10 };
  if (m.includes("gemini-2.5-flash") || m.includes("gemini-2.0-flash")) {
    return { inputUsd: 0.15, outputUsd: 0.6 };
  }
  if (m.includes("deepseek-reasoner") || m.includes("deepseek-r1")) {
    return { inputUsd: 0.55, outputUsd: 2.19 };
  }
  if (m.includes("deepseek")) return { inputUsd: 0.27, outputUsd: 1.1 };
  if (m.includes("grok-3-mini")) return { inputUsd: 0.3, outputUsd: 0.5 };
  if (m.includes("grok")) return { inputUsd: 3, outputUsd: 15 };
  if (m.includes("llama-3.3-70b") || m.includes("qwen")) {
    return { inputUsd: 0.59, outputUsd: 0.79 };
  }
  if (m.includes("codestral") || m.includes("mistral")) {
    return { inputUsd: 0.3, outputUsd: 0.9 };
  }
  // Conservative generic BYOK fallback
  return { inputUsd: 1.0, outputUsd: 3.0 };
}

export function estimateUsdForTokens(
  modelId: string,
  providerId: string,
  promptTokens: number,
  completionTokens: number,
): number {
  const rate = lookupModelRate(modelId, providerId);
  const usd =
    (Math.max(0, promptTokens) / 1_000_000) * rate.inputUsd +
    (Math.max(0, completionTokens) / 1_000_000) * rate.outputUsd;
  return Math.round(usd * 100_000) / 100_000;
}

export function parseBudgetHeaderOrBody(input?: {
  maxTokens?: unknown;
  maxCostUsd?: unknown;
  maxSteps?: unknown;
}): TaskBudgetLimits {
  const toPosNum = (v: unknown): number | undefined => {
    const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
    return Number.isFinite(n) && n > 0 ? n : undefined;
  };
  const maxTokens = toPosNum(input?.maxTokens);
  const maxCostUsd = toPosNum(input?.maxCostUsd);
  const rawSteps = toPosNum(input?.maxSteps);
  const maxSteps = rawSteps ? Math.min(200, Math.max(4, Math.floor(rawSteps))) : 120;
  return {
    ...(maxTokens ? { maxTokens: Math.floor(maxTokens) } : {}),
    ...(maxCostUsd ? { maxCostUsd } : {}),
    maxSteps,
  };
}

/**
 * Per-task usage & hard budget tracker.
 * Clearly distinguishes provider-reported token counts from fallback estimates,
 * aggregates sub-agent usage into the parent budget, and halts cleanly on exhaustion.
 */
export class TaskUsageBudgetTracker {
  private promptTokens = 0;
  private completionTokens = 0;
  private reportedCount = 0;
  private estimatedCount = 0;
  private estimatedCostUsd = 0;
  private toolCalls = 0;
  private stepsUsed = 0;
  private budgetExhausted = false;
  private budgetReason: string | null = null;
  private readonly byModel = new Map<string, ModelUsageEntry>();
  readonly limits: TaskBudgetLimits;

  constructor(limits?: TaskBudgetLimits) {
    this.limits = {
      maxTokens: limits?.maxTokens,
      maxCostUsd: limits?.maxCostUsd,
      maxSteps: limits?.maxSteps ?? 120,
    };
  }

  recordModelStep(entry: {
    model: string;
    provider: string;
    promptTokens?: number | null;
    completionTokens?: number | null;
    fallbackInputChars?: number;
    fallbackOutputChars?: number;
  }): TaskUsageSnapshot {
    this.stepsUsed += 1;
    const hasReported =
      typeof entry.promptTokens === "number" &&
      Number.isFinite(entry.promptTokens) &&
      entry.promptTokens >= 0 &&
      typeof entry.completionTokens === "number" &&
      Number.isFinite(entry.completionTokens) &&
      entry.completionTokens >= 0 &&
      entry.promptTokens + entry.completionTokens > 0;

    const pTok = hasReported
      ? Math.round(entry.promptTokens as number)
      : Math.ceil(Math.max(0, entry.fallbackInputChars ?? 0) / 3.8);
    const cTok = hasReported
      ? Math.round(entry.completionTokens as number)
      : Math.ceil(Math.max(0, entry.fallbackOutputChars ?? 0) / 3.8);
    const source: "reported" | "estimated" = hasReported ? "reported" : "estimated";

    if (hasReported) this.reportedCount += 1;
    else this.estimatedCount += 1;

    const stepCost = estimateUsdForTokens(entry.model, entry.provider, pTok, cTok);
    this.promptTokens += pTok;
    this.completionTokens += cTok;
    this.estimatedCostUsd = Math.round((this.estimatedCostUsd + stepCost) * 100_000) / 100_000;

    const key = `${entry.provider}::${entry.model}`;
    const prev = this.byModel.get(key);
    if (prev) {
      prev.promptTokens += pTok;
      prev.completionTokens += cTok;
      prev.totalTokens += pTok + cTok;
      prev.estimatedCostUsd = Math.round((prev.estimatedCostUsd + stepCost) * 100_000) / 100_000;
      prev.calls += 1;
      if (prev.source !== source) prev.source = "estimated";
    } else {
      this.byModel.set(key, {
        model: entry.model,
        provider: entry.provider,
        promptTokens: pTok,
        completionTokens: cTok,
        totalTokens: pTok + cTok,
        source,
        estimatedCostUsd: stepCost,
        calls: 1,
      });
    }

    this.evaluateBudget();
    return this.snapshot();
  }

  recordToolCall(): void {
    this.toolCalls += 1;
  }

  mergeChildUsage(child: {
    model: string;
    provider: string;
    promptTokens: number;
    completionTokens: number;
    source: "reported" | "estimated";
    toolCalls?: number;
  }): TaskUsageSnapshot {
    if (child.toolCalls) this.toolCalls += child.toolCalls;
    return this.recordModelStep({
      model: child.model,
      provider: child.provider,
      promptTokens: child.source === "reported" ? child.promptTokens : undefined,
      completionTokens: child.source === "reported" ? child.completionTokens : undefined,
      fallbackInputChars: child.source === "estimated" ? child.promptTokens * 3.8 : 0,
      fallbackOutputChars: child.source === "estimated" ? child.completionTokens * 3.8 : 0,
    });
  }

  private evaluateBudget(): void {
    if (this.budgetExhausted) return;
    const total = this.promptTokens + this.completionTokens;
    if (this.limits.maxTokens && total >= this.limits.maxTokens) {
      this.budgetExhausted = true;
      this.budgetReason = `Task token budget reached (${total.toLocaleString()} / ${this.limits.maxTokens.toLocaleString()} tokens).`;
      return;
    }
    if (this.limits.maxCostUsd && this.estimatedCostUsd >= this.limits.maxCostUsd) {
      this.budgetExhausted = true;
      this.budgetReason = `Task cost budget reached ($${this.estimatedCostUsd.toFixed(4)} / $${this.limits.maxCostUsd.toFixed(2)}).`;
      return;
    }
    if (this.limits.maxSteps && this.stepsUsed >= this.limits.maxSteps) {
      this.budgetExhausted = true;
      this.budgetReason = `Task step limit reached (${this.stepsUsed} / ${this.limits.maxSteps} steps).`;
    }
  }

  checkBudget(): { exceeded: boolean; reason: string | null } {
    this.evaluateBudget();
    return { exceeded: this.budgetExhausted, reason: this.budgetReason };
  }

  snapshot(): TaskUsageSnapshot {
    const source: TaskUsageSnapshot["source"] =
      this.reportedCount > 0 && this.estimatedCount === 0
        ? "reported"
        : this.reportedCount > 0 && this.estimatedCount > 0
          ? "mixed"
          : "estimated";
    return {
      promptTokens: this.promptTokens,
      completionTokens: this.completionTokens,
      totalTokens: this.promptTokens + this.completionTokens,
      source,
      estimatedCostUsd: this.estimatedCostUsd,
      toolCalls: this.toolCalls,
      stepsUsed: this.stepsUsed,
      budget: this.limits,
      budgetExhausted: this.budgetExhausted,
      budgetReason: this.budgetReason,
      byModel: Array.from(this.byModel.values()),
    };
  }
}
