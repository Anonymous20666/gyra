"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Drawer } from "vaul";
import {
  ArrowRight,
  AtSign,
  ChevronDown,
  FileCode2,
  Folder,
  Globe,
  Mic,
  MicOff,
  Paperclip,
  Plug,
  Plus,
  Slash,
  Sparkles,
  Square,
  SquareSlash,
  Swords,
  Terminal,
  X,
} from "lucide-react";
import type { ContextTag, DemoMeta, ModelTier } from "@/src/lib/demoTypes";
import { useCodingStore } from "@/src/lib/workspaceStore";
import { MiniPreviewTile } from "./MiniPreviewTile";
import { PaginatedQuestionDock } from "./PaginatedQuestionDock";
import { ActionHint } from "./ActionHint";

const SLASH_ACTIONS: ContextTag[] = [
  { id: "sl-antislop", kind: "slash", label: "/anti-slop", detail: "High-craft UI & zero-stubbing audit" },
  { id: "sl-plan", kind: "slash", label: "/plan", detail: "SaaS Revenue & Churn Dashboard" },
  { id: "sl-arena", kind: "slash", label: "/arena", detail: "Side-by-side live model Arena" },
  { id: "sl-qa", kind: "slash", label: "/qa", detail: "Autonomous live browser QA & self-heal" },
  { id: "sl-board", kind: "slash", label: "/board", detail: "Parallel multi-agent Kanban board" },
  { id: "sl-diff", kind: "slash", label: "/diff", detail: "Multi-file diff & SQL safety PR gate" },
  { id: "sl-canvas", kind: "slash", label: "/canvas", detail: "Visual click-to-edit design canvas" },
  { id: "sl-checkpoint", kind: "slash", label: "/checkpoint", detail: "Time-travel snapshot rollback" },
  { id: "sl-takeover", kind: "slash", label: "/takeover", detail: "Diagnostics terminal & Human Take Over" },
  { id: "sl-mcp", kind: "slash", label: "/mcp", detail: "Linear, Neon, GitHub & Vercel MCP deploy" },
];

const MODEL_OPTIONS: Array<{ id: ModelTier; label: string; tierTag: string }> = [
  { id: "gyra-max", label: "Vinsin Max", tierTag: "High" },
  { id: "gyra-pro", label: "Vinsin Pro", tierTag: "Balanced" },
  { id: "auto", label: "Vinsin Auto", tierTag: "Adaptive" },
  { id: "arena-dual", label: "Arena Dual", tierTag: "2x" },
];

