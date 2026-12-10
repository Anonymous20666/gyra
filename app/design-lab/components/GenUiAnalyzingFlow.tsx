"use client";

import { isValidElement, useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  AlertTriangle,
  Brain,
  Bug,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  FileDiff,
  FolderSearch,
  Globe,
  History,
  Layers,
  Loader2,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Square,
  Terminal,
  ThumbsDown,
  ThumbsUp,
  XCircle,
} from "lucide-react";
import CodeBlock from "@/app/components/CodeBlock";
import { diffLines } from "@/app/lib/coding/diff";
import {
  copyTextWithFallback,
  createRemarkSmartLinksPlugin,
  formatCompactUrlDisplay,
  isLocalWorkspacePreviewUrl,
  normalizeStreamingMarkdown,
  sanitizeLinkHref,
} from "@/app/lib/coding/messageFormatting";
import { FileTypeIcon } from "./BrandFileIcons";
import { DynamicGenUiBlocks, LiveApprovalGateCard } from "./DynamicGenUiBlocks";
import { InlineAgentPreviewCards } from "./InlineAgentPreviewCards";
import {
  ActionableUrlAnchor,
  InlineCodePill,
  SmartLinkifiedText,
} from "./SmartLinkifiedText";
import {
  deriveChronologicalTimeline,
  workspaceClientHeaders,
} from "../data/liveWorkspaceAdapter";
import {
  getChangedFiles,
  type AgentInlinePreview,
  type AgentRun,
  type AgentTimelineItem,
  type DiffSuggestion,
  type StageTab,
  type WorkspaceCheckpoint,
  type WorkspaceFile,
} from "../data/prototypeEngine";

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

/**
 * Extracts a concise 1-line intent summary from a live or completed reasoning trace
 * so `Thought` rows stay razor-clean single-line items until tapped.
 */
