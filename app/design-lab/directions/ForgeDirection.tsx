"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowDown,
  ArrowLeft,
  Blocks,
  Bot,
  Bug,
  ChevronDown,
  ChevronRight,
  Code2,
  Columns2,
  Eye,
  FileDiff,
  Folder,
  FolderKanban,
  FolderOpen,
  FolderPlus,
  GitPullRequest,
  Globe,
  Home,
  LayoutGrid,
  LogOut,
  Maximize2,
  MessageSquare,
  Minimize2,
  Moon,
  Paintbrush,
  PanelLeft,
  PanelRight,
  Plus,
  Rocket,
  Search,
  Settings,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Terminal,
  X,
} from "lucide-react";
import GyraMark from "@/app/components/GyraMark";
import { extractEditedLineRange } from "@/app/lib/coding/messageFormatting";
import { FileTypeIcon } from "../components/BrandFileIcons";
import { BrowserStageView } from "../components/BrowserStageView";
import { EditableCodeStage } from "../components/EditableCodeStage";
import { EvalLabStageView } from "../components/EvalLabStageView";
import { GenUiAnalyzingFlow } from "../components/GenUiAnalyzingFlow";
import { GyraSelect } from "../components/GyraSelect";
import { InteractivePreviewApp } from "../components/InteractivePreviewApp";
import { ModernPromptComposer } from "../components/ModernPromptComposer";
import {
  ObsidianCommandPalette,
  ObsidianWorkspaceHub,
  type PaletteScope,
} from "../components/ObsidianWorkspaceHub";
import { ResizableSplitDivider } from "../components/ResizableSplitDivider";
import { TerminalStageView } from "../components/TerminalStageView";
import { UserMessageBubble } from "../components/UserMessageBubble";
import { WebCrawlerStageView } from "../components/WebCrawlerStageView";
import {
  DASHBOARD_LAUNCHERS,
  buildSandboxNamespaceOverview,
  clampEdgeSplit,
  getChangedFiles,
  getSmartSuggestionsForRun,
  isTerminalMcpConnected,
  resolveLeftSidebarSlide,
  resolveWorkspaceSlide,
  type ExecutionMode,
  type IsolatedProjectTemplate,
  type SandboxRuntimeStatus,
  type StageTab,
} from "../data/prototypeEngine";
import type { DirectionSharedProps } from "./directionTypes";

type ForgeStageView = "hub" | StageTab;
type DesktopWorkspaceLayout = "chat" | "stage" | "split";

/**
 * Direction 2 — FORGE (Obsidian Agent Studio)
 * Pure matte obsidian minimalist workspace: clean left Agent stream + right Workspace Hub
 * (Search tabs/files, Customize Sections, Review/Open File/Terminal, Artifacts, Subagents,
 * Background Tasks) + scoped Cmd+K File/Command Palette + collapsible File Explorer & Shell.
 */
