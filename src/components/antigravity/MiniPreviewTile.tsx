"use client";

import { Eye, Globe, Kanban, Loader2, Monitor, Swords, Database } from "lucide-react";
import { useCodingStore } from "@/src/lib/workspaceStore";

/**
 * Compact, physically attached Mini Preview tile positioned directly on the LEFT side
 * of the persistent prompt composer ([Mini Preview] [Prompt Composer............]).
 * Renders a real live visual miniature of the active preview surface or status without
 * obstructing the conversation or floating over controls.
 */
export function MiniPreviewTile({
  onOpenPreview,
  isExpanded,
}: {
  onOpenPreview: () => void;
  isExpanded: boolean;
}) {
  const snapshot = useCodingStore((s) =>
    s.scrubIndex !== null && s.frames[s.scrubIndex]
      ? s.frames[s.scrubIndex].snapshot
      : s.live,
  );
  const telemetry = useCodingStore((s) => s.telemetry);
  const sandbox = useCodingStore((s) => s.sandbox);

  const isStreaming = telemetry.state === "streaming";
  const hasRealSandboxPreview = Boolean(sandbox.previewUrl);

  // Determine live miniature surface state based on active feature state (not static tab lists)
  const previewType = snapshot.arenaState
    ? "arena"
    : snapshot.browserState
      ? "browser"
      : snapshot.kanbanState
        ? "board"
        : snapshot.schemaState
          ? "schema"
          : snapshot.previewKind;

  const isReady =
    hasRealSandboxPreview ||
    Object.keys(snapshot.files).length > 0 ||
    (snapshot.previewKind === "saas_dashboard" && snapshot.previewStage >= 1) ||
    snapshot.previewKind === "arena_merged" ||
    snapshot.previewKind === "design_canvas" ||
    snapshot.previewKind === "checkpoint_app" ||
    snapshot.previewKind === "mcp_deploy_app" ||
    Boolean(snapshot.arenaState?.sideA.previewReady) ||
    Boolean(snapshot.browserState) ||
    Boolean(snapshot.kanbanState) ||
    Boolean(snapshot.schemaState);

  const label =
    previewType === "arena"
      ? "Arena"
      : previewType === "browser"
        ? "Browser"
        : previewType === "board"
          ? "Board"
          : previewType === "schema"
            ? "Schema"
            : "Preview";

  return (
    <button
      type="button"
      onClick={onOpenPreview}
      title={isExpanded ? `Hide ${label} panel` : `Open live ${label}`}
      aria-label={`Open live ${label}`}
      className={`group relative flex w-[68px] sm:w-[78px] shrink-0 flex-col justify-between overflow-hidden rounded-2xl border p-1.5 text-left transition-all cursor-pointer select-none ${
        isExpanded
          ? "border-sky-400/55 bg-[#12161E] shadow-[0_0_0_1px_rgba(56,189,248,0.2)]"
          : "border-white/10 bg-[#131316] hover:border-white/25 hover:bg-[#17171B]"
      }`}
    >
      {/* Miniature Visual Thumbnail */}
      <div className="relative h-[46px] w-full overflow-hidden rounded-lg border border-white/[0.07] bg-[#09090B]">
        {isReady ? (
          previewType === "saas_dashboard" ? (
            /* Live miniature SaaS chart + KPI skeleton reflecting real state */
            <div className="flex h-full flex-col justify-between p-1.5">
              <div className="grid grid-cols-3 gap-1">
                <div className="h-2.5 rounded-[2px] bg-white/10" />
                <div className="h-2.5 rounded-[2px] bg-white/10" />
                <div className="h-2.5 rounded-[2px] bg-emerald-400/25" />
              </div>
              <svg viewBox="0 0 64 20" className="h-5 w-full" preserveAspectRatio="none">
                <path
                  d="M0 17 L14 14 L28 11 L42 8 L54 5 L64 2 L64 20 L0 20 Z"
                  fill="rgba(56,189,248,0.2)"
                />
                <path
                  d="M0 17 L14 14 L28 11 L42 8 L54 5 L64 2"
                  fill="none"
                  stroke="#38BDF8"
                  strokeWidth="1.6"
                />
              </svg>
            </div>
          ) : previewType === "arena" ? (
            <div className="grid h-full grid-cols-2 gap-1 p-1.5">
              <div className="rounded-[3px] border border-sky-400/35 bg-sky-500/10 flex items-center justify-center">
                <Swords className="h-3 w-3 text-sky-400" />
              </div>
              <div className="rounded-[3px] border border-emerald-400/35 bg-emerald-500/10" />
            </div>
          ) : previewType === "browser" ? (
            <div className="flex h-full flex-col p-1.5 gap-1">
              <div className="h-1.5 w-full rounded-full bg-white/10" />
              <div className="flex flex-1 items-center justify-center rounded-[3px] border border-white/10 bg-white/[0.03]">
                <Globe
                  className={`h-3.5 w-3.5 ${
                    snapshot.browserState?.checkoutPhase === "error_500"
                      ? "text-rose-400"
                      : snapshot.browserState?.checkoutPhase === "fixed_success"
                        ? "text-emerald-400"
                        : "text-sky-400"
                  }`}
                />
              </div>
            </div>
          ) : previewType === "board" ? (
            <div className="grid h-full grid-cols-4 gap-0.5 p-1.5">
              <div className="rounded-[2px] bg-white/[0.06]" />
              <div className="rounded-[2px] bg-sky-400/20" />
              <div className="rounded-[2px] bg-amber-400/25" />
              <div className="rounded-[2px] bg-emerald-400/35" />
            </div>
          ) : previewType === "schema" ? (
            <div className="flex h-full items-center justify-center gap-1 p-1.5">
              <Database className="h-3.5 w-3.5 text-emerald-400" />
              <div className="h-px w-3 bg-sky-400/60" />
              <div className="h-4 w-4 rounded-[3px] border border-sky-400/40 bg-sky-500/10" />
            </div>
          ) : previewType === "design_canvas" ? (
            <div className="flex h-full flex-col justify-center gap-1 p-1.5">
              <div className="h-2 w-10 rounded-[2px] bg-zinc-200/70" />
              <div className="h-1.5 w-12 rounded-[2px] bg-white/15" />
              <div className="h-2.5 w-7 rounded-[3px] bg-sky-400/80" />
            </div>
          ) : (
            <div className="grid h-full place-items-center">
              <Eye className="h-3.5 w-3.5 text-emerald-400" />
            </div>
          )
        ) : isStreaming ? (
          <div className="grid h-full place-items-center">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
          </div>
        ) : (
          <div className="grid h-full place-items-center">
            <Monitor className="h-3.5 w-3.5 text-zinc-600" />
          </div>
        )}

        {/* Live status dot */}
        <span
          className={`absolute right-1 top-1 h-1.5 w-1.5 rounded-full ${
            isReady
              ? "bg-emerald-400"
              : isStreaming
                ? "bg-sky-400 animate-pulse"
                : "bg-zinc-600"
          }`}
        />
      </div>

      {/* Subtle Label Footer */}
      <div className="mt-1 flex items-center justify-between px-0.5">
        <span className="truncate font-mono text-[9.5px] font-medium text-zinc-400 group-hover:text-zinc-100">
          {label}
        </span>
        {previewType === "board" ? (
          <Kanban className="h-2.5 w-2.5 text-zinc-500 shrink-0" />
        ) : null}
      </div>
    </button>
  );
}
