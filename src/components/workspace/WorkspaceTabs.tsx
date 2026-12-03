"use client";

import {
  Code2,
  Database,
  Download,
  Eye,
  FileDiff,
  Globe,
  Kanban,
  Swords,
  Terminal,
  Undo2,
} from "lucide-react";
import type { WorkspaceTab } from "@/src/lib/demoTypes";
import { downloadProjectAsZip } from "@/src/lib/projectStorage";
import { useCodingStore } from "@/src/lib/workspaceStore";
import { ActionHint } from "../antigravity/ActionHint";
import { LivePreviewPane } from "./LivePreviewPane";
import { CodeMirrorPane } from "./CodeMirrorPane";
import { DiffWorkspacePane } from "./DiffWorkspacePane";
import { AnsiTerminalPane } from "./AnsiTerminalPane";
import { SimulatedBrowserPane } from "./SimulatedBrowserPane";
import { KanbanBoardPane } from "./KanbanBoardPane";
import { DatabaseErdPane } from "./DatabaseErdPane";
import { ArenaDualPane } from "./ArenaDualPane";

const TAB_CONFIG: Record<
  WorkspaceTab,
  { label: string; hint: string; Icon: typeof Eye }
> = {
  preview: {
    label: "Preview",
    hint: "See and click your live app as it builds.",
    Icon: Eye,
  },
  code: {
    label: "Code",
    hint: "Browse folders and edit project files.",
    Icon: Code2,
  },
  diff: {
    label: "Diff",
    hint: "Review exact lines added or removed.",
    Icon: FileDiff,
  },
  terminal: {
    label: "Terminal",
    hint: "View live command logs and run shell commands.",
    Icon: Terminal,
  },
  browser: {
    label: "Browser",
    hint: "Browse live websites and hand control over to the AI.",
    Icon: Globe,
  },
  board: {
    label: "Board",
    hint: "Track parallel AI agents running simultaneously.",
    Icon: Kanban,
  },
  schema: {
    label: "Schema",
    hint: "Inspect visual database tables and SQL.",
    Icon: Database,
  },
  arena: {
    label: "Compare",
    hint: "Test Option A and Option B side-by-side.",
    Icon: Swords,
  },
};

export function WorkspaceTabs() {
  const scrubIndex = useCodingStore((s) => s.scrubIndex);
  const snapshot = useCodingStore((s) =>
    s.scrubIndex !== null && s.frames[s.scrubIndex]
      ? s.frames[s.scrubIndex].snapshot
      : s.live,
  );
  const activeTab = useCodingStore((s) => s.live.activeTab);
  const setActiveTab = useCodingStore((s) => s.setActiveTab);
  const experienceMode = useCodingStore((s) => s.experienceMode);
  const humanTakeover = useCodingStore((s) => s.humanTakeover);
  const framesCount = useCodingStore((s) => s.frames.length);
  const undoLastChange = useCodingStore((s) => s.undoLastChange);
  const vpsProjects = useCodingStore((s) => s.vpsProjects);
  const activeProjectId = useCodingStore((s) => s.activeProjectId);

  const activeProj = vpsProjects.find((p) => p.id === activeProjectId) ?? vpsProjects[0];
  const allTabs = snapshot.availableTabs;
  // Progressive disclosure: Simple Mode keeps only Preview, Code (and Compare if active); Pro Mode exposes everything
  const tabs =
    experienceMode === "simple"
      ? allTabs.filter((t) => t === "preview" || t === "code" || (t === "arena" && Boolean(snapshot.arenaState)))
      : allTabs;

  const effectiveTab = tabs.includes(activeTab) ? activeTab : tabs[0] ?? "preview";

  return (
    <section
      className={`flex h-full flex-col bg-[#09090B] transition-colors ${
        humanTakeover ? "ring-1 ring-inset ring-amber-400/50" : ""
      }`}
    >
      {/* Clean Tab Strip with Hover + Press-Hold ActionHints */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-white/[0.07] bg-[#0D0D10] px-2.5 overflow-x-auto">
        <div role="tablist" aria-label="Workspace views" className="flex items-center gap-1">
          {tabs.map((tabId) => {
            const { label, hint, Icon } = TAB_CONFIG[tabId];
            const isActive = effectiveTab === tabId;
            return (
              <ActionHint
                key={tabId}
                title={label}
                description={hint}
                side="bottom"
                align="left"
              >
                <button
                  role="tab"
                  type="button"
                  aria-selected={isActive}
                  onClick={() => setActiveTab(tabId)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11.5px] font-medium transition-all cursor-pointer shrink-0 active:scale-[0.98] ${
                    isActive
                      ? "bg-white/10 text-zinc-50 border border-white/12"
                      : "text-zinc-400 border border-transparent hover:border-white/[0.08] hover:bg-white/[0.05] hover:text-zinc-200"
                  }`}
                >
                  <Icon className={`h-3.5 w-3.5 ${isActive ? "text-sky-400" : "text-zinc-500"}`} />
                  <span>{label}</span>
                </button>
              </ActionHint>
            );
          })}
        </div>

        {/* Right Quick Actions: Undo + Download ZIP */}
        <div className="flex items-center gap-1 shrink-0">
          {framesCount > 1 && (
            <ActionHint
              title="Undo last change"
              description="Safely step back to the previous working version of your app."
              side="bottom"
              align="right"
            >
              <button
                type="button"
                onClick={() => undoLastChange()}
                className="inline-flex items-center gap-1 rounded-lg border border-transparent px-2 py-1 font-mono text-[10.5px] text-zinc-400 hover:border-white/10 hover:bg-white/[0.06] hover:text-zinc-100 transition-all cursor-pointer"
              >
                <Undo2 className="h-3 w-3" />
                <span className="hidden sm:inline">Undo</span>
              </button>
            </ActionHint>
          )}

          <ActionHint
            title="Download project ZIP"
            description="Export all files in this app as a clean .zip archive to your device."
            side="bottom"
            align="right"
          >
            <button
              type="button"
              onClick={() =>
                void downloadProjectAsZip(activeProj?.slug ?? "gyra-app", snapshot.files)
              }
              className="inline-flex items-center gap-1 rounded-lg border border-transparent px-2 py-1 font-mono text-[10.5px] text-zinc-400 hover:border-white/10 hover:bg-white/[0.06] hover:text-zinc-100 transition-all cursor-pointer"
            >
              <Download className="h-3 w-3" />
              <span className="hidden sm:inline">ZIP</span>
            </button>
          </ActionHint>

          {scrubIndex !== null && (
            <span className="hidden sm:inline rounded border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] text-amber-200">
              Frame #{scrubIndex + 1}
            </span>
          )}
        </div>
      </div>

      {/* Active Surface */}
      <div className="min-h-0 flex-1 overflow-hidden">
        {effectiveTab === "preview" && <LivePreviewPane />}
        {effectiveTab === "code" && <CodeMirrorPane />}
        {effectiveTab === "diff" && <DiffWorkspacePane />}
        {effectiveTab === "terminal" && <AnsiTerminalPane />}
        {effectiveTab === "browser" && <SimulatedBrowserPane />}
        {effectiveTab === "board" && <KanbanBoardPane />}
        {effectiveTab === "schema" && <DatabaseErdPane />}
        {effectiveTab === "arena" && <ArenaDualPane />}
      </div>
    </section>
  );
}
