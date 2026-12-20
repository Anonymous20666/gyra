"use client";

import { isValidElement, memo, useEffect, useMemo, useState } from "react";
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
  Circle,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  FileDiff,
  FileText,
  FolderSearch,
  Globe,
  History,
  Layers,
  Loader2,
  Maximize2,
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
  extractEditedLineRange,
  formatCompactUrlDisplay,
  isLocalWorkspacePreviewUrl,
  normalizeStreamingMarkdown,
  sanitizeLinkHref,
} from "@/app/lib/coding/messageFormatting";
import { FileTypeIcon } from "./BrandFileIcons";
import {
  ChatMediaAttachmentStrip,
  extractChatMediaAttachments,
} from "./ChatMediaAttachmentStrip";
import { DynamicGenUiBlocks, LiveApprovalGateCard } from "./DynamicGenUiBlocks";
import { InlineAgentPreviewCards } from "./InlineAgentPreviewCards";
import {
  ActionableUrlAnchor,
  InlineCodePill,
  SmartLinkifiedText,
} from "./SmartLinkifiedText";
import {
  deriveChronologicalTimeline,
  humanizeShellSummary,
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
  onOpenFile?: (path: string, range?: { startLine: number; endLine?: number }) => void;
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
  onOpenFile: (path: string, range?: { startLine: number; endLine?: number }) => void;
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
  onOpenFile: (path: string, range?: { startLine: number; endLine?: number }) => void;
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

function GenUiAnalyzingFlowInner({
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
  const [expandedExploreGroupIds, setExpandedExploreGroupIds] = useState<Record<string, boolean>>({});
  const [expandedWorkPhaseIds, setExpandedWorkPhaseIds] = useState<Record<string, boolean>>({});
  const [expandedFilesLedger, setExpandedFilesLedger] = useState(false);
  const [expandedWalkthrough, setExpandedWalkthrough] = useState(false);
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

  const primaryText = dark ? "text-[#ECEDF0]" : "text-[#14161A]";
  const muted = dark ? "text-[#8B909C]" : "text-[#555B68]";
  const subtleLine = dark ? "border-white/[0.06]" : "border-[#E3DFD7]";
  const statusDone = dark ? "text-[#6BA583]" : "text-[#2E6F4E]";
  const statusWarn = dark ? "text-[#C5A063]" : "text-[#9A7132]";
  const statusErr = dark ? "text-[#C9757C]" : "text-[#A8444C]";

  // Seamless dash-canvas surfaces with whisper-thin hairlines (Antigravity editorial restraint)
  const surface = dark
    ? "bg-transparent border-white/[0.065]"
    : "bg-transparent border-[#E0DCD4]";

  const codeWell = dark
    ? "bg-transparent border-white/[0.06]"
    : "bg-transparent border-[#E0DCD4]";

  const primaryBtn = dark
    ? "bg-[#E2E4E8] text-[#111215] hover:bg-white"
    : "bg-[#1C1E22] text-white hover:bg-[#111215]";

  const accentText = dark ? "text-[#A4B3C4]" : "text-[#3D4D5E]";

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
    const { cleanText, mediaItems } = extractChatMediaAttachments(rawMarkdown, projectSlug);
    const normalized = normalizeStreamingMarkdown(cleanText, isActivelyStreaming);
    return (
      <div className="w-full max-w-full min-w-0 overflow-x-hidden space-y-2 sm:space-y-2.5 text-[13px] sm:text-[14px] leading-[1.58] sm:leading-[1.66] tracking-[-0.005em] break-words">
        {normalized.trim().length > 0 && (
        <ReactMarkdown
          remarkPlugins={remarkPlugins}
          urlTransform={(url) => {
            if (url.startsWith("gyra-file://")) return url;
            return sanitizeLinkHref(url) ? url : "";
          }}
          components={{
            p: ({ children }) => <p className="leading-[1.58] sm:leading-[1.66] break-words">{children}</p>,
            ul: ({ children }) => <ul className="list-disc pl-4 sm:pl-5 space-y-1 min-w-0">{children}</ul>,
            ol: ({ children }) => <ol className="list-decimal pl-4 sm:pl-5 space-y-1 min-w-0">{children}</ol>,
            li: ({ children }) => <li className="min-w-0 break-words">{children}</li>,
            h1: ({ children }) => <h3 className="text-[15px] sm:text-[17px] font-semibold pt-1 break-words">{children}</h3>,
            h2: ({ children }) => <h3 className="text-[14px] sm:text-[16px] font-semibold pt-1 break-words">{children}</h3>,
            h3: ({ children }) => <h4 className="text-[13.5px] sm:text-[14.5px] font-semibold pt-0.5 break-words">{children}</h4>,
            blockquote: ({ children }) => (
              <blockquote
                className={`my-2 rounded-xl border-l-2 px-3 py-1.5 sm:px-3.5 sm:py-2 text-[12.5px] sm:text-[13.5px] ${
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
                  projectSlug={projectSlug}
                  onOpenPreview={() => onOpenTab("preview")}
                  onOpenFile={onOpenFile}
                />
              );
            },
            img: ({ src, alt }) => {
              const imgSrc = typeof src === "string" ? src.trim() : "";
              if (!imgSrc) return null;
              const isSafe =
                imgSrc.startsWith("/api/coding/") ||
                /^https?:\/\//i.test(imgSrc) ||
                imgSrc.startsWith("data:image/");
              if (!isSafe) return null;
              const label = (alt || imgSrc.split("/").pop() || "Image").trim();
              const rawMatch = /^\/api\/coding\/live\/raw\/([^/]+)\/(.+)$/.exec(imgSrc);
              const matchedWorkspacePath = rawMatch ? decodeURIComponent(rawMatch[2]) : null;
              const isVideoSrc = /\.(mp4|webm|mov|m4v|ogv)(?:\?|$)/i.test(imgSrc);
              return (
                <span
                  data-testid={isVideoSrc ? "chat-inline-video-card" : "chat-inline-image-card"}
                  className={`my-2 inline-flex max-w-full flex-col overflow-hidden rounded-xl border ${
                    dark
                      ? "border-white/[0.09] bg-[#121318]"
                      : "border-[#D8D4CB] bg-[#F5F3EE]"
                  }`}
                >
                  {isVideoSrc ? (
                    <video
                      src={imgSrc}
                      controls
                      playsInline
                      preload="metadata"
                      className="max-h-[260px] w-auto max-w-full bg-black"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        if (matchedWorkspacePath) {
                          onOpenFile(matchedWorkspacePath);
                        } else {
                          window.open(imgSrc, "_blank", "noopener,noreferrer");
                        }
                      }}
                      title={matchedWorkspacePath ? `Open ${matchedWorkspacePath} in Workspace` : `Open ${label}`}
                      className="block max-w-full cursor-pointer text-left"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={imgSrc}
                        alt={label}
                        loading="lazy"
                        className="max-h-[260px] w-auto max-w-full object-contain bg-black/20"
                      />
                    </button>
                  )}
                  <span
                    className={`flex items-center justify-between gap-2 border-t px-2.5 py-1.5 text-[11px] ${
                      dark ? "border-white/[0.07] text-[#9A9FA9]" : "border-[#E1DDD5] text-[#525866]"
                    }`}
                  >
                    <span className="truncate font-mono">{label}</span>
                    <a
                      href={
                        matchedWorkspacePath && projectSlug
                          ? `/api/coding/live/download?project=${encodeURIComponent(projectSlug)}&path=${encodeURIComponent(matchedWorkspacePath)}`
                          : imgSrc
                      }
                      download={label}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`shrink-0 font-medium hover:underline ${
                        dark ? "text-[#8DB6E0]" : "text-[#1E4F85]"
                      }`}
                    >
                      ↓ Download
                    </a>
                  </span>
                </span>
              );
            },
            table: ({ children }) => (
              <div
                data-testid="gyra-markdown-table"
                className={`table-scroll-wrapper my-3 rounded-lg border bg-transparent ${
                  dark ? "border-white/[0.07]" : "border-[#DFDBD2]"
                }`}
              >
                <table className="w-full min-w-[460px] border-collapse text-left text-[12.5px] leading-snug tabular-nums">
                  {children}
                </table>
              </div>
            ),
            thead: ({ children }) => (
              <thead
                className={`border-b text-[11.5px] font-medium ${
                  dark
                    ? "border-white/[0.07] bg-white/[0.015] text-[#C9CDD6]"
                    : "border-[#E3DFD6] bg-black/[0.02] text-[#2A2E37]"
                }`}
              >
                {children}
              </thead>
            ),
            tbody: ({ children }) => (
              <tbody
                className={
                  dark
                    ? "divide-y divide-white/[0.05]"
                    : "divide-y divide-[#EAE6DE]"
                }
              >
                {children}
              </tbody>
            ),
            tr: ({ children }) => (
              <tr className={dark ? "hover:bg-white/[0.02]" : "hover:bg-black/[0.02]"}>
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
        )}
        {mediaItems.length > 0 && (
          <ChatMediaAttachmentStrip
            items={mediaItems}
            dark={dark}
            align="left"
            onOpenFile={onOpenFile}
          />
        )}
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

      // 2b. ANTIGRAVITY-GRADE TERMINAL / SHELL ROW
      // Clean human-readable summary row; expands into a single matte terminal well with zero duplicate command lines.
      if (item.toolCategory === "shell") {
        const failed = item.status === "failed" || (item.exitCode !== undefined && item.exitCode !== 0);
        const isRunningShell = item.status === "running";
        const hasOutput = Boolean(item.commandOutput && item.commandOutput.trim());
        const displayCmd = (item.command || item.target || "").trim();
        const friendlyTitle = humanizeShellSummary(item.command, item.target);
        const defaultExpanded = isRunningShell;
        const isOpen =
          item.id in expandedShellIds ? expandedShellIds[item.id] : defaultExpanded;
        const durationText =
          typeof item.durationMs === "number" && item.durationMs > 0
            ? item.durationMs >= 1000
              ? `${(item.durationMs / 1000).toFixed(1).replace(/\.0$/, "")}s`
              : `${item.durationMs}ms`
            : null;
        const statusPhrase = isRunningShell
          ? "running…"
          : failed
            ? `exited with code ${item.exitCode ?? 1}`
            : "finished";

        return (
          <div
            key={item.id}
            data-timeline-seq={item.seq}
            data-timeline-kind="shell"
            data-shell-card="antigravity"
            className="w-full max-w-full min-w-0 space-y-1.5"
          >
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setExpandedShellIds((prev) => ({ ...prev, [item.id]: !isOpen }))}
              className={`group flex w-full min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-[12px] cursor-pointer transition-colors touch-manipulation ${
                dark ? "hover:bg-white/[0.035]" : "hover:bg-black/[0.03]"
              }`}
            >
              {isRunningShell && (
                <Loader2 className={`h-3 w-3 shrink-0 animate-spin ${accentText}`} />
              )}
              <span
                className={`min-w-0 truncate font-normal ${
                  dark ? "text-[#9CA3B0] group-hover:text-[#D4D8E2]" : "text-[#586070] group-hover:text-[#181C24]"
                }`}
              >
                {friendlyTitle}
              </span>
              <span
                className={`shrink-0 text-[11.5px] ${
                  failed
                    ? dark
                      ? "text-[#C5977B]"
                      : "text-[#9A5B36]"
                    : muted
                }`}
              >
                {statusPhrase}
              </span>
              {isOpen ? (
                <ChevronDown className={`h-3.5 w-3.5 shrink-0 opacity-65 ${muted}`} />
              ) : (
                <ChevronRight className={`h-3.5 w-3.5 shrink-0 opacity-55 group-hover:opacity-100 ${muted}`} />
              )}
            </button>

            {isOpen && (
              <div
                data-shell-terminal-well="true"
                className={`relative overflow-hidden rounded-xl border font-mono text-[11.5px] ${
                  dark
                    ? "border-white/[0.075] bg-[#0B0C10] text-[#D2D6DF]"
                    : "border-black/[0.09] bg-[#F4F3EE] text-[#1D222B]"
                }`}
              >
                {/* Single compact command bar — path + command + subtle icon-only Copy & Open Terminal */}
                <div
                  className={`flex items-start justify-between gap-2.5 px-3.5 py-2.5 ${
                    hasOutput ? `border-b ${dark ? "border-white/[0.055]" : "border-black/[0.06]"}` : ""
                  }`}
                >
                  <div className="min-w-0 flex-1 whitespace-pre-wrap break-words leading-[1.55]">
                    <span className={`select-none mr-1.5 ${muted}`}>
                      ~/{projectSlug || "workspace"} $
                    </span>
                    <span className={dark ? "text-[#E4E7EE]" : "text-[#141820]"}>
                      {displayCmd || friendlyTitle}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        const copyTarget = hasOutput
                          ? `${displayCmd ? `$ ${displayCmd}\n` : ""}${item.commandOutput ?? ""}`
                          : displayCmd;
                        void copyTextWithFallback(copyTarget).then((ok) => {
                          if (ok) {
                            setCopiedShellId(item.id);
                            window.setTimeout(
                              () => setCopiedShellId((prev) => (prev === item.id ? null : prev)),
                              2000,
                            );
                          }
                        });
                      }}
                      title="Copy command and output"
                      aria-label="Copy shell output"
                      className={`rounded-md p-1.5 cursor-pointer transition-colors ${muted} ${
                        dark ? "hover:bg-white/[0.07] hover:text-white" : "hover:bg-black/[0.06] hover:text-black"
                      }`}
                    >
                      {copiedShellId === item.id ? (
                        <Check className={`h-3.5 w-3.5 ${statusDone}`} />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (onOpenTerminal) onOpenTerminal(item.command);
                        else onOpenTab("terminal");
                      }}
                      title="Open in workspace terminal"
                      aria-label="Open in workspace terminal"
                      className={`rounded-md p-1.5 cursor-pointer transition-colors ${muted} ${
                        dark ? "hover:bg-white/[0.07] hover:text-white" : "hover:bg-black/[0.06] hover:text-black"
                      }`}
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Clean contained scrollable output body */}
                {hasOutput && (
                  <pre
                    className={`gyra-code-scroll max-h-60 overflow-auto px-3.5 py-2.5 whitespace-pre-wrap break-words leading-[1.55] ${
                      failed
                        ? dark
                          ? "text-[#D4A78D]"
                          : "text-[#8A4A28]"
                        : dark
                          ? "text-[#BFC5D1]"
                          : "text-[#2A303B]"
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
                )}

                {/* Subtle status footer only when non-zero exit or notable duration */}
                {(failed || (durationText && hasOutput)) && (
                  <div
                    className={`flex items-center justify-between gap-2 border-t px-3.5 py-1.5 text-[10.5px] tabular-nums ${
                      dark
                        ? "border-white/[0.05] bg-white/[0.015] text-[#7D8594]"
                        : "border-black/[0.05] bg-black/[0.015] text-[#666E7D]"
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          isRunningShell
                            ? "bg-sky-400 animate-pulse"
                            : failed
                              ? "bg-[#C5977B]"
                              : "bg-emerald-500/80"
                        }`}
                      />
                      <span>
                        {isRunningShell
                          ? "Running in workspace"
                          : failed
                            ? `Exited with code ${item.exitCode ?? 1}`
                            : "Completed"}
                      </span>
                    </span>
                    {durationText && <span>{durationText}</span>}
                  </div>
                )}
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
        const editRange = extractEditedLineRange({
          unifiedDiff: item.unifiedDiff,
          originalContent: fileObj?.originalContent,
          content: fileObj?.content,
          rangeHint: item.meta,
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
            <div
              className={`flex items-center justify-between gap-1 rounded-lg px-2 py-1 text-[12.5px] transition-colors ${
                dark ? "hover:bg-white/[0.04]" : "hover:bg-black/[0.035]"
              }`}
            >
              <button
                type="button"
                data-testid="timeline-edit-open-btn"
                data-file-path={filePath || ""}
                onClick={() => {
                  if (filePath && item.toolName !== "delete_file") {
                    onOpenFile(filePath, editRange ?? undefined);
                  } else if (diffData.lines.length > 0) {
                    setEditOpenOverrides((prev) => ({ ...prev, [item.id]: !isEditOpen }));
                  }
                }}
                title={
                  filePath && editRange
                    ? `Jump to edited lines L${editRange.startLine}${editRange.endLine > editRange.startLine ? `–L${editRange.endLine}` : ""} in ${filePath}`
                    : filePath
                      ? `Open ${filePath} in Workspace`
                      : item.label
                }
                className="group flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer touch-manipulation"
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
                <span
                  className={`min-w-0 flex-1 truncate font-mono text-[12px] font-medium group-hover:underline ${
                    dark ? "text-[#7EA6D8]" : "text-[#1E4F85]"
                  }`}
                >
                  {filePath}
                </span>
                {editRange && (
                  <span className={`hidden sm:inline shrink-0 font-mono text-[10.5px] tabular-nums ${muted}`}>
                    {editRange.endLine > editRange.startLine
                      ? `#L${editRange.startLine}-${editRange.endLine}`
                      : `#L${editRange.startLine}`}
                  </span>
                )}
              </button>

              <div className="flex shrink-0 items-center gap-1.5">
                {(effAdds > 0 || effDels > 0) && (
                  <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums space-x-1.5">
                    <span className={statusDone}>+{effAdds}</span>
                    <span className={statusErr}>-{effDels}</span>
                  </span>
                )}
                {diffData.lines.length > 0 && (
                  <button
                    type="button"
                    aria-expanded={isEditOpen}
                    aria-label={isEditOpen ? "Collapse inline diff" : "Expand inline diff"}
                    onClick={() =>
                      setEditOpenOverrides((prev) => ({ ...prev, [item.id]: !isEditOpen }))
                    }
                    className={`rounded p-0.5 cursor-pointer transition-colors ${
                      dark ? "hover:bg-white/[0.08]" : "hover:bg-black/[0.06]"
                    }`}
                  >
                    {isEditOpen ? (
                      <ChevronDown className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
                    ) : (
                      <ChevronRight className={`h-3.5 w-3.5 shrink-0 opacity-75 ${muted}`} />
                    )}
                  </button>
                )}
              </div>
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
                    data-testid="inline-diff-open-file-btn"
                    onClick={() => onOpenFile(filePath, editRange ?? undefined)}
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
                        {editRange ? (
                          <span className={`ml-1.5 font-mono text-[11px] ${muted}`}>
                            {editRange.endLine > editRange.startLine
                              ? `L${editRange.startLine}–L${editRange.endLine}`
                              : `L${editRange.startLine}`}
                          </span>
                        ) : null}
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
              <XCircle className={`h-3.5 w-3.5 shrink-0 ${dark ? "text-[#C5977B]" : "text-[#9A5B36]"}`} />
            ) : item.toolCategory === "read" || item.toolCategory === "search" ? null : (
              <RowIcon
                className={`h-3.5 w-3.5 shrink-0 ${accentText}`}
                strokeWidth={1.85}
              />
            )}

            <span
              className={`shrink-0 ${
                item.toolCategory === "read" || item.toolCategory === "search"
                  ? `font-normal ${muted}`
                  : `font-medium ${dark ? "text-[#D4D8E2]" : "text-[#1E2430]"}`
              }`}
            >
              {item.toolCategory === "read" ? "Analyzed" : item.label}
            </span>

            {/* Individual clickable file chips for `Read fileA.tsx, fileB.tsx` */}
            {item.readFiles && item.readFiles.length > 0 ? (
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                {item.readFiles.map((fp, fIdx) => (
                  <button
                    key={fp}
                    type="button"
                    onClick={() => {
                      const readRange =
                        item.readFiles?.length === 1
                          ? extractEditedLineRange({ rangeHint: item.meta })
                          : null;
                      onOpenFile(fp, readRange ?? undefined);
                    }}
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
                    const targetRange = extractEditedLineRange({ rangeHint: item.meta });
                    onOpenFile(item.targetFile, targetRange ?? undefined);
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

    // 3. CHRONOLOGICAL LIVE STEERING NOTE (quiet single-line confirmation when mid-run guidance was absorbed)
    if (item.kind === "steer") {
      return (
        <div
          key={item.id}
          data-timeline-seq={item.seq}
          data-timeline-kind="steer"
          className={`flex items-baseline gap-2 rounded-lg border bg-transparent px-2.5 py-1.5 text-[12px] ${
            dark
              ? "border-white/[0.06] text-[#C8CBD3]"
              : "border-[#E0DCD4] text-[#2A2D34]"
          }`}
        >
          <span aria-hidden="true" className={`shrink-0 font-mono text-[11.5px] ${muted}`}>
            ↳
          </span>
          <span className={`shrink-0 text-[11px] font-medium ${muted}`}>Steered</span>
          <span className="min-w-0 flex-1 break-words leading-snug">{item.text}</span>
        </div>
      );
    }

    // 4. CHRONOLOGICAL ASSISTANT PROSE / MARKDOWN ANSWER SEGMENT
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
      const isStoppedItem =
        Boolean(item.isStopped) ||
        /^(stopped\.?|run stopped by user\.?|agent run stopped\.?)$/i.test(item.message.trim());

      const sanitizeUserFacingError = (raw: string): string => {
        const trimmed = (raw || "").trim();
        if (
          /<(?:!doctype|html|head|body|center)\b/i.test(trimmed) ||
          /502\s+bad\s+gateway|503\s+service|504\s+gateway|nginx\//i.test(trimmed)
        ) {
          return "Connection briefly interrupted while the server reloaded. Click Retry to continue.";
        }
        return trimmed;
      };

      const cleanErrorMessage = sanitizeUserFacingError(item.message);

      const hasPreservedWork = timeline.some(
        (t) =>
          (t.kind === "tool" && t.status !== "failed") ||
          (t.kind === "prose" && t.text.trim().length > 0),
      );

      // User-initiated Stop is strictly when the user clicked Stop (`cancelled: true`).
      // Render a calm, minimal neutral matte row explicitly stating "Stopped by you".
      if (isStoppedItem) {
        return (
          <div
            key={item.id}
            data-timeline-seq={item.seq}
            data-timeline-kind="stopped"
            className="flex items-center justify-between gap-2 py-1"
          >
            <span className={`inline-flex items-center gap-2 text-[12px] ${muted}`}>
              <Square className="h-2.5 w-2.5 shrink-0 fill-current opacity-65" />
              <span>{hasPreservedWork ? "Stopped by you · progress saved" : "Stopped by you"}</span>
            </span>
            {(onRetryRun || onRetryPrompt) && (
              <button
                type="button"
                data-testid="continue-run-btn"
                onClick={() => {
                  if (onRetryRun) onRetryRun(run.id);
                  else if (onRetryPrompt) onRetryPrompt(run.prompt, run.mode);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] font-medium cursor-pointer transition-colors touch-manipulation ${subtleLine} ${
                  dark
                    ? "bg-[#17181C] text-zinc-300 hover:bg-[#202228] hover:text-white"
                    : "bg-[#EFECE6] text-zinc-700 hover:bg-[#E5E1D9] hover:text-zinc-950"
                }`}
              >
                <RotateCcw className="h-3 w-3" />
                <span>{hasPreservedWork ? "Continue" : "Retry"}</span>
              </button>
            )}
          </div>
        );
      }

      const isDailyLimitMsg =
        /daily model limit|daily free limit|free_limit_reached|resets?\s+at\s+[0-9:]+\s*UTC|org_token_rate_limit_day/i.test(
          cleanErrorMessage,
        );
      const isTokenLimitMsg =
        !isDailyLimitMsg &&
        /api token limit|usage limit|allowance|quota|credits|billed to your credits/i.test(
          cleanErrorMessage,
        );
      const isApiKeyMsg =
        /api key|invalid_key|authentication_error|unauthorized|Model Manager/i.test(
          cleanErrorMessage,
        );
      const isContextLimitMsg =
        /context limit|context window|too many tokens|prompt is too long|compact/i.test(
          cleanErrorMessage,
        );
      const isModelUnavailableMsg =
        /model.*unavailable|not granted|promotion ended|model_not_found/i.test(
          cleanErrorMessage,
        );
      const isRateLimitMsg =
        !isDailyLimitMsg &&
        /rate.?limit|429|too many requests|temporarily busy|pacing|capacity|saturated|overloaded/i.test(
          cleanErrorMessage,
        );
      const isServerRestartMsg = /worker restarted|server reloaded/i.test(cleanErrorMessage);
      const isConnMsg =
        !isServerRestartMsg &&
        /connection|interrupted|timeout|timed.?out|stalled|lag|network|502|503|504|gateway/i.test(
          cleanErrorMessage,
        );
      const isToolMismatchMsg = /tool mismatch|switching tools|unavailable tool/i.test(
        cleanErrorMessage,
      );

      // Always tell the user the exact plain-English reason it paused (rate limit, daily limit,
      // token/credit limit, API key, context limit, timeout, server reload) without leaking
      // raw external provider URLs/jargon — never leave them guessing with a blank "Paused".
      const resetMatch = cleanErrorMessage.match(/resets?\s+at\s+[0-9:]+\s*UTC/i);
      const coreReason = isDailyLimitMsg
        ? resetMatch
          ? `Daily model limit reached (${resetMatch[0].toLowerCase()})`
          : "Daily model limit reached (resets at 00:00 UTC)"
        : isTokenLimitMsg
          ? "API token limit reached"
          : isApiKeyMsg
            ? "API key invalid or expired"
            : isRateLimitMsg
              ? "Rate limit reached — model is busy"
              : isContextLimitMsg
                ? "Context limit reached — continue to compact"
                : isModelUnavailableMsg
                  ? "Selected model is unavailable"
                  : isServerRestartMsg
                    ? "Server reloaded mid-task"
                    : isConnMsg
                      ? "Connection timed out while waiting for the model"
                      : isToolMismatchMsg
                        ? "Model hit a tool mismatch"
                        : cleanErrorMessage &&
                            !/^paused(?:\s+while\s+working)?\.?$/i.test(cleanErrorMessage) &&
                            cleanErrorMessage.length <= 120
                          ? cleanErrorMessage.replace(/\.$/, "")
                          : "Model interrupted unexpectedly";

      const singleLineNotice = hasPreservedWork
        ? `${coreReason} · progress saved`
        : coreReason;

      const showSwitchModel = Boolean(
        onOpenModelManager &&
          (isDailyLimitMsg ||
            isTokenLimitMsg ||
            isApiKeyMsg ||
            isRateLimitMsg ||
            isModelUnavailableMsg),
      );

      return (
        <div
          key={item.id}
          data-timeline-seq={item.seq}
          data-timeline-kind="error"
          data-testid="single-line-pause-notice"
          className="flex flex-wrap items-center justify-between gap-2 py-1"
        >
          <span className={`inline-flex min-w-0 items-center gap-2 text-[12px] ${muted}`}>
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                isDailyLimitMsg || isTokenLimitMsg || isRateLimitMsg || isApiKeyMsg || isModelUnavailableMsg
                  ? "bg-amber-400/85"
                  : "bg-zinc-400/75"
              }`}
            />
            <span className="break-words">{singleLineNotice}</span>
          </span>

          {(onRetryRun || onRetryPrompt || showSwitchModel) && (
            <div className="flex shrink-0 items-center gap-1.5">
              {showSwitchModel && (
                <button
                  type="button"
                  data-testid="switch-model-notice-btn"
                  onClick={onOpenModelManager}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium cursor-pointer transition-colors touch-manipulation ${subtleLine} ${
                    dark
                      ? "bg-transparent text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200"
                      : "bg-transparent text-zinc-600 hover:bg-black/[0.04] hover:text-zinc-900"
                  }`}
                >
                  <span>Switch model</span>
                </button>
              )}
              {(onRetryRun || onRetryPrompt) && (
                <button
                  type="button"
                  data-testid="continue-run-btn"
                  onClick={() => {
                    if (onRetryRun) onRetryRun(run.id);
                    else if (onRetryPrompt) onRetryPrompt(run.prompt, run.mode);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] font-medium cursor-pointer transition-colors touch-manipulation ${subtleLine} ${
                    dark
                      ? "bg-[#17181C] text-zinc-300 hover:bg-[#202228] hover:text-white"
                      : "bg-[#EFECE6] text-zinc-700 hover:bg-[#E5E1D9] hover:text-zinc-950"
                  }`}
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>{hasPreservedWork ? "Continue" : "Retry"}</span>
                </button>
              )}
            </div>
          )}
        </div>
      );
    }

    return null;
  };

  // Aggregate every unique workspace file edited/written/deleted during this run
  // for the Antigravity-style `N files changed +add -del > [Review]` footer ledger.
  const liveFileLedger = useMemo(() => {
    const map = new Map<
      string,
      {
        path: string;
        additions: number;
        deletions: number;
        deleted?: boolean;
        editRange?: { startLine: number; endLine: number } | null;
      }
    >();
    for (const item of timeline) {
      if (item.kind !== "tool" || item.toolCategory !== "edit" || !item.targetFile) continue;
      const p = item.targetFile.trim();
      if (!p) continue;
      const prev = map.get(p) ?? { path: p, additions: 0, deletions: 0 };
      const fileObj = files[p];
      const nextRange =
        extractEditedLineRange({
          unifiedDiff: item.unifiedDiff,
          originalContent: fileObj?.originalContent,
          content: fileObj?.content,
          rangeHint: item.meta,
        }) ?? prev.editRange;
      map.set(p, {
        path: p,
        additions: prev.additions + (typeof item.additions === "number" ? item.additions : 0),
        deletions: prev.deletions + (typeof item.deletions === "number" ? item.deletions : 0),
        deleted: item.toolName === "delete_file" ? true : prev.deleted,
        editRange: nextRange,
      });
    }
    return Array.from(map.values());
  }, [files, timeline]);

  const ledgerTotalAdditions = useMemo(
    () => liveFileLedger.reduce((sum, f) => sum + f.additions, 0),
    [liveFileLedger],
  );
  const ledgerTotalDeletions = useMemo(
    () => liveFileLedger.reduce((sum, f) => sum + f.deletions, 0),
    [liveFileLedger],
  );

  const effectiveWalkthrough = useMemo(() => {
    if (run.walkthroughArtifact) return run.walkthroughArtifact;
    if (!isRunStreaming && liveFileLedger.length >= 3) {
      return {
        title: "Walkthrough",
        summary: `Updated ${liveFileLedger.length} files (+${ledgerTotalAdditions} -${ledgerTotalDeletions}) across the workspace.`,
        highlights: liveFileLedger.slice(0, 6).map((f) => `${f.path} (+${f.additions} -${f.deletions})`),
        fileCount: liveFileLedger.length,
      };
    }
    return null;
  }, [run.walkthroughArtifact, isRunStreaming, liveFileLedger, ledgerTotalAdditions, ledgerTotalDeletions]);

  // Collapse completed tool-work & reasoning bursts between prose updates into calm
  // Antigravity-style `Worked for Xs >` disclosure rows. Intermediate recovered shell commands
  // fold cleanly inside the trace instead of cluttering the main chat with red error boxes;
  // only actively running tools, GenUI blocks, and rich preview/browser cards stay inline.
  const groupedTimeline = useMemo(() => {
    type GroupedEntry =
      | { kind: "single"; item: AgentTimelineItem }
      | { kind: "explore_group"; id: string; items: Extract<AgentTimelineItem, { kind: "tool" }>[] }
      | {
          kind: "work_phase";
          id: string;
          items: AgentTimelineItem[];
          durationSec: number;
          summaryLabel: string;
          isLastPhase: boolean;
        };

    const isFoldableActivity = (item: AgentTimelineItem): boolean => {
      if (item.kind === "thought") return item.status !== "streaming";
      if (item.kind !== "tool") return false;
      if (item.status === "running") return false;
      if (item.toolCategory === "genui") return false;
      // Keep preview/browser/deploy inline artifacts visible outside the fold when they carry rich cards
      if (item.inlineArtifact && (item.inlineArtifact.kind === "deploy" || item.inlineArtifact.kind === "browser")) {
        return false;
      }
      return true;
    };

    const summarizePhase = (items: AgentTimelineItem[]): { summaryLabel: string; durationSec: number } => {
      let readCount = 0;
      let searchCount = 0;
      let shellCount = 0;
      let editCount = 0;
      let totalMs = 0;

      for (const it of items) {
        if (it.kind === "thought") {
          totalMs += Math.max(1000, (it.durationSec ?? 1) * 1000);
          continue;
        }
        if (it.kind === "tool") {
          totalMs += typeof it.durationMs === "number" && it.durationMs > 0 ? it.durationMs : 1200;
          if (it.toolCategory === "read") readCount += 1;
          else if (it.toolCategory === "search") searchCount += 1;
          else if (it.toolCategory === "shell") shellCount += 1;
          else if (it.toolCategory === "edit") editCount += 1;
        }
      }

      const actions: string[] = [];
      if (readCount > 0 || searchCount > 0) {
        actions.push(readCount + searchCount === 1 ? "explored file" : "explored files");
      }
      if (shellCount > 0) {
        actions.push(shellCount === 1 ? "ran command" : "ran commands");
      }
      if (editCount > 0) {
        actions.push(editCount === 1 ? "edited file" : "edited files");
      }
      if (actions.length === 0) {
        actions.push("thought through next steps");
      }

      const rawLabel = actions.join(", ");
      const summaryLabel = rawLabel.charAt(0).toUpperCase() + rawLabel.slice(1);
      return {
        summaryLabel,
        durationSec: Math.max(1, Math.round(totalMs / 1000)),
      };
    };

    const out: GroupedEntry[] = [];
    let idx = 0;

    while (idx < timeline.length) {
      const current = timeline[idx];

      // Skip empty whitespace prose entries so adjacent work phases merge cleanly
      if (current.kind === "prose" && !current.text.trim()) {
        idx += 1;
        continue;
      }

      // Check if we have a foldable completed work/thought burst starting here
      if (isFoldableActivity(current)) {
        let end = idx;
        let toolCount = 0;
        let thoughtCount = 0;
        while (end < timeline.length && isFoldableActivity(timeline[end])) {
          if (timeline[end].kind === "tool") toolCount += 1;
          else if (timeline[end].kind === "thought") thoughtCount += 1;
          end += 1;
        }

        const hasFollowingItem = end < timeline.length;
        const shouldFoldAsPhase =
          (toolCount >= 1 || thoughtCount >= 1) && (hasFollowingItem || !isRunStreaming);

        if (shouldFoldAsPhase) {
          const slice = timeline.slice(idx, end);
          const prev = out[out.length - 1];
          if (prev && prev.kind === "work_phase") {
            const merged = [...prev.items, ...slice];
            const { summaryLabel, durationSec } = summarizePhase(merged);
            prev.items = merged;
            prev.summaryLabel = summaryLabel;
            prev.durationSec = durationSec;
          } else {
            const { summaryLabel, durationSec } = summarizePhase(slice);
            out.push({
              kind: "work_phase",
              id: `phase-${slice[0].id}`,
              items: slice,
              durationSec,
              summaryLabel,
              isLastPhase: false,
            });
          }
          idx = end;
          continue;
        }
      }

      // Otherwise fall back to grouping consecutive live read/search exploration tools
      const isExploreTool =
        current.kind === "tool" &&
        (current.toolCategory === "read" || current.toolCategory === "search");
      if (isExploreTool) {
        const prev = out[out.length - 1];
        if (prev && prev.kind === "explore_group") {
          prev.items.push(current);
        } else if (
          prev &&
          prev.kind === "single" &&
          prev.item.kind === "tool" &&
          (prev.item.toolCategory === "read" || prev.item.toolCategory === "search")
        ) {
          out[out.length - 1] = {
            kind: "explore_group",
            id: `explore-${prev.item.id}`,
            items: [prev.item, current],
          };
        } else {
          out.push({ kind: "single", item: current });
        }
      } else {
        out.push({ kind: "single", item: current });
      }
      idx += 1;
    }

    // Mark the final work_phase so it can display the checklist step badge (e.g. `5/6 steps`)
    for (let i = out.length - 1; i >= 0; i--) {
      const entry = out[i];
      if (entry.kind === "work_phase") {
        entry.isLastPhase = true;
        break;
      }
    }

    return out;
  }, [timeline, isRunStreaming]);

  const checklistDoneCount = Array.isArray(run.checklistSteps)
    ? run.checklistSteps.filter((s) => s.status === "done").length
    : 0;
  const checklistTotalCount = Array.isArray(run.checklistSteps) ? run.checklistSteps.length : 0;

  return (
    <div className={`w-full max-w-full min-w-0 overflow-x-hidden space-y-2 ${primaryText}`}>
      {/* Antigravity-style `✓ Proceeded with [Implementation Plan]` header pill */}
      {run.approvedPlanTitle && (
        <div
          data-proceeded-plan="true"
          className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-[12px] ${surface}`}
        >
          <CheckCircle2 className={`h-3.5 w-3.5 shrink-0 ${statusDone}`} />
          <span className={muted}>Proceeded with</span>
          <span className={`inline-flex items-center gap-1 font-medium truncate ${accentText}`}>
            <FileText className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{run.approvedPlanTitle}</span>
          </span>
        </div>
      )}

      {/* STRICT TOP-TO-BOTTOM CHRONOLOGICAL TIMELINE (`seq: 1, 2, 3...`) with Antigravity work-phase folding */}
      {groupedTimeline.map((entry) => {
        if (entry.kind === "single") {
          return renderTimelineItem(entry.item);
        }

        if (entry.kind === "work_phase") {
          const isOpen = Boolean(expandedWorkPhaseIds[entry.id]);
          const durLabel =
            entry.durationSec >= 60
              ? `${Math.floor(entry.durationSec / 60)}m ${entry.durationSec % 60}s`
              : `${entry.durationSec}s`;

          return (
            <div
              key={entry.id}
              data-work-phase="true"
              className="w-full max-w-full min-w-0 space-y-1"
            >
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() =>
                  setExpandedWorkPhaseIds((prev) => ({ ...prev, [entry.id]: !isOpen }))
                }
                className={`group inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-md px-1 py-0.5 text-left text-[12px] cursor-pointer transition-colors touch-manipulation ${
                  dark ? "hover:bg-white/[0.035]" : "hover:bg-black/[0.03]"
                }`}
              >
                <span className={`shrink-0 font-normal tabular-nums ${muted} group-hover:text-current`}>
                  Worked for {durLabel}
                </span>
                {entry.isLastPhase && checklistTotalCount > 0 && (
                  <span className={`inline-flex shrink-0 items-center gap-1 font-mono text-[11px] tabular-nums ${muted}`}>
                    <span>·</span>
                    <CheckCircle2 className="h-3 w-3 opacity-75" />
                    <span>
                      {checklistDoneCount}/{checklistTotalCount} steps
                    </span>
                  </span>
                )}
                {isOpen ? (
                  <ChevronDown className={`h-3.5 w-3.5 shrink-0 opacity-70 ${muted}`} />
                ) : (
                  <ChevronRight
                    className={`h-3.5 w-3.5 shrink-0 opacity-55 group-hover:opacity-100 ${muted}`}
                  />
                )}
              </button>

              {isOpen && (
                <div className={`ml-1.5 border-l pl-3 pt-0.5 pb-1 space-y-1.5 ${subtleLine}`}>
                  <div className={`text-[11.5px] font-normal ${muted} opacity-80`}>
                    {entry.summaryLabel}
                  </div>
                  <div className="space-y-1">
                    {entry.items.map((it) => renderTimelineItem(it))}
                  </div>
                </div>
              )}
            </div>
          );
        }
        const anyRunning = entry.items.some((it) => it.status === "running");
        const isExpanded = Boolean(expandedExploreGroupIds[entry.id]);
        const readCount = entry.items.filter((it) => it.toolCategory === "read").length;
        const searchCount = entry.items.filter((it) => it.toolCategory === "search").length;
        const summaryParts: string[] = [];
        if (readCount > 0) summaryParts.push(`${readCount} ${readCount === 1 ? "file" : "files"}`);
        if (searchCount > 0) summaryParts.push(`${searchCount} ${searchCount === 1 ? "search" : "searches"}`);
        const previewTargets = entry.items
          .map((it) => it.target)
          .filter(Boolean)
          .slice(0, 3)
          .join(", ");

        return (
          <div
            key={entry.id}
            data-explore-group="true"
            className="w-full max-w-full min-w-0 space-y-1"
          >
            <button
              type="button"
              aria-expanded={isExpanded}
              onClick={() =>
                setExpandedExploreGroupIds((prev) => ({ ...prev, [entry.id]: !isExpanded }))
              }
              className={`group flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1 text-left text-[12.5px] cursor-pointer transition-colors touch-manipulation ${
                dark ? "hover:bg-white/[0.04]" : "hover:bg-black/[0.035]"
              }`}
            >
              {anyRunning ? (
                <Loader2 className={`h-3.5 w-3.5 shrink-0 animate-spin ${accentText}`} />
              ) : (
                <Eye className={`h-3.5 w-3.5 shrink-0 ${muted}`} strokeWidth={1.75} />
              )}
              <span className={`shrink-0 font-medium ${dark ? "text-[#C5CBD6]" : "text-[#2A303B]"}`}>
                {anyRunning ? "Exploring" : "Explored"} {summaryParts.join(" & ")}
              </span>
              {previewTargets && (
                <span className={`min-w-0 flex-1 truncate font-mono text-[11px] ${muted}`}>
                  {previewTargets}
                </span>
              )}
              {isExpanded ? (
                <ChevronDown className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
              ) : (
                <ChevronRight className={`h-3.5 w-3.5 shrink-0 opacity-65 group-hover:opacity-100 ${muted}`} />
              )}
            </button>
            {isExpanded && (
              <div className={`ml-3 border-l pl-2 space-y-0.5 ${subtleLine}`}>
                {entry.items.map((it) => renderTimelineItem(it))}
              </div>
            )}
          </div>
        );
      })}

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

      {/* ACTIVE LIVE CHECKLIST + `Working` ANCHOR — BOTH RIDE TOGETHER AT THE VERY BOTTOM WHILE STREAMING!
          Matches Antigravity's step-by-step live tracker right above `Working` so steps never scroll out of view. */}
      {isRunStreaming ? (
        <div className="space-y-2 pt-1.5 pb-0.5">
          {Array.isArray(run.checklistSteps) && run.checklistSteps.length > 0 && (
            <div
              data-gyra-checklist="true"
              className={`rounded-xl border px-3 py-2.5 space-y-1.5 ${surface}`}
            >
              <div className="space-y-1.5">
                {run.checklistSteps.map((st, idx) => (
                  <div key={`${st.title}-${idx}`} className="flex items-center gap-2 text-[12.5px]">
                    {st.status === "done" ? (
                      <CheckCircle2 className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
                    ) : st.status === "in_progress" ? (
                      <Loader2 className={`h-3.5 w-3.5 shrink-0 animate-spin ${accentText}`} />
                    ) : st.status === "failed" ? (
                      <AlertTriangle className={`h-3.5 w-3.5 shrink-0 ${statusErr}`} />
                    ) : (
                      <Circle className={`h-3.5 w-3.5 shrink-0 opacity-45 ${muted}`} />
                    )}
                    <span
                      className={`min-w-0 flex-1 truncate ${
                        st.status === "done"
                          ? muted
                          : st.status === "in_progress"
                            ? "font-medium"
                            : muted
                      }`}
                    >
                      {st.title}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div
            data-gyra-working-anchor="true"
            className="flex items-center justify-between gap-2"
          >
            <div className="inline-flex items-center gap-2 px-2 py-1 min-w-0">
              <span className="relative flex h-2 w-2 shrink-0">
                <span
                  className={`relative inline-flex h-2 w-2 rounded-full ${
                    run.connectionState === "reconnecting" ? "bg-[#C5A063]" : "bg-[#8B98A8]"
                  }`}
                />
              </span>
              <span
                className={`truncate text-[12.5px] font-medium ${
                  run.connectionState === "reconnecting" ? statusWarn : muted
                }`}
              >
                {run.connectionState === "reconnecting"
                  ? "Reconnecting · AI still running"
                  : run.connectionState === "catching_up"
                    ? "Syncing latest progress"
                    : "Working"}
              </span>
              <span className={`shrink-0 font-mono text-[11px] tabular-nums ${muted}`}>
                {(workingTenths / 10).toFixed(1)}s
              </span>
            </div>

            <button
              type="button"
              onClick={() => onStopRun(run.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium cursor-pointer transition-colors touch-manipulation ${subtleLine} ${
                dark
                  ? "bg-[#1A1B20] text-zinc-300 hover:bg-[#23252C] hover:text-white"
                  : "bg-[#EFECE6] text-zinc-700 hover:bg-[#E5E2DA] hover:text-zinc-950"
              }`}
            >
              <Square className="h-2.5 w-2.5 fill-current" />
              <span>Stop</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Post-Completion Walkthrough Artifact Card (emitted via publish_walkthrough or >=3 edited files) */}
          {effectiveWalkthrough && (
            <div
              data-walkthrough-card="true"
              className={`overflow-hidden rounded-lg border transition-colors ${surface}`}
            >
              <button
                type="button"
                aria-expanded={expandedWalkthrough}
                onClick={() => setExpandedWalkthrough((prev) => !prev)}
                className={`flex w-full items-start justify-between gap-2.5 px-3.5 py-2.5 text-left cursor-pointer transition-colors ${
                  dark ? "hover:bg-white/[0.03]" : "hover:bg-black/[0.025]"
                }`}
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <FileText className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
                    <span className="text-[12.5px] font-semibold tracking-tight truncate">
                      {effectiveWalkthrough.title}
                    </span>
                  </div>
                  {effectiveWalkthrough.summary && (
                    <p
                      className={`text-[12px] leading-snug ${
                        expandedWalkthrough ? "" : "line-clamp-2"
                      } ${muted}`}
                    >
                      {effectiveWalkthrough.summary}
                    </p>
                  )}
                </div>
                {effectiveWalkthrough.highlights && effectiveWalkthrough.highlights.length > 0 && (
                  expandedWalkthrough ? (
                    <ChevronDown className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${muted}`} />
                  ) : (
                    <ChevronRight className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${muted}`} />
                  )
                )}
              </button>
              {expandedWalkthrough &&
                effectiveWalkthrough.highlights &&
                effectiveWalkthrough.highlights.length > 0 && (
                  <div className={`border-t px-3.5 py-2 space-y-1 text-[12px] ${subtleLine}`}>
                    {effectiveWalkthrough.highlights.map((hl, i) => (
                      <div key={`${hl}-${i}`} className="flex items-start gap-2">
                        <Check className={`mt-0.5 h-3 w-3 shrink-0 ${statusDone}`} />
                        <span className="min-w-0 break-words">{hl}</span>
                      </div>
                    ))}
                  </div>
                )}
            </div>
          )}

          {/* Post-Completion Live File-Change Ledger (`N files changed +add -del > [Review]`) */}
          {liveFileLedger.length > 0 && (
            <div
              data-live-file-ledger="true"
              className={`overflow-hidden rounded-lg border transition-colors ${surface}`}
            >
              <div className="flex items-center justify-between gap-2 px-3 py-1.5">
                <button
                  type="button"
                  aria-expanded={expandedFilesLedger}
                  onClick={() => setExpandedFilesLedger((prev) => !prev)}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left text-[12px] cursor-pointer"
                >
                  <span className="font-medium tabular-nums">
                    {liveFileLedger.length} {liveFileLedger.length === 1 ? "file" : "files"} changed
                  </span>
                  <span className="font-mono text-[11px] font-medium tabular-nums space-x-1">
                    <span className={statusDone}>+{ledgerTotalAdditions}</span>
                    <span className={statusErr}>-{ledgerTotalDeletions}</span>
                  </span>
                  {expandedFilesLedger ? (
                    <ChevronDown className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
                  ) : (
                    <ChevronRight className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenDiff(liveFileLedger[0]?.path)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11.5px] font-medium cursor-pointer transition-colors ${subtleLine} ${
                    dark ? "bg-transparent text-zinc-300 hover:bg-white/[0.05] hover:text-white" : "bg-transparent text-zinc-700 hover:bg-black/[0.04]"
                  }`}
                >
                  <FileDiff className="h-3 w-3" />
                  <span>Review</span>
                </button>
              </div>
              {expandedFilesLedger && (
                <div
                  className={`border-t divide-y ${subtleLine} ${
                    dark ? "divide-white/[0.045]" : "divide-[#EAE6DE]"
                  }`}
                >
                  {liveFileLedger.map((entry) => {
                    const parts = entry.path.split("/");
                    const base = parts[parts.length - 1] || entry.path;
                    const dir = parts.length > 1 ? parts.slice(0, -1).join("/") : "";
                    return (
                      <button
                        key={entry.path}
                        type="button"
                        data-testid="ledger-file-jump-btn"
                        data-file-path={entry.path}
                        onClick={() => {
                          if (entry.deleted) {
                            onOpenDiff(entry.path);
                          } else {
                            onOpenFile(entry.path, entry.editRange ?? undefined);
                          }
                        }}
                        title={
                          entry.deleted
                            ? `Inspect deletion diff for ${entry.path}`
                            : entry.editRange
                              ? `Jump to edited lines L${entry.editRange.startLine}${entry.editRange.endLine > entry.editRange.startLine ? `–L${entry.editRange.endLine}` : ""} in ${entry.path}`
                              : `Open ${entry.path} in Workspace`
                        }
                        className={`flex w-full min-w-0 items-center justify-between gap-2 px-3 py-1.5 text-left text-[11.5px] cursor-pointer transition-colors ${
                          dark ? "hover:bg-white/[0.04]" : "hover:bg-black/[0.03]"
                        }`}
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <FileTypeIcon path={entry.path} size={14} dark={dark} />
                          <span
                            className={`shrink-0 font-mono font-medium truncate max-w-[45%] ${
                              dark ? "text-[#7EA6D8]" : "text-[#1E4F85]"
                            }`}
                          >
                            {base}
                          </span>
                          {dir && (
                            <span className={`min-w-0 flex-1 truncate font-mono text-[10.5px] ${muted}`}>
                              {dir}
                            </span>
                          )}
                        </div>
                        <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums space-x-1">
                          {entry.editRange && !entry.deleted && (
                            <span className={`font-normal text-[10px] mr-1 ${muted}`}>
                              {entry.editRange.endLine > entry.editRange.startLine
                                ? `L${entry.editRange.startLine}–${entry.editRange.endLine}`
                                : `L${entry.editRange.startLine}`}
                            </span>
                          )}
                          {entry.deleted ? (
                            <span className={statusErr}>deleted</span>
                          ) : (
                            <>
                              <span className={statusDone}>+{entry.additions}</span>
                              <span className={statusErr}>-{entry.deletions}</span>
                            </>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Subtle Running Background Tasks Indicator (`N task(s) running`) */}
          {(run.activeBackgroundTasks ?? 0) > 0 && (
            <button
              type="button"
              onClick={() => onOpenTab("terminal")}
              className={`inline-flex items-center gap-1.5 px-1 text-[11.5px] font-medium cursor-pointer transition-colors hover:underline ${muted}`}
            >
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              <span className="tabular-nums">
                {run.activeBackgroundTasks}{" "}
                {run.activeBackgroundTasks === 1 ? "task" : "tasks"} running
              </span>
            </button>
          )}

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
                      {isOpen && (
                        <div className={`border-t px-3.5 py-2.5 ${subtleLine}`}>
                          {diff.rationale && (
                            <p className={`mb-2 text-[11.5px] leading-relaxed ${muted}`}>{diff.rationale}</p>
                          )}
                          <div
                            className={`max-h-[260px] overflow-auto rounded-lg border font-mono text-[11px] leading-[1.55] ${
                              dark
                                ? "border-white/[0.08] bg-[#0B0C0F] text-zinc-200"
                                : "border-zinc-200 bg-zinc-50 text-zinc-800"
                            }`}
                          >
                            {diff.previewLines && diff.previewLines.length > 0 ? (
                              diff.previewLines.map((ln, idx) => (
                                <div
                                  key={`${diff.id}-ln-${idx}`}
                                  className={`flex gap-2 px-2.5 py-0.5 whitespace-pre ${
                                    ln.type === "add"
                                      ? "bg-emerald-500/12 text-emerald-300"
                                      : ln.type === "del"
                                        ? "bg-rose-500/12 text-rose-300"
                                        : ""
                                  }`}
                                >
                                  <span className="w-7 shrink-0 select-none text-right opacity-45 tabular-nums">
                                    {ln.lineNum}
                                  </span>
                                  <span className="w-3 shrink-0 select-none opacity-70">
                                    {ln.type === "add" ? "+" : ln.type === "del" ? "-" : " "}
                                  </span>
                                  <span>{ln.content}</span>
                                </div>
                              ))
                            ) : (
                              <pre className="p-2.5 whitespace-pre-wrap">{diff.updatedContent || "(No diff preview available)"}</pre>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Post-Completion Verification Checks Summary */}
          {run.qaChecks && run.qaChecks.length > 0 && (
            <div className={`rounded-lg border px-3 py-1.5 text-[11.5px] ${surface}`}>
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
              onClick={() => {
                const next = feedback === "up" ? null : "up";
                setFeedback(next);
                if (next) {
                  void fetch("/api/coding/live/audit", {
                    method: "POST",
                    headers: workspaceClientHeaders(),
                    body: JSON.stringify({
                      action: "feedback",
                      taskId: run.taskId || run.id,
                      project: projectSlug,
                      rating: "up",
                    }),
                  }).catch(() => null);
                }
              }}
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
              onClick={() => {
                const next = feedback === "down" ? null : "down";
                setFeedback(next);
                if (next) {
                  void fetch("/api/coding/live/audit", {
                    method: "POST",
                    headers: workspaceClientHeaders(),
                    body: JSON.stringify({
                      action: "feedback",
                      taskId: run.taskId || run.id,
                      project: projectSlug,
                      rating: "down",
                    }),
                  }).catch(() => null);
                }
              }}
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
            {run.usage && run.usage.totalTokens > 0 && (
              <button
                type="button"
                onClick={() => onOpenTab("eval")}
                title={`Input: ${run.usage.promptTokens.toLocaleString()} · Output: ${run.usage.completionTokens.toLocaleString()} (${run.usage.source})`}
                className="ml-2 hidden sm:inline font-mono text-[10px] opacity-70 hover:opacity-100 hover:underline cursor-pointer tabular-nums"
              >
                {run.usage.totalTokens >= 1000
                  ? `${(run.usage.totalTokens / 1000).toFixed(1)}k tok`
                  : `${run.usage.totalTokens} tok`}
                {run.usage.estimatedCostUsd > 0 ? ` · $${run.usage.estimatedCostUsd.toFixed(4)}` : ""}
              </button>
            )}
            {run.checkpointId && onRestoreCheckpoint && (
              <button
                type="button"
                onClick={() => onRestoreCheckpoint(run.checkpointId!)}
                title="Safely restore files modified in this turn without touching unrelated edits"
                className={`ml-2 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium cursor-pointer transition-colors ${
                  dark ? "hover:bg-white/[0.08] text-zinc-400 hover:text-zinc-200" : "hover:bg-black/[0.06] text-zinc-600"
                }`}
              >
                <span>Undo turn edits</span>
              </button>
            )}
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

/**
 * Memoized run renderer: prevents all historical completed runs from re-rendering
 * (and re-parsing Markdown/syntax blocks) on every streamed token of the active run!
 */
export const GenUiAnalyzingFlow = memo(
  GenUiAnalyzingFlowInner,
  (prev, next) =>
    prev.run === next.run &&
    prev.dark === next.dark &&
    prev.variant === next.variant &&
    prev.projectSlug === next.projectSlug &&
    prev.appliedDiffIds === next.appliedDiffIds &&
    prev.defaultClarity === next.defaultClarity &&
    prev.showInlinePreviews === next.showInlinePreviews &&
    (prev.run.status !== "running" || prev.files === next.files),
);
