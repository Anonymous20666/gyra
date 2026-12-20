"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Command,
  Hand,
  LayoutGrid,
  RotateCcw,
  Search,
  Zap,
} from "lucide-react";
import type { DemoMeta, WorkspaceTab } from "@/src/lib/demoTypes";
import { useCodingStore } from "@/src/lib/workspaceStore";

interface PaletteItem {
  id: string;
  group: "Sessions" | "Workspace Views" | "Quick Actions";
  title: string;
  subtitle: string;
  shortcut?: string;
  run: () => void;
}

const ALL_TABS: Array<{ id: WorkspaceTab; label: string; subtitle: string }> = [
  { id: "preview", label: "Preview Tab", subtitle: "Live interactive rendered application" },
  { id: "code", label: "Code Editor Tab", subtitle: "Code editor & project file explorer" },
  { id: "diff", label: "Diff Workspace Tab", subtitle: "Last Turn / Full Branch syntax diffs" },
  { id: "terminal", label: "Terminal Tab", subtitle: "ANSI streaming logs & interactive shell" },
  { id: "browser", label: "Live Browser Tab", subtitle: "Autonomous QA browser & DevTools" },
  { id: "board", label: "Multi-Agent Board Tab", subtitle: "4-column parallel Kanban board" },
  { id: "schema", label: "Schema ERD Tab", subtitle: "Interactive Postgres ERD & SQL DDL" },
  { id: "arena", label: "Arena Dual Tab", subtitle: "Side-by-side live model comparison" },
];