function summarizeThoughtOneLine(rawText: string): string {
  const cleaned = rawText
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[*#_`>]+/g, "")
    .trim();
  if (!cleaned) return "Analyzing context…";

  const lines = cleaned
    .split(/\n+/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  const candidate = lines[lines.length - 1] || lines[0] || cleaned;
  const firstSentence = candidate.split(/(?<=[.!?])\s+/)[0] || candidate;
  return firstSentence.length > 110 ? `${firstSentence.slice(0, 109)}…` : firstSentence;
}

interface ParsedUnifiedDiffLine {
  kind: "add" | "del" | "ctx";
  lineNo: string;
  content: string;
}

function buildUnifiedDiffPreviewLines(params: {
  unifiedDiff?: string;
  fileObj?: WorkspaceFile;
  streamingCode?: string;
}): { lines: ParsedUnifiedDiffLine[]; additions: number; deletions: number } {
  const { unifiedDiff, fileObj, streamingCode } = params;

  // 1. Parse explicit unified diff from backend tool execution (`--- / +++ / @@ / - / + /  `)
  if (unifiedDiff && unifiedDiff.trim().length > 0) {
    const out: ParsedUnifiedDiffLine[] = [];
    let oldLine = 1;
    let newLine = 1;
    let adds = 0;
    let dels = 0;

    for (const rawLine of unifiedDiff.split("\n")) {
      if (
        rawLine.startsWith("--- ") ||
        rawLine.startsWith("+++ ") ||
        rawLine.startsWith("Index:") ||
        rawLine.startsWith("===")
      ) {
        continue;
      }
      const hunkMatch = /^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/.exec(rawLine);
      if (hunkMatch) {
        oldLine = Number(hunkMatch[1]);
        newLine = Number(hunkMatch[2]);
        continue;
      }
      if (rawLine.startsWith("+")) {
        adds += 1;
        out.push({
          kind: "add",
          lineNo: String(newLine++),
          content: rawLine.slice(1),
        });
      } else if (rawLine.startsWith("-")) {
        dels += 1;
        out.push({
          kind: "del",
          lineNo: String(oldLine++),
          content: rawLine.slice(1),
        });
      } else if (rawLine.startsWith(" ")) {
        out.push({
          kind: "ctx",
          lineNo: String(newLine),
          content: rawLine.slice(1),
        });
        oldLine += 1;
        newLine += 1;
      }
    }

    if (out.length > 0) {
      return { lines: out, additions: adds, deletions: dels };
    }
  }

  // 2. Live streaming code preview while write_file / edit_file arguments are actively streaming
  if (streamingCode && streamingCode.trim().length > 0) {
    const rawLines = streamingCode.split("\n");
    const lines: ParsedUnifiedDiffLine[] = rawLines.map((line, idx) => ({
      kind: "add",
      lineNo: String(idx + 1),
      content: line,
    }));
    return { lines, additions: lines.length, deletions: 0 };
  }

  // 3. Fallback: compute real LCS unified diff between fileObj.originalContent and fileObj.content
  if (fileObj && fileObj.content !== fileObj.originalContent) {
    const ops = diffLines(fileObj.originalContent || "", fileObj.content || "");
    const allFlat: Array<ParsedUnifiedDiffLine & { changed: boolean }> = [];
    let oldL = 1;
    let newL = 1;
    let adds = 0;
    let dels = 0;

    for (const op of ops) {
      for (const l of op.lines) {
        if (op.type === "equal") {
          allFlat.push({ kind: "ctx", lineNo: String(newL), content: l, changed: false });
          oldL += 1;
          newL += 1;
        } else if (op.type === "delete") {
          dels += 1;
          allFlat.push({ kind: "del", lineNo: String(oldL++), content: l, changed: true });
        } else {
          adds += 1;
          allFlat.push({ kind: "add", lineNo: String(newL++), content: l, changed: true });
        }
      }
    }

    // Keep changed lines plus 2 lines of surrounding context
    const keepIdx = new Set<number>();
    allFlat.forEach((item, idx) => {
      if (item.changed) {
        for (let k = Math.max(0, idx - 2); k <= Math.min(allFlat.length - 1, idx + 2); k++) {
          keepIdx.add(k);
        }
      }
    });
    const filtered = allFlat
      .filter((_, idx) => keepIdx.has(idx))
      .map(({ kind, lineNo, content }) => ({ kind, lineNo, content }));

    if (filtered.length > 0) {
      return { lines: filtered, additions: adds, deletions: dels };
    }
  }

  // 4. Newly created file with identical originalContent/content snapshot
  if (fileObj?.content) {
    const rawLines = fileObj.content.split("\n");
    return {
      lines: rawLines.map((line, idx) => ({
        kind: "add",
        lineNo: String(idx + 1),
        content: line,
      })),
      additions: rawLines.length,
      deletions: 0,
    };
  }

  return { lines: [], additions: 0, deletions: 0 };
}

function InlineCompactSourcesCard({
  artifact,
  dark,
  onOpenPreview,
  onOpenFile,
}: {
  artifact: Extract<AgentInlinePreview, { kind: "url_result" | "crawler" }>;
  dark: boolean;
  onOpenPreview: () => void;
  onOpenFile: (path: string) => void;
}) {
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  const handleCopy = async (url: string) => {
    const full =
      url.startsWith("/") && typeof window !== "undefined"
        ? `${window.location.origin}${url}`
        : url;
    const ok = await copyTextWithFallback(full);
    if (ok) {
      setCopiedUrl(url);
      window.setTimeout(() => setCopiedUrl((prev) => (prev === url ? null : prev)), 2000);
    }
  };

  const wellClass = dark
    ? "border-white/[0.08] bg-[#0E1015] text-[#E4E7EE]"
    : "border-black/[0.08] bg-[#FAF9F6] text-[#0C0E12]";
  const muted = dark ? "text-[#8E94A2]" : "text-[#525A68]";

  if (artifact.kind === "crawler") {
    const safeHref = sanitizeLinkHref(artifact.url);
    return (
      <div className={`mt-1.5 ml-5 overflow-hidden rounded-xl border px-3 py-2 text-[12px] ${wellClass}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            {safeHref ? (
              <ActionableUrlAnchor
                href={safeHref.safeHref}
                label={artifact.domain || safeHref.safeHref}
                dark={dark}
                onOpenPreview={onOpenPreview}
                onOpenFile={onOpenFile}
              />
            ) : (
              <span className="font-mono text-[11.5px]">{artifact.domain}</span>
            )}
            <span className={`ml-2 font-mono text-[11px] ${muted}`}>
              {artifact.pagesCrawled} page(s) · {artifact.tokensSavedPct}% noise stripped
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {safeHref && (
              <button
                type="button"
                onClick={() => void handleCopy(safeHref.safeHref)}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                  dark
                    ? "border-white/[0.1] bg-white/[0.04] text-zinc-300 hover:text-white"
                    : "border-black/[0.1] bg-white text-zinc-700 hover:text-black"
                }`}
              >
                {copiedUrl === safeHref.safeHref ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-400" />
                    <span>Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    <span>Copy URL</span>
                  </>
                )}
              </button>
            )}
            {safeHref && (
              <a
                href={safeHref.safeHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-md bg-[#2563EB] px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-[#1D4ED8]"
              >
                <span>Open Link</span>
                <ExternalLink className="h-2.5 w-2.5" />
              </a>
            )}
          </div>
        </div>
        {artifact.savedFilePath && (
          <div className={`mt-1 font-mono text-[11px] ${muted}`}>
            Saved to{" "}
            <button
              type="button"
              onClick={() => onOpenFile(artifact.savedFilePath)}
              className={`underline underline-offset-2 cursor-pointer ${
                dark ? "text-sky-300" : "text-[#1D4ED8]"
              }`}
            >
              {artifact.savedFilePath}
            </button>
          </div>
        )}
      </div>
    );
  }

  const hits = artifact.items ?? [];
  if (hits.length === 0) return null;

  return (
    <div className={`mt-1.5 ml-5 overflow-hidden rounded-xl border divide-y ${wellClass} ${
      dark ? "divide-white/[0.06]" : "divide-black/[0.06]"
    }`}>
      {hits.map((hit, idx) => {
        const safeHit = sanitizeLinkHref(hit.url);
        if (!safeHit) return null;
        const isCopied = copiedUrl === safeHit.safeHref;
        return (
          <div
            key={`${artifact.id}-${idx}`}
            className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-[11.5px]"
          >
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <Globe className={`h-3 w-3 shrink-0 ${muted}`} />
              <a
                href={safeHit.safeHref}
                target="_blank"
                rel="noopener noreferrer"
                title={safeHit.safeHref}
                className={`truncate font-medium hover:underline ${
                  dark ? "text-[#7DD3FC]" : "text-[#1D4ED8]"
                }`}
              >
                {hit.title}
              </a>
              <span className={`hidden sm:inline truncate font-mono text-[10.5px] ${muted}`}>
                {formatCompactUrlDisplay(safeHit.safeHref, 32).domain}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => void handleCopy(safeHit.safeHref)}
                aria-label={isCopied ? "Copied URL" : "Copy URL"}
                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium cursor-pointer ${
                  dark
                    ? "text-zinc-400 hover:bg-white/[0.07] hover:text-white"
                    : "text-zinc-600 hover:bg-black/[0.05] hover:text-black"
                }`}
              >
                {isCopied ? (
                  <>
                    <Check className="h-2.5 w-2.5 text-emerald-400" />
                    <span>Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-2.5 w-2.5" />
                    <span>Copy URL</span>
                  </>
                )}
              </button>
              <a
                href={safeHit.safeHref}
                target="_blank"
                rel="noopener noreferrer"
                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-semibold ${
                  dark
                    ? "text-sky-300 hover:bg-sky-500/15"
                    : "text-[#1D4ED8] hover:bg-blue-500/10"
                }`}
              >
                <span>Open Link</span>
                <ExternalLink className="h-2.5 w-2.5" />
              </a>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export interface GenUiAnalyzingFlowProps {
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
  onRetryRun?: (runId: string) => void;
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
  showInlinePreviews = true,
  projectSlug,
  onRetryRun,
  onRetryPrompt,
  onOpenModelManager,
}: GenUiAnalyzingFlowProps) {
  const isRunStreaming = run.status === "running";

  const knownFileSet = useMemo(() => new Set(Object.keys(files)), [files]);
  const remarkPlugins = useMemo(
    () => [
      remarkGfm,
      createRemarkSmartLinksPlugin({ knownFiles: knownFileSet, projectSlug }),
    ],
    [knownFileSet, projectSlug],
  );

  // Strictly ordered top-to-bottom chronological timeline (`seq: 1, 2, 3...`)
  const timeline = useMemo(() => deriveChronologicalTimeline(run), [run]);

  // Identify the latest file edit item so its inline red/green unified diff stays expanded and crisp
  const latestEditItemId = useMemo(() => {
    for (let i = timeline.length - 1; i >= 0; i--) {
      const it = timeline[i];
      if (it.kind === "tool" && it.toolCategory === "edit" && it.toolName !== "delete_file") {
        return it.id;
      }
    }
    return null;
  }, [timeline]);

  // Per-row interactive expand/collapse state
  const [expandedThoughtIds, setExpandedThoughtIds] = useState<Record<string, boolean>>({});
  const [expandedShellIds, setExpandedShellIds] = useState<Record<string, boolean>>({});
  const [expandedSourceIds, setExpandedSourceIds] = useState<Record<string, boolean>>({});
  const [editOpenOverrides, setEditOpenOverrides] = useState<Record<string, boolean>>({});
  const [showAllDiffLineIds, setShowAllDiffLineIds] = useState<Record<string, boolean>>({});
  const [copiedShellId, setCopiedShellId] = useState<string | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [feedback, setFeedback] = useState<"up" | "down" | null>(null);

  // Live elapsed timer for the bottom `Working` anchor while active
  const [workingTenths, setWorkingTenths] = useState<number>(1);
  useEffect(() => {
    if (!isRunStreaming) return;
    const started = Date.now();
    const iv = window.setInterval(() => {
      setWorkingTenths(Math.max(1, Math.round((Date.now() - started) / 100)));
    }, 150);
    return () => window.clearInterval(iv);
  }, [isRunStreaming, run.id]);

  // Editable Plan state (when in Plan mode waiting_approval)
  const [disabledPlanStepIds, setDisabledPlanStepIds] = useState<Record<string, boolean>>({});
  const [customPlanSteps, setCustomPlanSteps] = useState<
    Array<{ id: string; title: string; detail: string }>
  >([]);
  const [addingStep, setAddingStep] = useState(false);
  const [newStepDraft, setNewStepDraft] = useState("");
  const [expandedDiffs, setExpandedDiffs] = useState<Record<string, boolean>>({});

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

  const enabledPlanCount = planSteps.filter((s) => s.enabled).length;
  const changedFiles = getChangedFiles(files);
  const totalPatchCount = run.diffSuggestions.length;
  const appliedPatchCount = run.diffSuggestions.filter((d) => Boolean(appliedDiffIds[d.id])).length;
  const allPatchesApplied = totalPatchCount > 0 && appliedPatchCount === totalPatchCount;
  const patchAdditions = run.diffSuggestions.reduce((acc, d) => acc + d.additions, 0);
  const patchDeletions = run.diffSuggestions.reduce((acc, d) => acc + d.deletions, 0);

  const primaryText = dark ? "text-[#F4F4F6]" : "text-[#0C0E12]";
  const muted = dark ? "text-[#9298A5]" : "text-[#4A5260]";
  const subtleLine = dark ? "border-white/[0.08]" : "border-[#DCD7CE]";
  const statusDone = dark ? "text-emerald-400" : "text-emerald-700";
  const statusWarn = dark ? "text-amber-300" : "text-amber-700";
  const statusErr = dark ? "text-rose-400" : "text-rose-700";

  const surface =
    variant === "conductor"
      ? dark
        ? "bg-[#111722] border-white/[0.1]"
        : "bg-white border-slate-200"
      : dark
        ? "bg-[#121215] border-white/[0.09]"
        : "bg-white border-slate-200";

  const codeWell = dark
    ? "bg-[#090A0E] border-white/[0.09]"
    : "bg-[#F6F5F1] border-[#DBD6CC]";

  const primaryBtn =
    variant === "atelier"
      ? dark
        ? "bg-[#63A8CC] text-[#071017] hover:bg-[#77B8D9]"
        : "bg-[#134A6B] text-white hover:bg-[#0E3B57]"
      : "bg-[#2563EB] text-white hover:bg-[#1D4ED8]";

  const accentText = dark ? "text-[#60A5FA]" : "text-[#1D4ED8]";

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

  const renderMarkdownBlock = (rawMarkdown: string, isActivelyStreaming: boolean) => {
    const normalized = normalizeStreamingMarkdown(rawMarkdown, isActivelyStreaming);
    return (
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
                  dark ? "border-white/[0.11] bg-[#0D0E13]" : "border-[#D8D3C9] bg-white"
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
              <th className="min-w-[110px] px-3 py-2 font-semibold align-top">{children}</th>
            ),
            td: ({ children }) => (
              <td className="min-w-[110px] px-3 py-2 align-top break-words">{children}</td>
            ),
            pre: ({ node, children }) => {
              const codeEl = node?.children?.[0] as
                | {
                    tagName?: string;
                    properties?: { className?: unknown };
                    children?: Array<{ value?: string }>;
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
          {normalized}
        </ReactMarkdown>
      </div>
    );
  };

  const renderTimelineItem = (item: AgentTimelineItem) => {
    // 1. CHRONOLOGICAL THOUGHT ROW (`[Thought icon] Thought  <concise 1-line summary>`)
    if (item.kind === "thought") {
      const isOpen = Boolean(expandedThoughtIds[item.id]);
      const oneLineSummary = summarizeThoughtOneLine(item.text);
      const durationLabel =
        typeof item.durationSec === "number" && item.durationSec > 0
          ? `${item.durationSec.toFixed(1).replace(/\.0$/, "")}s`
          : null;

      return (
        <div
          key={item.id}
          data-timeline-seq={item.seq}
          data-timeline-kind="thought"
          className="w-full max-w-full min-w-0 space-y-1.5"
        >
          <button
            type="button"
            data-thought-pill="true"
            aria-expanded={isOpen}
            onClick={() =>
              setExpandedThoughtIds((prev) => ({ ...prev, [item.id]: !isOpen }))
            }
            className={`group flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1 text-left text-[12.5px] cursor-pointer select-none transition-colors touch-manipulation ${
              dark ? "hover:bg-white/[0.04]" : "hover:bg-black/[0.035]"
            }`}
          >
            <Brain
              className={`h-3.5 w-3.5 shrink-0 ${
                item.status === "streaming" ? accentText : muted
              }`}
              strokeWidth={1.8}
            />
            <span className={`shrink-0 font-semibold ${dark ? "text-[#D4D8E2]" : "text-[#1E2430]"}`}>
              Thought
            </span>
            {durationLabel && item.status !== "streaming" && (
              <span className={`shrink-0 font-mono text-[11px] tabular-nums ${muted}`}>
                · {durationLabel}
              </span>
            )}
            <span className={`min-w-0 flex-1 truncate text-[12px] ${muted}`}>
              {oneLineSummary}
            </span>
            {isOpen ? (
              <ChevronDown className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
            ) : (
              <ChevronRight className={`h-3.5 w-3.5 shrink-0 opacity-70 group-hover:opacity-100 ${muted}`} />
            )}
          </button>

          {isOpen && (
            <div
              data-thought-body="true"
              className={`ml-5 max-h-48 overflow-y-auto overflow-x-hidden rounded-xl border px-3 py-2.5 text-[12px] leading-relaxed whitespace-pre-wrap break-words ${codeWell} ${
                dark ? "text-[#D4D6DC]" : "text-[#2A303B]"
              }`}
            >
              <InlineCodeProse
                text={item.text}
                dark={dark}
                knownFiles={knownFileSet}
                projectSlug={projectSlug}
                onOpenFile={onOpenFile}
                onOpenPreview={() => onOpenTab("preview")}
              />
            </div>
          )}
        </div>
      );
    }

    // 2. CHRONOLOGICAL TOOL ROWS (Shell, Read/Glob/Grep, Research/Crawl, Edit/Write Diff, Preview/Browser, GenUI)
    if (item.kind === "tool") {
      // 2a. GenUI Visual Presentation Block
      if (item.toolCategory === "genui" && item.genUiBlock) {
        return (
          <div
            key={item.id}
            data-timeline-seq={item.seq}
            data-timeline-kind="genui"
            className="w-full max-w-full min-w-0"
          >
            <DynamicGenUiBlocks
              blocks={[item.genUiBlock]}
              dark={dark}
              projectSlug={projectSlug}
              knownFiles={knownFileSet}
              onOpenFile={onOpenFile}
              onOpenPreview={() => onOpenTab("preview")}
            />
          </div>
        );
      }

      // 2b. SHELL / TERMINAL ROW (`[>_ icon] Shell  <command truncated cleanly>`, click expands stdout/stderr)
      if (item.toolCategory === "shell") {
        const failed = item.status === "failed" || (item.exitCode !== undefined && item.exitCode !== 0);
        const hasOutput = Boolean(item.commandOutput && item.commandOutput.trim());
        const defaultExpanded = failed && hasOutput;
        const isOpen =
          item.id in expandedShellIds ? expandedShellIds[item.id] : defaultExpanded;

        return (
          <div
            key={item.id}
            data-timeline-seq={item.seq}
            data-timeline-kind="shell"
            className="w-full max-w-full min-w-0 space-y-1.5"
          >
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => {
                if (hasOutput) {
                  setExpandedShellIds((prev) => ({ ...prev, [item.id]: !isOpen }));
                } else if (onOpenTerminal) {
                  onOpenTerminal(item.command);
                } else {
                  onOpenTab("terminal");
                }
              }}
              className={`group flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1 text-left text-[12.5px] cursor-pointer transition-colors touch-manipulation ${
                dark ? "hover:bg-white/[0.04]" : "hover:bg-black/[0.035]"
              }`}
            >
              {item.status === "running" ? (
                <Loader2 className={`h-3.5 w-3.5 shrink-0 animate-spin ${accentText}`} />
              ) : (
                <Terminal
                  className={`h-3.5 w-3.5 shrink-0 ${failed ? statusErr : statusDone}`}
                  strokeWidth={1.85}
                />
              )}
              <span className={`shrink-0 font-semibold ${dark ? "text-[#D4D8E2]" : "text-[#1E2430]"}`}>
                {item.label}
              </span>
              <code className="min-w-0 flex-1 truncate font-mono text-[12px] opacity-90">
                {item.command || item.target}
              </code>
              {item.meta && (
                <span
                  className={`shrink-0 font-mono text-[10.5px] tabular-nums ${
                    failed ? statusErr : muted
                  }`}
                >
                  {item.meta}
                </span>
              )}
              {hasOutput &&
                (isOpen ? (
                  <ChevronDown className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
                ) : (
                  <ChevronRight className={`h-3.5 w-3.5 shrink-0 opacity-70 group-hover:opacity-100 ${muted}`} />
                ))}
            </button>

            {isOpen && hasOutput && (
              <div className={`ml-5 overflow-hidden rounded-xl border font-mono text-[11.5px] ${codeWell}`}>
                <div className={`flex items-center justify-between gap-2 border-b px-3 py-1.5 ${subtleLine}`}>
                  <span className="truncate font-semibold">
                    <span className={`mr-1.5 ${muted}`}>$</span>
                    {item.command || item.target}
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        void copyTextWithFallback(item.commandOutput ?? "").then((ok) => {
                          if (ok) {
                            setCopiedShellId(item.id);
                            window.setTimeout(
                              () => setCopiedShellId((prev) => (prev === item.id ? null : prev)),
                              2000,
                            );
                          }
                        });
                      }}
                      aria-label="Copy shell output"
                      className={`rounded p-1 cursor-pointer ${muted} hover:text-current`}
                    >
                      {copiedShellId === item.id ? (
                        <Check className={`h-3 w-3 ${statusDone}`} />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (onOpenTerminal) onOpenTerminal(item.command);
                        else onOpenTab("terminal");
                      }}
                      className={`rounded px-1.5 py-0.5 text-[10.5px] font-semibold cursor-pointer ${accentText} hover:underline`}
                    >
                      Terminal
                    </button>
                  </div>
                </div>
                <pre
                  className={`gyra-code-scroll max-h-48 overflow-auto px-3 py-2 whitespace-pre-wrap break-words leading-relaxed ${
                    failed ? statusErr : dark ? "text-[#D4D6DC]" : "text-[#1E232C]"
                  }`}
                >
                  <SmartLinkifiedText
                    text={item.commandOutput || ""}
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
        );
      }

      // 2c. EDIT / WRITE ROW + INLINE UNIFIED RED/GREEN DIFF CARD (capped at 15 lines + "Show All X Lines" + `<> Open <filename> >`)
      if (item.toolCategory === "edit") {
        const filePath = item.targetFile || item.target;
        const fileObj = filePath ? files[filePath] : undefined;
        const diffData = buildUnifiedDiffPreviewLines({
          unifiedDiff: item.unifiedDiff,
          fileObj,
          streamingCode: item.streamingCode,
        });
        const effAdds = item.additions ?? diffData.additions;
        const effDels = item.deletions ?? diffData.deletions;
        const defaultEditOpen =
          item.toolName !== "delete_file" &&
          (item.id === latestEditItemId || item.status === "running");
        const isEditOpen =
          item.id in editOpenOverrides ? editOpenOverrides[item.id] : defaultEditOpen;
        const showAllLines = Boolean(showAllDiffLineIds[item.id]);
        const MAX_INLINE_DIFF_LINES = 15;
        const visibleDiffLines = showAllLines
          ? diffData.lines
          : diffData.lines.slice(0, MAX_INLINE_DIFF_LINES);
        const hiddenLineCount = Math.max(0, diffData.lines.length - MAX_INLINE_DIFF_LINES);

        return (
          <div
            key={item.id}
            data-timeline-seq={item.seq}
            data-timeline-kind="edit"
            className="w-full max-w-full min-w-0 space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                aria-expanded={isEditOpen}
                onClick={() =>
                  setEditOpenOverrides((prev) => ({ ...prev, [item.id]: !isEditOpen }))
                }
                className={`group flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1 text-left text-[12.5px] cursor-pointer transition-colors touch-manipulation ${
                  dark ? "hover:bg-white/[0.04]" : "hover:bg-black/[0.035]"
                }`}
              >
                {item.status === "running" ? (
                  <Loader2 className={`h-3.5 w-3.5 shrink-0 animate-spin ${accentText}`} />
                ) : (
                  <Pencil className={`h-3.5 w-3.5 shrink-0 ${statusDone}`} strokeWidth={1.8} />
                )}
                <span className={`shrink-0 font-semibold ${dark ? "text-[#D4D8E2]" : "text-[#1E2430]"}`}>
                  {item.label}
                </span>
                <FileTypeIcon path={filePath || "file.ts"} size={13} dark={dark} />
                <span className="min-w-0 flex-1 truncate font-mono text-[12px] font-medium group-hover:underline">
                  {filePath}
                </span>
                {(effAdds > 0 || effDels > 0) && (
                  <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums space-x-1.5">
                    <span className={statusDone}>+{effAdds}</span>
                    <span className={statusErr}>-{effDels}</span>
                  </span>
                )}
                {diffData.lines.length > 0 &&
                  (isEditOpen ? (
                    <ChevronDown className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
                  ) : (
                    <ChevronRight className={`h-3.5 w-3.5 shrink-0 opacity-75 ${muted}`} />
                  ))}
              </button>
            </div>

            {isEditOpen && diffData.lines.length > 0 && (
              <div
                data-inline-diff-card="true"
                className={`ml-5 overflow-hidden rounded-xl border ${
                  dark ? "border-white/[0.1] bg-[#0B0C10]" : "border-[#D8D3C9] bg-white"
                }`}
              >
                {/* Unified Red / Green Diff Lines */}
                <div className="gyra-code-scroll overflow-x-auto py-1.5 font-mono text-[11.5px] leading-[1.6]">
                  {visibleDiffLines.map((line, idx) => (
                    <div
                      key={`${item.id}-dl-${idx}`}
                      className={`flex min-w-full w-max px-3 ${
                        line.kind === "add"
                          ? dark
                            ? "bg-emerald-500/14 text-emerald-200"
                            : "bg-emerald-500/12 text-emerald-950"
                          : line.kind === "del"
                            ? dark
                              ? "bg-rose-500/14 text-rose-200"
                              : "bg-rose-500/12 text-rose-950"
                            : muted
                      }`}
                    >
                      <span className="w-8 shrink-0 select-none pr-2.5 text-right opacity-55 tabular-nums">
                        {line.lineNo}
                      </span>
                      <span
                        className={`w-4 shrink-0 select-none font-bold ${
                          line.kind === "add"
                            ? statusDone
                            : line.kind === "del"
                              ? statusErr
                              : "opacity-40"
                        }`}
                      >
                        {line.kind === "add" ? "+" : line.kind === "del" ? "-" : " "}
                      </span>
                      <span className="whitespace-pre">{line.content}</span>
                    </div>
                  ))}
                </div>

                {/* "Show All X Lines" Expander */}
                {diffData.lines.length > MAX_INLINE_DIFF_LINES && (
                  <button
                    type="button"
                    onClick={() =>
                      setShowAllDiffLineIds((prev) => ({
                        ...prev,
                        [item.id]: !showAllLines,
                      }))
                    }
                    className={`flex w-full items-center justify-center gap-1.5 border-t py-1.5 text-[11.5px] font-medium cursor-pointer transition-colors ${subtleLine} ${
                      dark
                        ? "bg-white/[0.02] text-[#A8B0C0] hover:bg-white/[0.05] hover:text-white"
                        : "bg-[#FAF9F6] text-[#4A5260] hover:bg-[#F1EFEA] hover:text-[#0C0E12]"
                    }`}
                  >
                    <span>
                      {showAllLines
                        ? "Show First 15 Lines"
                        : `Show All ${diffData.lines.length} Lines (+${hiddenLineCount} more)`}
                    </span>
                    <ChevronDown
                      className={`h-3 w-3 transition-transform ${showAllLines ? "rotate-180" : ""}`}
                    />
                  </button>
                )}

                {/* Full-Width `<> Open <filename> >` Action Footer */}
                {filePath && (
                  <button
                    type="button"
                    onClick={() => onOpenFile(filePath)}
                    className={`flex w-full items-center justify-between gap-2 border-t px-3 py-2 text-left text-[12px] font-medium cursor-pointer transition-colors touch-manipulation ${subtleLine} ${
                      dark
                        ? "bg-[#11131A] text-[#D4D8E2] hover:bg-[#171A24] hover:text-white"
                        : "bg-[#F6F5F0] text-[#181C24] hover:bg-[#ECEAE2]"
                    }`}
                  >
                    <span className="inline-flex min-w-0 items-center gap-2">
                      <Code2 className={`h-3.5 w-3.5 shrink-0 ${accentText}`} />
                      <span className="truncate">
                        Open <span className="font-mono font-semibold">{filePath}</span>
                      </span>
                    </span>
                    <ChevronRight className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
                  </button>
                )}
              </div>
            )}
          </div>
        );
      }

      // 2d. READ / GLOB / GREP / RESEARCH / CRAWL / BROWSER / PREVIEW COMPACT ACTION ROW + INLINE ARTIFACT
      const RowIcon =
        item.toolCategory === "research"
          ? Search
          : item.toolCategory === "crawl"
            ? Bug
            : item.toolCategory === "browser"
              ? Globe
              : item.toolCategory === "preview"
                ? Eye
                : item.toolCategory === "search"
                  ? FolderSearch
                  : CheckCircle2;

      const hasCompactSources =
        showInlinePreviews &&
        item.inlineArtifact &&
        (item.inlineArtifact.kind === "crawler" ||
          (item.inlineArtifact.kind === "url_result" &&
            item.inlineArtifact.toolName === "web_search"));
      const sourcesOpen =
        item.id in expandedSourceIds ? expandedSourceIds[item.id] : true;

      const hasRichInlineCard =
        showInlinePreviews &&
        item.inlineArtifact &&
        !hasCompactSources;

      return (
        <div
          key={item.id}
          data-timeline-seq={item.seq}
          data-timeline-kind={item.toolCategory}
          className="w-full max-w-full min-w-0 space-y-1.5"
        >
          <div
            className={`flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1 text-[12.5px] transition-colors ${
              dark ? "hover:bg-white/[0.04]" : "hover:bg-black/[0.035]"
            }`}
          >
            {item.status === "running" ? (
              <Loader2 className={`h-3.5 w-3.5 shrink-0 animate-spin ${accentText}`} />
            ) : item.status === "failed" ? (
              <XCircle className={`h-3.5 w-3.5 shrink-0 ${statusErr}`} />
            ) : (
              <RowIcon
                className={`h-3.5 w-3.5 shrink-0 ${
                  item.toolCategory === "read" ? statusDone : accentText
                }`}
                strokeWidth={1.85}
              />
            )}

            <span className={`shrink-0 font-semibold ${dark ? "text-[#D4D8E2]" : "text-[#1E2430]"}`}>
              {item.label}
            </span>

            {/* Individual clickable file chips for `Read fileA.tsx, fileB.tsx` */}
            {item.readFiles && item.readFiles.length > 0 ? (
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                {item.readFiles.map((fp, fIdx) => (
                  <button
                    key={fp}
                    type="button"
                    onClick={() => onOpenFile(fp)}
                    className={`inline-flex max-w-full items-center gap-1 font-mono text-[12px] hover:underline cursor-pointer ${
                      dark ? "text-[#B8C0D0] hover:text-white" : "text-[#2A3240] hover:text-black"
                    }`}
                  >
                    <FileTypeIcon path={fp} size={12} dark={dark} />
                    <span className="truncate max-w-[200px] sm:max-w-[260px]">
                      {fp.split("/").pop() || fp}
                    </span>
                    {fIdx < item.readFiles!.length - 1 && (
                      <span className={muted}>,</span>
                    )}
                  </button>
                ))}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (hasCompactSources) {
                    setExpandedSourceIds((prev) => ({ ...prev, [item.id]: !sourcesOpen }));
                  } else if (item.targetFile) {
                    onOpenFile(item.targetFile);
                  } else if (item.targetUrl) {
                    if (isLocalWorkspacePreviewUrl(item.targetUrl)) onOpenTab("preview");
                    else onOpenBrowser(item.targetUrl);
                  } else {
                    onOpenTab(item.targetTab);
                  }
                }}
                className={`min-w-0 flex-1 truncate text-left font-mono text-[12px] cursor-pointer hover:underline ${
                  dark ? "text-[#B8C0D0]" : "text-[#2A3240]"
                }`}
              >
                {item.target}
              </button>
            )}

            {item.meta && (
              <span className={`shrink-0 font-mono text-[10.5px] tabular-nums ${muted}`}>
                {item.meta}
              </span>
            )}

            {hasCompactSources && (
              <button
                type="button"
                aria-expanded={sourcesOpen}
                onClick={() =>
                  setExpandedSourceIds((prev) => ({ ...prev, [item.id]: !sourcesOpen }))
                }
                className={`rounded p-0.5 cursor-pointer ${muted} hover:text-current`}
              >
                {sourcesOpen ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
              </button>
            )}
          </div>

          {/* Inline Compact Sources / Crawled Docs right at this exact step */}
          {hasCompactSources &&
            sourcesOpen &&
            item.inlineArtifact &&
            (item.inlineArtifact.kind === "url_result" ||
              item.inlineArtifact.kind === "crawler") && (
              <InlineCompactSourcesCard
                artifact={item.inlineArtifact}
                dark={dark}
                onOpenPreview={() => onOpenTab("preview")}
                onOpenFile={onOpenFile}
              />
            )}

          {/* Inline Live Preview / Browser / Tunnel / Deploy Card right at this exact step */}
          {hasRichInlineCard && item.inlineArtifact && (
            <div className="ml-5">
              <InlineAgentPreviewCards
                previews={[item.inlineArtifact]}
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
            </div>
          )}
        </div>
      );
    }

    // 3. CHRONOLOGICAL ASSISTANT PROSE / MARKDOWN ANSWER SEGMENT
    if (item.kind === "prose") {
      return (
        <div
          key={item.id}
          data-timeline-seq={item.seq}
          data-timeline-kind="prose"
          className="pt-1 w-full max-w-full min-w-0"
        >
          {renderMarkdownBlock(item.text, isRunStreaming && item.status === "streaming")}
        </div>
      );
    }

    // 4. CHRONOLOGICAL BOTTOM ERROR / INTERRUPTED BANNER (frozen below completed work, with Retry / Connect API Key)
    if (item.kind === "error") {
      const needsModelKey =
        onOpenModelManager &&
        /API key|Model Manager|quota|503|allowance|credits/i.test(item.message);

      return (
        <div
          key={item.id}
          data-timeline-seq={item.seq}
          data-timeline-kind="error"
          className={`mt-1 rounded-2xl border p-3.5 space-y-2.5 ${
            dark
              ? "border-rose-500/30 bg-rose-950/25 text-[#F4F4F6]"
              : "border-rose-300 bg-rose-50/80 text-[#0C0E12]"
          }`}
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className={`mt-0.5 h-4 w-4 shrink-0 ${statusErr}`} />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="text-[12.5px] font-semibold">
                {item.isStopped ? "Agent run stopped" : "Execution interrupted"}
              </div>
              {!item.isStopped && (
                <p className={`text-[12.5px] leading-relaxed break-words ${muted}`}>
                  <SmartLinkifiedText
                    text={item.message}
                    dark={dark}
                    knownFiles={knownFileSet}
                    projectSlug={projectSlug}
                    onOpenFile={onOpenFile}
                    onOpenPreview={() => onOpenTab("preview")}
                  />
                </p>
              )}
            </div>
          </div>

          {(onRetryRun || onRetryPrompt || needsModelKey) && (
            <div className="flex flex-wrap items-center gap-2 pl-6">
              {(onRetryRun || onRetryPrompt) && (
                <button
                  type="button"
                  onClick={() => {
                    if (onRetryRun) onRetryRun(run.id);
                    else if (onRetryPrompt) onRetryPrompt(run.prompt, run.mode);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12px] font-semibold cursor-pointer transition-colors touch-manipulation ${subtleLine} ${
                    dark
                      ? "bg-white/[0.06] hover:bg-white/[0.12] text-white"
                      : "bg-white hover:bg-zinc-100 text-zinc-900"
                  }`}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Retry</span>
                </button>
              )}
              {needsModelKey && (
                <button
                  type="button"
                  onClick={onOpenModelManager}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[12px] font-semibold cursor-pointer transition-colors touch-manipulation ${primaryBtn}`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Connect API Key</span>
                </button>
              )}
            </div>
          )}
        </div>
      );
    }

    return null;
  };

  return (
    <div className={`w-full max-w-full min-w-0 overflow-x-hidden space-y-2 ${primaryText}`}>
      {/* STRICT TOP-TO-BOTTOM CHRONOLOGICAL TIMELINE (`seq: 1, 2, 3...`) */}
      {timeline.map((item) => renderTimelineItem(item))}

      {/* Live Command / Operation Approval Gate (inline right above Working when awaiting user decision) */}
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

      {/* Editable Implementation Plan Gate (when paused in Plan mode) */}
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

      {/* ACTIVE `Working` ANCHOR — STRICTLY PINNED AT THE VERY BOTTOM WHILE STREAMING!
          Nothing (no preview cards, no source cards, no error banners, no timestamp/feedback footer)
          ever renders below `Working` while `isRunStreaming === true`. */}
      {isRunStreaming ? (
        <div
          data-gyra-working-anchor="true"
          className="flex items-center justify-between gap-2 pt-1.5 pb-0.5"
        >
          <div className="inline-flex items-center gap-2 px-2 py-1">
            <span className="relative flex h-2 w-2 shrink-0">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-sky-400 opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-sky-500" />
            </span>
            <span className={`text-[12.5px] font-medium ${accentText}`}>Working</span>
            <span className={`font-mono text-[11px] tabular-nums ${muted}`}>
              {(workingTenths / 10).toFixed(1)}s
            </span>
          </div>

          <button
            type="button"
            onClick={() => onStopRun(run.id)}
            className={`inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-600/40 px-2.5 py-1 text-[11px] font-semibold hover:bg-rose-500/12 cursor-pointer transition-colors touch-manipulation ${statusErr}`}
          >
            <Square className="h-2.5 w-2.5 fill-current" />
            <span>Stop</span>
          </button>
        </div>
      ) : (
        <>
          {/* Post-Completion Suggested Patches Bundle (never rendered while streaming) */}
          {run.diffSuggestions.length > 0 && (
            <div className={`overflow-hidden rounded-2xl border transition-colors ${surface}`}>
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
                  </div>
                </div>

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
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Post-Completion Verification Checks Summary */}
          {run.qaChecks && run.qaChecks.length > 0 && (
            <div className={`rounded-xl border px-3 py-2 text-[11.5px] ${surface}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <ShieldCheck className={`h-3.5 w-3.5 ${statusDone}`} />
                  <span>Verification Checks</span>
                </span>
                <span className={`font-mono text-[10.5px] font-semibold tabular-nums ${statusDone}`}>
                  {run.qaChecks.filter((q) => q.status === "pass").length}/{run.qaChecks.length} passed
                </span>
              </div>
            </div>
          )}

          {/* Post-Completion Checkpoints Strip (only when turn edited files) */}
          {checkpoints.length > 0 &&
            onRestoreCheckpoint &&
            timeline.some((it) => it.kind === "tool" && it.toolCategory === "edit") && (
              <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[11px] ${surface}`}>
                <span className={`inline-flex items-center gap-1.5 font-medium ${muted}`}>
                  <History className="h-3.5 w-3.5" />
                  <span>Restore checkpoint</span>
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

          {/* Message Timestamp & Feedback Footer — ONLY rendered AFTER stream completes (`!isRunStreaming`)! */}
          <div
            data-gyra-turn-footer="true"
            className={`flex items-center gap-1 pt-1 text-[11px] ${muted}`}
          >
            <button
              type="button"
              onClick={() => {
                void copyTextWithFallback(run.summary || run.errorMessage || "").then((ok) => {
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
            {typeof run.streamingMetrics?.ttftMs === "number" && (
              <button
                type="button"
                onClick={() => onOpenTab("eval")}
                className="ml-2 hidden sm:inline font-mono text-[10px] opacity-70 hover:opacity-100 hover:underline cursor-pointer"
              >
                TTFT {run.streamingMetrics.ttftMs}ms
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
