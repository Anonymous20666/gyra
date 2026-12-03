"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  ArrowUpRight,
  Code2,
  CreditCard,
  Lock,
  MessageSquare,
  MoveHorizontal,
  X,
} from "lucide-react";
import { STUDIO_ENGINE_SPECS, type StudioSection } from "./studioCore";
import type { PaywallReason } from "./useStudioEngine";

/**
 * Interactive pointer-draggable Before / After image comparator for Photo Edit templates.
 */
export function BeforeAfterSlider({
  beforeSrc,
  afterSrc,
  beforeLabel = "Original",
  afterLabel = "Transformed",
  alt,
  className = "aspect-[16/10]",
}: {
  beforeSrc: string;
  afterSrc: string;
  beforeLabel?: string;
  afterLabel?: string;
  alt: string;
  className?: string;
}) {
  const [split, setSplit] = useState(50);
  const draggingRef = useRef(false);
  const stageRef = useRef<HTMLDivElement>(null);

  const updateFromClientX = (clientX: number) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSplit(Math.min(92, Math.max(8, Math.round(pct))));
  };

  return (
    <div
      ref={stageRef}
      onPointerDown={(e) => {
        e.stopPropagation();
        draggingRef.current = true;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        updateFromClientX(e.clientX);
      }}
      onPointerMove={(e) => {
        if (!draggingRef.current) return;
        e.stopPropagation();
        updateFromClientX(e.clientX);
      }}
      onPointerUp={(e) => {
        draggingRef.current = false;
        try {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        } catch {
          // ignore
        }
      }}
      onPointerCancel={() => {
        draggingRef.current = false;
      }}
      className={`relative w-full overflow-hidden bg-[#0A0B0E] select-none cursor-ew-resize touch-none ${className}`}
    >
      <img
        src={afterSrc}
        alt={`${alt} — ${afterLabel}`}
        draggable={false}
        referrerPolicy="no-referrer"
        className="h-full w-full object-cover"
      />
      <div
        className="absolute inset-0 overflow-hidden"
        style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}
      >
        <img
          src={beforeSrc}
          alt={`${alt} — ${beforeLabel}`}
          draggable={false}
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover"
        />
      </div>

      {/* Hairline divider + drag knob */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 z-10 w-px bg-white/80"
        style={{ left: `${split}%` }}
      >
        <div className="absolute left-1/2 top-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/30 bg-black/85 text-white shadow-lg">
          <MoveHorizontal className="h-4 w-4" />
        </div>
      </div>

      {/* Measured scrim labels */}
      <span className="pointer-events-none absolute left-3 top-3 bg-black/75 px-2.5 py-1 text-[11px] font-medium tracking-wide text-zinc-200 backdrop-blur-sm">
        {beforeLabel}
      </span>
      <span className="pointer-events-none absolute right-3 top-3 bg-black/75 px-2.5 py-1 text-[11px] font-medium tracking-wide text-white backdrop-blur-sm">
        {afterLabel}
      </span>

      <input
        type="range"
        min={8}
        max={92}
        value={split}
        onChange={(e) => setSplit(Number(e.target.value))}
        onPointerDown={(e) => e.stopPropagation()}
        aria-label={`Compare ${beforeLabel} and ${afterLabel}`}
        className="sr-only"
      />
    </div>
  );
}

/**
 * Clean, zero-emoji subscription / credit top-up modal connected to real /upgrade & /credits routes.
 */
