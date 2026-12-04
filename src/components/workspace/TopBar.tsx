"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Archive,
  ChevronDown,
  Command,
  Copy,
  Cpu,
  Database,
  Download,
  ExternalLink,
  Folder,
  GitPullRequest,
  Globe,
  Hand,
  History,
  Kanban,
  Layers,
  MessageSquarePlus,
  MoreVertical,
  MousePointerClick,
  PanelLeft,
  PanelRight,
  Pencil,
  Pin,
  Plug,
  RotateCcw,
  Swords,
  Terminal,
  Trash2,
  Zap,
} from "lucide-react";
import type { DemoMeta, StreamSpeed } from "@/src/lib/demoTypes";
import { downloadProjectAsZip } from "@/src/lib/projectStorage";
import { useCodingStore } from "@/src/lib/workspaceStore";
import { ActionHint } from "../antigravity/ActionHint";

const ICON_MAP = {
  Layers,
  Swords,
  Database,
  Globe,
  Kanban,
  GitPullRequest,
  MousePointerClick,
  History,
  Terminal,
  Plug,
} as const;

const SPEEDS: Array<{ id: StreamSpeed; label: string }> = [
  { id: 1, label: "1x" },
  { id: 2, label: "2x" },
  { id: "instant", label: "Instant" },
];

/**
 * Antigravity-grade Top Header Bar (matches Screenshot 4):
 * - Left: Sidebar toggle (when collapsed / mobile) + `project / Active Chat Title` breadcrumb
 * - Right: `Simple | Pro` progressive mode switch, Workspace Preview/Code toggle, and clean `⋮` session menu
 * Every control includes hover + press-and-hold ActionHint explanations.
 */
