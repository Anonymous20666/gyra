"use client";

import { useState } from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  Link2,
  Share2,
  X,
} from "lucide-react";
import {
  buildCioShareUrl,
  type DirectionId,
  type PrototypeProject,
} from "../data/prototypeEngine";

interface SharePreviewModalProps {
  open: boolean;
  dark: boolean;
  activeDirection: DirectionId;
  activeProject: PrototypeProject;
  cioSelectedDirection: DirectionId | null;
  onActivateCioReviewMode: () => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

const DIRECTION_CARDS: Array<{
  id: DirectionId;
  num: string;
  name: string;
  summary: string;
}> = [
  {
    id: "atelier",
    num: "01",
    name: "Atelier",
    summary: "Editorial light-first workbench — approachable for non-technical leaders & devs",
  },
  {
    id: "forge",
    num: "02",
    name: "Forge",
    summary: "Modular Pro Studio IDE — persistent explorer, split shell, ⌘K command palette",
  },
  {
    id: "conductor",
    num: "03",
    name: "Conductor",
    summary: "Autonomous Mission Control — live timeline scrubber & synchronized Vinsin Computer",
  },
];

export function SharePreviewModal({
  open,
  dark,
  activeDirection,
  activeProject,
  cioSelectedDirection,
  onActivateCioReviewMode,
  onNotify,
  onClose,
}: SharePreviewModalProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [urlTarget, setUrlTarget] = useState<"active" | "published">("active");

  if (!open) return null;

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const pathname = typeof window !== "undefined" ? window.location.pathname : "/";
  const allDirectionsUrl = buildCioShareUrl(origin, {
    direction: "all",
    projectSlug: activeProject.slug,
    reviewMode: true,
    target: urlTarget,
    pathname,
  });

  const copyValue = (id: string, value: string, toastMsg: string) => {
    void navigator.clipboard?.writeText(value);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    onNotify(toastMsg);
  };

  const executiveMessage = [
    `Hi — here is the interactive Vinsin redesign preview so you can compare all 3 directions live and select the one you want us to ship:`,
    ``,
    `Compare All 3 Directions (Interactive CIO Selector):`,
    allDirectionsUrl,
    ``,
    `Direct links:`,
    `• 01 Atelier (Editorial Workbench): ${buildCioShareUrl(origin, { direction: "atelier", projectSlug: activeProject.slug, reviewMode: true, target: urlTarget, pathname })}`,
    `• 02 Forge (Obsidian Studio): ${buildCioShareUrl(origin, { direction: "forge", projectSlug: activeProject.slug, reviewMode: true, target: urlTarget, pathname })}`,
    `• 03 Conductor (Mission Control): ${buildCioShareUrl(origin, { direction: "conductor", projectSlug: activeProject.slug, reviewMode: true, target: urlTarget, pathname })}`,
  ].join("\n");

  const panelBg = dark
    ? "bg-[#111114] border-white/[0.11] text-[#F4F4F6]"
    : "bg-white border-zinc-200 text-zinc-900";
  const cardBg = dark
    ? "bg-[#161619] border-white/[0.08]"
    : "bg-[#F7F6F3] border-zinc-200/90";
  const inputBg = dark
    ? "bg-[#0B0B0D] border-white/[0.1] text-[#F4F4F6]"
    : "bg-white border-zinc-300 text-zinc-900";
  const border = dark ? "border-white/[0.08]" : "border-zinc-200";
  const muted = dark ? "text-zinc-400" : "text-zinc-500";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 sm:p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Share preview link with CIO"
        onClick={(e) => e.stopPropagation()}
        className={`flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border shadow-2xl ${panelBg}`}
      >
        {/* Header */}
        <div className={`flex items-center justify-between gap-3 border-b px-5 py-3.5 ${border}`}>
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight">
              <Share2 className="h-4 w-4 text-sky-500" />
              <span>Share Preview Link for CIO Selection</span>
            </h2>
            <p className={`mt-0.5 text-[12px] ${muted}`}>
              Send one live interactive URL so your CIO can test Atelier, Forge, and Conductor and pick the winner.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share preview modal"
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg cursor-pointer ${
              dark ? "hover:bg-white/8 text-zinc-400" : "hover:bg-black/5 text-zinc-500"
            }`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Primary All-3 Comparison Link */}
          <div className={`rounded-2xl border p-4 space-y-3 ${cardBg}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[13px] font-semibold">
                  Recommended: All-3 Interactive Comparison Link
                </div>
                <div className={`text-[11.5px] ${muted}`}>
                  {urlTarget === "active"
                    ? "Active live workspace URL (works right now). Publish in AI Studio before using Public Share URL."
                    : "Public shared URL — active after clicking Publish / Share in AI Studio."}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div
                  role="group"
                  aria-label="Preview link target"
                  className={`inline-flex items-center rounded-lg p-0.5 text-[10.5px] font-medium ${
                    dark ? "bg-white/[0.07]" : "bg-black/[0.06]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setUrlTarget("active")}
                    className={`rounded-md px-2 py-0.5 cursor-pointer transition-colors ${
                      urlTarget === "active"
                        ? dark
                          ? "bg-white/[0.14] text-white"
                          : "bg-white text-zinc-950 shadow-xs"
                        : muted
                    }`}
                  >
                    Live Now
                  </button>
                  <button
                    type="button"
                    onClick={() => setUrlTarget("published")}
                    className={`rounded-md px-2 py-0.5 cursor-pointer transition-colors ${
                      urlTarget === "published"
                        ? dark
                          ? "bg-white/[0.14] text-white"
                          : "bg-white text-zinc-950 shadow-xs"
                        : muted
                    }`}
                  >
                    Published
                  </button>
                </div>
                {cioSelectedDirection && (
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-emerald-500">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>CIO Pick: {cioSelectedDirection}</span>
                  </span>
                )}
              </div>
            </div>

            <div className={`flex items-center gap-2 rounded-xl border px-3 py-2 ${inputBg}`}>
              <Link2 className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
              <input
                type="text"
                readOnly
                value={allDirectionsUrl}
                aria-label="Shareable CIO comparison link"
                className="min-w-0 flex-1 bg-transparent font-mono text-[11.5px] outline-none"
              />
              <button
                type="button"
                onClick={() =>
                  copyValue("all", allDirectionsUrl, "Copied CIO comparison preview link")
                }
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-1.5 text-[11.5px] font-semibold text-white hover:bg-[#1D4ED8] cursor-pointer whitespace-nowrap"
              >
                {copiedId === "all" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedId === "all" ? "Copied" : "Copy Link"}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => {
                  onActivateCioReviewMode();
                  onClose();
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${border} ${
                  dark ? "hover:bg-white/[0.06]" : "hover:bg-black/[0.04]"
                }`}
              >
                <Eye className="h-3.5 w-3.5 text-sky-500" />
                <span>Preview CIO Selection Bar Now</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  copyValue(
                    "msg",
                    executiveMessage,
                    "Copied executive summary + all preview links",
                  )
                }
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${border} ${
                  dark ? "hover:bg-white/[0.06]" : "hover:bg-black/[0.04]"
                }`}
              >
                {copiedId === "msg" ? (
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                ) : (
                  <Copy className="h-3.5 w-3.5 text-sky-500" />
                )}
                <span>{copiedId === "msg" ? "Message Copied" : "Copy Ready-to-Send Note"}</span>
              </button>
            </div>
          </div>

          {/* Direct Per-Direction Links */}
          <div className="space-y-2">
            <div className={`text-[11.5px] font-medium ${muted}`}>
              Or share a direct link to one specific direction
            </div>
            <div className="space-y-2">
              {DIRECTION_CARDS.map((d) => {
                const directUrl = buildCioShareUrl(origin, {
                  direction: d.id,
                  projectSlug: activeProject.slug,
                  reviewMode: true,
                  target: urlTarget,
                  pathname,
                });
                const isCurrent = activeDirection === d.id;
                return (
                  <div
                    key={d.id}
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 ${cardBg}`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className={`font-mono text-[10.5px] ${muted}`}>{d.num}</span>
                        <span className="text-[13px] font-semibold">{d.name}</span>
                        {isCurrent && (
                          <span className="font-mono text-[10px] text-sky-500">· Viewing now</span>
                        )}
                      </div>
                      <div className={`text-[11.5px] ${muted}`}>{d.summary}</div>
                      <div className={`mt-1 truncate font-mono text-[10.5px] opacity-75 ${muted}`}>
                        {directUrl}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          copyValue(d.id, directUrl, `Copied direct ${d.name} preview link`)
                        }
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-medium cursor-pointer transition-colors ${border} ${
                          dark ? "hover:bg-white/[0.06]" : "hover:bg-white"
                        }`}
                      >
                        {copiedId === d.id ? (
                          <Check className="h-3.5 w-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        <span>{copiedId === d.id ? "Copied" : "Copy"}</span>
                      </button>
                      <a
                        href={directUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Open ${d.name} preview in new tab`}
                        className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${border} ${muted} hover:text-current`}
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
