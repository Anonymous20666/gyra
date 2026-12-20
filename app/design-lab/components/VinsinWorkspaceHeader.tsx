"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Blocks,
  Cpu,
  FolderCode,
  FolderKanban,
  GitPullRequest,
  Home,
  Maximize2,
  Minimize2,
  Moon,
  MoreHorizontal,
  PanelLeft,
  PanelRight,
  Search,
  Settings,
  Share2,
  Sun,
} from "lucide-react";
import { VinsinLockup } from "@/app/components/VinsinBrand";
import type { SandboxRuntimeStatus } from "../data/prototypeEngine";

export type WorkspaceHeaderSurface = "workspace" | "dashboard" | "projects";
export type WorkspaceHeaderLayout = "chat" | "stage" | "split";

export interface VinsinWorkspaceHeaderProps {
  dark: boolean;
  surface: WorkspaceHeaderSurface;
  projectName: string;
  conversationTitle?: string;
  explorerOpen: boolean;
  workspaceLayout: WorkspaceHeaderLayout;
  sandboxStatus?: SandboxRuntimeStatus;
  agentRunning?: boolean;
  changedFilesCount?: number;
  onClickBrand: () => void;
  onToggleSidebar: () => void;
  onOpenProjectSwitcher?: () => void;
  onToggleWorkspacePanel: () => void;
  onToggleExpandWorkspace: () => void;
  onOpenSharePreview: () => void;
  onOpenModelManager: () => void;
  onOpenSearchPalette: () => void;
  onOpenGitShip: () => void;
  onOpenConnectors: () => void;
  onToggleSurface: () => void;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
}

/**
 * Reusable Vinsin application header for the coding workspace.
 * Enforces four disciplined visual groups without clutter or competing hierarchy:
 *   1. Brand identity   — Geometric Vinsin monogram + engineered wordmark
 *   2. Workspace context — Project switcher with subtle icon + live state (+ thread breadcrumb on md+)
 *   3. Workspace controls — Sidebar toggle, workspace panel & layout controls
 *   4. Additional actions — Share & structured overflow menu
 */
