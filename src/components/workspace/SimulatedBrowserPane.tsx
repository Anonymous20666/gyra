"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Bot,
  BoxSelect,
  CheckCircle2,
  CornerDownLeft,
  Delete,
  Globe,
  Keyboard,
  Loader2,
  Lock,
  Monitor,
  Play,
  RefreshCw,
  Smartphone,
  Sparkles,
  Terminal,
  Wifi,
} from "lucide-react";
import { useCodingStore } from "@/src/lib/workspaceStore";

interface DomElementBox {
  index: number;
  tag: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
}

interface LiveConsoleEntry {
  id: string;
  level: "info" | "warn" | "error" | "success";
  message: string;
  source: string;
  timestamp: string;
}

interface LiveNetworkEntry {
  id: string;
  method: string;
  url: string;
  status: number;
  durationMs: number;
}

interface LiveAgentStep {
  id: string;
  action: string;
  detail?: string;
  status: string;
  timestamp: string;
}

interface LiveBrowserState {
  url: string;
  title: string;
  viewport?: { width: number; height: number };
  frame: string;
  elements: DomElementBox[];
  consoleLogs: LiveConsoleEntry[];
  networkRequests: LiveNetworkEntry[];
  agentRunning: boolean;
  agentSteps: LiveAgentStep[];
}

interface BrowserHealth {
  ok: boolean;
  engine?: string;
  version?: string;
  cdpPort?: number;
  llmConfigured?: boolean;
  llmProvider?: string | null;
}

/**
 * Interactive Live browser-use (v1.0.9) + Chromium CDP Browser.
 * - Clean real browsing by default (DOM overlays off until toggled or agent runs)
 * - Natural touch-swipe & mouse-wheel scrolling directly on the live webpage
 * - Adaptive Mobile (390x700) / Desktop (1280x800) Chromium viewport
 * - Stable non-jumping bottom keyboard bar for typing/Enter/Backspace
 * - "Hand to AI" button lets the user browse manually and hand live session state to the AI
 */
