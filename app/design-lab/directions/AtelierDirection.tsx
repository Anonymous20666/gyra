"use client";

import { useRef, useState } from "react";
import {
  ArrowRight,
  Blocks,
  Bug,
  ChevronRight,
  Code2,
  Eye,
  FileDiff,
  FolderKanban,
  GitPullRequest,
  Globe,
  Home,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings,
  Sun,
  Terminal,
  X,
} from "lucide-react";
import GyraMark from "@/app/components/GyraMark";
import { BrowserStageView } from "../components/BrowserStageView";
import { EditableCodeStage } from "../components/EditableCodeStage";
import { GenUiAnalyzingFlow } from "../components/GenUiAnalyzingFlow";
import { InteractivePreviewApp } from "../components/InteractivePreviewApp";
import { ModernPromptComposer } from "../components/ModernPromptComposer";
import { ResizableSplitDivider } from "../components/ResizableSplitDivider";
import { TerminalStageView } from "../components/TerminalStageView";
import { UserMessageBubble } from "../components/UserMessageBubble";
import { WebCrawlerStageView } from "../components/WebCrawlerStageView";
import {
  DASHBOARD_LAUNCHERS,
  clampEdgeSplit,
  getChangedFiles,
  isTerminalMcpConnected,
  type ExecutionMode,
  type StageTab,
} from "../data/prototypeEngine";
import type { DirectionSharedProps } from "./directionTypes";

/**
 * Direction 1 — ATELIER (Editorial Precision Workbench)
 * Warm stone light-first editorial canvas with calm narrative stream + dockable Artifact Stage.
 */
