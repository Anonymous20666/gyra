"use client";

import { useState } from "react";
import { CornerDownLeft, Terminal, Trash2 } from "lucide-react";
import type { TerminalEntry } from "../data/prototypeEngine";

export function TerminalStageView({
  dark,
  entries,
  onRunCommand,
  onClear,
  onJumpToFile,
  projectSlug = "gyra-starter",
}: {
  dark: boolean;
  entries: TerminalEntry[];
  onRunCommand: (cmd: string) => void;
  onClear: () => void;
  onJumpToFile: (file: string) => void;
  projectSlug?: string;
}) {
  const [draft, setDraft] = useState("");
  const muted = dark ? "text-zinc-400" : "text-zinc-500";
  const border = dark ? "border-white/8" : "border-zinc-200/90";

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    onRunCommand(draft);
    setDraft("");
  };

  return (
    <div className={`flex h-full min-h-0 flex-col ${dark ? "bg-[#090B0F] text-zinc-100" : "bg-[#111318] text-zinc-100"}`}>
      <div className={`flex h-9 shrink-0 items-center justify-between border-b px-3 border-white/8 bg-[#14171F]`}>
        <div className="flex items-center gap-2 min-w-0">
          <Terminal className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
          <span className="truncate font-mono text-[11px] text-zinc-200">
            workspace-shell · /workspace/{projectSlug}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {["ls -la", "node src/index.js", "npm test", "pwd"].map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => onRunCommand(q)}
              className="hidden sm:inline-flex rounded border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] text-zinc-300 hover:bg-white/10 cursor-pointer"
            >
              {q}
            </button>
          ))}
          <button
            type="button"
            onClick={onClear}
            aria-label="Clear terminal"
            className="rounded p-1 text-zinc-400 hover:bg-white/8 hover:text-white cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3.5 py-2.5 font-mono text-[11.5px] leading-5 space-y-1.5">
        {entries.map((entry) => (
          <div key={entry.id} className="flex items-start gap-2.5">
            <span className="shrink-0 select-none text-[10px] text-zinc-500 tabular-nums pt-0.5">
              {entry.timestamp}
            </span>
            <div
              className={`min-w-0 flex-1 whitespace-pre-wrap break-words ${
                entry.kind === "cmd"
                  ? "text-white font-semibold"
                  : entry.kind === "success"
                    ? "text-emerald-400"
                    : entry.kind === "error"
                      ? "text-rose-400"
                      : entry.kind === "warn"
                        ? "text-amber-300"
                        : "text-zinc-300"
              }`}
            >
              {entry.text}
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
        ))}
      </div>

      <form onSubmit={handleSubmit} className={`flex shrink-0 items-center gap-2 border-t px-3 py-2 border-white/8 bg-[#0D1016]`}>
        <span className="font-mono text-[11.5px] text-emerald-400 select-none">~/{projectSlug} $</span>
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Run a shell command (e.g. ls -la, node src/index.js, npm test, clear)"
          aria-label="Terminal command input"
          className="flex-1 bg-transparent font-mono text-[11.5px] text-zinc-100 placeholder:text-zinc-500 outline-none"
        />
        <button
          type="submit"
          aria-label="Run command"
          className="rounded border border-white/10 bg-white/[0.06] p-1 text-zinc-300 hover:text-white cursor-pointer"
        >
          <CornerDownLeft className="h-3.5 w-3.5" />
        </button>
      </form>
      <span className="sr-only">{muted}{border}</span>
    </div>
  );
}
