"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  Bug,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  FileDown,
  FileText,
  Globe,
  Layers,
  Loader2,
  Pause,
  Play,
  Send,
  ShieldCheck,
} from "lucide-react";
import { BrandLogo } from "./BrandFileIcons";
import { GyraSelect } from "./GyraSelect";
import { workspaceClientHeaders } from "../data/liveWorkspaceAdapter";
import {
  CRAWLER_OSS_REPOS,
  CRAWL_PRESET_URLS,
  buildCrawlJobResult,
  type CrawlJobResult,
  type CrawlStrategy,
} from "../data/prototypeEngine";

interface SmartLeg {
  side: -1 | 1;
  index: number;
  footX: number;
  footY: number;
}

/**
 * Lightweight, high-craft 8-legged Smart Spider Canvas inspired by Vinsin's PrecisionBrainCrawler.
 * Walks across the live discovered URL graph and probes each extracted page node.
 */
function SmartSpiderCanvas({
  result,
  activePageIndex,
  isCrawling,
  paused,
  dark,
  onSelectPageIndex,
}: {
  result: CrawlJobResult;
  activePageIndex: number;
  isCrawling: boolean;
  paused: boolean;
  dark: boolean;
  onSelectPageIndex: (idx: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const spiderRef = useRef<{ x: number; y: number; angle: number; legs: SmartLeg[] }>({
    x: 120,
    y: 110,
    angle: 0,
    legs: [],
  });
  const activeIdxRef = useRef(activePageIndex);
  const pausedRef = useRef(paused);
  const crawlingRef = useRef(isCrawling);
  const resultRef = useRef(result);

  useEffect(() => {
    activeIdxRef.current = activePageIndex;
  }, [activePageIndex]);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    crawlingRef.current = isCrawling;
  }, [isCrawling]);

  useEffect(() => {
    resultRef.current = result;
  }, [result]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let rafId = 0;
    let lastTs = performance.now();
    let elapsed = 0;

    const renderFrame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.008, (now - lastTs) / 1000));
      lastTs = now;
      if (!pausedRef.current && !prefersReduced) {
        elapsed += dt;
      }

      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(280, Math.round(rect.width));
      const h = Math.max(180, Math.round(rect.height));
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      // Clean dark radar-technical surface for high-contrast spider legibility
      ctx.fillStyle = dark ? "#070B12" : "#0B1220";
      ctx.fillRect(0, 0, w, h);

      // Subtle concentric crawl horizon rings
      ctx.strokeStyle = "rgba(125, 211, 252, 0.08)";
      ctx.lineWidth = 1;
      for (const r of [0.22, 0.38, 0.54]) {
        ctx.beginPath();
        ctx.arc(w * 0.5, h * 0.5, Math.min(w, h) * r, 0, Math.PI * 2);
        ctx.stroke();
      }

      const curResult = resultRef.current;
      const pages = curResult.pages;
      const targetIdx = Math.min(activeIdxRef.current, Math.max(0, pages.length - 1));
      const nodeCoords = pages.map((p) => ({
        x: 34 + p.nx * (w - 68),
        y: 26 + p.ny * (h - 52),
        page: p,
      }));

      // Edges between discovered URLs
      for (const [a, b] of curResult.edges) {
        const na = nodeCoords[a];
        const nb = nodeCoords[b];
        if (!na || !nb) continue;
        ctx.beginPath();
        ctx.moveTo(na.x, na.y);
        ctx.lineTo(nb.x, nb.y);
        ctx.strokeStyle =
          a === targetIdx || b === targetIdx
            ? "rgba(56, 189, 248, 0.55)"
            : "rgba(148, 163, 184, 0.24)";
        ctx.lineWidth = a === targetIdx || b === targetIdx ? 1.6 : 1;
        ctx.stroke();
      }

      // Update Smart Spider toward target page node
      const targetNode = nodeCoords[targetIdx] ?? { x: w * 0.5, y: h * 0.5 };
      const sp = spiderRef.current;
      const goalX = targetNode.x - 18;
      const goalY = targetNode.y + 4;
      const dx = goalX - sp.x;
      const dy = goalY - sp.y;
      const dist = Math.hypot(dx, dy);

      if (!prefersReduced && !pausedRef.current) {
        const move = 1 - Math.exp(-5.4 * dt);
        sp.x += dx * move;
        sp.y += dy * move;
        const desiredAngle =
          dist > 4 ? Math.atan2(dy, dx) : Math.atan2(targetNode.y - sp.y, targetNode.x - sp.x);
        let dAng = desiredAngle - sp.angle;
        while (dAng > Math.PI) dAng -= Math.PI * 2;
        while (dAng < -Math.PI) dAng += Math.PI * 2;
        sp.angle += dAng * Math.min(1, dt * 7);
      } else {
        sp.x = goalX;
        sp.y = goalY;
        sp.angle = 0;
      }

      // Draw Page Nodes
      nodeCoords.forEach((nc, idx) => {
        const isActive = idx === targetIdx;
        const isVisited = idx <= targetIdx || !crawlingRef.current;
        const nodeColor = isActive ? "#FACC15" : isVisited ? "#38BDF8" : "#64748B";

        if (isActive) {
          const pulse = (elapsed * 1.4) % 1;
          ctx.beginPath();
          ctx.arc(nc.x, nc.y, 7 + pulse * 14, 0, Math.PI * 2);
          ctx.strokeStyle = "#FACC15";
          ctx.globalAlpha = (1 - pulse) * 0.55;
          ctx.lineWidth = 1.4;
          ctx.stroke();
          ctx.globalAlpha = 1;
        }

        ctx.beginPath();
        ctx.arc(nc.x, nc.y, isActive ? 6 : 4.5, 0, Math.PI * 2);
        ctx.fillStyle = nodeColor;
        ctx.fill();
        ctx.strokeStyle = "#070B12";
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Short clean path label with subtle dark pill backing so labels stay razor-sharp
        ctx.font = "600 9.5px ui-monospace, SFMono-Regular, monospace";
        ctx.textAlign = "center";
        const label = nc.page.path.length > 18 ? `${nc.page.path.slice(0, 17)}…` : nc.page.path;
        const textWidth = ctx.measureText(label).width;
        const clampedX = Math.max(textWidth / 2 + 8, Math.min(w - textWidth / 2 - 8, nc.x));
        const labelY = nc.y - 12;
        ctx.fillStyle = "rgba(7, 11, 18, 0.82)";
        ctx.fillRect(clampedX - textWidth / 2 - 4, labelY - 9, textWidth + 8, 12);
        ctx.fillStyle = isActive ? "#FEF08A" : "#CBD5E1";
        ctx.fillText(label, clampedX, labelY);
      });

      // Probe energy beam from Smart Spider to active page
      if (Math.hypot(targetNode.x - sp.x, targetNode.y - sp.y) < 95) {
        ctx.beginPath();
        ctx.moveTo(sp.x, sp.y);
        ctx.lineTo(targetNode.x, targetNode.y);
        ctx.strokeStyle = "#38BDF8";
        ctx.globalAlpha = 0.65;
        ctx.lineWidth = 1.3;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // Draw 8 articulated biomechanical spider legs
      const scale = 0.72;
      const offsets = [-0.62, -0.18, 0.24, 0.72];
      const reaches = [38, 34, 36, 40];
      for (const side of [-1, 1] as const) {
        for (let i = 0; i < 4; i += 1) {
          const phase = elapsed * (crawlingRef.current ? 9 : 3.5) + i * 1.4 + (side === 1 ? 1.8 : 0);
          const stride = Math.sin(phase) * (dist > 3 ? 5.5 : 1.6);
          const ang = sp.angle + side * (Math.PI / 2 + offsets[i]);
          const hipX = sp.x + Math.cos(ang) * 5;
          const hipY = sp.y + Math.sin(ang) * 5;
          const footX = sp.x + Math.cos(ang) * reaches[i] * scale + Math.cos(sp.angle) * stride;
          const footY = sp.y + Math.sin(ang) * reaches[i] * scale + Math.sin(sp.angle) * stride;
          const kneeX = (hipX + footX) / 2 + Math.cos(ang) * 5;
          const kneeY = (hipY + footY) / 2 - 7;

          ctx.beginPath();
          ctx.moveTo(hipX, hipY);
          ctx.lineTo(kneeX, kneeY);
          ctx.lineTo(footX, footY);
          ctx.strokeStyle = i === 0 ? "#FACC15" : "#E2E8F0";
          ctx.lineWidth = i === 0 ? 1.6 : 1.15;
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(footX, footY, i === 0 ? 2 : 1.4, 0, Math.PI * 2);
          ctx.fillStyle = i === 0 ? "#FACC15" : "#7DD3FC";
          ctx.fill();
        }
      }

      // Draw Smart Spider Body & Neural Core
      ctx.save();
      ctx.translate(sp.x, sp.y);
      ctx.rotate(sp.angle);

      // Abdomen
      ctx.beginPath();
      ctx.ellipse(-8 * scale, 0, 9.5 * scale, 7 * scale, 0, 0, Math.PI * 2);
      ctx.fillStyle = "#0F1E32";
      ctx.fill();
      ctx.strokeStyle = "#38BDF8";
      ctx.lineWidth = 1.3;
      ctx.stroke();

      // Head
      ctx.beginPath();
      ctx.ellipse(4 * scale, 0, 5.5 * scale, 4.4 * scale, 0, 0, Math.PI * 2);
      ctx.fillStyle = "#090E16";
      ctx.fill();
      ctx.strokeStyle = "#E2E8F0";
      ctx.lineWidth = 1.1;
      ctx.stroke();

      // Glowing neural core
      ctx.beginPath();
      ctx.arc(3.5 * scale, 0, 2.3 * scale, 0, Math.PI * 2);
      ctx.fillStyle = "#FACC15";
      ctx.fill();

      ctx.restore();
      ctx.restore();

      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => window.cancelAnimationFrame(rafId);
  }, [dark]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    const w = rect.width;
    const h = rect.height;

    let closestIdx = -1;
    let closestDist = 34;
    result.pages.forEach((p, idx) => {
      const nx = 34 + p.nx * (w - 68);
      const ny = 26 + p.ny * (h - 52);
      const d = Math.hypot(cx - nx, cy - ny);
      if (d < closestDist) {
        closestDist = d;
        closestIdx = idx;
      }
    });
    if (closestIdx >= 0) {
      onSelectPageIndex(closestIdx);
    }
  };

  return (
    <canvas
      ref={canvasRef}
      onClick={handleCanvasClick}
      aria-label="Interactive Smart Spider crawl graph"
      className="h-[205px] w-full cursor-pointer rounded-xl border border-white/10"
    />
  );
}

