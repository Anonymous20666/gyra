"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  AtSign,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  FileCode2,
  ListChecks,
  Loader2,
  Slash,
  Sparkles,
  Square,
  Terminal,
  X,
} from "lucide-react";
import type {
  ContextTag,
  DemoMeta,
  LiveChecklistStep,
  ModelTier,
} from "@/src/lib/demoTypes";
import { useCodingStore } from "@/src/lib/workspaceStore";

interface SuggestionChip {
  id: string;
  label: string;
  prompt: string;
  tag: ContextTag;
}

const SLASH_COMMANDS: ContextTag[] = [
  { id: "sl-antislop", kind: "slash", label: "/anti-slop", detail: "Enforce high-craft UI & zero-stubbing audit" },
  { id: "sl-plan", kind: "slash", label: "/plan", detail: "Draft editable full-stack plan before writing code" },
  { id: "sl-arena", kind: "slash", label: "/arena", detail: "Compare two frontier models side-by-side" },
  { id: "sl-qa", kind: "slash", label: "/qa", detail: "Run autonomous headless browser audit & self-heal" },
  { id: "sl-diff", kind: "slash", label: "/diff", detail: "Inspect Last Turn vs Full Branch changes & PR gate" },
  { id: "sl-canvas", kind: "slash", label: "/canvas", detail: "Open visual click-to-edit element inspector" },
  { id: "sl-checkpoint", kind: "slash", label: "/checkpoint", detail: "Time-travel & restore code + Postgres snapshot" },
  { id: "sl-takeover", kind: "slash", label: "/takeover", detail: "Pause AI and edit directly in Code Editor & Shell" },
  { id: "sl-mcp", kind: "slash", label: "/mcp", detail: "Dispatch Linear, Neon Postgres, GitHub & Vercel MCP" },
];

