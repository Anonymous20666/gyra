"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowUpDown,
  BarChart3,
  Check,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  KeyRound,
  Loader2,
  Network,
  Play,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Table2,
  XCircle,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { SmartLinkifiedText } from "./SmartLinkifiedText";
import { workspaceClientHeaders } from "../data/liveWorkspaceAdapter";

const CHART_PALETTE = ["#38BDF8", "#34D399", "#F59E0B", "#A78BFA", "#FB7185"];

export interface DynamicGenUiBlockProps {
  blocks: Array<Record<string, unknown>>;
  dark: boolean;
  projectSlug?: string;
  knownFiles?: Set<string>;
  onOpenFile?: (path: string) => void;
  onOpenPreview?: () => void;
}

function DynamicDiagramCard({
  block,
  dark,
}: {
  block: Record<string, unknown>;
  dark: boolean;
}) {
  const title = String(block.title ?? "System Architecture");
  const subtitle = typeof block.subtitle === "string" ? block.subtitle : undefined;
  const nodes = Array.isArray(block.nodes)
    ? (block.nodes as Array<{ id: string; label: string; sublabel?: string; group?: string }>)
    : [];
  const edges = Array.isArray(block.edges)
    ? (block.edges as Array<{ from: string; to: string; label?: string }>)
    : [];

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const surface = dark
    ? "bg-[#111216] border-white/[0.09] text-[#F4F4F6]"
    : "bg-white border-black/[0.09] text-[#0C0E12]";
  const muted = dark ? "text-[#9A9FA9]" : "text-[#4D5462]";

  // Deterministic layered grid layout (2 or 3 columns depending on node count)
  const cols = nodes.length <= 3 ? nodes.length : nodes.length <= 6 ? 3 : 4;
  const colW = 210;
  const rowH = 98;
  const padX = 28;
  const padY = 28;
  const rows = Math.max(1, Math.ceil(nodes.length / Math.max(1, cols)));
  const svgW = Math.max(460, cols * colW + padX * 2);
  const svgH = Math.max(150, rows * rowH + padY * 2);

  const posMap = useMemo(() => {
    const m = new Map<string, { x: number; y: number; w: number; h: number }>();
    nodes.forEach((n, idx) => {
      const c = idx % Math.max(1, cols);
      const r = Math.floor(idx / Math.max(1, cols));
      m.set(n.id, {
        x: padX + c * colW + 12,
        y: padY + r * rowH + 12,
        w: 176,
        h: 62,
      });
    });
    return m;
  }, [cols, nodes]);

  const groupStroke = (grp?: string) => {
    switch (grp) {
      case "frontend":
        return "#38BDF8";
      case "backend":
        return "#34D399";
      case "database":
        return "#F59E0B";
      case "bot":
        return "#60A5FA";
      case "worker":
        return "#F97316";
      default:
        return dark ? "#71717A" : "#94A3B8";
    }
  };

  if (nodes.length === 0) return null;

  return (
    <div className={`overflow-hidden rounded-2xl border ${surface}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-current/10 px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[13px] font-semibold">
            <Network className="h-4 w-4 shrink-0 text-sky-400" />
            <span className="truncate">{title}</span>
          </div>
          {subtitle && <p className={`mt-0.5 text-[11.5px] ${muted}`}>{subtitle}</p>}
        </div>
        <span className={`font-mono text-[10.5px] uppercase ${muted}`}>
          {nodes.length} nodes · {edges.length} links
        </span>
      </div>

      <div className="overflow-x-auto p-3">
        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="w-full min-w-[420px] h-auto select-none"
          role="img"
          aria-label={title}
        >
          <defs>
            <marker
              id="gyra-arrow"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill={dark ? "#71717A" : "#64748B"} />
            </marker>
          </defs>

          {edges.map((edge, idx) => {
            const a = posMap.get(edge.from);
            const b = posMap.get(edge.to);
            if (!a || !b) return null;
            const x1 = a.x + a.w / 2;
            const y1 = a.y + a.h / 2;
            const x2 = b.x + b.w / 2;
            const y2 = b.y + b.h / 2;
            const mx = (x1 + x2) / 2;
            const my = (y1 + y2) / 2;
            const active = selectedNodeId === edge.from || selectedNodeId === edge.to;
            return (
              <g key={`edge-${idx}`}>
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={active ? "#38BDF8" : dark ? "rgba(255,255,255,0.22)" : "rgba(0,0,0,0.24)"}
                  strokeWidth={active ? 2 : 1.4}
                  markerEnd="url(#gyra-arrow)"
                />
                {edge.label && (
                  <g transform={`translate(${mx}, ${my})`}>
                    <rect
                      x={-Math.min(54, edge.label.length * 3.4 + 8)}
                      y={-9}
                      width={Math.min(108, edge.label.length * 6.8 + 16)}
                      height={17}
                      rx={5}
                      fill={dark ? "#0B0C10" : "#F8FAFC"}
                      stroke={dark ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.12)"}
                    />
                    <text
                      textAnchor="middle"
                      y={3}
                      fill={dark ? "#A1A6B2" : "#475569"}
                      fontSize="9.5"
                      fontFamily="ui-monospace, monospace"
                    >
                      {edge.label.slice(0, 16)}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {nodes.map((node) => {
            const pos = posMap.get(node.id);
            if (!pos) return null;
            const isSel = selectedNodeId === node.id;
            const accent = groupStroke(node.group);
            return (
              <g
                key={node.id}
                transform={`translate(${pos.x}, ${pos.y})`}
                onClick={() => setSelectedNodeId((prev) => (prev === node.id ? null : node.id))}
                className="cursor-pointer"
              >
                <rect
                  width={pos.w}
                  height={pos.h}
                  rx={12}
                  fill={dark ? "#15171F" : "#FFFFFF"}
                  stroke={isSel ? "#38BDF8" : accent}
                  strokeWidth={isSel ? 2 : 1.25}
                />
                <circle cx={14} cy={21} r={3.5} fill={accent} />
                <text
                  x={24}
                  y={25}
                  fill={dark ? "#F4F4F6" : "#0F172A"}
                  fontSize="11.5"
                  fontWeight="600"
                  fontFamily="system-ui, sans-serif"
                >
                  {node.label.slice(0, 20)}
                </text>
                {node.sublabel && (
                  <text
                    x={14}
                    y={44}
                    fill={dark ? "#8E939F" : "#64748B"}
                    fontSize="10"
                    fontFamily="ui-monospace, monospace"
                  >
                    {node.sublabel.slice(0, 24)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

function DynamicApiReferenceCard({
  block,
  dark,
  projectSlug = "gyra-starter",
}: {
  block: Record<string, unknown>;
  dark: boolean;
  projectSlug?: string;
}) {
  const title = String(block.title ?? "API Endpoints");
  const targetSlug =
    typeof block.projectSlug === "string" && block.projectSlug.trim()
      ? block.projectSlug.trim()
      : projectSlug;
  const endpoints = Array.isArray(block.endpoints)
    ? (block.endpoints as Array<{
        method: string;
        path: string;
        summary: string;
        authRequired?: boolean;
        sampleBody?: string;
      }>)
    : [];

  const [testingKey, setTestingKey] = useState<string | null>(null);
  const [responses, setResponses] = useState<
    Record<string, { status: number; body: string; ms: number }>
  >({});

  const surface = dark
    ? "bg-[#111216] border-white/[0.09] text-[#F4F4F6]"
    : "bg-white border-black/[0.09] text-[#0C0E12]";
  const muted = dark ? "text-[#9A9FA9]" : "text-[#4D5462]";

  const runLiveTest = async (ep: (typeof endpoints)[number], idx: number) => {
    const key = `${ep.method}-${ep.path}-${idx}`;
    setTestingKey(key);
    const t0 = Date.now();
    try {
      const cleanPath = ep.path.startsWith("/") ? ep.path : `/${ep.path}`;
      const proxyUrl = `/api/coding/preview-proxy/${encodeURIComponent(targetSlug)}${cleanPath}`;
      const init: RequestInit = {
        method: ep.method,
        headers: ep.sampleBody ? { "Content-Type": "application/json" } : undefined,
        body:
          ep.method !== "GET" && ep.method !== "DELETE" && ep.sampleBody
            ? ep.sampleBody
            : undefined,
      };
      const res = await fetch(proxyUrl, init);
      const txt = await res.text();
      setResponses((prev) => ({
        ...prev,
        [key]: {
          status: res.status,
          body: txt.slice(0, 600),
          ms: Date.now() - t0,
        },
      }));
    } catch (err) {
      setResponses((prev) => ({
        ...prev,
        [key]: {
          status: 0,
          body: err instanceof Error ? err.message : "Request failed",
          ms: Date.now() - t0,
        },
      }));
    } finally {
      setTestingKey(null);
    }
  };

  const methodBadge = (m: string) => {
    switch (m.toUpperCase()) {
      case "POST":
        return "bg-emerald-500/15 text-emerald-300";
      case "PUT":
      case "PATCH":
        return "bg-amber-500/15 text-amber-300";
      case "DELETE":
        return "bg-rose-500/15 text-rose-300";
      default:
        return "bg-sky-500/15 text-sky-300";
    }
  };

  return (
    <div className={`overflow-hidden rounded-2xl border ${surface}`}>
      <div className="flex items-center justify-between gap-2 border-b border-current/10 px-4 py-3">
        <div className="flex items-center gap-2 text-[13px] font-semibold">
          <Send className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>{title}</span>
        </div>
        <code className={`font-mono text-[10.5px] ${muted}`}>/workspace/{targetSlug}</code>
      </div>

      <div className="divide-y divide-current/10">
        {endpoints.map((ep, idx) => {
          const key = `${ep.method}-${ep.path}-${idx}`;
          const resp = responses[key];
          return (
            <div key={key} className="p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[10.5px] font-semibold ${methodBadge(ep.method)}`}
                  >
                    {ep.method}
                  </span>
                  <code className="truncate font-mono text-[12px] font-medium">{ep.path}</code>
                </div>
                <button
                  type="button"
                  disabled={testingKey === key}
                  onClick={() => void runLiveTest(ep, idx)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                    dark
                      ? "border-white/[0.12] bg-white/[0.04] hover:bg-white/[0.09]"
                      : "border-zinc-200 bg-zinc-50 hover:bg-zinc-100"
                  }`}
                >
                  {testingKey === key ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Play className="h-3 w-3 text-emerald-400" />
                  )}
                  <span>Test Live</span>
                </button>
              </div>
              <p className={`text-[12px] ${muted}`}>{ep.summary}</p>
              {resp && (
                <pre
                  className={`overflow-x-auto rounded-xl border p-2.5 font-mono text-[11px] ${
                    dark
                      ? "border-white/[0.08] bg-[#0A0B0E] text-zinc-200"
                      : "border-zinc-200 bg-zinc-50 text-zinc-800"
                  }`}
                >
                  HTTP {resp.status} ({resp.ms}ms){"\n"}
                  {resp.body}
                </pre>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function DynamicEnvSetupCard({
  block,
  dark,
  projectSlug = "gyra-starter",
}: {
  block: Record<string, unknown>;
  dark: boolean;
  projectSlug?: string;
}) {
  const title = String(block.title ?? "Connect API Token");
  const subtitle = typeof block.subtitle === "string" ? block.subtitle : undefined;
  const keys = Array.isArray(block.keys)
    ? (block.keys as Array<{ key: string; label: string; placeholder?: string; required?: boolean }>)
    : [];

  const [values, setValues] = useState<Record<string, string>>({});
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const surface = dark
    ? "bg-[#111216] border-white/[0.09] text-[#F4F4F6]"
    : "bg-white border-black/[0.09] text-[#0C0E12]";
  const muted = dark ? "text-[#9A9FA9]" : "text-[#4D5462]";
  const inputSurface = dark
    ? "bg-[#09090C] border-white/[0.11] text-[#F4F4F6] placeholder:text-zinc-500"
    : "bg-zinc-50 border-black/[0.12] text-zinc-900 placeholder:text-zinc-400";

  const handleSave = async () => {
    const entries = keys
      .map((k) => ({ key: k.key.trim(), val: (values[k.key] || "").trim() }))
      .filter((e) => e.key && e.val);
    if (entries.length === 0) {
      setErrMsg("Enter at least one token value before saving.");
      return;
    }
    setSaving(true);
    setErrMsg(null);
    setSavedMsg(null);
    try {
      const headers = workspaceClientHeaders();
      for (const entry of entries) {
        const res = await fetch("/api/coding/devpack/env", {
          method: "POST",
          headers,
          body: JSON.stringify({
            action: "set",
            project: projectSlug,
            key: entry.key,
            value: entry.val,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
        if (!res.ok || !data.ok) {
          throw new Error(data.error || `Failed to save ${entry.key}`);
        }
      }
      await fetch("/api/coding/live/preview", {
        method: "POST",
        headers,
        body: JSON.stringify({ project: projectSlug, action: "restart" }),
      }).catch(() => null);
      setSavedMsg(`Saved ${entries.map((e) => e.key).join(", ")} to isolated workspace .env and reloaded server.`);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : "Failed to save secret.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={`overflow-hidden rounded-2xl border p-4 space-y-3 ${surface}`}>
      <div className="space-y-0.5">
        <div className="flex items-center gap-2 text-[13px] font-semibold">
          <KeyRound className="h-4 w-4 shrink-0 text-amber-400" />
          <span>{title}</span>
        </div>
        {subtitle && <p className={`text-[12px] leading-snug ${muted}`}>{subtitle}</p>}
      </div>

      <div className="space-y-2.5">
        {keys.map((item) => {
          const isVis = Boolean(revealed[item.key]);
          return (
            <div key={item.key} className="space-y-1">
              <label className="flex items-center justify-between text-[11.5px] font-medium">
                <span>{item.label}</span>
                <code className={`font-mono text-[10.5px] ${muted}`}>{item.key}</code>
              </label>
              <div className="relative flex items-center">
                <input
                  type={isVis ? "text" : "password"}
                  value={values[item.key] || ""}
                  onChange={(e) =>
                    setValues((prev) => ({ ...prev, [item.key]: e.target.value }))
                  }
                  placeholder={item.placeholder || `Paste ${item.key}…`}
                  className={`w-full rounded-xl border px-3 py-2 pr-9 font-mono text-[12px] outline-none focus:border-sky-500/60 ${inputSurface}`}
                />
                <button
                  type="button"
                  onClick={() =>
                    setRevealed((prev) => ({ ...prev, [item.key]: !isVis }))
                  }
                  aria-label={isVis ? "Hide token" : "Show token"}
                  className={`absolute right-2.5 cursor-pointer ${muted} hover:text-current`}
                >
                  {isVis ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {errMsg && <p className="text-[11.5px] text-rose-400">{errMsg}</p>}
      {savedMsg && <p className="text-[11.5px] text-emerald-400">{savedMsg}</p>}

      <div className="flex items-center justify-between gap-2 pt-0.5">
        <span className={`text-[11px] ${muted}`}>Stored in isolated workspace .env (mode 0600)</span>
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] px-3.5 py-1.5 text-[12px] font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer transition-colors"
        >
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
          <span>Save &amp; Connect</span>
        </button>
      </div>
    </div>
  );
}

function DynamicChartCard({
  block,
  dark,
}: {
  block: Record<string, unknown>;
  dark: boolean;
}) {
  const title = String(block.title ?? "Metrics Analysis");
  const subtitle = typeof block.subtitle === "string" ? block.subtitle : undefined;
  const initialType =
    block.chartType === "bar" || block.chartType === "line" ? block.chartType : "area";
  const [chartType, setChartType] = useState<"area" | "bar" | "line">(initialType);

  const xKey = String(block.xKey ?? "label");
  const series = Array.isArray(block.series)
    ? (block.series as Array<{ key: string; label: string; color?: string }>)
    : [];
  const data = Array.isArray(block.data)
    ? (block.data as Array<Record<string, string | number>>)
    : [];

  const surface = dark ? "bg-[#111216] border-white/[0.09] text-[#F4F4F6]" : "bg-white border-black/[0.09] text-[#0C0E12]";
  const muted = dark ? "text-[#9A9FA9]" : "text-[#4D5462]";
  const gridColor = dark ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.08)";
  const axisColor = dark ? "#8E939F" : "#52525B";

  if (data.length === 0 || series.length === 0) {
    return (
      <div className={`rounded-2xl border p-4 text-[12.5px] ${surface}`}>
        <div className="font-semibold">{title}</div>
        <div className={`mt-1 ${muted}`}>No numeric data points supplied for chart rendering.</div>
      </div>
    );
  }

  return (
    <div className={`overflow-hidden rounded-2xl border ${surface}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-current/10 px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[13px] font-semibold">
            <BarChart3 className="h-4 w-4 shrink-0 text-sky-400" />
            <span className="truncate">{title}</span>
          </div>
          {subtitle && <p className={`mt-0.5 text-[11.5px] ${muted}`}>{subtitle}</p>}
        </div>

        <div
          className={`inline-flex items-center rounded-lg p-0.5 text-[11px] font-medium ${
            dark ? "bg-white/[0.07]" : "bg-black/[0.06]"
          }`}
        >
          {(["area", "bar", "line"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setChartType(mode)}
              className={`rounded-md px-2 py-0.5 capitalize cursor-pointer transition-colors ${
                chartType === mode
                  ? dark
                    ? "bg-[#252B39] text-white"
                    : "bg-white text-zinc-900 shadow-xs"
                  : muted
              }`}
            >
              {mode}
            </button>
          ))}
        </div>
      </div>

      <div className="px-3 pt-3 pb-2">
        <div className="mb-2 flex flex-wrap items-center gap-3 px-2 text-[11px]">
          {series.map((s, idx) => (
            <span key={s.key} className="inline-flex items-center gap-1.5 font-medium">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: s.color || CHART_PALETTE[idx % CHART_PALETTE.length] }}
              />
              <span>{s.label}</span>
            </span>
          ))}
        </div>

        <div className="h-56 w-full font-mono text-[11px] tabular-nums">
          <ResponsiveContainer width="100%" height="100%">
            {chartType === "bar" ? (
              <BarChart data={data} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                <XAxis dataKey={xKey} stroke={axisColor} fontSize={11} tickLine={false} />
                <YAxis stroke={axisColor} fontSize={11} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: dark ? "#0D0E12" : "#FFFFFF",
                    borderColor: dark ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.14)",
                    borderRadius: 10,
                    fontSize: 12,
                  }}
                />
                {series.map((s, idx) => (
                  <Bar
                    key={s.key}
                    dataKey={s.key}
                    name={s.label}
                    fill={s.color || CHART_PALETTE[idx % CHART_PALETTE.length]}
                    radius={[4, 4, 0, 0]}
                  />
                ))}
              </BarChart>
            ) : chartType === "line" ? (
              <LineChart data={data} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                <XAxis dataKey={xKey} stroke={axisColor} fontSize={11} tickLine={false} />
                <YAxis stroke={axisColor} fontSize={11} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: dark ? "#0D0E12" : "#FFFFFF",
                    borderColor: dark ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.14)",
                    borderRadius: 10,
                    fontSize: 12,
                  }}
                />
                {series.map((s, idx) => (
                  <Line
                    key={s.key}
                    type="monotone"
                    dataKey={s.key}
                    name={s.label}
                    stroke={s.color || CHART_PALETTE[idx % CHART_PALETTE.length]}
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                ))}
              </LineChart>
            ) : (
              <AreaChart data={data} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                <XAxis dataKey={xKey} stroke={axisColor} fontSize={11} tickLine={false} />
                <YAxis stroke={axisColor} fontSize={11} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: dark ? "#0D0E12" : "#FFFFFF",
                    borderColor: dark ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.14)",
                    borderRadius: 10,
                    fontSize: 12,
                  }}
                />
                {series.map((s, idx) => {
                  const color = s.color || CHART_PALETTE[idx % CHART_PALETTE.length];
                  return (
                    <Area
                      key={s.key}
                      type="monotone"
                      dataKey={s.key}
                      name={s.label}
                      stroke={color}
                      fill={color}
                      fillOpacity={0.18}
                      strokeWidth={2}
                    />
                  );
                })}
              </AreaChart>
            )}
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}