export function ForgeDirection(props: DirectionSharedProps) {
  const {
    gyraAccount,
    onGoToMainDashboard,
    onSignOutGyra,
    surface,
    onChangeSurface,
    projects,
    conversationProjects,
    activeProject,
    projectRootFolder,
    onSelectProject,
    onCreateIsolatedProject,
    onAddProjectToConversation,
    conversations = [],
    activeConversationId,
    onSelectConversation,
    onNewConversation,
    files,
    directories,
    gitStatus,
    openTabs,
    onCloseTab,
    activeFilePath,
    onSelectFile,
    onUpdateFile,
    onCreateFile,
    onCreateFolder,
    onRenamePath,
    onDeletePath,
    onSaveCrawledFile,
    onRevertFile,
    onUploadFiles,
    onRefreshWorkspace,
    activeTab,
    onChangeTab,
    runs,
    onSubmitPrompt,
    aiSuggestions = [],
    aiSuggestionsLoading = false,
    aiSuggestionsSource = "ai",
    aiSuggestionsDismissed = false,
    onRefreshAiSuggestions,
    onDismissAiSuggestions,
    queuedPrompts = [],
    onEditQueuedPrompt,
    onDeleteQueuedPrompt,
    onSteerQueuedPrompt,
    onRevertSteeringToPrompt,
    composerExternalInsert,
    onRetryRun,
    onReverseRun,
    onApprovePlan,
    onStopRun,
    appliedDiffIds,
    onApplyDiffSuggestion,
    onRevertDiffSuggestion,
    onApplyAllDiffSuggestions,
    onRevertAllDiffSuggestions,
    browserUrl,
    onNavigateBrowser,
    terminalEntries,
    onRunTerminalCommand,
    onClearTerminal,
    connectors,
    onToggleConnector,
    onOpenConnectors,
    onOpenShip,
    onOpenSharePreview,
    models,
    activeModelId,
    onSelectModel,
    onOpenModelManager,
    questionFlow,
    onAnswerQuestion,
    onChangeQuestionPage,
    onDismissQuestionFlow,
    onTriggerQuestionFlow,
    checkpoints,
    activeCheckpointId,
    onRestoreCheckpoint,
    settings,
    onChangeSettings,
    onOpenSettings,
    onNotify,
  } = props;

  // Chat-first default for vibe coders: left Conversations & Settings sidebar + right extendable Workspace panel
  const [workspaceLayout, setWorkspaceLayout] = useState<DesktopWorkspaceLayout>("chat");
  const [showHub, setShowHub] = useState(false);
  const [moreStageOpen, setMoreStageOpen] = useState(false);
  const [explorerOpen, setExplorerOpen] = useState(false);
  const [paletteState, setPaletteState] = useState<{ open: boolean; scope: PaletteScope }>({
    open: false,
    scope: "files",
  });
  const [execMode, setExecMode] = useState<ExecutionMode>("build");
  const [composerInsert, setComposerInsert] = useState<{
    text: string;
    nonce: number;
    replace?: boolean;
  } | null>(null);
  const effectiveComposerInsert = useMemo(() => {
    if (!composerInsert) return composerExternalInsert ?? null;
    if (!composerExternalInsert) return composerInsert;
    return composerExternalInsert.nonce >= composerInsert.nonce
      ? composerExternalInsert
      : composerInsert;
  }, [composerExternalInsert, composerInsert]);
  const [searchQuery, setSearchQuery] = useState("");
  const [convFilterOpen, setConvFilterOpen] = useState(false);
  const [convFilterText, setConvFilterText] = useState("");
  const [projectsExpanded, setProjectsExpanded] = useState(true);
  const [expandedProjectIds, setExpandedProjectIds] = useState<Record<string, boolean>>({});
  const [showAllConvs, setShowAllConvs] = useState(false);
  const [creatingProject, setCreatingProject] = useState(false);
  const [newProjectName, setNewProjectName] = useState("");
  const [newProjectTemplate, setNewProjectTemplate] = useState<IsolatedProjectTemplate>("web_app");
  const [focusedFolderPath, setFocusedFolderPath] = useState<string | null>(null);
  const [browsingFolderPath, setBrowsingFolderPath] = useState<string | null>(null);
  const [addingConvProject, setAddingConvProject] = useState(false);
  const [newConvProjName, setNewConvProjName] = useState("");
  const [mobilePane, setMobilePane] = useState<
    "agent" | "hub" | "code" | "changes" | "preview" | "browser" | "crawler" | "terminal" | "eval"
  >("agent");
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const latestTurnRef = useRef<HTMLDivElement | null>(null);
  const latestContentEndRef = useRef<HTMLDivElement | null>(null);
  const prevRunCountRef = useRef<number>(runs.length);
  const isFollowingBottomRef = useRef<boolean>(true);
  const lastScrollTopRef = useRef<number>(0);
  const touchStartYRef = useRef<number | null>(null);
  const isProgrammaticScrollRef = useRef<boolean>(false);
  const [detachedFromBottom, setDetachedFromBottom] = useState(false);

  const activeRun = runs[0];
  const timelineCount = activeRun?.timelineItems?.length ?? activeRun?.steps.length ?? 0;
  const streamSignature = `${runs.length}:${timelineCount}:${Math.floor((activeRun?.thoughtTrace.text.length ?? 0) / 36)}:${Math.floor((activeRun?.summary.length ?? 0) / 48)}:${activeRun?.status ?? "idle"}`;

  // Measure the live bottom edge of the latest turn's actual content (excluding the push-up cushion)
  const getLiveContentBottomOffset = useCallback((scroller: HTMLDivElement): number => {
    const endEl = latestContentEndRef.current;
    if (!endEl) return scroller.scrollHeight;
    const scrollerRect = scroller.getBoundingClientRect();
    const endRect = endEl.getBoundingClientRect();
    return endRect.bottom - scrollerRect.top + scroller.scrollTop;
  }, []);

  // Push a newly sent message up toward the top of the viewport so prior messages move out of the way
  const pushLatestTurnToTop = useCallback((behavior: ScrollBehavior = "smooth") => {
    const scroller = chatScrollRef.current;
    const turnEl = latestTurnRef.current;
    if (!scroller || !turnEl) return;
    const scrollerRect = scroller.getBoundingClientRect();
    const turnRect = turnEl.getBoundingClientRect();
    const targetTop = Math.max(0, turnRect.top - scrollerRect.top + scroller.scrollTop - 16);
    isProgrammaticScrollRef.current = true;
    scroller.scrollTo({ top: targetTop, behavior });
    lastScrollTopRef.current = targetTop;
    window.setTimeout(() => {
      isProgrammaticScrollRef.current = false;
      if (chatScrollRef.current) {
        lastScrollTopRef.current = chatScrollRef.current.scrollTop;
      }
    }, behavior === "smooth" ? 360 : 60);
  }, []);

  // Follow the actual streaming edge without overshooting into the blank bottom push-up cushion
  const pinScrollToBottom = useCallback(
    (behavior: ScrollBehavior = "auto", forceFollow = false) => {
      const scroller = chatScrollRef.current;
      if (!scroller) return;
      const contentBottom = getLiveContentBottomOffset(scroller);
      const desiredTop = Math.max(0, contentBottom - scroller.clientHeight + 28);
      if (!forceFollow && desiredTop <= scroller.scrollTop + 4) {
        return;
      }
      isProgrammaticScrollRef.current = true;
      if (behavior === "smooth") {
        scroller.scrollTo({ top: desiredTop, behavior: "smooth" });
      } else {
        scroller.scrollTop = desiredTop;
      }
      lastScrollTopRef.current = scroller.scrollTop;
      window.requestAnimationFrame(() => {
        isProgrammaticScrollRef.current = false;
      });
    },
    [getLiveContentBottomOffset],
  );

  const reattachBottomFollow = useCallback(
    (behavior: ScrollBehavior = "smooth") => {
      isFollowingBottomRef.current = true;
      setDetachedFromBottom(false);
      pinScrollToBottom(behavior, true);
    },
    [pinScrollToBottom],
  );

  // On new user prompt: smoothly push earlier messages up so the new prompt anchors cleanly near the top.
  // During streaming: follow the live content edge only once it grows past the viewport bottom.
  useEffect(() => {
    const autoScroll = settings.autoScrollChat ?? true;
    const scroller = chatScrollRef.current;
    if (!autoScroll || !scroller) return;

    const isNewRun = runs.length > prevRunCountRef.current;
    prevRunCountRef.current = runs.length;

    if (isNewRun) {
      isFollowingBottomRef.current = true;
      setDetachedFromBottom(false);
      window.requestAnimationFrame(() => {
        pushLatestTurnToTop("smooth");
      });
      return;
    }

    if (isFollowingBottomRef.current) {
      pinScrollToBottom("auto");
    }
  }, [pinScrollToBottom, pushLatestTurnToTop, runs.length, settings.autoScrollChat, streamSignature]);

  // Keep viewport smoothly locked to bottom as inline diffs, code blocks, and prose grow — unless user scrolled up
  useEffect(() => {
    const autoScroll = settings.autoScrollChat ?? true;
    const scroller = chatScrollRef.current;
    const content = scroller?.firstElementChild as HTMLElement | null;
    if (!autoScroll || !scroller || !content || typeof ResizeObserver === "undefined") return;

    const ro = new ResizeObserver(() => {
      if (isDraggingSplitRef.current) return;
      if (isFollowingBottomRef.current) {
        pinScrollToBottom("auto");
      }
    });
    ro.observe(content);
    return () => ro.disconnect();
  }, [pinScrollToBottom, runs.length, settings.autoScrollChat]);

  // Extendable slide-to-close dimensions: Left Conversations sidebar + Right Workspace panel
  // Live drag refs allow 60fps direct-DOM CSS custom property updates with ZERO React re-renders during drag!
  const [explorerWidth, setExplorerWidth] = useState(258);
  const explorerWidthLiveRef = useRef(258);
  explorerWidthLiveRef.current = explorerWidth;
  const lastOpenExplorerWidthRef = useRef(258);
  const [workspacePct, setWorkspacePct] = useState(48);
  const workspacePctLiveRef = useRef(48);
  workspacePctLiveRef.current = workspacePct;
  const lastOpenWorkspacePctRef = useRef(48);
  const isDraggingSplitRef = useRef(false);
  const [stageSplitOpen, setStageSplitOpen] = useState(false);
  const [stageSplitPct, setStageSplitPct] = useState(55);
  const workspaceRowRef = useRef<HTMLDivElement | null>(null);
  const splitStageRef = useRef<HTMLDivElement | null>(null);

  const dark = settings.theme === "dark";
  const changedFiles = getChangedFiles(files);
  const terminalMcpConnected = isTerminalMcpConnected(connectors);
  const smartSuggestions = useMemo(() => {
    if (aiSuggestions.length > 0) return aiSuggestions;
    if (activeRun?.smartSuggestions && activeRun.smartSuggestions.length > 0) {
      return activeRun.smartSuggestions;
    }
    return runs.length === 0 ? getSmartSuggestionsForRun(activeRun) : [];
  }, [activeRun, aiSuggestions, runs.length]);

  const [sandboxStatusOverrides, setSandboxStatusOverrides] = useState<
    Record<string, SandboxRuntimeStatus>
  >({});
  const [codeFolderScope, setCodeFolderScope] = useState<"workspace" | "conversation">(
    "workspace",
  );

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) ?? conversations[0],
    [activeConversationId, conversations],
  );

  const sandboxOverview = useMemo(
    () =>
      buildSandboxNamespaceOverview(
        activeProject,
        files,
        conversations,
        activeConversation?.id ?? "",
        sandboxStatusOverrides[activeProject.id],
      ),
    [activeConversation?.id, activeProject, conversations, files, sandboxStatusOverrides],
  );

  const handleRestartSandbox = () => {
    const projId = activeProject.id;
    setSandboxStatusOverrides((prev) => ({ ...prev, [projId]: "warm" }));
    onNotify(`Restarting sandbox ${sandboxOverview.sandbox.id}…`);
    window.setTimeout(() => {
      setSandboxStatusOverrides((prev) => ({ ...prev, [projId]: "running" }));
      onNotify(`Sandbox ${sandboxOverview.sandbox.id} is running`);
    }, 850);
  };

  const handleOpenConversationFolder = () => {
    setCodeFolderScope("conversation");
    setBrowsingFolderPath(null);
    openStageTab("code");
  };

  const toggleLeftSidebar = () => {
    setExplorerOpen((prev) => {
      if (!prev) {
        setExplorerWidth(lastOpenExplorerWidthRef.current || 258);
        return true;
      }
      return false;
    });
  };

  const toggleRightWorkspace = () => {
    if (workspaceLayout === "chat") {
      const targetPct = Math.max(36, Math.min(68, lastOpenWorkspacePctRef.current || 48));
      setWorkspacePct(targetPct);
      setShowHub(false);
      setBrowsingFolderPath(null);
      setWorkspaceLayout("split");
      setMobilePane("code");
    } else {
      setWorkspaceLayout("chat");
      setMobilePane("agent");
    }
  };

  const returnToChat = () => {
    setWorkspaceLayout("chat");
    setMobilePane("agent");
  };

  const openStageTab = (tab: StageTab, targetLayout?: DesktopWorkspaceLayout) => {
    setShowHub(false);
    if (tab !== "code") {
      setBrowsingFolderPath(null);
    }
    onChangeTab(tab);
    setWorkspaceLayout((prev) => {
      if (targetLayout) return targetLayout;
      if (prev === "stage") return "stage";
      setWorkspacePct(lastOpenWorkspacePctRef.current || 48);
      return "split";
    });
    if (tab === "preview") setMobilePane("preview");
    else if (tab === "browser") setMobilePane("browser");
    else if (tab === "crawler") setMobilePane("crawler");
    else if (tab === "changes") setMobilePane("changes");
    else if (tab === "eval") setMobilePane("eval");
    else if (tab === "terminal") {
      setMobilePane("terminal");
    } else {
      setMobilePane("code");
    }
  };

  const openWorkspaceHub = (targetLayout?: DesktopWorkspaceLayout) => {
    setShowHub(true);
    setBrowsingFolderPath(null);
    setWorkspacePct(lastOpenWorkspacePctRef.current || 48);
    setWorkspaceLayout((prev) => targetLayout ?? (prev === "stage" ? "stage" : "split"));
    setMobilePane("hub");
  };

  const [externalCodeTarget, setExternalCodeTarget] = useState<{
    path: string;
    startLine: number;
    endLine?: number;
    nonce: number;
  } | null>(null);

  const resolveEditedLineRangeForPath = useCallback(
    (targetPath: string): { startLine: number; endLine: number } | null => {
      const clean = targetPath.trim();
      if (!clean) return null;
      const fileObj = files[clean];
      for (let i = runs.length - 1; i >= 0; i -= 1) {
        const r = runs[i];
        const tl = [
          ...(Array.isArray(r.preservedTimelinePrefix) ? r.preservedTimelinePrefix : []),
          ...(Array.isArray(r.timelineItems) ? r.timelineItems : []),
        ];
        if (tl.length > 0) {
          for (let j = tl.length - 1; j >= 0; j -= 1) {
            const it = tl[j];
            if (
              it.kind === "tool" &&
              it.toolCategory === "edit" &&
              it.targetFile === clean &&
              it.toolName !== "delete_file"
            ) {
              const range = extractEditedLineRange({
                unifiedDiff: it.unifiedDiff,
                originalContent: fileObj?.originalContent,
                content: fileObj?.content,
                rangeHint: it.meta,
              });
              if (range) return range;
            }
          }
        }
        if (Array.isArray(r.diffSuggestions)) {
          for (let j = r.diffSuggestions.length - 1; j >= 0; j -= 1) {
            const ds = r.diffSuggestions[j];
            if (ds.filePath === clean) {
              const changedNums = ds.previewLines
                .filter((l) => l.type !== "context" && l.lineNum > 0)
                .map((l) => l.lineNum);
              if (changedNums.length > 0) {
                return {
                  startLine: Math.min(...changedNums),
                  endLine: Math.max(...changedNums),
                };
              }
              const range = extractEditedLineRange({
                originalContent: fileObj?.originalContent,
                content: ds.updatedContent,
              });
              if (range) return range;
            }
          }
        }
      }
      if (fileObj && fileObj.originalContent !== fileObj.content) {
        return extractEditedLineRange({
          originalContent: fileObj.originalContent,
          content: fileObj.content,
        });
      }
      return null;
    },
    [files, runs],
  );

  const handleSelectExplorerFile = (path: string) => {
    setBrowsingFolderPath(null);
    setFocusedFolderPath(null);
    setExternalCodeTarget(null);
    onSelectFile(path);
    openStageTab("code");
  };

  const handleOpenFile = (
    path: string,
    range?: { startLine: number; endLine?: number },
  ) => {
    setBrowsingFolderPath(null);
    setFocusedFolderPath(null);
    onSelectFile(path);
    openStageTab("code");
    const resolvedRange = range ?? resolveEditedLineRangeForPath(path);
    if (resolvedRange && resolvedRange.startLine > 0) {
      setExternalCodeTarget({
        path,
        startLine: resolvedRange.startLine,
        endLine: resolvedRange.endLine,
        nonce: Date.now(),
      });
    } else {
      setExternalCodeTarget(null);
    }
  };

  const handleOpenFolder = (folderPath: string) => {
    const clean = folderPath.replace(/^\/+|\/+$/g, "");
    setFocusedFolderPath(clean);
    setBrowsingFolderPath(clean);
    setShowHub(false);
    onChangeTab("code");
    setWorkspacePct(lastOpenWorkspacePctRef.current || 48);
    setWorkspaceLayout((prev) => (prev === "stage" ? "stage" : "split"));
    setMobilePane("code");
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteState((prev) => ({ open: !prev.open, scope: "files" }));
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        setExplorerOpen((prev) => {
          if (!prev) {
            setExplorerWidth(lastOpenExplorerWidthRef.current || 258);
            return true;
          }
          return false;
        });
      } else if ((e.metaKey || e.ctrlKey) && e.key === ".") {
        e.preventDefault();
        setWorkspaceLayout((prev) => {
          if (prev === "chat") {
            setWorkspacePct(lastOpenWorkspacePctRef.current || 48);
            setShowHub(true);
            return "split";
          }
          return "chat";
        });
      } else if ((e.metaKey || e.ctrlKey) && e.key === ",") {
        e.preventDefault();
        onOpenSettings();
      } else if (e.key === "Escape") {
        setPaletteState((prev) => (prev.open ? { ...prev, open: false } : prev));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onOpenSettings]);

  // Pure matte obsidian dark palette & crisp editorial light palette (wall-free subtle hairlines)
  const bgMain = dark ? "bg-[#0B0B0D] text-[#F4F4F6]" : "bg-[#F7F7F8] text-[#0C0E12]";
  const bgHeader = dark ? "bg-[#0D0D10] border-white/[0.06]" : "bg-white border-black/[0.06]";
  const bgPanel = dark ? "bg-[#0E0E11] border-white/[0.06]" : "bg-white border-black/[0.06]";
  const border = dark ? "border-white/[0.06]" : "border-black/[0.06]";
  const muted = dark ? "text-[#8E939F]" : "text-[#4D5462]";
  const ghostBtn = dark
    ? "text-[#9A9FA9] hover:bg-white/[0.07] hover:text-white"
    : "text-[#4D5462] hover:bg-black/[0.05] hover:text-[#0C0E12]";
  const accentBtn = dark
    ? "bg-[#F4F4F6] text-[#0B0B0D] hover:bg-white"
    : "bg-[#111216] text-white hover:bg-[#23252C]";

  const submitFromComposer = (prompt: string, mode: ExecutionMode) => {
    isFollowingBottomRef.current = true;
    setDetachedFromBottom(false);
    onSubmitPrompt(prompt, mode);
    if (surface !== "workspace") onChangeSurface("workspace");
  };

  const primaryStageTabs: Array<{ id: ForgeStageView; label: string; Icon: typeof Code2; badge?: number }> = [
    {
      id: "code",
      label:
        browsingFolderPath !== null
          ? browsingFolderPath.split("/").pop() || "Code"
          : activeFilePath
            ? `Code · ${activeFilePath.split("/").pop()}`
            : "Code",
      Icon: browsingFolderPath !== null ? FolderOpen : Code2,
      badge: changedFiles.length || undefined,
    },
    { id: "preview", label: "Preview", Icon: Eye },
    { id: "terminal", label: "Terminal", Icon: Terminal },
  ];

  const secondaryStageTabs: Array<{ id: ForgeStageView; label: string; Icon: typeof Code2; badge?: number }> = [
    { id: "browser", label: "Cloud Browser", Icon: Globe },
    { id: "changes", label: "Diff Review", Icon: FileDiff, badge: changedFiles.length || undefined },
    { id: "hub", label: "Workspace Overview", Icon: LayoutGrid },
    { id: "crawler", label: "Web Crawler", Icon: Bug },
    { id: "eval", label: "Eval Lab", Icon: Activity },
  ];

  const currentStageId: ForgeStageView = showHub
    ? "hub"
    : activeTab === "files"
      ? "code"
      : activeTab;

  return (
    <div
      className={`flex h-full min-h-0 w-full max-w-[100vw] flex-col overflow-hidden overflow-x-hidden ${bgMain} ${
        settings.fontScale === "compact"
          ? "text-[13px]"
          : settings.fontScale === "large"
            ? "text-[15px]"
            : "text-[14px]"
      }`}
    >
      {/* Slim Razor-Clean Top Bar (matching reference screenshots: Brand + Sidebar Toggle + Breadcrumb — Workspace Toggle + Minimal Actions) */}
      <header className={`flex h-11 w-full max-w-[100vw] shrink-0 items-center justify-between gap-2 overflow-hidden border-b px-3 ${bgHeader}`}>
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
          <button
            type="button"
            onClick={() => onChangeSurface("workspace")}
            className="inline-flex items-center gap-2 cursor-pointer shrink-0"
          >
            <GyraMark size={17} />
            <span className="text-[13.5px] font-semibold tracking-tight whitespace-nowrap">
              Gyra
            </span>
          </button>

          {surface === "workspace" && (
            <button
              type="button"
              onClick={toggleLeftSidebar}
              title={explorerOpen ? "Collapse conversations sidebar (⌘B)" : "Expand conversations sidebar (⌘B)"}
              aria-label={explorerOpen ? "Collapse conversations sidebar" : "Expand conversations sidebar"}
              aria-expanded={explorerOpen}
              className={`flex h-7 w-7 items-center justify-center rounded-md cursor-pointer transition-colors ${
                explorerOpen
                  ? dark
                    ? "bg-white/[0.12] text-white"
                    : "bg-black/[0.08] text-zinc-950"
                  : ghostBtn
              }`}
            >
              <PanelLeft className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setPaletteState({ open: true, scope: "projects" })}
            title="Switch isolated project folder"
            className={`inline-flex min-w-0 items-center gap-1 rounded-md px-1.5 py-1 text-[12px] sm:text-[12.5px] font-medium cursor-pointer transition-colors ${ghostBtn}`}
          >
            <span className={`truncate max-w-[130px] sm:max-w-[160px] ${muted}`}>
              {surface === "dashboard"
                ? "Dashboard"
                : surface === "projects"
                  ? "Projects"
                  : activeProject.name}
            </span>
          </button>

          {surface === "workspace" && activeConversation && (
            <>
              <span className={`hidden md:inline text-[12px] opacity-35 ${muted}`}>/</span>
              <span
                className={`hidden md:inline truncate max-w-[260px] text-[12.5px] font-medium ${
                  dark ? "text-[#E4E4E7]" : "text-[#0C0E12]"
                }`}
              >
                {activeConversation.title}
              </span>
            </>
          )}
        </div>

        {/* Right Minimalist Action Controls (Workspace Sec Bar Toggle + Expand + Quick Tools) */}
        <div className="flex shrink-0 items-center gap-1">
          {surface === "workspace" && (
            <>
              {workspaceLayout !== "chat" && (
                <button
                  type="button"
                  onClick={() =>
                    setWorkspaceLayout((prev) => (prev === "stage" ? "split" : "stage"))
                  }
                  title={workspaceLayout === "stage" ? "Show split view with chat" : "Expand workspace full screen"}
                  aria-label={workspaceLayout === "stage" ? "Exit full workspace" : "Expand workspace full screen"}
                  className={`hidden md:flex h-7 w-7 items-center justify-center rounded-md cursor-pointer transition-colors ${ghostBtn}`}
                >
                  {workspaceLayout === "stage" ? (
                    <Minimize2 className="h-3.5 w-3.5" />
                  ) : (
                    <Maximize2 className="h-3.5 w-3.5" />
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={toggleRightWorkspace}
                title={workspaceLayout === "chat" ? "Open workspace panel (⌘.)" : "Close workspace panel (⌘.)"}
                aria-label={workspaceLayout === "chat" ? "Open Workspace" : "Close Workspace"}
                aria-pressed={workspaceLayout !== "chat"}
                className={`hidden md:inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[11.5px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
                  workspaceLayout !== "chat"
                    ? dark
                      ? "border-white/[0.16] bg-[#202126] text-[#F1F2F4] hover:bg-[#27292F]"
                      : "border-zinc-300 bg-[#EAE8E2] text-zinc-900 hover:bg-[#E1DFD8]"
                    : `${border} ${ghostBtn}`
                }`}
              >
                <PanelRight className="h-3.5 w-3.5" />
                <span>Workspace</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setPaletteState({ open: true, scope: "files" })}
            title="Search files and commands (⌘K)"
            aria-label="Search files and commands"
            className={`hidden sm:flex h-7 w-7 items-center justify-center rounded-md cursor-pointer transition-colors ${ghostBtn}`}
          >
            <Search className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => onChangeSurface(surface === "workspace" ? "dashboard" : "workspace")}
            title={surface === "workspace" ? "All workspaces" : "Back to studio"}
            aria-label={surface === "workspace" ? "All workspaces" : "Back to studio"}
            className={`hidden sm:flex h-7 w-7 items-center justify-center rounded-md cursor-pointer transition-colors ${ghostBtn}`}
          >
            {surface === "workspace" ? (
              <Home className="h-3.5 w-3.5" />
            ) : (
              <FolderKanban className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => onOpenConnectors("overview")}
            title="Connectors & MCP"
            aria-label="Open Connectors"
            className={`hidden sm:flex h-7 w-7 items-center justify-center rounded-md cursor-pointer transition-colors ${ghostBtn}`}
          >
            <Blocks className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onOpenSharePreview}
            title="Share workspace by email"
            aria-label="Share workspace by email"
            className={`hidden sm:inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-[11.5px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
              dark
                ? "border-white/[0.11] bg-[#191A1E] text-zinc-200 hover:border-white/[0.18] hover:bg-[#212328]"
                : "border-zinc-300 bg-[#EFECE6] text-zinc-800 hover:bg-[#E6E3DC]"
            }`}
          >
            <Share2 className="h-3.5 w-3.5" />
            <span>Share</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenShip("git")}
            title="Push branch, PR, or deploy"
            aria-label="Push branch or deploy"
            className={`hidden sm:inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-[11.5px] font-medium cursor-pointer transition-colors whitespace-nowrap ${border} ${ghostBtn}`}
          >
            <GitPullRequest className="h-3.5 w-3.5" />
            <span>Push / PR</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeSettings({ theme: dark ? "light" : "dark" })}
            title="Switch theme"
            aria-label="Switch theme"
            className={`flex h-7 w-7 items-center justify-center rounded-md cursor-pointer transition-colors ${ghostBtn}`}
          >
            {dark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>
        </div>
      </header>

      {/* Surface 1 & 2: Operational Dashboard / Projects Directory */}
      {(surface === "dashboard" || surface === "projects") && (
        <main className="flex-1 overflow-y-auto p-4 sm:p-8">
          <div className="mx-auto max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 space-y-4">
              <div className={`rounded-2xl border p-4 space-y-3 ${bgPanel}`}>
                <div className="flex items-center justify-between">
                  <h1 className="text-[15px] font-semibold tracking-tight">
                    Start an Agent Run
                  </h1>
                  <span className={`font-mono text-[11px] ${muted}`}>{activeProject.slug}</span>
                </div>
                <ModernPromptComposer
                  hero
                  dark={dark}
                  variant="forge"
                  draftKey={`hero-${activeProject.slug}`}
                  files={files}
                  projects={projects}
                  activeProject={activeProject}
                  onSelectProject={onSelectProject}
                  connectors={connectors}
                  webSearchEnabled={settings.webSearchEnabled}
                  memoryEnabled={settings.memoryEnabled}
                  onToggleWebSearch={(v) => onChangeSettings({ webSearchEnabled: v })}
                  onToggleMemory={(v) => onChangeSettings({ memoryEnabled: v })}
                  onOpenConnectors={onOpenConnectors}
                  onOpenShip={onOpenShip}
                  onOpenCrawler={() => {
                    openStageTab("crawler");
                    onChangeSurface("workspace");
                  }}
                  onUploadFiles={onUploadFiles}
                  models={models}
                  activeModelId={activeModelId}
                  onSelectModel={onSelectModel}
                  onOpenModelManager={onOpenModelManager}
                  runs={runs}
                  onTriggerQuestionFlow={() => {
                    onTriggerQuestionFlow();
                    onChangeSurface("workspace");
                    setMobilePane("agent");
                  }}
                  placeholder="Ask anything, @ to mention, / for actions"
                  execMode={execMode}
                  onChangeExecMode={setExecMode}
                  onSubmit={submitFromComposer}
                  onOpenPalette={() => setPaletteState({ open: true, scope: "files" })}
                  ariaLabel="Gyra task launcher"
                  onNotify={onNotify}
                />
              </div>

              <div className={`rounded-2xl border p-4 space-y-2 ${bgPanel}`}>
                <div className={`text-[11.5px] font-medium ${muted}`}>
                  Starter Workflows
                </div>
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      onTriggerQuestionFlow();
                      onChangeSurface("workspace");
                      setMobilePane("agent");
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left transition-colors cursor-pointer ${
                      dark ? "bg-sky-500/10 hover:bg-sky-500/16 text-sky-200" : "bg-sky-50 hover:bg-sky-100 text-[#1D4ED8]"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-semibold truncate">Guide me with Quick Q&amp;A</div>
                      <div className={`text-[11.5px] truncate ${muted}`}>Answer 2–3 simple choices and let Gyra build it cleanly</div>
                    </div>
                    <span className="font-mono text-[11px] shrink-0">Start →</span>
                  </button>
                  {DASHBOARD_LAUNCHERS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        openStageTab(item.targetTab);
                        onSubmitPrompt(item.prompt, item.mode);
                        onChangeSurface("workspace");
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left transition-colors cursor-pointer ${
                        dark ? "hover:bg-white/[0.05]" : "hover:bg-zinc-100"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-medium truncate">{item.title}</div>
                        <div className={`text-[11.5px] truncate ${muted}`}>{item.subtitle}</div>
                      </div>
                      <span className={`font-mono text-[11px] shrink-0 ${muted}`}>Run →</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className={`lg:col-span-7 rounded-2xl border flex flex-col overflow-hidden ${bgPanel}`}>
              <div className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 ${border}`}>
                <div>
                  <h2 className="text-[14.5px] font-semibold">Isolated Workspaces</h2>
                  <p className={`text-[12px] ${muted}`}>
                    Each project stays in its own isolated folder inside this chat.
                  </p>
                </div>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter projects..."
                  className={`rounded-lg border px-2.5 py-1.5 text-xs outline-none ${border} ${
                    dark ? "bg-[#0B0B0D] text-white" : "bg-zinc-50 text-zinc-900"
                  }`}
                />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className={`border-b text-[11px] font-medium ${border} ${muted}`}>
                    <tr>
                      <th className="px-4 py-2.5">Workspace</th>
                      <th className="px-3 py-2.5">Runtime</th>
                      <th className="px-3 py-2.5 text-right">Files</th>
                      <th className="px-3 py-2.5 text-right">Updated</th>
                      <th className="px-4 py-2.5 text-right">Open</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${dark ? "divide-white/[0.06]" : "divide-zinc-200"}`}>
                    {projects
                      .filter((p) => p.name.toLowerCase().includes(searchQuery.toLowerCase()))
                      .map((p) => (
                        <tr key={p.id} className={dark ? "hover:bg-white/[0.03]" : "hover:bg-zinc-50"}>
                          <td className="px-4 py-3">
                            <div className="font-medium">{p.name}</div>
                            <div className={`font-mono text-[11px] ${muted}`}>{p.slug}</div>
                          </td>
                          <td className={`px-3 py-3 font-mono text-[11px] ${muted}`}>{p.runtime}</td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums">{p.fileCount}</td>
                          <td className={`px-3 py-3 text-right font-mono tabular-nums ${muted}`}>{p.updatedAt}</td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                onSelectProject(p.id);
                                onChangeSurface("workspace");
                              }}
                              className={`rounded-lg px-2.5 py-1 text-[11.5px] font-medium cursor-pointer ${accentBtn}`}
                            >
                              Open
                            </button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </main>
      )}

      {/* Surface 3: Chat-First Obsidian Studio with Left Conversations/Settings Sidebar & Right Extendable Slide-to-Close Workspace Panel */}
      {surface === "workspace" && (
        <div
          ref={workspaceRowRef}
          style={
            {
              "--explorer-w": `${explorerWidth}px`,
              "--workspace-w": `${workspacePct}%`,
            } as React.CSSProperties
          }
          className="relative flex min-h-0 flex-1 flex-col md:flex-row overflow-hidden"
        >
          {/* Left Sidebar: + New Conversation, Projects & Conversation List, Bottom-Left Settings & Environment */}
          {explorerOpen && (
            <>
              {/* Mobile Backdrop */}
              <button
                type="button"
                aria-label="Close conversations sidebar"
                onClick={() => setExplorerOpen(false)}
                className="fixed inset-0 z-40 bg-black/65 md:hidden"
              />

              <aside
                aria-label="Conversations and settings sidebar"
                className={`fixed inset-y-0 left-0 z-50 flex w-[272px] max-w-[84vw] flex-col overflow-hidden border-r shadow-2xl md:static md:z-auto md:w-[var(--explorer-w)] md:max-w-none md:border-r-0 md:shadow-none shrink-0 ${
                  dark ? "bg-[#0B0C0F] border-white/[0.08]" : "bg-[#FAF9F7] border-black/[0.08]"
                }`}
              >
                {/* Top: + New Conversation CTA (matching reference screenshots) */}
                <div className="shrink-0 p-2.5 pb-2 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onNewConversation?.(activeProject.id);
                      returnToChat();
                      if (window.innerWidth < 768) setExplorerOpen(false);
                    }}
                    className={`flex flex-1 items-center gap-2 rounded-lg border px-3 py-2 text-[12.5px] font-medium cursor-pointer transition-colors ${
                      dark
                        ? "border-white/[0.1] bg-white/[0.04] text-[#F4F4F6] hover:bg-white/[0.08]"
                        : "border-black/[0.1] bg-white text-[#0C0E12] hover:bg-black/[0.04]"
                    }`}
                  >
                    <Plus className="h-3.5 w-3.5 shrink-0" />
                    <span>New Conversation</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setExplorerOpen(false)}
                    title="Close sidebar"
                    aria-label="Close sidebar"
                    className={`md:hidden flex h-8 w-8 shrink-0 items-center justify-center rounded-lg cursor-pointer ${ghostBtn}`}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Middle Scrollable Projects & Conversation History List */}
                <div className="min-h-0 flex-1 overflow-y-auto px-2 py-1 space-y-2">
                  {/* Projects Header Row */}
                  <div className="flex items-center justify-between px-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setProjectsExpanded((v) => !v)}
                      className={`inline-flex items-center gap-1 text-[11.5px] font-medium cursor-pointer transition-colors ${muted} hover:text-current`}
                    >
                      <span>Projects</span>
                      {projectsExpanded ? (
                        <ChevronDown className="h-3 w-3 opacity-75" />
                      ) : (
                        <ChevronRight className="h-3 w-3 opacity-75" />
                      )}
                    </button>
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setConvFilterOpen((v) => !v);
                          if (convFilterOpen) setConvFilterText("");
                        }}
                        title="Filter conversations"
                        aria-label="Filter conversations"
                        className={`flex h-6 w-6 items-center justify-center rounded cursor-pointer transition-colors ${
                          convFilterOpen
                            ? dark
                              ? "bg-white/[0.1] text-white"
                              : "bg-black/[0.08] text-zinc-950"
                            : ghostBtn
                        }`}
                      >
                        <SlidersHorizontal className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setCreatingProject((v) => !v)}
                        title="Create new isolated project"
                        aria-label="Create new isolated project"
                        className={`flex h-6 w-6 items-center justify-center rounded cursor-pointer transition-colors ${ghostBtn}`}
                      >
                        <FolderPlus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {convFilterOpen && (
                    <div className="px-1">
                      <input
                        type="text"
                        value={convFilterText}
                        onChange={(e) => setConvFilterText(e.target.value)}
                        placeholder="Filter conversations…"
                        autoFocus
                        className={`w-full rounded-lg border px-2.5 py-1.5 text-[11.5px] outline-none ${
                          dark
                            ? "border-white/[0.1] bg-white/[0.04] text-white placeholder:text-zinc-500"
                            : "border-black/[0.1] bg-white text-zinc-900 placeholder:text-zinc-400"
                        }`}
                      />
                    </div>
                  )}

                  {creatingProject && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!newProjectName.trim()) return;
                        onCreateIsolatedProject(newProjectName.trim(), newProjectTemplate);
                        setNewProjectName("");
                        setCreatingProject(false);
                      }}
                      className={`mx-1 rounded-xl border p-2.5 space-y-1.5 ${border} ${
                        dark ? "bg-white/[0.03]" : "bg-white"
                      }`}
                    >
                      <input
                        type="text"
                        value={newProjectName}
                        onChange={(e) => setNewProjectName(e.target.value)}
                        placeholder="New project name…"
                        autoFocus
                        className={`w-full rounded-lg px-2 py-1 text-[11.5px] outline-none ${
                          dark ? "bg-white/[0.06] text-white" : "bg-black/[0.05] text-zinc-900"
                        }`}
                      />
                      <div className="flex items-center gap-1.5">
                        <div className="min-w-0 flex-1">
                          <GyraSelect
                            dark={dark}
                            size="xs"
                            ariaLabel="Project sandbox runtime"
                            value={newProjectTemplate}
                            onChange={(next) =>
                              setNewProjectTemplate(next as IsolatedProjectTemplate)
                            }
                            options={[
                              { value: "web_app", label: "Web App", subtitle: "Node 22 · Next.js" },
                              { value: "api_service", label: "API Service", subtitle: "Node 22 · Edge" },
                              { value: "crawler_bot", label: "Crawler Bot", subtitle: "Python 3.12" },
                            ]}
                          />
                        </div>
                        <button
                          type="submit"
                          className="shrink-0 rounded-lg bg-[#E2E4E8] px-2.5 py-1 text-[11px] font-semibold text-[#111215] hover:bg-white cursor-pointer"
                        >
                          Create
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Project Groups + Nested Conversation Threads */}
                  {projectsExpanded && (
                    <div className="space-y-1.5">
                      {projects.map((proj) => {
                        const isActiveProject = proj.id === activeProject.id;
                        const isExpanded = expandedProjectIds[proj.id] ?? isActiveProject;
                        const projConvs = conversations.filter((c) => {
                          if (c.projectId !== proj.id) return false;
                          if (!convFilterText.trim()) return true;
                          return c.title.toLowerCase().includes(convFilterText.trim().toLowerCase());
                        });
                        const visibleConvs =
                          showAllConvs || convFilterText.trim()
                            ? projConvs
                            : projConvs.slice(0, 6);

                        return (
                          <div key={proj.id} className="space-y-0.5">
                            <div className="group flex items-center justify-between gap-1 rounded-lg px-1.5 py-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setExpandedProjectIds((prev) => ({
                                    ...prev,
                                    [proj.id]: !isExpanded,
                                  }));
                                  if (!isActiveProject) {
                                    onSelectProject(proj.id);
                                  }
                                }}
                                className={`flex min-w-0 flex-1 items-center gap-2 text-left text-[12px] font-medium cursor-pointer transition-colors ${
                                  isActiveProject
                                    ? dark
                                      ? "text-[#E4E4E7]"
                                      : "text-[#0C0E12]"
                                    : `${muted} hover:text-current`
                                }`}
                              >
                                <Folder className="h-3.5 w-3.5 shrink-0 opacity-75" />
                                <span className="truncate">{proj.name}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onNewConversation?.(proj.id);
                                  returnToChat();
                                  if (window.innerWidth < 768) setExplorerOpen(false);
                                }}
                                title={`New conversation in ${proj.name}`}
                                aria-label={`New conversation in ${proj.name}`}
                                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded opacity-70 hover:opacity-100 cursor-pointer transition-opacity ${ghostBtn}`}
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                            </div>

                            {isExpanded && (
                              <div className="space-y-0.5 pl-2">
                                {visibleConvs.map((conv) => {
                                  const isSelected = conv.id === activeConversation?.id;
                                  return (
                                    <button
                                      key={conv.id}
                                      type="button"
                                      onClick={() => {
                                        onSelectConversation?.(conv.id);
                                        if (window.innerWidth < 768) setExplorerOpen(false);
                                      }}
                                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] cursor-pointer transition-colors ${
                                        isSelected
                                          ? dark
                                            ? "bg-white/[0.1] text-white font-medium"
                                            : "bg-black/[0.07] text-[#0C0E12] font-medium"
                                          : dark
                                            ? "text-[#A1A6B2] hover:bg-white/[0.04] hover:text-[#F4F4F6]"
                                            : "text-[#4D5462] hover:bg-black/[0.04] hover:text-[#0C0E12]"
                                      }`}
                                    >
                                      <span className="truncate">{conv.title}</span>
                                      <span className="shrink-0 flex items-center gap-1.5">
                                        {conv.unread ? (
                                          <span
                                            aria-label="Unread reply"
                                            className="h-1.5 w-1.5 rounded-full bg-sky-400"
                                          />
                                        ) : (
                                          <span className={`font-mono text-[10.5px] tabular-nums ${muted}`}>
                                            {conv.updatedLabel}
                                          </span>
                                        )}
                                      </span>
                                    </button>
                                  );
                                })}

                                {projConvs.length > 6 && !convFilterText.trim() && (
                                  <button
                                    type="button"
                                    onClick={() => setShowAllConvs((v) => !v)}
                                    className={`px-2.5 py-1 text-[11.5px] cursor-pointer transition-colors ${muted} hover:text-current`}
                                  >
                                    {showAllConvs ? "See less" : `See more (${projConvs.length - 6})`}
                                  </button>
                                )}

                                {projConvs.length === 0 && (
                                  <div className={`px-2.5 py-1 text-[11px] ${muted}`}>
                                    No matching conversations
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Bottom-Left Pinned Footer: Synced Gyra Account, Settings & Custom Cloud Sandbox Switcher */}
                <div className={`shrink-0 border-t p-2 space-y-1.5 ${border}`}>
                  {gyraAccount && (
                    <div
                      className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 ${
                        dark
                          ? "border-white/[0.08] bg-white/[0.03]"
                          : "border-black/[0.08] bg-white"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-bold uppercase ${
                            dark
                              ? "bg-sky-500/20 text-sky-300 border border-sky-400/30"
                              : "bg-sky-100 text-[#1D4ED8] border border-sky-300"
                          }`}
                        >
                          {(gyraAccount.displayName[0] || "G").toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="truncate text-[12px] font-semibold">
                              {gyraAccount.displayName}
                            </span>
                            <span
                              className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase ${
                                gyraAccount.isSuper
                                  ? "bg-amber-500/18 text-amber-300"
                                  : dark
                                    ? "bg-white/[0.08] text-zinc-400"
                                    : "bg-zinc-100 text-zinc-600"
                              }`}
                            >
                              {gyraAccount.planLabel}
                            </span>
                          </div>
                          {gyraAccount.email && (
                            <div className={`truncate text-[10.5px] ${muted}`}>
                              {gyraAccount.email}
                            </div>
                          )}
                        </div>
                      </div>
                      {onSignOutGyra && (
                        <button
                          type="button"
                          onClick={onSignOutGyra}
                          title="Sign out of Gyra"
                          aria-label="Sign out of Gyra"
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg cursor-pointer transition-colors ${ghostBtn}`}
                        >
                          <LogOut className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  )}

                  {onGoToMainDashboard && (
                    <button
                      type="button"
                      onClick={() => {
                        onGoToMainDashboard();
                        if (window.innerWidth < 768) setExplorerOpen(false);
                      }}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[12px] font-medium cursor-pointer transition-colors ${ghostBtn}`}
                    >
                      <MessageSquare className="h-3.5 w-3.5 shrink-0" />
                      <span>Main Gyra Chat</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      onOpenSettings();
                      if (window.innerWidth < 768) setExplorerOpen(false);
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[12.5px] font-medium cursor-pointer transition-colors ${ghostBtn}`}
                  >
                    <Settings className="h-3.5 w-3.5 shrink-0" />
                    <span>Settings</span>
                  </button>

                  <GyraSelect
                    dark={dark}
                    size="sm"
                    placement="up"
                    ariaLabel="Active project sandbox environment"
                    value={activeProject.id}
                    leadingDot={
                      sandboxOverview.sandbox.status === "running" ? "emerald" : "amber"
                    }
                    onChange={(nextId) => {
                      onSelectProject(nextId);
                      setBrowsingFolderPath(null);
                      setCodeFolderScope("workspace");
                    }}
                    options={projects.map((p) => {
                      const pStatus =
                        sandboxStatusOverrides[p.id] ??
                        (p.status === "active" ? "running" : "warm");
                      const convCount = conversations.filter((c) => c.projectId === p.id).length;
                      return {
                        value: p.id,
                        label: p.slug,
                        subtitle: `${p.name} · ${convCount} ${convCount === 1 ? "thread" : "threads"}`,
                        badge: pStatus === "running" ? "Live" : "Warm",
                        statusDot: pStatus === "running" ? "emerald" : "amber",
                        mono: true,
                      };
                    })}
                    footerAction={{
                      label: "New Sandbox Project",
                      onClick: () => setCreatingProject(true),
                    }}
                  />
                </div>
              </aside>

              {/* Extendable Left Sidebar Slide Handle (60fps direct-DOM drag, commits React state once on drop) */}
              <ResizableSplitDivider
                orientation="vertical"
                dark={dark}
                ariaLabel="Resize conversations sidebar"
                onDragStart={() => {
                  isDraggingSplitRef.current = true;
                  explorerWidthLiveRef.current = explorerWidth;
                }}
                onDelta={(dx) => {
                  const res = resolveLeftSidebarSlide(explorerWidthLiveRef.current + dx);
                  if (res.shouldClose) {
                    isDraggingSplitRef.current = false;
                    setExplorerOpen(false);
                    const restoreW = Math.max(220, Math.min(360, lastOpenExplorerWidthRef.current || 258));
                    explorerWidthLiveRef.current = restoreW;
                    setExplorerWidth(restoreW);
                    onNotify("Sidebar closed — click the sidebar button to reopen");
                  } else {
                    if (res.widthPx >= 210 && res.widthPx <= 380) {
                      lastOpenExplorerWidthRef.current = res.widthPx;
                    }
                    explorerWidthLiveRef.current = res.widthPx;
                    if (workspaceRowRef.current) {
                      workspaceRowRef.current.style.setProperty("--explorer-w", `${res.widthPx}px`);
                    }
                  }
                }}
                onDragEnd={() => {
                  isDraggingSplitRef.current = false;
                  setExplorerWidth(explorerWidthLiveRef.current);
                }}
                onReset={() => {
                  lastOpenExplorerWidthRef.current = 258;
                  setExplorerWidth(258);
                }}
                className="hidden md:block"
              />
            </>
          )}

          {/* Pane 1: Fluid Chat-First Agent Stream (automatically reflows prose & cards to exact remaining space) */}
          <aside
            className={`${
              mobilePane === "agent" ? "flex" : "hidden"
            } ${
              workspaceLayout === "stage" ? "md:hidden" : "md:flex md:flex-1"
            } relative w-full max-w-[100vw] min-w-0 flex-1 min-h-0 flex-col overflow-hidden overflow-x-hidden ${bgMain}`}
          >
            <div
              ref={chatScrollRef}
              onWheel={(e) => {
                if (e.deltaY < -2) {
                  isFollowingBottomRef.current = false;
                  setDetachedFromBottom(true);
                }
              }}
              onTouchStart={(e) => {
                touchStartYRef.current = e.touches[0]?.clientY ?? null;
              }}
              onTouchMove={(e) => {
                const startY = touchStartYRef.current;
                const currY = e.touches[0]?.clientY;
                if (startY !== null && currY !== undefined && currY - startY > 10) {
                  isFollowingBottomRef.current = false;
                  setDetachedFromBottom(true);
                }
              }}
              onScroll={(e) => {
                const scroller = e.currentTarget;
                const liveEdge = getLiveContentBottomOffset(scroller);
                const dist = liveEdge - scroller.scrollTop - scroller.clientHeight;
                if (dist <= 44) {
                  if (!isFollowingBottomRef.current || detachedFromBottom) {
                    isFollowingBottomRef.current = true;
                    setDetachedFromBottom(false);
                  }
                } else if (
                  !isProgrammaticScrollRef.current &&
                  scroller.scrollTop < lastScrollTopRef.current - 6 &&
                  dist > 64
                ) {
                  isFollowingBottomRef.current = false;
                  setDetachedFromBottom(true);
                }
                lastScrollTopRef.current = scroller.scrollTop;
              }}
              className="w-full max-w-full min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-3.5 py-5 sm:px-6 sm:py-6"
            >
              {runs.length === 0 ? (
                /* Live Action-Triggering Gyra Launch Canvas */
                <div className="mx-auto flex min-h-full w-full max-w-[680px] flex-col items-center justify-center py-8 sm:py-12">
                  {/* Live Sandbox Signal Strip (clicks straight into Workspace Hub) */}
                  <button
                    type="button"
                    onClick={toggleRightWorkspace}
                    className={`mb-5 inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[11.5px] font-medium cursor-pointer transition-colors ${
                      dark
                        ? "border-white/[0.1] bg-[#121318] text-zinc-300 hover:border-emerald-400/40 hover:text-white"
                        : "border-black/[0.1] bg-white text-zinc-700 hover:border-emerald-600/40 hover:text-zinc-950"
                    }`}
                  >
                    <span className="relative flex h-2 w-2 shrink-0">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                      <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                    </span>
                    <span className={dark ? "text-emerald-400" : "text-emerald-700"}>
                      Sandbox Live
                    </span>
                    <span className="opacity-35">·</span>
                    <span className="font-mono text-[11px]">{activeProject.slug}</span>
                    <span className="opacity-35">·</span>
                    <span className={`font-mono text-[11px] tabular-nums ${muted}`}>
                      {Object.keys(files).length} {Object.keys(files).length === 1 ? "file" : "files"}
                    </span>
                  </button>

                  {/* Brand Mark & High-Conviction Headline */}
                  <div className="mb-3 flex items-center justify-center">
                    <GyraMark size={36} />
                  </div>
                  <h1 className="text-center text-[25px] sm:text-[31px] font-semibold tracking-[-0.03em] leading-tight">
                    What are we shipping today?
                  </h1>
                  <p className={`mt-2 max-w-[500px] text-center text-[13.5px] leading-relaxed ${muted}`}>
                    Describe what you want to build, paste a bug, or open a live URL. Gyra writes real files, runs sandbox commands, and verifies results live.
                  </p>

                  {/* 4 Live Action Triggers */}
                  <div className="mt-7 grid w-full grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => onTriggerQuestionFlow()}
                      className={`group flex items-start gap-3 rounded-xl border p-3.5 text-left cursor-pointer transition-all ${
                        dark
                          ? "border-white/[0.09] bg-[#111216] hover:border-sky-400/40 hover:bg-[#151821]"
                          : "border-black/[0.09] bg-white hover:border-[#2563EB]/40 hover:bg-[#F7F9FC]"
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                          dark
                            ? "border-sky-400/25 bg-sky-500/12 text-sky-300"
                            : "border-sky-200 bg-sky-50 text-[#2563EB]"
                        }`}
                      >
                        <Sparkles className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2 text-[13px] font-semibold">
                          <span>Build something new</span>
                          <ChevronRight className={`h-3.5 w-3.5 shrink-0 transition-transform group-hover:translate-x-0.5 ${muted}`} />
                        </div>
                        <p className={`mt-0.5 text-[12px] leading-snug ${muted}`}>
                          Answer 3 quick choices and watch Gyra scaffold &amp; preview live
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        submitFromComposer(
                          `Inspect all files inside ${activeProject.slug}, explain how it works, and suggest the cleanest next improvement.`,
                          "build",
                        )
                      }
                      className={`group flex items-start gap-3 rounded-xl border p-3.5 text-left cursor-pointer transition-all ${
                        dark
                          ? "border-white/[0.09] bg-[#111216] hover:border-white/[0.22] hover:bg-[#161820]"
                          : "border-black/[0.09] bg-white hover:border-black/[0.22] hover:bg-zinc-50"
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                          dark
                            ? "border-white/[0.1] bg-white/[0.04] text-zinc-200"
                            : "border-zinc-200 bg-zinc-50 text-zinc-800"
                        }`}
                      >
                        <Code2 className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2 text-[13px] font-semibold">
                          <span>Audit this codebase</span>
                          <ChevronRight className={`h-3.5 w-3.5 shrink-0 transition-transform group-hover:translate-x-0.5 ${muted}`} />
                        </div>
                        <p className={`mt-0.5 text-[12px] leading-snug ${muted}`}>
                          Read real files in <span className="font-mono text-[11px]">{activeProject.slug}</span> and map out architecture
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => openStageTab("browser")}
                      className={`group flex items-start gap-3 rounded-xl border p-3.5 text-left cursor-pointer transition-all ${
                        dark
                          ? "border-white/[0.09] bg-[#111216] hover:border-emerald-400/35 hover:bg-[#131919]"
                          : "border-black/[0.09] bg-white hover:border-emerald-600/35 hover:bg-emerald-50/40"
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                          dark
                            ? "border-emerald-400/25 bg-emerald-500/10 text-emerald-300"
                            : "border-emerald-200 bg-emerald-50 text-emerald-700"
                        }`}
                      >
                        <Globe className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2 text-[13px] font-semibold">
                          <span>Open Cloud Browser</span>
                          <ChevronRight className={`h-3.5 w-3.5 shrink-0 transition-transform group-hover:translate-x-0.5 ${muted}`} />
                        </div>
                        <p className={`mt-0.5 text-[12px] leading-snug ${muted}`}>
                          Launch Gyra Cloud Browser, take control, or inspect DOM &amp; console
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => submitFromComposer("!npm test", "build")}
                      className={`group flex items-start gap-3 rounded-xl border p-3.5 text-left cursor-pointer transition-all ${
                        dark
                          ? "border-white/[0.09] bg-[#111216] hover:border-amber-400/35 hover:bg-[#181612]"
                          : "border-black/[0.09] bg-white hover:border-amber-600/35 hover:bg-amber-50/40"
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                          dark
                            ? "border-amber-400/25 bg-amber-500/10 text-amber-300"
                            : "border-amber-200 bg-amber-50 text-amber-700"
                        }`}
                      >
                        <Terminal className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2 text-[13px] font-semibold">
                          <span>Run live sandbox check</span>
                          <ChevronRight className={`h-3.5 w-3.5 shrink-0 transition-transform group-hover:translate-x-0.5 ${muted}`} />
                        </div>
                        <p className={`mt-0.5 text-[12px] leading-snug ${muted}`}>
                          Execute <span className="font-mono text-[11px]">npm test</span> directly in the container shell
                        </p>
                      </div>
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  className={`space-y-7 min-w-0 max-w-full overflow-x-hidden break-words ${
                    workspaceLayout === "chat" ? "mx-auto w-full max-w-[780px]" : "w-full"
                  }`}
                >
                  {[...runs].reverse().map((run, idx, arr) => {
                    const isLatestTurn = idx === arr.length - 1;
                    const needsPushUpCushion = isLatestTurn && arr.length > 1;
                    return (
                    <div
                      key={run.id}
                      ref={isLatestTurn ? latestTurnRef : undefined}
                      data-latest-turn={isLatestTurn ? "true" : undefined}
                      className={`space-y-4 w-full max-w-full min-w-0 overflow-x-hidden ${
                        needsPushUpCushion ? "min-h-[62vh]" : ""
                      } ${!isLatestTurn ? "gyra-turn-offscreen" : ""}`}
                    >
                      <UserMessageBubble
                        prompt={run.prompt}
                        startedAt={run.startedAt}
                        mode={run.mode}
                        projectFolder={projectRootFolder}
                        projectSlug={activeProject.slug}
                        dark={dark}
                        variant="forge"
                        deliveryStatus={run.deliveryStatus}
                        onEditResubmit={submitFromComposer}
                        onReversePrompt={onReverseRun ? () => onReverseRun(run.id) : undefined}
                        hasSubsequentTurns={!isLatestTurn}
                        onClickFileMention={(fileToken) => {
                          const match = Object.keys(files).find(
                            (p) => p === fileToken || p.endsWith(`/${fileToken}`),
                          );
                          if (match) {
                            onSelectFile(match);
                            openStageTab("code");
                          } else {
                            onNotify(`${fileToken} is outside isolated folder ${projectRootFolder}/`);
                          }
                        }}
                      />

                      <GenUiAnalyzingFlow
                        key={run.id}
                        run={run}
                        files={files}
                        dark={dark}
                        variant="forge"
                        appliedDiffIds={appliedDiffIds}
                        onApplyDiffSuggestion={onApplyDiffSuggestion}
                        onRevertDiffSuggestion={onRevertDiffSuggestion}
                        onApplyAllDiffSuggestions={onApplyAllDiffSuggestions}
                        onRevertAllDiffSuggestions={onRevertAllDiffSuggestions}
                        onOpenFile={handleOpenFile}
                        onOpenDiff={(path) => {
                          if (path) onSelectFile(path);
                          openStageTab("changes");
                        }}
                        onOpenBrowser={(url) => {
                          onNavigateBrowser(url);
                          openStageTab("browser");
                        }}
                        onOpenTerminal={(cmd) => {
                          if (cmd) onRunTerminalCommand(cmd);
                          openStageTab("terminal");
                        }}
                        onOpenDeploy={() => onOpenShip("deploy")}
                        onOpenConnectors={onOpenConnectors}
                        onToggleConnector={onToggleConnector}
                        onOpenCrawler={() => openStageTab("crawler")}
                        onRunTerminalCommand={onRunTerminalCommand}
                        onOpenTab={(tab) => {
                          openStageTab(tab);
                        }}
                        onApprovePlan={onApprovePlan}
                        onStopRun={onStopRun}
                        checkpoints={checkpoints}
                        activeCheckpointId={activeCheckpointId}
                        onRestoreCheckpoint={onRestoreCheckpoint}
                        defaultClarity={settings.responseClarity ?? "plain"}
                        showInlinePreviews={settings.streamPreviewCards ?? true}
                        projectSlug={activeProject.slug}
                        onRetryRun={
                          onRetryRun
                            ? (rid) => {
                                isFollowingBottomRef.current = true;
                                setDetachedFromBottom(false);
                                onRetryRun(rid);
                              }
                            : undefined
                        }
                        onRetryPrompt={(prompt, mode) => submitFromComposer(prompt, mode)}
                        onOpenModelManager={onOpenModelManager}
                      />
                      {isLatestTurn && <div ref={latestContentEndRef} aria-hidden="true" className="h-px w-full" />}
                    </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Floating "Follow Live / Jump to Bottom" Pill when User Scrolls Up Mid-Stream */}
            {detachedFromBottom && runs.length > 0 && (
              <div className="pointer-events-none flex justify-center px-4 -mt-9 mb-1 z-20">
                <button
                  type="button"
                  data-follow-bottom-btn="true"
                  onClick={() => reattachBottomFollow("smooth")}
                  className={`pointer-events-auto inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11.5px] font-medium shadow-md cursor-pointer transition-colors touch-manipulation active:scale-[0.98] ${
                    dark
                      ? "border-white/[0.12] bg-[#16171B] text-zinc-200 hover:border-white/[0.2] hover:bg-[#1E2025] hover:text-white"
                      : "border-zinc-300 bg-[#F4F2ED] text-zinc-800 hover:bg-[#EAE7E0]"
                  }`}
                >
                  <ArrowDown className={`h-3.5 w-3.5 shrink-0 ${dark ? "text-zinc-400" : "text-zinc-600"}`} />
                  <span>{activeRun?.status === "running" ? "Follow live" : "Jump to bottom"}</span>
                </button>
              </div>
            )}

            {/* Solid Matte Prompt Composer Dock — overflow-visible so model picker, [+] sheet & @ menu never clip! */}
            <div className="relative z-30 shrink-0 w-full max-w-full overflow-visible px-3 pb-3 pt-1 sm:px-5 sm:pb-4 min-w-0">
              <div
                className={`space-y-2.5 min-w-0 max-w-full ${
                  workspaceLayout === "chat" ? "mx-auto w-full max-w-[780px]" : "w-full"
                }`}
              >
                {/* Google AI Studio-Style Codebase-Aware Post-Work Suggestions Dock (compact matte, disappears when running/queued/dismissed) */}
                {!questionFlow &&
                  queuedPrompts.length === 0 &&
                  !aiSuggestionsDismissed &&
                  activeRun?.status !== "running" &&
                  activeRun?.status !== "error" &&
                  activeRun?.status !== "waiting_approval" &&
                  (aiSuggestionsLoading || smartSuggestions.length > 0) && (
                    <div
                      role="region"
                      aria-label="AI codebase-aware suggestions"
                      data-testid="ai-suggestions-dock"
                      data-suggestions-source={aiSuggestionsSource}
                      className="w-full max-w-full space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2 px-1">
                        <span
                          className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${muted}`}
                        >
                          <span aria-hidden="true" className="text-[11px] leading-none">
                            ✦
                          </span>
                          <span>
                            {aiSuggestionsLoading
                              ? "Analyzing codebase for next steps…"
                              : runs.length > 0
                                ? "Suggested next"
                                : "Suggestions"}
                          </span>
                        </span>
                        <div className="flex shrink-0 items-center gap-0.5">
                          {onRefreshAiSuggestions && (
                            <button
                              type="button"
                              data-testid="ai-suggestions-refresh-btn"
                              onClick={onRefreshAiSuggestions}
                              disabled={aiSuggestionsLoading}
                              title="Refresh AI codebase suggestions"
                              aria-label="Refresh AI codebase suggestions"
                              className={`flex h-5 w-5 items-center justify-center rounded text-[11.5px] leading-none cursor-pointer transition-colors disabled:opacity-40 ${ghostBtn}`}
                            >
                              ↻
                            </button>
                          )}
                          {onDismissAiSuggestions && (
                            <button
                              type="button"
                              data-testid="ai-suggestions-dismiss-btn"
                              onClick={onDismissAiSuggestions}
                              title="Hide suggestions"
                              aria-label="Hide suggestions"
                              className={`flex h-5 w-5 items-center justify-center rounded text-[13px] leading-none cursor-pointer transition-colors ${ghostBtn}`}
                            >
                              ×
                            </button>
                          )}
                        </div>
                      </div>

                      {aiSuggestionsLoading && smartSuggestions.length === 0 ? (
                        <div className="flex items-center gap-1.5 overflow-hidden py-0.5">
                          {[0, 1, 2].map((sk) => (
                            <div
                              key={sk}
                              className={`h-7 w-36 shrink-0 animate-pulse rounded-lg border ${
                                dark
                                  ? "border-white/[0.06] bg-[#141519]"
                                  : "border-[#E1DDD5] bg-[#EFECE6]"
                              }`}
                            />
                          ))}
                        </div>
                      ) : (
                        <div
                          role="group"
                          aria-label="Smart next-step suggestions"
                          data-quick-action-dock="true"
                          className="flex w-full max-w-full items-center gap-1.5 overflow-x-auto overscroll-x-contain py-0.5 [-webkit-overflow-scrolling:touch] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                        >
                          {smartSuggestions.map((sug) => (
                            <button
                              key={sug.id}
                              type="button"
                              data-testid="ai-suggestion-chip"
                              title={sug.rationale ? `${sug.rationale} — ${sug.prompt}` : sug.prompt}
                              onClick={() => {
                                if (sug.action === "trigger_qa") {
                                  onTriggerQuestionFlow();
                                } else {
                                  submitFromComposer(sug.prompt, "build");
                                }
                              }}
                              className={`inline-flex h-7 sm:h-7 shrink-0 items-center gap-1.5 rounded-lg border bg-transparent px-2.5 text-[11.5px] font-medium cursor-pointer transition-colors whitespace-nowrap touch-manipulation active:scale-[0.98] ${
                                dark
                                  ? "border-white/[0.065] text-[#C6CAD4] hover:border-white/[0.14] hover:bg-white/[0.04] hover:text-white"
                                  : "border-[#DFDBD2] text-[#2C3038] hover:border-[#C7C2B7] hover:bg-black/[0.03] hover:text-[#111317]"
                              }`}
                            >
                              <span
                                aria-hidden="true"
                                className={`text-[10.5px] leading-none opacity-60 ${muted}`}
                              >
                                ↳
                              </span>
                              <span>{sug.label}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                <ModernPromptComposer
                  dark={dark}
                  variant="forge"
                  draftKey={activeConversationId || activeProject.slug}
                  files={files}
                  projects={projects}
                  activeProject={activeProject}
                  onSelectProject={onSelectProject}
                  connectors={connectors}
                  webSearchEnabled={settings.webSearchEnabled}
                  memoryEnabled={settings.memoryEnabled}
                  onToggleWebSearch={(v) => onChangeSettings({ webSearchEnabled: v })}
                  onToggleMemory={(v) => onChangeSettings({ memoryEnabled: v })}
                  onOpenConnectors={onOpenConnectors}
                  onOpenShip={onOpenShip}
                  onOpenCrawler={() => openStageTab("crawler")}
                  onUploadFiles={onUploadFiles}
                  models={models}
                  activeModelId={activeModelId}
                  onSelectModel={onSelectModel}
                  onOpenModelManager={onOpenModelManager}
                  runs={runs}
                  questionFlow={questionFlow}
                  onAnswerQuestion={onAnswerQuestion}
                  onChangeQuestionPage={onChangeQuestionPage}
                  onDismissQuestionFlow={onDismissQuestionFlow}
                  onTriggerQuestionFlow={onTriggerQuestionFlow}
                  placeholder="Ask anything, @ to mention, / for actions"
                  execMode={execMode}
                  onChangeExecMode={setExecMode}
                  onSubmit={submitFromComposer}
                  isRunning={activeRun?.status === "running"}
                  onStop={activeRun ? () => onStopRun(activeRun.id) : undefined}
                  queuedPrompts={queuedPrompts}
                  onEditQueuedPrompt={onEditQueuedPrompt}
                  onDeleteQueuedPrompt={onDeleteQueuedPrompt}
                  onSteerQueuedPrompt={onSteerQueuedPrompt}
                  onRevertSteeringToPrompt={onRevertSteeringToPrompt}
                  onOpenPalette={() => setPaletteState({ open: true, scope: "files" })}
                  ariaLabel="Gyra agent prompt"
                  onNotify={onNotify}
                  externalInsert={effectiveComposerInsert}
                />
              </div>
            </div>
          </aside>

          {/* Extendable Right Workspace Slide Handle: 60fps direct-DOM CSS-var resize with zero React thrashing mid-drag */}
          {workspaceLayout === "split" && (
            <ResizableSplitDivider
              orientation="vertical"
              dark={dark}
              ariaLabel="Resize workspace panel"
              onDragStart={() => {
                isDraggingSplitRef.current = true;
                workspacePctLiveRef.current = workspacePct;
              }}
              onDelta={(dx) => {
                const total = workspaceRowRef.current?.clientWidth || 1200;
                const avail = explorerOpen ? Math.max(360, total - explorerWidthLiveRef.current) : total;
                const currentWsPx = (workspacePctLiveRef.current / 100) * avail;
                // Dragging right (dx > 0) shrinks Workspace; dragging left (dx < 0) widens Workspace
                const res = resolveWorkspaceSlide(currentWsPx - dx, avail);
                if (res.shouldClose) {
                  isDraggingSplitRef.current = false;
                  setWorkspaceLayout("chat");
                  setMobilePane("agent");
                  const restorePct = Math.max(36, Math.min(68, lastOpenWorkspacePctRef.current || 48));
                  workspacePctLiveRef.current = restorePct;
                  setWorkspacePct(restorePct);
                  onNotify("Workspace closed — click Workspace to reopen");
                } else if (res.fullStage) {
                  isDraggingSplitRef.current = false;
                  setWorkspaceLayout("stage");
                  const restorePct = Math.max(36, Math.min(68, lastOpenWorkspacePctRef.current || 48));
                  workspacePctLiveRef.current = restorePct;
                  setWorkspacePct(restorePct);
                } else {
                  if (res.ratioPct >= 30 && res.ratioPct <= 72) {
                    lastOpenWorkspacePctRef.current = res.ratioPct;
                  }
                  workspacePctLiveRef.current = res.ratioPct;
                  if (workspaceRowRef.current) {
                    workspaceRowRef.current.style.setProperty("--workspace-w", `${res.ratioPct}%`);
                  }
                }
              }}
              onDragEnd={() => {
                isDraggingSplitRef.current = false;
                setWorkspacePct(workspacePctLiveRef.current);
              }}
              onReset={() => {
                lastOpenWorkspacePctRef.current = 48;
                workspacePctLiveRef.current = 48;
                setWorkspacePct(48);
              }}
              className="hidden md:block"
            />
          )}

          {/* Pane 2: Right Secondary Workspace Panel (Search, Overview, Preview, Browser, Terminal, Files, Diff, Crawler) */}
          <section
            aria-label="Workspace secondary panel"
            className={`${
              mobilePane !== "agent" ? "flex flex-1" : "hidden"
            } ${
              workspaceLayout === "chat"
                ? "md:hidden"
                : workspaceLayout === "split"
                  ? "md:flex md:flex-none md:w-[var(--workspace-w)]"
                  : "md:flex md:flex-1"
            } min-w-0 min-h-0 flex-col overflow-hidden ${bgMain}`}
          >
            {/* Mobile Return-to-Chat Header Bar */}
            <div className={`flex md:hidden h-10 shrink-0 items-center justify-between border-b px-3 ${border} ${bgHeader}`}>
              <button
                type="button"
                onClick={returnToChat}
                className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[12.5px] font-semibold cursor-pointer ${
                  dark ? "text-sky-400 hover:bg-white/[0.06]" : "text-[#2563EB] hover:bg-black/[0.05]"
                }`}
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back to Chat</span>
              </button>
              <span className={`font-mono text-[11.5px] font-medium capitalize ${muted}`}>
                {mobilePane === "hub" ? "Workspace Hub" : mobilePane}
              </span>
            </div>

            {/* Conversation Multi-Project Sandbox Switcher Strip */}
            <div
              className={`flex shrink-0 items-center justify-between gap-2 border-b px-2.5 py-1.5 ${border} ${
                dark ? "bg-[#0C0D11]" : "bg-[#F4F5F7]"
              }`}
            >
              <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none]">
                <span className={`shrink-0 font-mono text-[10.5px] uppercase tracking-wider pr-1 ${muted}`}>
                  Projects ({(conversationProjects ?? [activeProject]).length}):
                </span>
                {(conversationProjects ?? [activeProject]).map((cp) => {
                  const isCurrent = cp.id === activeProject.id;
                  return (
                    <button
                      key={cp.id}
                      type="button"
                      onClick={() => onSelectProject(cp.id)}
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[11px] cursor-pointer transition-colors ${
                        isCurrent
                          ? dark
                            ? "border-sky-400/40 bg-sky-500/15 text-white font-semibold"
                            : "border-[#2563EB]/40 bg-white text-[#1D4ED8] font-semibold shadow-2xs"
                          : dark
                            ? "border-white/[0.07] bg-white/[0.03] text-[#9DA3B0] hover:text-white"
                            : "border-black/[0.08] bg-white/70 text-zinc-600 hover:text-zinc-950"
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          cp.status === "active" ? "bg-emerald-400" : "bg-zinc-500"
                        }`}
                      />
                      <span>{cp.slug}</span>
                      {cp.port && cp.status === "active" && (
                        <span className={`text-[10px] ${muted}`}>:{cp.port}</span>
                      )}
                    </button>
                  );
                })}

                {onAddProjectToConversation && !addingConvProject && (
                  <button
                    type="button"
                    onClick={() => setAddingConvProject(true)}
                    title="Add another isolated project inside this conversation"
                    className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium cursor-pointer ${ghostBtn}`}
                  >
                    <Plus className="h-3 w-3" />
                    <span>Add Project</span>
                  </button>
                )}

                {onAddProjectToConversation && addingConvProject && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (newConvProjName.trim()) {
                        onAddProjectToConversation(newConvProjName.trim(), "web_app");
                        setNewConvProjName("");
                        setAddingConvProject(false);
                      }
                    }}
                    className="inline-flex shrink-0 items-center gap-1"
                  >
                    <input
                      type="text"
                      value={newConvProjName}
                      onChange={(e) => setNewConvProjName(e.target.value)}
                      placeholder="project-slug…"
                      autoFocus
                      className={`w-28 rounded border px-1.5 py-0.5 font-mono text-[11px] outline-none ${border} ${
                        dark ? "bg-[#090A0D] text-white" : "bg-white text-zinc-900"
                      }`}
                    />
                    <button
                      type="submit"
                      className="rounded bg-[#E2E4E8] px-2 py-0.5 text-[10.5px] font-semibold text-[#111215] hover:bg-white cursor-pointer"
                    >
                      Add
                    </button>
                    <button
                      type="button"
                      onClick={() => setAddingConvProject(false)}
                      className={`px-1 text-[10.5px] cursor-pointer ${muted}`}
                    >
                      ✕
                    </button>
                  </form>
                )}
              </div>
            </div>

            {/* Desktop Workspace Tab Strip (3-pillar Code · Preview · Terminal + More ▾) */}
            <div className={`hidden md:flex h-10 shrink-0 items-center justify-between gap-2 border-b px-2.5 overflow-visible ${border}`}>
              <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-visible">
                {workspaceLayout === "stage" && (
                  <button
                    type="button"
                    onClick={returnToChat}
                    className={`mr-1 inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-1 text-[12px] font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                      dark
                        ? "border-white/[0.12] bg-white/[0.05] text-white hover:bg-white/[0.1]"
                        : "border-black/[0.12] bg-white text-[#0C0E12] hover:bg-black/[0.05]"
                    }`}
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Back to Chat</span>
                  </button>
                )}

                {primaryStageTabs.map(({ id, label, Icon, badge }) => {
                  const active = currentStageId === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setMoreStageOpen(false);
                        if (id === "hub") {
                          openWorkspaceHub();
                        } else {
                          openStageTab(id);
                        }
                      }}
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-[12px] cursor-pointer transition-colors whitespace-nowrap ${
                        active
                          ? dark
                            ? "bg-white/[0.1] text-white font-semibold"
                            : "bg-black/[0.08] text-zinc-950 font-semibold"
                          : ghostBtn
                      }`}
                    >
                      {id === "code" && browsingFolderPath === null ? (
                        <FileTypeIcon path={activeFilePath} size={13} dark={dark} />
                      ) : (
                        <Icon className="h-3.5 w-3.5" strokeWidth={1.7} />
                      )}
                      <span className="max-w-[140px] truncate">{label}</span>
                      {badge ? (
                        <span className={`font-mono text-[10.5px] ${dark ? "text-amber-300" : "text-amber-700"}`}>
                          {badge}
                        </span>
                      ) : null}
                    </button>
                  );
                })}

                {/* Clean overflow menu for secondary workspace tools (Browser, Diff Review, Overview, Crawler, Eval Lab) */}
                <div className="relative shrink-0">
                  {(() => {
                    const activeSecondary = secondaryStageTabs.find((t) => t.id === currentStageId);
                    return (
                      <button
                        type="button"
                        onClick={() => setMoreStageOpen((v) => !v)}
                        aria-expanded={moreStageOpen}
                        aria-label="More workspace tools"
                        className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[12px] cursor-pointer transition-colors whitespace-nowrap ${
                          activeSecondary
                            ? dark
                              ? "bg-white/[0.1] text-white font-semibold"
                              : "bg-black/[0.08] text-zinc-950 font-semibold"
                            : ghostBtn
                        }`}
                      >
                        <span>{activeSecondary ? activeSecondary.label : "More"}</span>
                        <ChevronDown className="h-3 w-3 opacity-70" />
                      </button>
                    );
                  })()}
                  {moreStageOpen && (
                    <div
                      role="menu"
                      className={`absolute left-0 top-[calc(100%+6px)] z-50 w-48 rounded-xl border p-1 shadow-xl ${
                        dark ? "border-white/[0.1] bg-[#121318]" : "border-black/[0.1] bg-white"
                      }`}
                    >
                      {secondaryStageTabs.map(({ id, label, Icon, badge }) => {
                        const active = currentStageId === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setMoreStageOpen(false);
                              if (id === "hub") openWorkspaceHub();
                              else openStageTab(id);
                            }}
                            className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] cursor-pointer transition-colors ${
                              active
                                ? dark
                                  ? "bg-white/[0.1] text-white font-semibold"
                                  : "bg-black/[0.07] text-zinc-950 font-semibold"
                                : ghostBtn
                            }`}
                          >
                            <span className="inline-flex items-center gap-2 min-w-0">
                              <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
                              <span className="truncate">{label}</span>
                            </span>
                            {badge ? (
                              <span className={`font-mono text-[10.5px] ${dark ? "text-amber-300" : "text-amber-700"}`}>
                                {badge}
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1 pl-1">
                {workspaceLayout === "stage" && (
                  <button
                    type="button"
                    onClick={() => setWorkspaceLayout("split")}
                    title="Show chat side-by-side"
                    aria-label="Show chat side-by-side"
                    className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11.5px] cursor-pointer transition-colors whitespace-nowrap ${ghostBtn}`}
                  >
                    <MessageSquare className="h-3.5 w-3.5" strokeWidth={1.7} />
                    <span>Pin Chat</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    if (showHub) {
                      setShowHub(false);
                      onChangeTab("code");
                    }
                    setStageSplitOpen((prev) => {
                      const next = !prev;
                      if (next) {
                        setWorkspacePct((curr) => Math.max(curr, 66));
                      }
                      return next;
                    });
                  }}
                  title={stageSplitOpen ? "Close split stage" : "Split view (Code + Live Preview)"}
                  aria-label={stageSplitOpen ? "Close split stage" : "Toggle split workspace view"}
                  aria-pressed={stageSplitOpen}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11.5px] cursor-pointer transition-colors whitespace-nowrap ${
                    stageSplitOpen
                      ? dark
                        ? "bg-white/[0.09] text-white font-medium"
                        : "bg-black/[0.07] text-zinc-950 font-medium"
                      : ghostBtn
                  }`}
                >
                  <Columns2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                  <span>Split</span>
                </button>
              </div>
            </div>

            {/* Active Right Stage (supports extendable Side-by-Side Split on Desktop) */}
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {/* Desktop */}
              <div ref={splitStageRef} className="hidden md:flex flex-1 min-h-0 overflow-hidden">
                <div
                  style={
                    stageSplitOpen && !showHub
                      ? { width: stageSplitPct === 100 ? "calc(100% - 10px)" : `${stageSplitPct}%` }
                      : undefined
                  }
                  className={`min-w-0 h-full overflow-hidden ${stageSplitOpen && !showHub ? "shrink-0" : "flex-1"}`}
                >
                  {showHub ? (
                    <ObsidianWorkspaceHub
                      dark={dark}
                      files={files}
                      projects={projects}
                      activeProject={activeProject}
                      projectRootFolder={projectRootFolder}
                      runs={runs}
                      terminalEntries={terminalEntries}
                      terminalMcpConnected={true}
                      onSelectFile={handleOpenFile}
                      onOpenFolder={handleOpenFolder}
                      onSelectProject={onSelectProject}
                      onCreateIsolatedProject={onCreateIsolatedProject}
                      onOpenTab={openStageTab}
                      onOpenTerminal={() => openStageTab("terminal")}
                      onOpenConnectors={() => onOpenConnectors("browse")}
                      onOpenPalette={(scope = "files") => setPaletteState({ open: true, scope })}
                      onOpenShip={() => onOpenShip("git")}
                      onNotify={onNotify}
                      sandboxOverview={sandboxOverview}
                      onRestartSandbox={handleRestartSandbox}
                      onOpenConversationFolder={handleOpenConversationFolder}
                    />
                  ) : activeTab === "preview" && !stageSplitOpen ? (
                    <InteractivePreviewApp
                      dark={dark}
                      accentClass="bg-[#2B2E36]"
                      onNotify={onNotify}
                      projectName={activeProject.name}
                      projectSlug={activeProject.slug}
                      projectRootFolder={projectRootFolder}
                      files={files}
                      onOpenFile={handleOpenFile}
                      onRunCommand={(cmd) => {
                        onRunTerminalCommand(cmd);
                        openStageTab("terminal");
                      }}
                    />
                  ) : activeTab === "terminal" ? (
                    <TerminalStageView
                      dark={dark}
                      entries={terminalEntries}
                      onRunCommand={onRunTerminalCommand}
                      onClear={onClearTerminal}
                      onJumpToFile={handleOpenFile}
                      projectSlug={activeProject.slug}
                    />
                  ) : activeTab === "crawler" ? (
                    <WebCrawlerStageView
                      dark={dark}
                      onSaveCrawledFile={onSaveCrawledFile}
                      onSendContextToAgent={(prompt) => {
                        onSubmitPrompt(prompt, "build");
                        returnToChat();
                      }}
                      onNotify={onNotify}
                    />
                  ) : activeTab === "eval" ? (
                    <EvalLabStageView
                      dark={dark}
                      activeProject={activeProject}
                      projects={projects}
                      conversationId={activeConversationId}
                      isAgentRunning={activeRun?.status === "running"}
                      onSelectProject={onSelectProject}
                      onOpenTab={openStageTab}
                      onLaunchAssignment={(prompt, mode) => {
                        onSubmitPrompt(prompt, mode);
                      }}
                    />
                  ) : activeTab === "browser" ? (
                    <BrowserStageView
                      dark={dark}
                      activeUrl={browserUrl}
                      projectSlug={activeProject.slug}
                      onNavigate={onNavigateBrowser}
                      onSendErrorToAgent={(msg) => {
                        onSubmitPrompt(msg, "build");
                        returnToChat();
                      }}
                      onNotify={onNotify}
                    />
                  ) : (
                    <EditableCodeStage
                      dark={dark}
                      files={files}
                      directories={directories}
                      gitStatus={gitStatus}
                      openTabs={openTabs}
                      onCloseTab={onCloseTab}
                      activeFilePath={activeFilePath}
                      focusedFolderPath={focusedFolderPath}
                      browsingFolderPath={browsingFolderPath}
                      onBrowseFolder={setBrowsingFolderPath}
                      onFocusFolder={setFocusedFolderPath}
                      onSelectFile={handleSelectExplorerFile}
                      onUpdateFile={onUpdateFile}
                      onCreateFile={onCreateFile}
                      onCreateFolder={onCreateFolder}
                      onRenamePath={onRenamePath}
                      onDeletePath={onDeletePath}
                      onRevertFile={onRevertFile}
                      onNotify={onNotify}
                      showSidebarTree={true}
                      defaultDiffView={activeTab === "changes"}
                      projects={projects}
                      activeProject={activeProject}
                      projectRootFolder={projectRootFolder}
                      onSelectProject={onSelectProject}
                      onCreateIsolatedProject={onCreateIsolatedProject}
                      conversationFolder={sandboxOverview.conversationFolder}
                      folderScope={codeFolderScope}
                      onChangeFolderScope={setCodeFolderScope}
                      onRunAgentPrompt={(promptText) => {
                        onSubmitPrompt(promptText, "build");
                      }}
                      onInsertToComposer={(snippet) => {
                        setComposerInsert({ text: snippet, nonce: Date.now() });
                      }}
                      onRefreshWorkspace={onRefreshWorkspace}
                      externalJumpTarget={externalCodeTarget}
                    />
                  )}
                </div>

                {stageSplitOpen && !showHub && (
                  <>
                    <ResizableSplitDivider
                      orientation="vertical"
                      dark={dark}
                      ariaLabel="Resize split code and preview panes"
                      collapsedEdge={stageSplitPct === 0 ? "start" : stageSplitPct === 100 ? "end" : null}
                      onDelta={(dx) => {
                        const total = splitStageRef.current?.clientWidth || 800;
                        setStageSplitPct((prev) => {
                          const nextPx = (prev / 100) * total + dx;
                          const snappedPx = clampEdgeSplit(nextPx, total, 28);
                          return Math.round((snappedPx / total) * 1000) / 10;
                        });
                      }}
                      onReset={() => setStageSplitPct(55)}
                    />
                    <div className="min-w-0 flex-1 h-full overflow-hidden">
                      <InteractivePreviewApp
                        dark={dark}
                        accentClass="bg-[#2B2E36]"
                        onNotify={onNotify}
                        projectName={activeProject.name}
                        projectSlug={activeProject.slug}
                        projectRootFolder={projectRootFolder}
                        files={files}
                        onOpenFile={handleOpenFile}
                        onRunCommand={(cmd) => {
                          onRunTerminalCommand(cmd);
                          openStageTab("terminal");
                        }}
                      />
                    </div>
                  </>
                )}
              </div>

              {/* Mobile */}
              <div className="flex flex-1 flex-col md:hidden min-h-0 overflow-hidden">
                <div className={`flex items-center justify-between gap-1 overflow-x-auto border-b px-2 py-1.5 shrink-0 ${bgHeader}`}>
                  <div className="flex items-center gap-1">
                    {(
                      [
                        ["hub", "Overview"],
                        ["code", "Files"],
                        ["changes", `Review${changedFiles.length ? ` (${changedFiles.length})` : ""}`],
                        ["crawler", "Crawler"],
                        ["eval", "Eval Lab"],
                      ] as const
                    ).map(([paneId, lbl]) => (
                      <button
                        key={paneId}
                        type="button"
                        onClick={() => setMobilePane(paneId)}
                        className={`rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap cursor-pointer ${
                          mobilePane === paneId
                            ? dark
                              ? "bg-white/12 text-white"
                              : "bg-black/10 text-zinc-950"
                            : muted
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenShip("git")}
                    className="rounded-md bg-[#E2E4E8] px-2 py-1 text-[11px] font-semibold text-[#111215] hover:bg-white whitespace-nowrap cursor-pointer"
                  >
                    Push / PR
                  </button>
                </div>

                {mobilePane === "hub" ? (
                  <ObsidianWorkspaceHub
                    dark={dark}
                    files={files}
                    projects={projects}
                    activeProject={activeProject}
                    projectRootFolder={projectRootFolder}
                    runs={runs}
                    terminalEntries={terminalEntries}
                    terminalMcpConnected={true}
                    onSelectFile={handleOpenFile}
                    onOpenFolder={handleOpenFolder}
                    onSelectProject={onSelectProject}
                    onCreateIsolatedProject={onCreateIsolatedProject}
                    onOpenTab={openStageTab}
                    onOpenTerminal={() => setMobilePane("terminal")}
                    onOpenConnectors={() => onOpenConnectors("browse")}
                    onOpenPalette={(scope = "files") => setPaletteState({ open: true, scope })}
                    onOpenShip={() => onOpenShip("git")}
                    onNotify={onNotify}
                    sandboxOverview={sandboxOverview}
                    onRestartSandbox={handleRestartSandbox}
                    onOpenConversationFolder={handleOpenConversationFolder}
                  />
                ) : mobilePane === "preview" ? (
                  <InteractivePreviewApp
                    dark={dark}
                    accentClass="bg-[#2B2E36]"
                    onNotify={onNotify}
                    projectName={activeProject.name}
                    projectSlug={activeProject.slug}
                    projectRootFolder={projectRootFolder}
                    files={files}
                    onOpenFile={handleOpenFile}
                    onRunCommand={(cmd) => {
                      onRunTerminalCommand(cmd);
                      setMobilePane("terminal");
                    }}
                  />
                ) : mobilePane === "crawler" ? (
                  <WebCrawlerStageView
                    dark={dark}
                    onSaveCrawledFile={(path, content) => {
                      onSaveCrawledFile(path, content);
                      setMobilePane("code");
                    }}
                    onSendContextToAgent={(prompt) => {
                      onSubmitPrompt(prompt, "build");
                      setMobilePane("agent");
                    }}
                    onNotify={onNotify}
                  />
                ) : mobilePane === "browser" ? (
                  <BrowserStageView
                    dark={dark}
                    activeUrl={browserUrl}
                    projectSlug={activeProject.slug}
                    onNavigate={onNavigateBrowser}
                    onSendErrorToAgent={(msg) => {
                      onSubmitPrompt(msg, "build");
                      setMobilePane("agent");
                    }}
                    onNotify={onNotify}
                  />
                ) : mobilePane === "eval" ? (
                  <EvalLabStageView
                    dark={dark}
                    activeProject={activeProject}
                    projects={projects}
                    conversationId={activeConversationId}
                    isAgentRunning={activeRun?.status === "running"}
                    onSelectProject={onSelectProject}
                    onOpenTab={openStageTab}
                    onLaunchAssignment={(prompt, mode) => {
                      onSubmitPrompt(prompt, mode);
                      setMobilePane("agent");
                    }}
                  />
                ) : mobilePane === "terminal" ? (
                  <TerminalStageView
                    dark={dark}
                    entries={terminalEntries}
                    onRunCommand={onRunTerminalCommand}
                    onClear={onClearTerminal}
                    onJumpToFile={handleOpenFile}
                    projectSlug={activeProject.slug}
                  />
                ) : (
                  <EditableCodeStage
                    dark={dark}
                    files={files}
                    directories={directories}
                    gitStatus={gitStatus}
                    openTabs={openTabs}
                    onCloseTab={onCloseTab}
                    activeFilePath={activeFilePath}
                    focusedFolderPath={focusedFolderPath}
                    browsingFolderPath={browsingFolderPath}
                    onBrowseFolder={setBrowsingFolderPath}
                    onFocusFolder={setFocusedFolderPath}
                    onSelectFile={handleSelectExplorerFile}
                    onUpdateFile={onUpdateFile}
                    onCreateFile={onCreateFile}
                    onCreateFolder={onCreateFolder}
                    onRenamePath={onRenamePath}
                    onDeletePath={onDeletePath}
                    onRevertFile={onRevertFile}
                    onNotify={onNotify}
                    defaultDiffView={mobilePane === "changes"}
                    projects={projects}
                    activeProject={activeProject}
                    projectRootFolder={projectRootFolder}
                    onSelectProject={onSelectProject}
                    onCreateIsolatedProject={onCreateIsolatedProject}
                    conversationFolder={sandboxOverview.conversationFolder}
                    folderScope={codeFolderScope}
                    onChangeFolderScope={setCodeFolderScope}
                    onRunAgentPrompt={(promptText) => {
                      onSubmitPrompt(promptText, "build");
                      returnToChat();
                    }}
                    onInsertToComposer={(snippet) => {
                      setComposerInsert({ text: snippet, nonce: Date.now() });
                      returnToChat();
                    }}
                    onRefreshWorkspace={onRefreshWorkspace}
                    externalJumpTarget={externalCodeTarget}
                  />
                )}
              </div>
            </div>
          </section>

          {/* Mobile 4-Tab Bottom Bar — calm, balanced 3-pillar workspace + Chat */}
          <nav
            aria-label="Mobile workspace tabs"
            className={`grid grid-cols-4 border-t md:hidden shrink-0 pb-[env(safe-area-inset-bottom)] ${bgHeader}`}
          >
            {(
              [
                { id: "agent", label: "Chat", Icon: MessageSquare },
                { id: "code", label: "Code", Icon: Code2 },
                { id: "preview", label: "Preview", Icon: Eye },
                { id: "terminal", label: "Terminal", Icon: Terminal },
              ] as Array<{
                id: "agent" | "preview" | "terminal" | "code";
                label: string;
                Icon: typeof Bot;
              }>
            ).map(({ id, label, Icon }) => {
              const isActive =
                mobilePane === id ||
                (id === "code" &&
                  (mobilePane === "hub" || mobilePane === "changes" || mobilePane === "crawler" || mobilePane === "eval"));
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setMobilePane(id)}
                  className={`relative flex min-h-[52px] flex-col items-center justify-center gap-0.5 text-[10.5px] font-medium cursor-pointer transition-colors ${
                    isActive
                      ? dark
                        ? "text-white"
                        : "text-zinc-950"
                      : muted
                  }`}
                >
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className={`absolute top-0 left-1/2 h-[2px] w-7 -translate-x-1/2 rounded-full ${
                        dark ? "bg-[#D4D6DC]" : "bg-[#1C1E22]"
                      }`}
                    />
                  )}
                  <Icon className="h-4 w-4" strokeWidth={isActive ? 2 : 1.7} />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      )}

      {/* Scoped Floating File & Command Palette (⌘K) */}
      <ObsidianCommandPalette
        open={paletteState.open}
        scope={paletteState.scope}
        onChangeScope={(scope) => setPaletteState((prev) => ({ ...prev, scope }))}
        dark={dark}
        files={files}
        projects={projects}
        activeProject={activeProject}
        projectRootFolder={projectRootFolder}
        runs={runs}
        terminalMcpConnected={terminalMcpConnected || true}
        onClose={() => setPaletteState((prev) => ({ ...prev, open: false }))}
        onSelectFile={handleOpenFile}
        onOpenFolder={handleOpenFolder}
        onSelectProject={onSelectProject}
        onOpenTab={openStageTab}
        onOpenTerminal={() => {
          openStageTab("terminal");
        }}
        onRunTerminalCommand={onRunTerminalCommand}
        onOpenShip={() => onOpenShip("git")}
        onOpenConnectors={() => onOpenConnectors("browse")}
        onOpenModelManager={onOpenModelManager}
        onOpenSharePreview={onOpenSharePreview}
        onOpenSettings={onOpenSettings}
      />
    </div>
  );
}
