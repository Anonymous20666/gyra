"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Bot,
  Camera,
  ChevronDown,
  ChevronUp,
  FileText,
  Globe,
  Hand,
  Keyboard,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Square,
  Terminal,
  Video,
  X,
} from "lucide-react";
import { workspaceClientHeaders } from "../data/liveWorkspaceAdapter";

interface LiveBrowserElement {
  index: number;
  tag: string;
  type?: string;
  label: string;
  value?: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
}

interface LiveBrowserConsoleEntry {
  level: string;
  message: string;
  timestamp?: string;
}

interface LiveBrowserState {
  url: string;
  title: string;
  frame?: string;
  visibleText?: string;
  viewport?: { width: number; height: number };
  elements?: LiveBrowserElement[];
  consoleLogs?: LiveBrowserConsoleEntry[];
}

export function BrowserStageView({
  dark,
  activeUrl,
  projectSlug = "gyra-starter",
  onNavigate,
  onSendErrorToAgent,
  onNotify,
}: {
  dark: boolean;
  activeUrl: string;
  projectSlug?: string;
  onNavigate: (url: string) => void;
  onSendErrorToAgent: (errorMessage: string) => void;
  onNotify: (msg: string) => void;
}) {
  const [urlDraft, setUrlDraft] = useState(activeUrl || "https://example.com");
  const [typeDraft, setTypeDraft] = useState("");
  const [agentTaskDraft, setAgentTaskDraft] = useState("");
  const [humanControl, setHumanControl] = useState(true);
  const [showDomTags, setShowDomTags] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [drawerTab, setDrawerTab] = useState<"console" | "elements" | "text">("console");
  const [browserTabs, setBrowserTabs] = useState<Array<{ url: string; title: string }>>([]);
  const [localServerUrl, setLocalServerUrl] = useState<string | null>(null);
  const wheelTimerRef = useRef<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [capturingShot, setCapturingShot] = useState(false);
  const [recording, setRecording] = useState(false);
  const [savingRecording, setSavingRecording] = useState(false);
  const [lastCapture, setLastCapture] = useState<{
    kind: "image" | "video";
    path: string;
    url: string;
    durationSec?: number;
  } | null>(null);
  const [offline, setOffline] = useState(false);
  const [statusNote, setStatusNote] = useState("Connecting to Vinsin Cloud Browser…");
  const [browserState, setBrowserState] = useState<LiveBrowserState | null>(null);

  const fetchBrowserState = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/coding/browser?mode=state&session=${encodeURIComponent(projectSlug)}`,
        {
          headers: workspaceClientHeaders(),
          cache: "no-store",
        },
      );
      if (!res.ok) {
        setOffline(true);
        setStatusNote("Cloud browser service is currently offline.");
        return;
      }
      const data = (await res.json()) as LiveBrowserState & { offline?: boolean };
      if (data.offline) {
        setOffline(true);
        setStatusNote("Cloud browser service is currently offline.");
        return;
      }
      setOffline(false);
      setBrowserState(data);
      if (data.url) {
        setUrlDraft(data.url);
        onNavigate(data.url);
        if (data.url !== "about:blank") {
          setBrowserTabs((prev) => {
            const exists = prev.some((t) => t.url === data.url);
            if (exists) {
              return prev.map((t) =>
                t.url === data.url ? { url: data.url, title: data.title || t.title || data.url } : t,
              );
            }
            return [...prev.slice(-7), { url: data.url, title: data.title || data.url }];
          });
        }
      }
      setStatusNote(`Vinsin Cloud Browser connected (${data.title || data.url || "Ready"})`);
    } catch {
      setOffline(true);
      setStatusNote("Cloud browser service is unreachable.");
    } finally {
      setLoading(false);
    }
  }, [onNavigate, projectSlug]);

  useEffect(() => {
    void fetchBrowserState();
    void (async () => {
      try {
        const r = await fetch(`/api/coding/live/preview?project=${encodeURIComponent(projectSlug)}`, {
          headers: workspaceClientHeaders(),
          cache: "no-store",
        });
        if (!r.ok) return;
        const j = (await r.json()) as { preview?: { running?: boolean; port?: number | null } };
        if (j.preview?.running && j.preview.port) {
          setLocalServerUrl(`http://127.0.0.1:${j.preview.port}/`);
        } else {
          setLocalServerUrl(null);
        }
      } catch {
        setLocalServerUrl(null);
      }
    })();
  }, [fetchBrowserState, projectSlug]);

  // Live SSE viewport streaming so user sees real-time agent & page updates without manual clicks
  useEffect(() => {
    if (offline) return;
    const es = new EventSource(
      `/api/coding/browser/stream?session=${encodeURIComponent(projectSlug)}`,
    );
    es.onmessage = (ev) => {
      try {
        const parsed = JSON.parse(ev.data) as {
          url?: string;
          title?: string;
          frame?: string;
          error?: string;
        };
        if (parsed.frame) {
          setBrowserState((prev) => ({
            url: parsed.url ?? prev?.url ?? "about:blank",
            title: parsed.title ?? prev?.title ?? "Vinsin Cloud Browser",
            frame: parsed.frame,
            elements: prev?.elements,
            consoleLogs: prev?.consoleLogs,
          }));
          if (parsed.url) setUrlDraft(parsed.url);
        }
      } catch {
        // ignore malformed frame
      }
    };
    es.onerror = () => {
      es.close();
    };
    return () => {
      es.close();
    };
  }, [offline, projectSlug]);

  const sendBrowserAction = useCallback(
    async (payload: Record<string, unknown>, label: string) => {
      setLoading(true);
      setStatusNote(`${label}…`);
      try {
        const res = await fetch("/api/coding/browser", {
          method: "POST",
          headers: workspaceClientHeaders(),
          body: JSON.stringify({ ...payload, session: projectSlug }),
        });
        const data = (await res.json().catch(() => ({}))) as LiveBrowserState & {
          error?: string;
          detail?: string;
        };
        if (!res.ok) {
          onNotify(data.detail || data.error || "Browser action failed.");
          return;
        }
        if (data.frame || data.url) {
          setBrowserState(data);
          if (data.url) {
            setUrlDraft(data.url);
            onNavigate(data.url);
            if (data.url !== "about:blank") {
              setBrowserTabs((prev) => {
                const exists = prev.some((t) => t.url === data.url);
                if (exists) {
                  return prev.map((t) =>
                    t.url === data.url ? { url: data.url, title: data.title || t.title || data.url } : t,
                  );
                }
                return [...prev.slice(-7), { url: data.url, title: data.title || data.url }];
              });
            }
          }
        } else {
          await fetchBrowserState();
        }
      } catch {
        setOffline(true);
        onNotify("Unable to reach cloud browser service.");
      } finally {
        setLoading(false);
      }
    },
    [fetchBrowserState, onNavigate, onNotify, projectSlug],
  );

  const navigateTo = (nextInput: string) => {
    const trimmed = nextInput.trim();
    if (!trimmed) return;
    const isLikelyUrl =
      /^https?:\/\//i.test(trimmed) ||
      /^(localhost|127\.0\.0\.1)(:\d+)?(\/.*)?$/i.test(trimmed) ||
      (!/\s/.test(trimmed) && /^[a-z0-9-]+(\.[a-z0-9-]+)+([/:?#].*)?$/i.test(trimmed));

    const normalized = isLikelyUrl
      ? /^https?:\/\//i.test(trimmed)
        ? trimmed
        : /^(localhost|127\.0\.0\.1)/i.test(trimmed)
          ? `http://${trimmed}`
          : `https://${trimmed}`
      : `https://developer.mozilla.org/en-US/search?q=${encodeURIComponent(trimmed)}`;

    setUrlDraft(normalized);
    void sendBrowserAction(
      { action: "navigate", url: normalized },
      isLikelyUrl ? `Loading ${normalized}` : `Searching web for "${trimmed}"`,
    );
  };

  const handleFrameClick = (e: React.MouseEvent<HTMLImageElement>) => {
    if (!humanControl) {
      setHumanControl(true);
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    void sendBrowserAction({ action: "click", x, y }, "Clicking in cloud browser");
  };

  const handleFrameWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!humanControl) return;
    const deltaY = Math.max(-720, Math.min(720, Math.round(e.deltaY)));
    if (Math.abs(deltaY) < 18) return;
    if (wheelTimerRef.current) return;
    wheelTimerRef.current = window.setTimeout(() => {
      wheelTimerRef.current = null;
    }, 280);
    void sendBrowserAction({ action: "scroll", deltaY }, deltaY > 0 ? "Scrolling down" : "Scrolling up");
  };

  const consoleLogs = browserState?.consoleLogs ?? [];
  const elements = browserState?.elements ?? [];
  const errorCount = consoleLogs.filter((c) => c.level === "error").length;

  const barBg = dark ? "bg-[#12151C] border-white/8" : "bg-zinc-50 border-zinc-200/80";
  const muted = dark ? "text-zinc-400" : "text-zinc-500";
  const cardBg = dark ? "bg-[#0F1218] border-white/10" : "bg-white border-zinc-200";

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Top browser navigation bar */}
      <div className={`flex flex-wrap items-center gap-2 border-b px-3 py-2 shrink-0 ${barBg}`}>
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => void sendBrowserAction({ action: "back" }, "Navigating back")}
            aria-label="Browser back"
            className={`rounded p-1.5 cursor-pointer ${
              dark ? "text-zinc-400 hover:bg-white/6 hover:text-white" : "text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-900"
            }`}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void sendBrowserAction({ action: "forward" }, "Navigating forward")}
            aria-label="Browser forward"
            className={`rounded p-1.5 cursor-pointer ${
              dark ? "text-zinc-400 hover:bg-white/6 hover:text-white" : "text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-900"
            }`}
          >
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void sendBrowserAction({ action: "reload" }, "Reloading page")}
            aria-label="Reload page"
            className={`rounded p-1.5 cursor-pointer ${
              dark ? "text-zinc-400 hover:bg-white/6 hover:text-white" : "text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-900"
            }`}
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            navigateTo(urlDraft);
          }}
          className={`flex min-w-[180px] flex-1 items-center gap-2 rounded-lg border px-2.5 py-1 text-xs ${
            dark ? "border-white/10 bg-[#0A0C10] text-zinc-100" : "border-zinc-200 bg-white text-zinc-900"
          }`}
        >
          <Search className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
          <input
            type="text"
            value={urlDraft}
            onChange={(e) => setUrlDraft(e.target.value)}
            aria-label="Browser URL or web search"
            placeholder="Enter URL or search the live web…"
            className="w-full bg-transparent font-mono text-[11.5px] outline-none"
          />
        </form>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => void sendBrowserAction({ action: "scroll", deltaY: -360 }, "Scrolling up")}
            title="Scroll up"
            aria-label="Scroll up"
            className={`rounded-md border p-1 cursor-pointer ${
              dark ? "border-white/10 text-zinc-400 hover:text-white" : "border-zinc-200 text-zinc-600"
            }`}
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void sendBrowserAction({ action: "scroll", deltaY: 360 }, "Scrolling down")}
            title="Scroll down"
            aria-label="Scroll down"
            className={`rounded-md border p-1 cursor-pointer ${
              dark ? "border-white/10 text-zinc-400 hover:text-white" : "border-zinc-200 text-zinc-600"
            }`}
          >
            <ArrowDown className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            data-testid="browser-screenshot-btn"
            disabled={capturingShot || offline}
            onClick={async () => {
              setCapturingShot(true);
              try {
                const res = await fetch("/api/coding/browser", {
                  method: "POST",
                  headers: workspaceClientHeaders(),
                  body: JSON.stringify({ action: "screenshot", session: projectSlug }),
                });
                const data = (await res.json()) as {
                  ok?: boolean;
                  savedRelativePath?: string;
                  rawPreviewUrl?: string;
                  error?: string;
                };
                if (res.ok && data.ok && data.savedRelativePath && data.rawPreviewUrl) {
                  setLastCapture({
                    kind: "image",
                    path: data.savedRelativePath,
                    url: data.rawPreviewUrl,
                  });
                  onNotify(`Saved browser screenshot to ${data.savedRelativePath}`);
                } else {
                  onNotify(data.error || "Screenshot failed");
                }
              } finally {
                setCapturingShot(false);
              }
            }}
            title="Take screenshot of current browser page"
            aria-label="Take browser screenshot"
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer transition-colors disabled:opacity-45 ${
              dark ? "border-white/10 text-zinc-300 hover:bg-white/[0.06] hover:text-white" : "border-zinc-200 text-zinc-700 hover:bg-zinc-100"
            }`}
          >
            {capturingShot ? <Loader2 className="h-3 w-3 animate-spin" /> : <Camera className="h-3 w-3" />}
            <span className="hidden lg:inline">Shot</span>
          </button>

          <button
            type="button"
            data-testid="browser-record-btn"
            disabled={savingRecording || offline}
            onClick={async () => {
              if (!recording) {
                try {
                  const res = await fetch("/api/coding/browser", {
                    method: "POST",
                    headers: workspaceClientHeaders(),
                    body: JSON.stringify({ action: "record_start", session: projectSlug }),
                  });
                  if (res.ok) {
                    setRecording(true);
                    setStatusNote("Recording browser screen — click Stop Rec when finished");
                  }
                } catch {
                  onNotify("Could not start browser recording");
                }
              } else {
                setSavingRecording(true);
                try {
                  const res = await fetch("/api/coding/browser", {
                    method: "POST",
                    headers: workspaceClientHeaders(),
                    body: JSON.stringify({ action: "record_stop", session: projectSlug }),
                  });
                  const data = (await res.json()) as {
                    ok?: boolean;
                    savedRelativePath?: string;
                    rawPreviewUrl?: string;
                    durationSec?: number;
                    error?: string;
                  };
                  setRecording(false);
                  if (res.ok && data.ok && data.savedRelativePath && data.rawPreviewUrl) {
                    setLastCapture({
                      kind: "video",
                      path: data.savedRelativePath,
                      url: data.rawPreviewUrl,
                      durationSec: data.durationSec,
                    });
                    onNotify(`Saved ${data.durationSec ?? ""}s screen recording to ${data.savedRelativePath}`);
                  } else {
                    onNotify(data.error || "Could not save recording");
                  }
                } finally {
                  setSavingRecording(false);
                }
              }
            }}
            title={recording ? "Stop recording & save MP4" : "Record browser screen to MP4"}
            aria-label={recording ? "Stop browser recording" : "Start browser recording"}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer transition-colors disabled:opacity-45 ${
              recording
                ? "border-rose-500/50 bg-rose-500/15 text-rose-300"
                : dark
                  ? "border-white/10 text-zinc-300 hover:bg-white/[0.06] hover:text-white"
                  : "border-zinc-200 text-zinc-700 hover:bg-zinc-100"
            }`}
          >
            {savingRecording ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : recording ? (
              <Square className="h-3 w-3 fill-current" />
            ) : (
              <Video className="h-3 w-3" />
            )}
            <span className="hidden lg:inline">{recording ? "Stop Rec" : "Rec"}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setShowDomTags((v) => !v);
              setDrawerTab("elements");
              setDrawerOpen(true);
            }}
            title="Inspect live DOM elements"
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
              showDomTags
                ? dark
                  ? "border-sky-500/40 bg-sky-500/15 text-sky-300"
                  : "border-[#1B587A]/30 bg-[#1B587A]/10 text-[#1B587A]"
                : dark
                  ? "border-white/10 text-zinc-400"
                  : "border-zinc-200 text-zinc-500"
            }`}
          >
            <Layers className="h-3 w-3" />
            <span className="hidden sm:inline">DOM</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const next = !humanControl;
              setHumanControl(next);
              setStatusNote(
                next
                  ? "Human control active — click or type directly in the cloud browser"
                  : "Handed browser control back to Vinsin Agent",
              );
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
              humanControl
                ? "bg-amber-500 text-zinc-950 hover:bg-amber-400"
                : dark
                  ? "bg-white/10 text-zinc-100 hover:bg-white/15"
                  : "bg-zinc-900 text-white hover:bg-zinc-800"
            }`}
          >
            {humanControl ? <Hand className="h-3 w-3" /> : <Bot className="h-3 w-3" />}
            <span>{humanControl ? "Hand Back to Agent" : "Take Control"}</span>
          </button>
        </div>
      </div>

      {/* Browser Session Tabs, Quick Launchers & Agent Research Bar */}
      <div className={`flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5 text-[11px] ${barBg}`}>
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none]">
          {localServerUrl && (
            <button
              type="button"
              onClick={() => navigateTo(localServerUrl)}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10.5px] text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              <span>Workspace App ({localServerUrl.replace("http://127.0.0.1", "")})</span>
            </button>
          )}
          {[
            { label: "WhatsApp", url: "https://web.whatsapp.com" },
            { label: "Telegram", url: "https://web.telegram.org" },
            { label: "Discord", url: "https://discord.com/app" },
          ].map((appLink) => (
            <button
              key={appLink.label}
              type="button"
              onClick={() => navigateTo(appLink.url)}
              title={`Open ${appLink.label} (persistent browser login saved per workspace)`}
              className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-medium cursor-pointer transition-colors ${
                dark
                  ? "border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:bg-white/[0.08] hover:text-white"
                  : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100"
              }`}
            >
              <span>{appLink.label}</span>
            </button>
          ))}
          {lastCapture && (
            <button
              type="button"
              onClick={() =>
                onSendErrorToAgent(
                  lastCapture.kind === "video"
                    ? `Watch and review this browser screen recording [Video: ${lastCapture.path.split("/").pop()} (${lastCapture.durationSec ?? 0}s) at @${lastCapture.path}]`
                    : `Inspect this browser screenshot [Image: ${lastCapture.path.split("/").pop()} at @${lastCapture.path}]`,
                )
              }
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-sky-400/35 bg-sky-500/15 px-2 py-0.5 text-[10.5px] font-medium text-sky-300 hover:bg-sky-500/25 cursor-pointer"
            >
              <Send className="h-2.5 w-2.5" />
              <span>Send {lastCapture.kind === "video" ? "Recording" : "Screenshot"} to AI</span>
            </button>
          )}
          {browserTabs.map((tab) => {
            const active = browserState?.url === tab.url;
            return (
              <div
                key={tab.url}
                className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] ${
                  active
                    ? dark
                      ? "border-sky-500/40 bg-sky-500/15 text-sky-200"
                      : "border-sky-600/30 bg-sky-50 text-sky-900"
                    : dark
                      ? "border-white/10 bg-white/[0.03] text-zinc-400"
                      : "border-zinc-200 bg-white text-zinc-600"
                }`}
              >
                <button
                  type="button"
                  onClick={() => navigateTo(tab.url)}
                  className="max-w-[130px] truncate cursor-pointer"
                  title={tab.url}
                >
                  {tab.title || tab.url}
                </button>
                {browserTabs.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Close ${tab.title}`}
                    onClick={() => setBrowserTabs((prev) => prev.filter((t) => t.url !== tab.url))}
                    className="opacity-60 hover:opacity-100 cursor-pointer"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                )}
              </div>
            );
          })}
          <button
            type="button"
            title="Open Node.js documentation"
            onClick={() => navigateTo("https://nodejs.org/docs/latest/api/")}
            className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px] cursor-pointer ${
              dark ? "border-white/10 text-zinc-400 hover:text-white" : "border-zinc-200 text-zinc-600"
            }`}
          >
            <Plus className="h-3 w-3" />
            <span>Node Docs</span>
          </button>
          <button
            type="button"
            title="Open MDN Web Docs"
            onClick={() => navigateTo("https://developer.mozilla.org/en-US/")}
            className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px] cursor-pointer ${
              dark ? "border-white/10 text-zinc-400 hover:text-white" : "border-zinc-200 text-zinc-600"
            }`}
          >
            <span>MDN</span>
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const task = agentTaskDraft.trim();
            if (!task) return;
            const currentUrl = browserState?.url || urlDraft || "current browser page";
            onSendErrorToAgent(
              `Use the Cloud Browser and web research tools on ${currentUrl} (${
                browserState?.title || "active page"
              }): ${task}`,
            );
            setAgentTaskDraft("");
          }}
          className="flex items-center gap-1.5"
        >
          <input
            type="text"
            value={agentTaskDraft}
            onChange={(e) => setAgentTaskDraft(e.target.value)}
            placeholder="Ask Agent to research or test this page…"
            className={`w-48 sm:w-60 rounded-md border px-2 py-0.5 text-[11px] outline-none ${
              dark ? "border-white/10 bg-[#0A0C10] text-zinc-100" : "border-zinc-200 bg-white text-zinc-900"
            }`}
          />
          <button
            type="submit"
            disabled={!agentTaskDraft.trim()}
            className="inline-flex items-center gap-1 rounded-md bg-sky-600 px-2 py-0.5 text-[10.5px] font-semibold text-white hover:bg-sky-500 disabled:opacity-40 cursor-pointer"
          >
            <Sparkles className="h-2.5 w-2.5" />
            <span>Ask Agent</span>
          </button>
        </form>
      </div>

      {/* Interactive Keyboard Input Bar when Human Control is active */}
      {humanControl && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!typeDraft) return;
            void sendBrowserAction(
              { action: "type", text: typeDraft, pressEnter: true },
              "Typing into active element",
            );
            setTypeDraft("");
          }}
          className={`flex flex-wrap items-center gap-1.5 border-b px-3 py-1.5 text-xs ${barBg}`}
        >
          <Keyboard className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
          <input
            type="text"
            value={typeDraft}
            onChange={(e) => setTypeDraft(e.target.value)}
            placeholder="Click any input on the page, then type here…"
            className="min-w-[160px] flex-1 bg-transparent text-[11.5px] outline-none"
          />
          <button
            type="button"
            disabled={!typeDraft}
            onClick={() => {
              if (!typeDraft) return;
              void sendBrowserAction({ action: "type", text: typeDraft, pressEnter: false }, "Typing text");
              setTypeDraft("");
            }}
            className={`rounded-md border px-2 py-0.5 text-[10.5px] font-medium cursor-pointer disabled:opacity-40 ${
              dark ? "border-white/10 text-zinc-200 hover:bg-white/10" : "border-zinc-300 text-zinc-800"
            }`}
          >
            Type
          </button>
          <button
            type="submit"
            disabled={!typeDraft}
            className="rounded-md bg-amber-500 px-2.5 py-0.5 text-[10.5px] font-semibold text-zinc-950 cursor-pointer disabled:opacity-40"
          >
            Type &amp; Enter
          </button>
          {(["Enter", "Tab", "Backspace", "Escape"] as const).map((keyName) => (
            <button
              key={keyName}
              type="button"
              onClick={() =>
                void sendBrowserAction({ action: "type", text: "", key: keyName }, `Pressing ${keyName}`)
              }
              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] cursor-pointer ${
                dark ? "border-white/10 text-zinc-400 hover:text-white" : "border-zinc-200 text-zinc-600"
              }`}
            >
              {keyName === "Backspace" ? "⌫" : keyName === "Escape" ? "Esc" : keyName}
            </button>
          ))}
        </form>
      )}

      {/* Live Cloud Browser Viewport */}
      <div className={`flex-1 overflow-y-auto p-3 sm:p-4 ${dark ? "bg-[#090B0F]" : "bg-[#F4F3EE]"}`}>
        <div
          className={`mx-auto max-w-4xl rounded-xl border overflow-hidden transition-colors ${cardBg} ${
            humanControl ? "ring-2 ring-amber-500/60" : ""
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 border-current/10">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span
                  className={`h-2 w-2 rounded-full ${
                    offline ? "bg-amber-400" : "bg-emerald-500"
                  }`}
                />
                <span className="font-mono text-[10.5px] uppercase tracking-wider text-emerald-500">
                  {offline ? "Standby" : "Vinsin Cloud Browser"}
                </span>
                <span className={`truncate text-[11px] ${muted}`}>
                  · {browserState?.title || "Isolated Session"}
                </span>
              </div>
            </div>
            <span
              className={`rounded-md px-2 py-0.5 font-mono text-[10.5px] ${
                humanControl
                  ? "bg-amber-500/15 text-amber-500"
                  : dark
                    ? "bg-sky-500/15 text-sky-300"
                    : "bg-[#1B587A]/10 text-[#1B587A]"
              }`}
            >
              {humanControl ? "Interactive Takeover" : "Agent Synced"}
            </span>
          </div>

          {browserState?.frame ? (
            <div className="relative bg-black" onWheel={handleFrameWheel}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`data:image/jpeg;base64,${browserState.frame}`}
                alt={browserState.title || "Cloud browser viewport"}
                onClick={handleFrameClick}
                className={`block w-full h-auto select-none ${
                  humanControl ? "cursor-crosshair" : "cursor-default"
                }`}
              />
              {/* Live DOM Bounding Box Overlays */}
              {showDomTags &&
                elements.map((el) =>
                  typeof el.x === "number" && typeof el.y === "number" ? (
                    <button
                      key={el.index}
                      type="button"
                      title={`[${el.index}] <${el.tag}> ${el.label}`}
                      onClick={() =>
                        void sendBrowserAction(
                          {
                            action: "interact",
                            subAction: "click",
                            elementIndex: el.index,
                          },
                          `Clicking [${el.index}] ${el.label}`,
                        )
                      }
                      style={{
                        left: `${el.x * 100}%`,
                        top: `${el.y * 100}%`,
                        width: `${Math.max(1.5, (el.w ?? 0.04) * 100)}%`,
                        height: `${Math.max(2, (el.h ?? 0.03) * 100)}%`,
                      }}
                      className="absolute border border-sky-400/80 bg-sky-500/10 hover:bg-sky-500/25 cursor-pointer"
                    >
                      <span className="absolute -top-4 left-0 rounded bg-sky-500 px-1 py-0.2 font-mono text-[9.5px] font-bold text-zinc-950">
                        {el.index}
                      </span>
                    </button>
                  ) : null,
                )}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
              <Globe className={`h-8 w-8 opacity-40 ${muted}`} />
              <div className="text-sm font-medium">
                {offline ? "Vinsin Cloud Browser Offline" : "Initializing Vinsin Cloud Browser"}
              </div>
              <p className={`max-w-md text-xs ${muted}`}>{statusNote}</p>
              <button
                type="button"
                onClick={() => void fetchBrowserState()}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  dark
                    ? "border-white/12 bg-white/[0.06] text-zinc-200 hover:bg-white/[0.12]"
                    : "border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-100"
                }`}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Reconnect Browser</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Console & Indexed Elements Telemetry Drawer */}
      <div className={`shrink-0 border-t ${barBg}`}>
        <div className="flex items-center justify-between px-3 py-1.5">
          <div className="flex items-center gap-2 text-[11px]">
            <button
              type="button"
              onClick={() => {
                setDrawerTab("console");
                setDrawerOpen(true);
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-medium cursor-pointer ${
                drawerTab === "console"
                  ? dark
                    ? "bg-white/10 text-white"
                    : "bg-zinc-200 text-zinc-900"
                  : muted
              }`}
            >
              <Terminal className="h-3 w-3" />
              <span>Console ({consoleLogs.length})</span>
              {errorCount > 0 && (
                <span className="rounded bg-rose-500/20 px-1.5 font-mono text-[10px] text-rose-400">
                  {errorCount} err
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setDrawerTab("elements");
                setDrawerOpen(true);
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-medium cursor-pointer ${
                drawerTab === "elements"
                  ? dark
                    ? "bg-white/10 text-white"
                    : "bg-zinc-200 text-zinc-900"
                  : muted
              }`}
            >
              <Layers className="h-3 w-3" />
              <span>DOM Controls ({elements.length})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setDrawerTab("text");
                setDrawerOpen(true);
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-medium cursor-pointer ${
                drawerTab === "text"
                  ? dark
                    ? "bg-white/10 text-white"
                    : "bg-zinc-200 text-zinc-900"
                  : muted
              }`}
            >
              <FileText className="h-3 w-3" />
              <span>Page Text</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setDrawerOpen((v) => !v)}
            aria-label="Toggle browser telemetry drawer"
            className={`rounded p-1 cursor-pointer ${muted}`}
          >
            {drawerOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
          </button>
        </div>

        {drawerOpen && (
          <div className="max-h-36 overflow-y-auto border-t border-current/10 px-3 py-2 font-mono text-[11px]">
            {drawerTab === "console" ? (
              consoleLogs.length === 0 ? (
                <div className={muted}>0 console warnings or errors on current page.</div>
              ) : (
                <div className="space-y-1">
                  {consoleLogs.map((entry, idx) => (
                    <div key={idx} className="flex items-start justify-between gap-2">
                      <span
                        className={
                          entry.level === "error"
                            ? "text-rose-400"
                            : entry.level === "warn"
                              ? "text-amber-400"
                              : muted
                        }
                      >
                        [{entry.level}] {entry.message}
                      </span>
                      {entry.level === "error" && (
                        <button
                          type="button"
                          onClick={() => onSendErrorToAgent(`Fix browser console error on ${browserState?.url}: ${entry.message}`)}
                          className="shrink-0 inline-flex items-center gap-1 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300 hover:bg-rose-500/25 cursor-pointer"
                        >
                          <AlertTriangle className="h-2.5 w-2.5" />
                          <span>Send to Agent</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )
            ) : drawerTab === "text" ? (
              <pre className="whitespace-pre-wrap leading-relaxed text-[11px] opacity-85">
                {browserState?.visibleText?.trim() || "Navigate to any URL or run a web search to inspect extracted page text."}
              </pre>
            ) : elements.length === 0 ? (
              <div className={muted}>No interactive DOM controls indexed yet.</div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                {elements.map((el) => (
                  <button
                    key={el.index}
                    type="button"
                    onClick={() =>
                      void sendBrowserAction(
                        {
                          action: "interact",
                          subAction: "click",
                          elementIndex: el.index,
                        },
                        `Clicking [${el.index}] ${el.label}`,
                      )
                    }
                    className={`flex items-center justify-between gap-2 rounded px-2 py-1 text-left cursor-pointer ${
                      dark ? "hover:bg-white/[0.06]" : "hover:bg-zinc-200/60"
                    }`}
                  >
                    <span className="truncate">
                      <span className="text-sky-400 font-semibold">[{el.index}]</span>{" "}
                      <span className={muted}>&lt;{el.tag}&gt;</span> {el.label}
                    </span>
                    <Send className="h-2.5 w-2.5 shrink-0 opacity-50" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