export function TopBar({
  mode = "live",
  demos,
  onSelectDemo,
  onSelectLiveProject,
  onReplayDemo,
  onToggleWorkspace,
  onToggleSidebar,
  workspaceOpen,
  sidebarVisible,
}: {
  mode?: "live" | "demo";
  demos: DemoMeta[];
  onSelectDemo: (demoId: string) => void;
  onSelectLiveProject?: (slug: string) => void;
  onReplayDemo: () => void;
  onToggleWorkspace: () => void;
  onToggleSidebar: () => void;
  workspaceOpen: boolean;
  sidebarVisible: boolean;
}) {
  const activeDemoId = useCodingStore((s) => s.activeDemoId);
  const vpsProjects = useCodingStore((s) => s.vpsProjects);
  const activeProjectId = useCodingStore((s) => s.activeProjectId);
  const chatSessions = useCodingStore((s) => s.chatSessions);
  const activeSessionId = useCodingStore((s) => s.activeSessionId);
  const experienceMode = useCodingStore((s) => s.experienceMode);
  const setExperienceMode = useCodingStore((s) => s.setExperienceMode);
  const speed = useCodingStore((s) => s.speed);
  const setSpeed = useCodingStore((s) => s.setSpeed);
  const humanTakeover = useCodingStore((s) => s.humanTakeover);
  const setHumanTakeover = useCodingStore((s) => s.setHumanTakeover);
  const showScrubber = useCodingStore((s) => s.showScrubber);
  const setShowScrubber = useCodingStore((s) => s.setShowScrubber);
  const setCommandPaletteOpen = useCodingStore((s) => s.setCommandPaletteOpen);
  const setEnginesModalOpen = useCodingStore((s) => s.setEnginesModalOpen);
  const openDevPack = useCodingStore((s) => s.openDevPack);
  const createNewChatSession = useCodingStore((s) => s.createNewChatSession);
  const renameChatSession = useCodingStore((s) => s.renameChatSession);
  const togglePinChatSession = useCodingStore((s) => s.togglePinChatSession);
  const archiveChatSession = useCodingStore((s) => s.archiveChatSession);
  const demoSwitcherOpen = useCodingStore((s) => s.demoSwitcherOpen);
  const setDemoSwitcherOpen = useCodingStore((s) => s.setDemoSwitcherOpen);
  const files = useCodingStore((s) => s.live.files);
  const sandbox = useCodingStore((s) => s.sandbox);

  const [menuOpen, setMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameVal, setRenameVal] = useState("");
  const switcherRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const activeProject =
    vpsProjects.find((p) => p.id === activeProjectId) ?? vpsProjects[0];
  const activeSession =
    chatSessions.find((s) => s.id === activeSessionId) ?? chatSessions[0];
  const isPro = experienceMode === "pro";

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (
        demoSwitcherOpen &&
        switcherRef.current &&
        !switcherRef.current.contains(e.target as Node)
      ) {
        setDemoSwitcherOpen(false);
      }
      if (menuOpen && menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDemoSwitcherOpen(false);
        setMenuOpen(false);
        setRenaming(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [demoSwitcherOpen, menuOpen, setDemoSwitcherOpen]);

  const clearSavedSession = () => {
    try {
      window.localStorage.removeItem("gyra:coding:session:v4");
    } catch {
      // ignore
    }
    setMenuOpen(false);
    onReplayDemo();
  };

  return (
    <header className="relative z-30 flex h-12 shrink-0 items-center justify-between gap-2 border-b border-white/[0.06] bg-[#0B0B0D] px-2.5">
      {/* Left: Sidebar Toggle + Clean Project / Conversation Breadcrumb (matches Screenshot 4) */}
      <div className="flex min-w-0 items-center gap-1.5">
        {!sidebarVisible && (
          <ActionHint
            title="Projects & Chats"
            description="Open the left sidebar to switch apps, view chat history, or start a new conversation."
            side="bottom"
            align="left"
          >
            <button
              type="button"
              onClick={onToggleSidebar}
              aria-label="Open projects and chats sidebar"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-transparent text-zinc-400 hover:border-white/10 hover:bg-white/[0.06] hover:text-zinc-100 active:scale-[0.97] transition-all cursor-pointer"
            >
              <PanelLeft className="h-4 w-4" strokeWidth={1.8} />
            </button>
          </ActionHint>
        )}

        <div ref={switcherRef} className="relative min-w-0">
          {renaming ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (activeSession && renameVal.trim()) {
                  renameChatSession(activeSession.id, renameVal.trim());
                }
                setRenaming(false);
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                value={renameVal}
                onChange={(e) => setRenameVal(e.target.value)}
                autoFocus
                onBlur={() => setRenaming(false)}
                className="w-44 rounded-lg border border-sky-400/50 bg-[#141418] px-2.5 py-1 text-[12.5px] text-zinc-100 outline-none"
              />
            </form>
          ) : (
            <ActionHint
              title={mode === "live" ? "Switch Project" : "Switch Showcase Task"}
              description={
                mode === "live"
                  ? "Jump between your isolated apps or create a new project folder."
                  : "Launch another capability right inside this single chat."
              }
              side="bottom"
              align="left"
            >
              <button
                type="button"
                onClick={() => setDemoSwitcherOpen(!demoSwitcherOpen)}
                aria-expanded={demoSwitcherOpen}
                className="flex items-center gap-1.5 rounded-lg border border-transparent px-2 py-1 text-left hover:border-white/[0.09] hover:bg-white/[0.05] transition-all cursor-pointer max-w-[200px] sm:max-w-[360px]"
              >
                <span className="hidden sm:inline truncate text-[12.5px] text-zinc-500">
                  {activeProject?.name ?? "gyra-starter"}
                </span>
                <span className="hidden sm:inline text-zinc-700">/</span>
                <span className="truncate text-[13px] font-medium tracking-tight text-zinc-200">
                  {activeSession?.title || activeProject?.name || "New Conversation"}
                </span>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-zinc-500 shrink-0 transition-transform ${
                    demoSwitcherOpen ? "rotate-180" : ""
                  }`}
                />
              </button>
            </ActionHint>
          )}

          {demoSwitcherOpen && (
            <div className="absolute left-0 top-[calc(100%+6px)] z-50 w-[min(92vw,370px)] rounded-xl border border-white/12 bg-[#161619] shadow-[0_24px_64px_rgba(0,0,0,0.9)] overflow-hidden">
              <div className="flex items-center justify-between border-b border-white/[0.06] bg-[#121215] px-3.5 py-2">
                <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                  {mode === "live" ? "My Projects" : "Interactive Showcase"}
                </span>
                <span className="font-mono text-[10px] text-zinc-500">
                  {mode === "live"
                    ? `${vpsProjects.length} workspaces`
                    : sandbox.configured
                      ? "Cloud Sandbox"
                      : "Single-Chat Demo"}
                </span>
              </div>
              <div className="max-h-[60vh] overflow-y-auto divide-y divide-white/[0.04] gyra-scroll">
                {mode === "live"
                  ? vpsProjects.map((proj) => {
                      const active = proj.id === activeProjectId;
                      return (
                        <button
                          key={proj.id}
                          type="button"
                          onClick={() => {
                            setDemoSwitcherOpen(false);
                            onSelectLiveProject?.(proj.slug);
                          }}
                          className={`flex w-full items-start gap-3 px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                            active ? "bg-[#1E1E24]" : "hover:bg-[#1A1A1F]"
                          }`}
                        >
                          <Folder
                            className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                              active ? "text-sky-400" : "text-zinc-500"
                            }`}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate font-mono text-[12px] font-medium text-zinc-100">
                                {proj.name}
                              </span>
                              {isPro && (
                                <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
                                  :{proj.port}
                                </span>
                              )}
                            </div>
                            {isPro && (
                              <p className="mt-0.5 truncate font-mono text-[10.5px] text-zinc-500">
                                {proj.rootPath}
                              </p>
                            )}
                          </div>
                        </button>
                      );
                    })
                  : demos.map((demo) => {
                      const Icon = ICON_MAP[demo.iconName];
                      const active = demo.id === activeDemoId;
                      return (
                        <button
                          key={demo.id}
                          type="button"
                          onClick={() => {
                            setDemoSwitcherOpen(false);
                            onSelectDemo(demo.id);
                          }}
                          className={`flex w-full items-start gap-3 px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                            active ? "bg-[#1E1E24]" : "hover:bg-[#1A1A1F]"
                          }`}
                        >
                          <Icon
                            className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                              active ? "text-sky-400" : "text-zinc-500"
                            }`}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-[12.5px] font-medium text-zinc-100">
                                {demo.shortTitle}
                              </span>
                              {active && (
                                <span className="h-1.5 w-1.5 rounded-full bg-sky-400 shrink-0" />
                              )}
                            </div>
                            <p className="mt-0.5 line-clamp-1 text-[11px] text-zinc-500">
                              {demo.subtitle}
                            </p>
                          </div>
                        </button>
                      );
                    })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Right: Simple | Pro Progressive Switch + Workspace Panel Toggle + ⋮ Session Menu */}
      <div className="flex items-center gap-1 shrink-0">
        {humanTakeover && (
          <button
            type="button"
            onClick={() => setHumanTakeover(false)}
            className="mr-1 inline-flex items-center gap-1 rounded-lg border border-amber-400/50 bg-amber-500/15 px-2 py-1 font-mono text-[10.5px] text-amber-200 hover:bg-amber-500/25 cursor-pointer"
          >
            <Hand className="h-3 w-3" />
            <span className="hidden sm:inline">Hand Back</span>
          </button>
        )}

        {/* Simple | Pro Progressive Mode Toggle */}
        <ActionHint
          title="Simple vs Pro Mode"
          description="Simple shows clean Chat + Live App Preview. Pro unlocks Terminal, Diff Review, Live Browser, and VPS controls."
          side="bottom"
          align="right"
        >
          <div className="flex items-center rounded-lg border border-white/[0.08] bg-[#121216] p-0.5 font-mono text-[10px]">
            <button
              type="button"
              onClick={() => setExperienceMode("simple")}
              className={`rounded-md px-2 py-0.5 transition-colors cursor-pointer ${
                !isPro
                  ? "bg-white/12 text-zinc-100 font-medium"
                  : "text-zinc-500 hover:text-zinc-300"
              }`}
            >
              Simple
            </button>
            <button
              type="button"
              onClick={() => setExperienceMode("pro")}
              className={`rounded-md px-2 py-0.5 transition-colors cursor-pointer ${
                isPro
                  ? "bg-white/12 text-zinc-100 font-medium"
                  : "text-zinc-500 hover:text-zinc-300"
              }`}
            >
              Pro
            </button>
          </div>
        </ActionHint>

        {/* Toggle Preview / Workspace Side Pane */}
        <ActionHint
          title={workspaceOpen ? "Hide App Preview" : "Open App Preview & Code"}
          description="Opens the live clickable app preview alongside your chat (plus Code, Browser, and Terminal in Pro mode)."
          side="bottom"
          align="right"
        >
          <button
            type="button"
            onClick={onToggleWorkspace}
            aria-pressed={workspaceOpen}
            aria-label="Toggle workspace files and preview"
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2 text-[11.5px] font-medium transition-all active:scale-[0.98] cursor-pointer ${
              workspaceOpen
                ? "border-white/15 bg-white/10 text-zinc-100"
                : "border-transparent text-zinc-400 hover:border-white/10 hover:bg-white/[0.06] hover:text-zinc-100"
            }`}
          >
            <PanelRight className="h-4 w-4" strokeWidth={1.8} />
            <span className="hidden md:inline">
              {workspaceOpen ? "Preview" : "Open Preview"}
            </span>
          </button>
        </ActionHint>

        {/* Clean ⋮ Session & Workspace Menu (matches Screenshot 4) */}
        <div ref={menuRef} className="relative">
          <ActionHint
            title="More options"
            description="Rename, pin, archive, export ZIP, open workspace settings, or switch between Live and Demo."
            side="bottom"
            align="right"
          >
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-expanded={menuOpen}
              aria-label="Workspace options"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-zinc-400 hover:border-white/10 hover:bg-white/[0.06] hover:text-zinc-100 transition-all cursor-pointer"
            >
              <MoreVertical className="h-4 w-4" strokeWidth={1.8} />
            </button>
          </ActionHint>

          {menuOpen && (
            <div className="absolute right-0 top-[calc(100%+6px)] z-50 w-56 rounded-xl border border-white/12 bg-[#161619] p-1.5 shadow-[0_20px_56px_rgba(0,0,0,0.9)] text-[12px]">
              {/* Session Actions matching Antigravity Screenshot 4 */}
              <button
                type="button"
                onClick={() => {
                  setRenameVal(activeSession?.title ?? "");
                  setRenaming(true);
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-zinc-300 hover:bg-white/[0.06] hover:text-white cursor-pointer"
              >
                <Pencil className="h-3.5 w-3.5 text-zinc-400" />
                <span>Rename</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (activeSession) togglePinChatSession(activeSession.id);
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-zinc-300 hover:bg-white/[0.06] hover:text-white cursor-pointer"
              >
                <Pin className="h-3.5 w-3.5 text-zinc-400" />
                <span>{activeSession?.pinned ? "Unpin Chat" : "Pin Chat"}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (activeSession) archiveChatSession(activeSession.id);
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-zinc-300 hover:bg-white/[0.06] hover:text-white cursor-pointer"
              >
                <Archive className="h-3.5 w-3.5 text-zinc-400" />
                <span>Archive</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  void downloadProjectAsZip(activeProject?.slug ?? "gyra-app", files);
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-zinc-300 hover:bg-white/[0.06] hover:text-white cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 text-zinc-400" />
                <span>Download ZIP</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(window.location.href);
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-zinc-300 hover:bg-white/[0.06] hover:text-white cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5 text-zinc-400" />
                <span>Copy Link</span>
              </button>

              <div className="my-1 h-px bg-white/[0.06]" />

              {mode === "demo" && (
                <div className="px-2 py-1.5">
                  <div className="mb-1.5 font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                    Stream Speed
                  </div>
                  <div className="grid grid-cols-3 gap-1 rounded-lg border border-white/8 bg-[#0D0D0F] p-0.5">
                    {SPEEDS.map((s) => (
                      <button
                        key={String(s.id)}
                        type="button"
                        onClick={() => setSpeed(s.id)}
                        className={`inline-flex items-center justify-center gap-0.5 rounded-md py-1 font-mono text-[10.5px] cursor-pointer ${
                          speed === s.id
                            ? "bg-[#242428] text-white font-medium"
                            : "text-zinc-500 hover:text-zinc-300"
                        }`}
                      >
                        {s.id === "instant" && <Zap className="h-2.5 w-2.5 text-sky-400" />}
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  openDevPack("mcp");
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-zinc-300 hover:bg-white/[0.06] hover:text-white cursor-pointer"
              >
                <Plug className="h-3.5 w-3.5 text-sky-400" />
                <span>Dev Pack (MCP · GitHub · Pkg)</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setEnginesModalOpen(true);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-zinc-300 hover:bg-white/[0.06] hover:text-white cursor-pointer"
              >
                <Cpu className="h-3.5 w-3.5 text-sky-400" />
                <span>Workspace Settings</span>
              </button>

              <Link
                href={mode === "live" ? "/test-coding" : "/coding"}
                onClick={() => setMenuOpen(false)}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-zinc-300 hover:bg-white/[0.06] hover:text-white cursor-pointer"
              >
                <ExternalLink className="h-3.5 w-3.5 text-zinc-400" />
                <span>
                  {mode === "live" ? "Open Demo (/test-coding)" : "Open Live Agent (/coding)"}
                </span>
              </Link>

              {isPro && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setHumanTakeover(!humanTakeover);
                      setMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-zinc-300 hover:bg-white/[0.06] hover:text-white cursor-pointer"
                  >
                    <Hand className="h-3.5 w-3.5 text-amber-400" />
                    <span>{humanTakeover ? "Hand Back to AI" : "Take Over Control"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowScrubber(!showScrubber);
                      setMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-zinc-300 hover:bg-white/[0.06] hover:text-white cursor-pointer"
                  >
                    <History className="h-3.5 w-3.5 text-zinc-400" />
                    <span>{showScrubber ? "Hide Replay Timeline" : "Show Replay Timeline"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setCommandPaletteOpen(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-zinc-300 hover:bg-white/[0.06] hover:text-white cursor-pointer"
                  >
                    <Command className="h-3.5 w-3.5 text-zinc-400" />
                    <span>Command Palette (Cmd+K)</span>
                  </button>
                </>
              )}

              <div className="my-1 h-px bg-white/[0.06]" />

              <button
                type="button"
                onClick={() => {
                  createNewChatSession(activeProjectId, "New Conversation");
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-zinc-300 hover:bg-white/[0.06] hover:text-white cursor-pointer"
              >
                <MessageSquarePlus className="h-3.5 w-3.5 text-zinc-400" />
                <span>New Conversation</span>
              </button>

              {mode === "demo" && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onReplayDemo();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-zinc-300 hover:bg-white/[0.06] hover:text-white cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5 text-zinc-400" />
                    <span>Replay Showcase</span>
                  </button>
                  <button
                    type="button"
                    onClick={clearSavedSession}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Reset Saved Session</span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
