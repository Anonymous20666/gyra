"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface ResizableSplitDividerProps {
  /** "vertical" divides left/right panes (drag horizontally); "horizontal" divides top/bottom panes (drag vertically). */
  orientation: "vertical" | "horizontal";
  dark: boolean;
  ariaLabel: string;
  onDelta: (deltaPx: number) => void;
  onDragStart?: () => void;
  onDragEnd?: () => void;
  onReset?: () => void;
  /** Highlights the slim grab button slightly when a pane is slid all the way to the edge so it is easy to pull back. */
  collapsedEdge?: "start" | "end" | null;
  className?: string;
}

/**
 * 60fps wall-free extendable split divider:
 * - Accumulates sub-frame pointer deltas and flushes strictly inside requestAnimationFrame
 * - Shields iframes/videos from stealing pointer events during drag (`html.gyra-resizing`)
 * - Supports mouse, trackpad, touch, drag-to-edge auto-close, keyboard arrow nudging, and double-click reset
 */
export function ResizableSplitDivider({
  orientation,
  dark,
  ariaLabel,
  onDelta,
  onDragStart,
  onDragEnd,
  onReset,
  collapsedEdge = null,
  className = "",
}: ResizableSplitDividerProps) {
  const [dragging, setDragging] = useState(false);
  const draggingRef = useRef(false);
  const lastPosRef = useRef<number>(0);
  const pendingDeltaRef = useRef<number>(0);
  const rafRef = useRef<number | null>(null);
  const onDeltaRef = useRef(onDelta);
  onDeltaRef.current = onDelta;

  const isVertical = orientation === "vertical";

  const flushPendingDelta = useCallback(() => {
    rafRef.current = null;
    const d = pendingDeltaRef.current;
    if (d !== 0) {
      pendingDeltaRef.current = 0;
      onDeltaRef.current(d);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
      document.documentElement.classList.remove("gyra-resizing");
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
    };
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      lastPosRef.current = isVertical ? e.clientX : e.clientY;
      pendingDeltaRef.current = 0;
      draggingRef.current = true;
      setDragging(true);
      document.documentElement.classList.add("gyra-resizing");
      document.body.style.userSelect = "none";
      document.body.style.cursor = isVertical ? "col-resize" : "row-resize";
      onDragStart?.();
    },
    [isVertical, onDragStart],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!draggingRef.current) return;
      const current = isVertical ? e.clientX : e.clientY;
      const delta = current - lastPosRef.current;
      if (delta !== 0) {
        lastPosRef.current = current;
        pendingDeltaRef.current += delta;
        if (rafRef.current === null) {
          rafRef.current = window.requestAnimationFrame(flushPendingDelta);
        }
      }
    },
    [flushPendingDelta, isVertical],
  );

  const finishDrag = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (pendingDeltaRef.current !== 0) {
        const leftover = pendingDeltaRef.current;
        pendingDeltaRef.current = 0;
        onDeltaRef.current(leftover);
      }
      setDragging(false);
      document.documentElement.classList.remove("gyra-resizing");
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
  const activeLine = dark ? "bg-white/40" : "bg-zinc-600/80";

  const pillSurface = dragging
    ? dark
      ? "bg-zinc-300 border-zinc-200"
      : "bg-zinc-700 border-zinc-800"
    : collapsedEdge
      ? dark
        ? "bg-white/45 border-white/25"
        : "bg-zinc-600 border-zinc-700"
      : dark
        ? "bg-white/22 border-white/10 group-hover:bg-white/45 group-hover:border-white/25"
        : "bg-zinc-400/65 border-black/10 group-hover:bg-zinc-600";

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
