"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Bug,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  Eye,
  FileDiff,
  FileText,
  FolderKanban,
  FolderLock,
  FolderPlus,
  GitPullRequest,
  Globe,
  MessageSquareText,
  MoreVertical,
  RotateCw,
  Search,
  Sparkles,
  Terminal,
  X,
} from "lucide-react";
import { FileTypeIcon } from "./BrandFileIcons";
import { GyraSelect } from "./GyraSelect";
import {
  getChangedFiles,
  type AgentRun,
  type IsolatedProjectTemplate,
  type PrototypeProject,
  type SandboxNamespaceOverview,
  type StageTab,
  type TerminalEntry,
  type WorkspaceFile,
} from "../data/prototypeEngine";

export type HubSectionId =
  | "subagents"
  | "background_tasks"
  | "artifacts"
  | "modified_files"
  | "projects"
  | "skills";

export type PaletteScope = "commands" | "files" | "conversations" | "projects";

interface ObsidianWorkspaceHubProps {
  dark: boolean;
  files: Record<string, WorkspaceFile>;
  projects: PrototypeProject[];
  activeProject: PrototypeProject;
  projectRootFolder: string;
  runs: AgentRun[];
  terminalEntries: TerminalEntry[];
  terminalMcpConnected: boolean;
  onSelectFile: (path: string) => void;
  onOpenFolder: (folderPath: string) => void;
  onSelectProject: (projectId: string) => void;
  onCreateIsolatedProject: (name: string, template: IsolatedProjectTemplate) => void;
  onOpenTab: (tab: StageTab) => void;
  onOpenTerminal: () => void;
  onOpenConnectors: () => void;
  onOpenPalette: (initialScope?: PaletteScope) => void;
  onOpenShip: () => void;
  onNotify: (msg: string) => void;
  sandboxOverview?: SandboxNamespaceOverview | null;
  onRestartSandbox?: () => void;
  onOpenConversationFolder?: () => void;
}

const SECTION_META: Array<{ id: HubSectionId; label: string }> = [
  { id: "subagents", label: "Subagents" },
  { id: "background_tasks", label: "Background Tasks" },
  { id: "artifacts", label: "Artifacts" },
  { id: "modified_files", label: "Modified Files" },
  { id: "projects", label: "Isolated Projects" },
  { id: "skills", label: "Skills Used" },
];

/**
 * Ultra-clean Obsidian Workspace Hub modeled after modern distraction-free agent workspaces:
 * inline search trigger + Customize Sections popover + Review / Open File / Terminal +
 * Artifacts, Subagents, Background Tasks, and Modified Files directly on the matte obsidian canvas.
 */
