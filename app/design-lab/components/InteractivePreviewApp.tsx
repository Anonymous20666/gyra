"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { GyraPreBootScreen } from "@/app/components/GyraOrbitalLoader";
import {
  AlertTriangle,
  Code2,
  ExternalLink,
  FileCode2,
  Globe,
  Loader2,
  Maximize2,
  Minimize2,
  Monitor,
  Play,
  RefreshCw,
  Smartphone,
  Square,
  Tablet,
  Terminal,
  Wrench,
} from "lucide-react";
import { SandpackLivePreview } from "@/src/components/workspace/SandpackLivePreview";
import type { VirtualFile } from "@/src/lib/demoTypes";
import { workspaceClientHeaders } from "../data/liveWorkspaceAdapter";
import type { WorkspaceFile } from "../data/prototypeEngine";
import { buildRawWorkspaceUrl } from "./WorkspaceMediaAndHtmlStage";

type ViewportSize = "desktop" | "tablet" | "mobile";

interface ServerPreviewState {
  running: boolean;
  status: "starting" | "running" | "crashed" | "stopped";
  lifecycleState?:
    | "stopped"
    | "starting"
    | "ready"
    | "active"
    | "idle"
    | "suspending"
    | "suspended"
    | "restarting"
    | "failed";
  sandboxState?: "active" | "idle" | "suspending" | "suspended" | "restoring";
  port: number | null;
  command: string | null;
  httpStatus: number | null;
  proxyPath: string;
  leaseRemainingSec?: number | null;
  canRestart?: boolean;
  filesPreserved?: boolean;
  logs: string[];
}

function safePreviewUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/api/coding/preview-proxy/")) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

interface PreviewTelemetryEvent {
  id: string;
  kind: "console_error" | "console_warn" | "runtime_error" | "network_error";
  message: string;
  ts: number;
}

