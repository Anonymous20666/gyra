"use client";

import { useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BarChart3 } from "lucide-react";
import type { LiveChartBlock } from "@/src/lib/demoTypes";

type MetricKey = "mrr" | "churn" | "nrr";

const METRIC_META: Record<
  MetricKey,
  { label: string; color: string; unit: string; format: (v: number) => string }
> = {
  mrr: {
    label: "MRR",
    color: "#38BDF8",
    unit: "USD",
    format: (v) => `$${(v / 1000).toFixed(0)}k`,
  },
  churn: {
    label: "Churn",
    color: "#F43F5E",
    unit: "%",
    format: (v) => `${v.toFixed(1)}%`,
  },
  nrr: {
    label: "NRR",
    color: "#10B981",
    unit: "%",
    format: (v) => `${v}%`,
  },
};

export function LiveChartCard({ block }: { block: LiveChartBlock }) {
  const [metric, setMetric] = useState<MetricKey>("mrr");
  const [chartType, setChartType] = useState<"area" | "bar">("area");

  const meta = METRIC_META[metric];
  const latest = block.data[block.data.length - 1];
  const latestVal = latest ? latest[metric] : 0;

  return (
    <div className="rounded-lg border border-white/10 bg-[#111113] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 px-3.5 py-2.5">
        <div>
          <div className="flex items-center gap-2">
            <BarChart3 className="h-3.5 w-3.5 text-sky-400" />
            <h4 className="text-[12.5px] font-semibold text-zinc-100">{block.title}</h4>
          </div>
          <p className="text-[11px] text-zinc-500 mt-0.5">{block.subtitle}</p>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="flex rounded border border-white/8 bg-[#09090B] p-0.5">
            {(["mrr", "churn", "nrr"] as MetricKey[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setMetric(key)}
                className={`rounded px-2 py-0.5 font-mono text-[10px] font-medium transition-colors ${
                  metric === key
                    ? "bg-white/12 text-white"
                    : "text-zinc-500 hover:text-zinc-300"
                }`}
              >
                {METRIC_META[key].label}
              </button>
            ))}
          </div>
          <div className="flex rounded border border-white/8 bg-[#09090B] p-0.5">
            {(["area", "bar"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setChartType(t)}
                className={`rounded px-1.5 py-0.5 font-mono text-[10px] capitalize transition-colors ${
                  chartType === t
                    ? "bg-white/12 text-white"
                    : "text-zinc-500 hover:text-zinc-300"
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Headline readout */}
      <div className="flex items-baseline justify-between px-3.5 pt-2.5 pb-1">
        <span className="font-mono text-[20px] font-semibold text-zinc-100 tabular-nums">
          {metric === "mrr"
            ? `$${latestVal.toLocaleString()}`
            : metric === "churn"
              ? `${latestVal.toFixed(2)}%`
              : `${latestVal}%`}
        </span>
        <span className="font-mono text-[10.5px] text-zinc-500">
          Latest period ({latest?.month ?? "—"})
        </span>
      </div>

      {/* Chart */}
      <div className="h-[185px] w-full px-2 pb-2.5">
        <ResponsiveContainer width="100%" height="100%">
          {chartType === "area" ? (
            <AreaChart data={block.data} margin={{ top: 8, right: 10, left: -12, bottom: 0 }}>
              <defs>
                <linearGradient id={`grad-${block.id}-${metric}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={meta.color} stopOpacity={0.28} />
                  <stop offset="95%" stopColor={meta.color} stopOpacity={0.01} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
              <XAxis
                dataKey="month"
                tick={{ fill: "#71717A", fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tickFormatter={meta.format}
                tick={{ fill: "#71717A", fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#09090B",
                  borderColor: "rgba(255,255,255,0.12)",
                  borderRadius: 6,
                  fontSize: 11,
                  fontFamily: "var(--font-gyra-mono), monospace",
                }}
                labelStyle={{ color: "#E4E4E7" }}
                formatter={(value) => [
                  metric === "mrr"
                    ? `$${Number(value).toLocaleString()}`
                    : `${Number(value)}%`,
                  meta.label,
                ]}
              />
              <Area
                type="monotone"
                dataKey={metric}
                stroke={meta.color}
                strokeWidth={2}
                fill={`url(#grad-${block.id}-${metric})`}
              />
            </AreaChart>
          ) : (
            <BarChart data={block.data} margin={{ top: 8, right: 10, left: -12, bottom: 0 }}>
              <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
              <XAxis
                dataKey="month"
                tick={{ fill: "#71717A", fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tickFormatter={meta.format}
                tick={{ fill: "#71717A", fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#09090B",
                  borderColor: "rgba(255,255,255,0.12)",
                  borderRadius: 6,
                  fontSize: 11,
                  fontFamily: "var(--font-gyra-mono), monospace",
                }}
                labelStyle={{ color: "#E4E4E7" }}
                formatter={(value) => [
                  metric === "mrr"
                    ? `$${Number(value).toLocaleString()}`
                    : `${Number(value)}%`,
                  meta.label,
                ]}
              />
              <Bar dataKey={metric} fill={meta.color} radius={[3, 3, 0, 0]} />
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
}