const DEMO_SUGGESTIONS: Record<string, SuggestionChip[]> = {
  demo1: [
    {
      id: "sg-1a",
      label: "Add CSV export to dashboard",
      prompt: "Add a working CSV export action to the Account Health table.",
      tag: { id: "t-dash", kind: "file", label: "@dashboard/page.tsx", detail: "src/app/dashboard/page.tsx" },
    },
    {
      id: "sg-1b",
      label: "Run browser QA audit",
      prompt: "Audit checkout flow, catch errors, and auto-fix",
      tag: { id: "t-qa", kind: "slash", label: "/qa", detail: "Autonomous Browser QA" },
    },
    {
      id: "sg-1c",
      label: "Compare in Arena Dual",
      prompt: "Build an interactive 3D-style pricing calculator & checkout flow",
      tag: { id: "t-arena", kind: "slash", label: "/arena", detail: "Dual Blind Arena" },
    },
  ],
  demo2: [
    {
      id: "sg-2a",
      label: "Add annual billing toggle",
      prompt: "Add an interactive annual discount toggle with savings readout.",
      tag: { id: "t-price", kind: "file", label: "@PricingCalculator3D.tsx", detail: "src/components/PricingCalculator3D.tsx" },
    },
    {
      id: "sg-2b",
      label: "Generate Postgres schema",
      prompt: "Analyze Q4 enterprise signups & generate Postgres schema",
      tag: { id: "t-db", kind: "slash", label: "/plan", detail: "Schema Studio" },
    },
  ],
  demo3: [
    {
      id: "sg-3a",
      label: "Add composite index on org_id",
      prompt: "Add a composite index on (org_id, recorded_at) for Q4 usage queries.",
      tag: { id: "t-sql", kind: "file", label: "@enterprise_billing.sql", detail: "db/migrations/20261203_enterprise_billing.sql" },
    },
    {
      id: "sg-3b",
      label: "Audit checkout flow",
      prompt: "Audit checkout flow, catch errors, and auto-fix",
      tag: { id: "t-qa", kind: "slash", label: "/qa", detail: "Self-Healing Browser QA" },
    },
  ],
  demo4: [
    {
      id: "sg-4a",
      label: "Add empty-coupon unit test",
      prompt: "Add a Vitest regression test for null/empty promo codes in applyCoupon.",
      tag: { id: "t-prc", kind: "file", label: "@pricing.ts", detail: "src/checkout/pricing.ts" },
    },
    {
      id: "sg-4b",
      label: "Launch parallel sub-agents",
      prompt: "Ship OAuth, Stripe Webhooks, and Playwright Tests in parallel",
      tag: { id: "t-par", kind: "slash", label: "/plan", detail: "Multi-Agent Board" },
    },
  ],
  demo5: [
    {
      id: "sg-5a",
      label: "Inspect multi-tenant PR gate",
      prompt: "Migrate users table to multi-tenant orgs & open PR",
      tag: { id: "t-diff", kind: "slash", label: "/diff", detail: "PR Diff & Safety Gate" },
    },
    {
      id: "sg-5b",
      label: "Open visual design canvas",
      prompt: "Launch visual click-to-edit canvas for our cloud landing page",
      tag: { id: "t-can", kind: "slash", label: "/canvas", detail: "Click-to-Edit Canvas" },
    },
  ],
  demo6: [
    {
      id: "sg-6a",
      label: "Add rollback down-migration",
      prompt: "Generate a safe zero-downtime down migration for multi_tenant_orgs.sql.",
      tag: { id: "t-mig", kind: "file", label: "@multi_tenant_orgs.sql", detail: "db/migrations/20261203_multi_tenant_orgs.sql" },
    },
    {
      id: "sg-6b",
      label: "Test visual design canvas",
      prompt: "Launch visual click-to-edit canvas for our cloud landing page",
      tag: { id: "t-can", kind: "slash", label: "/canvas", detail: "Visual Canvas" },
    },
  ],
  demo7: [
    {
      id: "sg-7a",
      label: "Tighten hero & pricing spacing",
      prompt: "Tighten vertical spacing across Navbar, HeroSection, and PricingCard.",
      tag: { id: "t-lp", kind: "file", label: "@LandingPage.tsx", detail: "src/components/LandingPage.tsx" },
    },
    {
      id: "sg-7b",
      label: "Inspect build checkpoints",
      prompt: "Inspect 5-step feature build history & roll back broken refactor",
      tag: { id: "t-cp", kind: "slash", label: "/checkpoint", detail: "Time-Travel Checkpoints" },
    },
  ],
  demo8: [
    {
      id: "sg-8a",
      label: "Open Take Over IDE terminal",
      prompt: "Run pnpm typecheck && pnpm test and diagnose billing failures",
      tag: { id: "t-to", kind: "slash", label: "/takeover", detail: "Devin IDE Mode" },
    },
    {
      id: "sg-8b",
      label: "Add auth guard unit spec",
      prompt: "Add a strict unit test guarding verifySessionToken exports.",
      tag: { id: "t-grd", kind: "file", label: "@guard.ts", detail: "src/auth/guard.ts" },
    },
  ],
  demo9: [
    {
      id: "sg-9a",
      label: "Patch optional chaining bug",
      prompt: "Fix invoice.customer?.email null safety in src/api/billing.ts and re-run tests.",
      tag: { id: "t-bil", kind: "file", label: "@billing.ts", detail: "src/api/billing.ts" },
    },
    {
      id: "sg-9b",
      label: "Triage LIN-402 via MCP",
      prompt: "Triage Linear bug LIN-402, inspect Neon Postgres logs, and deploy fix to Vercel",
      tag: { id: "t-mcp", kind: "slash", label: "/mcp", detail: "MCP + Gen-UI Form" },
    },
  ],
  demo10: [
    {
      id: "sg-10a",
      label: "Add webhook retry backoff",
      prompt: "Add exponential retry backoff and dead-letter logging to Stripe webhook route.",
      tag: { id: "t-wh", kind: "file", label: "@stripe/route.ts", detail: "src/app/api/webhooks/stripe/route.ts" },
    },
    {
      id: "sg-10b",
      label: "Start fullstack SaaS build",
      prompt: "Build a SaaS Revenue & Churn Dashboard",
      tag: { id: "t-pl", kind: "slash", label: "/plan", detail: "Plan-to-Fullstack" },
    },
  ],
};

const MODEL_LABELS: Record<ModelTier, string> = {
  auto: "Auto",
  "gyra-pro": "Vinsin Pro",
  "gyra-max": "Vinsin Max",
  "arena-dual": "Arena Dual",
};