export function InteractivePreviewApp({
  dark,
  accentClass,
  onNotify,
  projectName = "gyra-starter",
  projectSlug = "gyra-starter",
  projectRootFolder,
  files = {},
  onOpenFile,
  onRunCommand,
  onSendErrorToAgent,
}: {
  dark: boolean;
  accentClass: string;
  onNotify: (msg: string) => void;
  projectName?: string;
  projectSlug?: string;
  projectRootFolder?: string;
  files?: Record<string, WorkspaceFile>;
  onOpenFile?: (path: string) => void;
  onRunCommand?: (cmd: string) => void;
  onSendErrorToAgent?: (prompt: string) => void;
}) {
  const [viewport, setViewport] = useState<ViewportSize>("desktop");
  const [fullscreen, setFullscreen] = useState(false);
  const [customUrl, setCustomUrl] = useState("");
  const [activeIframeUrl, setActiveIframeUrl] = useState<string | null>(null);
  const [selectedHtmlPath, setSelectedHtmlPath] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [serverState, setServerState] = useState<ServerPreviewState | null>(null);
  const [serverChecked, setServerChecked] = useState(false);
  const [serverBusy, setServerBusy] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [showLogs, setShowLogs] = useState(false);
  const [showConsole, setShowConsole] = useState(false);
  const [telemetryEvents, setTelemetryEvents] = useState<PreviewTelemetryEvent[]>([]);

  // Capture live console.error, runtime exceptions, and failed fetch/XHR telemetry from the preview iframe
  useEffect(() => {
    const onMsg = (ev: MessageEvent) => {
      const data = ev.data as {
        type?: string;
        kind?: PreviewTelemetryEvent["kind"];
        message?: string;
        ts?: number;
      } | null;
      if (!data || data.type !== "vinsin:preview_telemetry" || !data.message) return;
      setTelemetryEvents((prev) =>
        [
          ...prev,
          {
            id: `pt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            kind: data.kind || "console_error",
            message: String(data.message).slice(0, 800),
            ts: data.ts || Date.now(),
          },
        ].slice(-40),
      );
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, []);

  // Auto hot-reload static HTML preview whenever workspace files change
  const filesFingerprint = useMemo(
    () =>
      Object.values(files)
        .map((f) => `${f.path}:${f.content.length}`)
        .join("|"),
    [files],
  );
  useEffect(() => {
    setReloadNonce((n) => n + 1);
  }, [filesFingerprint]);

  const cleanRoot =
    projectRootFolder && !projectRootFolder.includes("/srv/workspaces")
      ? projectRootFolder
      : `/workspace/${projectSlug}`;

  const refreshServerStatus = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/coding/live/preview?project=${encodeURIComponent(projectSlug)}`,
        {
          headers: workspaceClientHeaders(),
          cache: "no-store",
        },
      );
      if (!res.ok) return;
      const data = (await res.json()) as { ok?: boolean; preview?: ServerPreviewState };
      if (data.ok && data.preview) {
        setServerState(data.preview);
      }
    } catch {
      // ignore transient poll errors
    } finally {
      setServerChecked(true);
    }
  }, [projectSlug]);

  useEffect(() => {
    setServerChecked(false);
    setServerState(null);
    setSelectedHtmlPath(null);
  }, [projectSlug]);

  useEffect(() => {
    void refreshServerStatus();
  }, [refreshServerStatus, files]);

  const handleServerAction = async (
    action: "start" | "stop" | "restart" | "keepalive",
    command?: string,
  ) => {
    setServerBusy(true);
    setServerError(null);
    try {
      const res = await fetch("/api/coding/live/preview", {
        method: "POST",
        headers: workspaceClientHeaders(),
        body: JSON.stringify({
          project: projectSlug,
          action,
          command,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        preview?: ServerPreviewState;
        error?: string;
      };
      if (data.preview) {
        setServerState(data.preview);
      }
      if (action === "stop") {
        onNotify(`Stopped preview server for ${projectSlug}.`);
      } else if (action === "keepalive") {
        onNotify("Extended preview lease for 20 minutes.");
      } else if (data.ok && data.preview?.running) {
        setReloadNonce((n) => n + 1);
        onNotify(`Preview server live (HTTP ${data.preview.httpStatus ?? 200}).`);
      } else {
        setServerError(data.error || "Preview server failed to start.");
        setShowLogs(true);
        onNotify(data.error || "Preview server failed readiness check — inspect logs.");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Preview operation failed";
      setServerError(msg);
      onNotify(msg);
    } finally {
      setServerBusy(false);
    }
  };

  const fileList = useMemo(
    () => Object.values(files).sort((a, b) => a.path.localeCompare(b.path)),
    [files],
  );

  const allHtmlFiles = useMemo(
    () =>
      fileList.filter((f) => {
        const lp = f.path.toLowerCase();
        return lp.endsWith(".html") || lp.endsWith(".htm");
      }),
    [fileList],
  );

  const htmlEntry = useMemo(() => {
    if (selectedHtmlPath && files[selectedHtmlPath]) {
      return files[selectedHtmlPath];
    }
    const candidates = ["index.html", "public/index.html", "src/index.html", "dist/index.html"];
    for (const c of candidates) {
      if (files[c]) return files[c];
    }
    return allHtmlFiles[0] ?? null;
  }, [allHtmlFiles, files, selectedHtmlPath]);

  const hasReactEntry = useMemo(
    () => fileList.some((f) => f.path.endsWith(".tsx") || f.path.endsWith(".jsx")),
    [fileList],
  );

  const sandpackFiles = useMemo(() => {
    const mapped: Record<string, VirtualFile> = {};
    for (const f of fileList) {
      mapped[f.path] = {
        path: f.path,
        language:
          f.language === "tsx" ||
          f.language === "css" ||
          f.language === "json" ||
          f.language === "md" ||
          f.language === "sql"
            ? f.language
            : "ts",
        content: f.content,
      };
    }
    return mapped;
  }, [fileList]);

  const packageScripts = useMemo(() => {
    const pkgFile = files["package.json"];
    if (!pkgFile) return [] as Array<[string, string]>;
    try {
      const parsed = JSON.parse(pkgFile.content) as { scripts?: Record<string, string> };
      return Object.entries(parsed.scripts ?? {});
    } catch {
      return [] as Array<[string, string]>;
    }
  }, [files]);

  const frameWidth =
    viewport === "mobile"
      ? "max-w-[390px]"
      : viewport === "tablet"
        ? "max-w-[768px]"
        : "max-w-full";

  const surface = dark ? "bg-[#0D1016] text-zinc-100 border-white/10" : "bg-white text-zinc-900 border-zinc-200";
  const muted = dark ? "text-zinc-400" : "text-zinc-500";
  const subBar = dark ? "bg-[#14171F] border-white/8" : "bg-zinc-50 border-zinc-200/80";

  const handleLoadUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const safe = safePreviewUrl(customUrl);
    if (!safe) {
      onNotify("Enter a valid http:// or https:// preview URL.");
      return;
    }
    setActiveIframeUrl(safe);
    setReloadNonce((n) => n + 1);
  };

  const serverProxyUrl =
    serverState?.running && serverState.proxyPath ? serverState.proxyPath : null;

  return (
    <div
      className={
        fullscreen
          ? `fixed inset-0 z-[95] flex h-dvh w-screen flex-col ${
              dark ? "bg-[#090A0D] text-zinc-100" : "bg-white text-zinc-900"
            }`
          : "flex h-full min-h-0 flex-col"
      }
    >
      {/* Preview chrome */}
      <div className={`flex h-10 shrink-0 items-center justify-between gap-2 border-b px-3 ${subBar}`}>
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${
              serverState?.status === "crashed"
                ? "bg-rose-500"
                : serverProxyUrl || htmlEntry || hasReactEntry
                  ? "bg-emerald-500"
                  : "bg-zinc-500"
            }`}
          />
          <span className={`truncate font-mono text-[11px] tabular-nums ${muted}`}>
            {activeIframeUrl
              ? activeIframeUrl
              : serverProxyUrl
                ? `${projectSlug} · Port :${serverState?.port} · HTTP ${serverState?.httpStatus ?? 200}`
                : htmlEntry
                  ? `${projectSlug}/${htmlEntry.path} · Live Preview`
                  : `${cleanRoot} · Workspace Preview`}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {allHtmlFiles.length > 0 && (
            <select
              aria-label="Select HTML file or live server preview"
              value={selectedHtmlPath ?? "__server__"}
              onChange={(e) => {
                const v = e.target.value;
                setActiveIframeUrl(null);
                setSelectedHtmlPath(v === "__server__" ? null : v);
                setReloadNonce((n) => n + 1);
              }}
              className={`max-w-[180px] truncate rounded-md border px-2 py-1 font-mono text-[11px] outline-none cursor-pointer ${
                dark
                  ? "border-white/10 bg-[#0A0C10] text-zinc-200"
                  : "border-zinc-200 bg-white text-zinc-800"
              }`}
            >
              <option value="__server__">
                {serverState?.running
                  ? `Live Server (:${serverState.port})`
                  : `Auto (${htmlEntry?.path ?? "Server"})`}
              </option>
              {allHtmlFiles.map((hf) => (
                <option key={hf.path} value={hf.path}>
                  HTML: {hf.path}
                </option>
              ))}
            </select>
          )}

          {serverState?.running ? (
            <>
              {typeof serverState.leaseRemainingSec === "number" && (
                <button
                  type="button"
                  disabled={serverBusy}
                  onClick={() => void handleServerAction("keepalive")}
                  title="Preview pauses automatically after 20m of inactivity. Click to extend."
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-mono text-[10.5px] tabular-nums cursor-pointer transition-colors ${
                    serverState.lifecycleState === "idle"
                      ? "border-amber-500/35 bg-amber-500/10 text-amber-300"
                      : dark
                        ? "border-white/10 text-zinc-300 hover:bg-white/6"
                        : "border-zinc-200 text-zinc-700 hover:bg-zinc-100"
                  }`}
                >
                  <span>
                    {serverState.lifecycleState === "idle" ? "Idle" : "Active"} ·{" "}
                    {Math.max(1, Math.ceil(serverState.leaseRemainingSec / 60))}m
                  </span>
                </button>
              )}
              <button
                type="button"
                disabled={serverBusy}
                onClick={() => void handleServerAction("stop")}
                className="inline-flex items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-[11px] font-medium text-rose-300 hover:bg-rose-500/20 cursor-pointer"
              >
                <Square className="h-2.5 w-2.5 fill-current" />
                <span>Stop Server</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={serverBusy}
              onClick={() => void handleServerAction("start")}
              className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
            >
              {serverBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3 fill-current" />}
              <span>
                {serverBusy
                  ? "Restarting…"
                  : serverState?.lifecycleState === "suspended"
                    ? "Restart Preview"
                    : "Start Server"}
              </span>
            </button>
          )}

          {serverState && serverState.logs.length > 0 && (
            <button
              type="button"
              onClick={() => setShowLogs((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer ${
                showLogs
                  ? "border-sky-500/40 bg-sky-500/15 text-sky-300"
                  : dark
                    ? "border-white/10 text-zinc-300 hover:bg-white/6"
                    : "border-zinc-200 text-zinc-700 hover:bg-zinc-100"
              }`}
            >
              <Terminal className="h-3 w-3" />
              <span>Logs</span>
            </button>
          )}

          {telemetryEvents.length > 0 && (
            <button
              type="button"
              onClick={() => setShowConsole((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer ${
                showConsole
                  ? "border-rose-500/45 bg-rose-500/15 text-rose-200"
                  : "border-rose-500/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20"
              }`}
            >
              <AlertTriangle className="h-3 w-3" />
              <span className="tabular-nums">{telemetryEvents.length}</span>
            </button>
          )}

          <div
            className={`flex items-center rounded-md border p-0.5 ${
              dark ? "border-white/10 bg-black/40" : "border-zinc-200 bg-white"
            }`}
          >
            {(
              [
                ["desktop", Monitor, "Desktop"],
                ["tablet", Tablet, "Tablet"],
                ["mobile", Smartphone, "Mobile"],
              ] as const
            ).map(([id, Icon, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setViewport(id)}
                title={label}
                aria-label={`${label} preview`}
                className={`rounded p-1 transition-colors cursor-pointer ${
                  viewport === id
                    ? dark
                      ? "bg-white/15 text-white"
                      : "bg-zinc-900 text-white"
                    : muted
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
              </button>
            ))}
          </div>

          {(serverProxyUrl || activeIframeUrl || (htmlEntry && buildRawWorkspaceUrl(projectSlug, htmlEntry.path))) && (
            <a
              href={
                activeIframeUrl ||
                serverProxyUrl ||
                (selectedHtmlPath
                  ? buildRawWorkspaceUrl(projectSlug, selectedHtmlPath)
                  : htmlEntry
                    ? buildRawWorkspaceUrl(projectSlug, htmlEntry.path)
                    : "#")
              }
              target="_blank"
              rel="noopener noreferrer"
              title="Open preview in new tab"
              aria-label="Open preview in new tab"
              className={`inline-flex items-center justify-center rounded-md border p-1.5 cursor-pointer transition-colors ${
                dark
                  ? "border-white/10 text-zinc-300 hover:bg-white/6 hover:text-white"
                  : "border-zinc-200 text-zinc-700 hover:bg-zinc-100"
              }`}
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}

          <button
            type="button"
            onClick={() => setFullscreen((f) => !f)}
            title={fullscreen ? "Exit fullscreen preview" : "Fullscreen preview"}
            aria-label={fullscreen ? "Exit fullscreen preview" : "Fullscreen preview"}
            className={`inline-flex items-center justify-center rounded-md border p-1.5 cursor-pointer transition-colors ${
              dark
                ? "border-white/10 text-zinc-300 hover:bg-white/6 hover:text-white"
                : "border-zinc-200 text-zinc-700 hover:bg-zinc-100"
            }`}
          >
            {fullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => {
              setTelemetryEvents([]);
              setReloadNonce((n) => n + 1);
              void refreshServerStatus();
              onNotify("Refreshed live preview.");
            }}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
              dark
                ? "border-white/10 text-zinc-300 hover:bg-white/6"
                : "border-zinc-200 text-zinc-700 hover:bg-zinc-100"
            }`}
          >
            <RefreshCw className="h-3 w-3" />
            <span className="hidden sm:inline">Reload</span>
          </button>
        </div>
      </div>

      {/* Live Preview Console & Failed Network Requests Drawer */}
      {showConsole && telemetryEvents.length > 0 && (
        <div
          data-testid="preview-console-drawer"
          className={`max-h-44 shrink-0 overflow-y-auto border-b px-3.5 py-2 font-mono text-[11px] ${
            dark
              ? "border-rose-500/20 bg-[#120D10] text-rose-100"
              : "border-rose-200 bg-rose-50 text-rose-950"
          }`}
        >
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="font-sans text-[11px] font-medium">
              Preview Console &amp; Network Diagnostics ({telemetryEvents.length})
            </span>
            <div className="flex items-center gap-1.5">
              {onSendErrorToAgent && (
                <button
                  type="button"
                  onClick={() => {
                    const summary = telemetryEvents
                      .slice(-8)
                      .map((e) => `[${e.kind}] ${e.message}`)
                      .join("\n");
                    onSendErrorToAgent(
                      `Investigate and fix these live preview console/network errors in ${projectSlug}:\n\n${summary}`,
                    );
                    setShowConsole(false);
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-rose-400/40 bg-rose-500/20 px-2 py-0.5 font-sans text-[10.5px] font-medium text-rose-100 hover:bg-rose-500/30 cursor-pointer"
                >
                  <Wrench className="h-3 w-3" />
                  <span>Fix with Agent</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setTelemetryEvents([]);
                  setShowConsole(false);
                }}
                className="font-sans text-[10.5px] opacity-75 hover:opacity-100 cursor-pointer"
              >
                Clear
              </button>
            </div>
          </div>
          <div className="space-y-1">
            {telemetryEvents.slice(-12).map((ev) => (
              <div
                key={ev.id}
                className="flex items-start justify-between gap-2 rounded bg-black/20 px-2 py-1"
              >
                <span className="break-words">
                  <span className="mr-1.5 uppercase text-[9.5px] opacity-70">{ev.kind.replace("_", " ")}</span>
                  {ev.message}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Restrained Suspended Preview / Sandbox Notice (20m inactivity policy) */}
      {(serverState?.lifecycleState === "suspended" ||
        serverState?.sandboxState === "suspended") &&
        !serverState?.running && (
          <div
            data-preview-suspended-banner="true"
            className={`flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2 text-[12px] ${
              dark
                ? "border-amber-500/25 bg-amber-950/25 text-amber-100"
                : "border-amber-300 bg-amber-50 text-amber-950"
            }`}
          >
            <span className="min-w-0 flex-1">
              Preview paused after 20m of inactivity. Your project files and configuration are preserved.
            </span>
            <button
              type="button"
              disabled={serverBusy}
              onClick={() => void handleServerAction("start")}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-1 text-[11.5px] font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer"
            >
              {serverBusy ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Play className="h-3 w-3 fill-current" />
              )}
              <span>Restart Preview</span>
            </button>
          </div>
        )}

      {/* Collapsible Live Process Logs Drawer */}
      {(showLogs || serverError) && (
        <div
          className={`shrink-0 border-b px-3.5 py-2.5 font-mono text-[11px] ${
            dark ? "border-white/10 bg-[#080A0E] text-zinc-300" : "border-zinc-200 bg-zinc-900 text-zinc-100"
          }`}
        >
          <div className="mb-1.5 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              {serverError ? (
                <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
              ) : (
                <Terminal className="h-3.5 w-3.5 text-emerald-400" />
              )}
              <span>{serverError || `Preview Process Logs (${serverState?.command ?? "server"})`}</span>
            </span>
            <button
              type="button"
              onClick={() => {
                setShowLogs(false);
                setServerError(null);
              }}
              className="text-[10.5px] opacity-70 hover:opacity-100 cursor-pointer"
            >
              Hide
            </button>
          </div>
          <pre className="max-h-32 overflow-y-auto whitespace-pre-wrap leading-relaxed text-zinc-400">
            {(serverState?.logs ?? []).slice(-25).join("\n") || "No process logs captured yet."}
          </pre>
        </div>
      )}

      {/* Live Preview Canvas */}
      <div
        className={`flex-1 overflow-y-auto p-3 sm:p-4 ${
          dark ? "bg-[#090B0F]" : "bg-[#F3F2EE]"
        }`}
      >
        <div
          className={`mx-auto w-full h-full min-h-[360px] rounded-xl border shadow-sm transition-all overflow-hidden flex flex-col ${frameWidth} ${surface}`}
        >
          {activeIframeUrl ? (
            <div className="flex flex-1 flex-col min-h-0">
              <div
                className={`flex items-center justify-between border-b px-3 py-1.5 text-[11px] ${
                  dark ? "border-white/8 bg-white/[0.02]" : "border-zinc-200 bg-zinc-50"
                }`}
              >
                <span className={`truncate font-mono ${muted}`}>{activeIframeUrl}</span>
                <button
                  type="button"
                  onClick={() => setActiveIframeUrl(null)}
                  className={`rounded px-2 py-0.5 text-[11px] font-medium cursor-pointer ${muted} hover:text-current`}
                >
                  Back to Workspace
                </button>
              </div>
              <iframe
                key={`${activeIframeUrl}-${reloadNonce}`}
                src={activeIframeUrl}
                title={`${projectName} External Preview`}
                sandbox="allow-scripts allow-forms allow-same-origin allow-popups"
                className="w-full flex-1 border-0 bg-white"
              />
            </div>
          ) : selectedHtmlPath && files[selectedHtmlPath] ? (
            <iframe
              key={`picked-html-${selectedHtmlPath}-${reloadNonce}`}
              src={buildRawWorkspaceUrl(projectSlug, selectedHtmlPath, `v=${reloadNonce}`)}
              title={`${projectName} — ${selectedHtmlPath}`}
              sandbox="allow-scripts allow-forms allow-same-origin allow-popups"
              className="w-full flex-1 border-0 bg-white"
            />
          ) : serverProxyUrl ? (
            <iframe
              key={`${serverProxyUrl}-${reloadNonce}`}
              src={serverProxyUrl}
              title={`${projectName} Running Server Preview`}
              sandbox="allow-scripts allow-forms allow-same-origin allow-popups"
              className="w-full flex-1 border-0 bg-white"
            />
          ) : !serverChecked || serverBusy ? (
            <GyraPreBootScreen
              fullScreen={false}
              scale={0.55}
              dark={dark}
              label={serverBusy ? "Starting preview server…" : "Checking workspace preview runtime…"}
            />
          ) : htmlEntry ? (
            <iframe
              key={`raw-html-${htmlEntry.path}-${reloadNonce}`}
              src={buildRawWorkspaceUrl(projectSlug, htmlEntry.path, `v=${reloadNonce}`)}
              title={`${projectName} HTML Preview`}
              sandbox="allow-scripts allow-forms allow-same-origin allow-popups"
              className="w-full flex-1 border-0 bg-white"
            />
          ) : hasReactEntry ? (
            <div className="flex-1 min-h-0 overflow-hidden">
              <SandpackLivePreview
                files={sandpackFiles}
                onFixWithAi={
                  onSendErrorToAgent
                    ? (errMsg) =>
                        onSendErrorToAgent(
                          `Fix this live preview error in ${projectSlug}:\n\n${errMsg}`,
                        )
                    : undefined
                }
              />
            </div>
          ) : (
            <div className="p-5 sm:p-6 space-y-5 overflow-y-auto">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                    <span className={`font-mono text-[11px] uppercase tracking-wider ${muted}`}>
                      Live Cloud Workspace
                    </span>
                  </div>
                  <h2 className="mt-1 text-[17px] font-semibold tracking-tight">{projectName}</h2>
                  <p className={`mt-1 text-xs ${muted}`}>
                    No active web server or <code className="font-mono">index.html</code> is running yet in{" "}
                    <code className="font-mono">{cleanRoot}</code>. Click{" "}
                    <strong>Start Server</strong> above or ask Vinsin to build and preview an application.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={serverBusy}
                  onClick={() => void handleServerAction("start")}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-white cursor-pointer transition-opacity hover:opacity-90 ${accentClass}`}
                >
                  {serverBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                  <span>{serverBusy ? "Starting…" : "Start Preview Server"}</span>
                </button>
              </div>

              {/* Connect a running server URL */}
              <form onSubmit={handleLoadUrl} className="flex flex-wrap items-center gap-2">
                <div
                  className={`flex min-w-[200px] flex-1 items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                    dark ? "border-white/10 bg-[#090B0F]" : "border-zinc-200 bg-zinc-50"
                  }`}
                >
                  <Globe className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
                  <input
                    type="url"
                    value={customUrl}
                    onChange={(e) => setCustomUrl(e.target.value)}
                    placeholder="https://your-preview-url.example.com"
                    aria-label="Live preview URL"
                    className="w-full bg-transparent font-mono text-[11.5px] outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                    dark
                      ? "border-white/12 bg-white/[0.05] text-zinc-200 hover:bg-white/[0.1]"
                      : "border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-100"
                  }`}
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Open URL</span>
                </button>
              </form>

              {/* Real Package Scripts */}
              {packageScripts.length > 0 && (
                <div className="space-y-2">
                  <div className={`text-[11px] font-medium uppercase tracking-wider ${muted}`}>
                    Available Package Scripts
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {packageScripts.map(([name, cmd]) => (
                      <button
                        key={name}
                        type="button"
                        onClick={() => {
                          if (name === "dev" || name === "start") {
                            void handleServerAction("start", `npm run ${name}`);
                          } else {
                            onRunCommand?.(`npm run ${name}`);
                          }
                        }}
                        className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left cursor-pointer transition-colors ${
                          dark
                            ? "border-white/8 bg-white/[0.02] hover:bg-white/[0.06]"
                            : "border-zinc-200 bg-zinc-50/70 hover:bg-zinc-100"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-mono text-xs font-medium">npm run {name}</div>
                          <div className={`truncate font-mono text-[10.5px] ${muted}`}>{cmd}</div>
                        </div>
                        <Terminal className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Real Workspace Files */}
              <div className="space-y-2">
                <div className={`flex items-center justify-between text-[11px] font-medium uppercase tracking-wider ${muted}`}>
                  <span>Workspace Files ({fileList.length})</span>
                  <Code2 className="h-3.5 w-3.5" />
                </div>
                <div
                  className={`divide-y rounded-lg border overflow-hidden ${
                    dark ? "border-white/8 divide-white/6" : "border-zinc-200 divide-zinc-200"
                  }`}
                >
                  {fileList.slice(0, 8).map((file) => (
                    <button
                      key={file.path}
                      type="button"
                      onClick={() => onOpenFile?.(file.path)}
                      className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs cursor-pointer transition-colors ${
                        dark ? "hover:bg-white/[0.04]" : "hover:bg-zinc-50"
                      }`}
                    >
                      <span className="inline-flex items-center gap-2 font-mono truncate">
                        <FileCode2 className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
                        <span className="truncate">{file.path}</span>
                      </span>
                      <span className={`font-mono text-[10.5px] shrink-0 ${muted}`}>
                        {file.content.split("\n").length} lines
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