export function CommandPalette({
  demos,
  onSelectDemo,
  onReplayDemo,
}: {
  demos: DemoMeta[];
  onSelectDemo: (demoId: string) => void;
  onReplayDemo: () => void;
}) {
  const open = useCodingStore((s) => s.commandPaletteOpen);
  const setOpen = useCodingStore((s) => s.setCommandPaletteOpen);
  const setActiveTab = useCodingStore((s) => s.setActiveTab);
  const setSpeed = useCodingStore((s) => s.setSpeed);
  const humanTakeover = useCodingStore((s) => s.humanTakeover);
  const setHumanTakeover = useCodingStore((s) => s.setHumanTakeover);
  const setMobileDrawerOpen = useCodingStore((s) => s.setMobileDrawerOpen);
  const setWorkspaceOpen = useCodingStore((s) => s.setWorkspaceOpen);

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);

  // Global Cmd+K / Ctrl+K listener
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(!useCodingStore.getState().commandPaletteOpen);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setOpen]);

  // Sync native <dialog> showModal() / close()
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
      setQuery("");
      setSelectedIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const demoItems: PaletteItem[] = demos.map((d) => ({
      id: `session-${d.id}`,
      group: "Sessions",
      title: d.shortTitle,
      subtitle: d.subtitle,
      run: () => {
        onSelectDemo(d.id);
        setOpen(false);
      },
    }));

    const tabItems: PaletteItem[] = ALL_TABS.map((t) => ({
      id: `tab-${t.id}`,
      group: "Workspace Views",
      title: t.label,
      subtitle: t.subtitle,
      run: () => {
        setActiveTab(t.id);
        setWorkspaceOpen(true);
        setMobileDrawerOpen(true);
        setOpen(false);
      },
    }));

    const actions: PaletteItem[] = [
      {
        id: "act-replay",
        group: "Quick Actions",
        title: "Restart Current Session",
        subtitle: "Re-run active workspace stream from the beginning",
        run: () => {
          onReplayDemo();
          setOpen(false);
        },
      },
      {
        id: "act-takeover",
        group: "Quick Actions",
        title: humanTakeover ? "Hand Control Back to AI" : "Take Over Control (IDE Mode)",
        subtitle: "Pause AI agent and unlock direct Code Editor & Terminal input",
        run: () => {
          setHumanTakeover(!humanTakeover);
          setOpen(false);
        },
      },
      {
        id: "act-speed-1x",
        group: "Quick Actions",
        title: "Set Stream Speed: 1x (Realistic)",
        subtitle: "Variable token-rate cadence with micro-pauses",
        run: () => {
          setSpeed(1);
          setOpen(false);
        },
      },
      {
        id: "act-speed-2x",
        group: "Quick Actions",
        title: "Set Stream Speed: 2x (Fast)",
        subtitle: "Double-speed multi-channel streaming",
        run: () => {
          setSpeed(2);
          setOpen(false);
        },
      },
      {
        id: "act-speed-instant",
        group: "Quick Actions",
        title: "Set Stream Speed: Instant",
        subtitle: "Render milestones immediately without token pacing",
        run: () => {
          setSpeed("instant");
          setOpen(false);
        },
      },
    ];

    const q = query.trim().toLowerCase();
    const all = [...demoItems, ...tabItems, ...actions];
    if (!q) return all;
    return all.filter(
      (i) =>
        i.title.toLowerCase().includes(q) ||
        i.subtitle.toLowerCase().includes(q) ||
        i.group.toLowerCase().includes(q),
    );
  }, [
    demos,
    query,
    humanTakeover,
    onSelectDemo,
    onReplayDemo,
    setActiveTab,
    setHumanTakeover,
    setMobileDrawerOpen,
    setWorkspaceOpen,
    setOpen,
    setSpeed,
  ]);

  const clampedIndex = Math.min(selectedIndex, Math.max(0, items.length - 1));

  const onInputKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((i) => Math.min(items.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter" && items[clampedIndex]) {
      e.preventDefault();
      items[clampedIndex].run();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-label="Vinsin Command Palette"
      onClose={() => setOpen(false)}
      onClick={(e) => {
        if (e.target === dialogRef.current) setOpen(false);
      }}
      className="m-auto w-[min(92vw,580px)] rounded-xl border border-white/12 bg-[#141416] p-0 text-zinc-100 shadow-[0_32px_90px_rgba(0,0,0,0.9)] backdrop:bg-black/75 open:flex open:flex-col overscroll-contain"
    >
      {/* Search bar */}
      <div className="flex items-center gap-2.5 border-b border-white/8 px-3.5 py-3">
        <Search className="h-4 w-4 text-zinc-500 shrink-0" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setSelectedIndex(0);
          }}
          onKeyDown={onInputKeyDown}
          placeholder="Jump to workspace session, view, or command…"
          className="flex-1 bg-transparent text-[13px] text-zinc-100 placeholder:text-zinc-500 outline-none"
        />
        <kbd className="rounded border border-white/10 bg-[#09090B] px-1.5 py-0.5 font-mono text-[10px] text-zinc-500">
          ESC
        </kbd>
      </div>

      {/* Results list */}
      {open && (
      <div className="max-h-[380px] overflow-y-auto p-1.5 gyra-scroll">
        {items.length === 0 ? (
          <div className="py-10 text-center text-[12px] text-zinc-500">
            No matching sessions, views, or actions.
          </div>
        ) : (
          items.map((item, idx) => {
            const showHeader = idx === 0 || items[idx - 1].group !== item.group;
            const selected = idx === clampedIndex;
            return (
              <div key={item.id}>
                {showHeader && (
                  <div className="px-2.5 pt-2 pb-1 font-mono text-[9.5px] uppercase tracking-wider text-zinc-500">
                    {item.group}
                  </div>
                )}
                <button
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={item.run}
                  className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors cursor-pointer ${
                    selected
                      ? "bg-white/[0.08] text-white"
                      : "text-zinc-300 hover:bg-white/[0.04]"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {item.group === "Sessions" ? (
                      <Command className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                    ) : item.group === "Workspace Views" ? (
                      <LayoutGrid className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                    ) : item.id === "act-takeover" ? (
                      <Hand className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                    ) : item.id === "act-replay" ? (
                      <RotateCcw className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                    ) : (
                      <Zap className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="truncate text-[12px] font-medium">
                        {item.title}
                      </div>
                      <div className="truncate text-[11px] text-zinc-500">
                        {item.subtitle}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {item.shortcut && (
                      <span className="rounded border border-white/10 bg-[#09090B] px-1.5 py-0.5 font-mono text-[9.5px] text-zinc-400">
                        {item.shortcut}
                      </span>
                    )}
                    {selected && <ArrowRight className="h-3 w-3 text-sky-400" />}
                  </div>
                </button>
              </div>
            );
          })
        )}
      </div>
      )}

      {/* Footer hints */}
      <div className="flex items-center justify-between border-t border-white/8 bg-[#0C0C0E] px-3.5 py-1.5 font-mono text-[10px] text-zinc-500">
        <span>↑↓ navigate · ↵ select</span>
        <span>Vinsin Workspace Command Palette</span>
      </div>
    </dialog>
  );
}
