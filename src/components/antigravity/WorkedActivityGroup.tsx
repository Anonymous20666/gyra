"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Copy,
  ExternalLink,
  Eye,
  FileDiff,
  FilePlus2,
  Globe,
  Loader2,
  Package,
  Pencil,
  Search,
  Terminal,
} from "lucide-react";
import type {
  ActivityItem,
  ActivitySubGroup,
  LiveChecklistStep,
  WorkedGroup,
} from "@/src/lib/demoTypes";
import { useCodingStore } from "@/src/lib/workspaceStore";
import { FileTypeIcon } from "./FileTypeIcon";

function formatDuration(sec: number): string {
  if (sec < 60) return `${Math.max(1, Math.round(sec))}s`;
  const mins = Math.floor(sec / 60);
  const rem = Math.round(sec % 60);
  return rem === 0 ? `${mins}m` : `${mins}m ${rem}s`;
}

function formatThoughtLabel(sec?: number, running?: boolean): string {
  if (running) return "Thinking…";
  const s = Math.max(1, Math.round(sec ?? 2));
  if (s === 1) return "Thought for 1 second";
  if (s < 60) return `Thought for ${s} seconds`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return rem === 0
    ? `Thought for ${m} minute${m > 1 ? "s" : ""}`
    : `Thought for ${m} minute${m > 1 ? "s" : ""} and ${rem} seconds`;
}

/** Lightweight syntax line tinting for live inline code streams (zero heavy parser overhead). */
function renderTintedLine(line: string) {
  const trimmed = line.trim();
  if (trimmed.startsWith("//") || trimmed.startsWith("/*") || trimmed.startsWith("*")) {
    return <span className="text-zinc-500 italic">{line}</span>;
  }
  if (trimmed.startsWith("import ") || trimmed.startsWith("export ")) {
    const parts = line.split(/(".*?"|'.*?'|`.*?`)/g);
    return (
      <>
        {parts.map((p, idx) =>
          p.startsWith('"') || p.startsWith("'") || p.startsWith("`") ? (
            <span key={idx} className="text-emerald-300/90">
              {p}
            </span>
          ) : (
            <span key={idx} className="text-sky-300/90">
              {p}
            </span>
          ),
        )}
      </>
    );
  }
  if (trimmed.startsWith("+") && !trimmed.startsWith("++")) {
    return <span className="text-emerald-300">{line}</span>;
  }
  if (trimmed.startsWith("-") && !trimmed.startsWith("--")) {
    return <span className="text-rose-300">{line}</span>;
  }
  const parts = line.split(/(".*?"|'.*?')/g);
  return (
    <>
      {parts.map((p, idx) =>
        p.startsWith('"') || p.startsWith("'") ? (
          <span key={idx} className="text-emerald-300/85">
            {p}
          </span>
        ) : (
          <span key={idx} className="text-zinc-200/90">
            {p}
          </span>
        ),
      )}
    </>
  );
}

/** Smart auto-scrolling hook: follows live stream until user manually scrolls up. */
function useSmartTailScroll(contentKey: number, active: boolean) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const pausedByUserRef = useRef(false);
  const [userScrolledUp, setUserScrolledUp] = useState(false);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    const away = dist > 28;
    pausedByUserRef.current = away;
    setUserScrolledUp(away);
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (active && !pausedByUserRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [contentKey, active]);

  const resumeTail = () => {
    const el = scrollRef.current;
    if (!el) return;
    pausedByUserRef.current = false;
    setUserScrolledUp(false);
    el.scrollTop = el.scrollHeight;
  };

  return { scrollRef, onScroll, userScrolledUp, resumeTail };
}

