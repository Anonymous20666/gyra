"use client";

import { useEffect, useRef, useState } from "react";

export interface ActionHintProps {
  title: string;
  description: string;
  shortcut?: string;
  side?: "top" | "bottom";
  align?: "left" | "center" | "right";
  children: React.ReactNode;
  className?: string;
}

/**
 * Tactile Hover (Desktop) + Press-and-Hold 420ms (Mobile & Touch) Info System.
 * - Hovering with a pointer reveals a crisp matte explanation card after 300ms.
 * - Pressing and holding without lifting your finger for 420ms suppresses the tap click
 *   and reveals the exact plain-English info card until released — making every control
 *   self-documenting for beginners without cluttering the UI.
 */
export function ActionHint({
  title,
  description,
  shortcut,
  side = "top",
  align = "center",
  children,
  className = "",
}: ActionHintProps) {
  const [visible, setVisible] = useState(false);
  const [holdActive, setHoldActive] = useState(false);

  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressNextClickRef = useRef(false);

  const clearTimers = () => {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  useEffect(() => () => clearTimers(), []);

  const handleMouseEnter = () => {
    clearTimers();
    hoverTimerRef.current = setTimeout(() => {
      setVisible(true);
    }, 300);
  };

  const handleMouseLeave = () => {
    clearTimers();
    setVisible(false);
    setHoldActive(false);
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    clearTimers();
    suppressNextClickRef.current = false;
    holdTimerRef.current = setTimeout(() => {
      suppressNextClickRef.current = true;
      setHoldActive(true);
      setVisible(true);
      if (typeof navigator !== "undefined" && "vibrate" in navigator) {
        try {
          navigator.vibrate(12);
        } catch {
          // ignore
        }
      }
    }, 420);
  };

  const handlePointerUpOrCancel = () => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (holdActive) {
      setHoldActive(false);
      setVisible(false);
      setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 60);
    }
  };

  const handleClickCapture = (e: React.MouseEvent) => {
    if (suppressNextClickRef.current) {
      e.preventDefault();
      e.stopPropagation();
      suppressNextClickRef.current = false;
    }
  };

  const alignClass =
    align === "left"
      ? "left-0"
      : align === "right"
        ? "right-0"
        : "left-1/2 -translate-x-1/2";

  const sideClass =
    side === "bottom" ? "top-[calc(100%+8px)]" : "bottom-[calc(100%+8px)]";

  return (
    <div
      className={`relative inline-flex ${className}`}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUpOrCancel}
      onPointerCancel={handlePointerUpOrCancel}
      onClickCapture={handleClickCapture}
    >
      {children}

      {visible && (
        <div
          role="tooltip"
          className={`pointer-events-none absolute ${sideClass} ${alignClass} z-[70] w-56 max-w-[78vw] rounded-xl border border-white/14 bg-[#16161B] px-3 py-2 text-left shadow-[0_18px_44px_rgba(0,0,0,0.92)]`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] font-semibold text-zinc-100 leading-tight">
              {title}
            </span>
            {shortcut && (
              <kbd className="rounded border border-white/12 bg-[#0B0B0E] px-1.5 py-0.5 font-mono text-[9.5px] text-zinc-400 shrink-0">
                {shortcut}
              </kbd>
            )}
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
            {description}
          </p>
          {holdActive && (
            <div className="mt-1.5 font-mono text-[9.5px] text-sky-400/90">
              Release to close
            </div>
          )}
        </div>
      )}
    </div>
  );
}
