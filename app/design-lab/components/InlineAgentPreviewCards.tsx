"use client";

import { useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Blocks,
  Bug,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  Eye,
  FileText,
  Globe,
  Link2,
  Paintbrush,
  Play,
  RefreshCw,
  Rocket,
  Search,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { FileTypeIcon } from "./BrandFileIcons";
import { ActionableUrlAnchor, SmartLinkifiedText } from "./SmartLinkifiedText";
import {
  copyTextWithFallback,
  formatCompactUrlDisplay,
  isLocalWorkspacePreviewUrl,
  sanitizeLinkHref,
} from "@/app/lib/coding/messageFormatting";
import type { AgentInlinePreview } from "../data/prototypeEngine";

interface InlineAgentPreviewCardsProps {
  previews: AgentInlinePreview[];
  dark: boolean;
  knownFiles?: Set<string>;
  projectSlug?: string;
  onOpenBrowser: (url: string) => void;
  onOpenTerminal: (command?: string) => void;
  onOpenPreview: () => void;
  onOpenFile: (path: string) => void;
  onOpenDeploy?: () => void;
  onOpenConnectors?: (view?: "overview" | "browse") => void;
  onToggleConnector?: (id: string) => void;
  onOpenCrawler?: () => void;
  onRunTerminalCommand?: (cmd: string) => void;
}

function resolveAbsoluteCopyUrl(rawUrl: string): string {
  if (rawUrl.startsWith("/") && typeof window !== "undefined") {
    return `${window.location.origin}${rawUrl}`;
  }
  return rawUrl;
}

function CopyUrlChip({
  url,
  dark,
  compact = false,
}: {
  url: string;
  dark: boolean;
  compact?: boolean;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const ok = await copyTextWithFallback(resolveAbsoluteCopyUrl(url));
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      title="Copy URL"
      aria-label={copied ? "Copied URL" : "Copy URL"}
      className={`inline-flex items-center gap-1 rounded-lg border font-medium cursor-pointer transition-colors whitespace-nowrap touch-manipulation ${
        compact ? "px-2 py-1 text-[11px]" : "px-2.5 py-1.5 text-[11.5px]"
      } ${
        copied
          ? dark
            ? "border-emerald-400/35 bg-emerald-500/15 text-emerald-300"
            : "border-emerald-700/30 bg-emerald-50 text-emerald-800"
          : dark
            ? "border-white/[0.1] bg-white/[0.04] text-[#C8CDD8] hover:bg-white/[0.1] hover:text-white"
            : "border-black/[0.1] bg-white text-[#333A46] hover:bg-black/[0.05] hover:text-[#0C0E12]"
      }`}
    >
      {copied ? (
        <>
          <Check className="h-3 w-3 shrink-0 text-emerald-400" strokeWidth={2.2} />
          <span>Copied!</span>
        </>
      ) : (
        <>
          <Copy className="h-3 w-3 shrink-0" />
          <span>Copy URL</span>
        </>
      )}
    </button>
  );
}

/**
 * Interactive inline tool-call preview cards invoked directly by the Vinsin coding agent
 * inside the chat stream (Live Browser Preview, Smart Crawler, Web Search, Tunnel/Deploy,
 * Connectors/MCP, Security Scan, Visual Edit, and Terminal runs).
 */
export function InlineAgentPreviewCards({
  previews,
  dark,
  knownFiles,
  projectSlug,
  onOpenBrowser,
  onOpenTerminal,
  onOpenPreview,
  onOpenFile,
  onOpenDeploy,
  onOpenConnectors,
  onToggleConnector,
  onOpenCrawler,
  onRunTerminalCommand,
}: InlineAgentPreviewCardsProps) {
  const [reranIds, setReranIds] = useState<Record<string, boolean>>({});
  const [toggledConnIds, setToggledConnIds] = useState<Record<string, boolean>>({});
  const [reloadSeq, setReloadSeq] = useState<Record<string, number>>({});
  const [serverRowOpen, setServerRowOpen] = useState<Record<string, boolean>>({});

  if (!previews || previews.length === 0) return null;

  const cardSurface = dark
    ? "bg-transparent border-white/[0.065] text-[#ECEDF0]"
    : "bg-transparent border-[#E0DCD4] text-[#14161A]";
  const headerSurface = dark
    ? "bg-white/[0.015] border-white/[0.06]"
    : "bg-black/[0.02] border-[#E3DFD7]";
  const muted = dark ? "text-[#8B909C]" : "text-[#555B68]";
  const subtleDivider = dark ? "border-white/[0.06]" : "border-[#E3DFD7]";
  const okText = dark ? "text-emerald-400" : "text-emerald-700";
  const warnText = dark ? "text-amber-300" : "text-amber-700";
  const openBtnClass = dark
    ? "bg-white/[0.08] text-white hover:bg-white/[0.14]"
    : "bg-black/[0.06] text-[#0C0E12] hover:bg-black/[0.11]";

  return (
    <div className="space-y-3 w-full max-w-full min-w-0">
      {previews.map((item) => {
        if (item.kind === "browser") {
          const isLocal = isLocalWorkspacePreviewUrl(item.url);
          const safeExternal = !isLocal ? sanitizeLinkHref(item.url) : null;
          const proxyPreviewUrl = projectSlug
            ? `/api/coding/preview-proxy/${encodeURIComponent(projectSlug)}/`
            : item.url;

          return (
            <div
              key={item.id}
              className={`w-full max-w-full overflow-hidden rounded-2xl border transition-colors ${cardSurface}`}
            >
              {/* Clean Browser Chrome Bar */}
              <div
                className={`flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2.5 ${headerSurface}`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <Globe className={`h-4 w-4 shrink-0 ${dark ? "text-sky-400" : "text-[#2563EB]"}`} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-semibold leading-tight">
                      {item.title}
                    </div>
                    <div className={`mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums ${muted}`}>
                      {isLocal ? (
                        <button
                          type="button"
                          onClick={onOpenPreview}
                          className={`max-w-[220px] sm:max-w-[320px] truncate underline underline-offset-2 cursor-pointer ${
                            dark ? "text-emerald-300 hover:text-emerald-200" : "text-emerald-700 hover:text-emerald-900"
                          }`}
                        >
                          {item.url}
                        </button>
                      ) : safeExternal ? (
                        <a
                          href={safeExternal.safeHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`inline-flex max-w-[220px] sm:max-w-[320px] items-center gap-1 underline underline-offset-2 ${
                            dark ? "text-[#7DD3FC] hover:text-[#BAE6FD]" : "text-[#1D4ED8] hover:text-[#1E3A8A]"
                          }`}
                        >
                          <span className="truncate">{formatCompactUrlDisplay(safeExternal.safeHref, 36).compact}</span>
                          <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                        </a>
                      ) : (
                        <span className="truncate">{item.url}</span>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className={okText}>{item.statusCode} OK</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {item.consoleErrors === 0
                          ? "0 console errors"
                          : `${item.consoleErrors} console errors`}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap shrink-0 items-center gap-1.5">
                  {item.url && item.url !== "about:blank" && (
                    <CopyUrlChip
                      url={isLocal ? proxyPreviewUrl : item.url}
                      dark={dark}
                    />
                  )}
                  {isLocal ? (
                    <button
                      type="button"
                      onClick={onOpenPreview}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-2.5 py-1.5 text-[11.5px] font-semibold text-white hover:bg-[#1D4ED8] cursor-pointer transition-colors whitespace-nowrap touch-manipulation"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>Open Live Preview</span>
                    </button>
                  ) : safeExternal ? (
                    <a
                      href={safeExternal.safeHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-2.5 py-1.5 text-[11.5px] font-semibold text-white hover:bg-[#1D4ED8] transition-colors whitespace-nowrap touch-manipulation"
                    >
                      <span>Open Link</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => onOpenBrowser(item.url)}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold cursor-pointer transition-colors whitespace-nowrap touch-manipulation ${openBtnClass}`}
                  >
                    <span>{item.ctaLabel ?? "Browser"}</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Clean Live Rendered Snapshot Summary */}
              <div className="px-3.5 py-3 space-y-2.5">
                <div
                  className={`grid grid-cols-2 sm:grid-cols-3 divide-x rounded-xl border ${subtleDivider} ${
                    dark ? "bg-[#0B0B0E] divide-white/[0.07]" : "bg-[#FAF9F6] divide-black/[0.07]"
                  }`}
                >
                  {item.highlights.map((h) => (
                    <div key={h.label} className="px-3 py-2.5 min-w-0">
                      <div className={`truncate text-[11px] font-medium ${muted}`}>{h.label}</div>
                      <div
                        className={`mt-0.5 truncate font-mono text-[12.5px] font-semibold tabular-nums ${
                          h.tone === "ok"
                            ? okText
                            : h.tone === "warn"
                              ? warnText
                              : ""
                        }`}
                      >
                        {h.value}
                      </div>
                    </div>
                  ))}
                </div>
                <div className={`flex items-center justify-between text-[11.5px] ${muted}`}>
                  <span>{item.viewport}</span>
                  <button
                    type="button"
                    onClick={() => onOpenBrowser(item.url)}
                    className={`font-medium cursor-pointer hover:underline ${
                      dark ? "text-sky-400" : "text-[#2563EB]"
                    }`}
                  >
                    Inspect page &amp; console
                  </button>
                </div>
              </div>
            </div>
          );
        }

        if (item.kind === "terminal") {
          const didRerun = Boolean(reranIds[item.id]);
          return (
            <div
              key={item.id}
              className={`w-full max-w-full overflow-hidden rounded-2xl border transition-colors ${cardSurface}`}
            >
              <div
                className={`flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2.5 ${headerSurface}`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <Terminal className={`h-4 w-4 shrink-0 ${okText}`} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <code className="truncate font-mono text-[12.5px] font-semibold">
                        $ {item.command}
                      </code>
                    </div>
                    <div className={`mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums ${muted}`}>
                      <span className={item.exitCode === 0 ? okText : warnText}>
                        {item.exitCode === 0 ? "Passed" : `Exit ${item.exitCode}`}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{item.durationMs}ms</span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{item.cwd}</span>
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {onRunTerminalCommand && (
                    <button
                      type="button"
                      onClick={() => {
                        onRunTerminalCommand(item.command);
                        setReranIds((prev) => ({ ...prev, [item.id]: true }));
                        window.setTimeout(() => {
                          setReranIds((prev) => ({ ...prev, [item.id]: false }));
                        }, 1600);
                      }}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[12px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
                        dark
                          ? "text-[#B5BBC6] hover:bg-white/[0.06] hover:text-white"
                          : "text-[#4D5462] hover:bg-black/[0.05] hover:text-[#0C0E12]"
                      }`}
                    >
                      {didRerun ? (
                        <Check className={`h-3.5 w-3.5 ${okText}`} />
                      ) : (
                        <Play className="h-3 w-3" />
                      )}
                      <span>{didRerun ? "Ran" : "Re-run"}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenTerminal(item.command)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-semibold cursor-pointer transition-colors whitespace-nowrap ${openBtnClass}`}
                  >
                    <span>{item.ctaLabel ?? "Open Terminal"}</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div
                className={`gyra-code-scroll px-3.5 py-2.5 font-mono text-[11.5px] leading-[1.65] overflow-x-auto ${
                  dark ? "bg-[#09090C] text-[#D4D6DC]" : "bg-[#FAF9F6] text-[#1E232C]"
                }`}
              >
                {item.lines.map((line, i) => (
                  <div
                    key={`${item.id}-line-${i}`}
                    className={`whitespace-pre ${
                      line.trim().startsWith("✓") || line.includes("passed")
                        ? okText
                        : ""
                    }`}
                  >
                    <SmartLinkifiedText
                      text={line}
                      dark={dark}
                      knownFiles={knownFiles}
                      projectSlug={projectSlug}
                      onOpenFile={onOpenFile}
                      onOpenPreview={() => onOpenPreview()}
                    />
                  </div>
                ))}
              </div>
            </div>
          );
        }

        if (item.kind === "security") {
          return (
            <div
              key={item.id}
              className={`w-full max-w-full overflow-hidden rounded-2xl border transition-colors ${cardSurface}`}
            >
              <div
                className={`flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2.5 ${headerSurface}`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <ShieldCheck className={`h-4 w-4 shrink-0 ${okText}`} />
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold leading-tight">
                      Pre-Launch Security Scan
                    </div>
                    <div className={`mt-0.5 font-mono text-[11px] tabular-nums ${okText}`}>
                      {item.scoreLabel}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenFile("package.json")}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-semibold cursor-pointer transition-colors whitespace-nowrap ${openBtnClass}`}
                >
                  <span>{item.ctaLabel ?? "Inspect Files"}</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className={`divide-y px-3.5 ${dark ? "divide-white/[0.06]" : "divide-black/[0.06]"}`}>
                {item.checks.map((chk) => (
                  <div key={chk.label} className="flex items-center justify-between gap-3 py-2 text-[12.5px]">
                    <span className="inline-flex items-center gap-2 font-medium min-w-0">
                      {chk.status === "pass" ? (
                        <CheckCircle2 className={`h-3.5 w-3.5 shrink-0 ${okText}`} />
                      ) : (
                        <AlertTriangle className={`h-3.5 w-3.5 shrink-0 ${warnText}`} />
                      )}
                      <span className="truncate">{chk.label}</span>
                    </span>
                    <span className={`shrink-0 text-[11.5px] ${muted}`}>{chk.detail}</span>
                  </div>
                ))}
              </div>
            </div>
          );
        }

        if (item.kind === "visual_edit") {
          return (
            <div
              key={item.id}
              className={`w-full max-w-full overflow-hidden rounded-2xl border transition-colors ${cardSurface}`}
            >
              <div
                className={`flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2.5 ${headerSurface}`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Paintbrush className={`h-4 w-4 shrink-0 ${dark ? "text-sky-400" : "text-[#2563EB]"}`} />
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-semibold leading-tight">
                      Visual Edit · {item.targetElement}
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenFile(item.filePath)}
                      className={`mt-0.5 inline-flex items-center gap-1 font-mono text-[11px] hover:underline cursor-pointer ${
                        dark ? "text-sky-300" : "text-[#1D4ED8]"
                      }`}
                    >
                      <FileTypeIcon path={item.filePath} size={12} dark={dark} />
                      <span>{item.filePath}</span>
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onOpenPreview}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-semibold cursor-pointer transition-colors whitespace-nowrap ${openBtnClass}`}
                >
                  <span>{item.ctaLabel ?? "Open Live Preview"}</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="px-3.5 py-2.5 space-y-2">
                <p className={`text-[12.5px] leading-relaxed ${muted}`}>{item.summary}</p>
                <div
                  className={`divide-y rounded-xl border ${subtleDivider} ${
                    dark ? "bg-[#0B0B0E] divide-white/[0.06]" : "bg-[#FAF9F6] divide-black/[0.06]"
                  }`}
                >
                  {item.changes.map((c) => (
                    <div key={c.prop} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[11.5px]">
                      <span className="font-medium">{c.prop}</span>
                      <span className="font-mono text-[11px]">
                        <span className={`line-through opacity-60 mr-2 ${muted}`}>{c.before}</span>
                        <span className={okText}>{c.after}</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          );
        }

        if (item.kind === "connector") {
          const isConnected =
            item.connectorId in toggledConnIds ? toggledConnIds[item.connectorId] : item.connected;
          return (
            <div
              key={item.id}
              className={`w-full max-w-full overflow-hidden rounded-2xl border transition-colors ${cardSurface}`}
            >
              <div
                className={`flex flex-wrap items-center justify-between gap-2 px-3.5 py-3 ${headerSurface}`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Blocks
                    className={`h-4 w-4 shrink-0 ${
                      isConnected ? okText : dark ? "text-sky-400" : "text-[#2563EB]"
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[13px] font-semibold leading-tight">
                        {item.name}
                      </span>
                      <span className={`font-mono text-[10.5px] font-semibold ${isConnected ? okText : muted}`}>
                        {isConnected ? "Connected" : "Ready"}
                      </span>
                    </div>
                    <div className={`mt-0.5 truncate text-[11.5px] ${muted}`}>
                      {item.description}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {onToggleConnector && (
                    <button
                      type="button"
                      onClick={() => {
                        onToggleConnector(item.connectorId);
                        setToggledConnIds((prev) => ({
                          ...prev,
                          [item.connectorId]: !isConnected,
                        }));
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                        isConnected
                          ? dark
                            ? "border border-emerald-400/35 bg-emerald-500/12 text-emerald-300"
                            : "border border-emerald-700/30 bg-emerald-50 text-emerald-800"
                          : "bg-[#2563EB] text-white hover:bg-[#1D4ED8]"
                      }`}
                    >
                      {isConnected ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          <span>Connected</span>
                        </>
                      ) : (
                        <span>Connect</span>
                      )}
                    </button>
                  )}
                  {onOpenConnectors && (
                    <button
                      type="button"
                      onClick={() => onOpenConnectors("overview")}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[12px] font-medium cursor-pointer transition-colors whitespace-nowrap ${openBtnClass}`}
                    >
                      <span>{item.ctaLabel ?? "Manage"}</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        }

        if (item.kind === "crawler") {
          const safeCrawlHref = sanitizeLinkHref(item.url);
          return (
            <div
              key={item.id}
              className={`w-full max-w-full overflow-hidden rounded-2xl border transition-colors ${cardSurface}`}
            >
              <div
                className={`flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2.5 ${headerSurface}`}
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <Bug className={`h-4 w-4 shrink-0 ${dark ? "text-sky-400" : "text-[#2563EB]"}`} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-semibold leading-tight">
                      Crawled Docs · {item.domain}
                    </div>
                    <div className={`mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums ${muted}`}>
                      {safeCrawlHref ? (
                        <ActionableUrlAnchor
                          href={safeCrawlHref.safeHref}
                          label={safeCrawlHref.safeHref}
                          dark={dark}
                          onOpenPreview={() => onOpenPreview()}
                          onOpenFile={onOpenFile}
                        />
                      ) : null}
                      <span>{item.pagesCrawled} pages</span>
                      <span aria-hidden="true">·</span>
                      <span className={okText}>{item.tokensSavedPct}% noise stripped</span>
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap shrink-0 items-center gap-1.5">
                  {safeCrawlHref && <CopyUrlChip url={safeCrawlHref.safeHref} dark={dark} />}
                  {safeCrawlHref && (
                    <a
                      href={safeCrawlHref.safeHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-2.5 py-1.5 text-[11.5px] font-semibold text-white hover:bg-[#1D4ED8] transition-colors whitespace-nowrap touch-manipulation"
                    >
                      <span>Open Link</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  {item.savedFilePath && (
                    <button
                      type="button"
                      onClick={() => onOpenFile(item.savedFilePath)}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium cursor-pointer transition-colors whitespace-nowrap ${openBtnClass}`}
                    >
                      <FileText className="h-3.5 w-3.5" />
                      <span>Open Note</span>
                    </button>
                  )}
                  {onOpenCrawler && (
                    <button
                      type="button"
                      onClick={onOpenCrawler}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium cursor-pointer transition-colors whitespace-nowrap ${openBtnClass}`}
                    >
                      <span>{item.ctaLabel ?? "Crawler"}</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
              <div className="px-3.5 py-2.5 space-y-1.5">
                <p className={`text-[12.5px] leading-relaxed ${muted}`}>
                  <SmartLinkifiedText
                    text={item.summaryExcerpt}
                    dark={dark}
                    knownFiles={knownFiles}
                    projectSlug={projectSlug}
                    onOpenFile={onOpenFile}
                    onOpenPreview={() => onOpenPreview()}
                  />
                </p>
                {item.savedFilePath && (
                  <div className={`font-mono text-[11px] ${muted}`}>
                    Saved to{" "}
                    <button
                      type="button"
                      onClick={() => onOpenFile(item.savedFilePath)}
                      className={`underline underline-offset-2 cursor-pointer ${
                        dark ? "text-sky-300 hover:text-sky-200" : "text-[#1D4ED8] hover:text-[#1E3A8A]"
                      }`}
                    >
                      {item.savedFilePath}
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        }

        if (item.kind === "url_result") {
          const isLocal = Boolean(item.isLocalPreview) || isLocalWorkspacePreviewUrl(item.primaryUrl);
          const safePrimary = sanitizeLinkHref(item.primaryUrl);
          const LeadIcon =
            item.toolName === "web_search"
              ? Search
              : item.toolName === "expose_tunnel"
                ? Link2
                : Rocket;

          return (
            <div
              key={item.id}
              className={`w-full max-w-full overflow-hidden rounded-2xl border transition-colors ${cardSurface}`}
            >
              <div
                className={`flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2.5 ${headerSurface}`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <LeadIcon className={`h-4 w-4 shrink-0 ${dark ? "text-sky-400" : "text-[#2563EB]"}`} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-semibold leading-tight">
                      {item.title}
                    </div>
                    {item.subtitle && (
                      <div className={`mt-0.5 truncate font-mono text-[11px] ${muted}`}>
                        {item.subtitle}
                      </div>
                    )}
                  </div>
                </div>

                {(!item.items || item.items.length === 0) && safePrimary && (
                  <div className="flex flex-wrap shrink-0 items-center gap-1.5">
                    <CopyUrlChip url={safePrimary.safeHref} dark={dark} />
                    {isLocal ? (
                      <button
                        type="button"
                        onClick={onOpenPreview}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-[#1D4ED8] cursor-pointer transition-colors whitespace-nowrap touch-manipulation"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>Open Live Preview</span>
                      </button>
                    ) : (
                      <a
                        href={safePrimary.safeHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-[#1D4ED8] transition-colors whitespace-nowrap touch-manipulation"
                      >
                        <span>Open Link</span>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                )}
              </div>

              {item.items && item.items.length > 0 ? (
                <div className={`divide-y ${dark ? "divide-white/[0.06]" : "divide-black/[0.06]"}`}>
                  {item.items.map((hit, idx) => {
                    const safeHit = sanitizeLinkHref(hit.url);
                    if (!safeHit) return null;
                    return (
                      <div
                        key={`${item.id}-hit-${idx}`}
                        className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {hit.sourceType && (
                              <span
                                className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                                  dark ? "bg-white/[0.07] text-zinc-300" : "bg-zinc-100 text-zinc-700"
                                }`}
                              >
                                {hit.sourceType}
                              </span>
                            )}
                            <a
                              href={safeHit.safeHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`truncate text-[12.5px] font-semibold hover:underline ${
                                dark ? "text-[#7DD3FC]" : "text-[#1D4ED8]"
                              }`}
                            >
                              {hit.title}
                            </a>
                          </div>
                          <div className={`truncate font-mono text-[11px] ${muted}`}>
                            {formatCompactUrlDisplay(safeHit.safeHref, 52).compact}
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <CopyUrlChip url={safeHit.safeHref} dark={dark} compact />
                          <a
                            href={safeHit.safeHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap touch-manipulation ${openBtnClass}`}
                          >
                            <span>Open Link</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-[12px]">
                  {safePrimary && (
                    <ActionableUrlAnchor
                      href={safePrimary.safeHref}
                      label={safePrimary.safeHref}
                      dark={dark}
                      onOpenPreview={() => onOpenPreview()}
                      onOpenFile={onOpenFile}
                    />
                  )}
                  {item.relatedFilePath && (
                    <button
                      type="button"
                      onClick={() => onOpenFile(item.relatedFilePath!)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[11px] font-medium cursor-pointer ${
                        dark
                          ? "border-sky-400/30 bg-sky-500/12 text-sky-200 hover:bg-sky-500/20"
                          : "border-[#2563EB]/30 bg-sky-50 text-[#1D4ED8] hover:bg-sky-100"
                      }`}
                    >
                      <FileTypeIcon path={item.relatedFilePath} size={12} dark={dark} />
                      <span>{item.relatedFilePath}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        }

        // Live Workspace Preview Window (when previewUrl is our same-origin preview proxy) OR Deploy card
        if (item.previewUrl.startsWith("/api/coding/preview-proxy/")) {
          const seq = reloadSeq[item.id] ?? 0;
          const iframeSrc = `${item.previewUrl}${item.previewUrl.includes("?") ? "&" : "?"}_v=${seq}`;
          const isSrvOpen = Boolean(serverRowOpen[item.id]);
          return (
            <div key={item.id} className="space-y-2 w-full max-w-full min-w-0">
              <div className={`w-full max-w-full overflow-hidden rounded-2xl border transition-colors ${cardSurface}`}>
                <div
                  className={`flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2.5 ${headerSurface}`}
                >
                  <button
                    type="button"
                    onClick={onOpenPreview}
                    className="flex items-center gap-2 min-w-0 text-left cursor-pointer hover:opacity-90"
                  >
                    <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
                    <span className="truncate text-[13px] font-semibold">
                      {item.statusLabel.replace(/^Preview Live\s*·\s*/i, "Live App · ")}
                    </span>
                  </button>
                  <div className="flex flex-wrap shrink-0 items-center gap-1.5">
                    <CopyUrlChip url={item.previewUrl} dark={dark} />
                    <button
                      type="button"
                      onClick={() =>
                        setReloadSeq((prev) => ({ ...prev, [item.id]: (prev[item.id] ?? 0) + 1 }))
                      }
                      title="Reload live preview"
                      aria-label="Reload live preview"
                      className={`inline-flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer transition-colors ${openBtnClass}`}
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </button>
                    <a
                      href={item.previewUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Launch live preview in new browser tab"
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold transition-colors whitespace-nowrap touch-manipulation ${openBtnClass}`}
                    >
                      <span>Launch Tab</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                    <button
                      type="button"
                      onClick={onOpenPreview}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-[#1D4ED8] cursor-pointer transition-colors whitespace-nowrap touch-manipulation"
                    >
                      <span>{item.ctaLabel ?? "Open Live Preview"}</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="bg-[#0B0B0E]">
                  <iframe
                    key={iframeSrc}
                    src={iframeSrc}
                    title="Inline live application preview"
                    className="h-[340px] sm:h-[380px] w-full border-0 bg-[#0B0B0E]"
                  />
                </div>
              </div>

              {/* Clean collapsible dev-server status pill */}
              <div className={`w-full max-w-full overflow-hidden rounded-xl border ${cardSurface}`}>
                <button
                  type="button"
                  onClick={() =>
                    setServerRowOpen((prev) => ({ ...prev, [item.id]: !isSrvOpen }))
                  }
                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[12px] cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <Play className={`h-3 w-3 shrink-0 ${okText}`} />
                    <span className="font-medium truncate">Start workspace preview</span>
                    <span className={`font-mono text-[11px] truncate ${muted}`}>{item.branch}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 shrink-0">
                    {isSrvOpen ? (
                      <ChevronDown className={`h-3.5 w-3.5 ${muted}`} />
                    ) : (
                      <ChevronRight className={`h-3.5 w-3.5 ${muted}`} />
                    )}
                    <Check className={`h-3.5 w-3.5 ${okText}`} />
                  </span>
                </button>
                {isSrvOpen && (
                  <div
                    className={`border-t px-3 py-2 font-mono text-[11px] break-all ${subtleDivider} ${
                      dark ? "bg-[#09090C] text-zinc-300" : "bg-zinc-50 text-zinc-700"
                    }`}
                  >
                    Active preview server listening on isolated {item.branch} (proxied via{" "}
                    <button
                      type="button"
                      onClick={onOpenPreview}
                      className="underline underline-offset-2 text-sky-400 cursor-pointer"
                    >
                      {item.previewUrl}
                    </button>
                    )
                  </div>
                )}
              </div>
            </div>
          );
        }

        // Deploy / Publish Ready card
        const safeDeployUrl = sanitizeLinkHref(item.previewUrl);
        return (
          <div
            key={item.id}
            className={`w-full max-w-full overflow-hidden rounded-2xl border transition-colors ${cardSurface}`}
          >
            <div
              className={`flex flex-wrap items-center justify-between gap-2 px-3.5 py-3 ${headerSurface}`}
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <Rocket className={`h-4 w-4 shrink-0 ${okText}`} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-semibold leading-tight">
                    {item.statusLabel}
                  </div>
                  <div className={`mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums ${muted}`}>
                    {safeDeployUrl ? (
                      <ActionableUrlAnchor
                        href={safeDeployUrl.safeHref}
                        label={safeDeployUrl.safeHref}
                        dark={dark}
                        onOpenPreview={() => onOpenPreview()}
                        onOpenFile={onOpenFile}
                      />
                    ) : (
                      <span className="truncate">{item.previewUrl}</span>
                    )}
                    <span>· Branch {item.branch}</span>
                    <span>· {item.buildTimeSec}s</span>
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap shrink-0 items-center gap-1.5">
                {safeDeployUrl && <CopyUrlChip url={safeDeployUrl.safeHref} dark={dark} />}
                {safeDeployUrl && safeDeployUrl.kind === "external" ? (
                  <a
                    href={safeDeployUrl.safeHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-[#1D4ED8] transition-colors whitespace-nowrap touch-manipulation"
                  >
                    <span>Open Link</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={onOpenDeploy ?? onOpenPreview}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-[#1D4ED8] cursor-pointer transition-colors whitespace-nowrap touch-manipulation"
                  >
                    <span>{item.ctaLabel ?? "Open Live Preview"}</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
