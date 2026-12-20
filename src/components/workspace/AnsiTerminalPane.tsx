"use client";

import { useEffect, useRef, useState } from "react";
import { CornerDownLeft, Terminal as TerminalIcon, Trash2 } from "lucide-react";
import { useCodingStore } from "@/src/lib/workspaceStore";

function nowClock(): string {
  return new Date().toTimeString().slice(0, 8);
}

export function AnsiTerminalPane() {
  const snapshot = useCodingStore((s) =>
    s.scrubIndex !== null && s.frames[s.scrubIndex]
      ? s.frames[s.scrubIndex].snapshot
      : s.live,
  );
  const humanTakeover = useCodingStore((s) => s.humanTakeover);
  const appendTerminalLine = useCodingStore((s) => s.appendTerminalLine);
  const clearTerminal = useCodingStore((s) => s.clearTerminal);
  const setActiveFilePath = useCodingStore((s) => s.setActiveFilePath);
  const setActiveTab = useCodingStore((s) => s.setActiveTab);
  const updateFileContent = useCodingStore((s) => s.updateFileContent);

  const [cmdInput, setCmdInput] = useState("");
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [snapshot.terminalLines.length]);

  const jumpToDiagnostic = (file: string, line: number) => {
    const existing = useCodingStore.getState().live.files[file];
    if (existing) {
      updateFileContent(file, existing.content, { activeLine: line });
      setActiveFilePath(file);
      setActiveTab("code");
    }
  };

  const runShellCommand = (raw: string) => {
    const cmd = raw.trim();
    if (!cmd) return;
    const ts = nowClock();

    appendTerminalLine({
      id: `cmd-${Date.now()}-${Math.random()}`,
      text: `$ ${cmd}`,
      kind: "cmd",
      timestamp: ts,
    });

    if (cmd === "clear") {
      clearTerminal();
      return;
    }

    if (cmd === "help") {
      [
        "Available Vinsin sandbox commands:",
        "  ls              — list project files in active workspace",
        "  git status      — inspect modified working tree files",
        "  pnpm typecheck  — run TypeScript strict compiler check",
        "  pnpm test       — run Vitest unit & integration suite",
        "  clear           — clear terminal buffer",
      ].forEach((line, idx) =>
        appendTerminalLine({
          id: `help-${Date.now()}-${idx}`,
          text: line,
          kind: "info",
          timestamp: ts,
        }),
      );
      return;
    }

    if (cmd === "ls") {
      const paths = Object.keys(useCodingStore.getState().live.files).sort();
      appendTerminalLine({
        id: `ls-${Date.now()}`,
        text: paths.length ? paths.join("   ") : "(workspace empty)",
        kind: "dim",
        timestamp: ts,
      });
      return;
    }

    if (cmd === "git status") {
      const files = Object.values(useCodingStore.getState().live.files);
      const modified = files.filter((f) => f.modified).map((f) => `  modified:   ${f.path}`);
      appendTerminalLine({
        id: `git-1-${Date.now()}`,
        text: "On branch feat/gyra-workspace",
        kind: "info",
        timestamp: ts,
      });
      if (modified.length === 0) {
        appendTerminalLine({
          id: `git-2-${Date.now()}`,
          text: "nothing to commit, working tree clean",
          kind: "success",
          timestamp: ts,
        });
      } else {
        modified.forEach((m, i) =>
          appendTerminalLine({
            id: `git-m-${Date.now()}-${i}`,
            text: m,
            kind: "warn",
            timestamp: ts,
          }),
        );
      }
      return;
    }

    if (cmd === "pnpm test") {
      const billing = useCodingStore.getState().live.files["src/api/billing.ts"];
      const hasNullBug = billing && billing.content.includes("invoice.customer.email");
      if (hasNullBug) {
        appendTerminalLine({
          id: `test-err-${Date.now()}`,
          text: "FAIL src/api/billing.test.ts > sends receipt for enterprise invoice",
          kind: "error",
          timestamp: ts,
          link: { file: "src/api/billing.ts", line: 18, col: 26 },
        });
        appendTerminalLine({
          id: `test-hint-${Date.now()}`,
          text: "TypeError: Cannot read properties of undefined (reading 'email') — fix in src/api/billing.ts:18:26",
          kind: "error",
          timestamp: ts,
        });
      } else {
        appendTerminalLine({
          id: `test-ok-1-${Date.now()}`,
          text: "✓ src/api/billing.test.ts (6 tests) 142ms",
          kind: "success",
          timestamp: ts,
        });
        appendTerminalLine({
          id: `test-ok-2-${Date.now()}`,
          text: "Test Files  1 passed (1)  |  Tests  6 passed (6)  |  Duration 380ms",
          kind: "success",
          timestamp: ts,
        });
      }
      return;
    }

    if (cmd === "pnpm typecheck") {
      appendTerminalLine({
        id: `tsc-1-${Date.now()}`,
        text: "tsc --noEmit — 0 errors found (412ms)",
        kind: "success",
        timestamp: ts,
      });
      return;
    }

    appendTerminalLine({
      id: `unk-${Date.now()}`,
      text: `bash: ${cmd.split(" ")[0]}: command not found. Type 'help' for available commands.`,
      kind: "warn",
      timestamp: ts,
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runShellCommand(cmdInput);
    setCmdInput("");
  };

  return (
    <div className="flex h-full flex-col bg-[#09090B]">
      {/* Terminal header */}
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-white/8 bg-[#111113] px-3">
        <div className="flex items-center gap-2">
          <TerminalIcon className="h-3.5 w-3.5 text-zinc-400" />
          <span className="font-mono text-[11px] text-zinc-200">
            gyra-sandbox — zsh
          </span>
          {humanTakeover && (
            <span className="rounded border border-amber-400/40 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[9.5px] text-amber-200">
              Interactive Shell Active
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {["help", "git status", "pnpm test"].map((quick) => (
            <button
              key={quick}
              type="button"
              onClick={() => runShellCommand(quick)}
              className="hidden md:inline-flex rounded border border-white/8 bg-white/[0.03] px-2 py-0.5 font-mono text-[10px] text-zinc-400 hover:border-white/20 hover:text-zinc-200 transition-colors cursor-pointer"
            >
              {quick}
            </button>
          ))}
          <button
            type="button"
            onClick={clearTerminal}
            title="Clear terminal"
            className="rounded p-1 text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Log stream */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto px-3.5 py-2.5 font-mono text-[11.5px] leading-6 gyra-scroll space-y-0.5"
      >
        {snapshot.terminalLines.length === 0 ? (
          <div className="text-zinc-600">
            Terminal ready. Run a command or start a demo workflow...
          </div>
        ) : (
          snapshot.terminalLines.map((line) => {
            const color =
              line.kind === "cmd"
                ? "text-zinc-100 font-semibold"
                : line.kind === "success"
                  ? "text-emerald-300"
                  : line.kind === "error"
                    ? "text-rose-300"
                    : line.kind === "warn"
                      ? "text-amber-300"
                      : line.kind === "dim"
                        ? "text-zinc-500"
                        : "text-sky-200/90";
            return (
              <div key={line.id} className="flex items-start gap-2.5">
                <span className="shrink-0 select-none text-[10px] text-zinc-600 tabular-nums pt-0.5">
                  {line.timestamp}
                </span>
                <div className={`min-w-0 flex-1 whitespace-pre-wrap break-words ${color}`}>
                  {line.text}
                  {line.link && (
                    <button
                      type="button"
                      onClick={() =>
                        jumpToDiagnostic(line.link!.file, line.link!.line)
                      }
                      className="ml-2 inline-flex items-center rounded border border-sky-400/40 bg-sky-500/15 px-1.5 py-0 text-[10px] text-sky-200 underline decoration-sky-400/50 hover:bg-sky-500/25 cursor-pointer"
                    >
                      {line.link.file}:{line.link.line}:{line.link.col}
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Interactive shell input */}
      <form
        onSubmit={handleSubmit}
        className="flex shrink-0 items-center gap-2 border-t border-white/8 bg-[#0C0C0E] px-3.5 py-2"
      >
        <span className="font-mono text-[11.5px] text-emerald-400 select-none">
          ~/gyra $
        </span>
        <input
          type="text"
          value={cmdInput}
          onChange={(e) => setCmdInput(e.target.value)}
          placeholder={
            humanTakeover
              ? "Human control active — type help, ls, pnpm test, git status, clear..."
              : "Type a command (help, ls, pnpm test, git status, clear)..."
          }
          className="flex-1 bg-transparent font-mono text-[11.5px] text-zinc-100 placeholder:text-zinc-600 outline-none"
        />
        <button
          type="submit"
          aria-label="Run terminal command"
          className="rounded border border-white/10 bg-white/[0.04] p-1 text-zinc-400 hover:text-zinc-100 cursor-pointer"
        >
          <CornerDownLeft className="h-3 w-3" />
        </button>
      </form>
    </div>
  );
}