export function RemoteComposer({
  currentDemo: _currentDemo,
  onSubmitPrompt,
  onOpenPreview,
  previewExpanded,
}: {
  currentDemo: DemoMeta;
  onSubmitPrompt: (prompt: string, tags: ContextTag[]) => void;
  onOpenPreview: () => void;
  previewExpanded: boolean;
}) {
  const files = useCodingStore((s) => s.live.files);
  const telemetry = useCodingStore((s) => s.telemetry);
  const modelTier = useCodingStore((s) => s.modelTier);
  const setModelTier = useCodingStore((s) => s.setModelTier);
  const dualMode = useCodingStore((s) => s.dualMode);
  const setDualMode = useCodingStore((s) => s.setDualMode);
  const upsertFile = useCodingStore((s) => s.upsertFile);
  const abortRun = useCodingStore((s) => s.abortRun);
  const activeQuestionFlow = useCodingStore((s) => s.activeQuestionFlow);
  const experienceMode = useCodingStore((s) => s.experienceMode);
  const openDevPack = useCodingStore((s) => s.openDevPack);
  const isPro = experienceMode === "pro";

  const [draft, setDraft] = useState("");
  const [tags, setTags] = useState<ContextTag[]>([]);
  const [execMode, setExecMode] = useState<"Agent" | "Plan">("Agent");
  const [pickerMode, setPickerMode] = useState<"slash" | "mention" | null>(null);
  const [pickerFilter, setPickerFilter] = useState("");
  const [pickerIdx, setPickerIdx] = useState(0);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [addContextOpen, setAddContextOpen] = useState(false);
  const [isDesktopViewport, setIsDesktopViewport] = useState(true);
  const [listening, setListening] = useState(false);
  const [micNote, setMicNote] = useState<string | null>(null);

  useEffect(() => {
    const mql = window.matchMedia("(min-width: 1024px)");
    const sync = () => setIsDesktopViewport(mql.matches);
    sync();
    mql.addEventListener("change", sync);
    const addContextItems = isPro
    ? [
        { id: "files" as const, label: "Files", Icon: Paperclip },
        { id: "folder" as const, label: "Folder", Icon: Folder },
        { id: "mentions" as const, label: "Mentions", Icon: AtSign },
        { id: "actions" as const, label: "Actions", Icon: SquareSlash },
        { id: "browser" as const, label: "Browser", Icon: Globe },
        { id: "devpack" as const, label: "Dev Pack (MCP · GitHub · Pkg)", Icon: Plug },
      ]
    : [
        { id: "files" as const, label: "Upload Files or Images", Icon: Paperclip },
        { id: "folder" as const, label: "Upload Folder", Icon: Folder },
        { id: "browser" as const, label: "Reference Live Browser", Icon: Globe },
        { id: "devpack" as const, label: "Connectors & GitHub", Icon: Plug },
      ];

  return () => mql.removeEventListener("change", sync);
  }, []);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const modelRef = useRef<HTMLDivElement | null>(null);
  const addMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (modelMenuOpen && modelRef.current && !modelRef.current.contains(e.target as Node)) {
        setModelMenuOpen(false);
      }
      if (addContextOpen && addMenuRef.current && !addMenuRef.current.contains(e.target as Node)) {
        if (window.innerWidth >= 1024) setAddContextOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    const addContextItems = isPro
    ? [
        { id: "files" as const, label: "Files", Icon: Paperclip },
        { id: "folder" as const, label: "Folder", Icon: Folder },
        { id: "mentions" as const, label: "Mentions", Icon: AtSign },
        { id: "actions" as const, label: "Actions", Icon: SquareSlash },
        { id: "browser" as const, label: "Browser", Icon: Globe },
        { id: "devpack" as const, label: "Dev Pack (MCP · GitHub · Pkg)", Icon: Plug },
      ]
    : [
        { id: "files" as const, label: "Upload Files or Images", Icon: Paperclip },
        { id: "folder" as const, label: "Upload Folder", Icon: Folder },
        { id: "browser" as const, label: "Reference Live Browser", Icon: Globe },
        { id: "devpack" as const, label: "Connectors & GitHub", Icon: Plug },
      ];

  return () => window.removeEventListener("mousedown", onDown);
  }, [modelMenuOpen, addContextOpen]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(140, Math.max(28, el.scrollHeight))}px`;
  }, [draft]);

  const mentionItems = useMemo<ContextTag[]>(() => {
    const fileTags: ContextTag[] = Object.keys(files)
      .sort()
      .map((p) => ({
        id: `file-${p}`,
        kind: "file",
        label: `@${p.split("/").pop() ?? p}`,
        detail: p,
      }));
    return [
      ...fileTags,
      { id: "ctx-terminal", kind: "context", label: "@terminal", detail: "Latest sandbox shell output" },
      { id: "ctx-diff", kind: "context", label: "@diff", detail: "Current branch changes" },
    ];
  }, [files]);

  const pickerItems = useMemo(() => {
    if (!pickerMode) return [];
    const list = pickerMode === "slash" ? SLASH_ACTIONS : mentionItems;
    const q = pickerFilter.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        (item.detail?.toLowerCase().includes(q) ?? false),
    );
  }, [pickerMode, pickerFilter, mentionItems]);

  const safeIdx = Math.min(pickerIdx, Math.max(0, pickerItems.length - 1));

  const addTag = (tag: ContextTag) => {
    setTags((prev) => (prev.some((t) => t.label === tag.label) ? prev : [...prev, tag]));
    textareaRef.current?.focus();
  };

  const removeTag = (label: string) => {
    setTags((prev) => prev.filter((t) => t.label !== label));
  };

  const selectPickerItem = (item: ContextTag) => {
    addTag(item);
    setDraft((prev) => prev.replace(/(?:^|\s)[/@][^\s]*$/, "").trimStart());
    setPickerMode(null);
    setPickerFilter("");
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

  const submitPrompt = () => {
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
        selectPickerItem(pickerItems[safeIdx]);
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
      submitPrompt();
    }
  };

  const handleAttachFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const picked = Array.from(fileList).slice(0, 12);
    for (const file of picked) {
      const rel =
        (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
        `uploads/${file.name}`;
      const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
      const isImage = ["png", "jpg", "jpeg", "webp", "gif", "svg"].includes(ext);
      const content = isImage
        ? `/* Uploaded image asset: ${file.name} (${Math.max(1, Math.round(file.size / 1024))} KB) */`
        : await file.text().catch(() => "");
      const lang =
        ext === "tsx" || ext === "jsx"
          ? "tsx"
          : ext === "sql"
            ? "sql"
            : ext === "css"
              ? "css"
              : ext === "json"
                ? "json"
                : ext === "md"
                  ? "md"
                  : "ts";
      upsertFile({ path: rel, language: lang, content, modified: true });
      addTag({
        id: `att-${rel}`,
        kind: "file",
        label: `@${file.name}`,
        detail: rel,
      });
    }
    e.target.value = "";
  };

  const triggerAddContextAction = (action: "files" | "folder" | "mentions" | "actions" | "browser" | "devpack") => {
    setAddContextOpen(false);
    if (action === "devpack") {
      openDevPack("mcp");
      return;
    }
    if (action === "files") {
      fileInputRef.current?.click();
      return;
    }
    if (action === "folder") {
      folderInputRef.current?.click();
      return;
    }
    if (action === "mentions") {
      setPickerMode("mention");
      setPickerFilter("");
      setPickerIdx(0);
      textareaRef.current?.focus();
      return;
    }
    if (action === "actions") {
      setPickerMode("slash");
      setPickerFilter("");
      setPickerIdx(0);
      textareaRef.current?.focus();
      return;
    }
    if (action === "browser") {
      addTag({
        id: "ctx-browser",
        kind: "context",
        label: "@browser",
        detail: "Live preview browser & DevTools context",
      });
    }
  };

  const handleVoiceToggle = () => {
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const SpeechRec = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!SpeechRec) {
      setMicNote("Voice input unavailable in this browser.");
      setTimeout(() => setMicNote(null), 2600);
      return;
    }
    if (listening) {
      setListening(false);
      return;
    }
    try {
      const rec = new SpeechRec();
      rec.lang = "en-US";
      rec.interimResults = false;
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript ?? "";
        if (transcript) {
          setDraft((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      rec.onerror = () => setListening(false);
      rec.onend = () => setListening(false);
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
    }
  };

  const activeModel =
    MODEL_OPTIONS.find((m) => m.id === modelTier) ?? MODEL_OPTIONS[0];
  const isStreaming = telemetry.state === "streaming";
  const canSend = draft.trim().length > 0 || tags.length > 0;
  const hasDockedQuestion = Boolean(activeQuestionFlow);

  const addContextItems = isPro
    ? [
        { id: "files" as const, label: "Files", Icon: Paperclip },
        { id: "folder" as const, label: "Folder", Icon: Folder },
        { id: "mentions" as const, label: "Mentions", Icon: AtSign },
        { id: "actions" as const, label: "Actions", Icon: SquareSlash },
        { id: "browser" as const, label: "Browser", Icon: Globe },
        { id: "devpack" as const, label: "Dev Pack (MCP · GitHub · Pkg)", Icon: Plug },
      ]
    : [
        { id: "files" as const, label: "Upload Files or Images", Icon: Paperclip },
        { id: "folder" as const, label: "Upload Folder", Icon: Folder },
        { id: "browser" as const, label: "Reference Live Browser", Icon: Globe },
        { id: "devpack" as const, label: "Connectors & GitHub", Icon: Plug },
      ];

  return (
    <div
      className="relative shrink-0 bg-[#0D0D0F] px-3 pt-1.5"
      style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
    >
      {/* Anchored @ / / Popover (solid matte, zero glass) */}
      {pickerMode && (
        <div className="mb-2 overflow-hidden rounded-xl border border-white/12 bg-[#161618] shadow-[0_18px_44px_rgba(0,0,0,0.85)]">
          <div className="flex items-center justify-between border-b border-white/[0.07] bg-[#121214] px-3 py-1.5 font-mono text-[10px] text-zinc-400">
            <span className="inline-flex items-center gap-1.5">
              {pickerMode === "slash" ? (
                <>
                  <Slash className="h-3 w-3 text-sky-400" /> Actions &amp; Skills
                </>
              ) : (
                <>
                  <AtSign className="h-3 w-3 text-emerald-400" /> Files &amp; Context
                </>
              )}
            </span>
            <span className="text-zinc-500">↑↓ · ↵ insert · ESC</span>
          </div>
          <div className="max-h-48 overflow-y-auto p-1 gyra-scroll">
            {pickerItems.length === 0 ? (
              <div className="px-3 py-3 text-[11.5px] text-zinc-500">
                No matches found.
              </div>
            ) : (
              pickerItems.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setPickerIdx(idx)}
                  onClick={() => selectPickerItem(item)}
                  className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                    idx === safeIdx
                      ? "bg-[#222226] text-zinc-50"
                      : "text-zinc-300 hover:bg-[#1C1C20]"
                  }`}
                >
                  <span className="inline-flex items-center gap-2 min-w-0 font-mono text-[11.5px] font-medium">
                    {item.kind === "slash" ? (
                      <Sparkles className="h-3 w-3 text-sky-400 shrink-0" />
                    ) : item.kind === "file" ? (
                      <FileCode2 className="h-3 w-3 text-emerald-400 shrink-0" />
                    ) : (
                      <Terminal className="h-3 w-3 text-zinc-400 shrink-0" />
                    )}
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span className="truncate text-[11px] text-zinc-500">
                    {item.detail}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {micNote && (
        <div className="mb-1 text-right font-mono text-[10px] text-amber-300">
          {micNote}
        </div>
      )}

      {/* Unified Integrated Row: [Mini Preview] [Ephemeral Paginated Question Dock + Matte Prompt Box] */}
      <div className="flex items-end gap-2">
        <ActionHint
          title={previewExpanded ? "Hide Live Preview" : "Open Live App Preview"}
          description="Click to view your running app side-by-side. Press and hold any control for help."
          side="top"
          align="left"
        >
          <MiniPreviewTile
            onOpenPreview={onOpenPreview}
            isExpanded={previewExpanded}
          />
        </ActionHint>

        <div className="flex min-w-0 flex-1 flex-col">
          {/* Ephemeral Paginated Suggestion/Question Box — appears ONLY when AI asks, leaves when answered */}
          {activeQuestionFlow && (
            <PaginatedQuestionDock flow={activeQuestionFlow} />
          )}

          {/* Solid Matte Prompt Box (seamless top join when question dock is active) */}
          <div
            className={`flex min-w-0 flex-1 flex-col justify-between border border-white/10 bg-[#141416] px-3 pt-2.5 pb-2 focus-within:border-white/20 transition-colors ${
              hasDockedQuestion ? "rounded-b-2xl rounded-t-none" : "rounded-2xl"
            }`}
          >
            {/* Removable inline context tags */}
            {tags.length > 0 && (
              <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                {tags.map((tag) => (
                  <span
                    key={tag.label}
                    className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[10.5px] ${
                      tag.kind === "slash"
                        ? "border-sky-400/35 bg-sky-500/12 text-sky-200"
                        : "border-emerald-400/30 bg-emerald-500/10 text-emerald-200"
                    }`}
                  >
                    <span>{tag.label}</span>
                    <button
                      type="button"
                      onClick={() => removeTag(tag.label)}
                      aria-label={`Remove ${tag.label}`}
                      className="text-zinc-400 hover:text-white cursor-pointer"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            {/* Multiline prompt input */}
            <textarea
              ref={textareaRef}
              rows={1}
              value={draft}
              onChange={(e) => handleDraftChange(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                isPro
                  ? "Ask anything, @ to mention, / for actions"
                  : "Describe what you want to build or change…"
              }
              className="w-full resize-none bg-transparent text-[13.5px] leading-relaxed text-zinc-100 placeholder:text-zinc-500 outline-none"
            />

            {/* Bottom Action Row */}
            <div className="mt-1.5 flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1 min-w-0">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".ts,.tsx,.js,.jsx,.json,.css,.sql,.md,.txt,.html,.py,image/*"
                  onChange={(e) => void handleAttachFiles(e)}
                  className="hidden"
                />
                <input
                  ref={folderInputRef}
                  type="file"
                  multiple
                  // @ts-expect-error webkitdirectory is supported by Chromium/Safari/Firefox for folder uploads
                  webkitdirectory=""
                  directory=""
                  onChange={(e) => void handleAttachFiles(e)}
                  className="hidden"
                />

                {/* + Add Context Trigger (Antigravity Sheet on Mobile / Popover on Desktop) */}
                <div ref={addMenuRef} className="relative">
                  <ActionHint
                    title="Attach Files or Context"
                    description="Upload screenshots, code files, or folders so the AI can work directly with them."
                    side="top"
                    align="left"
                  >
                    <button
                      type="button"
                      onClick={() => setAddContextOpen((v) => !v)}
                      aria-expanded={addContextOpen}
                      aria-label="Add context"
                      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-all active:scale-[0.96] cursor-pointer ${
                        addContextOpen
                          ? "border-white/15 bg-white/10 text-zinc-100"
                          : "border-transparent text-zinc-400 hover:border-white/10 hover:bg-white/[0.06] hover:text-zinc-100"
                      }`}
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </ActionHint>

                  {/* Desktop Anchored Popover */}
                  {addContextOpen && isDesktopViewport && (
                    <div className="absolute bottom-[calc(100%+8px)] left-0 z-50 w-56 overflow-hidden rounded-xl border border-white/12 bg-[#141416] py-1.5 shadow-[0_20px_50px_rgba(0,0,0,0.88)]">
                      <div className="px-3.5 py-1.5 text-[11.5px] font-medium text-zinc-500">
                        Add Context
                      </div>
                      {addContextItems.map(({ id, label, Icon }) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => triggerAddContextAction(id)}
                          className="flex w-full items-center gap-3 px-3.5 py-2 text-left text-[13px] text-zinc-200 hover:bg-[#202024] transition-colors cursor-pointer"
                        >
                          <Icon className="h-4 w-4 text-zinc-400 shrink-0" strokeWidth={1.7} />
                          <span>{label}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {isPro && (
                  <>
                    <ActionHint
                      title="Mention a File (@)"
                      description="Pin a specific file, terminal output, or diff directly into your prompt."
                      shortcut="@"
                      side="top"
                      align="left"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setPickerMode((m) => (m === "mention" ? null : "mention"));
                          setPickerFilter("");
                          setPickerIdx(0);
                        }}
                        aria-label="Mention file"
                        className={`hidden sm:inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-all active:scale-[0.96] cursor-pointer ${
                          pickerMode === "mention"
                            ? "border-emerald-400/35 bg-white/10 text-emerald-300"
                            : "border-transparent text-zinc-400 hover:border-white/10 hover:bg-white/[0.06] hover:text-zinc-100"
                        }`}
                      >
                        <AtSign className="h-3.5 w-3.5" />
                      </button>
                    </ActionHint>

                    <ActionHint
                      title="Quick Actions & Skills (/)"
                      description="Run built-in workflows like /plan, /qa, /diff, or /anti-slop."
                      shortcut="/"
                      side="top"
                      align="left"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setPickerMode((m) => (m === "slash" ? null : "slash"));
                          setPickerFilter("");
                          setPickerIdx(0);
                        }}
                        aria-label="Insert action or skill"
                        className={`hidden sm:inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-all active:scale-[0.96] cursor-pointer ${
                          pickerMode === "slash"
                            ? "border-sky-400/35 bg-white/10 text-sky-300"
                            : "border-transparent text-zinc-400 hover:border-white/10 hover:bg-white/[0.06] hover:text-zinc-100"
                        }`}
                      >
                        <Slash className="h-3.5 w-3.5" />
                      </button>
                    </ActionHint>

                    <div ref={modelRef} className="relative">
                      <ActionHint
                        title="AI Model Tier"
                        description="Switch between balanced speed, deep reasoning, or adaptive routing."
                        side="top"
                        align="left"
                      >
                        <button
                          type="button"
                          onClick={() => setModelMenuOpen((v) => !v)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-transparent px-2 py-1 text-[12px] text-zinc-300 hover:border-white/10 hover:bg-white/[0.06] hover:text-white transition-all cursor-pointer"
                        >
                          <Sparkles className="h-3 w-3 text-sky-400 shrink-0" />
                          <span className="truncate font-medium">{activeModel.label}</span>
                          <span className="hidden md:inline text-zinc-500">
                            {activeModel.tierTag}
                          </span>
                          <ChevronDown className="h-3 w-3 text-zinc-500" />
                        </button>
                      </ActionHint>

                      {modelMenuOpen && (
                        <div className="absolute bottom-[calc(100%+6px)] left-0 z-50 w-44 rounded-xl border border-white/12 bg-[#161618] p-1 shadow-[0_16px_40px_rgba(0,0,0,0.85)]">
                          {MODEL_OPTIONS.map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => {
                                setModelTier(opt.id);
                                setModelMenuOpen(false);
                              }}
                              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[11.5px] cursor-pointer ${
                                modelTier === opt.id
                                  ? "bg-[#222226] text-white font-medium"
                                  : "text-zinc-300 hover:bg-[#1C1C20]"
                              }`}
                            >
                              <span>{opt.label}</span>
                              <span className="font-mono text-[10px] text-zinc-500">
                                {opt.tierTag}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <ActionHint
                      title="Agent vs Plan Mode"
                      description="Agent writes code and runs tools immediately; Plan drafts a step-by-step blueprint first."
                      side="top"
                      align="left"
                    >
                      <button
                        type="button"
                        onClick={() => setExecMode((m) => (m === "Agent" ? "Plan" : "Agent"))}
                        className="hidden sm:inline-flex items-center rounded-md border border-transparent px-1.5 py-0.5 font-mono text-[10.5px] text-zinc-500 hover:border-white/10 hover:bg-white/[0.06] hover:text-zinc-300 transition-all cursor-pointer"
                      >
                        {execMode}
                      </button>
                    </ActionHint>
                  </>
                )}

                <ActionHint
                  title={dualMode ? "Compare 2 Designs Active" : "Compare 2 Designs (Option A vs B)"}
                  description="Two independent AI builders create separate versions side-by-side so you can preview both and keep the winner."
                  side="top"
                  align="left"
                >
                  <button
                    type="button"
                    onClick={() => setDualMode(!dualMode)}
                    aria-pressed={dualMode}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10.5px] transition-all active:scale-[0.97] cursor-pointer ${
                      dualMode
                        ? "border-amber-400/50 bg-amber-500/15 text-amber-200"
                        : "border-transparent text-zinc-400 hover:border-white/10 hover:bg-white/[0.06] hover:text-zinc-200"
                    }`}
                  >
                    <Swords className="h-3 w-3" />
                    <span>{isPro ? "Dual" : "Compare 2"}</span>
                  </button>
                </ActionHint>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <ActionHint
                  title="Voice Dictation"
                  description="Speak your idea out loud and Vinsin transcribes it directly into the prompt box."
                  side="top"
                  align="right"
                >
                  <button
                    type="button"
                    onClick={handleVoiceToggle}
                    aria-label="Voice input"
                    className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border transition-all active:scale-[0.96] cursor-pointer ${
                      listening
                        ? "border-rose-400/40 bg-rose-500/20 text-rose-300 animate-pulse"
                        : "border-transparent text-zinc-400 hover:border-white/10 hover:bg-white/[0.06] hover:text-zinc-200"
                    }`}
                  >
                    {listening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                  </button>
                </ActionHint>

                {isStreaming ? (
                  <ActionHint
                    title="Stop AI Run"
                    description="Safely pause the current generation without losing files already written."
                    side="top"
                    align="right"
                  >
                    <button
                      type="button"
                      onClick={abortRun}
                      aria-label="Stop generation"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-rose-500/90 text-white hover:bg-rose-500 transition-colors cursor-pointer"
                    >
                      <Square className="h-2.5 w-2.5 fill-current" />
                    </button>
                  </ActionHint>
                ) : (
                  <ActionHint
                    title="Send Message"
                    description="Press Enter to send your prompt and start building."
                    shortcut="↵"
                    side="top"
                    align="right"
                  >
                    <button
                      type="button"
                      onClick={submitPrompt}
                      disabled={!canSend}
                      aria-label="Send prompt"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.11] text-zinc-100 hover:bg-zinc-100 hover:text-zinc-950 disabled:opacity-35 transition-all active:scale-[0.95] cursor-pointer"
                    >
                      <ArrowRight className="h-3.5 w-3.5" strokeWidth={2.2} />
                    </button>
                  </ActionHint>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Antigravity "Add Context" Bottom Sheet */}
      {!isDesktopViewport && (
        <Drawer.Root open={addContextOpen} onOpenChange={setAddContextOpen}>
          <Drawer.Portal>
            <Drawer.Overlay className="fixed inset-0 z-50 bg-black/65" />
            <Drawer.Content
              className="fixed inset-x-0 bottom-0 z-50 rounded-t-2xl border-t border-white/10 bg-[#111113] pb-4 pt-2 outline-none"
              style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
            >
              <div className="mx-auto mb-3 h-1 w-9 rounded-full bg-zinc-700" />
              <Drawer.Title className="px-4 pb-2 text-[12.5px] font-medium text-zinc-500">
                Add Context
              </Drawer.Title>
              <div className="space-y-0.5 px-1">
                {addContextItems.map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => triggerAddContextAction(id)}
                    className="flex w-full items-center gap-3.5 rounded-xl px-3.5 py-3 text-left text-[14.5px] text-zinc-200 active:bg-white/[0.08] hover:bg-white/[0.05] transition-colors cursor-pointer"
                  >
                    <Icon className="h-4 w-4 text-zinc-400 shrink-0" strokeWidth={1.7} />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </Drawer.Content>
          </Drawer.Portal>
        </Drawer.Root>
      )}
    </div>
  );
}