export function ObsidianWorkspaceHub({
  dark,
  files,
  projects,
  activeProject,
  runs,
  terminalEntries,
  terminalMcpConnected,
  onSelectFile,
  onOpenFolder,
  onSelectProject,
  onCreateIsolatedProject,
  onOpenTab,
  onOpenTerminal,
  onOpenConnectors,
  onOpenPalette,
  onNotify,
  sandboxOverview,
  onRestartSandbox,
  onOpenConversationFolder,
}: ObsidianWorkspaceHubProps) {
  const [visibleSections, setVisibleSections] = useState<Record<HubSectionId, boolean>>({
    subagents: true,
    background_tasks: true,
    artifacts: true,
    modified_files: true,
    projects: false,
    skills: false,
  });
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [showAllArtifacts, setShowAllArtifacts] = useState(false);
  const [showAllSubagents, setShowAllSubagents] = useState(false);
  const [showAllTasks, setShowAllTasks] = useState(false);
  const [creatingProject, setCreatingProject] = useState(false);
  const [newProjectName, setNewProjectName] = useState("");
  const [newProjectTemplate, setNewProjectTemplate] = useState<IsolatedProjectTemplate>("web_app");

  const customizeRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (customizeRef.current && !customizeRef.current.contains(e.target as Node)) {
        setCustomizeOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, []);

  const changedFiles = useMemo(() => getChangedFiles(files), [files]);

  const backgroundTasks = useMemo(() => {
    return terminalEntries
      .filter((t) => t.kind === "cmd")
      .map((t, i) => ({
        id: `task-live-${i}`,
        label: t.text.replace(/^\$\s*/, ""),
      }));
  }, [terminalEntries]);

  const workspaceArtifacts = useMemo(() => {
    const items: Array<{
      id: string;
      title: string;
      kind: "doc" | "book";
      targetFile?: string;
      targetTab: StageTab;
    }> = [];
    for (const file of Object.values(files)) {
      if (file.path.endsWith(".md") || file.path.endsWith(".json")) {
        items.push({
          id: `art-file-${file.path}`,
          title: file.path,
          kind: file.path.endsWith(".md") ? "book" : "doc",
          targetFile: file.path,
          targetTab: "code",
        });
      }
    }
    if (sandboxOverview?.conversationFolder) {
      for (const cf of sandboxOverview.conversationFolder.files.slice(0, 3)) {
        items.push({
          id: `art-conv-${cf.relativePath}`,
          title: `${sandboxOverview.conversationFolder.folderSlug}/${cf.name}`,
          kind: "doc",
          targetTab: "code",
        });
      }
    }
    return items;
  }, [files, sandboxOverview]);

  const activeSubagents = useMemo(() => {
    return runs
      .flatMap((r) => r.steps)
      .slice(0, 8)
      .map((step) => ({
        id: step.id,
        name: step.title,
        status: step.status,
        targetTab: step.targetTab,
      }));
  }, [runs]);

  const primaryText = dark ? "text-[#F4F4F6]" : "text-[#0C0E12]";
  const muted = dark ? "text-[#8B8F9A]" : "text-[#4D5462]";
  const rowHover = dark ? "hover:bg-white/[0.05]" : "hover:bg-black/[0.04]";
  const searchSurface = dark
    ? "bg-[#131316] border-white/[0.09] text-[#A0A5B1] hover:border-white/[0.18]"
    : "bg-white border-zinc-200 text-zinc-500 hover:border-zinc-300";
  const menuSurface = dark
    ? "bg-[#17171B] border-white/[0.11] text-[#F4F4F6] shadow-[0_20px_50px_rgba(0,0,0,0.85)]"
    : "bg-white border-zinc-200 text-zinc-900 shadow-xl";

  const visibleArtifacts = showAllArtifacts ? workspaceArtifacts : workspaceArtifacts.slice(0, 4);
  const visibleSubagents = showAllSubagents ? activeSubagents : activeSubagents.slice(0, 4);
  const visibleTasks = showAllTasks ? backgroundTasks : backgroundTasks.slice(0, 4);

  return (
    <div className={`h-full overflow-y-auto px-5 py-6 sm:px-10 sm:py-8 ${primaryText}`}>
      <div className="mx-auto max-w-[640px] space-y-6">
        {/* Top Inline Search Trigger + Customize Sections ⋮ */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenPalette("files")}
            className={`flex h-10 flex-1 items-center gap-2.5 rounded-full border px-4 text-left text-[13px] cursor-pointer transition-colors ${searchSurface}`}
          >
            <Search className="h-4 w-4 shrink-0 opacity-75" />
            <span className="truncate">Search tabs, files and more</span>
            <kbd className="ml-auto hidden sm:inline font-mono text-[10.5px] opacity-60">⌘K</kbd>
          </button>

          <div ref={customizeRef} className="relative">
            <button
              type="button"
              onClick={() => setCustomizeOpen((v) => !v)}
              aria-label="Customize workspace sections"
              title="Customize Sections"
              className={`flex h-9 w-9 items-center justify-center rounded-full cursor-pointer transition-colors ${muted} hover:text-current ${rowHover}`}
            >
              <MoreVertical className="h-4 w-4" />
            </button>

            {customizeOpen && (
              <div
                role="menu"
                aria-label="Customize Sections"
                className={`absolute right-0 top-[calc(100%+6px)] z-40 w-52 overflow-hidden rounded-xl border py-1.5 ${menuSurface}`}
              >
                <div className={`px-3 py-1.5 text-[11px] font-medium ${muted}`}>
                  Customize Sections
                </div>
                {SECTION_META.map((sec) => {
                  const checked = visibleSections[sec.id];
                  return (
                    <button
                      key={sec.id}
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={checked}
                      onClick={() =>
                        setVisibleSections((prev) => ({
                          ...prev,
                          [sec.id]: !prev[sec.id],
                        }))
                      }
                      className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-[12.5px] cursor-pointer transition-colors ${rowHover}`}
                    >
                      <span className={checked ? primaryText : muted}>{sec.label}</span>
                      {checked && <Check className="h-3.5 w-3.5 text-[#E4E4E7]" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Clean Borderless Quick Action Links (Review · Open File · Terminal · Live Preview) */}
        <div className="space-y-0.5">
          <button
            type="button"
            onClick={() => onOpenTab("changes")}
            className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium cursor-pointer transition-colors ${rowHover}`}
          >
            <FileDiff className={`h-4 w-4 shrink-0 ${muted}`} strokeWidth={1.65} />
            <span>Review</span>
            {changedFiles.length > 0 && (
              <span className={`ml-auto font-mono text-[11px] tabular-nums ${muted}`}>
                {changedFiles.length} {changedFiles.length === 1 ? "file" : "files"}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => onOpenPalette("files")}
            className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium cursor-pointer transition-colors ${rowHover}`}
          >
            <FileText className={`h-4 w-4 shrink-0 ${muted}`} strokeWidth={1.65} />
            <span>Open File</span>
            <span className={`ml-auto font-mono text-[11px] tabular-nums ${muted}`}>
              {Object.keys(files).length} files
            </span>
          </button>

          {terminalMcpConnected && (
            <button
              type="button"
              onClick={onOpenTerminal}
              className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium cursor-pointer transition-colors ${rowHover}`}
            >
              <Terminal className={`h-4 w-4 shrink-0 ${muted}`} strokeWidth={1.65} />
              <span>Terminal</span>
              <span className="ml-auto font-mono text-[10px] text-emerald-400">MCP</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onOpenTab("preview")}
            className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium cursor-pointer transition-colors ${rowHover}`}
          >
            <Eye className={`h-4 w-4 shrink-0 ${muted}`} strokeWidth={1.65} />
            <span>Live Preview</span>
          </button>
        </div>

        {/* Cloud Sandbox Runtime & Structured Storage Namespaces */}
        {sandboxOverview && (
          <section
            aria-label="Cloud sandbox environment"
            className={`rounded-xl border p-3.5 space-y-3 ${
              dark ? "border-white/[0.08] bg-[#111217]" : "border-black/[0.08] bg-[#FAF9F7]"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  aria-hidden
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    sandboxOverview.sandbox.status === "running"
                      ? "bg-emerald-400"
                      : sandboxOverview.sandbox.status === "warm"
                        ? "bg-amber-400"
                        : "bg-zinc-500"
                  }`}
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-mono text-[12px] font-semibold">
                      {sandboxOverview.sandbox.id}
                    </span>
                    <span className={`font-mono text-[10.5px] capitalize ${muted}`}>
                      {sandboxOverview.sandbox.status}
                    </span>
                  </div>
                  <div className={`truncate text-[11px] ${muted}`}>
                    {sandboxOverview.sandbox.osLabel} · {sandboxOverview.sandbox.runtimeLabel}
                  </div>
                </div>
              </div>

              {onRestartSandbox && (
                <button
                  type="button"
                  onClick={onRestartSandbox}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
                    dark
                      ? "border-white/[0.1] bg-white/[0.04] text-[#D4D6DC] hover:bg-white/[0.09] hover:text-white"
                      : "border-black/[0.1] bg-white text-zinc-700 hover:bg-black/[0.04]"
                  }`}
                >
                  <RotateCw className="h-3 w-3" />
                  <span>Restart</span>
                </button>
              )}
            </div>

            <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10.5px] ${muted}`}>
              <span className="inline-flex items-center gap-1">
                <Cpu className="h-3 w-3" />
                {sandboxOverview.sandbox.cpuSpec}
              </span>
              <span>
                {sandboxOverview.sandbox.diskUsedMb} MB / {(sandboxOverview.sandbox.diskQuotaMb / 1024).toFixed(0)} GB disk
              </span>
              {sandboxOverview.sandbox.previewPort && (
                <span className={dark ? "text-emerald-400" : "text-emerald-700"}>
                  Port :{sandboxOverview.sandbox.previewPort} live
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onOpenFolder("")}
                className={`flex items-start gap-2.5 rounded-lg border p-2.5 text-left cursor-pointer transition-colors ${
                  dark
                    ? "border-white/[0.07] bg-white/[0.02] hover:border-white/[0.16] hover:bg-white/[0.05]"
                    : "border-black/[0.07] bg-white hover:border-black/[0.16]"
                }`}
              >
                <FolderKanban className={`mt-0.5 h-4 w-4 shrink-0 ${dark ? "text-sky-400" : "text-[#2563EB]"}`} />
                <div className="min-w-0">
                  <div className="text-[12px] font-medium">Project Workspace</div>
                  <div className={`truncate font-mono text-[10.5px] ${muted}`}>
                    {sandboxOverview.projectFolderSegments.join(" › ")}
                  </div>
                  <div className={`mt-0.5 text-[10.5px] ${muted}`}>
                    {sandboxOverview.totalProjectFiles} shared files
                  </div>
                </div>
              </button>

              {sandboxOverview.conversationFolder && (
                <button
                  type="button"
                  onClick={() => {
                    if (onOpenConversationFolder) onOpenConversationFolder();
                    else onOpenTab("code");
                  }}
                  className={`flex items-start gap-2.5 rounded-lg border p-2.5 text-left cursor-pointer transition-colors ${
                    dark
                      ? "border-white/[0.07] bg-white/[0.02] hover:border-white/[0.16] hover:bg-white/[0.05]"
                      : "border-black/[0.07] bg-white hover:border-black/[0.16]"
                  }`}
                >
                  <MessageSquareText className={`mt-0.5 h-4 w-4 shrink-0 ${dark ? "text-emerald-400" : "text-emerald-600"}`} />
                  <div className="min-w-0">
                    <div className="text-[12px] font-medium">Conversation Folder</div>
                    <div className={`truncate font-mono text-[10.5px] ${muted}`}>
                      {sandboxOverview.conversationFolder.folderSlug}
                    </div>
                    <div className={`mt-0.5 text-[10.5px] ${muted}`}>
                      {sandboxOverview.conversationFolder.files.length} isolated items
                    </div>
                  </div>
                </button>
              )}
            </div>
          </section>
        )}

        {/* Artifacts Section */}
        {visibleSections.artifacts && (
          <section className="space-y-1.5">
            <div className={`flex items-center gap-2 px-2.5 text-[12px] font-medium ${muted}`}>
              <span>Artifacts</span>
              <span className="font-mono text-[11px] tabular-nums opacity-75">
                {workspaceArtifacts.length}
              </span>
            </div>

            {visibleArtifacts.length === 0 ? (
              <div className={`px-2.5 py-1 text-[12px] ${muted}`}>
                No workspace docs or thread artifacts yet.
              </div>
            ) : (
              <div className="space-y-0.5">
                {visibleArtifacts.map((art) => (
                  <button
                    key={art.id}
                    type="button"
                    onClick={() => {
                      if (art.targetFile && files[art.targetFile]) {
                        onSelectFile(art.targetFile);
                      } else if (art.id.startsWith("art-conv-") && onOpenConversationFolder) {
                        onOpenConversationFolder();
                        return;
                      }
                      onOpenTab(art.targetTab);
                    }}
                    className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-1.5 text-left text-[13px] cursor-pointer transition-colors ${rowHover}`}
                  >
                    {art.kind === "book" ? (
                      <BookOpen className={`h-3.5 w-3.5 shrink-0 ${muted}`} strokeWidth={1.65} />
                    ) : (
                      <FileText className={`h-3.5 w-3.5 shrink-0 ${muted}`} strokeWidth={1.65} />
                    )}
                    <span className="truncate">{art.title}</span>
                  </button>
                ))}
              </div>
            )}

            {workspaceArtifacts.length > 4 && (
              <button
                type="button"
                onClick={() => setShowAllArtifacts((v) => !v)}
                className={`px-2.5 text-[11.5px] font-medium cursor-pointer transition-colors ${muted} hover:text-current`}
              >
                {showAllArtifacts ? "See less" : "See all"}
              </button>
            )}
          </section>
        )}

        {/* Subagents / Tool Activity Section */}
        {visibleSections.subagents && (
          <section className="space-y-1.5">
            <div className={`flex items-center gap-2 px-2.5 text-[12px] font-medium ${muted}`}>
              <span>Tool Activity</span>
              <span className="font-mono text-[11px] tabular-nums opacity-75">
                {activeSubagents.length}
              </span>
            </div>

            {visibleSubagents.length === 0 ? (
              <div className={`px-2.5 py-1 text-[12px] ${muted}`}>
                No agent tool calls yet in this conversation.
              </div>
            ) : (
              <div className="space-y-0.5">
                {visibleSubagents.map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => {
                      onOpenTab(sub.targetTab);
                      onNotify(`Opened ${sub.name}`);
                    }}
                    className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-1.5 text-left text-[13px] cursor-pointer transition-colors ${rowHover}`}
                  >
                    <CheckCircle2 className={`h-3.5 w-3.5 shrink-0 ${muted}`} strokeWidth={1.7} />
                    <span className="truncate">{sub.name}</span>
                  </button>
                ))}
              </div>
            )}

            {activeSubagents.length > 4 && (
              <button
                type="button"
                onClick={() => setShowAllSubagents((v) => !v)}
                className={`px-2.5 text-[11.5px] font-medium cursor-pointer transition-colors ${muted} hover:text-current`}
              >
                {showAllSubagents ? "See less" : "See all"}
              </button>
            )}
          </section>
        )}

        {/* Background Tasks Section */}
        {visibleSections.background_tasks && (
          <section className="space-y-1.5">
            <div className={`flex items-center gap-2 px-2.5 text-[12px] font-medium ${muted}`}>
              <span>Background Tasks</span>
              <span className="font-mono text-[11px] tabular-nums opacity-75">
                {backgroundTasks.length}
              </span>
            </div>

            <div className="space-y-0.5">
              {visibleTasks.map((task) => (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => {
                    if (terminalMcpConnected) {
                      onOpenTerminal();
                    } else {
                      onOpenConnectors();
                      onNotify("Connect Terminal MCP to inspect live shell tasks");
                    }
                  }}
                  className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-1.5 text-left text-[13px] cursor-pointer transition-colors ${rowHover}`}
                >
                  <Terminal className={`h-3.5 w-3.5 shrink-0 ${muted}`} strokeWidth={1.65} />
                  <span className="truncate">{task.label}</span>
                </button>
              ))}
            </div>

            {backgroundTasks.length > 4 && (
              <button
                type="button"
                onClick={() => setShowAllTasks((v) => !v)}
                className={`px-2.5 text-[11.5px] font-medium cursor-pointer transition-colors ${muted} hover:text-current`}
              >
                {showAllTasks ? "See less" : "See all"}
              </button>
            )}
          </section>
        )}

        {/* Modified Files Section (with crisp real code logos) */}
        {visibleSections.modified_files && changedFiles.length > 0 && (
          <section className="space-y-1.5">
            <div className={`flex items-center gap-2 px-2.5 text-[12px] font-medium ${muted}`}>
              <span>Modified Files</span>
              <span className="font-mono text-[11px] tabular-nums opacity-75">
                {changedFiles.length}
              </span>
            </div>

            <div className="space-y-0.5">
              {changedFiles.map((item) => {
                const parts = item.file.path.split("/");
                const name = parts.pop() ?? item.file.path;
                const dir = parts.join("/");
                return (
                  <div
                    key={item.file.path}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[12.5px] transition-colors ${rowHover}`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectFile(item.file.path);
                          onOpenTab("changes");
                        }}
                        className="flex shrink-0 items-center gap-2 text-left cursor-pointer hover:underline"
                      >
                        <FileTypeIcon path={item.file.path} size={14} dark={dark} />
                        <span className="font-medium">{name}</span>
                      </button>
                      {dir ? (
                        <div className={`hidden sm:flex min-w-0 items-center gap-0.5 truncate font-mono text-[11px] ${muted}`}>
                          {dir.split("/").map((seg, idx, arr) => {
                            const segPath = arr.slice(0, idx + 1).join("/");
                            return (
                              <span key={segPath} className="inline-flex items-center gap-0.5 shrink-0">
                                {idx > 0 && <ChevronRight className="h-2.5 w-2.5 opacity-45" />}
                                <button
                                  type="button"
                                  onClick={() => onOpenFolder(segPath)}
                                  title={`Open ${seg} folder`}
                                  className="rounded px-1 py-0.5 cursor-pointer transition-colors hover:bg-white/[0.06] hover:text-sky-400"
                                >
                                  {seg}
                                </button>
                              </span>
                            );
                          })}
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onOpenFolder("")}
                          title={`Open ${activeProject.name} root folder`}
                          className={`hidden sm:inline truncate font-mono text-[11px] cursor-pointer transition-colors hover:text-sky-400 ${muted}`}
                        >
                          {activeProject.slug}
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectFile(item.file.path);
                        onOpenTab("changes");
                      }}
                      className="shrink-0 font-mono text-[11px] font-medium tabular-nums space-x-1 cursor-pointer"
                    >
                      <span className={dark ? "text-emerald-400" : "text-emerald-700"}>
                        +{item.additions}
                      </span>
                      <span className={dark ? "text-rose-400" : "text-rose-700"}>
                        -{item.deletions}
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Isolated Projects Section (optional toggle in Customize Sections) */}
        {visibleSections.projects && (
          <section className="space-y-2">
            <div className="flex items-center justify-between px-2.5">
              <div className={`flex items-center gap-2 text-[12px] font-medium ${muted}`}>
                <span>Isolated Projects</span>
                <span className="font-mono text-[11px] tabular-nums opacity-75">
                  {projects.length}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setCreatingProject((v) => !v)}
                className={`inline-flex items-center gap-1 text-[11.5px] font-medium cursor-pointer ${
                  dark ? "text-sky-400 hover:text-sky-300" : "text-[#134A6B] hover:underline"
                }`}
              >
                <FolderPlus className="h-3.5 w-3.5" />
                <span>New folder</span>
              </button>
            </div>

            {creatingProject && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newProjectName.trim()) return;
                  onCreateIsolatedProject(newProjectName.trim(), newProjectTemplate);
                  setNewProjectName("");
                  setCreatingProject(false);
                }}
                className={`flex flex-wrap items-center gap-2 rounded-xl border p-2.5 ${
                  dark ? "border-white/[0.09] bg-[#141417]" : "border-zinc-200 bg-white"
                }`}
              >
                <input
                  type="text"
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                  placeholder="New isolated project name..."
                  autoFocus
                  className="min-w-[160px] flex-1 bg-transparent px-1 text-[12.5px] outline-none"
                />
                <div className="w-[140px] shrink-0">
                  <GyraSelect
                    dark={dark}
                    size="xs"
                    ariaLabel="Isolated project template"
                    value={newProjectTemplate}
                    onChange={(next) =>
                      setNewProjectTemplate(next as IsolatedProjectTemplate)
                    }
                    options={[
                      { value: "web_app", label: "Web App", subtitle: "Next.js + TSX" },
                      { value: "api_service", label: "API Service", subtitle: "Node + SQL" },
                      { value: "crawler_bot", label: "Crawler Bot", subtitle: "Python + JSON" },
                    ]}
                  />
                </div>
                <button
                  type="submit"
                  className="rounded-lg bg-[#2563EB] px-3 py-1 text-[11.5px] font-semibold text-white hover:bg-[#1D4ED8] cursor-pointer"
                >
                  Create
                </button>
              </form>
            )}

            <div className="space-y-0.5">
              {projects.map((p) => {
                const active = p.id === activeProject.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onSelectProject(p.id)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] cursor-pointer transition-colors ${
                      active ? (dark ? "bg-white/[0.07]" : "bg-black/[0.05]") : rowHover
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <FolderLock
                        className={`h-3.5 w-3.5 shrink-0 ${
                          active ? "text-emerald-400" : muted
                        }`}
                      />
                      <span className="font-medium truncate">{p.name}</span>
                      <span className={`font-mono text-[11px] truncate ${muted}`}>
                        {p.slug}
                      </span>
                    </span>
                    {active && <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Real Tools Used in This Session */}
        {visibleSections.skills && (
          <section className="space-y-1.5">
            <div className={`px-2.5 text-[12px] font-medium ${muted}`}>Tools Invoked</div>
            <div className="space-y-0.5">
              {(() => {
                const used = Array.from(
                  new Set(
                    runs.flatMap((r) =>
                      (r.timelineItems ?? [])
                        .filter((it) => it.kind === "tool")
                        .map((it) => (it.kind === "tool" ? it.toolName : "")),
                    ),
                  ),
                ).filter(Boolean);
                if (used.length === 0) {
                  return (
                    <div className={`px-2.5 py-1.5 text-[12px] ${muted}`}>
                      No tools invoked yet in this conversation.
                    </div>
                  );
                }
                return used.slice(0, 12).map((toolName) => (
                  <div
                    key={toolName}
                    className="flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[12.5px]"
                  >
                    <Sparkles className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
                    <span className="font-mono text-[12px]">{toolName}</span>
                  </div>
                ));
              })()}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

/* ============================================================================
 * Scoped Floating File & Command Palette (matches Screenshots #4 & #5)
 * ========================================================================== */

interface ObsidianCommandPaletteProps {
  open: boolean;
  scope: PaletteScope;
  onChangeScope: (next: PaletteScope) => void;
  dark: boolean;
  files: Record<string, WorkspaceFile>;
  projects: PrototypeProject[];
  activeProject: PrototypeProject;
  projectRootFolder: string;
  runs: AgentRun[];
  terminalMcpConnected: boolean;
  onClose: () => void;
  onSelectFile: (path: string) => void;
  onOpenFolder: (folderPath: string) => void;
  onSelectProject: (projectId: string) => void;
  onOpenTab: (tab: StageTab) => void;
  onOpenTerminal: () => void;
  onRunTerminalCommand: (cmd: string) => void;
  onOpenShip: () => void;
  onOpenConnectors: () => void;
  onOpenModelManager: () => void;
  onOpenSharePreview: () => void;
  onOpenSettings: () => void;
}

const SCOPE_OPTIONS: Array<{ id: PaletteScope; label: string }> = [
  { id: "commands", label: "Commands" },
  { id: "files", label: "Files" },
  { id: "conversations", label: "Conversations" },
  { id: "projects", label: "Projects" },
];

export function ObsidianCommandPalette({
  open,
  scope,
  onChangeScope,
  dark,
  files,
  projects,
  activeProject,
  projectRootFolder,
  runs,
  terminalMcpConnected,
  onClose,
  onSelectFile,
  onOpenFolder,
  onSelectProject,
  onOpenTab,
  onOpenTerminal,
  onRunTerminalCommand,
  onOpenShip,
  onOpenConnectors,
  onOpenModelManager,
  onOpenSharePreview,
  onOpenSettings,
}: ObsidianCommandPaletteProps) {
  const [scopeMenuOpen, setScopeMenuOpen] = useState(false);
  const [query, setQuery] = useState("");

  const fileList = useMemo(() => {
    const q = query.trim().toLowerCase();
    return Object.keys(files)
      .sort()
      .filter((p) => !q || p.toLowerCase().includes(q));
  }, [files, query]);

  const commands = useMemo(() => {
    const list = [
      {
        id: "cmd-review",
        label: "Review Changed Files & Diff",
        meta: "Diff stage",
        Icon: FileDiff,
        run: () => onOpenTab("changes"),
      },
      {
        id: "cmd-preview",
        label: "Focus Live App Preview",
        meta: "Preview",
        Icon: Eye,
        run: () => onOpenTab("preview"),
      },
      {
        id: "cmd-browser",
        label: "Open Cloud Browser Inspector",
        meta: "Browser",
        Icon: Globe,
        run: () => onOpenTab("browser"),
      },
      {
        id: "cmd-crawler",
        label: "Launch Smart Spider Web Crawler",
        meta: "Crawler",
        Icon: Bug,
        run: () => onOpenTab("crawler"),
      },
      terminalMcpConnected
        ? {
            id: "cmd-test",
            label: "Run npm test in Sandbox Shell",
            meta: "Terminal MCP",
            Icon: Terminal,
            run: () => {
              onOpenTerminal();
              onRunTerminalCommand("npm test");
            },
          }
        : {
            id: "cmd-connect-terminal-mcp",
            label: "Connect Terminal MCP (Unlock Shell)",
            meta: "MCP Required",
            Icon: Terminal,
            run: onOpenConnectors,
          },
      {
        id: "cmd-ship",
        label: "Push Branch, Open PR, or Deploy Preview",
        meta: "GitHub / Vercel",
        Icon: GitPullRequest,
        run: onOpenShip,
      },
      {
        id: "cmd-byok",
        label: "Bring Your Own AI Endpoint / API Key",
        meta: "Models",
        Icon: Sparkles,
        run: onOpenModelManager,
      },
      {
        id: "cmd-connectors",
        label: "Manage Connectors & MCP Servers",
        meta: "Integrations",
        Icon: FolderLock,
        run: onOpenConnectors,
      },
      {
        id: "cmd-share",
        label: "Share Workspace by Email",
        meta: "Email Handoff",
        Icon: Globe,
        run: onOpenSharePreview,
      },
      {
        id: "cmd-settings",
        label: "Open Workspace Settings",
        meta: "Preferences",
        Icon: FileText,
        run: onOpenSettings,
      },
    ];
    const q = query.trim().toLowerCase();
    return q ? list.filter((c) => c.label.toLowerCase().includes(q)) : list;
  }, [
    query,
    terminalMcpConnected,
    onOpenTab,
    onOpenTerminal,
    onRunTerminalCommand,
    onOpenShip,
    onOpenModelManager,
    onOpenConnectors,
    onOpenSharePreview,
    onOpenSettings,
  ]);

  if (!open) return null;

  const modalBg = dark
    ? "bg-[#17171B] border-white/[0.12] text-[#F4F4F6] shadow-[0_28px_72px_rgba(0,0,0,0.88)]"
    : "bg-white border-zinc-200 text-zinc-900 shadow-2xl";
  const border = dark ? "border-white/[0.08]" : "border-zinc-200";
  const muted = dark ? "text-[#8B8F9A]" : "text-[#4D5462]";
  const rowHover = dark ? "hover:bg-white/[0.06]" : "hover:bg-black/[0.04]";
  const activeScopeLabel = SCOPE_OPTIONS.find((s) => s.id === scope)?.label ?? "Files";

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 pt-16 sm:pt-24 p-3 sm:p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Workspace file and command palette"
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-[600px] overflow-visible rounded-xl border ${modalBg}`}
      >
        {/* Top Scope Selector + Search Input Row */}
        <div className={`relative flex items-center gap-2 border-b px-3 py-2.5 ${border}`}>
          <div className="relative">
            <button
              type="button"
              onClick={() => setScopeMenuOpen((v) => !v)}
              aria-label="Change search scope"
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[12px] font-medium cursor-pointer transition-colors ${
                dark
                  ? "border-white/[0.1] bg-white/[0.06] text-[#F4F4F6] hover:bg-white/[0.1]"
                  : "border-zinc-200 bg-zinc-100 text-zinc-900"
              }`}
            >
              <span>{activeScopeLabel}</span>
              <ChevronDown className="h-3 w-3 opacity-70" />
            </button>

            {scopeMenuOpen && (
              <div
                role="menu"
                aria-label="Search scope options"
                className={`absolute left-0 top-[calc(100%+6px)] z-50 w-40 overflow-hidden rounded-lg border py-1 ${modalBg}`}
              >
                {SCOPE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      onChangeScope(opt.id);
                      setScopeMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-[12.5px] cursor-pointer transition-colors ${rowHover}`}
                  >
                    <span>{opt.label}</span>
                    {scope === opt.id && <Check className="h-3.5 w-3.5" />}
                  </button>
                ))}
              </div>
            )}
          </div>

          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              scope === "files"
                ? "Search for files in the project..."
                : scope === "commands"
                  ? "Search commands and actions..."
                  : scope === "projects"
                    ? "Switch isolated project folder..."
                    : "Filter agent turns..."
            }
            autoFocus
            className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-[#767B86]"
          />

          <button
            type="button"
            onClick={onClose}
            aria-label="Close palette"
            className={`rounded-md p-1 cursor-pointer ${muted} hover:text-current`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Results Body */}
        <div className="max-h-[420px] overflow-y-auto p-2 space-y-0.5">
          {scope === "files" && (
            <>
              <div className={`px-2.5 py-1 text-[11px] font-medium ${muted}`}>
                Recent Files
              </div>

              {/* Real workspace quick-jump entries at top of Recent Files */}
              {!query.trim() && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onOpenTab("changes");
                      onClose();
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] cursor-pointer transition-colors ${rowHover}`}
                  >
                    <BookOpen className={`h-3.5 w-3.5 shrink-0 ${muted}`} strokeWidth={1.7} />
                    <span>Diff Review</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onOpenTab("eval");
                      onClose();
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] cursor-pointer transition-colors ${rowHover}`}
                  >
                    <FileText className={`h-3.5 w-3.5 shrink-0 ${muted}`} strokeWidth={1.7} />
                    <span>Audit &amp; Usage Log</span>
                  </button>
                </>
              )}

              {/* Crisp IDE-grade code file rows with clickable slash-free folder segments */}
              {fileList.map((path) => {
                const segs = path.split("/");
                const fileName = segs.pop() ?? path;
                const dirParts = segs.filter(Boolean);
                return (
                  <div
                    key={path}
                    className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px] transition-colors ${rowHover}`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectFile(path);
                        onOpenTab("code");
                        onClose();
                      }}
                      className="flex shrink-0 items-center gap-2.5 text-left cursor-pointer hover:underline"
                    >
                      <FileTypeIcon path={path} size={14} dark={dark} />
                      <span className="font-medium">{fileName}</span>
                    </button>
                    <div className={`flex min-w-0 items-center gap-0.5 truncate font-mono text-[11px] ${muted}`}>
                      <button
                        type="button"
                        onClick={() => {
                          onOpenFolder("");
                          onClose();
                        }}
                        title={`Open ${activeProject.name} root`}
                        className="truncate rounded px-1 py-0.5 cursor-pointer hover:text-sky-400"
                      >
                        {activeProject.slug}
                      </button>
                      {dirParts.map((seg, idx) => {
                        const segPath = dirParts.slice(0, idx + 1).join("/");
                        return (
                          <span key={segPath} className="inline-flex shrink-0 items-center gap-0.5">
                            <ChevronRight className="h-2.5 w-2.5 opacity-45" />
                            <button
                              type="button"
                              onClick={() => {
                                onOpenFolder(segPath);
                                onClose();
                              }}
                              title={`Open ${seg} folder`}
                              className="rounded px-1 py-0.5 cursor-pointer hover:text-sky-400"
                            >
                              {seg}
                            </button>
                          </span>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {fileList.length === 0 && (
                <div className={`px-3 py-6 text-center text-[12.5px] ${muted}`}>
                  No files matching &ldquo;{query}&rdquo; in {projectRootFolder.split("/").pop() ?? activeProject.slug}
                </div>
              )}
            </>
          )}

          {scope === "commands" && (
            <>
              <div className={`px-2.5 py-1 text-[11px] font-medium ${muted}`}>Commands</div>
              {commands.map((cmd) => {
                const Icon = cmd.Icon;
                return (
                  <button
                    key={cmd.id}
                    type="button"
                    onClick={() => {
                      cmd.run();
                      onClose();
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] cursor-pointer transition-colors ${rowHover}`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
                      <span className="truncate">{cmd.label}</span>
                    </span>
                    <span className={`font-mono text-[11px] shrink-0 ${muted}`}>{cmd.meta}</span>
                  </button>
                );
              })}
            </>
          )}

          {scope === "projects" && (
            <>
              <div className={`px-2.5 py-1 text-[11px] font-medium ${muted}`}>
                Current Conversation Workspace
              </div>
              <button
                key={activeProject.id}
                type="button"
                onClick={() => {
                  onSelectProject(activeProject.id);
                  onClose();
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] cursor-pointer transition-colors ${rowHover}`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <FolderLock className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  <span className="font-medium truncate">{activeProject.name}</span>
                  <span className={`font-mono text-[11px] truncate ${muted}`}>
                    {activeProject.slug}
                  </span>
                </span>
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              </button>
              {query.trim().length > 0 && (
                <>
                  {projects
                    .filter(
                      (p) =>
                        p.id !== activeProject.id &&
                        (p.name.toLowerCase().includes(query.trim().toLowerCase()) ||
                          p.slug.toLowerCase().includes(query.trim().toLowerCase())),
                    )
                    .map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          onSelectProject(p.id);
                          onClose();
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] cursor-pointer transition-colors ${rowHover}`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <FolderLock className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
                          <span className="font-medium truncate">{p.name}</span>
                          <span className={`font-mono text-[11px] truncate ${muted}`}>
                            {p.slug}
                          </span>
                        </span>
                      </button>
                    ))}
                </>
              )}
              {query.trim().length === 0 && projects.length > 1 && (
                <div className={`px-2.5 pt-2 pb-1 text-[11px] ${muted}`}>
                  Type to search other saved workspaces. Each conversation stays isolated to its own sandbox.
                </div>
              )}
            </>
          )}

          {scope === "conversations" && (
            <>
              <div className={`px-2.5 py-1 text-[11px] font-medium ${muted}`}>
                Session Turns
              </div>
              {runs
                .filter((r) => r.prompt.toLowerCase().includes(query.trim().toLowerCase()))
                .map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      onClose();
                      const el = document.querySelector(`[data-gyra-run-id="${r.id}"]`);
                      if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] cursor-pointer transition-colors ${rowHover}`}
                  >
                    <span className="truncate">{r.prompt}</span>
                    <span className={`font-mono text-[11px] shrink-0 ${muted}`}>{r.startedAt}</span>
                  </button>
                ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