export function WebCrawlerStageView({
  dark,
  onSaveCrawledFile,
  onSendContextToAgent,
  onNotify,
}: {
  dark: boolean;
  onSaveCrawledFile: (path: string, content: string) => void;
  onSendContextToAgent: (prompt: string) => void;
  onNotify?: (msg: string) => void;
}) {
  const [urlInput, setUrlInput] = useState<string>(CRAWL_PRESET_URLS[0].url);
  const [strategy, setStrategy] = useState<CrawlStrategy>("adaptive");
  const [jsRender, setJsRender] = useState<boolean>(true);
  const [maxDepth, setMaxDepth] = useState<number>(2);
  const [isCrawling, setIsCrawling] = useState<boolean>(false);
  const [paused, setPaused] = useState<boolean>(false);
  const [activePageIndex, setActivePageIndex] = useState<number>(0);
  const [outputTab, setOutputTab] = useState<"markdown" | "json" | "pages" | "oss">("markdown");
  const [copied, setCopied] = useState<boolean>(false);

  const [result, setResult] = useState<CrawlJobResult>(() =>
    buildCrawlJobResult(CRAWL_PRESET_URLS[0].url, "adaptive", true, 2),
  );

  const crawlTimerRef = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      for (const id of crawlTimerRef.current) window.clearTimeout(id);
    };
  }, []);

  const triggerCrawl = async (
    nextUrl = urlInput,
    nextStrategy = strategy,
    nextJs = jsRender,
    nextDepth = maxDepth,
  ) => {
    for (const id of crawlTimerRef.current) window.clearTimeout(id);
    crawlTimerRef.current = [];

    setIsCrawling(true);
    setPaused(false);
    setActivePageIndex(0);

    try {
      const apiStrategy =
        nextStrategy === "single_page"
          ? "focused"
          : nextStrategy === "deep_map"
            ? "bfs_docs"
            : "adaptive";
      const res = await fetch("/api/coding/live/crawler", {
        method: "POST",
        headers: workspaceClientHeaders(),
        body: JSON.stringify({
          url: nextUrl,
          strategy: apiStrategy,
          maxDepth: nextDepth,
          maxPages: nextStrategy === "single_page" ? 1 : nextDepth === 1 ? 3 : 5,
          jsRender: nextJs,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        result?: {
          targetUrl: string;
          domain: string;
          durationMs: number;
          totalRawBytes: number;
          totalCleanTokens: number;
          tokenReductionPct: number;
          markdown: string;
          structuredJson: string;
          savedFilePath: string;
          pages: Array<{
            url: string;
            path: string;
            title: string;
            status: number;
            depth: number;
            rawBytes: number;
            cleanTokens: number;
            linksFound: number;
            summary: string;
          }>;
        };
      };

      if (!res.ok || !data.ok || !data.result) {
        onNotify?.(data.error || `Crawl failed (HTTP ${res.status}).`);
        setIsCrawling(false);
        return;
      }

      const live = data.result;
      const mappedPages: CrawlJobResult["pages"] = live.pages.map((p, idx, arr) => {
        const angle = idx === 0 ? 0 : ((idx - 1) / Math.max(1, arr.length - 1)) * Math.PI * 1.85 - 0.5;
        const radius = idx === 0 ? 0.05 : p.depth === 1 ? 0.31 : 0.43;
        return {
          id: `live-p-${idx}`,
          url: p.url,
          path: p.path || "/",
          title: p.title,
          status: p.status,
          depth: p.depth,
          cleanTokens: p.cleanTokens,
          rawKb: Math.max(1, Math.round(p.rawBytes / 1024)),
          linksFound: p.linksFound ?? 0,
          kind: idx === 0 ? "root" : /api/i.test(p.path) ? "api" : "docs",
          markdownExcerpt: p.summary,
          nx: Math.max(0.08, Math.min(0.92, 0.48 + Math.cos(angle) * radius)),
          ny: Math.max(0.1, Math.min(0.9, 0.5 + Math.sin(angle) * radius)),
        };
      });

      const edges: Array<[number, number]> = mappedPages
        .slice(1)
        .map((_p, idx) => [0, idx + 1]);

      const liveCrawlState: CrawlJobResult = {
        targetUrl: live.targetUrl,
        domain: live.domain,
        strategy: nextStrategy,
        jsRender: nextJs,
        robotsAllowed: true,
        sitemapUrls: mappedPages.length,
        durationMs: live.durationMs ?? 350,
        rawTotalKb: Math.max(1, Math.round(live.totalRawBytes / 1024)),
        cleanTotalTokens: live.totalCleanTokens,
        tokensSavedPct: live.tokenReductionPct,
        suggestedFilePath: live.savedFilePath,
        pages: mappedPages,
        edges,
        markdownDocument: live.markdown,
        structuredJson: live.structuredJson,
      };

      setResult(liveCrawlState);
      mappedPages.forEach((_, idx) => {
        const t = window.setTimeout(() => {
          setActivePageIndex(idx);
          if (idx === mappedPages.length - 1) {
            setIsCrawling(false);
            onNotify?.(
              `Crawled ${mappedPages.length} live page${mappedPages.length > 1 ? "s" : ""} from ${live.domain} (-${live.tokenReductionPct}% noise)`,
            );
          }
        }, (idx + 1) * 240);
        crawlTimerRef.current.push(t);
      });
    } catch (err) {
      setIsCrawling(false);
      onNotify?.(err instanceof Error ? err.message : "Network crawl error.");
    }
  };

  const activePage = result.pages[Math.min(activePageIndex, result.pages.length - 1)] ?? result.pages[0];

  const pipelineStages = useMemo(
    () => [
      {
        num: "01",
        title: "Frontier & Robots",
        detail: `robots.txt allowed · ${result.sitemapUrls} sitemap URLs queued`,
        done: true,
      },
      {
        num: "02",
        title: jsRender ? "Headless JS Render" : "Fast HTTP Fetch",
        detail: jsRender ? "Vinsin Headless DOM hydrated · trackers stripped" : "Direct static HTML stream",
        done: !isCrawling || activePageIndex >= 1,
      },
      {
        num: "03",
        title: "Noise Strip & Markdown",
        detail: `${result.rawTotalKb} KB HTML → ${result.cleanTotalTokens.toLocaleString()} clean tokens (-${result.tokensSavedPct}%)`,
        done: !isCrawling || activePageIndex >= 2,
      },
      {
        num: "04",
        title: "Schema & Context Ready",
        detail: `Typed JSON + Markdown ready for ${result.suggestedFilePath}`,
        done: !isCrawling,
      },
    ],
    [result, jsRender, isCrawling, activePageIndex],
  );

  const bgMain = dark ? "bg-[#0E1015] text-zinc-100" : "bg-[#FAF9F7] text-zinc-900";
  const cardBg = dark ? "bg-[#151820] border-white/[0.08]" : "bg-white border-zinc-200/90";
  const inputBg = dark
    ? "bg-[#0B0D12] border-white/12 text-zinc-100 placeholder:text-zinc-500"
    : "bg-white border-zinc-300 text-zinc-900 placeholder:text-zinc-400";
  const border = dark ? "border-white/[0.08]" : "border-zinc-200";
  const muted = dark ? "text-zinc-400" : "text-zinc-500";

  return (
    <div className={`flex h-full min-h-0 flex-col overflow-hidden ${bgMain}`}>
      {/* Top Crawl Target & Strategy Toolbar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          triggerCrawl();
        }}
        className={`shrink-0 border-b px-3.5 py-2.5 space-y-2 ${cardBg}`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Globe className={`pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 ${muted}`} />
            <input
              type="text"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://docs.stripe.com/webhooks"
              aria-label="Target URL to crawl"
              className={`w-full rounded-lg border pl-8 pr-2.5 py-1.5 font-mono text-[11.5px] outline-none ${inputBg}`}
            />
          </div>

          <div className="w-[144px] shrink-0">
            <GyraSelect
              dark={dark}
              size="sm"
              ariaLabel="Crawl strategy"
              value={strategy}
              onChange={(next) => setStrategy(next as CrawlStrategy)}
              options={[
                { value: "adaptive", label: "Smart Adaptive", subtitle: "Auto-follows key links" },
                { value: "deep_map", label: "Deep Map", subtitle: "Full sitemap index" },
                { value: "single_page", label: "Single Page", subtitle: "Exact URL only" },
              ]}
            />
          </div>

          <div className="w-[104px] shrink-0">
            <GyraSelect
              dark={dark}
              size="sm"
              ariaLabel="Max crawl depth"
              value={String(maxDepth)}
              onChange={(next) => setMaxDepth(Number(next))}
              options={[
                { value: "1", label: "Depth 1", mono: true },
                { value: "2", label: "Depth 2", mono: true },
              ]}
            />
          </div>

          <button
            type="button"
            onClick={() => setJsRender((v) => !v)}
            className={`rounded-lg border px-2.5 py-1.5 font-mono text-[11px] cursor-pointer transition-colors ${
              jsRender
                ? "border-sky-500/45 bg-sky-500/12 text-sky-600 dark:text-sky-300"
                : `${border} ${muted}`
            }`}
          >
            JS Render: {jsRender ? "ON" : "OFF"}
          </button>

          <button
            type="submit"
            disabled={isCrawling}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            {isCrawling ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Bug className="h-3.5 w-3.5" />
            )}
            <span>{isCrawling ? "Crawling…" : "Run Smart Spider"}</span>
          </button>
        </div>

        {/* Preset URLs + Summary Metrics */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={muted}>Try target:</span>
            {CRAWL_PRESET_URLS.map((preset) => (
              <button
                key={preset.url}
                type="button"
                onClick={() => {
                  setUrlInput(preset.url);
                  triggerCrawl(preset.url, strategy, jsRender, maxDepth);
                }}
                className={`rounded-md border px-2 py-0.5 cursor-pointer transition-colors ${
                  urlInput === preset.url
                    ? dark
                      ? "border-sky-400/50 bg-sky-500/15 text-sky-200"
                      : "border-sky-600/40 bg-sky-50 text-sky-800"
                    : `${border} ${muted} hover:text-current`
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className={`font-mono text-[10.5px] tabular-nums ${muted}`}>
            {result.pages.length} pages · {result.cleanTotalTokens.toLocaleString()} clean tokens ·{" "}
            <span className="text-emerald-500 font-semibold">-{result.tokensSavedPct}% bloat</span>
          </div>
        </div>
      </form>

      {/* Scrollable Body: Smart Spider Canvas + E2E Pipeline + Clean Extracted Output */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
        {/* Top Row: Smart Spider Graph + E2E Pipeline Breakdown */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-3.5">
          {/* Smart Spider Live Constellation */}
          <div className={`xl:col-span-7 rounded-2xl border p-3 space-y-2.5 ${cardBg}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[12.5px] font-semibold">Smart Spider Frontier Graph</div>
                <div className={`truncate font-mono text-[10.5px] ${muted}`}>
                  Probing: {activePage?.url}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPaused((v) => !v)}
                aria-label={paused ? "Resume spider motion" : "Pause spider motion"}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] cursor-pointer ${border} ${muted} hover:text-current`}
              >
                {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                <span>{paused ? "Resume" : "Pause"}</span>
              </button>
            </div>

            <SmartSpiderCanvas
              result={result}
              activePageIndex={activePageIndex}
              isCrawling={isCrawling}
              paused={paused}
              dark={dark}
              onSelectPageIndex={setActivePageIndex}
            />

            {/* Selected Node Explanation Strip */}
            {activePage && (
              <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[11.5px] ${border}`}>
                <div className="min-w-0 flex-1">
                  <div className="font-medium truncate">{activePage.title}</div>
                  <div className={`text-[11px] line-clamp-1 ${muted}`}>{activePage.markdownExcerpt}</div>
                </div>
                <span className="font-mono text-[10.5px] text-emerald-500 tabular-nums shrink-0">
                  HTTP {activePage.status} · {activePage.cleanTokens} tok
                </span>
              </div>
            )}
          </div>

          {/* 4-Stage E2E Pipeline Explanation */}
          <div className={`xl:col-span-5 rounded-2xl border p-3.5 flex flex-col justify-between gap-3 ${cardBg}`}>
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[12.5px] font-semibold">What the Crawler Does E2E</span>
                <span className="inline-flex items-center gap-1 font-mono text-[10.5px] text-emerald-500">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>robots.txt safe</span>
                </span>
              </div>

              <ol className="space-y-2">
                {pipelineStages.map((st) => (
                  <li key={st.num} className="flex items-start gap-2.5">
                    <span className="mt-0.5 shrink-0">
                      {st.done ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                      ) : (
                        <Loader2 className="h-4 w-4 animate-spin text-sky-500" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="text-[12px] font-medium leading-tight">
                        <span className={`mr-1.5 font-mono text-[10.5px] ${muted}`}>{st.num}.</span>
                        {st.title}
                      </div>
                      <div className={`mt-0.5 text-[11px] leading-snug ${muted}`}>{st.detail}</div>
                    </div>
                  </li>
                ))}
              </ol>
            </div>

            {/* Direct Workspace Integration Actions */}
            <div className={`flex flex-wrap items-center gap-2 border-t pt-3 ${border}`}>
              <button
                type="button"
                onClick={() => {
                  onSaveCrawledFile(result.suggestedFilePath, result.markdownDocument);
                  onNotify?.(`Saved crawled knowledge to ${result.suggestedFilePath}`);
                }}
                className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-[11.5px] font-medium whitespace-nowrap cursor-pointer transition-colors ${border} ${
                  dark ? "hover:bg-white/[0.06]" : "hover:bg-zinc-100"
                }`}
              >
                <FileDown className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                <span>Save .md to Files</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onSendContextToAgent(
                    `/crawl Use crawled findings from ${result.targetUrl} (${result.pages.length} pages) to update billing retry & signature handling`,
                  );
                }}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#2563EB] px-2.5 py-2 text-[11.5px] font-semibold text-white whitespace-nowrap hover:bg-[#1D4ED8] cursor-pointer transition-colors"
              >
                <Send className="h-3.5 w-3.5 shrink-0" />
                <span>Send to Agent</span>
              </button>
            </div>
          </div>
        </div>

        {/* Bottom Extracted Results & Open-Source Crawler Blueprint */}
        <div className={`overflow-hidden rounded-2xl border ${cardBg}`}>
          <div className={`flex items-center justify-between gap-2 border-b px-3 py-2 ${border}`}>
            <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
              {(
                [
                  ["markdown", "Clean Markdown", FileText],
                  ["json", "Structured JSON", Code2],
                  ["pages", `Pages (${result.pages.length})`, Layers],
                  ["oss", "OSS Crawler Repos", ArrowUpRight],
                ] as const
              ).map(([id, label, Icon]) => {
                const active = outputTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setOutputTab(id)}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11.5px] font-medium cursor-pointer transition-colors ${
                      active
                        ? dark
                          ? "bg-white/12 text-white"
                          : "bg-zinc-900 text-white"
                        : `${muted} hover:text-current`
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            {(outputTab === "markdown" || outputTab === "json") && (
              <button
                type="button"
                onClick={() => {
                  const text = outputTab === "markdown" ? result.markdownDocument : result.structuredJson;
                  void navigator.clipboard?.writeText(text);
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1500);
                }}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] cursor-pointer ${border} ${muted} hover:text-current`}
              >
                {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                <span>{copied ? "Copied" : "Copy"}</span>
              </button>
            )}
          </div>

          <div className="p-3.5">
            {outputTab === "markdown" && (
              <pre
                className={`max-h-64 overflow-auto rounded-xl border p-3 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap ${border} ${
                  dark ? "bg-[#090B10] text-zinc-200" : "bg-[#F8F8F6] text-zinc-800"
                }`}
              >
                {result.markdownDocument}
              </pre>
            )}

            {outputTab === "json" && (
              <pre
                className={`max-h-64 overflow-auto rounded-xl border p-3 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap ${border} ${
                  dark ? "bg-[#090B10] text-sky-200" : "bg-[#F8F8F6] text-slate-800"
                }`}
              >
                {result.structuredJson}
              </pre>
            )}

            {outputTab === "pages" && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className={`border-b font-mono text-[10.5px] uppercase ${border} ${muted}`}>
                    <tr>
                      <th className="py-2 pr-3">Route & Title</th>
                      <th className="py-2 px-2">Depth</th>
                      <th className="py-2 px-2">Status</th>
                      <th className="py-2 px-2 text-right">Raw HTML</th>
                      <th className="py-2 pl-2 text-right">Clean Tokens</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${dark ? "divide-white/[0.06]" : "divide-zinc-200"}`}>
                    {result.pages.map((pg, idx) => (
                      <tr
                        key={pg.id}
                        onClick={() => setActivePageIndex(idx)}
                        className={`cursor-pointer transition-colors ${
                          idx === activePageIndex
                            ? dark
                              ? "bg-sky-500/10"
                              : "bg-sky-50"
                            : dark
                              ? "hover:bg-white/[0.03]"
                              : "hover:bg-zinc-50"
                        }`}
                      >
                        <td className="py-2 pr-3">
                          <div className="font-mono text-[11.5px] font-medium">{pg.path}</div>
                          <div className={`text-[11px] ${muted}`}>{pg.title}</div>
                        </td>
                        <td className="py-2 px-2 font-mono tabular-nums">{pg.depth}</td>
                        <td className="py-2 px-2 font-mono text-emerald-500 tabular-nums">{pg.status}</td>
                        <td className={`py-2 px-2 text-right font-mono tabular-nums ${muted}`}>{pg.rawKb} KB</td>
                        <td className="py-2 pl-2 text-right font-mono font-medium tabular-nums">
                          {pg.cleanTokens.toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {outputTab === "oss" && (
              <div className="space-y-3">
                <p className={`text-xs leading-relaxed ${muted}`}>
                  Production-grade open-source crawler repositories you can inspect and self-host behind Vinsin&apos;s Smart Spider backend:
                </p>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {CRAWLER_OSS_REPOS.map((repo) => (
                    <div key={repo.id} className={`rounded-xl border p-3.5 space-y-2 ${border}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-start gap-2">
                          <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${border}`}>
                            <BrandLogo brand="github" size={14} dark={dark} />
                          </span>
                          <div className="min-w-0">
                            <div className="text-[13px] font-semibold truncate">{repo.name}</div>
                            <div className="font-mono text-[11px] text-sky-600 dark:text-sky-400 truncate">
                              {repo.repo}
                            </div>
                          </div>
                        </div>
                        <span className={`shrink-0 font-mono text-[10px] ${muted}`}>{repo.license}</span>
                      </div>
                      <div className={`flex items-center gap-1.5 text-[11px] ${muted}`}>
                        <BrandLogo brand={repo.language} size={13} dark={dark} />
                        <span>{repo.language} · {repo.roleInGyra}</span>
                      </div>
                      <p className="text-[11.5px] leading-relaxed">{repo.bestFor}</p>
                      <ul className={`space-y-1 pt-1 text-[11px] ${muted}`}>
                        {repo.highlights.map((h) => (
                          <li key={h} className="flex items-center gap-1.5">
                            <Check className="h-3 w-3 shrink-0 text-emerald-500" />
                            <span>{h}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
