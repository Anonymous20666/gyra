"use client";

import { useRef, useState } from "react";
import {
  ArrowRight,
  Blocks,
  Bug,
  Code2,
  Eye,
  FileDiff,
  FolderKanban,
  GitPullRequest,
  Globe,
  Home,
  Monitor,
  Moon,
  Radio,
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
  isTerminalMcpConnected,
  type ExecutionMode,
  type StageTab,
} from "../data/prototypeEngine";
import type { DirectionSharedProps } from "./directionTypes";

/**
 * Direction 3 — CONDUCTOR (Autonomous Mission Control)
 * Run-centric operating environment: Mission Launchpad + Numbered Checklist Timeline + Synchronized "Gyra Computer" Live Lens + Milestone Scrubber.
 */
export function ConductorDirection(props: DirectionSharedProps) {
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
    activeRunId,
    onSelectRun,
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

  const [execMode, setExecMode] = useState<ExecutionMode>("plan");
  const [scrubStepIndex, setScrubStepIndex] = useState<number | null>(null);
  const [mobileLensOpen, setMobileLensOpen] = useState(false);
  const [capabilities, setCapabilities] = useState({
    sandbox: true,
    browser: true,
    files: true,
  });
  const [streamPct, setStreamPct] = useState(44);
  const workspaceRowRef = useRef<HTMLDivElement | null>(null);

  const dark = settings.theme === "dark";
  const activeRun = runs.find((r) => r.id === activeRunId) ?? runs[0];
  const activeStep =
    scrubStepIndex !== null && activeRun?.steps[scrubStepIndex]
      ? activeRun.steps[scrubStepIndex]
      : activeRun?.steps.find((s) => s.status === "running") ??
        activeRun?.steps[activeRun.steps.length - 1];

  const effectiveTab: StageTab =
    scrubStepIndex !== null && activeStep ? activeStep.targetTab : activeTab;

  const bgPage = dark ? "bg-[#0A0E16] text-[#F8FAFC]" : "bg-[#F4F6F9] text-[#0C0E12]";
  const bgSheet = dark ? "bg-[#121927] border-[#253248]" : "bg-white border-slate-200";
  const border = dark ? "border-[#253248]" : "border-slate-200";
  const muted = dark ? "text-[#B0B8C9]" : "text-[#424956]";
  const accentBtn = dark
    ? "bg-[#38BDF8] text-[#06111B] hover:bg-[#56C9FA]"
    : "bg-[#0C5A9E] text-white hover:bg-[#094880]";

  const submitFromComposer = (prompt: string, mode: ExecutionMode) => {
    setScrubStepIndex(null);
    onSubmitPrompt(prompt, mode);
    if (surface !== "workspace") onChangeSurface("workspace");
  };

  const terminalMcpConnected = isTerminalMcpConnected(connectors);

  const lensTabs: Array<{ id: StageTab; label: string; Icon: typeof Eye }> = [
    { id: "preview", label: "Preview", Icon: Eye },
    { id: "browser", label: "Browser", Icon: Globe },
    { id: "crawler", label: "Crawler", Icon: Bug },
    { id: "code", label: "Code", Icon: Code2 },
    { id: "changes", label: "Diff", Icon: FileDiff },
    ...(terminalMcpConnected
      ? [{ id: "terminal" as StageTab, label: "Terminal", Icon: Terminal }]
      : []),
  ];

  const renderLens = () => {
    if (effectiveTab === "preview") {
      return <InteractivePreviewApp dark={dark} accentClass="bg-[#0F6CBD]" onNotify={onNotify} />;
    }
    if (effectiveTab === "crawler") {
      return (
        <WebCrawlerStageView
          dark={dark}
          onSaveCrawledFile={(path, content) => {
            onSaveCrawledFile(path, content);
            setScrubStepIndex(null);
          }}
          onSendContextToAgent={(prompt) => {
            setScrubStepIndex(null);
            onSubmitPrompt(prompt, "build");
            setMobileLensOpen(false);
          }}
          onNotify={onNotify}
        />
      );
    }
    if (effectiveTab === "browser") {
      return (
        <BrowserStageView
          dark={dark}
          activeUrl={activeStep?.targetUrl ?? browserUrl}
          onNavigate={onNavigateBrowser}
          onSendErrorToAgent={(msg) => {
            onSubmitPrompt(msg, "build");
            setMobileLensOpen(false);
          }}
          onNotify={onNotify}
        />
      );
    }
    if (effectiveTab === "terminal") {
      if (!terminalMcpConnected) {
        return (
          <div className="flex h-full items-center justify-center p-6">
            <div className={`max-w-sm rounded-2xl border p-6 text-center space-y-3 ${bgSheet}`}>
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-500">
                <Terminal className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-semibold">Terminal requires Terminal MCP</h3>
                <p className={`text-xs leading-relaxed ${muted}`}>
                  Terminal execution stays locked until you connect Terminal MCP in Connectors.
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
            setScrubStepIndex(null);
            onChangeTab("code");
          }}
        />
      );
    }
    return (
      <EditableCodeStage
        dark={dark}
        files={files}
        activeFilePath={activeStep?.targetFile ?? activeFilePath}
        onSelectFile={onSelectFile}
        onUpdateFile={onUpdateFile}
        onCreateFile={onCreateFile}
        onRevertFile={onRevertFile}
        onNotify={onNotify}
        showSidebarTree
        defaultDiffView={effectiveTab === "changes"}
        projects={projects}
        activeProject={activeProject}
        projectRootFolder={projectRootFolder}
        onSelectProject={onSelectProject}
        onCreateIsolatedProject={onCreateIsolatedProject}
      />
    );
  };

  return (
    <div className={`flex h-full min-h-0 w-full flex-col overflow-hidden ${bgPage}`}>
      {/* Unified Top Mission Navigation Bar */}
      <header className={`flex h-12 shrink-0 items-center justify-between gap-3 border-b px-3 sm:px-5 ${bgSheet}`}>
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={() => onChangeSurface("dashboard")}
            className="flex items-center gap-2 shrink-0 cursor-pointer"
          >
            <GyraMark size={20} />
            <span className="font-semibold tracking-tight text-sm">Gyra</span>
          </button>

          <nav className="flex items-center gap-1">
            {(
              [
                ["dashboard", "Launchpad", Home],
                ["projects", "Projects", FolderKanban],
                ["workspace", "Live Run", Monitor],
              ] as const
            ).map(([id, label, Icon]) => {
              const active = surface === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onChangeSurface(id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                    active
                      ? dark
                        ? "bg-[#1C2638] text-[#38BDF8]"
                        : "bg-slate-100 text-[#0F6CBD]"
                      : `${muted} hover:text-current`
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {surface === "workspace" && (
            <button
              type="button"
              onClick={() => onOpenShip("git")}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer transition-colors ${border} hover:border-[#0F6CBD]/60`}
            >
              <GitPullRequest className="h-3.5 w-3.5 text-[#0F6CBD] dark:text-[#38BDF8]" />
              <span className="hidden sm:inline">Push & Ship</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenConnectors("overview")}
            title="Connectors & MCP"
            aria-label="Open Connectors"
            className={`flex h-8 w-8 items-center justify-center rounded-lg cursor-pointer ${muted} hover:text-current`}
          >
            <Blocks className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onChangeSettings({ theme: dark ? "light" : "dark" })}
            aria-label="Toggle Conductor theme"
            className={`flex h-8 w-8 items-center justify-center rounded-lg cursor-pointer ${muted} hover:text-current`}
          >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Open Settings"
            className={`flex h-8 w-8 items-center justify-center rounded-lg cursor-pointer ${muted} hover:text-current`}
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Surface 1: Mission Launchpad */}
      {surface === "dashboard" && (
        <main className="flex-1 overflow-y-auto px-4 sm:px-8 py-8">
          <div className="mx-auto max-w-4xl space-y-8">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-[#0F6CBD] dark:text-[#38BDF8]">
                <Radio className="h-3.5 w-3.5" />
                <span>Autonomous Mission Environment</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
                Delegate a goal. Watch Gyra execute transparently.
              </h1>
            </div>

            {/* Mission Composer with Capability Switches */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ["sandbox", "Code Sandbox"],
                    ["browser", "Cloud Browser"],
                    ["files", "File Workspace"],
                  ] as const
                ).map(([key, label]) => {
                  const on = capabilities[key];
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setCapabilities((prev) => ({ ...prev, [key]: !prev[key] }))}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
                        on
                          ? dark
                            ? "border-[#38BDF8]/40 bg-[#38BDF8]/12 text-[#38BDF8]"
                            : "border-[#0F6CBD]/30 bg-[#0F6CBD]/8 text-[#0F6CBD]"
                          : `${border} ${muted}`
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              <ModernPromptComposer
                hero
                dark={dark}
                variant="conductor"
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
                  setScrubStepIndex(null);
                  onChangeTab("crawler");
                  onChangeSurface("workspace");
                  setMobileLensOpen(true);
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
                }}
                placeholder="Assign a multi-step engineering, diff review, or browser mission… (@ or /)"
                execMode={execMode}
                onChangeExecMode={setExecMode}
                onSubmit={submitFromComposer}
                ariaLabel="Conductor launchpad prompt"
                onNotify={onNotify}
              />
            </div>

            {/* Active & Recent Missions Board */}
            <section className="space-y-3">
              <h2 className="text-sm font-semibold">Active & Recent Missions</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {projects.map((p, idx) => {
                  const pct = p.status === "completed" ? 100 : p.status === "active" ? 80 : 40;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        onSelectProject(p.id);
                        onChangeSurface("workspace");
                      }}
                      className={`rounded-xl border p-4 text-left space-y-3 cursor-pointer transition-colors ${bgSheet} hover:border-[#0F6CBD]/60`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-semibold">{p.name}</div>
                          <div className={`text-xs mt-0.5 ${muted}`}>{p.lastRunTitle}</div>
                        </div>
                        <span
                          className={`font-mono text-[10px] uppercase shrink-0 ${
                            p.status === "active"
                              ? "text-[#0F6CBD] dark:text-[#38BDF8]"
                              : p.status === "completed"
                                ? "text-emerald-500"
                                : muted
                          }`}
                        >
                          {p.status}
                        </span>
                      </div>
                      <div className="space-y-1">
                        <div className="flex justify-between font-mono text-[10.5px] tabular-nums">
                          <span className={muted}>{p.runtime}</span>
                          <span>{idx === 0 ? `${runs[0]?.steps.length ?? 5}/${runs[0]?.steps.length ?? 5} steps` : `${pct}%`}</span>
                        </div>
                        <div className={`h-1.5 w-full overflow-hidden rounded-full ${dark ? "bg-slate-800" : "bg-slate-100"}`}>
                          <div
                            className="h-full rounded-full bg-[#0F6CBD] dark:bg-[#38BDF8]"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Quick Mission Templates */}
            <section className="space-y-2.5">
              <h2 className="text-sm font-semibold">Starter Missions</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {DASHBOARD_LAUNCHERS.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => {
                      onChangeTab(l.targetTab);
                      onSubmitPrompt(l.prompt, l.mode);
                      onChangeSurface("workspace");
                    }}
                    className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 text-left cursor-pointer ${bgSheet} hover:border-[#0F6CBD]/50`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold">{l.title}</div>
                      <div className={`text-[11px] truncate ${muted}`}>{l.subtitle}</div>
                    </div>
                    <ArrowRight className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
                  </button>
                ))}
              </div>
            </section>
          </div>
        </main>
      )}

      {/* Surface 2: Projects Overview */}
      {surface === "projects" && (
        <main className="flex-1 overflow-y-auto px-4 sm:px-8 py-8">
          <div className="mx-auto max-w-4xl space-y-5">
            <h1 className="text-xl font-semibold">All Mission Workspaces</h1>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {projects.map((p) => (
                <div key={p.id} className={`rounded-xl border p-4 flex flex-col justify-between gap-4 ${bgSheet}`}>
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold">{p.name}</span>
                      <span className={`font-mono text-[10.5px] ${muted}`}>{p.updatedAt}</span>
                    </div>
                    <p className={`mt-1 text-xs ${muted}`}>{p.summary}</p>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className={`font-mono text-[11px] ${muted}`}>{p.fileCount} files · {p.runtime}</span>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectProject(p.id);
                        onChangeSurface("workspace");
                      }}
                      className={`rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${accentBtn}`}
                    >
                      Resume Mission
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </main>
      )}

      {/* Surface 3: Extendable Full-Edge Split Mission Timeline + Gyra Computer Live Lens */}
      {surface === "workspace" && activeRun && (
        <div
          ref={workspaceRowRef}
          style={
            {
              "--conductor-stream-w": streamPct === 100 ? "calc(100% - 10px)" : `${streamPct}%`,
            } as React.CSSProperties
          }
          className="relative flex min-h-0 flex-1 flex-col md:flex-row overflow-hidden"
        >
          {/* Left: Structured Mission Checklist & Run Stream (resizable 0% -> 100%) */}
          <section className="flex min-h-0 flex-1 md:flex-none md:w-[var(--conductor-stream-w)] shrink-0 flex-col overflow-hidden">
            {/* Run Switcher Strip */}
            <div className={`flex items-center gap-1.5 overflow-x-auto border-b px-3 py-2 shrink-0 ${bgSheet}`}>
              {runs.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    onSelectRun(r.id);
                    setScrubStepIndex(null);
                  }}
                  title={r.title}
                  className={`shrink-0 max-w-[220px] truncate rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                    r.id === activeRun.id
                      ? accentBtn
                      : `${muted} hover:text-current`
                  }`}
                >
                  {r.title}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {/* Sculpted Mission Prompt Bubble */}
              <UserMessageBubble
                prompt={activeRun.prompt}
                startedAt={activeRun.startedAt}
                mode={activeRun.mode}
                projectFolder={projectRootFolder}
                dark={dark}
                variant="conductor"
                onEditResubmit={submitFromComposer}
                onClickFileMention={(fileToken) => {
                  const match = Object.keys(files).find(
                    (p) => p === fileToken || p.endsWith(`/${fileToken}`),
                  );
                  if (match) {
                    setScrubStepIndex(null);
                    onSelectFile(match);
                    onChangeTab("code");
                  } else {
                    onNotify(`${fileToken} is outside isolated folder ${projectRootFolder}/`);
                  }
                }}
              />

              {/* GenUI Analyzing Flow + Diff Suggestions + Milestone Navigation */}
              <GenUiAnalyzingFlow
                key={activeRun.id}
                run={activeRun}
                files={files}
                dark={dark}
                variant="conductor"
                appliedDiffIds={appliedDiffIds}
                onApplyDiffSuggestion={onApplyDiffSuggestion}
                onRevertDiffSuggestion={onRevertDiffSuggestion}
                onApplyAllDiffSuggestions={onApplyAllDiffSuggestions}
                onRevertAllDiffSuggestions={onRevertAllDiffSuggestions}
                selectedStepIndex={scrubStepIndex}
                onSelectStepIndex={setScrubStepIndex}
                onOpenFile={(path) => {
                  setScrubStepIndex(null);
                  onSelectFile(path);
                  onChangeTab("code");
                }}
                onOpenDiff={(path) => {
                  setScrubStepIndex(null);
                  if (path) onSelectFile(path);
                  onChangeTab("changes");
                }}
                onOpenBrowser={(url) => {
                  setScrubStepIndex(null);
                  onNavigateBrowser(url);
                  onChangeTab("browser");
                }}
                onOpenTab={(tab) => {
                  if (tab === "terminal" && !terminalMcpConnected) {
                    onOpenConnectors("browse");
                    onNotify("Connect Terminal MCP to unlock the live terminal");
                    return;
                  }
                  onChangeTab(tab);
                }}
                onApprovePlan={onApprovePlan}
                onStopRun={onStopRun}
                checkpoints={checkpoints}
                activeCheckpointId={activeCheckpointId}
                onRestoreCheckpoint={onRestoreCheckpoint}
              />
            </div>

            {/* Mobile Docked Live Computer Lens Trigger (cleanly above composer, never overlapping) */}
            <div className={`shrink-0 border-t px-3 pt-2 md:hidden ${bgSheet}`}>
              <button
                type="button"
                onClick={() => setMobileLensOpen(true)}
                className={`flex min-h-[42px] w-full items-center justify-between rounded-xl border px-3 py-1.5 ${border}`}
              >
                <span className="flex items-center gap-2 text-xs font-semibold">
                  <Monitor className="h-4 w-4 text-[#0F6CBD] dark:text-[#38BDF8]" />
                  <span>Gyra Computer · {effectiveTab.toUpperCase()}</span>
                </span>
                <span className="font-mono text-[11px] text-[#0F6CBD] dark:text-[#38BDF8]">
                  Expand ↑
                </span>
              </button>
            </div>

            {/* Bottom Modern Sculpted Follow-Up Composer */}
            <div className={`shrink-0 border-t p-3 ${bgSheet}`}>
              <ModernPromptComposer
                dark={dark}
                variant="conductor"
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
                  setScrubStepIndex(null);
                  onChangeTab("crawler");
                  setMobileLensOpen(true);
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
                placeholder="Steer this mission or start a new run… (@ or /)"
                execMode={execMode}
                onChangeExecMode={setExecMode}
                onSubmit={submitFromComposer}
                isRunning={activeRun.status === "running"}
                onStop={() => onStopRun(activeRun.id)}
                ariaLabel="Conductor mission prompt"
                onNotify={onNotify}
              />
            </div>
          </section>

          {/* Extendable full-edge split divider */}
          <ResizableSplitDivider
            orientation="vertical"
            dark={dark}
            ariaLabel="Resize mission timeline and live lens split"
            collapsedEdge={streamPct === 0 ? "start" : streamPct === 100 ? "end" : null}
            onDelta={(dx) => {
              const total = workspaceRowRef.current?.clientWidth || 1200;
              setStreamPct((prev) => {
                const nextPx = (prev / 100) * total + dx;
                const snappedPx = clampEdgeSplit(nextPx, total, 28);
                return Math.round((snappedPx / total) * 1000) / 10;
              });
            }}
            onReset={() => setStreamPct(44)}
            className="hidden md:block"
          />

          {/* Right: Synchronized "Gyra Computer" Live Lens */}
          <section className="hidden md:flex min-w-0 flex-1 min-h-0 flex-col overflow-hidden">
            <div className={`flex h-10 shrink-0 items-center justify-between gap-2 border-b px-3 ${bgSheet}`}>
              <div className="flex items-center gap-1">
                {lensTabs.map(({ id, label, Icon }) => {
                  const active = effectiveTab === id || (id === "code" && effectiveTab === "files");
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setScrubStepIndex(null);
                        onChangeTab(id);
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer transition-colors ${
                        active ? accentBtn : `${muted} hover:text-current`
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => onChangeSettings({ liveFollowAgent: !settings.liveFollowAgent })}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-[10.5px] cursor-pointer ${
                  settings.liveFollowAgent
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-500"
                    : `${border} ${muted}`
                }`}
              >
                <Radio className="h-3 w-3" />
                <span>{settings.liveFollowAgent ? "Live Follow" : "Pinned"}</span>
              </button>
            </div>

            <div className="min-h-0 flex-1">{renderLens()}</div>

            {/* Milestone Timeline Scrubber */}
            <div className={`flex h-11 shrink-0 items-center gap-3 border-t px-4 ${bgSheet}`}>
              <span className={`font-mono text-[10.5px] uppercase shrink-0 ${muted}`}>
                {scrubStepIndex !== null ? `Milestone ${scrubStepIndex + 1}/${activeRun.steps.length}` : "Live State"}
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(0, activeRun.steps.length - 1)}
                value={scrubStepIndex ?? activeRun.steps.length - 1}
                onChange={(e) => {
                  const idx = Number(e.target.value);
                  setScrubStepIndex(idx);
                  const st = activeRun.steps[idx];
                  if (st?.targetFile) onSelectFile(st.targetFile);
                  if (st?.targetUrl) onNavigateBrowser(st.targetUrl);
                }}
                aria-label="Scrub mission timeline"
                className="flex-1 accent-[#0F6CBD] cursor-pointer"
              />
              {scrubStepIndex !== null && (
                <button
                  type="button"
                  onClick={() => setScrubStepIndex(null)}
                  className="font-mono text-[10.5px] text-[#0F6CBD] dark:text-[#38BDF8] hover:underline cursor-pointer shrink-0"
                >
                  Back to Live
                </button>
              )}
            </div>
          </section>


          {/* Mobile Full-Screen Lens Modal */}
          {mobileLensOpen && (
            <div className={`fixed inset-0 z-40 flex flex-col md:hidden ${bgPage}`}>
              <div className={`flex h-12 shrink-0 items-center justify-between border-b px-3 ${bgSheet}`}>
                <div className="flex items-center gap-1 overflow-x-auto">
                  {lensTabs.map(({ id, label }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setScrubStepIndex(null);
                        onChangeTab(id);
                      }}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                        effectiveTab === id ? accentBtn : muted
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setMobileLensOpen(false)}
                  aria-label="Close live lens"
                  className="flex h-10 w-10 items-center justify-center rounded-lg"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="min-h-0 flex-1">{renderLens()}</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
