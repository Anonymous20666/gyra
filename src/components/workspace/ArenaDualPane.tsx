"use client";

import { useEffect, useState } from "react";
import {
  Award,
  Check,
  Code2,
  Eye,
  Folder,
  LayoutGrid,
  Loader2,
  Maximize2,
  Swords,
} from "lucide-react";
import type { ArenaSideState } from "@/src/lib/demoTypes";
import { useCodingStore } from "@/src/lib/workspaceStore";
import { WorkedActivityGroup } from "../antigravity/WorkedActivityGroup";

export function InteractivePricingCalculator({
  variant,
}: {
  variant: "A" | "B";
}) {
  const [seats, setSeats] = useState(variant === "A" ? 12 : 25);
  const [annual, setAnnual] = useState(true);
  const [tier, setTier] = useState<"pro" | "scale" | "enterprise">("scale");
  const [addons, setAddons] = useState<{ sso: boolean; audit: boolean }>({
    sso: true,
    audit: variant === "B",
  });
  const [checkedOut, setCheckedOut] = useState(false);

  const basePerSeat = tier === "pro" ? 24 : tier === "scale" ? 49 : 89;
  const discountMult = annual ? 0.8 : 1;
  const addonCost = (addons.sso ? 120 : 0) + (addons.audit ? 180 : 0);
  const monthlyTotal = Math.round(seats * basePerSeat * discountMult + addonCost);
  const yearlySavings = annual ? Math.round(seats * basePerSeat * 0.2 * 12) : 0;

  if (variant === "A") {
    return (
      <div className="bg-[#0C0C0F] p-3.5">
        <div className="mx-auto max-w-sm rounded-xl border border-white/10 bg-[#131317] p-3.5">
          <div className="flex items-center justify-between border-b border-white/8 pb-2.5">
            <div>
              <div className="font-mono text-[9.5px] uppercase tracking-wider text-sky-400">
                Compute Pricing Engine
              </div>
              <h4 className="text-[13.5px] font-semibold text-zinc-100">
                Vinsin Cloud Seats
              </h4>
            </div>
            <button
              type="button"
              onClick={() => setAnnual((a) => !a)}
              className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] transition-colors cursor-pointer ${
                annual
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                  : "border-white/10 bg-white/[0.04] text-zinc-400"
              }`}
            >
              {annual ? "Annual (−20%)" : "Monthly"}
            </button>
          </div>

          <div className="mt-2.5 grid grid-cols-3 gap-1.5">
            {(["pro", "scale", "enterprise"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setTier(t);
                  setCheckedOut(false);
                }}
                className={`rounded-md border py-1 font-mono text-[10.5px] capitalize transition-colors cursor-pointer ${
                  tier === t
                    ? "border-sky-400/60 bg-sky-500/15 text-sky-100"
                    : "border-white/8 bg-[#09090B] text-zinc-400 hover:border-white/20"
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <div className="mt-3">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-zinc-400">Active Engineers</span>
              <span className="font-mono font-semibold text-zinc-100 tabular-nums">
                {seats} seats
              </span>
            </div>
            <input
              type="range"
              min={2}
              max={100}
              value={seats}
              onChange={(e) => {
                setSeats(Number(e.target.value));
                setCheckedOut(false);
              }}
              className="mt-1 w-full accent-sky-400 cursor-ew-resize"
            />
          </div>

          <div className="mt-2.5 space-y-1 text-[11px]">
            <label className="flex items-center justify-between rounded border border-white/8 bg-[#09090B] px-2.5 py-1.5 cursor-pointer">
              <span className="inline-flex items-center gap-2 text-zinc-300">
                <input
                  type="checkbox"
                  checked={addons.sso}
                  onChange={() => setAddons((a) => ({ ...a, sso: !a.sso }))}
                  className="accent-sky-400"
                />
                SAML SSO + SCIM
              </span>
              <span className="font-mono text-zinc-500">+$120/mo</span>
            </label>
            <label className="flex items-center justify-between rounded border border-white/8 bg-[#09090B] px-2.5 py-1.5 cursor-pointer">
              <span className="inline-flex items-center gap-2 text-zinc-300">
                <input
                  type="checkbox"
                  checked={addons.audit}
                  onChange={() => setAddons((a) => ({ ...a, audit: !a.audit }))}
                  className="accent-sky-400"
                />
                SOC2 Audit Stream
              </span>
              <span className="font-mono text-zinc-500">+$180/mo</span>
            </label>
          </div>

          <div className="mt-3 rounded-lg border border-white/10 bg-[#09090B] p-2.5">
            <div className="flex items-baseline justify-between">
              <span className="font-mono text-[20px] font-semibold text-white tabular-nums">
                ${monthlyTotal.toLocaleString()}
                <span className="text-[11px] font-normal text-zinc-500">/mo</span>
              </span>
              {yearlySavings > 0 && (
                <span className="font-mono text-[10px] text-emerald-400 tabular-nums">
                  Save ${yearlySavings.toLocaleString()}/yr
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setCheckedOut(true)}
              className={`mt-2 flex w-full items-center justify-center gap-1.5 rounded-md py-1.5 text-[11.5px] font-semibold transition-colors cursor-pointer ${
                checkedOut
                  ? "bg-emerald-500 text-zinc-950"
                  : "bg-zinc-100 text-zinc-950 hover:bg-white"
              }`}
            >
              {checkedOut ? (
                <>
                  <Check className="h-3.5 w-3.5" /> Checkout Session Created
                </>
              ) : (
                "Launch Instant Checkout"
              )}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-[#0B0D10] p-3.5">
      <div className="mx-auto max-w-sm rounded-xl border border-emerald-500/25 bg-[#101417] p-3.5">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[10px] uppercase tracking-wider text-emerald-400">
            Interactive Quote
          </span>
          <div className="inline-flex rounded border border-white/10 bg-[#09090B] p-0.5 font-mono text-[10px]">
            <button
              type="button"
              onClick={() => setAnnual(false)}
              className={`rounded px-2 py-0.5 cursor-pointer ${
                !annual ? "bg-white/12 text-white" : "text-zinc-500"
              }`}
            >
              Mo
            </button>
            <button
              type="button"
              onClick={() => setAnnual(true)}
              className={`rounded px-2 py-0.5 cursor-pointer ${
                annual ? "bg-emerald-500/20 text-emerald-200" : "text-zinc-500"
              }`}
            >
              Yr −20%
            </button>
          </div>
        </div>

        <div className="mt-2 flex items-baseline gap-2">
          <span className="font-mono text-[24px] font-bold text-zinc-100 tabular-nums">
            ${monthlyTotal.toLocaleString()}
          </span>
          <span className="font-mono text-[11px] text-zinc-500">USD / month</span>
        </div>

        <div className="mt-2.5 flex items-center gap-1.5">
          {[10, 25, 50, 100].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => {
                setSeats(preset);
                setCheckedOut(false);
              }}
              className={`flex-1 rounded border py-1 font-mono text-[10.5px] tabular-nums transition-colors cursor-pointer ${
                seats === preset
                  ? "border-emerald-400/60 bg-emerald-500/15 text-emerald-200"
                  : "border-white/8 bg-[#09090B] text-zinc-400 hover:border-white/20"
              }`}
            >
              {preset}
            </button>
          ))}
        </div>

        <div className="mt-2.5 space-y-1 rounded-md border border-white/8 bg-[#09090B] p-2 font-mono text-[10.5px] tabular-nums">
          <div className="flex justify-between text-zinc-300">
            <span>
              {seats} × {tier.toUpperCase()} (${Math.round(basePerSeat * discountMult)}/seat)
            </span>
            <span>${Math.round(seats * basePerSeat * discountMult).toLocaleString()}</span>
          </div>
          <div className="flex justify-between text-zinc-400">
            <span>Enterprise Security Pack</span>
            <span>${addonCost}</span>
          </div>
        </div>

        <div className="mt-2.5 flex items-center justify-between gap-2">
          {(["pro", "scale", "enterprise"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                setTier(t);
                setCheckedOut(false);
              }}
              className={`flex-1 rounded border py-1 text-[10.5px] font-medium capitalize cursor-pointer ${
                tier === t
                  ? "border-white/30 bg-white/10 text-white"
                  : "border-white/8 text-zinc-500 hover:text-zinc-300"
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setCheckedOut(true)}
          className={`mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-md py-1.5 text-[11.5px] font-semibold transition-colors cursor-pointer ${
            checkedOut
              ? "bg-emerald-400 text-zinc-950"
              : "bg-emerald-500 text-zinc-950 hover:bg-emerald-400"
          }`}
        >
          {checkedOut ? (
            <>
              <Check className="h-3.5 w-3.5" /> Invoice Locked — Ready to Pay
            </>
          ) : (
            "Proceed to Stripe Checkout"
          )}
        </button>
      </div>
    </div>
  );
}

/**
 * Arena Dual Option Card matching arena.ai/code reference:
 * - Header: `● Option A` (or revealed model name) + clickable `option-a/` folder link + Code/Preview toggle
 * - Upper Preview Well: `Building… / Preview will be available soon` -> transitions straight into Live Interactive Preview
 * - Lower Generating / Activity Well: full main-chat-grade WorkedActivityGroup (expandable live-streaming code, edits, thoughts, commands)
 */
export function ArenaCoderBox({
  side,
  revealed,
  isWinner,
  onToggleView,
}: {
  side: ArenaSideState;
  revealed: boolean;
  isWinner: boolean;
  compact?: boolean;
  onToggleView: (mode: "preview" | "code" | "activity") => void;
}) {
  const openFileInEditor = useCodingStore((s) => s.openFileInEditor);
  const openDiffReview = useCodingStore((s) => s.openDiffReview);

  const label = revealed ? side.revealedName : `Option ${side.id}`;
  const isReady = side.phase === "ready" && side.previewReady;

  return (
    <div
      className={`flex flex-col rounded-2xl border overflow-hidden transition-colors ${
        isWinner
          ? "border-emerald-500/45 bg-[#121614]"
          : "border-white/[0.08] bg-[#141416]"
      }`}
    >
      {/* Top Option Header (`● Option A`) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] bg-[#19191C] px-3.5 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          {isWinner ? (
            <Award className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
          ) : (
            <span
              className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                isReady
                  ? side.id === "A"
                    ? "bg-sky-400"
                    : "bg-emerald-400"
                  : "bg-zinc-100 animate-pulse"
              }`}
            />
          )}
          <span className="truncate font-mono text-[12px] font-medium text-zinc-100">
            {label}
          </span>
          {revealed && (
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[9.5px] tabular-nums ${
                isWinner
                  ? "bg-emerald-500/15 text-emerald-300"
                  : "bg-rose-500/15 text-rose-300"
              }`}
            >
              {side.elo} ({side.eloDelta})
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => openFileInEditor(side.filePath)}
            title={`Inspect ${side.folderPrefix}/ in VPS files`}
            className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#0F0F12] px-2 py-0.5 font-mono text-[10px] text-zinc-400 hover:border-white/20 hover:text-zinc-100 cursor-pointer"
          >
            <Folder className="h-2.5 w-2.5 text-sky-400" />
            {side.folderPrefix}/
          </button>

          {isReady && (
            <div className="flex rounded-md border border-white/10 bg-[#0D0D10] p-0.5">
              <button
                type="button"
                onClick={() => onToggleView("preview")}
                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] cursor-pointer ${
                  side.viewMode !== "code"
                    ? "bg-white/12 text-white"
                    : "text-zinc-500 hover:text-zinc-300"
                }`}
              >
                <Eye className="h-2.5 w-2.5" /> Preview
              </button>
              <button
                type="button"
                onClick={() => onToggleView("code")}
                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] cursor-pointer ${
                  side.viewMode === "code"
                    ? "bg-white/12 text-white"
                    : "text-zinc-500 hover:text-zinc-300"
                }`}
              >
                <Code2 className="h-2.5 w-2.5" /> Code
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Upper Preview Well: Building… placeholder -> Live Interactive Preview (or Code toggle) */}
      <div className="p-3 border-b border-white/[0.06]">
        {!isReady ? (
          <div className="flex items-center gap-3 rounded-xl border border-white/[0.07] bg-[#1A1A1D] px-3.5 py-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-white/[0.07] bg-[#222226] text-zinc-400">
              {side.phase === "building" ? (
                <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
              ) : (
                <LayoutGrid className="h-4 w-4 text-zinc-400" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-semibold text-zinc-100">
                  {side.phase === "building" ? "Compiling preview…" : "Building…"}
                </span>
                <span className="font-mono text-[10.5px] text-zinc-500 tabular-nums">
                  {side.progress}%
                </span>
              </div>
              <p className="text-[11.5px] text-zinc-400">
                Preview will be available soon
              </p>
              <div className="mt-2 h-0.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                <div
                  className={`h-full transition-all duration-150 ${
                    side.id === "A" ? "bg-sky-400" : "bg-emerald-400"
                  }`}
                  style={{ width: `${side.progress}%` }}
                />
              </div>
            </div>
          </div>
        ) : side.viewMode === "code" ? (
          <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0B0B0E]">
            <pre className="max-h-[260px] overflow-auto p-3 font-mono text-[11px] leading-[1.6] text-zinc-200 gyra-scroll">
              {side.code}
            </pre>
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-white/[0.08]">
            <InteractivePricingCalculator variant={side.id} />
          </div>
        )}
      </div>

      {/* Lower Generating / Main-Chat Activity Section inside this Option's Box */}
      <div className="bg-[#121215] px-3.5 py-2.5">
        {!side.worked ? (
          <div className="text-[12.5px] text-zinc-500 animate-pulse">
            Generating…
          </div>
        ) : (
          <div className="max-h-[250px] overflow-y-auto pr-1 gyra-scroll">
            <WorkedActivityGroup
              group={side.worked}
              onOpenFile={openFileInEditor}
              onOpenReview={openDiffReview}
            />
          </div>
        )}
      </div>
    </div>
  );
}

export function ArenaDualPane() {
  const snapshot = useCodingStore((s) =>
    s.scrubIndex !== null && s.frames[s.scrubIndex]
      ? s.frames[s.scrubIndex].snapshot
      : s.live,
  );
  const setArenaState = useCodingStore((s) => s.setArenaState);
  const arena = snapshot.arenaState;

  if (!arena) {
    return (
      <div className="grid h-full place-items-center bg-[#09090B] p-6 text-center text-[12px] text-zinc-500">
        Toggle <span className="mx-1 font-mono text-zinc-300">Dual</span> in the prompt bar to compare Option A and Option B side-by-side in isolated folders.
      </div>
    );
  }

  const revealed = arena.votedWinner !== null;

  return (
    <div className="flex h-full flex-col bg-[#09090B]">
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-white/8 bg-[#111113] px-3.5">
        <div className="flex items-center gap-2">
          <Swords className="h-3.5 w-3.5 text-amber-400" />
          <span className="text-[12px] font-semibold text-zinc-100">
            Dual Comparison · option-a/ vs option-b/
          </span>
        </div>
        <span className="font-mono text-[10.5px] text-zinc-400">
          {revealed
            ? `Option ${arena.votedWinner} promoted to workspace root`
            : "Independent builds · live preview inside each box"}
        </span>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-3 lg:grid-cols-2 gyra-scroll">
        <ArenaCoderBox
          side={arena.sideA}
          revealed={revealed}
          isWinner={arena.votedWinner === "A"}
          onToggleView={(mode) =>
            setArenaState((p) =>
              p ? { ...p, sideA: { ...p.sideA, viewMode: mode } } : p,
            )
          }
        />
        <ArenaCoderBox
          side={arena.sideB}
          revealed={revealed}
          isWinner={arena.votedWinner === "B"}
          onToggleView={(mode) =>
            setArenaState((p) =>
              p ? { ...p, sideB: { ...p.sideB, viewMode: mode } } : p,
            )
          }
        />
      </div>
    </div>
  );
}

/**
 * Inline Arena Dual cards rendered directly inside the unified single chat stream.
 * Renders stacked Option A / Option B cards on mobile and 2-up on wide desktop,
 * collapsing to a clean status strip only when the side Arena pane is already open beside chat.
 */
export function InlineArenaDuel({ title }: { title: string }) {
  const snapshot = useCodingStore((s) =>
    s.scrubIndex !== null && s.frames[s.scrubIndex]
      ? s.frames[s.scrubIndex].snapshot
      : s.live,
  );
  const setArenaState = useCodingStore((s) => s.setArenaState);
  const setActiveTab = useCodingStore((s) => s.setActiveTab);
  const workspaceOpen = useCodingStore((s) => s.workspaceOpen);
  const activeTab = useCodingStore((s) => s.live.activeTab);
  const setWorkspaceOpen = useCodingStore((s) => s.setWorkspaceOpen);
  const setMobileDrawerOpen = useCodingStore((s) => s.setMobileDrawerOpen);
  const [isDesktop, setIsDesktop] = useState(false);

  useEffect(() => {
    const mql = window.matchMedia("(min-width: 1024px)");
    const sync = () => setIsDesktop(mql.matches);
    sync();
    mql.addEventListener("change", sync);
    return () => mql.removeEventListener("change", sync);
  }, []);

  const arena = snapshot.arenaState;
  if (!arena) return null;

  const revealed = arena.votedWinner !== null;

  if (isDesktop && workspaceOpen && activeTab === "arena") {
    return (
      <div className="rounded-xl border border-white/[0.08] bg-[#131316] px-3.5 py-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2 text-[12px]">
          <span className="inline-flex items-center gap-1.5 font-medium text-zinc-200">
            <Swords className="h-3.5 w-3.5 text-amber-400" />
            {title}
          </span>
          <span className="font-mono text-[10.5px] text-zinc-500">
            Live in split Arena →
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2 font-mono text-[10.5px] tabular-nums">
          {[arena.sideA, arena.sideB].map((s) => (
            <div
              key={s.id}
              className="flex items-center justify-between rounded-lg border border-white/[0.06] bg-[#0B0B0E] px-2.5 py-1.5"
            >
              <span className="truncate text-zinc-300">
                {revealed ? s.revealedName : `Option ${s.id}`} ({s.folderPrefix}/)
              </span>
              <span className={s.phase === "ready" ? "text-emerald-400" : "text-sky-400"}>
                {s.phase === "ready" ? "Preview live" : `${s.progress}%`}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const openFullArena = () => {
    setActiveTab("arena");
    setWorkspaceOpen(true);
    setMobileDrawerOpen(true);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between px-0.5">
        <span className="inline-flex items-center gap-1.5 text-[12px] text-zinc-400">
          <Swords className="h-3.5 w-3.5 text-zinc-400" />
          <span className="font-medium text-zinc-200">{title}</span>
        </span>
        <button
          type="button"
          onClick={openFullArena}
          className="inline-flex items-center gap-1 font-mono text-[10.5px] text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer"
        >
          <Maximize2 className="h-3 w-3" />
          Split view
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <ArenaCoderBox
          side={arena.sideA}
          revealed={revealed}
          isWinner={arena.votedWinner === "A"}
          onToggleView={(mode) =>
            setArenaState((p) =>
              p ? { ...p, sideA: { ...p.sideA, viewMode: mode } } : p,
            )
          }
        />
        <ArenaCoderBox
          side={arena.sideB}
          revealed={revealed}
          isWinner={arena.votedWinner === "B"}
          onToggleView={(mode) =>
            setArenaState((p) =>
              p ? { ...p, sideB: { ...p.sideB, viewMode: mode } } : p,
            )
          }
        />
      </div>
    </div>
  );
}
