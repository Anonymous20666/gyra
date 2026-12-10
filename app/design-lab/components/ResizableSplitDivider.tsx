"use client";

import { useCallback, useRef, useState } from "react";

interface ResizableSplitDividerProps {
  /** "vertical" divides left/right panes (drag horizontally); "horizontal" divides top/bottom panes (drag vertically). */
  orientation: "vertical" | "horizontal";
  dark: boolean;
  ariaLabel: string;
  onDelta: (deltaPx: number) => void;
  onDragEnd?: () => void;
  onReset?: () => void;
  /** Highlights the slim grab button slightly when a pane is slid all the way to the edge so it is easy to pull back. */
  collapsedEdge?: "start" | "end" | null;
  className?: string;
}

/**
 * Clean, wall-free extendable split divider with a refined continuous line and a slim
 * centered tactile slide handle. Supports mouse, trackpad, touch (touch-none),
 * drag-to-edge auto-close, keyboard arrow nudging, and double-click reset.
 */
export function ResizableSplitDivider({
  orientation,
  dark,
  ariaLabel,
  onDelta,
  onDragEnd,
  onReset,
  collapsedEdge = null,
  className = "",
}: ResizableSplitDividerProps) {
  const [dragging, setDragging] = useState(false);
  const lastPosRef = useRef<number>(0);

  const isVertical = orientation === "vertical";

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      lastPosRef.current = isVertical ? e.clientX : e.clientY;
      setDragging(true);
      document.body.style.userSelect = "none";
      document.body.style.cursor = isVertical ? "col-resize" : "row-resize";
    },
    [isVertical],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!dragging) return;
      const current = isVertical ? e.clientX : e.clientY;
      const delta = current - lastPosRef.current;
      if (delta !== 0) {
        lastPosRef.current = current;
        onDelta(delta);
      }
    },
    [dragging, isVertical, onDelta],
  );

  const finishDrag = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      setDragging(false);
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      onDragEnd?.();
    },
    [onDragEnd],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const step = e.shiftKey ? 60 : 24;
      if (isVertical) {
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          onDelta(-step);
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          onDelta(step);
        }
      } else {
        if (e.key === "ArrowUp") {
          e.preventDefault();
          onDelta(-step);
        } else if (e.key === "ArrowDown") {
          e.preventDefault();
          onDelta(step);
        }
      }
      if (e.key === "Home" && onReset) {
        e.preventDefault();
        onReset();
      }
    },
    [isVertical, onDelta, onReset],
  );

  const idleLine = dark ? "bg-white/[0.09]" : "bg-black/[0.11]";
  const activeLine = dark
    ? "bg-sky-400/90 shadow-[0_0_10px_rgba(56,189,248,0.4)]"
    : "bg-[#2563EB]/85";

  const pillSurface = dragging
    ? dark
      ? "bg-sky-400 border-sky-300 shadow-[0_0_12px_rgba(56,189,248,0.45)]"
      : "bg-[#2563EB] border-[#1D4ED8] shadow-sm"
    : collapsedEdge
      ? dark
        ? "bg-sky-400/75 border-sky-300/70"
        : "bg-[#2563EB]/80 border-[#2563EB]"
      : dark
        ? "bg-white/25 border-white/10 group-hover:bg-sky-400/85 group-hover:border-sky-300/60"
        : "bg-zinc-400/65 border-black/10 group-hover:bg-[#2563EB]/85";

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation={orientation}
      aria-label={ariaLabel}
      title="Slide to resize · Drag to edge to close · Double-click to reset"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onDoubleClick={onReset}
      onKeyDown={handleKeyDown}
      className={`group relative z-30 shrink-0 select-none touch-none outline-none focus-visible:ring-1 focus-visible:ring-sky-400/75 ${
        isVertical
          ? `w-[12px] cursor-col-resize ${
              collapsedEdge === "start"
                ? "ml-0 -mr-[5px]"
                : collapsedEdge === "end"
                  ? "-ml-[5px] mr-0"
                  : "-mx-[5px]"
            }`
          : `h-[12px] cursor-row-resize ${
              collapsedEdge === "start"
                ? "mt-0 -mb-[5px]"
                : collapsedEdge === "end"
                  ? "-mt-[5px] mb-0"
                  : "-my-[5px]"
            }`
      } ${className}`}
    >
      {/* Clean hairline continuous split guide */}
      <div
        className={`pointer-events-none absolute transition-colors duration-150 ${
          isVertical
            ? "inset-y-0 left-1/2 -translate-x-1/2 w-[1.5px] group-hover:w-[2px]"
            : "inset-x-0 top-1/2 -translate-y-1/2 h-[1.5px] group-hover:h-[2px]"
        } ${
          dragging
            ? activeLine
            : `${idleLine} ${
                dark ? "group-hover:bg-sky-400/70" : "group-hover:bg-[#2563EB]/70"
              }`
        }`}
      />

      {/* Slim centered obsidian tactile grab pill (matching reference screenshots) */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border transition-all duration-150 ${
          isVertical ? "h-8 w-[5px] group-hover:h-10 group-hover:w-[6px]" : "w-8 h-[5px] group-hover:w-10 group-hover:h-[6px]"
        } ${pillSurface}`}
      />
    </div>
  );
}