export function VinsinWorkspaceHeader({
  dark,
  surface,
  projectName,
  conversationTitle,
  explorerOpen,
  workspaceLayout,
  sandboxStatus = "running",
  agentRunning = false,
  changedFilesCount = 0,
  onClickBrand,
  onToggleSidebar,
  onOpenProjectSwitcher: _onOpenProjectSwitcher,
  onToggleWorkspacePanel,
  onToggleExpandWorkspace,
  onOpenSharePreview,
  onOpenModelManager,
  onOpenSearchPalette,
  onOpenGitShip,
  onOpenConnectors,
  onToggleSurface,
  onToggleTheme,
  onOpenSettings,
}: VinsinWorkspaceHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  void _onOpenProjectSwitcher;

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  const workspaceLabel =
    surface === "dashboard"
      ? "Dashboard"
      : surface === "projects"
        ? "Projects"
        : projectName;

  // Matte architectural surfaces — deep obsidian dark, crisp neutral light, zero glassmorphism
  const headerSurface = dark
    ? "bg-[#090A0D] border-white/[0.075] text-[#F4F5F7]"
    : "bg-[#FFFFFF] border-black/[0.08] text-[#0C0E12]";

  const dividerColor = dark ? "bg-white/[0.11]" : "bg-black/[0.10]";
  const mutedText = dark ? "text-[#8B919E]" : "text-[#5C6370]";
  const subtleText = dark ? "text-[#636A77]" : "text-[#848B98]";

  const iconBtnBase =
    "inline-flex items-center justify-center rounded-[7px] cursor-pointer transition-colors duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-offset-1";

  const iconBtnIdle = dark
    ? "text-[#9096A3] hover:bg-white/[0.06] hover:text-[#F4F5F7] focus-visible:ring-white/30 focus-visible:ring-offset-[#090A0D]"
    : "text-[#555C68] hover:bg-black/[0.05] hover:text-[#0C0E12] focus-visible:ring-black/25 focus-visible:ring-offset-white";

  const iconBtnActive = dark
    ? "bg-white/[0.10] text-[#F4F5F7] ring-1 ring-inset ring-white/[0.10] focus-visible:ring-white/30 focus-visible:ring-offset-[#090A0D]"
    : "bg-black/[0.07] text-[#0C0E12] ring-1 ring-inset ring-black/[0.09] focus-visible:ring-black/25 focus-visible:ring-offset-white";

  const controlBtn = dark
    ? "border-white/[0.09] bg-[#121318] text-[#D4D7DF] hover:border-white/[0.16] hover:bg-[#171920] hover:text-white"
    : "border-black/[0.10] bg-[#F5F6F8] text-[#272B33] hover:border-black/[0.18] hover:bg-[#ECEEF2] hover:text-[#0C0E12]";

  const controlBtnActive = dark
    ? "border-white/[0.16] bg-[#1A1C23] text-[#F4F5F7] hover:bg-[#20232C]"
    : "border-black/[0.16] bg-[#E8EAEF] text-[#0C0E12] hover:bg-[#DFE2E8]";

  const menuSurface = dark
    ? "border-white/[0.09] bg-[#111216] text-[#E3E5EB] shadow-[0_18px_42px_rgba(0,0,0,0.62)]"
    : "border-black/[0.09] bg-white text-[#181A20] shadow-[0_14px_34px_rgba(12,14,18,0.12)]";

  const menuItemHover = dark ? "hover:bg-white/[0.06]" : "hover:bg-black/[0.045]";
  const menuDivider = dark ? "border-white/[0.07]" : "border-black/[0.07]";

  const statusDotClass = agentRunning
    ? "bg-[#60A5FA]"
    : sandboxStatus === "running"
      ? "bg-[#34D399]"
      : sandboxStatus === "warm"
        ? "bg-[#FBBF24]"
        : dark
          ? "bg-zinc-600"
          : "bg-zinc-400";

  const statusLabel = agentRunning
    ? "Running"
    : sandboxStatus === "running"
      ? "Sandbox ready"
      : sandboxStatus === "warm"
        ? "Warming"
        : "Idle";

  return (
    <header
      data-testid="vinsin-workspace-header"
      className={`relative z-30 flex h-11 sm:h-12 w-full max-w-[100vw] shrink-0 items-center justify-between gap-2 border-b px-3 sm:px-4 ${headerSurface}`}
    >
      {/* LEFT REGION: Group 1 (Brand Identity + Sidebar Toggle) + Separator + Group 2 (Workspace Identity) */}
      <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2 overflow-hidden">
        {/* Group 1: Vinsin Brand Identity */}
        <button
          type="button"
          onClick={onClickBrand}
          aria-label="Vinsin Workspace Home"
          className={`inline-flex shrink-0 items-center rounded-[7px] px-1 py-1 -ml-1 cursor-pointer transition-opacity duration-150 hover:opacity-90 focus-visible:outline-none focus-visible:ring-1 ${
            dark ? "focus-visible:ring-white/30" : "focus-visible:ring-black/25"
          }`}
        >
          <VinsinLockup
            size="sm"
            markSize={22}
            tone={dark ? "dark" : "light"}
          />
        </button>

        {/* Conversations / Chats sidebar toggle right beside Vinsin */}
        {surface === "workspace" && (
          <button
            type="button"
            data-testid="header-sidebar-toggle"
            onClick={onToggleSidebar}
            title={
              explorerOpen
                ? "Hide chats sidebar (⌘B)"
                : "Show chats sidebar (⌘B)"
            }
            aria-label={
              explorerOpen
                ? "Hide chats sidebar"
                : "Show chats sidebar"
            }
            aria-pressed={explorerOpen}
            className={`${iconBtnBase} h-8 w-8 sm:h-7 sm:w-7 shrink-0 ${
              explorerOpen ? iconBtnActive : iconBtnIdle
            }`}
          >
            <PanelLeft className="h-[15px] w-[15px] sm:h-3.5 sm:w-3.5" strokeWidth={1.75} />
          </button>
        )}

        {/* Crisp structural hairline separating Brand from Workspace */}
        <span
          role="separator"
          aria-orientation="vertical"
          className={`h-4 w-px shrink-0 ${dividerColor}`}
        />

        {/* Group 2: Workspace Identity (tapping opens Chats sidebar cleanly without keyboard popup) */}
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2 overflow-hidden">
          <button
            type="button"
            onClick={onToggleSidebar}
            title={`Active workspace: ${workspaceLabel} — click to open chats`}
            aria-label={`Active workspace: ${workspaceLabel}. Open chats sidebar`}
            className={`group inline-flex min-w-0 max-w-[165px] sm:max-w-[220px] items-center gap-1.5 rounded-[7px] px-1.5 py-1 text-[12.5px] font-medium cursor-pointer transition-colors duration-150 focus-visible:outline-none focus-visible:ring-1 ${
              dark
                ? "text-[#D4D7DF] hover:bg-white/[0.06] hover:text-white focus-visible:ring-white/30"
                : "text-[#2A2F38] hover:bg-black/[0.045] hover:text-[#0C0E12] focus-visible:ring-black/25"
            }`}
          >
            <FolderCode
              aria-hidden="true"
              className={`h-3.5 w-3.5 shrink-0 transition-colors ${
                dark
                  ? "text-[#7A8291] group-hover:text-[#A9B1C0]"
                  : "text-[#6D7584] group-hover:text-[#2A2F38]"
              }`}
              strokeWidth={1.75}
            />
            <span className="truncate leading-none">{workspaceLabel}</span>
          </button>

          {surface === "workspace" && conversationTitle && (
            <>
              <span
                aria-hidden="true"
                className={`hidden md:inline-block shrink-0 select-none text-[12px] ${subtleText}`}
              >
                /
              </span>
              <span
                title={conversationTitle}
                className={`hidden md:inline-block truncate max-w-[200px] lg:max-w-[280px] text-[12.5px] font-normal leading-none ${mutedText}`}
              >
                {conversationTitle}
              </span>
            </>
          )}
        </div>
      </div>

      {/* RIGHT REGION: Group 3 (Workspace Controls) + Separator + Group 4 (Additional Actions) */}
      <div
        role="toolbar"
        aria-label="Workspace controls and actions"
        className="flex shrink-0 items-center gap-1 sm:gap-1.5"
      >
        {/* Subtle live environment status indicator (desktop lg+ only, zero clutter on mobile) */}
        {surface === "workspace" && (
          <div
            title={statusLabel}
            className={`hidden lg:inline-flex items-center gap-1.5 rounded-[7px] px-2 py-1 text-[11px] font-medium select-none ${mutedText}`}
          >
            <span
              aria-hidden="true"
              className={`h-[6px] w-[6px] shrink-0 rounded-full ${statusDotClass} ${
                agentRunning ? "animate-pulse" : ""
              }`}
            />
            <span className="leading-none whitespace-nowrap">{statusLabel}</span>
          </div>
        )}

        {/* Group 3: Panel & Layout Controls */}
        {surface === "workspace" && (
          <div
            role="group"
            aria-label="Workspace panels"
            className="hidden md:flex items-center gap-1"
          >
            {workspaceLayout !== "chat" && (
              <button
                type="button"
                onClick={onToggleExpandWorkspace}
                title={
                  workspaceLayout === "stage"
                    ? "Return to split view"
                    : "Expand workspace full width"
                }
                aria-label={
                  workspaceLayout === "stage"
                    ? "Return to split view"
                    : "Expand workspace full width"
                }
                aria-pressed={workspaceLayout === "stage"}
                className={`${iconBtnBase} hidden md:inline-flex h-7 w-7 ${
                  workspaceLayout === "stage" ? iconBtnActive : iconBtnIdle
                }`}
              >
                {workspaceLayout === "stage" ? (
                  <Minimize2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                ) : (
                  <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                )}
              </button>
            )}

            <button
              type="button"
              onClick={onToggleWorkspacePanel}
              title={
                workspaceLayout === "chat"
                  ? "Open workspace panel (⌘.)"
                  : "Close workspace panel (⌘.)"
              }
              aria-label={
                workspaceLayout === "chat"
                  ? "Open workspace panel"
                  : "Close workspace panel"
              }
              aria-pressed={workspaceLayout !== "chat"}
              className={`hidden md:inline-flex h-7 items-center gap-1.5 rounded-[7px] border px-2.5 text-[11.5px] font-medium cursor-pointer transition-colors duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-1 ${
                workspaceLayout !== "chat" ? controlBtnActive : controlBtn
              } ${dark ? "focus-visible:ring-white/30" : "focus-visible:ring-black/25"}`}
            >
              <PanelRight className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Workspace</span>
              {changedFilesCount > 0 && (
                <span
                  className={`font-mono text-[10px] tabular-nums ${
                    dark ? "text-[#9AA3B2]" : "text-[#5C6370]"
                  }`}
                >
                  {changedFilesCount}
                </span>
              )}
            </button>
          </div>
        )}

        {/* Hairline separator between Panel Controls and Actions on sm+ */}
        <span
          role="separator"
          aria-orientation="vertical"
          className={`hidden sm:block mx-0.5 h-4 w-px shrink-0 ${dividerColor}`}
        />

        {/* Group 4: Additional Actions (Share + Structured Overflow Menu) */}
        <div
          role="group"
          aria-label="Workspace actions"
          className="flex items-center gap-1"
        >
          <button
            type="button"
            onClick={onOpenSharePreview}
            title="Share workspace"
            aria-label="Share workspace"
            className={`hidden sm:inline-flex h-7 items-center gap-1.5 rounded-[7px] border px-2.5 text-[11.5px] font-medium cursor-pointer transition-colors duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-1 ${controlBtn} ${
              dark ? "focus-visible:ring-white/30" : "focus-visible:ring-black/25"
            }`}
          >
            <Share2 className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Share</span>
          </button>

          <div ref={menuContainerRef} className="relative">
            <button
              type="button"
              data-testid="header-more-menu-btn"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label="Workspace tools and menu"
              title="More actions"
              className={`${iconBtnBase} h-8 w-8 sm:h-7 sm:w-7 ${
                menuOpen ? iconBtnActive : iconBtnIdle
              }`}
            >
              <MoreHorizontal className="h-4 w-4" strokeWidth={1.8} />
            </button>

            {menuOpen && (
              <div
                role="menu"
                aria-label="Workspace actions menu"
                data-testid="header-more-menu"
                className={`absolute right-0 top-[calc(100%+7px)] z-[80] w-60 overflow-hidden rounded-xl border p-1.5 ${menuSurface}`}
              >
                <div
                  className={`px-2.5 pt-1 pb-1 text-[10px] font-medium uppercase tracking-[0.08em] select-none ${subtleText}`}
                >
                  Workspace
                </div>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenModelManager();
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] cursor-pointer transition-colors ${menuItemHover}`}
                >
                  <span className="inline-flex items-center gap-2.5">
                    <Cpu className="h-3.5 w-3.5 opacity-75" strokeWidth={1.75} />
                    <span>Model Providers</span>
                  </span>
                  <span className={`font-mono text-[10px] ${subtleText}`}>API</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenSearchPalette();
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] cursor-pointer transition-colors ${menuItemHover}`}
                >
                  <span className="inline-flex items-center gap-2.5">
                    <Search className="h-3.5 w-3.5 opacity-75" strokeWidth={1.75} />
                    <span>Search files &amp; actions</span>
                  </span>
                  <span className={`font-mono text-[10px] ${subtleText}`}>⌘K</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenGitShip();
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[12px] cursor-pointer transition-colors ${menuItemHover}`}
                >
                  <GitPullRequest className="h-3.5 w-3.5 opacity-75" strokeWidth={1.75} />
                  <span>Git &amp; Deploy</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenConnectors();
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[12px] cursor-pointer transition-colors ${menuItemHover}`}
                >
                  <Blocks className="h-3.5 w-3.5 opacity-75" strokeWidth={1.75} />
                  <span>Integrations &amp; MCP</span>
                </button>

                <div className={`my-1.5 border-t ${menuDivider}`} />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onToggleSurface();
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[12px] cursor-pointer transition-colors ${menuItemHover}`}
                >
                  {surface === "workspace" ? (
                    <Home className="h-3.5 w-3.5 opacity-75" strokeWidth={1.75} />
                  ) : (
                    <FolderKanban className="h-3.5 w-3.5 opacity-75" strokeWidth={1.75} />
                  )}
                  <span>{surface === "workspace" ? "All Projects" : "Back to Studio"}</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenSharePreview();
                  }}
                  className={`sm:hidden flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[12px] cursor-pointer transition-colors ${menuItemHover}`}
                >
                  <Share2 className="h-3.5 w-3.5 opacity-75" strokeWidth={1.75} />
                  <span>Share workspace</span>
                </button>

                <div className={`my-1.5 border-t ${menuDivider}`} />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onToggleTheme();
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[12px] cursor-pointer transition-colors ${menuItemHover}`}
                >
                  {dark ? (
                    <Sun className="h-3.5 w-3.5 opacity-75" strokeWidth={1.75} />
                  ) : (
                    <Moon className="h-3.5 w-3.5 opacity-75" strokeWidth={1.75} />
                  )}
                  <span>{dark ? "Light theme" : "Dark theme"}</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenSettings();
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[12px] cursor-pointer transition-colors ${menuItemHover}`}
                >
                  <Settings className="h-3.5 w-3.5 opacity-75" strokeWidth={1.75} />
                  <span>Settings</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}

export default VinsinWorkspaceHeader;