/** Renders inline backtick code spans cleanly inside expandable Thought traces. */
function InlineCodeText({ text, streaming }: { text: string; streaming?: boolean }) {
  const parts = text.split(/(`[^`]+`)/g);
  return (
    <div className="whitespace-pre-wrap break-words text-[12.5px] leading-[1.65] text-zinc-400">
      {parts.map((part, i) =>
        part.startsWith("`") && part.endsWith("`") && part.length > 2 ? (
          <code
            key={i}
            className="mx-0.5 rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[11.5px] text-zinc-200"
          >
            {part.slice(1, -1)}
          </code>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
      {streaming && (
        <span className="ml-0.5 inline-block h-3 w-1.5 bg-zinc-400 align-middle animate-pulse" />
      )}
    </div>
  );
}

/** Expandable individual Thought row with live streaming support. */
function ThoughtRow({ item }: { item: ActivityItem }) {
  const [open, setOpen] = useState(Boolean(item.defaultExpanded));
  const isRunning = item.status === "running";
  const hasTrace = Boolean(item.thoughtText);

  return (
    <div className="space-y-1.5">
      <button
        type="button"
        onClick={() => hasTrace && setOpen((v) => !v)}
        className={`group inline-flex items-center gap-2 text-left text-[12.5px] transition-colors ${
          hasTrace ? "cursor-pointer" : "cursor-default"
        } text-zinc-400 hover:text-zinc-200`}
      >
        {isRunning ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-400 shrink-0" />
        ) : open ? (
          <ChevronDown className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
        ) : (
          <Brain className="h-3.5 w-3.5 text-zinc-500 shrink-0" strokeWidth={1.6} />
        )}
        <span className={isRunning ? "text-zinc-300" : ""}>
          {item.label || formatThoughtLabel(item.durationSec, isRunning)}
        </span>
        {hasTrace && !open && (
          <ChevronRight className="h-3 w-3 text-zinc-600 opacity-60 group-hover:opacity-100 transition-opacity" />
        )}
      </button>

      {open && item.thoughtText && (
        <div className="ml-1.5 max-h-[190px] overflow-y-auto border-l border-white/10 pl-3.5 py-1 gyra-scroll">
          <InlineCodeText text={item.thoughtText} streaming={isRunning} />
        </div>
      )}
    </div>
  );
}

/** Expandable `Explored N reads` row. */
function ExploreRow({
  item,
  onOpenFile,
}: {
  item: ActivityItem;
  onOpenFile: (path: string) => void;
}) {
  const [open, setOpen] = useState(Boolean(item.defaultExpanded));
  const subs = item.subItems ?? [];

  return (
    <div className="space-y-1">
      <button
        type="button"
        onClick={() => subs.length > 0 && setOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 text-left text-[12.5px] text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
      >
        {open ? (
          <ChevronDown className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
        )}
        <span className="font-medium text-zinc-300">Explored</span>
        <span className="text-zinc-500">{item.label}</span>
      </button>

      {open && subs.length > 0 && (
        <div className="ml-4 space-y-1">
          {subs.map((sub) => (
            <button
              key={sub.id}
              type="button"
              onClick={() => sub.filePath && onOpenFile(sub.filePath)}
              className="flex items-center gap-2 text-left text-[12px] text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer"
            >
              <Eye className="h-3 w-3 text-zinc-500 shrink-0" />
              <span className="text-zinc-300">{sub.label}</span>
              {sub.lineRange && (
                <span className="font-mono text-[11px] text-zinc-500">
                  {sub.lineRange}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Expandable File Create / Edit / Read row that streams live code cleanly inside
 * a bounded, internally scrollable container while the agent writes, with smart tail auto-scroll.
 */
function FileActivityRow({
  item,
  onOpenFile,
}: {
  item: ActivityItem;
  onOpenFile: (path: string) => void;
}) {
  const path = item.filePath ?? item.label;
  const liveFile = useCodingStore((s) => {
    const snap =
      s.scrubIndex !== null && s.frames[s.scrubIndex]
        ? s.frames[s.scrubIndex].snapshot
        : s.live;
    return snap.files[path];
  });

  const [open, setOpen] = useState(Boolean(item.defaultExpanded));
  const [copied, setCopied] = useState(false);

  const codeContent = liveFile?.content ?? item.codePreview ?? "";
  const isStreaming = item.status === "running" || Boolean(liveFile?.isStreaming);
  const lines = useMemo(() => (codeContent ? codeContent.split("\n") : []), [codeContent]);
  const hasPreview = lines.length > 0 || isStreaming;

  const { scrollRef, onScroll, userScrolledUp, resumeTail } = useSmartTailScroll(
    codeContent.length,
    open && isStreaming,
  );

  const verb =
    item.kind === "file_create"
      ? isStreaming
        ? "Writing"
        : "Created"
      : item.kind === "file_read"
        ? "Read"
        : isStreaming
          ? "Editing"
          : "Edited";

  const liveAdditions =
    isStreaming && lines.length > 0
      ? lines.length
      : item.additions ?? liveFile?.additions;
  const liveDeletions = item.deletions ?? liveFile?.deletions ?? 0;

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation();
    void navigator.clipboard?.writeText(codeContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="space-y-1.5">
      <div className="group flex items-center justify-between gap-2 text-[12.5px] leading-5">
        <button
          type="button"
          onClick={() => (hasPreview ? setOpen((v) => !v) : onOpenFile(path))}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left transition-colors cursor-pointer"
        >
          {hasPreview ? (
            open ? (
              <ChevronDown className="h-3 w-3 text-zinc-500 shrink-0" />
            ) : (
              <ChevronRight className="h-3 w-3 text-zinc-600 group-hover:text-zinc-400 shrink-0" />
            )
          ) : (
            <span className="w-3 shrink-0" />
          )}

          {item.kind === "file_create" ? (
            <FilePlus2 className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
          ) : item.kind === "file_read" ? (
            <Eye className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
          ) : (
            <Pencil className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
          )}

          <span className="shrink-0 text-zinc-400">{verb}</span>

          <span className="inline-flex items-center gap-1.5 min-w-0 text-zinc-200 group-hover:text-white">
            <FileTypeIcon filePath={path} />
            <span className="truncate font-mono text-[12px]">{path}</span>
          </span>

          {isStreaming ? (
            <Loader2 className="h-3 w-3 animate-spin text-sky-400 shrink-0" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400/90 shrink-0" />
          )}

          {(liveAdditions !== undefined || liveDeletions > 0) && (
            <span className="shrink-0 font-mono text-[11px] tabular-nums space-x-1">
              <span className="text-emerald-400">+{liveAdditions ?? 0}</span>
              <span className="text-rose-400">-{liveDeletions}</span>
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => onOpenFile(path)}
          title={`Open ${path} in editor`}
          aria-label={`Open ${path} in editor`}
          className="shrink-0 rounded p-1 text-zinc-600 hover:bg-white/[0.06] hover:text-zinc-200 transition-colors cursor-pointer"
        >
          <ExternalLink className="h-3 w-3" />
        </button>
      </div>

      {open && hasPreview && (
        <div className="relative overflow-hidden rounded-lg border border-white/[0.08] bg-[#0B0B0E]">
          {/* Compact header inside expanded code box */}
          <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] bg-[#111115] px-2.5 py-1.5">
            <div className="flex items-center gap-2 min-w-0">
              <FileTypeIcon filePath={path} />
              <span className="truncate font-mono text-[11px] text-zinc-300">
                {path}
              </span>
              {isStreaming ? (
                <span className="inline-flex items-center gap-1 font-mono text-[10px] text-sky-400 tabular-nums shrink-0">
                  <span className="h-1.5 w-1.5 rounded-full bg-sky-400 animate-pulse" />
                  line {lines.length}
                </span>
              ) : (
                <span className="font-mono text-[10px] text-zinc-500 tabular-nums shrink-0">
                  {lines.length} lines
                </span>
              )}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleCopy}
                title="Copy file content"
                className="rounded p-1 text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200 cursor-pointer"
              >
                {copied ? (
                  <Check className="h-3 w-3 text-emerald-400" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
              </button>
              <button
                type="button"
                onClick={() => onOpenFile(path)}
                title="Open in full editor"
                className="rounded px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100 cursor-pointer"
              >
                Open
              </button>
            </div>
          </div>

          {/* Scrollable live code stream body */}
          <div
            ref={scrollRef}
            onScroll={onScroll}
            className="max-h-[236px] overflow-auto py-2 font-mono text-[11px] leading-[1.6] gyra-scroll"
          >
            {lines.length === 0 ? (
              <div className="px-3 py-1 text-zinc-500">
                Initializing stream…
                <span className="ml-1 inline-block h-3 w-1.5 bg-sky-400 align-middle animate-pulse" />
              </div>
            ) : (
              lines.map((line, idx) => {
                const isActiveWriteLine = isStreaming && idx === lines.length - 1;
                return (
                  <div
                    key={idx}
                    className={`flex px-2.5 ${
                      isActiveWriteLine ? "bg-sky-500/[0.08]" : ""
                    }`}
                  >
                    <span className="w-8 shrink-0 select-none pr-3 text-right text-zinc-600 tabular-nums">
                      {idx + 1}
                    </span>
                    <span className="whitespace-pre text-zinc-200">
                      {renderTintedLine(line)}
                      {isActiveWriteLine && (
                        <span className="ml-0.5 inline-block h-3.5 w-1.5 bg-sky-400 align-middle animate-pulse" />
                      )}
                    </span>
                  </div>
                );
              })
            )}
          </div>

          {userScrolledUp && isStreaming && (
            <button
              type="button"
              onClick={resumeTail}
              className="absolute bottom-2 right-2.5 inline-flex items-center gap-1 rounded-full border border-white/12 bg-[#16161B] px-2.5 py-1 font-mono text-[10px] text-zinc-200 shadow-md hover:bg-[#1E1E24] cursor-pointer"
            >
              <ArrowDown className="h-2.5 w-2.5 text-sky-400" />
              Follow stream
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Expandable command execution row matching the Antigravity video:
 * clean dark matte bordered box with live streaming stdout/stderr + internal scroll.
 */
function CommandRow({ item }: { item: ActivityItem }) {
  const [open, setOpen] = useState(
    item.status === "error" || Boolean(item.defaultExpanded),
  );
  const [copied, setCopied] = useState(false);

  const isRunning = item.status === "running";
  const hasOutput = Boolean(item.command || item.output || isRunning);
  const isError =
    item.status === "error" || (item.exitCode !== undefined && item.exitCode !== 0);

  const outputText = item.output ?? "";
  const { scrollRef, onScroll, userScrolledUp, resumeTail } = useSmartTailScroll(
    outputText.length,
    open && isRunning,
  );

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation();
    const text = [item.command ? `$ ${item.command}` : "", item.output ?? ""]
      .filter(Boolean)
      .join("\n");
    void navigator.clipboard?.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="space-y-1.5">
      <button
        type="button"
        onClick={() => hasOutput && setOpen((v) => !v)}
        className={`group flex items-center gap-2 text-left text-[12.5px] transition-colors max-w-full ${
          hasOutput ? "cursor-pointer" : "cursor-default"
        } ${
          isError
            ? "text-rose-300 hover:text-rose-200"
            : isRunning
              ? "text-zinc-200 hover:text-white"
              : "text-zinc-400 hover:text-zinc-200"
        }`}
      >
        <Terminal className="h-3.5 w-3.5 text-zinc-500 shrink-0" strokeWidth={1.7} />
        <span className="truncate font-mono text-[12px]">{item.label}</span>
        {isRunning ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400 shrink-0" />
        ) : isError ? (
          <AlertCircle className="h-3.5 w-3.5 text-rose-400 shrink-0" />
        ) : (
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400/90 shrink-0" />
        )}
        {hasOutput &&
          (open ? (
            <ChevronDown className="h-3 w-3 text-zinc-500 shrink-0" />
          ) : (
            <ChevronRight className="h-3 w-3 text-zinc-600 shrink-0" />
          ))}
      </button>

      {open && hasOutput && (
        <div
          className={`relative overflow-hidden rounded-lg border bg-[#0B0B0E] font-mono text-[11px] leading-[1.6] ${
            isError ? "border-rose-500/35" : "border-white/[0.08]"
          }`}
        >
          {item.command && (
            <div className="flex items-start justify-between gap-2 border-b border-white/[0.06] bg-[#111115] px-3 py-2 text-zinc-200">
              <div className="min-w-0 break-all">
                <span className="mr-1.5 select-none text-zinc-500">$</span>
                {item.command}
              </div>
              <button
                type="button"
                onClick={handleCopy}
                title="Copy command output"
                className="shrink-0 rounded p-1 text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200 cursor-pointer"
              >
                {copied ? (
                  <Check className="h-3 w-3 text-emerald-400" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
              </button>
            </div>
          )}

          <div
            ref={scrollRef}
            onScroll={onScroll}
            className="max-h-[220px] overflow-auto px-3 py-2 gyra-scroll"
          >
            <pre
              className={`whitespace-pre-wrap break-words ${
                isError ? "text-rose-200/90" : "text-zinc-400"
              }`}
            >
              {outputText || (isRunning ? "Running command…" : "")}
              {isRunning && (
                <span className="ml-0.5 inline-block h-3 w-1.5 bg-sky-400 align-middle animate-pulse" />
              )}
            </pre>
          </div>

          {userScrolledUp && isRunning && (
            <button
              type="button"
              onClick={resumeTail}
              className="absolute bottom-2 right-2.5 inline-flex items-center gap-1 rounded-full border border-white/12 bg-[#16161B] px-2.5 py-1 font-mono text-[10px] text-zinc-200 shadow-md hover:bg-[#1E1E24] cursor-pointer"
            >
              <ArrowDown className="h-2.5 w-2.5 text-sky-400" />
              Follow output
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Compact Antigravity live checklist box matching ScreenPal video frames 01, 02, 11, 21. */
function InlineStepsCard({ steps }: { steps: LiveChecklistStep[] }) {
  return (
    <div className="rounded-xl border border-white/[0.08] bg-[#0E0E11] px-3.5 py-2.5 space-y-2">
      {steps.map((step) => {
        const done = step.status === "done";
        const running = step.status === "in_progress";
        return (
          <div
            key={step.id}
            className="flex items-center gap-2.5 text-[12.5px] leading-snug"
          >
            {done ? (
              <CheckCircle2 className="h-3.5 w-3.5 text-zinc-400 shrink-0" strokeWidth={1.7} />
            ) : running ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-200 shrink-0" />
            ) : (
              <Circle className="h-3.5 w-3.5 text-zinc-600 shrink-0" strokeWidth={1.5} />
            )}
            <span
              className={
                running
                  ? "font-medium text-zinc-100"
                  : done
                    ? "text-zinc-400"
                    : "text-zinc-500"
              }
            >
              {step.title}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function SubGroupSection({
  subGroup,
  onOpenFile,
}: {
  subGroup: ActivitySubGroup;
  onOpenFile: (filePath: string) => void;
}) {
  const [expanded, setExpanded] = useState(
    subGroup.defaultExpanded !== undefined ? subGroup.defaultExpanded : true,
  );
  const [showAll, setShowAll] = useState(false);

  const MAX_VISIBLE = 8;
  const visibleItems =
    showAll || subGroup.items.length <= MAX_VISIBLE
      ? subGroup.items
      : subGroup.items.slice(0, MAX_VISIBLE);

  return (
    <div className="space-y-1.5">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="group inline-flex items-center gap-1.5 text-left text-[12.5px] text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
      >
        <span>{subGroup.summary}</span>
        {expanded ? (
          <ChevronDown className="h-3.5 w-3.5 text-zinc-500 group-hover:text-zinc-300" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 text-zinc-500 group-hover:text-zinc-300" />
        )}
      </button>

      {expanded && (
        <div className="ml-2 space-y-2">
          {visibleItems.map((item) => {
            if (item.kind === "thought") {
              return <ThoughtRow key={item.id} item={item} />;
            }

            if (item.kind === "explore") {
              return (
                <ExploreRow key={item.id} item={item} onOpenFile={onOpenFile} />
              );
            }

            if (item.kind === "package_install") {
              return (
                <div
                  key={item.id}
                  className="flex items-center gap-2 text-[12.5px] text-zinc-300"
                >
                  <Package className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
                  <span>{item.label}</span>
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400/90 shrink-0" />
                </div>
              );
            }

            if (
              item.kind === "file_edit" ||
              item.kind === "file_create" ||
              item.kind === "file_read"
            ) {
              return (
                <FileActivityRow
                  key={item.id}
                  item={item}
                  onOpenFile={onOpenFile}
                />
              );
            }

            if (item.kind === "command" || item.kind === "error") {
              return <CommandRow key={item.id} item={item} />;
            }

            if (item.kind === "search") {
              return (
                <div
                  key={item.id}
                  className="flex items-center gap-2 text-[12px] text-zinc-400"
                >
                  <Search className="h-3 w-3 text-zinc-500 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </div>
              );
            }

            return (
              <div
                key={item.id}
                className="flex items-center gap-2 text-[12px] text-zinc-400"
              >
                <Globe className="h-3 w-3 text-sky-400/80 shrink-0" />
                <span className="truncate">{item.label}</span>
              </div>
            );
          })}

          {subGroup.items.length > MAX_VISIBLE && (
            <button
              type="button"
              onClick={() => setShowAll((v) => !v)}
              className="inline-flex items-center gap-1 text-[11.5px] text-zinc-500 hover:text-zinc-300 cursor-pointer pt-0.5"
            >
              <span>
                {showAll
                  ? "Show Less"
                  : `Show More (${subGroup.items.length - MAX_VISIBLE} more)`}
              </span>
              <ChevronDown
                className={`h-3 w-3 transition-transform ${showAll ? "rotate-180" : ""}`}
              />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Antigravity + Arena collapsible activity group.
 * - Live-streaming scrollable code inside expanded file rows
 * - Live-streaming scrollable output inside expanded command rows
 * - Interleaved natural thought rows
 * - Compact checklist card + `N files changed +X -Y > [Review]` bar
 */
export function WorkedActivityGroup({
  group,
  onOpenFile,
  onOpenReview,
}: {
  group: WorkedGroup;
  onOpenFile: (filePath: string) => void;
  onOpenReview?: () => void;
}) {
  const [userExpanded, setUserExpanded] = useState<boolean | null>(
    group.defaultExpanded ? true : null,
  );
  const isExpanded = userExpanded !== null ? userExpanded : group.isRunning;

  const hasSteps =
    group.stepsCompleted !== undefined && group.stepsTotal !== undefined;

  return (
    <div className="space-y-2 py-0.5">
      <button
        type="button"
        onClick={() => setUserExpanded(!isExpanded)}
        className="group inline-flex items-center gap-2 text-left text-[12.5px] font-medium text-zinc-500 hover:text-zinc-300 transition-colors cursor-pointer select-none"
      >
        <span className="inline-flex items-center gap-1">
          {group.isRunning ? (
            <>
              <Loader2 className="h-3 w-3 animate-spin text-zinc-300 mr-0.5" />
              <span className="text-zinc-300">Working</span>
            </>
          ) : (
            <span>Worked for {formatDuration(group.durationSec)}</span>
          )}
          {isExpanded ? (
            <ChevronDown className="h-3.5 w-3.5 text-zinc-500 group-hover:text-zinc-300" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-zinc-500 group-hover:text-zinc-300" />
          )}
        </span>

        {hasSteps && (
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-zinc-500 tabular-nums">
            <span
              className={`h-2.5 w-2.5 rounded-full border ${
                group.stepsCompleted === group.stepsTotal
                  ? "border-zinc-500"
                  : "border-zinc-300 animate-pulse"
              }`}
            />
            {group.stepsCompleted}/{group.stepsTotal} steps
          </span>
        )}
      </button>

      {isExpanded && group.checklist && group.checklist.length > 0 && (
        <InlineStepsCard steps={group.checklist} />
      )}

      {isExpanded && group.subGroups.length > 0 && (
        <div className="ml-2 space-y-2.5 border-l border-white/[0.07] pl-3">
          {group.subGroups.map((sg) => (
            <SubGroupSection
              key={sg.id}
              subGroup={sg}
              onOpenFile={onOpenFile}
            />
          ))}
        </div>
      )}

      {/* Antigravity "N files changed +X -Y >  [Review]" bar */}
      {!group.isRunning && group.changedSummary && group.changedSummary.filesCount > 0 && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-[#101013] px-3 py-2">
          <button
            type="button"
            onClick={onOpenReview}
            className="inline-flex items-center gap-2 text-[12px] text-zinc-300 hover:text-white transition-colors cursor-pointer"
          >
            <span>
              {group.changedSummary.filesCount}{" "}
              {group.changedSummary.filesCount === 1 ? "file" : "files"} changed
            </span>
            <span className="font-mono text-[11px] tabular-nums space-x-1">
              <span className="text-emerald-400">
                +{group.changedSummary.additions}
              </span>
              <span className="text-rose-400">
                -{group.changedSummary.deletions}
              </span>
            </span>
            <ChevronRight className="h-3.5 w-3.5 text-zinc-500" />
          </button>

          <button
            type="button"
            onClick={onOpenReview}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.09] bg-[#17171B] px-2.5 py-1 text-[11.5px] font-medium text-zinc-200 hover:border-white/20 hover:bg-[#1E1E24] transition-colors cursor-pointer"
          >
            <FileDiff className="h-3.5 w-3.5 text-zinc-400" />
            Review
          </button>
        </div>
      )}
    </div>
  );
}