export function AtelierDirection(props: DirectionSharedProps) {
  const {
    surface,
    onChangeSurface,
    projects,
    activeProject,
    projectRootFolder,
    onSelectProject,
    onCreateIsolatedProject,
    files,
    activeFilePath,
    onSelectFile,
    onUpdateFile,
    onCreateFile,
    onSaveCrawledFile,
    onRevertFile,
    onUploadFiles,
    activeTab,
    onChangeTab,
    runs,
    onSubmitPrompt,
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
    onOpenConnectors,
    onOpenShip,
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

  const connectedCount = connectors.filter((c) => c.connected).length;

  const [railCollapsed, setRailCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobilePane, setMobilePane] = useState<"task" | "preview" | "code" | "browser" | "crawler">("task");
  const [execMode, setExecMode] = useState<ExecutionMode>("build");
  const [projectFilter, setProjectFilter] = useState<"all" | "coding" | "research" | "knowledge">("all");
  const [agentPct, setAgentPct] = useState(40);
  const workspaceRowRef = useRef<HTMLDivElement | null>(null);

  const dark = settings.theme === "dark";
  const changedCount = getChangedFiles(files).length;
  const activeRun = runs[0];

  // Warm stone editorial palette with deep legible ink
  const pageBg = dark ? "bg-[#101216] text-[#F8FAFC]" : "bg-[#FAF9F7] text-[#0C0E12]";
  const railBg = dark ? "bg-[#14171D] border-white/10" : "bg-[#F3F1EC] border-[#DDD8CE]";
  const cardBg = dark ? "bg-[#171A21] border-white/10" : "bg-white border-[#DDD8CE]";
  const border = dark ? "border-white/10" : "border-[#DDD8CE]";
  const muted = dark ? "text-[#B0B8C9]" : "text-[#424956]";
  const accentBtn = dark ? "bg-[#63A8CC] text-[#071017] hover:bg-[#78B7D8]" : "bg-[#134A6B] text-white hover:bg-[#0E3B57]";

  const submitFromComposer = (prompt: string, mode: ExecutionMode) => {
    onSubmitPrompt(prompt, mode);
    if (surface !== "workspace") onChangeSurface("workspace");
  };

  const filteredProjects =
    projectFilter === "all" ? projects : projects.filter((p) => p.category === projectFilter);

  const terminalMcpConnected = isTerminalMcpConnected(connectors);

  const stageTabs: Array<{ id: StageTab; label: string; Icon: typeof Eye; badge?: number }> = [
    { id: "preview", label: "Preview", Icon: Eye },
    { id: "code", label: "Code & Files", Icon: Code2 },
    { id: "browser", label: "Browser", Icon: Globe },
    { id: "crawler", label: "Crawler", Icon: Bug },
    { id: "changes", label: "Changes", Icon: FileDiff, badge: changedCount || undefined },
    ...(terminalMcpConnected
      ? [{ id: "terminal" as StageTab, label: "Shell", Icon: Terminal }]
      : []),
  ];

  const renderStageContent = (tab: StageTab) => {
    if (tab === "preview") {
      return <InteractivePreviewApp dark={dark} accentClass="bg-[#1B587A]" onNotify={onNotify} />;
    }
    if (tab === "crawler") {
      return (
        <WebCrawlerStageView
          dark={dark}
          onSaveCrawledFile={(path, content) => {
            onSaveCrawledFile(path, content);
            setMobilePane("code");
          }}
          onSendContextToAgent={(prompt) => {
            onSubmitPrompt(prompt, "build");
            setMobilePane("task");
          }}
          onNotify={onNotify}
        />
      );
    }
    if (tab === "browser") {
      return (
        <BrowserStageView
          dark={dark}
          activeUrl={browserUrl}
          onNavigate={onNavigateBrowser}
          onSendErrorToAgent={(msg) => {
            onSubmitPrompt(msg, "build");
            setMobilePane("task");
          }}
          onNotify={onNotify}
        />
      );
    }
    if (tab === "terminal") {
      if (!terminalMcpConnected) {
        return (
          <div className="flex h-full items-center justify-center p-6">
            <div className={`max-w-sm rounded-2xl border p-6 text-center space-y-3 ${cardBg}`}>
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-500">
                <Terminal className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-semibold">Terminal requires Terminal MCP</h3>
                <p className={`text-xs leading-relaxed ${muted}`}>
                  Shell execution is disabled by default. Connect Terminal MCP in Connectors to unlock interactive command access.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenConnectors("browse")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium cursor-pointer ${accentBtn}`}
              >
                <Blocks className="h-3.5 w-3.5" />
                <span>Connect Terminal MCP</span>
              </button>
            </div>
          </div>
        );
      }
      return (
        <TerminalStageView
          dark={dark}
          entries={terminalEntries}
          onRunCommand={onRunTerminalCommand}
          onClear={onClearTerminal}
          onJumpToFile={(file) => {
            onSelectFile(file);
            onChangeTab("code");
            setMobilePane("code");
          }}
        />
      );
    }
    return (
      <EditableCodeStage
        dark={dark}
        files={files}
        activeFilePath={activeFilePath}
        onSelectFile={onSelectFile}
        onUpdateFile={onUpdateFile}
        onCreateFile={onCreateFile}
        onRevertFile={onRevertFile}
        onNotify={onNotify}
        showSidebarTree
        defaultDiffView={tab === "changes"}
        projects={projects}
        activeProject={activeProject}
        projectRootFolder={projectRootFolder}
        onSelectProject={onSelectProject}
        onCreateIsolatedProject={onCreateIsolatedProject}
      />
    );
  };

  return (
    <div className={`flex h-full min-h-0 w-full overflow-hidden ${pageBg}`}>
      {/* Desktop Left Navigation Rail */}
      <aside
        className={`hidden md:flex shrink-0 flex-col border-r transition-[width] duration-200 ${railBg} ${
          railCollapsed ? "w-14" : "w-[236px]"
        }`}
      >
        <div className={`flex h-12 shrink-0 items-center justify-between px-3 border-b ${border}`}>
          {!railCollapsed && (
            <button
              type="button"
              onClick={() => onChangeSurface("dashboard")}
              className="flex items-center gap-2 cursor-pointer"
            >
              <GyraMark size={20} />
              <span className="text-[15px] font-semibold tracking-tight">Gyra</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setRailCollapsed((v) => !v)}
            aria-label={railCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            className={`flex h-8 w-8 items-center justify-center rounded-lg cursor-pointer ${
              dark ? "text-zinc-400 hover:bg-white/6" : "text-zinc-600 hover:bg-black/5"
            }`}
          >
            {railCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        </div>

        <nav className="p-2 space-y-1">
          {(
            [
              ["dashboard", "Home", Home],
              ["projects", "Projects", FolderKanban],
              ["workspace", "Workspace", Code2],
            ] as const
          ).map(([id, label, Icon]) => {
            const active = surface === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onChangeSurface(id)}
                title={label}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium cursor-pointer transition-colors ${
                  active
                    ? dark
                      ? "bg-white/10 text-white"
                      : "bg-white text-[#141517] shadow-xs border border-[#E6E3DC]"
                    : dark
                      ? "text-zinc-400 hover:bg-white/5 hover:text-zinc-100"
                      : "text-[#57544E] hover:bg-black/4 hover:text-[#141517]"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                {!railCollapsed && <span>{label}</span>}
              </button>
            );
          })}
        </nav>

        {!railCollapsed && (
          <div className="flex-1 overflow-y-auto px-3 py-3 space-y-2">
            <div className={`text-[11px] font-medium px-1.5 ${muted}`}>Recent Workspaces</div>
            {projects.map((p) => {
              const selected = p.id === activeProject.id && surface === "workspace";
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    onSelectProject(p.id);
                    onChangeSurface("workspace");
                  }}
                  className={`flex w-full flex-col rounded-lg px-2.5 py-2 text-left cursor-pointer transition-colors ${
                    selected
                      ? dark
                        ? "bg-white/8 text-white"
                        : "bg-white/90 text-[#141517] border border-[#E6E3DC]"
                      : dark
                        ? "text-zinc-400 hover:bg-white/4 hover:text-zinc-200"
                        : "text-[#57544E] hover:bg-black/4 hover:text-[#141517]"
                  }`}
                >
                  <span className="truncate text-[12.5px] font-medium">{p.name}</span>
                  <span className={`mt-0.5 text-[11px] ${muted}`}>{p.updatedAt} · {p.fileCount} files</span>
                </button>
              );
            })}
          </div>
        )}

        <div className={`mt-auto border-t p-2 space-y-1 ${border}`}>
          <button
            type="button"
            onClick={() => onOpenConnectors("overview")}
            title="Connectors & MCP"
            className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs font-medium cursor-pointer ${
              dark ? "text-zinc-300 hover:bg-white/6" : "text-[#47453F] hover:bg-black/5"
            }`}
          >
            <span className="flex items-center gap-2">
              <Blocks className="h-4 w-4 shrink-0" />
              {!railCollapsed && <span>Connectors</span>}
            </span>
            {!railCollapsed && (
              <span className={`font-mono text-[10.5px] ${muted}`}>{connectedCount}</span>
            )}
          </button>

          <div className={`flex items-center ${railCollapsed ? "flex-col gap-1" : "justify-between"}`}>
            <button
              type="button"
              onClick={onOpenSettings}
              className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-medium cursor-pointer ${
                dark ? "text-zinc-300 hover:bg-white/6" : "text-[#47453F] hover:bg-black/5"
              }`}
            >
              <Settings className="h-4 w-4 shrink-0" />
              {!railCollapsed && <span>Settings</span>}
            </button>
            <button
              type="button"
              onClick={() => onChangeSettings({ theme: dark ? "light" : "dark" })}
              aria-label="Toggle Atelier light or dark theme"
              className={`flex h-8 w-8 items-center justify-center rounded-lg cursor-pointer ${
                dark ? "text-zinc-400 hover:bg-white/6" : "text-zinc-600 hover:bg-black/5"
              }`}
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileMenuOpen(false)} />
          <div className={`relative z-10 flex h-full w-72 flex-col border-r p-4 ${railBg}`}>
            <div className="flex items-center justify-between pb-4">
              <div className="flex items-center gap-2">
                <GyraMark size={20} />
                <span className="font-semibold">Gyra · Atelier</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation"
                className="flex h-10 w-10 items-center justify-center rounded-lg"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-1">
              {(
                [
                  ["dashboard", "Home", Home],
                  ["projects", "Projects", FolderKanban],
                  ["workspace", "Active Workspace", Code2],
                ] as const
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    onChangeSurface(id);
                    setMobileMenuOpen(false);
                  }}
                  className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 text-sm font-medium ${
                    surface === id ? "bg-[#1B587A] text-white" : ""
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{label}</span>
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenSettings();
                }}
                className="flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 text-sm font-medium"
              >
                <Settings className="h-4 w-4" />
                <span>Settings</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Breadcrumb Bar */}
        <header className={`flex h-12 shrink-0 items-center justify-between gap-3 border-b px-3 sm:px-5 ${border} ${dark ? "bg-[#111214]" : "bg-[#FAF9F7]"}`}>
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="flex md:hidden h-10 w-10 -ml-1 items-center justify-center rounded-lg"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-1.5 text-[13px]">
              <button
                type="button"
                onClick={() => onChangeSurface("dashboard")}
                className={`cursor-pointer hover:underline ${muted}`}
              >
                Gyra
              </button>
              <ChevronRight className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
              <span className="truncate font-medium">
                {surface === "dashboard"
                  ? "Home"
                  : surface === "projects"
                    ? "Projects"
                    : activeProject.name}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {surface === "workspace" && (
              <button
                type="button"
                onClick={() => onOpenShip("git")}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${cardBg} hover:border-[#1B587A]/60`}
              >
                <GitPullRequest className="h-3.5 w-3.5" />
                <span>Push & Ship</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onChangeSurface(surface === "workspace" ? "dashboard" : "workspace")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors whitespace-nowrap ${accentBtn}`}
            >
              <span>{surface === "workspace" ? "All Projects" : "Open Workspace"}</span>
            </button>
          </div>
        </header>

        {/* Surface 1: Editorial Dashboard */}
        {surface === "dashboard" && (
          <main className="flex-1 overflow-y-auto px-4 sm:px-8 py-8 sm:py-12">
            <div className="mx-auto max-w-3xl space-y-10">
              <div className="space-y-2.5 text-center sm:text-left">
                <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
                  What would you like to build or inspect today?
                </h1>
                <p className={`text-sm leading-relaxed max-w-xl ${muted}`}>
                  Give Gyra a clear outcome. Review plans before changes apply, watch live progress, and edit generated files directly.
                </p>
              </div>

              {/* Modern Sculpted Editorial Composer */}
              <ModernPromptComposer
                hero
                dark={dark}
                variant="atelier"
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
                  onChangeTab("crawler");
                  onChangeSurface("workspace");
                  setMobilePane("crawler");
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
                  setMobilePane("task");
                }}
                placeholder="Describe an app feature, diff suggestion, browser check, or file task… (type @ or /)"
                execMode={execMode}
                onChangeExecMode={setExecMode}
                onSubmit={submitFromComposer}
                ariaLabel="Atelier dashboard prompt"
                onNotify={onNotify}
              />

              {/* 4 Plain-Language Intent Starters */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {DASHBOARD_LAUNCHERS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onChangeTab(item.targetTab);
                      onSubmitPrompt(item.prompt, item.mode);
                      onChangeSurface("workspace");
                    }}
                    className={`group flex flex-col justify-between rounded-xl border p-4 text-left transition-colors cursor-pointer ${cardBg} hover:border-[#1B587A]/50`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13.5px] font-semibold">{item.title}</span>
                        <ArrowRight className={`h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 ${muted}`} />
                      </div>
                      <p className={`mt-1 text-xs leading-relaxed ${muted}`}>{item.subtitle}</p>
                    </div>
                  </button>
                ))}
              </div>

              {/* Recent Projects Strip */}
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold">Continue working</h2>
                  <button
                    type="button"
                    onClick={() => onChangeSurface("projects")}
                    className={`text-xs font-medium hover:underline cursor-pointer ${muted}`}
                  >
                    View all projects
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {projects.slice(0, 4).map((proj) => (
                    <button
                      key={proj.id}
                      type="button"
                      onClick={() => {
                        onSelectProject(proj.id);
                        onChangeSurface("workspace");
                      }}
                      className={`rounded-xl border p-4 text-left transition-colors cursor-pointer ${cardBg} hover:border-[#1B587A]/50`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium truncate">{proj.name}</span>
                        <span className={`font-mono text-[10.5px] ${muted}`}>{proj.updatedAt}</span>
                      </div>
                      <p className={`mt-1 text-xs line-clamp-2 ${muted}`}>{proj.summary}</p>
                      <div className={`mt-3 flex items-center gap-3 font-mono text-[10.5px] ${muted}`}>
                        <span>{proj.runtime}</span>
                        <span>·</span>
                        <span>{proj.fileCount} files</span>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            </div>
          </main>
        )}

        {/* Surface 2: Unified Projects Hub */}
        {surface === "projects" && (
          <main className="flex-1 overflow-y-auto px-4 sm:px-8 py-8">
            <div className="mx-auto max-w-4xl space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-xl font-semibold tracking-tight">Projects & Files</h1>
                  <p className={`text-xs mt-0.5 ${muted}`}>
                    One unified home for coding apps, browser research, and workspace documents.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onChangeSurface("workspace");
                    onNotify("Opened active workspace ready for a new task.");
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium cursor-pointer ${accentBtn}`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>New Project</span>
                </button>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto">
                {(["all", "coding", "research", "knowledge"] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setProjectFilter(cat)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium capitalize cursor-pointer ${
                      projectFilter === cat ? accentBtn + " border-transparent" : `${cardBg} ${muted}`
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className={`divide-y rounded-xl border ${cardBg} ${dark ? "divide-white/8" : "divide-[#E6E3DC]"}`}>
                {filteredProjects.map((p) => (
                  <div key={p.id} className="flex flex-wrap items-center justify-between gap-4 p-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold">{p.name}</span>
                        <span className={`font-mono text-[10.5px] uppercase ${muted}`}>{p.category}</span>
                      </div>
                      <p className={`mt-0.5 text-xs ${muted}`}>{p.summary}</p>
                      <div className={`mt-1.5 font-mono text-[11px] ${muted}`}>
                        Last run: {p.lastRunTitle} · {p.fileCount} files · {p.updatedAt}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectProject(p.id);
                        onChangeSurface("workspace");
                      }}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer ${cardBg} hover:border-[#1B587A]`}
                    >
                      Open
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </main>
        )}

        {/* Surface 3: Editorial 2-Pane Extendable Split Workspace (slides 0% -> 100%) */}
        {surface === "workspace" && (
          <div
            ref={workspaceRowRef}
            style={
              {
                "--atelier-agent-w": agentPct === 100 ? "calc(100% - 10px)" : `${agentPct}%`,
              } as React.CSSProperties
            }
            className="flex min-h-0 flex-1 flex-col md:flex-row overflow-hidden"
          >
            {/* Left Narrative & Timeline Column (resizable desktop, Task tab on mobile) */}
            <section
              className={`${
                mobilePane === "task" ? "flex" : "hidden"
              } flex-1 md:flex md:flex-none md:w-[var(--atelier-agent-w)] shrink-0 min-h-0 flex-col overflow-hidden`}
            >
              <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-5 space-y-6">
                {runs.map((run) => (
                  <article key={run.id} className="space-y-4">
                    {/* Sculpted User Prompt Bubble */}
                    <UserMessageBubble
                      prompt={run.prompt}
                      startedAt={run.startedAt}
                      mode={run.mode}
                      projectFolder={projectRootFolder}
                      dark={dark}
                      variant="atelier"
                      onEditResubmit={submitFromComposer}
                      onClickFileMention={(fileToken) => {
                        const match = Object.keys(files).find(
                          (p) => p === fileToken || p.endsWith(`/${fileToken}`),
                        );
                        if (match) {
                          onSelectFile(match);
                          onChangeTab("code");
                          setMobilePane("code");
                        } else {
                          onNotify(`${fileToken} is outside isolated folder ${projectRootFolder}/`);
                        }
                      }}
                    />

                    {/* GenUI Analyzing Flow + Diff Suggestions */}
                    <GenUiAnalyzingFlow
                      key={run.id}
                      run={run}
                      files={files}
                      dark={dark}
                      variant="atelier"
                      appliedDiffIds={appliedDiffIds}
                      onApplyDiffSuggestion={onApplyDiffSuggestion}
                      onRevertDiffSuggestion={onRevertDiffSuggestion}
                      onApplyAllDiffSuggestions={onApplyAllDiffSuggestions}
                      onRevertAllDiffSuggestions={onRevertAllDiffSuggestions}
                      onOpenFile={(path) => {
                        onSelectFile(path);
                        onChangeTab("code");
                        setMobilePane("code");
                      }}
                      onOpenDiff={(path) => {
                        if (path) onSelectFile(path);
                        onChangeTab("changes");
                        setMobilePane("code");
                      }}
                      onOpenBrowser={(url) => {
                        onNavigateBrowser(url);
                        onChangeTab("browser");
                        setMobilePane("browser");
                      }}
                      onOpenTab={(tab) => {
                        if (tab === "terminal" && !terminalMcpConnected) {
                          onOpenConnectors("browse");
                          onNotify("Connect Terminal MCP to unlock the live shell");
                          return;
                        }
                        onChangeTab(tab);
                        if (tab === "preview") setMobilePane("preview");
                        else if (tab === "browser") setMobilePane("browser");
                        else if (tab === "crawler") setMobilePane("crawler");
                        else setMobilePane("code");
                      }}
                      onApprovePlan={onApprovePlan}
                      onStopRun={onStopRun}
                      checkpoints={checkpoints}
                      activeCheckpointId={activeCheckpointId}
                      onRestoreCheckpoint={onRestoreCheckpoint}
                    />
                  </article>
                ))}
              </div>

              {/* Modern Sculpted Prompt Composer */}
              <div className={`shrink-0 border-t p-3 ${border}`}>
                <ModernPromptComposer
                  dark={dark}
                  variant="atelier"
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
                    onChangeTab("crawler");
                    setMobilePane("crawler");
                  }}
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
                  placeholder={`Ask Gyra about ${activeProject.name}… (@ file, / action)`}
                  execMode={execMode}
                  onChangeExecMode={setExecMode}
                  onSubmit={submitFromComposer}
                  isRunning={activeRun?.status === "running"}
                  onStop={activeRun ? () => onStopRun(activeRun.id) : undefined}
                  ariaLabel="Prompt Gyra"
                  onNotify={onNotify}
                />
              </div>
            </section>

            {/* Extendable full-edge split divider */}
            <ResizableSplitDivider
              orientation="vertical"
              dark={dark}
              ariaLabel="Resize narrative and workbench split"
              collapsedEdge={agentPct === 0 ? "start" : agentPct === 100 ? "end" : null}
              onDelta={(dx) => {
                const total = workspaceRowRef.current?.clientWidth || 1200;
                setAgentPct((prev) => {
                  const nextPx = (prev / 100) * total + dx;
                  const snappedPx = clampEdgeSplit(nextPx, total, 28);
                  return Math.round((snappedPx / total) * 1000) / 10;
                });
              }}
              onReset={() => setAgentPct(40)}
              className="hidden md:block"
            />

            {/* Right Dockable Artifact Stage */}
            <section
              className={`${
                mobilePane !== "task" ? "flex" : "hidden"
              } md:flex min-w-0 flex-1 min-h-0 flex-col overflow-hidden`}
            >
              {/* Desktop Stage Tab Bar */}
              <div className={`hidden md:flex h-10 shrink-0 items-center justify-between border-b px-3 ${border} ${dark ? "bg-[#15171B]" : "bg-[#F3F1EC]/70"}`}>
                <div className="flex items-center gap-1">
                  {stageTabs.map(({ id, label, Icon, badge }) => {
                    const active = activeTab === id || (id === "code" && activeTab === "files");
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => onChangeTab(id)}
                        className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer transition-colors ${
                          active
                            ? dark
                              ? "bg-white/10 text-white"
                              : "bg-white text-[#141517] shadow-xs border border-[#E6E3DC]"
                            : `${muted} hover:text-current`
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        <span>{label}</span>
                        {badge ? (
                          <span className="font-mono text-[10px] text-amber-500 tabular-nums">({badge})</span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
                <span className={`font-mono text-[10.5px] ${muted}`}>
                  {activeRun?.status === "running" ? "Live updating" : "Artifact Stage"}
                </span>
              </div>

              <div className="min-h-0 flex-1">
                {/* Mobile renders exact chosen mobilePane; Desktop renders activeTab */}
                <div className="hidden md:block h-full">{renderStageContent(activeTab)}</div>
                <div className="block md:hidden h-full">
                  {renderStageContent(
                    mobilePane === "browser"
                      ? "browser"
                      : mobilePane === "crawler"
                        ? "crawler"
                        : mobilePane === "code"
                          ? "code"
                          : "preview",
                  )}
                </div>
              </div>
            </section>

            {/* Mobile Bottom Navigation Bar (44px+ touch targets) */}
            <nav
              aria-label="Mobile workspace tabs"
              className={`grid grid-cols-4 border-t md:hidden shrink-0 ${border} ${
                dark ? "bg-[#15171B]" : "bg-white"
              }`}
            >
              {(
                [
                  ["task", "Task", Home],
                  ["preview", "Preview", Eye],
                  ["code", "Code", Code2],
                  ["browser", "Browser", Globe],
                ] as const
              ).map(([id, label, Icon]) => {
                const active = mobilePane === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setMobilePane(id);
                      if (id !== "task") onChangeTab(id);
                    }}
                    className={`flex min-h-[52px] flex-col items-center justify-center gap-1 text-[10.5px] font-medium ${
                      active
                        ? dark
                          ? "text-[#63A8CC]"
                          : "text-[#1B587A]"
                        : muted
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        )}
      </div>
    </div>
  );
}