export function AntigravityComposer({
  currentDemo,
  liveSteps,
  onSubmitPrompt,
}: {
  currentDemo: DemoMeta;
  liveSteps?: LiveChecklistStep[];
  onSubmitPrompt: (prompt: string, tags: ContextTag[]) => void;
}) {
  const files = useCodingStore((s) => s.live.files);
  const telemetry = useCodingStore((s) => s.telemetry);
  const modelTier = useCodingStore((s) => s.modelTier);
  const setModelTier = useCodingStore((s) => s.setModelTier);
  const togglePause = useCodingStore((s) => s.togglePause);

  const [draft, setDraft] = useState("");
  const [tags, setTags] = useState<ContextTag[]>([]);
  const [execMode, setExecMode] = useState<"Planning" | "Fast">("Planning");
  const [pickerMode, setPickerMode] = useState<"slash" | "mention" | null>(null);
  const [pickerFilter, setPickerFilter] = useState("");
  const [pickerIdx, setPickerIdx] = useState(0);
  const [stepsOpen, setStepsOpen] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Reset contextual draft tags cleanly when switching demos
  useEffect(() => {
    setTags([]);
    setPickerMode(null);
  }, [currentDemo.id]);

  // Build mention items dynamically from active workspace files + live panes
  const mentionItems = useMemo<ContextTag[]>(() => {
    const fileTags: ContextTag[] = Object.keys(files)
      .sort()
      .map((p) => ({
        id: `file-${p}`,
        kind: "file",
        label: `@${p.split("/").pop() ?? p}`,
        detail: p,
      }));
    const surfaceTags: ContextTag[] = [
      { id: "ctx-term", kind: "context", label: "@terminal", detail: "Active sandbox terminal output" },
      { id: "ctx-diff", kind: "context", label: "@git-diff", detail: "Current branch uncommitted diff" },
    ];
    return [...fileTags, ...surfaceTags];
  }, [files]);

  const pickerItems = useMemo(() => {
    if (!pickerMode) return [];
    const source = pickerMode === "slash" ? SLASH_COMMANDS : mentionItems;
    const q = pickerFilter.trim().toLowerCase();
    if (!q) return source;
    return source.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        (item.detail?.toLowerCase().includes(q) ?? false),
    );
  }, [pickerMode, pickerFilter, mentionItems]);

  const safePickerIdx = Math.min(pickerIdx, Math.max(0, pickerItems.length - 1));

  const addTag = (tag: ContextTag) => {
    setTags((prev) => (prev.some((t) => t.label === tag.label) ? prev : [...prev, tag]));
  };

  const removeTag = (label: string) => {
    setTags((prev) => prev.filter((t) => t.label !== label));
  };

  const selectPickerItem = (item: ContextTag) => {
    addTag(item);
    // Strip the trigger token (/foo or @bar) from the end of draft
    setDraft((prev) => prev.replace(/(?:^|\s)[/@][^\s]*$/, "").trimStart());
    setPickerMode(null);
    setPickerFilter("");
    textareaRef.current?.focus();
  };

  const handleDraftChange = (val: string) => {
    setDraft(val);
    const slashMatch = val.match(/(?:^|\s)\/([^\s]*)$/);
    const mentionMatch = val.match(/(?:^|\s)@([^\s]*)$/);
    if (slashMatch) {
      setPickerMode("slash");
      setPickerFilter(slashMatch[1]);
      setPickerIdx(0);
    } else if (mentionMatch) {
      setPickerMode("mention");
      setPickerFilter(mentionMatch[1]);
      setPickerIdx(0);
    } else if (pickerMode) {
      setPickerMode(null);
      setPickerFilter("");
    }
  };

  const submitCurrent = () => {
    const cleaned = draft.trim();
    if (!cleaned && tags.length === 0) return;
    const finalPrompt = cleaned || tags.map((t) => t.label).join(" ");
    const currentTags = [...tags];
    setDraft("");
    setTags([]);
    setPickerMode(null);
    onSubmitPrompt(finalPrompt, currentTags);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (pickerMode && pickerItems.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setPickerIdx((i) => Math.min(pickerItems.length - 1, i + 1));
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setPickerIdx((i) => Math.max(0, i - 1));
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        selectPickerItem(pickerItems[safePickerIdx]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setPickerMode(null);
        return;
      }
    }

    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submitCurrent();
    }
  };

  const handleSuggestionClick = (chip: SuggestionChip) => {
    // Tags the prompt box directly (Antigravity Remote style) & focuses ready to edit or send
    addTag(chip.tag);
    setDraft(chip.prompt);
    setPickerMode(null);
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  };

  const suggestions = DEMO_SUGGESTIONS[currentDemo.id] ?? DEMO_SUGGESTIONS.demo1;
  const doneSteps = liveSteps?.filter((s) => s.status === "done").length ?? 0;
  const activeStep = liveSteps?.find((s) => s.status === "in_progress");
  const isStreaming = telemetry.state === "streaming";

  const cycleModel = () => {
    const order: ModelTier[] = ["gyra-max", "gyra-pro", "auto", "arena-dual"];
    const next = order[(order.indexOf(modelTier) + 1) % order.length];
    setModelTier(next);
  };

  return (
    <div className="relative shrink-0 bg-[#09090B] px-3 pb-3 pt-1.5">
      {/* Floating / & @ Tag Popover docked cleanly above prompt box */}
      {pickerMode && (
        <div className="mb-1.5 overflow-hidden rounded-xl border border-white/12 bg-[#121216] shadow-[0_18px_48px_rgba(0,0,0,0.8)]">
          <div className="flex items-center justify-between border-b border-white/8 bg-[#0E0E11] px-3 py-1.5 font-mono text-[10px] text-zinc-400">
            <span className="inline-flex items-center gap-1.5">
              {pickerMode === "slash" ? (
                <>
                  <Slash className="h-3 w-3 text-sky-400" />
                  Slash Workflows &amp; Skills
                </>
              ) : (
                <>
                  <AtSign className="h-3 w-3 text-emerald-400" />
                  Tag Files &amp; Workspace Context
                </>
              )}
            </span>
            <span className="text-zinc-500">↑↓ · ↵ tag · ESC</span>
          </div>
          <div className="max-h-48 overflow-y-auto p-1 gyra-scroll">
            {pickerItems.length === 0 ? (
              <div className="px-3 py-3 text-[11.5px] text-zinc-500">
                No matching {pickerMode === "slash" ? "commands" : "context tags"}.
              </div>
            ) : (
              pickerItems.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setPickerIdx(idx)}
                  onClick={() => selectPickerItem(item)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                    idx === safePickerIdx
                      ? "bg-white/[0.08] text-zinc-50"
                      : "text-zinc-300 hover:bg-white/[0.04]"
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {item.kind === "slash" ? (
                      <Sparkles className="h-3 w-3 text-sky-400 shrink-0" />
                    ) : item.kind === "file" ? (
                      <FileCode2 className="h-3 w-3 text-emerald-400 shrink-0" />
                    ) : (
                      <Terminal className="h-3 w-3 text-zinc-400 shrink-0" />
                    )}
                    <span className="font-mono text-[11.5px] font-medium shrink-0">
                      {item.label}
                    </span>
                  </div>
                  <span className="truncate text-[11px] text-zinc-500">
                    {item.detail}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* Docked Collapsible Live Steps Strip (Antigravity Remote Progress Bar) */}
      {liveSteps && liveSteps.length > 0 && (
        <div className="mb-1.5 rounded-xl border border-white/8 bg-[#101013] overflow-hidden">
          <button
            type="button"
            onClick={() => setStepsOpen((v) => !v)}
            className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left hover:bg-white/[0.02] transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2 min-w-0">
              <ListChecks className="h-3.5 w-3.5 text-sky-400 shrink-0" />
              <span className="truncate text-[11.5px] font-medium text-zinc-200">
                {activeStep
                  ? activeStep.title
                  : doneSteps === liveSteps.length
                    ? "All steps completed"
                    : liveSteps[0].title}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="font-mono text-[10px] text-zinc-400 tabular-nums">
                {doneSteps}/{liveSteps.length}
              </span>
              {stepsOpen ? (
                <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />
              ) : (
                <ChevronUp className="h-3.5 w-3.5 text-zinc-500" />
              )}
            </div>
          </button>

          {stepsOpen && (
            <ul className="border-t border-white/[0.06] px-3 py-2 space-y-1.5">
              {liveSteps.map((step) => (
                <li
                  key={step.id}
                  className="flex items-center gap-2 text-[11.5px]"
                >
                  {step.status === "done" ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                  ) : step.status === "in_progress" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400 shrink-0" />
                  ) : (
                    <Circle className="h-3.5 w-3.5 text-zinc-600 shrink-0" />
                  )}
                  <span
                    className={
                      step.status === "done"
                        ? "text-zinc-400"
                        : step.status === "in_progress"
                          ? "text-zinc-100 font-medium"
                          : "text-zinc-500"
                    }
                  >
                    {step.title}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Docked Prompt Box + Attached Suggestions Tray */}
      <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#121215] shadow-[0_10px_32px_rgba(0,0,0,0.45)] focus-within:border-white/22 transition-colors">
        {/* Docked Contextual Suggestions Strip — tags the prompt box on click */}
        <div className="flex items-center gap-1.5 overflow-x-auto border-b border-white/[0.06] bg-[#0E0E11] px-2.5 py-1.5 gyra-scroll">
          <span className="shrink-0 font-mono text-[9.5px] uppercase tracking-wider text-zinc-500 pr-1">
            Suggest
          </span>
          {suggestions.map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => handleSuggestionClick(chip)}
              className="group inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/8 bg-white/[0.025] px-2.5 py-0.5 text-[11px] text-zinc-300 hover:border-sky-400/40 hover:bg-sky-500/10 hover:text-zinc-100 transition-colors cursor-pointer"
            >
              <span className="font-mono text-[10px] text-sky-400/90">
                {chip.tag.label}
              </span>
              <span className="text-zinc-400 group-hover:text-zinc-200">
                {chip.label}
              </span>
            </button>
          ))}
        </div>

        {/* Active Inline Context Tags inside the Prompt Box */}
        {tags.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 px-3 pt-2.5">
            {tags.map((tag) => (
              <span
                key={tag.label}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10.5px] ${
                  tag.kind === "slash"
                    ? "border-sky-400/35 bg-sky-500/12 text-sky-200"
                    : "border-emerald-400/30 bg-emerald-500/10 text-emerald-200"
                }`}
              >
                <span>{tag.label}</span>
                <button
                  type="button"
                  onClick={() => removeTag(tag.label)}
                  aria-label={`Remove tag ${tag.label}`}
                  className="text-zinc-400 hover:text-white cursor-pointer"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </span>
            ))}
          </div>
        )}

        {/* Multi-line Prompt Input */}
        <div className="px-3 pt-2.5 pb-1.5">
          <textarea
            ref={textareaRef}
            rows={2}
            value={draft}
            onChange={(e) => handleDraftChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask Vinsin anything — type @ to tag files, / for skills..."
            className="w-full resize-none bg-transparent text-[13px] leading-relaxed text-zinc-100 placeholder:text-zinc-500 outline-none"
          />
        </div>

        {/* Antigravity-style Bottom Control Row */}
        <div className="flex items-center justify-between gap-2 px-2.5 pb-2 pt-1">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setPickerMode((m) => (m === "mention" ? null : "mention"));
                setPickerFilter("");
                setPickerIdx(0);
              }}
              title="Tag file or workspace context (@)"
              aria-label="Tag file or workspace context"
              className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                pickerMode === "mention"
                  ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-300"
                  : "border-transparent text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200"
              }`}
            >
              <AtSign className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => {
                setPickerMode((m) => (m === "slash" ? null : "slash"));
                setPickerFilter("");
                setPickerIdx(0);
              }}
              title="Insert workflow skill (/)"
              aria-label="Insert workflow skill"
              className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                pickerMode === "slash"
                  ? "border-sky-400/40 bg-sky-500/15 text-sky-300"
                  : "border-transparent text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200"
              }`}
            >
              <Slash className="h-3.5 w-3.5" />
            </button>

            <span className="mx-0.5 h-3.5 w-px bg-white/10" />

            <button
              type="button"
              onClick={() =>
                setExecMode((m) => (m === "Planning" ? "Fast" : "Planning"))
              }
              className="rounded-md px-2 py-1 text-[11px] font-medium text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200 transition-colors cursor-pointer"
            >
              {execMode}
            </button>

            <button
              type="button"
              onClick={cycleModel}
              className="hidden sm:inline-flex items-center gap-1 rounded-md px-2 py-1 font-mono text-[10.5px] text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200 transition-colors cursor-pointer"
            >
              {MODEL_LABELS[modelTier]}
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            {isStreaming ? (
              <button
                type="button"
                onClick={togglePause}
                aria-label="Pause stream"
                className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-zinc-200 text-zinc-950 hover:bg-white transition-colors cursor-pointer"
              >
                <Square className="h-2.5 w-2.5 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                onClick={submitCurrent}
                disabled={!draft.trim() && tags.length === 0}
                aria-label="Send prompt"
                className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-zinc-100 text-zinc-950 hover:bg-white disabled:bg-white/10 disabled:text-zinc-600 transition-colors cursor-pointer"
              >
                <ArrowUp className="h-3.5 w-3.5" strokeWidth={2.4} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
