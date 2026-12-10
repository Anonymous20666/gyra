"use client";

import { isValidElement, useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import CodeBlock from "@/app/components/CodeBlock";
import {
  copyTextWithFallback,
  createRemarkSmartLinksPlugin,
  isLocalWorkspacePreviewUrl,
  normalizeStreamingMarkdown,
  sanitizeLinkHref,
} from "@/app/lib/coding/messageFormatting";
import {
  ActionableUrlAnchor,
  InlineCodePill,
  SmartLinkifiedText,
} from "./SmartLinkifiedText";
import {
  AlertTriangle,
  ArrowUpRight,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Copy,
  Eye,
  FileDiff,
  Globe,
  History,
  Layers,
  Loader2,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Square,
  Terminal,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { FileTypeIcon } from "./BrandFileIcons";
import { DynamicGenUiBlocks, LiveApprovalGateCard } from "./DynamicGenUiBlocks";
import { InlineAgentPreviewCards } from "./InlineAgentPreviewCards";
import { workspaceClientHeaders } from "../data/liveWorkspaceAdapter";
import {
  getChangedFiles,
  type AgentRun,
  type DiffSuggestion,
  type StageTab,
  type WorkspaceCheckpoint,
  type WorkspaceFile,
} from "../data/prototypeEngine";

/**
 * 60fps constant-cadence lazy-stream pacer: uses a fractional character budget accumulator
 * so bursty SSE packets (e.g. 50 tokens arriving in 60ms from fast inference engines) flow out
 * smoothly and unhurriedly word-by-word, with zero velocity spikes and zero replay on historical runs.
 */
function useSmoothLazyStream(
  targetText: string,
  wasLiveRun: boolean,
  hold: boolean,
  speedProfile: "thought" | "prose",
  expedite = false,
): { displayed: string; isAnimating: boolean } {
  const [displayedLen, setDisplayedLen] = useState<number>(() =>
    wasLiveRun ? 0 : targetText.length,
  );
  const lenRef = useRef<number>(wasLiveRun ? 0 : targetText.length);
  const carryRef = useRef<number>(0);

  useEffect(() => {
    if (!wasLiveRun) {
      lenRef.current = targetText.length;
      carryRef.current = 0;
      return;
    }
    if (hold) return;
    if (targetText.length < lenRef.current) {
      lenRef.current = targetText.length;
      carryRef.current = 0;
    }
    if (lenRef.current >= targetText.length) return;

    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(50, Math.max(6, now - lastTs));
      lastTs = now;
      const current = lenRef.current;
      const total = targetText.length;
      const backlog = total - current;
      if (backlog <= 0) return;

      let charsPerSec: number;
      if (speedProfile === "thought") {
        if (expedite) {
          charsPerSec = backlog <= 600 ? 250 : Math.min(420, 250 + (backlog - 600) * 0.2);
        } else {
          charsPerSec = backlog <= 600 ? 135 : Math.min(240, 135 + (backlog - 600) * 0.14);
        }
      } else {
        // Readable lazy editorial flow (~19 words/sec base, gentle glide on long responses)
        if (backlog <= 320) {
          charsPerSec = 95;
        } else if (backlog <= 900) {
          charsPerSec = 95 + (backlog - 320) * 0.12;
        } else if (backlog <= 2200) {
          charsPerSec = 165 + (backlog - 900) * 0.1;
        } else {
          charsPerSec = Math.min(460, 295 + (backlog - 2200) * 0.06);
        }
      }

      carryRef.current += (charsPerSec * dt) / 1000;
      const budget = Math.floor(carryRef.current);
      if (budget < 1) {
        rafId = window.requestAnimationFrame(tick);
        return;
      }

      let next = Math.min(total, current + budget);

      // Avoid splitting a UTF-16 surrogate pair
      if (next < total) {
        const code = targetText.charCodeAt(next - 1);
        if (code >= 0xd800 && code <= 0xdbff) {
          next += 1;
        }
      }

      // Snap up to 3 chars to finish a short word cleanly, deducting exact chars from carryRef so average speed stays locked
      if (next < total && backlog < 420) {
        for (let look = next; look < Math.min(total, next + 3); look++) {
          const c = targetText[look];
          if (c === " " || c === "\n") {
            next = look + 1;
            break;
          }
        }
      }

      const advanced = next - current;
      carryRef.current = Math.max(-3, carryRef.current - advanced);
      lenRef.current = next;
      setDisplayedLen(next);
      if (next < total) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [expedite, hold, speedProfile, targetText, wasLiveRun]);

  const effectiveLen = wasLiveRun ? Math.min(displayedLen, targetText.length) : targetText.length;
  return {
    displayed: targetText.slice(0, effectiveLen),
    isAnimating: wasLiveRun && !hold && effectiveLen < targetText.length,
  };
}

/** Renders inline backtick spans, URLs, and workspace file paths cleanly. */
export function InlineCodeProse({
  text,
  dark,
  knownFiles,
  projectSlug,
  onOpenFile,
  onOpenPreview,
  className = "",
}: {
  text: string;
  dark: boolean;
  knownFiles?: Set<string>;
  projectSlug?: string;
  onOpenFile?: (path: string) => void;
  onOpenPreview?: (url?: string) => void;
  className?: string;
}) {
  return (
    <SmartLinkifiedText
      text={text}
      dark={dark}
      knownFiles={knownFiles}
      projectSlug={projectSlug}
      onOpenFile={onOpenFile}
      onOpenPreview={onOpenPreview}
      className={className}
    />
  );
}

interface GenUiAnalyzingFlowProps {
  run: AgentRun;
  files: Record<string, WorkspaceFile>;
  dark: boolean;
  variant: "atelier" | "forge" | "conductor";
  appliedDiffIds: Record<string, boolean>;
  onApplyDiffSuggestion: (suggestion: DiffSuggestion) => void;
  onRevertDiffSuggestion: (suggestion: DiffSuggestion) => void;
  onApplyAllDiffSuggestions?: (suggestions: DiffSuggestion[]) => void;
  onRevertAllDiffSuggestions?: (suggestions: DiffSuggestion[]) => void;
  onOpenFile: (path: string) => void;
  onOpenDiff: (path?: string) => void;
  onOpenBrowser: (url: string) => void;
  onOpenTerminal?: (command?: string) => void;
  onOpenDeploy?: () => void;
  onOpenConnectors?: (view?: "overview" | "browse") => void;
  onToggleConnector?: (id: string) => void;
  onOpenCrawler?: () => void;
  onRunTerminalCommand?: (cmd: string) => void;
  onOpenTab: (tab: StageTab) => void;
  onApprovePlan: (runId: string, approvedSteps?: string[]) => void;
  onStopRun: (runId: string) => void;
  checkpoints?: WorkspaceCheckpoint[];
  activeCheckpointId?: string;
  onRestoreCheckpoint?: (checkpointId: string) => void;
  selectedStepIndex?: number | null;
  onSelectStepIndex?: (idx: number) => void;
  defaultClarity?: "plain" | "dev";
  showInlinePreviews?: boolean;
  projectSlug?: string;
  onRetryPrompt?: (prompt: string, mode: AgentRun["mode"]) => void;
  onOpenModelManager?: () => void;
}

export function GenUiAnalyzingFlow({
  run,
  files,
  dark,
  variant,
  appliedDiffIds,
  onApplyDiffSuggestion,
  onRevertDiffSuggestion,
  onApplyAllDiffSuggestions,
  onRevertAllDiffSuggestions,
  onOpenFile,
  onOpenDiff,
  onOpenBrowser,
  onOpenTerminal,
  onOpenDeploy,
  onOpenConnectors,
  onToggleConnector,
  onOpenCrawler,
  onRunTerminalCommand,
  onOpenTab,
  onApprovePlan,
  onStopRun,
  checkpoints = [],
  activeCheckpointId,
  onRestoreCheckpoint,
  selectedStepIndex,
  onSelectStepIndex,
  defaultClarity = "plain",
  showInlinePreviews = true,
  projectSlug,
  onRetryPrompt,
  onOpenModelManager,
}: GenUiAnalyzingFlowProps) {
  const [clarityOverride, setClarityOverride] = useState<{
    base: "plain" | "dev";
    value: "plain" | "dev";
  } | null>(null);
  const clarityMode: "plain" | "dev" =
    clarityOverride && clarityOverride.base === defaultClarity
      ? clarityOverride.value
      : defaultClarity;
  const setClarityMode = (next: "plain" | "dev") =>
    setClarityOverride({ base: defaultClarity, value: next });
  const [wasLiveAtMount] = useState(() => run.status === "running");
  const userToggledWorkedRef = useRef(false);
  const thoughtScrollBoxRef = useRef<HTMLDivElement | null>(null);

  const knownFileSet = useMemo(() => new Set(Object.keys(files)), [files]);
  const remarkPlugins = useMemo(
    () => [
      remarkGfm,
      createRemarkSmartLinksPlugin({ knownFiles: knownFileSet, projectSlug }),
    ],
    [knownFileSet, projectSlug],
  );

  const rawThoughtText = run.thoughtTrace.text;
  const rawSummaryText =
    clarityMode === "plain" && run.plainEnglishSummary ? run.plainEnglishSummary : run.summary;

  const [workedOpen, setWorkedOpen] = useState(
    variant === "conductor" ? true : run.status === "running" || run.status === "waiting_approval",
  );
  // Manual override when user taps Thought pill; when null, auto-streams open while thinking and auto-collapses once answer tokens stream
  const [manualThoughtOpen, setManualThoughtOpen] = useState<boolean | null>(null);

  const { displayed: smoothThought, isAnimating: isThoughtAnimating } = useSmoothLazyStream(
    rawThoughtText,
    wasLiveAtMount,
    false,
    "thought",
    rawSummaryText.trim().length > 0 && manualThoughtOpen !== true,
  );
  // Let at least an initial thought window stream visibly before prose begins lazily flowing underneath
  const minThoughtLeadChars = Math.min(rawThoughtText.length, manualThoughtOpen === false ? 110 : 220);
  const holdProseForThought =
    wasLiveAtMount &&
    rawThoughtText.trim().length > 0 &&
    smoothThought.length < minThoughtLeadChars;
  const { displayed: smoothSummary, isAnimating: isSummaryAnimating } = useSmoothLazyStream(
    rawSummaryText,
    wasLiveAtMount,
    holdProseForThought,
    "prose",
  );

  const hasAnswerStarted = smoothSummary.trim().length > 0;
  const isVisuallyRunning =
    run.status === "running" || isThoughtAnimating || holdProseForThought || isSummaryAnimating;
  const isThinkingPhaseLive =
    !hasAnswerStarted && (isThoughtAnimating || run.status === "running");

  const thoughtOpen =
    manualThoughtOpen !== null
      ? manualThoughtOpen
      : wasLiveAtMount && isThinkingPhaseLive && rawThoughtText.trim().length > 0;

  const normalizedSummary = useMemo(
    () => normalizeStreamingMarkdown(smoothSummary, isVisuallyRunning),
    [isVisuallyRunning, smoothSummary],
  );

  // Live 0.1s elapsed thinking timer — freezes the instant visible answer tokens begin streaming
  const mountTsRef = useRef<number | null>(null);
  const [thinkingElapsedTenths, setThinkingElapsedTenths] = useState<number>(() =>
    run.status === "running"
      ? 1
      : Math.max(
          10,
          Math.round(((run.thoughtTrace.durationSec || run.durationSec || 1)) * 10),
        ),
  );
  useEffect(() => {
    if (!wasLiveAtMount || !isThinkingPhaseLive) return;
    if (mountTsRef.current === null) {
      mountTsRef.current = Date.now();
    }
    const iv = window.setInterval(() => {
      const startTs = mountTsRef.current ?? Date.now();
      setThinkingElapsedTenths(Math.max(1, Math.round((Date.now() - startTs) / 100)));
    }, 100);
    return () => window.clearInterval(iv);
  }, [isThinkingPhaseLive, wasLiveAtMount]);
  const formattedThinkingSec = (thinkingElapsedTenths / 10).toFixed(1);

  // Auto-scroll inside the live thinking box as thoughts stream line-by-line
  useEffect(() => {
    if (thoughtOpen && isThinkingPhaseLive && thoughtScrollBoxRef.current) {
      thoughtScrollBoxRef.current.scrollTop = thoughtScrollBoxRef.current.scrollHeight;
    }
  }, [isThinkingPhaseLive, smoothThought, thoughtOpen]);

  // Gently tuck execution trace once all live streaming finishes
  useEffect(() => {
    if (
      run.status === "completed" &&
      !isVisuallyRunning &&
      variant !== "conductor" &&
      !userToggledWorkedRef.current
    ) {
      const t = window.setTimeout(() => setWorkedOpen(false), 260);
      return () => window.clearTimeout(t);
    }
  }, [isVisuallyRunning, run.status, variant]);
  const [exploredOpen, setExploredOpen] = useState(true);
  const [openEditedStepIds, setOpenEditedStepIds] = useState<Record<string, boolean>>({});
  const [cmdOpen, setCmdOpen] = useState(true);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [copiedFile, setCopiedFile] = useState<string | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [feedback, setFeedback] = useState<"up" | "down" | null>(null);

  // Editable Plan state synced with live proposedPlan without setState-in-effect
  const [disabledPlanStepIds, setDisabledPlanStepIds] = useState<Record<string, boolean>>({});
  const [customPlanSteps, setCustomPlanSteps] = useState<
    Array<{ id: string; title: string; detail: string }>
  >([]);

  const planSteps = useMemo(() => {
    const base = (run.proposedPlan?.steps ?? run.steps).map((s) => ({
      id: s.id,
      title: s.title,
      detail: s.detail,
      enabled: !disabledPlanStepIds[s.id],
    }));
    const custom = customPlanSteps.map((s) => ({
      ...s,
      enabled: !disabledPlanStepIds[s.id],
    }));
    return [...base, ...custom];
  }, [customPlanSteps, disabledPlanStepIds, run.proposedPlan?.steps, run.steps]);

  const [addingStep, setAddingStep] = useState(false);
  const [newStepDraft, setNewStepDraft] = useState("");

  // Active diff suggestion preview toggle (collapsed by default for clean vibe-coder chat)
  const [expandedDiffs, setExpandedDiffs] = useState<Record<string, boolean>>({});

  const changedFiles = getChangedFiles(files);
  const totalAdditions = changedFiles.reduce((acc, f) => acc + f.additions, 0);
  const totalDeletions = changedFiles.reduce((acc, f) => acc + f.deletions, 0);

  const editedSteps = run.steps.filter((s) => s.kind === "edit");
  const primaryEditedStep = editedSteps[0];
  const nonEditReadSteps = run.steps.filter((s) => s.kind !== "edit" && !s.title.startsWith("Read "));
  const activeRunningStep = run.steps.find((s) => s.status === "running");

  const hasToolActivity =
    run.steps.length > 0 ||
    run.exploredReads.length > 0 ||
    Boolean(run.commandRun) ||
    Boolean(run.proposedPlan?.steps?.length) ||
    Boolean(run.pendingApproval);
  const hasReasoning = Boolean(run.thoughtTrace.text.trim());
  const hasTraceDetails = hasToolActivity || hasReasoning;
  const hasDistinctClaritySummaries =
    Boolean(run.plainEnglishSummary?.trim()) &&
    run.plainEnglishSummary?.trim() !== run.summary?.trim();
  const showExecutionHeader =
    thoughtOpen ||
    hasToolActivity ||
    hasReasoning ||
    run.status === "waiting_approval" ||
    run.status === "error" ||
    (isVisuallyRunning && !smoothSummary.trim());

  // Unified patch bundle calculations
  const totalPatchCount = run.diffSuggestions.length;
  const appliedPatchCount = run.diffSuggestions.filter((d) => Boolean(appliedDiffIds[d.id])).length;
  const allPatchesApplied = totalPatchCount > 0 && appliedPatchCount === totalPatchCount;
  const patchAdditions = run.diffSuggestions.reduce((acc, d) => acc + d.additions, 0);
  const patchDeletions = run.diffSuggestions.reduce((acc, d) => acc + d.deletions, 0);

  // Deep high-contrast obsidian palette tokens + disciplined semantic status colors
  const primaryText = dark ? "text-[#F4F4F6]" : "text-[#0C0E12]";
  const muted = dark ? "text-[#9A9FA9]" : "text-[#424956]";
  const subtleLine = dark ? "border-white/[0.08]" : "border-[#DCD7CE]";

  const statusDone = dark ? "text-emerald-400" : "text-emerald-700";
  const statusWarn = dark ? "text-amber-300" : "text-amber-700";
  const statusErr = dark ? "text-rose-400" : "text-rose-700";

  const surface =
    variant === "atelier"
      ? dark
        ? "bg-[#121215] border-white/[0.09]"
        : "bg-white border-[#DDD8CE]"
      : variant === "forge"
        ? dark
          ? "bg-[#121215] border-white/[0.09]"
          : "bg-white border-slate-200"
        : dark
          ? "bg-[#111722] border-white/[0.1]"
          : "bg-white border-slate-200";

  const codeWell = dark
    ? "bg-[#09090B] border-white/[0.09]"
    : "bg-[#F6F5F1] border-[#DBD6CC]";

  const primaryBtn =
    variant === "atelier"
      ? dark
        ? "bg-[#63A8CC] text-[#071017] hover:bg-[#77B8D9]"
        : "bg-[#134A6B] text-white hover:bg-[#0E3B57]"
      : variant === "forge"
        ? "bg-[#2563EB] text-white hover:bg-[#1D4ED8]"
        : dark
          ? "bg-[#38BDF8] text-[#06111B] hover:bg-[#56C9FA]"
          : "bg-[#0C5A9E] text-white hover:bg-[#094880]";

  const accentText =
    variant === "atelier"
      ? dark
        ? "text-[#7AC0E3]"
        : "text-[#134A6B]"
      : variant === "forge"
        ? dark
          ? "text-[#60A5FA]"
          : "text-[#1D4ED8]"
        : dark
          ? "text-[#38BDF8]"
          : "text-[#0C5A9E]";

  const enabledPlanCount = planSteps.filter((s) => s.enabled).length;

  const handleAddPlanStep = () => {
    const trimmed = newStepDraft.trim();
    if (!trimmed) return;
    setCustomPlanSteps((prev) => [
      ...prev,
      { id: `custom-${Date.now()}`, title: trimmed, detail: "Custom operator step" },
    ]);
    setNewStepDraft("");
    setAddingStep(false);
  };

  const handleToggleAllPatches = () => {
    if (allPatchesApplied) {
      if (onRevertAllDiffSuggestions) {
        onRevertAllDiffSuggestions(run.diffSuggestions);
      } else {
        for (const d of run.diffSuggestions) onRevertDiffSuggestion(d);
      }
      return;
    }
    const pending = run.diffSuggestions.filter((d) => !appliedDiffIds[d.id]);
    if (onApplyAllDiffSuggestions) {
      onApplyAllDiffSuggestions(pending);
    } else {
      for (const d of pending) onApplyDiffSuggestion(d);
    }
  };

  return (
    <div className={`w-full max-w-full min-w-0 overflow-x-hidden space-y-3.5 ${primaryText}`}>
      {/* 1. Conditional Activity Header — completely omitted on plain conversational replies with zero tool work */}
      {showExecutionHeader && (
        <div className="space-y-2.5 min-w-0">
          {!hasToolActivity && run.status !== "error" && run.status !== "waiting_approval" ? (
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <button
                  type="button"
                  data-thought-pill="true"
                  aria-expanded={thoughtOpen}
                  onClick={() => {
                    setManualThoughtOpen(!thoughtOpen);
                  }}
                  className={`group inline-flex min-w-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-left text-[12px] font-medium cursor-pointer select-none transition-colors touch-manipulation ${
                    dark
                      ? "border-white/[0.1] bg-white/[0.04] text-[#B5BAC5] hover:border-white/[0.18] hover:bg-white/[0.07] hover:text-white"
                      : "border-[#D8D3C9] bg-[#F5F4EF] text-[#3B424F] hover:border-[#BEB7AA] hover:text-[#0C0E12]"
                  }`}
                >
                  {isThinkingPhaseLive ? (
                    <Loader2 className={`h-3.5 w-3.5 shrink-0 animate-spin ${accentText}`} />
                  ) : (
                    <Brain className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                  )}
                  <span className={`shrink-0 ${isThinkingPhaseLive ? accentText : ""}`}>
                    {isThinkingPhaseLive ? "Thinking…" : "Thought"}
                  </span>
                  <span className="shrink-0 font-mono text-[11px] tabular-nums opacity-85">
                    ·{" "}
                    {wasLiveAtMount
                      ? `${formattedThinkingSec}s`
                      : `${(run.thoughtTrace.durationSec || Math.max(1, run.durationSec)).toFixed(1).replace(/\.0$/, "")}s`}
                  </span>
                  {!thoughtOpen && isThinkingPhaseLive && smoothThought.trim().length > 0 && (
                    <span className="hidden sm:inline-block max-w-[260px] truncate text-[11.5px] font-normal opacity-70">
                      — {smoothThought.trim().split("\n").pop()}
                    </span>
                  )}
                  {thoughtOpen ? (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-80 group-hover:opacity-100" />
                  )}
                </button>
                {run.status === "running" && (
                  <button
                    type="button"
                    onClick={() => onStopRun(run.id)}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-600/40 px-2 py-0.5 text-[11px] font-semibold hover:bg-rose-500/12 cursor-pointer transition-colors ${statusErr}`}
                  >
                    <Square className="h-2.5 w-2.5 fill-current" />
                    <span>Stop</span>
                  </button>
                )}
              </div>
              {thoughtOpen && (
                <div
                  ref={thoughtScrollBoxRef}
                  data-thought-body="true"
                  className={`max-h-44 overflow-y-auto overflow-x-hidden rounded-xl border px-3 py-2.5 text-[12px] leading-relaxed whitespace-pre-wrap break-words scroll-smooth ${codeWell} ${
                    dark ? "text-[#D4D6DC]" : "text-[#2A303B]"
                  }`}
                >
                  {smoothThought.trim().length > 0 ? (
                    <>
                      <InlineCodeProse
                        text={smoothThought}
                        dark={dark}
                        knownFiles={knownFileSet}
                        projectSlug={projectSlug}
                        onOpenFile={onOpenFile}
                        onOpenPreview={() => onOpenTab("preview")}
                      />
                      {isThinkingPhaseLive && (
                        <span
                          className={`ml-0.5 inline-block h-3 w-1 animate-pulse align-middle rounded-xs ${
                            dark ? "bg-sky-400/80" : "bg-sky-600/80"
                          }`}
                        />
                      )}
                    </>
                  ) : isThinkingPhaseLive ? (
                    <span className={`inline-flex items-center gap-1.5 ${muted}`}>
                      <span>Analyzing prompt and workspace context…</span>
                      <span
                        className={`inline-block h-3 w-1 animate-pulse align-middle rounded-xs ${
                          dark ? "bg-sky-400/80" : "bg-sky-600/80"
                        }`}
                      />
                    </span>
                  ) : (
                    <span className={muted}>Direct response generated without extended reasoning steps.</span>
                  )}
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
                <button
                  type="button"
                  aria-expanded={workedOpen}
                  onClick={() => {
                    if (!hasTraceDetails && !isThinkingPhaseLive) return;
                    userToggledWorkedRef.current = true;
                    // If header currently shows "Thinking…" and thoughts are collapsed, tapping reveals live thinking immediately
                    const showingThinkingTitle =
                      isVisuallyRunning &&
                      run.status !== "error" &&
                      run.status !== "waiting_approval" &&
                      !activeRunningStep &&
                      isThinkingPhaseLive;
                    if (showingThinkingTitle && (!workedOpen || !thoughtOpen)) {
                      setWorkedOpen(true);
                      setManualThoughtOpen(true);
                      return;
                    }
                    setWorkedOpen((v) => !v);
                  }}
                  className={`group inline-flex items-center gap-1.5 text-left text-[12.5px] font-medium whitespace-nowrap transition-colors select-none ${
                    hasTraceDetails || isThinkingPhaseLive ? "cursor-pointer" : "cursor-default"
                  }`}
                >
                  {isVisuallyRunning && run.status !== "error" && run.status !== "waiting_approval" ? (
                    <Loader2 className={`h-3.5 w-3.5 shrink-0 animate-spin ${accentText}`} />
                  ) : run.status === "error" ? (
                    <AlertTriangle className={`h-3.5 w-3.5 shrink-0 ${statusErr}`} />
                  ) : run.status === "waiting_approval" ? (
                    <AlertTriangle className={`h-3.5 w-3.5 shrink-0 ${statusWarn}`} />
                  ) : (
                    <CheckCircle2 className={`h-3.5 w-3.5 shrink-0 ${statusDone}`} />
                  )}
                  <span
                    className={
                      isVisuallyRunning && run.status !== "error" && run.status !== "waiting_approval"
                        ? accentText
                        : run.status === "error"
                          ? statusErr
                          : run.status === "waiting_approval"
                            ? statusWarn
                            : muted
                    }
                  >
                    {isVisuallyRunning && run.status !== "error" && run.status !== "waiting_approval"
                      ? activeRunningStep?.title || (isThoughtAnimating ? "Thinking…" : "Working…")
                      : run.status === "error"
                        ? "Request interrupted"
                        : run.status === "waiting_approval"
                          ? "Awaiting review"
                          : editedSteps.length > 0
                            ? `Edited ${editedSteps.length} ${editedSteps.length === 1 ? "file" : "files"}`
                            : `Worked for ${Math.max(1, run.durationSec)}s`}
                  </span>
                  {run.steps.length > 0 ? (
                    <span className={`font-mono text-[11px] tabular-nums ${muted}`}>
                      · {run.steps.length} {run.steps.length === 1 ? "action" : "actions"}
                    </span>
                  ) : run.exploredReads.length > 0 ? (
                    <span className={`font-mono text-[11px] tabular-nums ${muted}`}>
                      · {run.exploredReads.length} read
                    </span>
                  ) : null}
                  {hasTraceDetails &&
                    (workedOpen ? (
                      <ChevronDown className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
                    ) : (
                      <ChevronRight className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
                    ))}
                </button>

                <div className="flex items-center gap-1.5 shrink-0">
                  {run.executionPhase && (
                    <span
                      className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase ${
                        run.executionPhase === "completed"
                          ? "bg-emerald-500/12 text-emerald-400"
                          : run.executionPhase === "failed"
                            ? "bg-rose-500/12 text-rose-400"
                            : run.executionPhase === "cancelled"
                              ? "bg-zinc-500/15 text-zinc-400"
                              : run.executionPhase === "waiting_approval"
                                ? "bg-amber-500/15 text-amber-300"
                                : run.executionPhase === "awaiting_external_service"
                                  ? "bg-sky-500/15 text-sky-300"
                                  : "bg-sky-500/15 text-sky-300"
                      }`}
                    >
                      {run.executionPhase.replace(/_/g, " ")}
                    </span>
                  )}

                  {typeof run.streamingMetrics?.ttftMs === "number" && (
                    <button
                      type="button"
                      onClick={() => onOpenTab("eval")}
                      title="Open Agent Capability & Telemetry Evaluation Lab"
                      className={`hidden sm:inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[10px] tabular-nums cursor-pointer transition-colors ${
                        dark
                          ? "border-white/[0.1] bg-white/[0.04] text-[#9CA3B4] hover:border-sky-400/40 hover:text-white"
                          : "border-zinc-200 bg-zinc-50 text-zinc-600 hover:border-sky-400 hover:text-zinc-950"
                      }`}
                    >
                      <span>TTFT {run.streamingMetrics.ttftMs}ms</span>
                      <span>· Eval</span>
                    </button>
                  )}
                  {hasDistinctClaritySummaries && (
                    <div
                      role="group"
                      aria-label="Breakdown detail level"
                      className={`inline-flex items-center rounded-lg p-0.5 text-[10.5px] font-semibold ${
                        dark ? "bg-white/[0.08]" : "bg-[#E9E5DC]"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setClarityMode("plain")}
                        className={`rounded-md px-2 py-0.5 cursor-pointer transition-colors ${
                          clarityMode === "plain"
                            ? dark
                              ? "bg-[#252B39] text-white"
                              : "bg-white text-[#0C0E12] shadow-xs"
                            : muted
                        }`}
                      >
                        Plain English
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setClarityMode("dev");
                          setWorkedOpen(true);
                        }}
                        className={`rounded-md px-2 py-0.5 cursor-pointer transition-colors ${
                          clarityMode === "dev"
                            ? dark
                              ? "bg-[#252B39] text-white"
                              : "bg-white text-[#0C0E12] shadow-xs"
                            : muted
                        }`}
                      >
                        Dev Details
                      </button>
                    </div>
                  )}

                  {run.status === "running" && (
                    <button
                      type="button"
                      onClick={() => onStopRun(run.id)}
                      className={`inline-flex items-center gap-1 rounded-lg border border-rose-600/40 px-2 py-0.5 text-[11px] font-semibold hover:bg-rose-500/12 cursor-pointer transition-colors ${statusErr}`}
                    >
                      <Square className="h-2.5 w-2.5 fill-current" />
                      <span>Stop</span>
                    </button>
                  )}
                </div>
              </div>

              {run.usageSummary && (
                <div className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10.5px] font-medium tabular-nums ${muted}`}>
                  <span>{run.usageSummary}</span>
                </div>
              )}

              {/* Expanded Analyzing & Execution Trace (hairline obsidian tree) */}
              {workedOpen && (hasTraceDetails || isThinkingPhaseLive) && (
          <div className={`ml-1.5 space-y-2 border-l pl-3 min-w-0 ${subtleLine}`}>
            {/* Expandable Thought Trace — streams live while thinking, auto-collapses into compact pill once answer starts */}
            {(Boolean(rawThoughtText.trim()) || isThinkingPhaseLive) && (
              <div className="space-y-1.5 min-w-0">
                <button
                  type="button"
                  data-thought-pill="true"
                  aria-expanded={thoughtOpen}
                  onClick={() => {
                    setManualThoughtOpen(!thoughtOpen);
                  }}
                  className={`group inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-left text-[12px] font-medium cursor-pointer transition-colors touch-manipulation ${
                    dark
                      ? "border-white/[0.1] bg-white/[0.04] text-[#B5BAC5] hover:border-white/[0.18] hover:text-white"
                      : "border-[#D8D3C9] bg-[#F5F4EF] text-[#3B424F] hover:border-[#BEB7AA] hover:text-[#0C0E12]"
                  }`}
                >
                  {isThinkingPhaseLive ? (
                    <Loader2 className={`h-3.5 w-3.5 shrink-0 animate-spin ${accentText}`} />
                  ) : (
                    <Brain className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                  )}
                  <span className={isThinkingPhaseLive ? accentText : ""}>
                    {isThinkingPhaseLive ? "Thinking…" : "Thought"}
                  </span>
                  <span className="font-mono text-[11px] tabular-nums opacity-85">
                    ·{" "}
                    {wasLiveAtMount
                      ? `${formattedThinkingSec}s`
                      : `${(run.thoughtTrace.durationSec || Math.max(1, run.durationSec)).toFixed(1).replace(/\.0$/, "")}s`}
                  </span>
                  {thoughtOpen ? (
                    <ChevronDown className="h-3 w-3 shrink-0" />
                  ) : (
                    <ChevronRight className="h-3 w-3 shrink-0 opacity-80 group-hover:opacity-100" />
                  )}
                </button>

                {thoughtOpen && (
                  <div
                    ref={thoughtScrollBoxRef}
                    data-thought-body="true"
                    className={`max-h-44 overflow-y-auto overflow-x-hidden rounded-xl border px-3 py-2.5 text-[12px] leading-relaxed whitespace-pre-wrap break-words scroll-smooth ${codeWell} ${dark ? "text-[#D4D6DC]" : "text-[#2A303B]"}`}
                  >
                    {smoothThought.trim().length > 0 ? (
                      <>
                        <InlineCodeProse
                          text={smoothThought}
                          dark={dark}
                          knownFiles={knownFileSet}
                          projectSlug={projectSlug}
                          onOpenFile={onOpenFile}
                          onOpenPreview={() => onOpenTab("preview")}
                        />
                        {isThinkingPhaseLive && (
                          <span className={`ml-0.5 inline-block h-3 w-1 animate-pulse align-middle rounded-xs ${dark ? "bg-sky-400/80" : "bg-sky-600/80"}`} />
                        )}
                      </>
                    ) : (
                      <span className={`inline-flex items-center gap-1.5 ${muted}`}>
                        <span>Analyzing prompt and workspace context…</span>
                        <span className={`inline-block h-3 w-1 animate-pulse align-middle rounded-xs ${dark ? "bg-sky-400/80" : "bg-sky-600/80"}`} />
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Expandable Explored Reads — crisp "Analyzed [TS] file.ts #L14-88" lines */}
            {run.exploredReads.length > 0 && (
              <div className="space-y-1">
                <button
                  type="button"
                  onClick={() => setExploredOpen((v) => !v)}
                  className={`inline-flex items-center gap-1.5 text-left text-[12px] font-medium cursor-pointer transition-colors ${muted} hover:text-current`}
                >
                  <span>Explored {run.exploredReads.length} files, ran checks</span>
                  {exploredOpen ? (
                    <ChevronDown className="h-3 w-3 shrink-0" />
                  ) : (
                    <ChevronRight className="h-3 w-3 shrink-0" />
                  )}
                </button>

                {exploredOpen && (
                  <div className="space-y-0.5 pl-1 pt-0.5">
                    {run.exploredReads.map((item) => {
                      const fileName = item.path.split("/").pop() ?? item.path;
                      return (
                        <button
                          key={item.path}
                          type="button"
                          onClick={() => onOpenFile(item.path)}
                          className={`flex w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-[11.5px] cursor-pointer transition-colors ${muted} hover:text-current ${
                            dark ? "hover:bg-white/[0.04]" : "hover:bg-black/[0.04]"
                          }`}
                        >
                          <span className="shrink-0">Analyzed</span>
                          <FileTypeIcon path={item.path} size={13} dark={dark} />
                          <span className={`font-mono text-[11.5px] font-medium truncate ${primaryText}`}>
                            {fileName}
                          </span>
                          <span className="font-mono text-[10.5px] shrink-0 opacity-75">
                            #{item.lineRange}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Chronological Tool Action Rows (search, diagnostics, preview, browser, etc.) */}
            {nonEditReadSteps.length > 0 && (
              <div className="space-y-1.5 min-w-0">
                {nonEditReadSteps.map((step) => {
                  const stepUrls = step.resultUrls ?? (step.targetUrl ? [step.targetUrl] : []);
                  return (
                    <div key={step.id} className="space-y-1 min-w-0">
                      <button
                        type="button"
                        onClick={() => {
                          if (step.targetFile) onOpenFile(step.targetFile);
                          else if (step.targetUrl) {
                            if (isLocalWorkspacePreviewUrl(step.targetUrl)) onOpenTab("preview");
                            else onOpenBrowser(step.targetUrl);
                          } else onOpenTab(step.targetTab);
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-md px-1.5 py-1 text-left text-[11.5px] cursor-pointer transition-colors ${
                          dark ? "hover:bg-white/[0.04]" : "hover:bg-black/[0.04]"
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-1.5">
                          {step.status === "running" ? (
                            <Loader2 className={`h-3 w-3 shrink-0 animate-spin ${accentText}`} />
                          ) : (
                            <CheckCircle2 className={`h-3 w-3 shrink-0 ${statusDone}`} />
                          )}
                          <span className="truncate font-medium">{step.title}</span>
                        </span>
                        <span className={`shrink-0 font-mono text-[10.5px] ${muted}`}>{step.detail}</span>
                      </button>

                      {(stepUrls.length > 0 || step.targetFile) && (
                        <div className="flex flex-wrap items-center gap-1.5 pl-5">
                          {step.targetFile && (
                            <button
                              type="button"
                              onClick={() => onOpenFile(step.targetFile!)}
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium cursor-pointer ${
                                dark
                                  ? "border-sky-400/30 bg-sky-500/12 text-sky-200 hover:bg-sky-500/20"
                                  : "border-[#2563EB]/30 bg-sky-50 text-[#1D4ED8] hover:bg-sky-100"
                              }`}
                            >
                              <FileTypeIcon path={step.targetFile} size={11} dark={dark} />
                              <span>{step.targetFile}</span>
                            </button>
                          )}
                          {stepUrls.slice(0, 3).map((u) => (
                            <ActionableUrlAnchor
                              key={`${step.id}-${u}`}
                              href={u}
                              label={isLocalWorkspacePreviewUrl(u) ? "Open Live Preview" : u}
                              dark={dark}
                              onOpenPreview={() => onOpenTab("preview")}
                              onOpenFile={onOpenFile}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* All Edited / Created File Activity Rows with Live Streaming Code Preview */}
            {editedSteps.map((editStep) => {
              const stepPath = editStep.targetFile ?? "";
              const fileObj = stepPath ? files[stepPath] : undefined;
              const isStepRunning = editStep.status === "running";
              const isOpen = openEditedStepIds[editStep.id] ?? isStepRunning;
              const displaySource =
                fileObj?.content ||
                editStep.streamingCode ||
                "";
              const previewLines = displaySource ? displaySource.split("\n").slice(-22) : [];

              return (
                <div key={editStep.id} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[12px]">
                    <button
                      type="button"
                      onClick={() =>
                        setOpenEditedStepIds((prev) => ({
                          ...prev,
                          [editStep.id]: !isOpen,
                        }))
                      }
                      className="flex min-w-0 flex-1 items-center gap-1.5 text-left cursor-pointer group"
                    >
                      {isOpen ? (
                        <ChevronDown className={`h-3 w-3 shrink-0 ${muted}`} />
                      ) : (
                        <ChevronRight className={`h-3 w-3 shrink-0 ${muted}`} />
                      )}
                      {isStepRunning ? (
                        <Loader2 className={`h-3.5 w-3.5 shrink-0 animate-spin ${accentText}`} />
                      ) : (
                        <Pencil className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
                      )}
                      <span className={`font-medium ${muted}`}>
                        {isStepRunning ? "Writing" : "Edited"}
                      </span>
                      <FileTypeIcon path={stepPath || "file.ts"} size={13} dark={dark} />
                      <span className="truncate font-mono text-[11.5px] font-semibold group-hover:underline">
                        {stepPath || editStep.title}
                      </span>
                      {(editStep.additions !== undefined || editStep.deletions !== undefined) && (
                        <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums space-x-1">
                          <span className={statusDone}>+{editStep.additions ?? 0}</span>
                          <span className={statusErr}>-{editStep.deletions ?? 0}</span>
                        </span>
                      )}
                    </button>

                    {stepPath && (
                      <button
                        type="button"
                        onClick={() => onOpenFile(stepPath)}
                        title={`Open ${stepPath}`}
                        aria-label={`Open ${stepPath} in editor`}
                        className={`shrink-0 rounded-md p-1 cursor-pointer transition-colors ${muted} hover:text-current`}
                      >
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  {isOpen && previewLines.length > 0 && (
                    <div className={`overflow-hidden rounded-xl border ${codeWell}`}>
                      <div className={`flex items-center justify-between border-b px-3 py-1.5 ${subtleLine}`}>
                        <span className="inline-flex min-w-0 items-center gap-1.5 font-mono text-[11px] font-medium">
                          <FileTypeIcon path={stepPath || "file.ts"} size={13} dark={dark} />
                          <span className="truncate">{stepPath || editStep.title}</span>
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              void copyTextWithFallback(displaySource).then((ok) => {
                                if (ok) {
                                  setCopiedFile(editStep.id);
                                  setTimeout(() => setCopiedFile(null), 2000);
                                }
                              });
                            }}
                            aria-label="Copy edited code"
                            className={`rounded p-1 cursor-pointer ${muted} hover:text-current`}
                          >
                            {copiedFile === editStep.id ? (
                              <Check className={`h-3 w-3 ${statusDone}`} />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                          {stepPath && (
                            <button
                              type="button"
                              onClick={() => onOpenFile(stepPath)}
                              className={`rounded px-1.5 py-0.5 font-mono text-[10.5px] font-semibold cursor-pointer ${accentText} hover:underline`}
                            >
                              Open
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="max-h-44 overflow-auto py-2 font-mono text-[11px] leading-[1.6]">
                        {previewLines.map((line, i) => (
                          <div key={i} className="flex px-3">
                            <span className={`w-7 shrink-0 select-none pr-2 text-right tabular-nums ${muted}`}>
                              {i + 1}
                            </span>
                            <span className="whitespace-pre">{line}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {/* Expandable Command Execution Row */}
            {run.commandRun && (
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => setCmdOpen((v) => !v)}
                  className={`flex items-center gap-2 text-left text-[12px] cursor-pointer transition-colors ${muted} hover:text-current`}
                >
                  <Terminal className="h-3.5 w-3.5 shrink-0" />
                  <span className={`font-mono text-[11.5px] font-semibold ${primaryText}`}>{run.commandRun.command}</span>
                  {run.commandRun.passed ? (
                    <CheckCircle2 className={`h-3.5 w-3.5 shrink-0 ${statusDone}`} />
                  ) : (
                    <AlertTriangle className={`h-3.5 w-3.5 shrink-0 ${statusErr}`} />
                  )}
                  <span className="font-mono text-[10.5px] font-medium tabular-nums">
                    {run.commandRun.durationMs}ms
                  </span>
                  {cmdOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                </button>

                {cmdOpen && (
                  <div className={`overflow-hidden rounded-xl border font-mono text-[11px] ${codeWell}`}>
                    <div className={`flex items-center justify-between border-b px-3 py-1.5 ${subtleLine}`}>
                      <span className="font-semibold">
                        <span className={`mr-1.5 ${muted}`}>$</span>
                        {run.commandRun.command}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          void copyTextWithFallback(run.commandRun?.output ?? "").then((ok) => {
                            if (ok) {
                              setCopiedCmd(true);
                              setTimeout(() => setCopiedCmd(false), 2000);
                            }
                          });
                        }}
                        aria-label="Copy command output"
                        className={`rounded p-1 cursor-pointer ${muted} hover:text-current`}
                      >
                        {copiedCmd ? <Check className={`h-3 w-3 ${statusDone}`} /> : <Copy className="h-3 w-3" />}
                      </button>
                    </div>
                    <pre
                      className={`gyra-code-scroll max-h-40 overflow-auto px-3 py-2 whitespace-pre-wrap break-words leading-relaxed font-medium ${
                        run.commandRun.passed ? statusDone : statusErr
                      }`}
                    >
                      <SmartLinkifiedText
                        text={run.commandRun.output}
                        dark={dark}
                        knownFiles={knownFileSet}
                        projectSlug={projectSlug}
                        onOpenFile={onOpenFile}
                        onOpenPreview={() => onOpenTab("preview")}
                      />
                    </pre>
                  </div>
                )}
              </div>
            )}

            {/* Interactive Step List for Conductor / Timeline Navigation */}
            {variant === "conductor" && (
              <ol className="space-y-1.5 pt-1">
                {run.steps.map((step, idx) => {
                  const selected = selectedStepIndex === idx;
                  return (
                    <li key={step.id}>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectStepIndex?.(idx);
                          if (step.targetFile) onOpenFile(step.targetFile);
                          else if (step.targetUrl) onOpenBrowser(step.targetUrl);
                          onOpenTab(step.targetTab);
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-[12px] cursor-pointer transition-colors ${
                          selected
                            ? `border-[#0C5A9E] ${dark ? "bg-[#0F6CBD]/20" : "bg-[#0F6CBD]/10"}`
                            : `${surface} hover:border-[#0C5A9E]/55`
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          {step.status === "done" ? (
                            <CheckCircle2 className={`h-3.5 w-3.5 shrink-0 ${statusDone}`} />
                          ) : step.status === "running" ? (
                            <Loader2 className={`h-3.5 w-3.5 animate-spin shrink-0 ${accentText}`} />
                          ) : step.status === "needs_approval" ? (
                            <AlertTriangle className={`h-3.5 w-3.5 shrink-0 ${statusWarn}`} />
                          ) : (
                            <Circle className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
                          )}
                          <span className="truncate font-semibold">
                            {idx + 1}. {step.title}
                          </span>
                        </span>
                        <span className={`font-mono text-[10px] font-medium uppercase shrink-0 ${muted}`}>
                          {step.targetTab}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        )}

        {/* Compact Workspace Changes Bar ONLY when this turn edited files and has no diff suggestions bundle */}
        {run.status !== "running" &&
          Boolean(primaryEditedStep) &&
          run.diffSuggestions.length === 0 &&
          changedFiles.length > 0 && (
          <div className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 ${surface}`}>
            <button
              type="button"
              onClick={() => onOpenDiff(changedFiles[0]?.file.path)}
              className="inline-flex items-center gap-2 text-[12px] cursor-pointer hover:opacity-80 transition-opacity"
            >
              <span className="font-semibold">
                {changedFiles.length} {changedFiles.length === 1 ? "file" : "files"} changed
              </span>
              <span className="font-mono text-[11px] font-semibold tabular-nums space-x-1">
                <span className={statusDone}>+{totalAdditions}</span>
                <span className={statusErr}>-{totalDeletions}</span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => onOpenDiff(changedFiles[0]?.file.path)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] font-semibold cursor-pointer transition-colors ${subtleLine} ${
                dark ? "hover:bg-white/[0.07]" : "hover:bg-black/[0.05]"
              }`}
            >
              <FileDiff className="h-3.5 w-3.5" />
              <span>Review</span>
            </button>
              </div>
            )}
          </>
        )}
      </div>
      )}

      {/* 2. Editable GenUI Implementation Plan Card (when in Plan Approval Gate) */}
      {run.status === "waiting_approval" && (
        <div className={`overflow-hidden rounded-2xl border ${surface}`}>
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className={`h-3.5 w-3.5 shrink-0 ${statusWarn}`} />
              <span className="text-[12.5px] font-semibold truncate">Implementation Plan</span>
              <span className={`font-mono text-[11px] font-medium tabular-nums ${muted}`}>
                {enabledPlanCount} steps
              </span>
            </div>
            <button
              type="button"
              onClick={() =>
                onApprovePlan(
                  run.id,
                  planSteps.filter((s) => s.enabled).map((s) => s.title),
                )
              }
              disabled={enabledPlanCount === 0}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-[12px] font-semibold disabled:opacity-40 cursor-pointer transition-all active:scale-[0.98] ${primaryBtn}`}
            >
              <Play className="h-3 w-3 fill-current" />
              <span>Proceed</span>
            </button>
          </div>

          <div className={`border-t px-3.5 py-2.5 space-y-2 ${subtleLine}`}>
            {planSteps.map((step) => (
              <label
                key={step.id}
                className={`flex items-start gap-2.5 text-[12.5px] cursor-pointer ${
                  step.enabled ? "" : "opacity-45 line-through"
                }`}
              >
                <input
                  type="checkbox"
                  checked={step.enabled}
                  onChange={() =>
                    setDisabledPlanStepIds((prev) => ({
                      ...prev,
                      [step.id]: !prev[step.id],
                    }))
                  }
                  className="mt-0.5 h-3.5 w-3.5 rounded accent-sky-600 cursor-pointer"
                />
                <div className="min-w-0">
                  <div className="font-semibold leading-snug">{step.title}</div>
                  <div className={`text-[11px] ${muted}`}>{step.detail}</div>
                </div>
              </label>
            ))}

            {addingStep ? (
              <div className="flex items-center gap-1.5 pt-1">
                <input
                  type="text"
                  value={newStepDraft}
                  onChange={(e) => setNewStepDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddPlanStep();
                    }
                    if (e.key === "Escape") setAddingStep(false);
                  }}
                  placeholder="Add custom verification step…"
                  autoFocus
                  className={`flex-1 rounded-lg border px-2.5 py-1 text-[12px] outline-none ${codeWell} ${primaryText}`}
                />
                <button
                  type="button"
                  onClick={handleAddPlanStep}
                  className={`rounded-lg px-2.5 py-1 text-[11.5px] font-semibold cursor-pointer ${primaryBtn}`}
                >
                  Add
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAddingStep(true)}
                className={`inline-flex items-center gap-1 pt-0.5 text-[11.5px] font-medium cursor-pointer transition-colors ${muted} hover:text-current`}
              >
                <Plus className="h-3 w-3" />
                <span>Add step</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Live Command / Operation Approval Gate */}
      {run.pendingApproval && (
        <LiveApprovalGateCard
          approval={run.pendingApproval}
          dark={dark}
          onResolve={async (id, approved) => {
            await fetch("/api/coding/approvals", {
              method: "POST",
              headers: workspaceClientHeaders(),
              body: JSON.stringify({ id, approved }),
            });
          }}
        />
      )}

      {/* 1b. Rich Markdown Editorial Commentary + IDE-Grade Fenced Code Blocks (smooth 60fps lazy stream) */}
      <div className="space-y-3 w-full max-w-full min-w-0">
        {smoothSummary.length > 0 && (
          <div className="w-full max-w-full min-w-0 overflow-x-hidden space-y-2.5 text-[14.5px] leading-[1.68] tracking-[-0.005em] break-words">
            <ReactMarkdown
              remarkPlugins={remarkPlugins}
              urlTransform={(url) => {
                if (url.startsWith("gyra-file://")) return url;
                return sanitizeLinkHref(url) ? url : "";
              }}
              components={{
                p: ({ children }) => <p className="leading-[1.68] break-words">{children}</p>,
                ul: ({ children }) => <ul className="list-disc pl-5 space-y-1 min-w-0">{children}</ul>,
                ol: ({ children }) => <ol className="list-decimal pl-5 space-y-1 min-w-0">{children}</ol>,
                li: ({ children }) => <li className="min-w-0 break-words">{children}</li>,
                h1: ({ children }) => <h3 className="text-[17px] font-semibold pt-1 break-words">{children}</h3>,
                h2: ({ children }) => <h3 className="text-[16px] font-semibold pt-1 break-words">{children}</h3>,
                h3: ({ children }) => <h4 className="text-[14.5px] font-semibold pt-0.5 break-words">{children}</h4>,
                blockquote: ({ children }) => (
                  <blockquote
                    className={`my-2.5 rounded-xl border-l-2 px-3.5 py-2 text-[13.5px] ${
                      dark
                        ? "border-sky-400/50 bg-white/[0.03] text-[#D4D8E2]"
                        : "border-[#2563EB]/50 bg-[#F5F4EF] text-[#262C36]"
                    }`}
                  >
                    {children}
                  </blockquote>
                ),
                a: ({ href, children }) => {
                  const unwrappedLabel =
                    Array.isArray(children) &&
                    children.length === 1 &&
                    typeof children[0] === "string"
                      ? children[0]
                      : children;
                  return (
                    <ActionableUrlAnchor
                      href={href || ""}
                      label={unwrappedLabel}
                      dark={dark}
                      onOpenPreview={() => onOpenTab("preview")}
                      onOpenFile={onOpenFile}
                    />
                  );
                },
                table: ({ children }) => (
                  <div
                    className={`table-scroll-wrapper my-3 border ${
                      dark
                        ? "border-white/[0.11] bg-[#0D0E13]"
                        : "border-[#D8D3C9] bg-white"
                    }`}
                  >
                    <table className="w-full min-w-[460px] border-collapse text-left text-[12.5px] leading-snug tabular-nums">
                      {children}
                    </table>
                  </div>
                ),
                thead: ({ children }) => (
                  <thead
                    className={`border-b text-[11.5px] font-semibold ${
                      dark
                        ? "border-white/[0.1] bg-white/[0.04] text-[#E4E7EE]"
                        : "border-[#DDD8CE] bg-[#F6F5F0] text-[#181C24]"
                    }`}
                  >
                    {children}
                  </thead>
                ),
                tbody: ({ children }) => (
                  <tbody
                    className={
                      dark
                        ? "divide-y divide-white/[0.06] [&>tr:nth-child(even)]:bg-white/[0.025]"
                        : "divide-y divide-[#E7E3DA] [&>tr:nth-child(even)]:bg-[#FAF9F6]"
                    }
                  >
                    {children}
                  </tbody>
                ),
                tr: ({ children }) => (
                  <tr className={dark ? "hover:bg-white/[0.04]" : "hover:bg-black/[0.025]"}>
                    {children}
                  </tr>
                ),
                th: ({ children }) => (
                  <th className="min-w-[110px] px-3 py-2 font-semibold align-top">
                    {children}
                  </th>
                ),
                td: ({ children }) => (
                  <td className="min-w-[110px] px-3 py-2 align-top break-words">
                    {children}
                  </td>
                ),
                pre: ({ node, children }) => {
                  // Extract raw code + language directly from HAST <pre><code class="language-...">
                  const codeEl = node?.children?.[0] as
                    | {
                        type?: string;
                        tagName?: string;
                        properties?: { className?: unknown };
                        children?: Array<{ type?: string; value?: string }>;
                      }
                    | undefined;
                  if (codeEl && codeEl.tagName === "code") {
                    const clsList = Array.isArray(codeEl.properties?.className)
                      ? codeEl.properties.className.map(String)
                      : typeof codeEl.properties?.className === "string"
                        ? [codeEl.properties.className]
                        : [];
                    const langClass = clsList.find((c) => c.startsWith("language-")) || "";
                    const lang = langClass.replace(/^language-/, "");
                    const rawCode = (codeEl.children ?? [])
                      .map((c) => (typeof c.value === "string" ? c.value : ""))
                      .join("")
                      .replace(/\n$/, "");
                    return <CodeBlock language={lang} code={rawCode} />;
                  }

                  if (isValidElement(children)) {
                    const childProps = children.props as {
                      className?: string;
                      children?: unknown;
                    };
                    const lang = (childProps.className || "").replace(/^language-/, "");
                    const rawCode = String(childProps.children ?? "").replace(/\n$/, "");
                    return <CodeBlock language={lang} code={rawCode} />;
                  }

                  return <CodeBlock code={String(children ?? "").replace(/\n$/, "")} />;
                },
                code: ({ className, children }) => {
                  const textVal = String(children ?? "").replace(/\n$/, "");
                  if (className && className.startsWith("language-")) {
                    return (
                      <CodeBlock
                        language={className.replace(/^language-/, "")}
                        code={textVal}
                      />
                    );
                  }
                  return (
                    <InlineCodePill
                      value={textVal}
                      dark={dark}
                      knownFiles={knownFileSet}
                      projectSlug={projectSlug}
                      onOpenFile={onOpenFile}
                      onOpenPreview={() => onOpenTab("preview")}
                    />
                  );
                },
              }}
            >
              {normalizedSummary}
            </ReactMarkdown>
            {isSummaryAnimating && (
              <span
                aria-hidden="true"
                className={`inline-block h-3.5 w-1.5 animate-pulse rounded-xs align-baseline ${
                  dark ? "bg-sky-400/80" : "bg-sky-600/80"
                }`}
              />
            )}

            {run.status === "error" && (onRetryPrompt || onOpenModelManager) && (
              <div className="flex flex-wrap items-center gap-2 pt-1.5">
                {onRetryPrompt && (
                  <button
                    type="button"
                    onClick={() => onRetryPrompt(run.prompt, run.mode)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12px] font-semibold cursor-pointer transition-colors ${subtleLine} ${
                      dark ? "bg-white/[0.04] hover:bg-white/[0.09]" : "bg-zinc-100 hover:bg-zinc-200"
                    }`}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Retry</span>
                  </button>
                )}
                {onOpenModelManager &&
                  /API key|Model Manager|quota|503|allowance|credits/i.test(run.summary) && (
                    <button
                      type="button"
                      onClick={onOpenModelManager}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[12px] font-semibold cursor-pointer transition-colors ${primaryBtn}`}
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>Connect API Key</span>
                    </button>
                  )}
              </div>
            )}
          </div>
        )}

        {/* Dynamic Validated GenUI Presentation Blocks (Recharts, DataTable, Comparison, QA, Artifacts, EnvSetup) */}
        {run.genUiBlocks && run.genUiBlocks.length > 0 && (
          <DynamicGenUiBlocks
            blocks={run.genUiBlocks}
            dark={dark}
            projectSlug={projectSlug}
            knownFiles={knownFileSet}
            onOpenFile={onOpenFile}
            onOpenPreview={() => onOpenTab("preview")}
          />
        )}

        {/* Non-Forge directions keep inline previews right under prose */}
        {variant !== "forge" &&
          showInlinePreviews &&
          run.inlinePreviews &&
          run.inlinePreviews.length > 0 && (
            <InlineAgentPreviewCards
              previews={run.inlinePreviews}
              dark={dark}
              knownFiles={knownFileSet}
              projectSlug={projectSlug}
              onOpenBrowser={onOpenBrowser}
              onOpenTerminal={(cmd) => {
                if (onOpenTerminal) onOpenTerminal(cmd);
                else onOpenTab("terminal");
              }}
              onOpenPreview={() => onOpenTab("preview")}
              onOpenFile={onOpenFile}
              onOpenDeploy={onOpenDeploy}
              onOpenConnectors={onOpenConnectors}
              onToggleConnector={onToggleConnector}
              onOpenCrawler={onOpenCrawler}
              onRunTerminalCommand={onRunTerminalCommand}
            />
          )}

        {/* Clean Verification Checks Breakdown (shown in Dev Details or when no inline security/browser previews) */}
        {run.qaChecks &&
          run.qaChecks.length > 0 &&
          !isVisuallyRunning &&
          (clarityMode === "dev" || !run.inlinePreviews?.length) && (
            <div className={`rounded-xl border px-3 py-2.5 space-y-1.5 ${surface}`}>
              <div className="flex items-center justify-between gap-2 text-[11.5px]">
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <ShieldCheck className={`h-3.5 w-3.5 ${statusDone}`} />
                  <span>Verification Checks</span>
                </span>
                <span className={`font-mono text-[10.5px] font-semibold tabular-nums ${statusDone}`}>
                  {run.qaChecks.filter((q) => q.status === "pass").length}/{run.qaChecks.length} passed
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1 text-[11.5px]">
                {run.qaChecks.map((qc) => {
                  const isWarn = qc.status === "warn";
                  return (
                    <div key={qc.id} className="flex items-center justify-between gap-1.5 min-w-0">
                      <span className="inline-flex items-center gap-1.5 truncate font-medium">
                        {isWarn ? (
                          <AlertTriangle className={`h-3 w-3 shrink-0 ${statusWarn}`} />
                        ) : (
                          <Check className={`h-3 w-3 shrink-0 ${statusDone}`} />
                        )}
                        <span className="truncate">{qc.label}</span>
                      </span>
                      <span
                        className={`shrink-0 font-mono text-[10.5px] font-medium tabular-nums ${
                          isWarn ? statusWarn : muted
                        }`}
                      >
                        {qc.detail}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
      </div>

      {/* 4. UNIFIED Suggested Patches + Apply All Together + Review Bundle */}
      {run.diffSuggestions.length > 0 && (
        <div className={`overflow-hidden rounded-2xl border transition-colors ${surface}`}>
          {/* Unified Batch Action Header (Apply All Together + Review side-by-side) */}
          <div
            className={`flex flex-wrap items-center justify-between gap-2.5 border-b px-3.5 py-2.5 ${subtleLine} ${
              dark ? "bg-white/[0.025]" : "bg-[#F7F5F0]"
            }`}
          >
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-2">
                <Layers className={`h-3.5 w-3.5 shrink-0 ${allPatchesApplied ? statusDone : accentText}`} />
                <span className="text-[12.5px] font-semibold">
                  {allPatchesApplied
                    ? `All ${totalPatchCount} patches applied`
                    : `${totalPatchCount} suggested ${totalPatchCount === 1 ? "patch" : "patches"}`}
                </span>
                <span className="font-mono text-[11px] font-semibold tabular-nums space-x-1">
                  <span className={statusDone}>+{patchAdditions}</span>
                  <span className={statusErr}>-{patchDeletions}</span>
                </span>
              </div>
              <div className={`font-mono text-[10.5px] font-medium tabular-nums ${muted}`}>
                {changedFiles.length} workspace {changedFiles.length === 1 ? "file" : "files"} modified
                {appliedPatchCount > 0 && !allPatchesApplied
                  ? ` · ${appliedPatchCount}/${totalPatchCount} applied`
                  : ""}
              </div>
            </div>

            {/* Cohesive Review + Apply Together controls */}
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => onOpenDiff(run.diffSuggestions[0]?.filePath ?? changedFiles[0]?.file.path)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-semibold cursor-pointer transition-colors whitespace-nowrap ${subtleLine} ${
                  dark ? "bg-white/[0.04] hover:bg-white/[0.09]" : "bg-white hover:bg-[#EFECE5]"
                }`}
              >
                <FileDiff className="h-3.5 w-3.5" />
                <span>Review Diff</span>
              </button>

              <button
                type="button"
                onClick={handleToggleAllPatches}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11.5px] font-semibold cursor-pointer transition-all active:scale-[0.98] whitespace-nowrap ${
                  allPatchesApplied
                    ? dark
                      ? "border border-emerald-400/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                      : "border border-emerald-700/35 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                    : primaryBtn
                }`}
              >
                {allPatchesApplied ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    <span>Applied</span>
                    <RotateCcw className="ml-0.5 h-3 w-3 opacity-80" />
                  </>
                ) : (
                  <span>
                    {totalPatchCount > 1
                      ? `Apply all (${totalPatchCount - appliedPatchCount})`
                      : "Apply patch"}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Divided Patch Items inside the unified card */}
          <div className={`divide-y ${dark ? "divide-white/[0.08]" : "divide-[#E4E0D7]"}`}>
            {run.diffSuggestions.map((diff) => {
              const isApplied = Boolean(appliedDiffIds[diff.id]);
              const isOpen = Boolean(expandedDiffs[diff.id]);

              return (
                <div key={diff.id}>
                  <div className="flex items-center justify-between gap-2.5 px-3.5 py-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedDiffs((prev) => ({ ...prev, [diff.id]: !prev[diff.id] }))
                      }
                      className="flex min-w-0 flex-1 items-start gap-2 text-left cursor-pointer group"
                    >
                      <span className="mt-0.5 shrink-0">
                        <FileTypeIcon path={diff.filePath} size={15} dark={dark} />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[12.5px] font-semibold leading-snug group-hover:underline">
                            {diff.title}
                          </span>
                          {isOpen ? (
                            <ChevronDown className={`h-3 w-3 shrink-0 ${muted}`} />
                          ) : (
                            <ChevronRight className={`h-3 w-3 shrink-0 ${muted}`} />
                          )}
                        </div>
                        <div className={`mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] font-medium tabular-nums ${muted}`}>
                          <span className="truncate">{diff.filePath}</span>
                          <span>·</span>
                          <span className={statusDone}>+{diff.additions}</span>
                          <span className={statusErr}>-{diff.deletions}</span>
                        </div>
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          isApplied
                            ? onRevertDiffSuggestion(diff)
                            : onApplyDiffSuggestion(diff)
                        }
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                          isApplied
                            ? dark
                              ? "border-emerald-400/35 bg-emerald-500/12 text-emerald-300"
                              : "border-emerald-700/30 bg-emerald-50 text-emerald-800"
                            : `${subtleLine} ${muted} hover:text-current`
                        }`}
                      >
                        {isApplied ? (
                          <>
                            <Check className="h-3 w-3" />
                            <span>Applied</span>
                          </>
                        ) : (
                          <span>Apply</span>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => onOpenDiff(diff.filePath)}
                        title={`Inspect diff for ${diff.filePath}`}
                        aria-label={`Inspect diff for ${diff.filePath}`}
                        className={`rounded-md p-1.5 cursor-pointer transition-colors ${muted} hover:text-current`}
                      >
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {isOpen && (
                    <div className={`border-t ${subtleLine}`}>
                      <p className={`px-3.5 py-2 text-[11.5px] leading-snug ${muted}`}>
                        {diff.rationale}
                      </p>
                      <div
                        className={`overflow-x-auto border-t py-1.5 font-mono text-[11px] leading-[1.6] ${subtleLine} ${
                          dark ? "bg-[#080A0E]" : "bg-[#FAF9F6]"
                        }`}
                      >
                        {diff.previewLines.map((line, i) => (
                          <div
                            key={`${diff.id}-${i}`}
                            className={`flex px-3 ${
                              line.type === "add"
                                ? dark
                                  ? "bg-emerald-500/15 text-emerald-300"
                                  : "bg-emerald-500/12 text-emerald-900"
                                : line.type === "del"
                                  ? dark
                                    ? "bg-rose-500/15 text-rose-300"
                                    : "bg-rose-500/12 text-rose-900"
                                  : muted
                            }`}
                          >
                            <span className="w-7 shrink-0 select-none pr-2 text-right opacity-60 tabular-nums">
                              {line.lineNum}
                            </span>
                            <span className="w-4 shrink-0 select-none font-bold">
                              {line.type === "add" ? "+" : line.type === "del" ? "-" : " "}
                            </span>
                            <span className="whitespace-pre">{line.content}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* In Forge, tuck 1-Click Time-Travel Checkpoints cleanly into the Review card footer (no extra stacked box) */}
          {variant === "forge" && checkpoints.length > 0 && onRestoreCheckpoint && (
            <div
              className={`flex flex-wrap items-center justify-between gap-2 border-t px-3.5 py-2 text-[11px] ${subtleLine} ${
                dark ? "bg-white/[0.015]" : "bg-[#FAF9F6]"
              }`}
            >
              <span className={`inline-flex items-center gap-1.5 font-medium ${muted}`}>
                <History className="h-3.5 w-3.5" />
                <span>Undo / Restore</span>
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {checkpoints.map((cp) => {
                  const active = cp.id === activeCheckpointId;
                  return (
                    <button
                      key={cp.id}
                      type="button"
                      onClick={() => onRestoreCheckpoint(cp.id)}
                      title={cp.note}
                      className={`rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-medium cursor-pointer transition-colors ${
                        active
                          ? dark
                            ? "border-sky-400/50 bg-sky-500/15 text-sky-200 font-semibold"
                            : "border-[#2563EB]/40 bg-sky-50 text-[#1D4ED8] font-semibold"
                          : `${subtleLine} ${muted} hover:text-current`
                      }`}
                    >
                      {cp.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Pillar 3 (Forge): Clean Live Preview & AI Brain Tool Action Cards (streams live mid-run as soon as ready!) */}
      {variant === "forge" &&
        showInlinePreviews &&
        run.inlinePreviews &&
        run.inlinePreviews.length > 0 && (
          <InlineAgentPreviewCards
            previews={run.inlinePreviews}
            dark={dark}
            knownFiles={knownFileSet}
            projectSlug={projectSlug}
            onOpenBrowser={onOpenBrowser}
            onOpenTerminal={(cmd) => {
              if (onOpenTerminal) onOpenTerminal(cmd);
              else onOpenTab("terminal");
            }}
            onOpenPreview={() => onOpenTab("preview")}
            onOpenFile={onOpenFile}
            onOpenDeploy={onOpenDeploy}
            onOpenConnectors={onOpenConnectors}
            onToggleConnector={onToggleConnector}
            onOpenCrawler={onOpenCrawler}
            onRunTerminalCommand={onRunTerminalCommand}
          />
        )}

      {/* Standalone Checkpoints Strip only for non-Forge or when an editing turn has no Review bundle */}
      {checkpoints.length > 0 &&
        onRestoreCheckpoint &&
        (variant !== "forge" || (run.diffSuggestions.length === 0 && Boolean(primaryEditedStep))) && (
          <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[11.5px] ${surface}`}>
            <span className={`inline-flex items-center gap-1.5 font-semibold ${muted}`}>
              <History className="h-3.5 w-3.5" />
              <span>Checkpoints</span>
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {checkpoints.map((cp) => {
                const active = cp.id === activeCheckpointId;
                return (
                  <button
                    key={cp.id}
                    type="button"
                    onClick={() => onRestoreCheckpoint(cp.id)}
                    title={cp.note}
                    className={`rounded-lg border px-2 py-0.5 font-mono text-[10.5px] font-medium cursor-pointer transition-colors ${
                      active
                        ? dark
                          ? "border-sky-400/55 bg-sky-500/18 text-sky-200 font-semibold"
                          : "border-[#134A6B]/45 bg-sky-50 text-[#0F4C75] font-semibold"
                        : `${subtleLine} ${muted} hover:text-current`
                    }`}
                  >
                    {cp.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

      {/* Quiet Deliverables (omitted in Forge when inline Live Preview card already covers it to avoid clutter) + Subtle Feedback Row */}
      <div className="space-y-2 pt-0.5">
        {(variant !== "forge" || !run.inlinePreviews?.length) && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px]">
            {run.deliverables.map((d) => (
              <button
                key={d.label}
                type="button"
                onClick={() => {
                  if (d.path) onOpenFile(d.path);
                  onOpenTab(d.tab);
                }}
                className={`inline-flex items-center gap-1.5 cursor-pointer transition-colors hover:underline ${accentText}`}
              >
                {d.tab === "browser" ? (
                  <Globe className="h-3.5 w-3.5 shrink-0" />
                ) : d.tab === "preview" ? (
                  <Eye className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <FileTypeIcon path={d.path ?? d.label} size={14} dark={dark} />
                )}
                <span className="font-semibold">{d.label}</span>
                <span className={`font-mono text-[10.5px] font-medium ${muted}`}>· {d.meta}</span>
              </button>
            ))}
          </div>
        )}

        {/* Minimal ghost feedback bar matching reference screenshots */}
        <div className={`flex items-center gap-1 pt-0.5 text-[11px] ${muted}`}>
          <button
            type="button"
            onClick={() => {
              void copyTextWithFallback(run.summary).then((ok) => {
                if (ok) {
                  setCopiedSummary(true);
                  window.setTimeout(() => setCopiedSummary(false), 2000);
                }
              });
            }}
            title="Copy response"
            aria-label="Copy response summary"
            className={`flex h-6 w-6 items-center justify-center rounded cursor-pointer transition-colors ${
              dark ? "hover:bg-white/[0.07] hover:text-white" : "hover:bg-black/[0.06] hover:text-black"
            }`}
          >
            {copiedSummary ? <Check className={`h-3 w-3 ${statusDone}`} /> : <Copy className="h-3 w-3" />}
          </button>
          <button
            type="button"
            onClick={() => setFeedback((prev) => (prev === "up" ? null : "up"))}
            title="Helpful response"
            aria-label="Mark response helpful"
            className={`flex h-6 w-6 items-center justify-center rounded cursor-pointer transition-colors ${
              feedback === "up"
                ? statusDone
                : dark
                  ? "hover:bg-white/[0.07] hover:text-white"
                  : "hover:bg-black/[0.06] hover:text-black"
            }`}
          >
            <ThumbsUp className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => setFeedback((prev) => (prev === "down" ? null : "down"))}
            title="Needs improvement"
            aria-label="Mark response needs improvement"
            className={`flex h-6 w-6 items-center justify-center rounded cursor-pointer transition-colors ${
              feedback === "down"
                ? statusErr
                : dark
                  ? "hover:bg-white/[0.07] hover:text-white"
                  : "hover:bg-black/[0.06] hover:text-black"
            }`}
          >
            <ThumbsDown className="h-3 w-3" />
          </button>
          <span className="ml-1 tabular-nums">{run.startedAt}</span>
        </div>
      </div>
    </div>
  );
}