function DynamicDataTableCard({
  block,
  dark,
  knownFiles,
  projectSlug,
  onOpenFile,
  onOpenPreview,
}: {
  block: Record<string, unknown>;
  dark: boolean;
  knownFiles?: Set<string>;
  projectSlug?: string;
  onOpenFile?: (path: string) => void;
  onOpenPreview?: () => void;
}) {
  const title = String(block.title ?? "Structured Data");
  const subtitle = typeof block.subtitle === "string" ? block.subtitle : undefined;
  const columns = Array.isArray(block.columns)
    ? (block.columns as Array<{ key: string; label: string; numeric?: boolean }>)
    : [];
  const rows = Array.isArray(block.rows)
    ? (block.rows as Array<Record<string, unknown>>)
    : [];

  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortAsc, setSortAsc] = useState(true);

  const surface = dark ? "bg-[#111216] border-white/[0.09] text-[#F4F4F6]" : "bg-white border-black/[0.09] text-[#0C0E12]";
  const muted = dark ? "text-[#9A9FA9]" : "text-[#4D5462]";

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = !q
      ? rows
      : rows.filter((r) =>
          columns.some((c) => String(r[c.key] ?? "").toLowerCase().includes(q)),
        );
    if (!sortKey) return base;
    return [...base].sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      if (typeof av === "number" && typeof bv === "number") {
        return sortAsc ? av - bv : bv - av;
      }
      return sortAsc
        ? String(av ?? "").localeCompare(String(bv ?? ""))
        : String(bv ?? "").localeCompare(String(av ?? ""));
    });
  }, [columns, query, rows, sortAsc, sortKey]);

  const exportCsv = () => {
    const header = columns.map((c) => `"${c.label.replace(/"/g, '""')}"`).join(",");
    const bodyLines = filtered.map((r) =>
      columns
        .map((c) => `"${String(r[c.key] ?? "").replace(/"/g, '""')}"`)
        .join(","),
    );
    const csv = [header, ...bodyLines].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "data"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className={`overflow-hidden rounded-2xl border ${surface}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-current/10 px-4 py-3">
        <div>
          <div className="flex items-center gap-2 text-[13px] font-semibold">
            <Table2 className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>{title}</span>
          </div>
          {subtitle && <p className={`mt-0.5 text-[11.5px] ${muted}`}>{subtitle}</p>}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className={`pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 ${muted}`} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter rows…"
              className={`rounded-lg border py-1 pl-7 pr-2.5 text-[11.5px] outline-none ${
                dark
                  ? "border-white/[0.1] bg-white/[0.04] text-white placeholder:text-zinc-500"
                  : "border-black/[0.1] bg-zinc-50 text-zinc-900"
              }`}
            />
          </div>
          <button
            type="button"
            onClick={exportCsv}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11.5px] font-medium cursor-pointer ${
              dark ? "border-white/[0.12] hover:bg-white/[0.06]" : "border-black/[0.12] hover:bg-black/[0.04]"
            }`}
          >
            <Download className="h-3 w-3" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      <div className="table-scroll-wrapper rounded-none">
        <table className="w-full min-w-[440px] border-collapse text-left text-[12px]">
          <thead>
            <tr className={dark ? "border-b border-white/[0.08] bg-white/[0.03]" : "border-b border-black/[0.08] bg-zinc-50"}>
              {columns.map((col) => (
                <th
                  key={col.key}
                  className={`min-w-[110px] px-3.5 py-2 font-semibold ${col.numeric ? "text-right" : "text-left"}`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (sortKey === col.key) setSortAsc((v) => !v);
                      else {
                        setSortKey(col.key);
                        setSortAsc(true);
                      }
                    }}
                    className="inline-flex items-center gap-1 cursor-pointer hover:opacity-80"
                  >
                    <span>{col.label}</span>
                    <ArrowUpDown className="h-3 w-3 opacity-60" />
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody
            className={
              dark
                ? "divide-y divide-white/[0.06] [&>tr:nth-child(even)]:bg-white/[0.02]"
                : "divide-y divide-black/[0.06] [&>tr:nth-child(even)]:bg-zinc-50/70"
            }
          >
            {filtered.slice(0, 50).map((row, rIdx) => (
              <tr key={rIdx} className={dark ? "hover:bg-white/[0.035]" : "hover:bg-zinc-50"}>
                {columns.map((col) => {
                  const cellText = String(row[col.key] ?? "—");
                  return (
                    <td
                      key={col.key}
                      className={`min-w-[110px] px-3.5 py-2 break-words ${col.numeric ? "text-right font-mono tabular-nums" : ""}`}
                    >
                      {col.numeric ? (
                        cellText
                      ) : (
                        <SmartLinkifiedText
                          text={cellText}
                          dark={dark}
                          knownFiles={knownFiles}
                          projectSlug={projectSlug}
                          onOpenFile={onOpenFile}
                          onOpenPreview={onOpenPreview}
                        />
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function DynamicGenUiBlocks({
  blocks,
  dark,
  projectSlug,
  knownFiles,
  onOpenFile,
  onOpenPreview,
}: DynamicGenUiBlockProps) {
  if (!blocks || blocks.length === 0) return null;
  const surface = dark ? "bg-[#111216] border-white/[0.09] text-[#F4F4F6]" : "bg-white border-black/[0.09] text-[#0C0E12]";
  const muted = dark ? "text-[#9A9FA9]" : "text-[#4D5462]";

  return (
    <div className="space-y-3 w-full max-w-full min-w-0">
      {blocks.map((block, idx) => {
        const key = String(block.id ?? `genui-${idx}`);
        const kind = String(block.kind ?? "");

        if (kind === "chart") {
          return <DynamicChartCard key={key} block={block} dark={dark} />;
        }

        if (kind === "data_table") {
          return (
            <DynamicDataTableCard
              key={key}
              block={block}
              dark={dark}
              knownFiles={knownFiles}
              projectSlug={projectSlug}
              onOpenFile={onOpenFile}
              onOpenPreview={onOpenPreview}
            />
          );
        }

        if (kind === "comparison") {
          const cols = Array.isArray(block.columns) ? (block.columns as string[]) : [];
          const items = Array.isArray(block.items)
            ? (block.items as Array<{ criterion: string; values: string[]; winner?: string }>)
            : [];
          return (
            <div key={key} className={`w-full max-w-full overflow-hidden rounded-2xl border ${surface}`}>
              <div className="border-b border-current/10 px-4 py-2.5 text-[13px] font-semibold">
                {String(block.title ?? "Comparison")}
              </div>
              <div className="table-scroll-wrapper rounded-none">
                <table className="w-full min-w-[440px] text-left text-[12px]">
                  <thead>
                    <tr className={dark ? "border-b border-white/[0.08] bg-white/[0.03]" : "border-b border-black/[0.08] bg-zinc-50"}>
                      <th className="min-w-[120px] px-3.5 py-2 font-semibold">Criterion</th>
                      {cols.map((c) => (
                        <th key={c} className="min-w-[120px] px-3.5 py-2 font-semibold">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody
                    className={
                      dark
                        ? "divide-y divide-white/[0.06] [&>tr:nth-child(even)]:bg-white/[0.02]"
                        : "divide-y divide-black/[0.06] [&>tr:nth-child(even)]:bg-zinc-50/70"
                    }
                  >
                    {items.map((it, i) => (
                      <tr key={i}>
                        <td className="min-w-[120px] px-3.5 py-2 font-medium break-words">
                          <SmartLinkifiedText
                            text={it.criterion}
                            dark={dark}
                            knownFiles={knownFiles}
                            projectSlug={projectSlug}
                            onOpenFile={onOpenFile}
                            onOpenPreview={onOpenPreview}
                          />
                        </td>
                        {cols.map((c, ci) => (
                          <td key={c} className={`min-w-[120px] px-3.5 py-2 break-words ${muted}`}>
                            <SmartLinkifiedText
                              text={String(it.values[ci] ?? "—")}
                              dark={dark}
                              knownFiles={knownFiles}
                              projectSlug={projectSlug}
                              onOpenFile={onOpenFile}
                              onOpenPreview={onOpenPreview}
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          );
        }

        if (kind === "qa_report") {
          const checks = Array.isArray(block.checks)
            ? (block.checks as Array<{ label: string; status: "pass" | "fail" | "warn"; detail: string }>)
            : [];
          return (
            <div key={key} className={`rounded-2xl border p-3.5 space-y-2 ${surface}`}>
              <div className="flex items-center justify-between gap-2 text-[12.5px] font-semibold">
                <span className="inline-flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                  <span>{String(block.title ?? "Verification Report")}</span>
                </span>
                <span className="font-mono text-[11px] uppercase">{String(block.overallStatus ?? "passed")}</span>
              </div>
              <div className="space-y-1.5 text-[12px]">
                {checks.map((c, ci) => (
                  <div key={ci} className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5">
                      {c.status === "pass" ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                      ) : c.status === "fail" ? (
                        <XCircle className="h-3.5 w-3.5 text-rose-400 shrink-0" />
                      ) : (
                        <AlertTriangle className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                      )}
                      <span>{c.label}</span>
                    </span>
                    <span className={`font-mono text-[11px] ${muted}`}>{c.detail}</span>
                  </div>
                ))}
              </div>
            </div>
          );
        }

        if (kind === "artifact_bundle") {
          const fileItems = Array.isArray(block.files)
            ? (block.files as Array<{ path: string; role: string; lines?: number }>)
            : [];
          return (
            <div key={key} className={`rounded-2xl border p-3.5 space-y-2 ${surface}`}>
              <div className="text-[12.5px] font-semibold">{String(block.title ?? "Generated Files")}</div>
              {typeof block.summary === "string" && (
                <p className={`text-[12px] ${muted}`}>{block.summary}</p>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {fileItems.map((f) => (
                  <button
                    key={f.path}
                    type="button"
                    onClick={() => onOpenFile?.(f.path)}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-[12px] cursor-pointer transition-colors ${
                      dark
                        ? "border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.06]"
                        : "border-black/[0.08] bg-zinc-50 hover:bg-zinc-100"
                    }`}
                  >
                    <span className="inline-flex min-w-0 items-center gap-2">
                      <FileCode2 className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                      <span className="truncate font-mono text-[11.5px] font-medium">{f.path}</span>
                    </span>
                    <span className={`shrink-0 text-[10.5px] ${muted}`}>{f.role}</span>
                  </button>
                ))}
              </div>
            </div>
          );
        }

        if (kind === "env_setup") {
          return (
            <DynamicEnvSetupCard
              key={key}
              block={block}
              dark={dark}
              projectSlug={projectSlug}
            />
          );
        }

        if (kind === "diagram") {
          return <DynamicDiagramCard key={key} block={block} dark={dark} />;
        }

        if (kind === "api_reference") {
          return (
            <DynamicApiReferenceCard
              key={key}
              block={block}
              dark={dark}
              projectSlug={projectSlug}
            />
          );
        }

        return null;
      })}
    </div>
  );
}

export function LiveApprovalGateCard({
  approval,
  dark,
  onResolve,
}: {
  approval: {
    id: string;
    kind: string;
    title: string;
    detail: string;
    command: string | null;
    paths: string[];
    status: "pending" | "approved" | "denied" | "expired";
  };
  dark: boolean;
  onResolve: (id: string, approved: boolean) => Promise<void>;
}) {
  const [submitting, setSubmitting] = useState(false);
  const surface = dark ? "bg-[#161310] border-amber-500/35 text-[#F4F4F6]" : "bg-amber-50/70 border-amber-400 text-[#0C0E12]";
  const muted = dark ? "text-[#A1A6B2]" : "text-[#4D5462]";

  const handleDecision = async (approved: boolean) => {
    setSubmitting(true);
    try {
      await onResolve(approval.id, approved);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={`rounded-2xl border p-3.5 space-y-2.5 ${surface}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 text-[12.5px] font-semibold">
          <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400" />
          <span>{approval.title}</span>
        </div>
        <span className="rounded-md bg-amber-500/15 px-2 py-0.5 font-mono text-[10.5px] font-semibold uppercase text-amber-400">
          {approval.status}
        </span>
      </div>

      {approval.detail && <p className={`text-[12px] leading-snug ${muted}`}>{approval.detail}</p>}

      {approval.command && (
        <pre
          className={`overflow-x-auto rounded-xl border px-3 py-2 font-mono text-[11.5px] ${
            dark ? "border-white/[0.1] bg-[#09090B] text-amber-200" : "border-amber-300 bg-white text-zinc-900"
          }`}
        >
          $ {approval.command}
        </pre>
      )}

      {approval.status === "pending" ? (
        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleDecision(false)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12px] font-semibold cursor-pointer ${
              dark
                ? "border-white/[0.14] bg-white/[0.04] hover:bg-white/[0.09]"
                : "border-zinc-300 bg-white hover:bg-zinc-100"
            }`}
          >
            <XCircle className="h-3.5 w-3.5 text-rose-400" />
            <span>Reject</span>
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleDecision(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-1.5 text-[12px] font-semibold text-zinc-950 hover:bg-amber-400 cursor-pointer"
          >
            {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            <span>Approve &amp; Run</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