export function SimulatedBrowserPane() {
  const pushMessage = useCodingStore((s) => s.pushMessage);
  const setMobileDrawerOpen = useCodingStore((s) => s.setMobileDrawerOpen);

  const [health, setHealth] = useState<BrowserHealth | null>(null);
  const [live, setLive] = useState<LiveBrowserState | null>(null);
  const [urlInput, setUrlInput] = useState("https://example.com");
  const [typeInput, setTypeInput] = useState("");
  const [taskInput, setTaskInput] = useState("");
  const [showElements, setShowElements] = useState(false);
  const [showTypeBar, setShowTypeBar] = useState(false);
  const [devToolsOpen, setDevToolsOpen] = useState(false);
  const [devToolsTab, setDevToolsTab] = useState<"console" | "network">("console");
  const [vpPreset, setVpPreset] = useState<"desktop" | "mobile">("desktop");
  const [busy, setBusy] = useState(false);
  const [agentBusy, setAgentBusy] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const touchStartRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  const fetchInitial = useCallback(async () => {
    setBusy(true);
    try {
      const isNarrow = typeof window !== "undefined" && window.innerWidth < 768;
      if (isNarrow) {
        setVpPreset("mobile");
        await fetch("/api/coding/browser", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "viewport", width: 412, height: 740 }),
        }).catch(() => {});
      }
      const [hRes, sRes] = await Promise.all([
        fetch("/api/coding/browser?mode=health", { cache: "no-store" }),
        fetch("/api/coding/browser?mode=state", { cache: "no-store" }),
      ]);
      const hJson = (await hRes.json()) as BrowserHealth;
      setHealth(hJson);
      if (sRes.ok) {
        const sJson = (await sRes.json()) as LiveBrowserState;
        setLive(sJson);
        if (sJson.url) setUrlInput(sJson.url);
      }
    } catch {
      setHealth({ ok: false });
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void fetchInitial();
  }, [fetchInitial]);

  // Real SSE live frame stream from browser-use CDP daemon
  useEffect(() => {
    const es = new EventSource("/api/coding/browser/stream");
    es.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data) as {
          url?: string;
          title?: string;
          frame?: string;
          agentRunning?: boolean;
        };
        if (data.frame) {
          setLive((prev) =>
            prev
              ? {
                  ...prev,
                  frame: data.frame ?? prev.frame,
                  url: data.url ?? prev.url,
                  title: data.title ?? prev.title,
                  agentRunning: Boolean(data.agentRunning),
                }
              : {
                  url: data.url ?? "https://example.com",
                  title: data.title ?? "Vinsin Live Browser",
                  frame: data.frame ?? "",
                  elements: [],
                  consoleLogs: [],
                  networkRequests: [],
                  agentRunning: Boolean(data.agentRunning),
                  agentSteps: [],
                },
          );
        }
      } catch {
        // ignore malformed SSE chunk
      }
    };
    return () => {
      es.close();
    };
  }, []);

  const runAction = async (payload: Record<string, unknown>, label?: string) => {
    setBusy(true);
    if (label) setStatusNote(label);
    try {
      const res = await fetch("/api/coding/browser", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as LiveBrowserState & { error?: string; detail?: string };
      if (!res.ok) {
        setStatusNote(json.detail || json.error || "Browser action failed");
        return;
      }
      setLive(json);
      if (json.url) setUrlInput(json.url);
      setStatusNote(null);
    } catch (err) {
      setStatusNote(err instanceof Error ? err.message : "Network error");
    } finally {
      setBusy(false);
    }
  };

  const handleNavigate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim()) return;
    void runAction({ action: "navigate", url: urlInput.trim() }, "Loading page…");
  };

  const sendClickAtClientPoint = (clientX: number, clientY: number) => {
    const rect = imgRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    const x = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
    void runAction({ action: "click", x, y });
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLDivElement>) => {
    // Ignore click immediately after a touch-scroll gesture
    if (touchStartRef.current?.moved) return;
    sendClickAtClientPoint(e.clientX, e.clientY);
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    touchStartRef.current = { x: t.clientX, y: t.clientY, moved: false };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!touchStartRef.current || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dy = touchStartRef.current.y - t.clientY;
    if (Math.abs(dy) > 12) {
      touchStartRef.current.moved = true;
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    if (!start) return;
    const t = e.changedTouches[0];
    if (start.moved && t) {
      const deltaY = Math.round((start.y - t.clientY) * 2.2);
      if (Math.abs(deltaY) > 18) {
        void runAction({ action: "scroll", deltaY });
      }
      setTimeout(() => {
        touchStartRef.current = null;
      }, 80);
      return;
    }
    touchStartRef.current = null;
  };

  const handleElementBadgeClick = (e: React.MouseEvent, el: DomElementBox) => {
    e.stopPropagation();
    void runAction(
      { action: "click", x: el.cx, y: el.cy },
      `Clicking [${el.index}] ${el.label || el.tag}…`,
    );
  };

  const handleTypeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!typeInput.trim()) return;
    const txt = typeInput;
    setTypeInput("");
    void runAction({ action: "type", text: txt, pressEnter: true });
  };

  const toggleViewportPreset = () => {
    const next = vpPreset === "desktop" ? "mobile" : "desktop";
    setVpPreset(next);
    const dims = next === "mobile" ? { width: 412, height: 740 } : { width: 1280, height: 800 };
    void runAction({ action: "viewport", ...dims }, `Switching to ${next} viewport…`);
  };

  /** Hands the exact live user browser state directly to the AI in the active chat. */
  const handleHandOverToAi = () => {
    const currentUrl = live?.url || urlInput;
    const currentTitle = live?.title || "Current page";
    const elemCount = live?.elements?.length ?? 0;
    const errCount = (live?.consoleLogs ?? []).filter((l) => l.level === "error").length;

    pushMessage({
      id: `bu-handoff-${Date.now()}`,
      role: "assistant",
      timestamp: new Date().toTimeString().slice(0, 8),
      worked: {
        id: `wk-handoff-${Date.now()}`,
        durationSec: 1,
        isRunning: false,
        stepsCompleted: 1,
        stepsTotal: 1,
        subGroups: [
          {
            id: `sg-handoff-${Date.now()}`,
            summary: `Captured live browser session at ${currentUrl}`,
            items: [
              {
                id: `bi-${Date.now()}`,
                kind: "browser",
                label: `Synced "${currentTitle}" · ${elemCount} interactive elements · ${errCount} console errors`,
                status: "done",
              },
            ],
          },
        ],
      },
      text: `Browser session synced at \`${currentUrl}\` (**${currentTitle}**). Tell me what you want me to inspect, click, test, or fix from this exact page state.`,
    });

    setMobileDrawerOpen(false);
  };

  const handleRunAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    const task = taskInput.trim();
    if (!task) return;
    setAgentBusy(true);
    setStatusNote("Running live browser task…");
    try {
      const res = await fetch("/api/coding/browser", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "agent_run", task, url: urlInput.trim() || undefined }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        mode?: string;
        durationSec?: number;
        summary?: string;
        state?: LiveBrowserState;
        error?: string;
      };
      if (json.state) {
        setLive(json.state);
        if (json.state.url) setUrlInput(json.state.url);
      }
      const ts = new Date().toTimeString().slice(0, 8);
      pushMessage({
        id: `bu-run-${Date.now()}`,
        role: "assistant",
        timestamp: ts,
        worked: {
          id: `wk-bu-${Date.now()}`,
          durationSec: Math.max(1, Math.round(json.durationSec ?? 2)),
          isRunning: false,
          stepsCompleted: json.state?.agentSteps?.length || 2,
          stepsTotal: json.state?.agentSteps?.length || 2,
          subGroups: [
            {
              id: `sg-bu-${Date.now()}`,
              summary: `Vinsin Browser · ${task.slice(0, 56)}`,
              defaultExpanded: true,
              items: (json.state?.agentSteps ?? []).map((st) => ({
                id: st.id,
                kind: "browser" as const,
                label: st.detail ? `${st.action} — ${st.detail}` : st.action,
                status: "done" as const,
              })),
            },
          ],
        },
        text: json.summary || json.error || "Completed live browser inspection.",
      });
      setTaskInput("");
      setStatusNote(null);
    } catch (err) {
      setStatusNote(err instanceof Error ? err.message : "Agent run failed");
    } finally {
      setAgentBusy(false);
    }
  };

  const errorCount = (live?.consoleLogs ?? []).filter((l) => l.level === "error").length;

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#09090B]">
      {/* Fixed Browser Navigation Chrome */}
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-white/[0.07] bg-[#111114] px-2 py-1.5">
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => void runAction({ action: "back" })}
            aria-label="Back"
            className="rounded p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void runAction({ action: "forward" })}
            aria-label="Forward"
            className="rounded p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100 cursor-pointer"
          >
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void runAction({ action: "reload" })}
            aria-label="Reload page"
            className="rounded p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin text-sky-400" : ""}`} />
          </button>
        </div>

        <form
          onSubmit={handleNavigate}
          className="flex min-w-[140px] flex-1 items-center gap-1.5 rounded-lg border border-white/10 bg-[#0B0B0D] px-2 py-1"
        >
          <Lock className="h-3 w-3 text-emerald-400 shrink-0" />
          <input
            type="url"
            inputMode="url"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="https://example.com"
            className="min-w-0 flex-1 bg-transparent font-mono text-[11px] text-zinc-200 outline-none placeholder:text-zinc-600"
          />
          <button
            type="submit"
            className="rounded px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100 cursor-pointer"
          >
            Go
          </button>
        </form>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={toggleViewportPreset}
            title={`Switch to ${vpPreset === "desktop" ? "mobile" : "desktop"} viewport`}
            className="inline-flex items-center justify-center rounded-md border border-white/10 bg-[#0B0B0D] p-1.5 text-zinc-400 hover:text-zinc-100 cursor-pointer"
          >
            {vpPreset === "mobile" ? (
              <Smartphone className="h-3 w-3 text-sky-400" />
            ) : (
              <Monitor className="h-3 w-3" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setShowElements((v) => !v)}
            title="Toggle DOM element index boxes"
            className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-1 font-mono text-[10px] transition-colors cursor-pointer ${
              showElements
                ? "border-sky-400/45 bg-sky-500/15 text-sky-200"
                : "border-white/10 bg-[#0B0B0D] text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <BoxSelect className="h-3 w-3" />
            <span className="hidden sm:inline">DOM</span>
          </button>

          <button
            type="button"
            onClick={() => setShowTypeBar((v) => !v)}
            title="Toggle keyboard input bar"
            className={`inline-flex items-center rounded-md border p-1.5 transition-colors cursor-pointer ${
              showTypeBar
                ? "border-sky-400/45 bg-sky-500/15 text-sky-200"
                : "border-white/10 bg-[#0B0B0D] text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Keyboard className="h-3 w-3" />
          </button>

          <button
            type="button"
            onClick={() => setDevToolsOpen((v) => !v)}
            title="Toggle Console & Network DevTools"
            className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-1 font-mono text-[10px] transition-colors cursor-pointer ${
              errorCount > 0
                ? "border-rose-500/40 bg-rose-500/15 text-rose-200"
                : devToolsOpen
                  ? "border-white/25 bg-white/10 text-white"
                  : "border-white/10 bg-[#0B0B0D] text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Terminal className="h-3 w-3" />
            {errorCount > 0 && <span>{errorCount}</span>}
          </button>

          <button
            type="button"
            onClick={handleHandOverToAi}
            title="Hand this exact live browser state over to the AI agent"
            className="inline-flex items-center gap-1 rounded-md bg-zinc-100 px-2 py-1 text-[10.5px] font-semibold text-zinc-950 hover:bg-white cursor-pointer"
          >
            <Sparkles className="h-3 w-3" />
            <span>Hand to AI</span>
          </button>
        </div>
      </div>

      {/* Compact Autonomous browser-use Task Bar */}
      <form
        onSubmit={handleRunAgent}
        className="flex shrink-0 items-center gap-1.5 border-b border-white/[0.06] bg-[#0D0D10] px-2.5 py-1.5"
      >
        <div className="inline-flex items-center gap-1 font-mono text-[10px] shrink-0">
          <Bot className="h-3.5 w-3.5 text-sky-400" />
          {health?.ok ? (
            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300 tabular-nums">
              v{health.version}
            </span>
          ) : (
            <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-rose-300">
              offline
            </span>
          )}
        </div>

        <input
          type="text"
          value={taskInput}
          onChange={(e) => setTaskInput(e.target.value)}
          placeholder="Tell Vinsin Browser what to do on this page…"
          className="min-w-0 flex-1 rounded-md border border-white/[0.08] bg-[#09090B] px-2 py-1 text-[11.5px] text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-sky-400/50"
        />

        <button
          type="submit"
          disabled={agentBusy || !taskInput.trim()}
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-white/12 bg-[#1A1A1F] px-2.5 py-1 text-[11px] font-medium text-zinc-100 hover:bg-[#24242B] disabled:opacity-40 cursor-pointer"
        >
          {agentBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />}
          Run
        </button>
      </form>

      {/* Full-Height Interactive Live Chromium Viewport (Swipe to scroll, Tap to click) */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-[#060608] p-1.5">
        {statusNote && (
          <div className="absolute left-3 top-3 z-20 inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-[#121216]/95 px-2.5 py-1 font-mono text-[10px] text-sky-300 shadow">
            <Loader2 className="h-3 w-3 animate-spin" />
            <span>{statusNote}</span>
          </div>
        )}

        {!live?.frame ? (
          <div className="text-center p-6 space-y-2 max-w-xs">
            <Globe className="mx-auto h-6 w-6 text-zinc-500" />
            <div className="text-[13px] font-medium text-zinc-200">
              {busy ? "Connecting to Vinsin Live Browser…" : "Vinsin Live Browser Ready"}
            </div>
            <p className="text-[11.5px] text-zinc-500">
              Browse freely, sign in, or navigate anywhere — then click Hand to AI so the agent takes over from your exact state.
            </p>
            <button
              type="button"
              onClick={() => void fetchInitial()}
              className="rounded-md border border-white/12 bg-[#16161A] px-3 py-1.5 text-[11.5px] text-zinc-200 hover:bg-[#1E1E24] cursor-pointer"
            >
              Connect Live Browser
            </button>
          </div>
        ) : (
          <div
            onClick={handleCanvasClick}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onWheel={(e) => {
              if (Math.abs(e.deltaY) > 28) {
                void runAction({ action: "scroll", deltaY: Math.round(e.deltaY) });
              }
            }}
            className="relative flex max-h-full max-w-full items-center justify-center overflow-hidden rounded-lg border border-white/10 bg-white touch-none select-none cursor-pointer"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              ref={imgRef}
              src={`data:image/jpeg;base64,${live.frame}`}
              alt={live.title || "Vinsin Live Browser viewport"}
              className="block max-h-full max-w-full object-contain pointer-events-none"
              draggable={false}
            />

            {/* Optional DOM Bounding Boxes (off by default for clean browsing) */}
            {showElements &&
              (live.elements ?? []).map((el) => (
                <button
                  key={el.index}
                  type="button"
                  onClick={(e) => handleElementBadgeClick(e, el)}
                  title={`[${el.index}] <${el.tag}> ${el.label}`}
                  style={{
                    left: `${el.x * 100}%`,
                    top: `${el.y * 100}%`,
                    width: `${el.w * 100}%`,
                    height: `${el.h * 100}%`,
                  }}
                  className="absolute border border-sky-400/75 bg-sky-500/[0.06] hover:bg-sky-400/20 transition-colors cursor-pointer"
                >
                  <span className="absolute -left-px -top-3.5 rounded-sm bg-sky-500 px-1 font-mono text-[9px] font-bold leading-3.5 text-zinc-950">
                    {el.index}
                  </span>
                </button>
              ))}
          </div>
        )}
      </div>

      {/* Bottom-Docked Non-Jumping Keyboard Bar */}
      {showTypeBar && (
        <form
          onSubmit={handleTypeSubmit}
          className="flex shrink-0 items-center gap-1.5 border-t border-white/[0.08] bg-[#121216] px-2.5 py-2"
        >
          <input
            type="text"
            value={typeInput}
            onChange={(e) => setTypeInput(e.target.value)}
            placeholder="Type into focused browser input…"
            className="min-w-0 flex-1 rounded-md border border-white/10 bg-[#0B0B0D] px-2.5 py-1.5 font-mono text-[12px] text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-sky-400/50"
          />
          <button
            type="button"
            onClick={() => void runAction({ action: "type", key: "Backspace" })}
            title="Send Backspace"
            className="rounded-md border border-white/10 bg-[#18181D] p-1.5 text-zinc-300 hover:bg-[#222229] cursor-pointer"
          >
            <Delete className="h-3.5 w-3.5" />
          </button>
          <button
            type="submit"
            title="Type and press Enter"
            className="inline-flex items-center gap-1 rounded-md bg-zinc-100 px-2.5 py-1.5 font-mono text-[11px] font-semibold text-zinc-950 hover:bg-white cursor-pointer"
          >
            <CornerDownLeft className="h-3 w-3" /> Send
          </button>
        </form>
      )}

      {/* Real CDP Console & Network DevTools Drawer */}
      {devToolsOpen && (
        <div className="flex h-44 shrink-0 flex-col border-t border-white/10 bg-[#0D0D10]">
          <div className="flex items-center justify-between border-b border-white/[0.06] px-3 py-1.5">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setDevToolsTab("console")}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[10.5px] cursor-pointer ${
                  devToolsTab === "console"
                    ? "bg-white/10 text-white"
                    : "text-zinc-500 hover:text-zinc-300"
                }`}
              >
                <Terminal className="h-3 w-3" /> Console ({live?.consoleLogs?.length ?? 0})
              </button>
              <button
                type="button"
                onClick={() => setDevToolsTab("network")}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[10.5px] cursor-pointer ${
                  devToolsTab === "network"
                    ? "bg-white/10 text-white"
                    : "text-zinc-500 hover:text-zinc-300"
                }`}
              >
                <Wifi className="h-3 w-3" /> Network ({live?.networkRequests?.length ?? 0})
              </button>
            </div>
            <span className="font-mono text-[10px] text-zinc-500 truncate">
              Swipe page to scroll · Tap to click
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-2 font-mono text-[11px] gyra-scroll">
            {devToolsTab === "console" ? (
              (live?.consoleLogs ?? []).length === 0 ? (
                <div className="px-2 py-3 text-zinc-500">No console messages captured yet.</div>
              ) : (
                (live?.consoleLogs ?? []).map((log) => (
                  <div
                    key={log.id}
                    className={`flex items-start gap-2 border-b border-white/[0.04] px-2 py-1 ${
                      log.level === "error"
                        ? "text-rose-300 bg-rose-500/[0.06]"
                        : log.level === "warn"
                          ? "text-amber-300"
                          : "text-zinc-300"
                    }`}
                  >
                    {log.level === "error" ? (
                      <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
                    ) : (
                      <CheckCircle2 className="mt-0.5 h-3 w-3 text-zinc-500 shrink-0" />
                    )}
                    <span className="min-w-0 flex-1 break-all">{log.message}</span>
                    <span className="shrink-0 text-[10px] text-zinc-600 tabular-nums">
                      {log.timestamp}
                    </span>
                  </div>
                ))
              )
            ) : (live?.networkRequests ?? []).length === 0 ? (
              <div className="px-2 py-3 text-zinc-500">No network requests captured yet.</div>
            ) : (
              (live?.networkRequests ?? []).map((req) => (
                <div
                  key={req.id}
                  className="flex items-center justify-between gap-2 border-b border-white/[0.04] px-2 py-1"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-sky-400 shrink-0">{req.method}</span>
                    <span className="truncate text-zinc-300">{req.url}</span>
                  </div>
                  <span
                    className={`shrink-0 tabular-nums ${
                      req.status >= 400 ? "text-rose-400" : "text-emerald-400"
                    }`}
                  >
                    {req.status}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
