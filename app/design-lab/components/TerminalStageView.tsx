"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  CornerDownLeft,
  Plus,
  Square,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import type { TerminalEntry } from "../data/prototypeEngine";

interface TerminalTab {
  id: string;
  title: string;
  cwd: string;
}

export function TerminalStageView({
  dark,
  entries,
  onRunCommand,
  onStopJob,
  onClear,
  onJumpToFile,
  projectSlug = "gyra-starter",
  activePorts = [],
}: {
  dark: boolean;
  entries: TerminalEntry[];
  onRunCommand: (cmd: string, opts?: { sessionId?: string; cwd?: string }) => void;
  onStopJob?: (jobId: string) => void;
  onClear: (sessionId?: string) => void;
  onJumpToFile: (file: string) => void;
  projectSlug?: string;
  activePorts?: Array<{ label: string; port: number; running: boolean }>;
}) {
  const [tabs, setTabs] = useState<TerminalTab[]>([
    { id: "shell-1", title: "Shell 1", cwd: "" },
  ]);
  const [activeTabId, setActiveTabId] = useState("shell-1");
  const [draft, setDraft] = useState("");
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? tabs[0],
    [activeTabId, tabs],
  );

  // Filter entries belonging to this tab (legacy entries without cwd/session prefix go to shell-1)
  const visibleEntries = useMemo(() => {
    if (tabs.length <= 1) return entries;
    return entries.filter((e) => {
      const marker = e.id.includes("::tab:") ? e.id.split("::tab:")[1]?.split("::")[0] : "shell-1";
      return marker === activeTab.id;
    });
  }, [activeTab.id, entries, tabs.length]);

  const runningJob = useMemo(
    () => [...visibleEntries].reverse().find((e) => e.running && e.jobId),
    [visibleEntries],
  );

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [visibleEntries.length]);

  const resolveNextCwd = (currentCwd: string, cdArg: string): string => {
    const clean = cdArg.trim().replace(/^["']|["']$/g, "");
    if (!clean || clean === "~" || clean === "/" || clean === `/workspace/${projectSlug}`) {
      return "";
    }
    const baseParts = currentCwd ? currentCwd.split("/").filter(Boolean) : [];
    for (const seg of clean.split("/")) {
      if (!seg || seg === ".") continue;
      if (seg === "..") {
        baseParts.pop();
      } else {
        baseParts.push(seg);
      }
    }
    return baseParts.join("/");
  };

  const runInActiveTab = (raw: string) => {
    const cmd = raw.trim();
    if (!cmd) return;
    setCmdHistory((prev) => [cmd, ...prev.filter((c) => c !== cmd)].slice(0, 50));
    setHistoryIdx(-1);

    // Handle pure `cd <dir>` persistently inside this tab
    const cdMatch = /^cd(?:\s+(.+))?$/i.exec(cmd);
    if (cdMatch && !cmd.includes("&&") && !cmd.includes(";")) {
      const nextCwd = resolveNextCwd(activeTab.cwd, cdMatch[1] || "");
      setTabs((prev) =>
        prev.map((t) => (t.id === activeTab.id ? { ...t, cwd: nextCwd } : t)),
      );
      onRunCommand(`pwd`, { sessionId: activeTab.id, cwd: nextCwd });
      return;
    }

    onRunCommand(cmd, { sessionId: activeTab.id, cwd: activeTab.cwd });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    runInActiveTab(draft);
    setDraft("");
  };

  const handleAddTab = () => {
    const nextNum = tabs.length + 1;
    const nextTab: TerminalTab = {
      id: `shell-${Date.now().toString(36)}`,
      title: `Shell ${nextNum}`,
      cwd: "",
    };
    setTabs((prev) => [...prev, nextTab]);
    setActiveTabId(nextTab.id);
  };

  const handleCloseTab = (id: string) => {
    if (tabs.length <= 1) return;
    const remaining = tabs.filter((t) => t.id !== id);
    setTabs(remaining);
    if (activeTabId === id) {
      setActiveTabId(remaining[0].id);
    }
  };

  const cwdDisplay = activeTab.cwd
    ? `/workspace/${projectSlug}/${activeTab.cwd}`
    : `/workspace/${projectSlug}`;

  const promptCwd = activeTab.cwd
    ? `~/${projectSlug}/${activeTab.cwd}`
    : `~/${projectSlug}`;

  return (
    <div
      className={`flex h-full min-h-0 flex-col ${
        dark ? "bg-[#090B0F] text-zinc-100" : "bg-[#111318] text-zinc-100"
      }`}
    >
      {/* Multi-session tab bar + running ports + Stop/Clear controls */}
      <div className="flex min-h-[38px] shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-white/[0.08] bg-[#12151C] px-2.5 py-1">
        <div className="flex items-center gap-1 min-w-0 overflow-x-auto">
          {tabs.map((tab) => {
            const active = tab.id === activeTab.id;
            return (
              <div
                key={tab.id}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-mono transition-colors ${
                  active
                    ? "border-white/[0.15] bg-[#1B1F29] text-zinc-100"
                    : "border-transparent bg-transparent text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveTabId(tab.id)}
                  className="inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Terminal className="h-3 w-3 opacity-75 shrink-0" />
                  <span className="whitespace-nowrap">{tab.title}</span>
                </button>
                {tabs.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleCloseTab(tab.id)}
                    aria-label={`Close ${tab.title}`}
                    className="ml-0.5 rounded p-0.5 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                )}
              </div>
            );
          })}
          <button
            type="button"
            onClick={handleAddTab}
            title="New terminal session"
            aria-label="New terminal session"
            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-400 hover:bg-white/[0.08] hover:text-white cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {activePorts
            .filter((p) => p.running)
            .slice(0, 2)
            .map((p) => (
              <span
                key={`${p.label}-${p.port}`}
                className="inline-flex items-center gap-1 rounded-md border border-emerald-500/25 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300 tabular-nums"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                :{p.port}
              </span>
            ))}

          {runningJob?.jobId && onStopJob && (
            <button
              type="button"
              onClick={() => onStopJob(runningJob.jobId!)}
              title="Stop running command"
              className="inline-flex items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[10.5px] font-medium text-rose-200 hover:bg-rose-500/25 cursor-pointer"
            >
              <Square className="h-2.5 w-2.5 fill-current" />
              <span>Stop</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onClear(activeTab.id)}
            aria-label="Clear terminal"
            title="Clear terminal output"
            className="rounded p-1 text-zinc-400 hover:bg-white/[0.08] hover:text-white cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Working directory + quick commands strip (scrollable on mobile too) */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.06] bg-[#0D1017] px-3 py-1.5 overflow-x-auto">
        <span className="truncate font-mono text-[10.5px] text-zinc-400">
          {cwdDisplay}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          {["ls -la", "npm test", "git status", "pwd"].map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => runInActiveTab(q)}
              className="rounded border border-white/[0.09] bg-white/[0.03] px-1.5 py-0.5 font-mono text-[10px] text-zinc-300 hover:bg-white/[0.08] hover:text-white cursor-pointer whitespace-nowrap"
            >
              {q}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable terminal log */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto px-3.5 py-2.5 font-mono text-[11.5px] leading-5 space-y-1.5"
      >
        {visibleEntries.length === 0 ? (
          <div className="py-6 text-[11.5px] text-zinc-500">
            Ready in <span className="text-zinc-300">{cwdDisplay}</span>. Type any shell command below (use{" "}
            <code className="text-zinc-300">cd &lt;dir&gt;</code> to change working directory, ↑/↓ for history).
          </div>
        ) : (
          visibleEntries.map((entry) => (
            <div key={entry.id} className="flex items-start gap-2.5">
              <span className="shrink-0 select-none text-[10px] text-zinc-500 tabular-nums pt-0.5">
                {entry.timestamp}
              </span>
              <div
                className={`min-w-0 flex-1 whitespace-pre-wrap break-words ${
                  entry.kind === "cmd"
                    ? "text-white font-semibold"
                    : entry.kind === "success"
                      ? "text-emerald-300"
                      : entry.kind === "error"
                        ? "text-rose-300"
                        : entry.kind === "warn"
                          ? "text-amber-300"
                          : "text-zinc-300"
                }`}
              >
                <span>{entry.text}</span>
                {typeof entry.exitCode === "number" && (
                  <span
                    className={`ml-2 inline-flex items-center rounded border px-1.5 py-0 text-[9.5px] tabular-nums align-middle ${
                      entry.exitCode === 0
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                        : "border-rose-500/30 bg-rose-500/10 text-rose-300"
                    }`}
                  >
                    exit {entry.exitCode}
                    {typeof entry.durationMs === "number" ? ` · ${entry.durationMs}ms` : ""}
                  </span>
                )}
                {entry.diagnostic && (
                  <button
                    type="button"
                    onClick={() => onJumpToFile(entry.diagnostic!.file)}
                    className="ml-2 inline-flex rounded border border-sky-400/40 bg-sky-500/15 px-1.5 py-0.5 text-[10px] text-sky-300 hover:bg-sky-500/25 cursor-pointer"
                  >
                    Open {entry.diagnostic.file}:{entry.diagnostic.line}
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Command input with Up/Down history */}
      <form
        onSubmit={handleSubmit}
        className="flex shrink-0 items-center gap-2 border-t border-white/[0.08] bg-[#0D1016] px-3 py-2"
      >
        <span className="max-w-[160px] truncate font-mono text-[11px] text-emerald-400 select-none">
          {promptCwd} $
        </span>
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp" && cmdHistory.length > 0) {
              e.preventDefault();
              const next = Math.min(historyIdx + 1, cmdHistory.length - 1);
              setHistoryIdx(next);
              setDraft(cmdHistory[next] ?? "");
            } else if (e.key === "ArrowDown") {
              e.preventDefault();
              if (historyIdx <= 0) {
                setHistoryIdx(-1);
                setDraft("");
              } else {
                const next = historyIdx - 1;
                setHistoryIdx(next);
                setDraft(cmdHistory[next] ?? "");
              }
            }
          }}
          placeholder="Run command (ls, npm test, node index.js, cd src, clear)"
          aria-label="Terminal command input"
          className="flex-1 min-w-0 bg-transparent font-mono text-[11.5px] text-zinc-100 placeholder:text-zinc-500 outline-none"
        />
        <button
          type="submit"
          aria-label="Run command"
          className="rounded border border-white/10 bg-white/[0.06] p-1 text-zinc-300 hover:text-white cursor-pointer"
        >
          <CornerDownLeft className="h-3.5 w-3.5" />
        </button>
      </form>
    </div>
  );
}
