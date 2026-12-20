"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown, Plus } from "lucide-react";

export interface GyraSelectOption {
  value: string;
  label: string;
  subtitle?: string;
  badge?: string;
  statusDot?: "emerald" | "amber" | "zinc" | "sky";
  mono?: boolean;
}

interface GyraSelectProps {
  value: string;
  options: GyraSelectOption[];
  onChange: (value: string) => void;
  dark: boolean;
  ariaLabel: string;
  id?: string;
  placeholder?: string;
  placement?: "auto" | "up" | "down";
  size?: "xs" | "sm" | "md";
  triggerClassName?: string;
  menuClassName?: string;
  leadingDot?: "emerald" | "amber" | "zinc" | "sky";
  footerAction?: {
    label: string;
    onClick: () => void;
  };
}

const DOT_COLOR: Record<"emerald" | "amber" | "zinc" | "sky", string> = {
  emerald: "bg-emerald-400",
  amber: "bg-amber-400",
  zinc: "bg-zinc-500",
  sky: "bg-sky-400",
};

/**
 * Custom accessible popover listbox that replaces raw HTML <select> elements
 * across Vinsin so desktop and mobile Chrome never trigger OS radio modals.
 */
export function GyraSelect({
  value,
  options,
  onChange,
  dark,
  ariaLabel,
  id,
  placeholder = "Select option",
  placement = "auto",
  size = "sm",
  triggerClassName = "",
  menuClassName = "",
  leadingDot,
  footerAction,
}: GyraSelectProps) {
  const [open, setOpen] = useState(false);
  const [openUp, setOpenUp] = useState(placement === "up");
  const [highlightedIdx, setHighlightedIdx] = useState(() =>
    Math.max(0, options.findIndex((o) => o.value === value)),
  );

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listboxId = useId();

  const selected = options.find((o) => o.value === value) ?? options[0];

  const computeOpenUp = () => {
    if (placement === "up") return true;
    if (placement === "down") return false;
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return false;
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const estimatedMenuHeight = Math.min(280, options.length * 46 + (footerAction ? 44 : 16));
    return spaceBelow < estimatedMenuHeight && spaceAbove > spaceBelow;
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setHighlightedIdx((prev) => (prev + 1) % Math.max(1, options.length));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setHighlightedIdx((prev) => (prev - 1 + options.length) % Math.max(1, options.length));
      } else if (e.key === "Home") {
        e.preventDefault();
        setHighlightedIdx(0);
      } else if (e.key === "End") {
        e.preventDefault();
        setHighlightedIdx(Math.max(0, options.length - 1));
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        const item = options[highlightedIdx];
        if (item) {
          onChange(item.value);
          setOpen(false);
          triggerRef.current?.focus();
        }
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, options, highlightedIdx, onChange]);

  const sizeStyles =
    size === "xs"
      ? "px-2 py-1 text-[11px] rounded-md"
      : size === "md"
        ? "px-3 py-2 text-[12.5px] rounded-xl"
        : "px-2.5 py-1.5 text-[12px] rounded-lg";

  const triggerColors = dark
    ? "border-white/[0.1] bg-[#14151A] text-[#E6E8EE] hover:border-white/[0.18] hover:bg-[#191B22]"
    : "border-black/[0.1] bg-white text-[#14171F] hover:border-black/[0.18] hover:bg-[#F7F7F5]";

  const menuSurface = dark
    ? "border-white/[0.12] bg-[#14161D] text-[#E6E8EE] shadow-[0_14px_40px_rgba(0,0,0,0.62)]"
    : "border-black/[0.12] bg-white text-[#14171F] shadow-[0_12px_32px_rgba(15,23,42,0.14)]";

  const activeDot = leadingDot ?? selected?.statusDot;

  return (
    <div ref={rootRef} className="relative min-w-0">
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        onClick={() => {
          setHighlightedIdx(Math.max(0, options.findIndex((o) => o.value === value)));
          if (!open) setOpenUp(computeOpenUp());
          setOpen((v) => !v);
        }}
        className={`flex w-full items-center justify-between gap-2 border outline-none transition-colors cursor-pointer ${sizeStyles} ${triggerColors} ${triggerClassName}`}
      >
        <span className="flex min-w-0 items-center gap-2">
          {activeDot && (
            <span
              aria-hidden
              className={`h-2 w-2 shrink-0 rounded-full ${DOT_COLOR[activeDot]}`}
            />
          )}
          <span className={`truncate ${selected?.mono ? "font-mono" : "font-medium"}`}>
            {selected?.label ?? placeholder}
          </span>
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${
            dark ? "text-[#7A808D]" : "text-zinc-500"
          } ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          className={`absolute left-0 right-0 z-[70] min-w-[210px] overflow-hidden rounded-xl border p-1 ${menuSurface} ${
            openUp ? "bottom-full mb-1.5" : "top-full mt-1.5"
          } ${menuClassName}`}
        >
          <div className="max-h-64 overflow-y-auto space-y-0.5 [scrollbar-width:thin]">
            {options.map((opt, idx) => {
              const isSelected = opt.value === value;
              const isHighlighted = idx === highlightedIdx;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setHighlightedIdx(idx)}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                    triggerRef.current?.focus();
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors cursor-pointer ${
                    isSelected
                      ? dark
                        ? "bg-white/[0.1] text-white"
                        : "bg-black/[0.06] text-zinc-950"
                      : isHighlighted
                        ? dark
                          ? "bg-white/[0.06] text-white"
                          : "bg-black/[0.04] text-zinc-950"
                        : dark
                          ? "text-[#D4D6DC]"
                          : "text-[#232730]"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {opt.statusDot && (
                      <span
                        aria-hidden
                        className={`h-2 w-2 shrink-0 rounded-full ${DOT_COLOR[opt.statusDot]}`}
                      />
                    )}
                    <div className="min-w-0">
                      <div
                        className={`truncate text-[12px] ${
                          opt.mono ? "font-mono" : "font-medium"
                        }`}
                      >
                        {opt.label}
                      </div>
                      {opt.subtitle && (
                        <div
                          className={`truncate text-[10.5px] ${
                            dark ? "text-[#8A909E]" : "text-zinc-500"
                          }`}
                        >
                          {opt.subtitle}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {opt.badge && (
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                          dark
                            ? "bg-white/[0.07] text-[#AEB4C2]"
                            : "bg-black/[0.05] text-zinc-600"
                        }`}
                      >
                        {opt.badge}
                      </span>
                    )}
                    {isSelected && (
                      <Check
                        className={`h-3.5 w-3.5 shrink-0 ${
                          dark ? "text-sky-400" : "text-[#2563EB]"
                        }`}
                      />
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {footerAction && (
            <div
              className={`mt-1 border-t pt-1 ${
                dark ? "border-white/[0.08]" : "border-black/[0.08]"
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  footerAction.onClick();
                }}
                className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[12px] font-medium cursor-pointer transition-colors ${
                  dark
                    ? "text-sky-300 hover:bg-sky-500/12"
                    : "text-[#1D4ED8] hover:bg-sky-50"
                }`}
              >
                <Plus className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{footerAction.label}</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
