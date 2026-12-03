"use client";

import {
  ChevronLeft,
  ChevronRight,
  History,
  Pause,
  Play,
  Radio,
  RotateCcw,
} from "lucide-react";
import { useCodingStore } from "@/src/lib/workspaceStore";

export function ReplayScrubber() {
  const frames = useCodingStore((s) => s.frames);
  const scrubIndex = useCodingStore((s) => s.scrubIndex);
  const setScrubIndex = useCodingStore((s) => s.setScrubIndex);
  const restoreFrame = useCodingStore((s) => s.restoreFrame);
  const telemetry = useCodingStore((s) => s.telemetry);
  const togglePause = useCodingStore((s) => s.togglePause);

  const maxIdx = Math.max(0, frames.length - 1);
  const currentIdx = scrubIndex !== null ? Math.min(scrubIndex, maxIdx) : maxIdx;
  const activeFrame = frames[currentIdx];
  const isHistorical = scrubIndex !== null && scrubIndex < maxIdx;

  return (
    <footer className="flex h-10 shrink-0 items-center gap-3 border-t border-white/8 bg-[#0C0C0E] px-3 text-[11px]">
      {/* Playback & step buttons */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={togglePause}
          disabled={telemetry.state !== "streaming" && telemetry.state !== "paused"}
          aria-label={telemetry.state === "paused" ? "Resume stream" : "Pause stream"}
          className="rounded border border-white/8 bg-[#111113] p-1 text-zinc-300 hover:border-white/20 hover:text-white disabled:opacity-35 cursor-pointer"
        >
          {telemetry.state === "paused" ? (
            <Play className="h-3 w-3 fill-current" />
          ) : (
            <Pause className="h-3 w-3" />
          )}
        </button>

        <button
          type="button"
          onClick={() => setScrubIndex(Math.max(0, currentIdx - 1))}
          disabled={frames.length <= 1 || currentIdx === 0}
          aria-label="Previous recorded frame"
          className="rounded border border-white/8 bg-[#111113] p-1 text-zinc-400 hover:text-white disabled:opacity-30 cursor-pointer"
        >
          <ChevronLeft className="h-3 w-3" />
        </button>

        <button
          type="button"
          onClick={() => {
            if (currentIdx + 1 >= maxIdx) setScrubIndex(null);
            else setScrubIndex(currentIdx + 1);
          }}
          disabled={frames.length <= 1 || !isHistorical}
          aria-label="Next recorded frame"
          className="rounded border border-white/8 bg-[#111113] p-1 text-zinc-400 hover:text-white disabled:opacity-30 cursor-pointer"
        >
          <ChevronRight className="h-3 w-3" />
        </button>
      </div>

      {/* Timeline label */}
      <div className="hidden sm:flex items-center gap-1.5 shrink-0 font-mono text-[10.5px] text-zinc-400">
        <History className="h-3 w-3 text-zinc-500" />
        <span className="tabular-nums">
          Frame {frames.length === 0 ? 0 : currentIdx + 1}/{frames.length}
        </span>
      </div>

      {/* Scrubber track */}
      <div className="relative flex flex-1 items-center">
        <input
          type="range"
          min={0}
          max={maxIdx}
          value={currentIdx}
          disabled={frames.length <= 1}
          onChange={(e) => {
            const val = Number(e.target.value);
            setScrubIndex(val >= maxIdx ? null : val);
          }}
          aria-label="Timeline replay scrubber"
          className="w-full accent-sky-400 cursor-ew-resize disabled:opacity-35"
        />
      </div>

      {/* Frame caption */}
      <span className="hidden lg:inline-block max-w-[240px] truncate font-mono text-[10.5px] text-zinc-400">
        {activeFrame?.label ?? "Ready"}
      </span>

      {/* Live / Historical restore status */}
      <div className="flex items-center gap-1.5 shrink-0">
        {isHistorical ? (
          <>
            <button
              type="button"
              onClick={() =>
                restoreFrame(
                  currentIdx,
                  `[replay] Restored workspace state to Frame ${currentIdx + 1}: ${activeFrame?.label ?? ""}`,
                )
              }
              className="inline-flex items-center gap-1 rounded border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] text-amber-200 hover:bg-amber-500/25 cursor-pointer"
            >
              <RotateCcw className="h-2.5 w-2.5" />
              Restore
            </button>
            <button
              type="button"
              onClick={() => setScrubIndex(null)}
              className="rounded border border-white/10 bg-white/[0.05] px-2 py-0.5 font-mono text-[10px] text-zinc-200 hover:bg-white/[0.1] cursor-pointer"
            >
              Live
            </button>
          </>
        ) : (
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] text-zinc-400 tabular-nums">
            <Radio
              className={`h-3 w-3 ${
                telemetry.state === "streaming"
                  ? "text-sky-400 animate-pulse"
                  : telemetry.state === "waiting_gate"
                    ? "text-amber-400"
                    : "text-emerald-400"
              }`}
            />
            {telemetry.state === "streaming"
              ? `${telemetry.tokensPerSec} tok/s`
              : telemetry.state === "waiting_gate"
                ? "Awaiting input"
                : telemetry.state === "paused"
                  ? "Paused"
                  : "Synced"}
          </span>
        )}
      </div>
    </footer>
  );
}