export function StudioPaywallModal({
  open,
  reason,
  balanceUsd,
  onClose,
}: {
  open: boolean;
  reason: PaywallReason;
  balanceUsd: number;
  onClose: () => void;
}) {
  if (!open) return null;

  const isCredits = reason === "credits";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="studio-paywall-title"
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/85 p-5 backdrop-blur-sm"
    >
      <div className="relative w-full max-w-md border border-[#242832] bg-[#0B0D11] p-7 text-left shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close upgrade dialog"
          className="absolute right-4 top-4 inline-flex h-9 w-9 items-center justify-center text-zinc-400 transition-colors hover:bg-white/5 hover:text-white cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="mb-5 inline-flex h-11 w-11 items-center justify-center border border-[#2A3B4C] bg-[#101C26] text-[#6FB4DA]">
          {isCredits ? <CreditCard className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
        </div>

        <h2
          id="studio-paywall-title"
          className="font-display text-2xl font-semibold tracking-tight text-white"
        >
          {isCredits ? "Insufficient Studio credits" : "SuperGyra membership required"}
        </h2>

        <p className="mt-2.5 text-sm leading-relaxed text-zinc-400">
          {isCredits
            ? `Each 720p video render on LTX-Video 13B costs $${STUDIO_ENGINE_SPECS.costUsd.toFixed(
                2
              )} (≈ ₦${STUDIO_ENGINE_SPECS.costNgn.toLocaleString()}). Your current balance is $${balanceUsd.toFixed(
                2
              )}.`
            : "Studio video generation and photo animation are included with an active SuperGyra membership plus pay-per-render credits."}
        </p>

        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
          <Link
            href={isCredits ? "/credits" : "/upgrade"}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 bg-white px-5 text-sm font-medium text-black transition-colors hover:bg-zinc-200 whitespace-nowrap"
          >
            <span>{isCredits ? "Add Credits" : "Upgrade to SuperGyra"}</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] items-center justify-center border border-[#272B35] px-5 text-sm font-medium text-zinc-300 transition-colors hover:border-zinc-500 hover:text-white cursor-pointer whitespace-nowrap"
          >
            Not now
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Honest, purposeful Ask & Build workspace surfaces inside Studio.
 * Connects directly to Gyra's real live Chat (/dashboard) and Forge Coding (/coding)
 * apps instead of showing a dead "coming soon" sentence.
 */
export function StudioSectionBridge({
  section,
  onReturnToImagine,
}: {
  section: Exclude<StudioSection, "imagine">;
  onReturnToImagine: () => void;
}) {
  const router = useRouter();
  const [quickPrompt, setQuickPrompt] = useState("");

  const isAsk = section === "ask";

  const handleLaunch = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickPrompt.trim();
    if (isAsk) {
      if (trimmed) {
        try {
          sessionStorage.setItem("gyra:pending_prompt_v1", trimmed);
        } catch {
          // ignore storage restriction
        }
        router.push(`/dashboard?prompt=${encodeURIComponent(trimmed)}`);
      } else {
        router.push("/dashboard");
      }
    } else {
      router.push("/coding");
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-5 py-12 sm:px-8 sm:py-16">
      <div className="border border-[#1E222B] bg-[#0B0D12] p-6 sm:p-9">
        <div className="flex items-center justify-between gap-4 border-b border-[#1A1E26] pb-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center border border-[#243747] bg-[#0E1922] text-[#6EB2D8]">
              {isAsk ? <MessageSquare className="h-5 w-5" /> : <Code2 className="h-5 w-5" />}
            </div>
            <div>
              <h2 className="font-display text-2xl font-semibold tracking-tight text-white">
                {isAsk ? "Studio Ask" : "Studio Build"}
              </h2>
              <p className="text-xs text-zinc-400">
                {isAsk
                  ? "Connected to Gyra Chat · Gyra 1.0 & SuperGyra 2.0"
                  : "Connected to Forge Coding Workspace · Isolated Linux Sandbox"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onReturnToImagine}
            className="text-xs font-medium text-zinc-400 transition-colors hover:text-white cursor-pointer whitespace-nowrap"
          >
            Back to Imagine
          </button>
        </div>

        <p className="mt-5 text-sm leading-relaxed text-zinc-300">
          {isAsk
            ? "Dedicated in-Studio Ask mode is currently expanding. You can start your conversation right now in Gyra Chat — including live web grounding, PDF analysis, voice, and Gyra Pro Ultra image generation and editing."
            : "Dedicated in-Studio Build mode is currently expanding. Full autonomous engineering with an interactive file tree, code editor, and live terminal is available immediately inside Gyra Forge Coding Workspace."}
        </p>

        <form onSubmit={handleLaunch} className="mt-6 space-y-4">
          {isAsk && (
            <div>
              <label
                htmlFor="studio-bridge-prompt"
                className="mb-2 block text-xs font-medium text-zinc-400"
              >
                Draft a prompt to open directly in Gyra Chat
              </label>
              <textarea
                id="studio-bridge-prompt"
                rows={3}
                value={quickPrompt}
                onChange={(e) => setQuickPrompt(e.target.value)}
                placeholder="Write a shot list for a 15-second architectural film, or describe an image to generate with Gyra Pro Ultra..."
                className="w-full resize-none border border-[#222732] bg-[#06070A] px-4 py-3 text-sm text-white placeholder:text-zinc-500 focus:border-[#5B9EC2] focus:outline-none"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              className="inline-flex min-h-[44px] items-center gap-2 bg-[#1F5B7C] px-5 text-sm font-medium text-white transition-colors hover:bg-[#286F96] cursor-pointer whitespace-nowrap"
            >
              <span>{isAsk ? "Open in Gyra Chat" : "Open Forge Coding Workspace"}</span>
              <ArrowUpRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onReturnToImagine}
              className="inline-flex min-h-[44px] items-center border border-[#252A35] px-5 text-sm font-medium text-zinc-300 transition-colors hover:border-zinc-500 hover:text-white cursor-pointer whitespace-nowrap"
            >
              Return to Imagine Studio
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/**
 * Slim, non-sticky concept comparison bar so the user can effortlessly switch
 * between Concept A, Concept B, Compare, and Current /studio on mobile & desktop.
 */
export function ConceptSwitchRibbon({
  active,
}: {
  active: "home" | "concept-a" | "concept-b" | "compare";
}) {
  return (
    <div className="border-b border-[#191C24] bg-[#040507] px-3 py-2 text-white sm:px-6">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-2 sm:gap-3">
        <span className="hidden text-[11px] font-medium text-zinc-400 sm:inline whitespace-nowrap">
          Gyra Studio Redesign Preview
        </span>
        <div
          role="navigation"
          aria-label="Studio redesign concepts"
          className="flex flex-1 items-center justify-between gap-1.5 sm:flex-initial sm:justify-end"
        >
          <div className="inline-flex items-center border border-[#1E232D] bg-[#080A0F] p-0.5">
            <Link
              href="/studio/concept-a"
              aria-current={active === "concept-a" ? "page" : undefined}
              className={`px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap sm:px-3 ${
                active === "concept-a"
                  ? "bg-[#1F5B7C] text-white"
                  : "text-zinc-300 hover:bg-white/[0.06] hover:text-white"
              }`}
            >
              Concept A<span className="hidden sm:inline"> · Cinematic</span>
            </Link>
            <Link
              href="/studio/concept-b"
              aria-current={active === "concept-b" ? "page" : undefined}
              className={`px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap sm:px-3 ${
                active === "concept-b"
                  ? "bg-[#1F5B7C] text-white"
                  : "text-zinc-300 hover:bg-white/[0.06] hover:text-white"
              }`}
            >
              Concept B<span className="hidden sm:inline"> · Workspace</span>
            </Link>
          </div>
          <div className="flex items-center gap-2.5 pl-1 text-xs text-zinc-300 sm:gap-3 sm:pl-2">
            <Link
              href="/studio/compare"
              aria-current={active === "compare" ? "page" : undefined}
              className={`transition-colors whitespace-nowrap ${
                active === "compare"
                  ? "text-white underline underline-offset-4"
                  : active === "home"
                    ? "bg-white px-2.5 py-1 font-semibold text-black hover:bg-zinc-200"
                    : "text-zinc-400 hover:text-white"
              }`}
            >
              Compare
            </Link>
            <Link
              href="/studio"
              className="hidden text-zinc-400 transition-colors hover:text-white md:inline whitespace-nowrap"
            >
              Current Studio
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
