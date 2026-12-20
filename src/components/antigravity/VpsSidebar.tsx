"use client";

import { useState } from "react";
import {
  Archive,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CloudUpload,
  Download,
  Eye,
  EyeOff,
  Folder,
  FolderPlus,
  KeyRound,
  MessageSquarePlus,
  MoreHorizontal,
  PanelLeftClose,
  Pin,
  Plug,
  Plus,
  Power,
  Rocket,
  Server,
  Settings,
  Trash2,
  X,
} from "lucide-react";
import { useCodingStore } from "@/src/lib/workspaceStore";
import {
  downloadProjectAsZip,
  syncProjectToSupabaseCloud,
} from "@/src/lib/projectStorage";
import { ActionHint } from "./ActionHint";

/**
 * Mature Antigravity-style Projects & Chat Sessions Sidebar (Screenshots 1, 4, 5).
 * - Desktop: permanently docked collapsible rail (`w-[258px]`) so desktop always feels full and complete
 * - Mobile: clean matte slide-over drawer
 * - Houses: `+ New Conversation`, `Projects` with nested chat sessions per project, standalone `Conversations`,
 *   bottom `Settings` button, and live VPS / Cloud footer with `.env.local`, Download ZIP, and Publish.
 */
export function VpsSidebar({
  mode = "live",
  docked = false,
  onSelectProjectDemo,
  onSelectLiveProject,
}: {
  mode?: "live" | "demo";
  docked?: boolean;
  onSelectProjectDemo: (demoId: string) => void;
  onSelectLiveProject?: (slug: string) => void;
}) {
  const mobileOpen = useCodingStore((s) => s.vpsSidebarOpen);
  const setMobileOpen = useCodingStore((s) => s.setVpsSidebarOpen);
  const desktopOpen = useCodingStore((s) => s.desktopSidebarOpen);
  const setDesktopOpen = useCodingStore((s) => s.setDesktopSidebarOpen);
  const experienceMode = useCodingStore((s) => s.experienceMode);
  const projects = useCodingStore((s) => s.vpsProjects);
  const activeProjectId = useCodingStore((s) => s.activeProjectId);
  const chatSessions = useCodingStore((s) => s.chatSessions);
  const activeSessionId = useCodingStore((s) => s.activeSessionId);
  const files = useCodingStore((s) => s.live.files);
  const createVpsProject = useCodingStore((s) => s.createVpsProject);
  const switchVpsProject = useCodingStore((s) => s.switchVpsProject);
  const deployActiveProject = useCodingStore((s) => s.deployActiveProject);
  const addProjectEnvVar = useCodingStore((s) => s.addProjectEnvVar);
  const removeProjectEnvVar = useCodingStore((s) => s.removeProjectEnvVar);
  const toggleProjectStatus = useCodingStore((s) => s.toggleProjectStatus);
  const createNewChatSession = useCodingStore((s) => s.createNewChatSession);
  const selectChatSession = useCodingStore((s) => s.selectChatSession);
  const togglePinChatSession = useCodingStore((s) => s.togglePinChatSession);
  const archiveChatSession = useCodingStore((s) => s.archiveChatSession);
  const deleteChatSession = useCodingStore((s) => s.deleteChatSession);
  const setEnginesModalOpen = useCodingStore((s) => s.setEnginesModalOpen);
  const openDevPack = useCodingStore((s) => s.openDevPack);
  const pushMessage = useCodingStore((s) => s.pushMessage);

  const [creatingProj, setCreatingProj] = useState(false);
  const [newProjName, setNewProjName] = useState("");
  const [projectsExpanded, setProjectsExpanded] = useState(true);
  const [convosExpanded, setConvosExpanded] = useState(true);
  const [vpsDrawerOpen, setVpsDrawerOpen] = useState(false);
  const [envKey, setEnvKey] = useState("");
  const [envVal, setEnvVal] = useState("");
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [sessionMenuId, setSessionMenuId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };

  if (docked && !desktopOpen) return null;
  if (!docked && !mobileOpen) return null;

  const activeProj = projects.find((p) => p.id === activeProjectId) ?? projects[0];
  const activeEnvVars = activeProj?.envVars ?? [];
  const isPro = experienceMode === "pro";

  const visibleSessions = chatSessions.filter((s) => !s.archived);
  const standaloneSessions = visibleSessions.filter((s) => s.projectId === null);

  const handleCreateProject = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newProjName.trim();
    if (!cleaned) return;
    const created = createVpsProject(cleaned);
    createNewChatSession(created.id, `Build ${created.name}`);
    void fetch("/api/coding/live/workspace", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create_project", name: cleaned }),
    }).catch(() => {});
    setNewProjName("");
    setCreatingProj(false);
    showToast(`Created ${created.name}`);
  };

  const handleSelectProject = (projectId: string) => {
    const target = switchVpsProject(projectId);
    if (!target) return;
    if (mode === "live") {
      onSelectLiveProject?.(target.slug);
    } else if (!target.snapshot && target.demoId) {
      onSelectProjectDemo(target.demoId);
    }
  };

  const handleAddEnv = (e: React.FormEvent) => {
    e.preventDefault();
    if (!envKey.trim() || !envVal.trim()) return;
    addProjectEnvVar(envKey, envVal);
    setEnvKey("");
    setEnvVal("");
  };

  const handleDownloadZip = async () => {
    const count = await downloadProjectAsZip(activeProj?.slug ?? "gyra-app", files);
    showToast(`Exported ${count} files as .zip`);
  };

  const handleCloudSync = async () => {
    const res = await syncProjectToSupabaseCloud(activeProj?.slug ?? "gyra-app", files);
    showToast(res.reason);
  };

  const handleDeploy = () => {
    const url = deployActiveProject();
    showToast(`Published ${url}`);
    pushMessage({
      id: `dep-${Date.now()}`,
      role: "assistant",
      timestamp: new Date().toTimeString().slice(0, 8),
      text: `Published \`${activeProj?.name}\` live to \`${url}\`.`,
    });
  };

  const sidebarContent = (
    <aside
      className={`flex h-full flex-col bg-[#0E0E10] text-zinc-200 ${
        docked
          ? "w-[256px] shrink-0 border-r border-white/[0.07]"
          : "relative z-10 w-[min(86vw,300px)] border-r border-white/10 shadow-2xl"
      }`}
    >
      {/* Top Brand Header (`Vinsin` + Collapse toggle) */}
      <div className="flex h-12 shrink-0 items-center justify-between px-3.5">
        <div className="flex items-center gap-2">
          <div className="grid h-6 w-6 place-items-center rounded-md border border-white/12 bg-[#17171B] font-mono text-[11px] font-bold text-zinc-100">
            G
          </div>
          <span className="text-[14px] font-semibold tracking-tight text-zinc-100">
            Vinsin
          </span>
        </div>

        <ActionHint
          title="Collapse sidebar"
          description="Hide the projects and chat sessions rail for more screen space."
          side="bottom"
          align="right"
        >
          <button
            type="button"
            onClick={() => (docked ? setDesktopOpen(false) : setMobileOpen(false))}
            aria-label="Close sidebar"
            className="rounded-lg border border-transparent p-1.5 text-zinc-500 hover:border-white/10 hover:bg-white/[0.06] hover:text-zinc-100 transition-all cursor-pointer"
          >
            {docked ? <PanelLeftClose className="h-4 w-4" /> : <X className="h-4 w-4" />}
          </button>
        </ActionHint>
      </div>

      {/* Primary `+ New Conversation` Button (matches Screenshot 1 & 5) */}
      <div className="px-3 pb-2.5">
        <ActionHint
          title="Start a new chat"
          description="Opens a clean conversation inside your active project without deleting previous chats."
          side="bottom"
          align="left"
          className="w-full"
        >
          <button
            type="button"
            onClick={() => createNewChatSession(activeProjectId, "New Conversation")}
            className="flex w-full items-center gap-2 rounded-xl border border-white/[0.09] bg-[#16161A] px-3 py-2 text-[12.5px] font-medium text-zinc-100 hover:border-white/18 hover:bg-[#1D1D23] active:scale-[0.99] transition-all cursor-pointer"
          >
            <MessageSquarePlus className="h-3.5 w-3.5 text-zinc-400" />
            <span>New Conversation</span>
          </button>
        </ActionHint>
      </div>

      {/* Scrollable Projects & Nested Chat Sessions Tree */}
      <div className="flex-1 overflow-y-auto px-2.5 py-1 space-y-4 gyra-scroll">
        {/* Projects Section */}
        <div className="space-y-1">
          <div className="flex items-center justify-between px-1.5 py-1">
            <button
              type="button"
              onClick={() => setProjectsExpanded((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 hover:text-zinc-300 cursor-pointer"
            >
              <span>{isPro ? "Projects" : "My Apps"}</span>
              {projectsExpanded ? (
                <ChevronDown className="h-3 w-3" />
              ) : (
                <ChevronRight className="h-3 w-3" />
              )}
            </button>

            <ActionHint
              title={isPro ? "New isolated project" : "Create new app"}
              description="Creates a separate folder so your new app never conflicts with existing projects."
              side="bottom"
              align="right"
            >
              <button
                type="button"
                onClick={() => setCreatingProj((v) => !v)}
                aria-label="New project"
                className="rounded-md p-1 text-zinc-500 hover:bg-white/[0.07] hover:text-zinc-100 transition-colors cursor-pointer"
              >
                <FolderPlus className="h-3.5 w-3.5" />
              </button>
            </ActionHint>
          </div>

          {creatingProj && (
            <form
              onSubmit={handleCreateProject}
              className="mx-1 mb-2 rounded-xl border border-white/10 bg-[#141418] p-2 space-y-2"
            >
              <input
                type="text"
                value={newProjName}
                onChange={(e) => setNewProjName(e.target.value)}
                placeholder="app-name (e.g. portfolio)"
                autoFocus
                className="w-full rounded-lg border border-white/10 bg-[#0B0B0D] px-2.5 py-1.5 font-mono text-[11.5px] text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-sky-400/50"
              />
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setCreatingProj(false)}
                  className="rounded-md px-2 py-1 text-[11px] text-zinc-400 hover:text-zinc-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-md bg-zinc-100 px-2.5 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-white cursor-pointer"
                >
                  Create
                </button>
              </div>
            </form>
          )}

          {projectsExpanded &&
            projects.map((proj) => {
              const isProjActive = proj.id === activeProjectId;
              const projSessions = visibleSessions
                .filter((s) => s.projectId === proj.id)
                .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));

              return (
                <div key={proj.id} className="space-y-0.5">
                  {/* Project Folder Row */}
                  <div
                    className={`group flex items-center justify-between gap-1 rounded-lg border px-2 py-1.5 transition-all ${
                      isProjActive
                        ? "border-white/[0.08] bg-white/[0.05] text-zinc-100"
                        : "border-transparent text-zinc-400 hover:border-white/[0.06] hover:bg-white/[0.04] hover:text-zinc-200"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectProject(proj.id)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
                    >
                      <Folder
                        className={`h-3.5 w-3.5 shrink-0 ${
                          isProjActive ? "text-zinc-200" : "text-zinc-500"
                        }`}
                      />
                      <span className="truncate text-[12px] font-medium">
                        {proj.name}
                      </span>
                    </button>

                    <div className="flex items-center gap-0.5 shrink-0">
                      {isPro && (
                        <span className="font-mono text-[9.5px] text-zinc-600 tabular-nums mr-0.5">
                          :{proj.port}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => createNewChatSession(proj.id, "New Conversation")}
                        title={`New chat in ${proj.name}`}
                        aria-label={`New chat in ${proj.name}`}
                        className="rounded p-0.5 text-zinc-500 opacity-70 hover:bg-white/10 hover:text-zinc-100 hover:opacity-100 cursor-pointer"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  {/* Nested Chat Sessions under this Project (matches Screenshot 1) */}
                  {projSessions.length > 0 && (
                    <div className="ml-3 space-y-0.5 border-l border-white/[0.06] pl-2">
                      {projSessions.map((sess) => {
                        const isSessActive = sess.id === activeSessionId;
                        return (
                          <div
                            key={sess.id}
                            className={`group relative flex items-center justify-between gap-1.5 rounded-lg border px-2 py-1.5 transition-all ${
                              isSessActive
                                ? "border-white/[0.09] bg-[#1B1B20] text-zinc-100"
                                : "border-transparent text-zinc-400 hover:border-white/[0.06] hover:bg-white/[0.04] hover:text-zinc-200"
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => selectChatSession(sess.id)}
                              className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left cursor-pointer"
                            >
                              <span className="inline-flex items-center gap-1.5 min-w-0">
                                {sess.pinned && (
                                  <Pin className="h-2.5 w-2.5 text-amber-400 shrink-0" />
                                )}
                                <span className="truncate text-[12px]">
                                  {sess.title}
                                </span>
                              </span>
                              <span className="inline-flex items-center gap-1.5 shrink-0">
                                <span className="font-mono text-[10px] text-zinc-600 tabular-nums">
                                  {sess.updatedAt}
                                </span>
                                {isSessActive && (
                                  <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
                                )}
                              </span>
                            </button>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSessionMenuId((cur) => (cur === sess.id ? null : sess.id));
                              }}
                              aria-label="Conversation options"
                              className="rounded p-0.5 text-zinc-600 opacity-0 group-hover:opacity-100 hover:bg-white/10 hover:text-zinc-200 transition-opacity cursor-pointer"
                            >
                              <MoreHorizontal className="h-3 w-3" />
                            </button>

                            {sessionMenuId === sess.id && (
                              <div className="absolute right-1 top-[calc(100%+2px)] z-30 w-32 rounded-lg border border-white/12 bg-[#16161B] p-1 shadow-xl text-[11px]">
                                <button
                                  type="button"
                                  onClick={() => {
                                    togglePinChatSession(sess.id);
                                    setSessionMenuId(null);
                                  }}
                                  className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-zinc-300 hover:bg-white/[0.07] cursor-pointer"
                                >
                                  <Pin className="h-3 w-3" />
                                  {sess.pinned ? "Unpin" : "Pin"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    archiveChatSession(sess.id);
                                    setSessionMenuId(null);
                                  }}
                                  className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-zinc-300 hover:bg-white/[0.07] cursor-pointer"
                                >
                                  <Archive className="h-3 w-3" /> Archive
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    deleteChatSession(sess.id);
                                    setSessionMenuId(null);
                                  }}
                                  className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                                >
                                  <Trash2 className="h-3 w-3" /> Delete
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
        </div>

        {/* Standalone Quick Conversations Section (matches Screenshot 1 bottom) */}
        <div className="space-y-1">
          <div className="flex items-center justify-between px-1.5 py-1">
            <button
              type="button"
              onClick={() => setConvosExpanded((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 hover:text-zinc-300 cursor-pointer"
            >
              <span>Conversations</span>
              {convosExpanded ? (
                <ChevronDown className="h-3 w-3" />
              ) : (
                <ChevronRight className="h-3 w-3" />
              )}
            </button>
            <button
              type="button"
              onClick={() => createNewChatSession(null, "Quick Chat")}
              title="New standalone conversation"
              className="rounded p-1 text-zinc-500 hover:bg-white/[0.07] hover:text-zinc-100 cursor-pointer"
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>

          {convosExpanded &&
            (standaloneSessions.length === 0 ? (
              <div className="px-2 py-1 text-[11px] text-zinc-600">
                Quick chats appear here
              </div>
            ) : (
              standaloneSessions.map((sess) => (
                <button
                  key={sess.id}
                  type="button"
                  onClick={() => selectChatSession(sess.id)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2 py-1.5 text-left text-[12px] transition-all cursor-pointer ${
                    sess.id === activeSessionId
                      ? "border-white/[0.09] bg-[#1B1B20] text-zinc-100"
                      : "border-transparent text-zinc-400 hover:border-white/[0.06] hover:bg-white/[0.04] hover:text-zinc-200"
                  }`}
                >
                  <span className="truncate">{sess.title}</span>
                  <span className="font-mono text-[10px] text-zinc-600 tabular-nums shrink-0">
                    {sess.updatedAt}
                  </span>
                </button>
              ))
            ))}
        </div>

        {/* Collapsible VPS Ports & .env.local Drawer (Pro Mode or when clicked from bottom pill) */}
        {vpsDrawerOpen && (
          <div className="rounded-xl border border-white/[0.08] bg-[#121216] p-2.5 space-y-2.5">
            <div className="flex items-center justify-between text-[11px] font-medium text-zinc-300">
              <span className="inline-flex items-center gap-1.5">
                <Server className="h-3.5 w-3.5 text-sky-400" />
                {isPro ? "VPS & Secrets" : "Export & Publish"}
              </span>
              <button
                type="button"
                onClick={() => setVpsDrawerOpen(false)}
                className="text-zinc-500 hover:text-zinc-200 cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => void handleDownloadZip()}
                className="flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-[#18181D] py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-[#222229] cursor-pointer"
              >
                <Download className="h-3 w-3" /> ZIP
              </button>
              <button
                type="button"
                onClick={() => void handleCloudSync()}
                className="flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-[#18181D] py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-[#222229] cursor-pointer"
              >
                <CloudUpload className="h-3 w-3 text-sky-400" /> Cloud Save
              </button>
            </div>

            <button
              type="button"
              onClick={handleDeploy}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-zinc-100 py-1.5 text-[11.5px] font-semibold text-zinc-950 hover:bg-white cursor-pointer"
            >
              <Rocket className="h-3.5 w-3.5" />
              Publish {activeProj?.name}
            </button>

            {isPro && (
              <div className="space-y-1.5 border-t border-white/[0.06] pt-2">
                <div className="flex items-center justify-between font-mono text-[10px] text-zinc-500">
                  <span className="inline-flex items-center gap-1">
                    <KeyRound className="h-3 w-3 text-amber-400" /> .env.local ({activeEnvVars.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => activeProj && toggleProjectStatus(activeProj.id)}
                    className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300 cursor-pointer"
                  >
                    <Power className="h-2.5 w-2.5" /> :{activeProj?.port}
                  </button>
                </div>

                {activeEnvVars.map((item) => {
                  const shown = Boolean(revealedIds[item.id]);
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-1 rounded border border-white/[0.06] bg-[#0B0B0D] px-2 py-1 font-mono text-[10px]"
                    >
                      <span className="truncate text-zinc-300">
                        {item.key}={shown ? item.value : "••••••"}
                      </span>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedIds((p) => ({ ...p, [item.id]: !p[item.id] }))
                          }
                          className="p-0.5 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                        >
                          {shown ? <EyeOff className="h-2.5 w-2.5" /> : <Eye className="h-2.5 w-2.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => removeProjectEnvVar(item.id)}
                          className="p-0.5 text-zinc-500 hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="h-2.5 w-2.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}

                <form onSubmit={handleAddEnv} className="flex gap-1">
                  <input
                    type="text"
                    value={envKey}
                    onChange={(e) => setEnvKey(e.target.value)}
                    placeholder="KEY"
                    className="w-1/2 rounded border border-white/10 bg-[#0B0B0D] px-1.5 py-1 font-mono text-[10px] text-zinc-100 outline-none"
                  />
                  <input
                    type="password"
                    value={envVal}
                    onChange={(e) => setEnvVal(e.target.value)}
                    placeholder="val"
                    className="w-1/2 rounded border border-white/10 bg-[#0B0B0D] px-1.5 py-1 font-mono text-[10px] text-zinc-100 outline-none"
                  />
                  <button
                    type="submit"
                    className="rounded bg-zinc-200 px-1.5 text-zinc-950 cursor-pointer"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                </form>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Anchored Footer (`Settings` + Connected VPS/Cloud Pill — matches Screenshot 1 & 5) */}
      <div className="shrink-0 border-t border-white/[0.06] p-2.5 space-y-1.5">
        {toast && (
          <div className="flex items-center gap-1.5 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1.5 font-mono text-[10px] text-emerald-300">
            <CheckCircle2 className="h-3 w-3 shrink-0" />
            <span className="truncate">{toast}</span>
          </div>
        )}

        <ActionHint
          title="Dev Pack & Connectors"
          description="Connect MCP servers, link GitHub repos & PRs, install npm packages, and manage isolated project secrets."
          side="top"
          align="left"
          className="w-full"
        >
          <button
            type="button"
            onClick={() => openDevPack("mcp")}
            className="flex w-full items-center justify-between gap-2 rounded-lg border border-transparent px-2.5 py-1.5 text-[12px] text-zinc-300 hover:border-white/[0.08] hover:bg-white/[0.05] hover:text-white transition-all cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <Plug className="h-3.5 w-3.5 text-sky-400" />
              <span>Dev Pack &amp; MCP</span>
            </span>
            <span className="rounded border border-white/10 bg-white/[0.05] px-1.5 py-0.5 font-mono text-[9.5px] text-zinc-400">
              Git · MCP
            </span>
          </button>
        </ActionHint>

        <ActionHint
          title="Settings & AI Engines"
          description="Manage your model API key, workspace runtime updates, and preferences."
          side="top"
          align="left"
          className="w-full"
        >
          <button
            type="button"
            onClick={() => setEnginesModalOpen(true)}
            className="flex w-full items-center gap-2 rounded-lg border border-transparent px-2.5 py-1.5 text-[12px] text-zinc-400 hover:border-white/[0.08] hover:bg-white/[0.05] hover:text-zinc-100 transition-all cursor-pointer"
          >
            <Settings className="h-3.5 w-3.5" />
            <span>Settings</span>
          </button>
        </ActionHint>

        <ActionHint
          title="Storage, Export & Publish"
          description="Download your project as ZIP, sync to Vinsin Cloud Storage, publish live, or manage VPS ports & .env secrets."
          side="top"
          align="left"
          className="w-full"
        >
          <button
            type="button"
            onClick={() => setVpsDrawerOpen((v) => !v)}
            className="flex w-full items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#141418] px-2.5 py-1.5 text-left hover:border-white/16 hover:bg-[#1A1A20] transition-all cursor-pointer"
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <span className="h-2 w-2 rounded-full bg-emerald-400 shrink-0" />
              <span className="truncate font-mono text-[11px] text-zinc-300">
                {activeProj?.name ?? "gyra-vps"}
              </span>
            </span>
            <ChevronDown
              className={`h-3 w-3 text-zinc-500 shrink-0 transition-transform ${
                vpsDrawerOpen ? "rotate-180" : ""
              }`}
            />
          </button>
        </ActionHint>
      </div>
    </aside>
  );

  if (docked) {
    return sidebarContent;
  }

  return (
    <div className="fixed inset-0 z-50 flex">
      <div
        onClick={() => setMobileOpen(false)}
        className="fixed inset-0 bg-black/70"
        aria-hidden="true"
      />
      {sidebarContent}
    </div>
  );
}
