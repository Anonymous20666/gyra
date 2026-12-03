"use client";

import { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Crosshair,
  Globe,
  Monitor,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Tablet,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { CanvasElementStyle, ViewportMode, WorkspaceSnapshot } from "@/src/lib/demoTypes";
import { useCodingStore } from "@/src/lib/workspaceStore";
import { InteractivePricingCalculator } from "./ArenaDualPane";
import { SandpackLivePreview } from "./SandpackLivePreview";

/* ============================================================
   Demo 1 Live Interactive SaaS Revenue & Churn Dashboard
   ============================================================ */
const SAAS_DATA = {
  All: [
    { m: "Jul", mrr: 142000, churn: 2.1 },
    { m: "Aug", mrr: 158400, churn: 1.9 },
    { m: "Sep", mrr: 171900, churn: 1.8 },
    { m: "Oct", mrr: 189500, churn: 1.5 },
    { m: "Nov", mrr: 204200, churn: 1.4 },
    { m: "Dec", mrr: 228600, churn: 1.2 },
  ],
  Enterprise: [
    { m: "Jul", mrr: 84000, churn: 0.9 },
    { m: "Aug", mrr: 94200, churn: 0.8 },
    { m: "Sep", mrr: 103100, churn: 0.8 },
    { m: "Oct", mrr: 116800, churn: 0.7 },
    { m: "Nov", mrr: 127400, churn: 0.6 },
    { m: "Dec", mrr: 144000, churn: 0.5 },
  ],
  "Mid-Market": [
    { m: "Jul", mrr: 41000, churn: 2.6 },
    { m: "Aug", mrr: 45200, churn: 2.4 },
    { m: "Sep", mrr: 48800, churn: 2.1 },
    { m: "Oct", mrr: 51700, churn: 1.9 },
    { m: "Nov", mrr: 54800, churn: 1.8 },
    { m: "Dec", mrr: 61200, churn: 1.6 },
  ],
};

function SaasDashboardPreview({ stage }: { stage: number }) {
  const [segment, setSegment] = useState<"All" | "Enterprise" | "Mid-Market">("All");
  const [metric, setMetric] = useState<"mrr" | "churn">("mrr");
  const [accounts, setAccounts] = useState([
    { name: "Linear Systems", segment: "Enterprise", mrr: 18400, status: "Expanded" },
    { name: "Northstar Cloud", segment: "Enterprise", mrr: 14200, status: "Active" },
    { name: "Helios Labs", segment: "Mid-Market", mrr: 6800, status: "Active" },
    { name: "Kestrel Dev", segment: "Mid-Market", mrr: 4900, status: "At Risk" },
  ]);

  const series = SAAS_DATA[segment];
  const latest = series[series.length - 1];
  const first = series[0];
  const growthPct = (((latest.mrr - first.mrr) / first.mrr) * 100).toFixed(1);

  const visibleAccounts = useMemo(
    () =>
      segment === "All"
        ? accounts
        : accounts.filter((a) => a.segment === segment),
    [accounts, segment],
  );

  if (stage < 1) {
    return (
      <div className="grid h-full place-items-center p-8 text-center">
        <div className="max-w-xs space-y-2">
          <div className="mx-auto h-8 w-8 rounded-lg border border-white/10 bg-[#111113] grid place-items-center">
            <RefreshCw className="h-4 w-4 text-sky-400 animate-spin" />
          </div>
          <p className="text-[13px] font-medium text-zinc-200">
            Waiting for Plan Approval
          </p>
          <p className="text-[11.5px] text-zinc-500">
            Review or edit the build plan in chat, then click Approve &amp; Build to compile the SaaS Dashboard.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto bg-[#0A0A0C] p-4 sm:p-5 space-y-4 gyra-scroll">
      {/* App Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 pb-3">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-wider text-sky-400">
            RevOps Telemetry · Live Build
          </div>
          <h3 className="text-[15px] font-semibold text-zinc-100">
            SaaS Revenue &amp; Churn Command
          </h3>
        </div>

        <div className="flex items-center gap-1 rounded-md border border-white/10 bg-[#111113] p-0.5">
          {(["All", "Enterprise", "Mid-Market"] as const).map((seg) => (
            <button
              key={seg}
              type="button"
              onClick={() => setSegment(seg)}
              className={`rounded px-2.5 py-1 font-mono text-[10.5px] transition-colors cursor-pointer ${
                segment === seg
                  ? "bg-white/12 text-white"
                  : "text-zinc-500 hover:text-zinc-300"
              }`}
            >
              {seg}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-lg border border-white/8 bg-[#111113] p-3">
          <div className="text-[10.5px] text-zinc-500">Monthly Recurring</div>
          <div className="mt-1 font-mono text-[17px] font-semibold text-zinc-100 tabular-nums">
            ${(latest.mrr / 1000).toFixed(1)}k
          </div>
          <div className="mt-1 inline-flex items-center gap-1 font-mono text-[10px] text-emerald-400 tabular-nums">
            <TrendingUp className="h-3 w-3" /> +{growthPct}% 6M
          </div>
        </div>

        <div className="rounded-lg border border-white/8 bg-[#111113] p-3">
          <div className="text-[10.5px] text-zinc-500">Annual Run Rate</div>
          <div className="mt-1 font-mono text-[17px] font-semibold text-zinc-100 tabular-nums">
            ${((latest.mrr * 12) / 1_000_000).toFixed(2)}M
          </div>
          <div className="mt-1 font-mono text-[10px] text-zinc-400">Net new +$24.4k</div>
        </div>

        <div className="rounded-lg border border-white/8 bg-[#111113] p-3">
          <div className="text-[10.5px] text-zinc-500">Logo Churn</div>
          <div className="mt-1 font-mono text-[17px] font-semibold text-zinc-100 tabular-nums">
            {latest.churn.toFixed(1)}%
          </div>
          <div className="mt-1 inline-flex items-center gap-1 font-mono text-[10px] text-emerald-400 tabular-nums">
            <TrendingDown className="h-3 w-3" /> −0.9pp QoQ
          </div>
        </div>

        <div className="rounded-lg border border-white/8 bg-[#111113] p-3">
          <div className="text-[10.5px] text-zinc-500">Net Dollar Ret.</div>
          <div className="mt-1 font-mono text-[17px] font-semibold text-zinc-100 tabular-nums">
            {segment === "Enterprise" ? "128%" : segment === "Mid-Market" ? "112%" : "121%"}
          </div>
          <div className="mt-1 font-mono text-[10px] text-sky-400">Top quartile</div>
        </div>
      </div>

      {/* Interactive Chart */}
      <div className="rounded-lg border border-white/8 bg-[#111113] p-3.5">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[12px] font-medium text-zinc-200">
            {metric === "mrr" ? "MRR Trajectory (USD)" : "Monthly Logo Churn (%)"}
          </span>
          <div className="flex rounded border border-white/8 bg-[#09090B] p-0.5 font-mono text-[10px]">
            <button
              type="button"
              onClick={() => setMetric("mrr")}
              className={`rounded px-2 py-0.5 cursor-pointer ${
                metric === "mrr" ? "bg-sky-500/20 text-sky-200" : "text-zinc-500"
              }`}
            >
              MRR
            </button>
            <button
              type="button"
              onClick={() => setMetric("churn")}
              className={`rounded px-2 py-0.5 cursor-pointer ${
                metric === "churn" ? "bg-rose-500/20 text-rose-200" : "text-zinc-500"
              }`}
            >
              Churn
            </button>
          </div>
        </div>

        <div className="h-[175px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={series} margin={{ top: 6, right: 8, left: -12, bottom: 0 }}>
              <defs>
                <linearGradient id="saasGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="5%"
                    stopColor={metric === "mrr" ? "#38BDF8" : "#F43F5E"}
                    stopOpacity={0.28}
                  />
                  <stop
                    offset="95%"
                    stopColor={metric === "mrr" ? "#38BDF8" : "#F43F5E"}
                    stopOpacity={0.01}
                  />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
              <XAxis dataKey="m" tick={{ fill: "#71717A", fontSize: 10 }} axisLine={false} tickLine={false} />
              <YAxis
                tickFormatter={(v) => (metric === "mrr" ? `$${v / 1000}k` : `${v}%`)}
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
                }}
                labelStyle={{ color: "#E4E4E7" }}
              />
              <Area
                type="monotone"
                dataKey={metric}
                stroke={metric === "mrr" ? "#38BDF8" : "#F43F5E"}
                strokeWidth={2}
                fill="url(#saasGrad)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Interactive Accounts Table */}
      <div className="rounded-lg border border-white/8 bg-[#111113] overflow-hidden">
        <div className="flex items-center justify-between border-b border-white/8 px-3.5 py-2">
          <span className="text-[12px] font-medium text-zinc-200">
            Account Health ({visibleAccounts.length})
          </span>
          <button
            type="button"
            onClick={() =>
              setAccounts((prev) =>
                prev.map((a) =>
                  a.status === "At Risk" ? { ...a, status: "Active", mrr: a.mrr + 1200 } : a,
                ),
              )
            }
            className="rounded border border-emerald-500/30 bg-emerald-500/12 px-2 py-0.5 font-mono text-[10px] text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
          >
            Trigger Save Playbook
          </button>
        </div>
        <div className="divide-y divide-white/[0.05]">
          {visibleAccounts.map((acct) => (
            <div
              key={acct.name}
              className="flex items-center justify-between px-3.5 py-2 text-[11.5px]"
            >
              <div>
                <div className="font-medium text-zinc-200">{acct.name}</div>
                <div className="font-mono text-[10px] text-zinc-500">{acct.segment}</div>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-mono text-zinc-200 tabular-nums">
                  ${acct.mrr.toLocaleString()}
                </span>
                <span
                  className={`rounded border px-1.5 py-0.5 font-mono text-[9.5px] ${
                    acct.status === "At Risk"
                      ? "border-rose-500/30 bg-rose-500/10 text-rose-300"
                      : acct.status === "Expanded"
                        ? "border-sky-500/30 bg-sky-500/10 text-sky-300"
                        : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                  }`}
                >
                  {acct.status}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ============================================================
   Demo 7: Visual Click-to-Edit Design Canvas (v0 / Lovable Style)
   ============================================================ */
type InspectTarget = "Navbar" | "HeroSection" | "PricingCard" | "PrimaryCTA";

const ELEMENT_TAGS: Record<InspectTarget, { tag: string; chips: string[] }> = {
  Navbar: {
    tag: "<Navbar />",
    chips: ["Tighten spacing", "Switch accent to emerald", "Add dark glassmorphism"],
  },
  HeroSection: {
    tag: "<HeroSection />",
    chips: ["Add dark glassmorphism", "Tighten spacing", "Sharper engineering headline"],
  },
  PricingCard: {
    tag: "<PricingCard />",
    chips: ["Add annual toggle", "Add dark glassmorphism", "Switch accent to emerald"],
  },
  PrimaryCTA: {
    tag: "<PrimaryCTA />",
    chips: ["Switch accent to emerald", "Change CTA to Start Free Sandbox", "Tighten spacing"],
  },
};

function DesignCanvasPreview({ style }: { style: CanvasElementStyle }) {
  const setCanvasState = useCodingStore((s) => s.setCanvasState);
  const updateFileContent = useCodingStore((s) => s.updateFileContent);
  const pushMessage = useCodingStore((s) => s.pushMessage);
  const captureFrame = useCodingStore((s) => s.captureFrame);

  const [inspectorOn, setInspectorOn] = useState(true);
  const [hovered, setHovered] = useState<{ target: InspectTarget; dims: string } | null>(null);
  const [selected, setSelected] = useState<InspectTarget | null>(null);
  const [promptInput, setPromptInput] = useState("");

  const containerRef = useRef<HTMLDivElement | null>(null);

  const measureHover = (target: InspectTarget, e: React.MouseEvent<HTMLElement>) => {
    if (!inspectorOn) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setHovered({
      target,
      dims: `${Math.round(rect.width)} × ${Math.round(rect.height)}px`,
    });
  };

  const applyMutation = (instruction: string, target: InspectTarget) => {
    const lower = instruction.toLowerCase();
    const next: CanvasElementStyle = { ...style };

    if (lower.includes("glass")) next.heroGlass = !next.heroGlass;
    if (lower.includes("annual")) next.annualBilling = !next.annualBilling;
    if (lower.includes("tight") || lower.includes("compact") || lower.includes("spacing")) {
      next.tightSpacing = !next.tightSpacing;
      next.navbarCompact = !next.navbarCompact;
    }
    if (lower.includes("emerald") || lower.includes("green")) {
      next.accentTone = next.accentTone === "emerald" ? "sky" : "emerald";
    }
    if (lower.includes("sandbox") || lower.includes("cta")) {
      next.ctaLabel =
        next.ctaLabel === "Start Free Sandbox" ? "Deploy Workspace" : "Start Free Sandbox";
    }
    if (lower.includes("headline") || lower.includes("sharper")) {
      next.headlineText = "Ship verified production code 6x faster.";
    }
    if (
      !lower.includes("glass") &&
      !lower.includes("annual") &&
      !lower.includes("tight") &&
      !lower.includes("spacing") &&
      !lower.includes("emerald") &&
      !lower.includes("green") &&
      !lower.includes("sandbox") &&
      !lower.includes("cta") &&
      !lower.includes("headline") &&
      !lower.includes("sharper")
    ) {
      next.headlineText = instruction.slice(0, 64);
    }

    setCanvasState(() => next);

    const updatedCode = `// Mutated via Visual Canvas Inspector on ${ELEMENT_TAGS[target].tag}
// Prompt: "${instruction}"
export const landingConfig = ${JSON.stringify(next, null, 2)};
`;
    updateFileContent("src/components/LandingPage.tsx", updatedCode, {
      modified: true,
      activeLine: 3,
    });

    pushMessage({
      id: `canvas-mut-${Date.now()}`,
      role: "assistant",
      timestamp: new Date().toTimeString().slice(0, 8),
      worked: {
        id: `canvas-wk-${Date.now()}`,
        durationSec: 1,
        isRunning: false,
        stepsCompleted: 1,
        stepsTotal: 1,
        subGroups: [
          {
            id: `canvas-sg-${Date.now()}`,
            summary: `Edited LandingPage.tsx (${ELEMENT_TAGS[target].tag})`,
            defaultExpanded: true,
            items: [
              {
                id: `canvas-fi-${Date.now()}`,
                kind: "file_edit",
                label: "LandingPage.tsx",
                filePath: "src/components/LandingPage.tsx",
                additions: 3,
                deletions: 1,
              },
            ],
          },
        ],
      },
      text: `Updated \`${ELEMENT_TAGS[target].tag}\` in \`LandingPage.tsx\` based on "${instruction}".`,
    });

    captureFrame(`Visual edit: ${ELEMENT_TAGS[target].tag}`);
    setPromptInput("");
    setSelected(null);
  };

  const accentBtn =
    style.accentTone === "emerald"
      ? "bg-emerald-500 text-zinc-950 hover:bg-emerald-400"
      : style.accentTone === "zinc"
        ? "bg-zinc-100 text-zinc-950 hover:bg-white"
        : "bg-sky-400 text-zinc-950 hover:bg-sky-300";

  const accentText =
    style.accentTone === "emerald" ? "text-emerald-400" : "text-sky-400";

  const outlineClass = (target: InspectTarget) => {
    if (!inspectorOn) return "border-transparent";
    if (selected === target)
      return "ring-2 ring-sky-400 border-sky-400/60";
    if (hovered?.target === target)
      return "ring-1 ring-sky-400/80 border-sky-400/40";
    return "border-transparent";
  };

  return (
    <div ref={containerRef} className="flex h-full flex-col bg-[#09090B]">
      {/* Inspector mode bar */}
      <div className="flex items-center justify-between border-b border-white/8 bg-[#111113] px-3.5 py-2">
        <button
          type="button"
          onClick={() => {
            setInspectorOn((v) => !v);
            setSelected(null);
            setHovered(null);
          }}
          className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[10.5px] font-medium transition-colors cursor-pointer ${
            inspectorOn
              ? "border-sky-400/60 bg-sky-500/18 text-sky-200"
              : "border-white/10 bg-[#09090B] text-zinc-400"
          }`}
        >
          <Crosshair className="h-3.5 w-3.5" />
          Select Element: {inspectorOn ? "ON" : "OFF"}
        </button>

        <span className="font-mono text-[10px] text-zinc-400">
          {hovered
            ? `${ELEMENT_TAGS[hovered.target].tag} · ${hovered.dims}`
            : "Hover & click any section to edit live"}
        </span>
      </div>

      {/* Rendered Landing Page */}
      <div
        className={`relative flex-1 overflow-y-auto bg-[#0A0A0D] gyra-scroll ${
          style.tightSpacing ? "p-3 space-y-3" : "p-5 space-y-5"
        }`}
      >
        {/* Navbar */}
        <div
          onMouseEnter={(e) => measureHover("Navbar", e)}
          onMouseLeave={() => setHovered(null)}
          onClick={(e) => {
            if (!inspectorOn) return;
            e.stopPropagation();
            setSelected("Navbar");
          }}
          className={`relative flex items-center justify-between rounded-lg border bg-[#111114] px-4 transition-all ${
            style.navbarCompact ? "py-2" : "py-3"
          } ${outlineClass("Navbar")} ${inspectorOn ? "cursor-crosshair" : ""}`}
        >
          {inspectorOn && (hovered?.target === "Navbar" || selected === "Navbar") && (
            <span className="pointer-events-none absolute -top-5 left-0 rounded bg-sky-500 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-zinc-950">
              &lt;Navbar /&gt; {hovered?.target === "Navbar" ? hovered.dims : ""}
            </span>
          )}
          <span className="font-mono text-[12px] font-bold tracking-tight text-zinc-100">
            VERGE.CLOUD
          </span>
          <div className="flex items-center gap-4 text-[11px] text-zinc-400">
            <span>Infra</span>
            <span>Security</span>
            <span>Pricing</span>
          </div>
        </div>

        {/* Hero Section */}
        <div
          onMouseEnter={(e) => measureHover("HeroSection", e)}
          onMouseLeave={() => setHovered(null)}
          onClick={(e) => {
            if (!inspectorOn) return;
            e.stopPropagation();
            setSelected("HeroSection");
          }}
          className={`relative rounded-xl border transition-all ${
            style.heroGlass
              ? "bg-white/[0.04] backdrop-blur-md border-white/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]"
              : "bg-[#111114] border-white/8"
          } ${style.tightSpacing ? "p-4" : "p-6"} ${outlineClass("HeroSection")} ${
            inspectorOn ? "cursor-crosshair" : ""
          }`}
        >
          {inspectorOn &&
            (hovered?.target === "HeroSection" || selected === "HeroSection") && (
              <span className="pointer-events-none absolute -top-5 left-0 rounded bg-sky-500 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-zinc-950">
                &lt;HeroSection /&gt; {hovered?.target === "HeroSection" ? hovered.dims : ""}
              </span>
            )}

          <div className={`font-mono text-[10px] uppercase tracking-widest ${accentText}`}>
            Zero-Config Edge Compute
          </div>
          <h2 className="mt-1.5 text-[22px] font-semibold tracking-tight text-zinc-50 leading-tight">
            {style.headlineText}
          </h2>
          <p className="mt-2 max-w-md text-[12.5px] leading-relaxed text-zinc-400">
            Deterministic micro-VMs with sub-40ms cold starts, Postgres branching, and instant rollback snapshots.
          </p>

          <div className="mt-4 flex items-center gap-2.5">
            <button
              type="button"
              onMouseEnter={(e) => {
                e.stopPropagation();
                measureHover("PrimaryCTA", e);
              }}
              onClick={(e) => {
                if (inspectorOn) {
                  e.stopPropagation();
                  setSelected("PrimaryCTA");
                }
              }}
              className={`relative rounded-md px-4 py-2 text-[12px] font-semibold transition-colors cursor-pointer ${accentBtn} ${outlineClass("PrimaryCTA")}`}
            >
              {style.ctaLabel}
            </button>
            <span className="font-mono text-[11px] text-zinc-500">
              No credit card required
            </span>
          </div>
        </div>

        {/* Pricing Card */}
        <div
          onMouseEnter={(e) => measureHover("PricingCard", e)}
          onMouseLeave={() => setHovered(null)}
          onClick={(e) => {
            if (!inspectorOn) return;
            e.stopPropagation();
            setSelected("PricingCard");
          }}
          className={`relative rounded-xl border transition-all ${
            style.heroGlass
              ? "bg-white/[0.04] backdrop-blur-md border-white/15"
              : "bg-[#111114] border-white/8"
          } ${style.tightSpacing ? "p-4" : "p-5"} ${outlineClass("PricingCard")} ${
            inspectorOn ? "cursor-crosshair" : ""
          }`}
        >
          {inspectorOn &&
            (hovered?.target === "PricingCard" || selected === "PricingCard") && (
              <span className="pointer-events-none absolute -top-5 left-0 rounded bg-sky-500 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-zinc-950">
                &lt;PricingCard /&gt; {hovered?.target === "PricingCard" ? hovered.dims : ""}
              </span>
            )}

          <div className="flex items-center justify-between">
            <div>
              <div className="text-[13px] font-semibold text-zinc-100">Pro Team Plan</div>
              <div className="text-[11px] text-zinc-500">
                Unlimited sandboxes &amp; preview branches
              </div>
            </div>
            {style.annualBilling && (
              <span className="rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[10px] text-emerald-300">
                Annual Billing · Save 20%
              </span>
            )}
          </div>

          <div className="mt-3 flex items-baseline gap-1.5">
            <span className="font-mono text-[26px] font-bold text-zinc-50 tabular-nums">
              ${style.annualBilling ? "39" : "49"}
            </span>
            <span className="font-mono text-[11px] text-zinc-500">/ seat / month</span>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-1.5 text-[11px] text-zinc-300">
            <div className="flex items-center gap-1.5">
              <Check className={`h-3.5 w-3.5 ${accentText}`} /> 64GB RAM Ephemeral VMs
            </div>
            <div className="flex items-center gap-1.5">
              <Check className={`h-3.5 w-3.5 ${accentText}`} /> SOC2 + SAML SSO
            </div>
          </div>
        </div>

        {/* Floating Inline Prompt Popover */}
        {selected && (
          <div className="sticky bottom-3 z-30 mx-auto max-w-md rounded-xl border border-sky-400/50 bg-[#111115]/98 p-3 shadow-[0_24px_64px_rgba(0,0,0,0.9)]">
            <div className="flex items-center justify-between pb-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-semibold text-sky-300">
                <Sparkles className="h-3 w-3" />
                Editing {ELEMENT_TAGS[selected].tag}
              </span>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="font-mono text-[10px] text-zinc-500 hover:text-zinc-200 cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5 pb-2.5">
              {ELEMENT_TAGS[selected].chips.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => applyMutation(chip, selected)}
                  className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-1 text-[10.5px] text-zinc-200 hover:border-sky-400/50 hover:bg-sky-500/15 transition-colors cursor-pointer"
                >
                  {chip}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!promptInput.trim()) return;
                applyMutation(promptInput.trim(), selected);
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                placeholder={`Describe edit for ${ELEMENT_TAGS[selected].tag}...`}
                autoFocus
                className="flex-1 rounded-md border border-white/10 bg-[#09090B] px-2.5 py-1.5 text-[11.5px] text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-sky-400/60"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-md bg-sky-400 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-950 hover:bg-sky-300 cursor-pointer"
              >
                <Send className="h-3 w-3" />
                Apply
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}

/* ============================================================
   Demo 8: Time-Travel Checkpoint Preview
   ============================================================ */
function CheckpointAppPreview({ stage }: { stage: number }) {
  if (stage === 3) {
    return (
      <div className="grid h-full place-items-center bg-[#140B0D] p-6">
        <div className="max-w-md rounded-xl border border-rose-500/40 bg-[#1A0E11] p-5 space-y-3">
          <div className="flex items-center gap-2 text-rose-300 font-semibold text-[14px]">
            <AlertTriangle className="h-4 w-4 text-rose-400" />
            CP-3 Runtime Crash — Broken Auth Refactor
          </div>
          <p className="font-mono text-[11px] text-rose-200/80 leading-relaxed">
            ReferenceError: verifySessionToken is not defined at AuthGuard (src/auth/guard.ts:19:12).
            Use the Checkpoint Pills or Replay Scrubber to roll back to CP-2 or jump ahead to CP-4 Hotfix.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto bg-[#0A0A0D] p-5 space-y-4">
      <div className="flex items-center justify-between border-b border-white/8 pb-3">
        <div>
          <span className="font-mono text-[10px] uppercase tracking-wider text-sky-400">
            Snapshot State · CP-{Math.max(1, stage)}
          </span>
          <h3 className="text-[15px] font-semibold text-zinc-100">
            {stage <= 1
              ? "Starter Scaffold"
              : stage === 2
                ? "Auth Middleware Enabled"
                : stage === 4
                  ? "Hotfix Applied — Session Guard Stable"
                  : "Production Polish & Audit Stream"}
          </h3>
        </div>
        <span className="rounded border border-emerald-500/30 bg-emerald-500/12 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
          Healthy
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-lg border border-white/8 bg-[#111113] p-3.5 space-y-1.5">
          <div className="text-[11px] text-zinc-500">Auth Status</div>
          <div className="font-mono text-[12.5px] text-zinc-100">
            {stage >= 2 ? "JWT + Refresh Rotation Active" : "Unauthenticated Scaffold"}
          </div>
        </div>
        <div className="rounded-lg border border-white/8 bg-[#111113] p-3.5 space-y-1.5">
          <div className="text-[11px] text-zinc-500">Database Schema Version</div>
          <div className="font-mono text-[12.5px] text-emerald-300">
            pg_mig_00{Math.max(1, stage)}
          </div>
        </div>
      </div>

      {stage >= 5 && (
        <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/[0.06] p-3.5 text-[12px] text-emerald-200 flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-400" />
          All 14 auth + billing integration tests passing with zero layout shift.
        </div>
      )}
    </div>
  );
}

/* ============================================================
   Demo 10: Live Production Deployment Preview
   ============================================================ */
function McpDeployPreview({ meta, stage }: { meta: Record<string, unknown>; stage: number }) {
  const [pingLatency, setPingLatency] = useState<number>(34);
  const [webhookTested, setWebhookTested] = useState(false);

  const env = String(meta.environment ?? "production");
  const region = String(meta.region ?? "iad1");
  const url = String(meta.url ?? "https://billing-fix-lin402.gyra.app");

  return (
    <div className="h-full overflow-y-auto bg-[#0A0A0C] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 pb-3">
        <div>
          <div className="flex items-center gap-1.5 font-mono text-[10px] text-emerald-400">
            <Globe className="h-3 w-3" />
            {stage >= 2 ? `LIVE · ${env.toUpperCase()} (${region})` : "PREPARING DEPLOYMENT"}
          </div>
          <h3 className="text-[15px] font-semibold text-zinc-100 mt-0.5">
            LIN-402 Stripe Webhook Recovery Service
          </h3>
        </div>
        <span className="font-mono text-[11px] text-sky-300">{url}</span>
      </div>

      <div className="grid grid-cols-3 gap-2.5 font-mono">
        <div className="rounded-lg border border-white/8 bg-[#111113] p-3">
          <div className="text-[10px] text-zinc-500">Edge P95</div>
          <div className="mt-1 text-[16px] font-semibold text-emerald-300 tabular-nums">
            {pingLatency}ms
          </div>
        </div>
        <div className="rounded-lg border border-white/8 bg-[#111113] p-3">
          <div className="text-[10px] text-zinc-500">Neon Pool</div>
          <div className="mt-1 text-[16px] font-semibold text-zinc-100 tabular-nums">
            4 / 20
          </div>
        </div>
        <div className="rounded-lg border border-white/8 bg-[#111113] p-3">
          <div className="text-[10px] text-zinc-500">Linear Issue</div>
          <div className="mt-1 text-[16px] font-semibold text-sky-300">
            {stage >= 2 ? "Done" : "In Progress"}
          </div>
        </div>
      </div>

      <div className="rounded-lg border border-white/8 bg-[#111113] p-4 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-[12px] font-medium text-zinc-200">
            Live Webhook Smoke Test
          </span>
          <button
            type="button"
            onClick={() => {
              setPingLatency(28 + Math.floor(Math.random() * 14));
              setWebhookTested(true);
            }}
            className="inline-flex items-center gap-1 rounded-md bg-zinc-100 px-3 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-white cursor-pointer"
          >
            Send Test Event <ArrowUpRight className="h-3 w-3" />
          </button>
        </div>
        {webhookTested && (
          <div className="flex items-center gap-2 rounded border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 font-mono text-[11px] text-emerald-300">
            <CheckCircle2 className="h-3.5 w-3.5" />
            POST /api/webhooks/stripe → 200 OK (signature verified via {region})
          </div>
        )}
      </div>
    </div>
  );
}

/* ============================================================
   Main LivePreviewPane Shell (with Viewport Switchers)
   ============================================================ */
export function LivePreviewPane() {
  const snapshot: WorkspaceSnapshot = useCodingStore((s) =>
    s.scrubIndex !== null && s.frames[s.scrubIndex]
      ? s.frames[s.scrubIndex].snapshot
      : s.live,
  );
  const viewportMode = useCodingStore((s) => s.viewportMode);
  const setViewportMode = useCodingStore((s) => s.setViewportMode);
  const pushMessage = useCodingStore((s) => s.pushMessage);

  // In Live Production Mode (/coding), render real browser-compiled Sandpack preview of the user's code!
  if (snapshot.previewKind === "none") {
    return (
      <SandpackLivePreview
        files={snapshot.files}
        onFixWithAi={(errMsg) => {
          pushMessage({
            id: `fix-req-${Date.now()}`,
            role: "user",
            timestamp: new Date().toTimeString().slice(0, 8),
            text: `Fix this preview runtime error: ${errMsg}`,
          });
        }}
      />
    );
  }
  const setActiveTab = useCodingStore((s) => s.setActiveTab);

  const widthClass =
    viewportMode === "mobile"
      ? "max-w-[390px]"
      : viewportMode === "tablet"
        ? "max-w-[768px]"
        : "max-w-full";

  const renderContent = () => {
    switch (snapshot.previewKind) {
      case "saas_dashboard":
        return <SaasDashboardPreview stage={snapshot.previewStage} />;
      case "arena_merged":
        return (
          <InteractivePricingCalculator
            variant={(snapshot.previewMeta.winner as "A" | "B") ?? "A"}
          />
        );
      case "design_canvas":
        return (
          <DesignCanvasPreview
            style={
              snapshot.canvasState ?? {
                heroGlass: false,
                annualBilling: false,
                tightSpacing: false,
                accentTone: "sky",
                ctaLabel: "Deploy Workspace",
                headlineText: "Cloud infrastructure built for autonomous engineering teams.",
                navbarCompact: false,
              }
            }
          />
        );
      case "checkpoint_app":
        return <CheckpointAppPreview stage={snapshot.previewStage} />;
      case "mcp_deploy_app":
        return (
          <McpDeployPreview meta={snapshot.previewMeta} stage={snapshot.previewStage} />
        );
      default:
        return (
          <div className="grid h-full place-items-center p-8 text-center">
            <div className="max-w-sm space-y-2.5">
              <p className="text-[13px] font-medium text-zinc-200">
                Interactive Preview Ready
              </p>
              <p className="text-[11.5px] text-zinc-500">
                Inspect the specialized workspace view for this workflow or switch tabs above.
              </p>
              <div className="flex justify-center gap-2 pt-1">
                {snapshot.availableTabs
                  .filter((t) => t !== "preview")
                  .slice(0, 3)
                  .map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setActiveTab(tab)}
                      className="rounded border border-white/10 bg-[#111113] px-2.5 py-1 font-mono text-[10.5px] capitalize text-zinc-300 hover:border-white/25 hover:text-white cursor-pointer"
                    >
                      Open {tab}
                    </button>
                  ))}
              </div>
            </div>
          </div>
        );
    }
  };

  const viewports: Array<{ id: ViewportMode; Icon: typeof Monitor; label: string }> = [
    { id: "desktop", Icon: Monitor, label: "Desktop" },
    { id: "tablet", Icon: Tablet, label: "Tablet" },
    { id: "mobile", Icon: Smartphone, label: "Mobile" },
  ];

  return (
    <div className="flex h-full flex-col bg-[#09090B]">
      {/* Preview Viewport Toolbar */}
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-white/8 bg-[#111113] px-3">
        <div className="flex items-center gap-2 font-mono text-[10.5px] text-zinc-400">
          <span className="h-2 w-2 rounded-full bg-emerald-400" />
          <span>localhost:3000</span>
          <span className="hidden sm:inline text-zinc-600">· HMR connected</span>
        </div>

        <div className="flex items-center gap-1 rounded border border-white/8 bg-[#09090B] p-0.5">
          {viewports.map(({ id, Icon, label }) => (
            <button
              key={id}
              type="button"
              onClick={() => setViewportMode(id)}
              title={label}
              aria-label={`${label} viewport`}
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[10px] transition-colors cursor-pointer ${
                viewportMode === id
                  ? "bg-white/12 text-white"
                  : "text-zinc-500 hover:text-zinc-300"
              }`}
            >
              <Icon className="h-3 w-3" />
              <span className="hidden md:inline">{label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Responsive Frame Host */}
      <div className="flex min-h-0 flex-1 justify-center overflow-hidden bg-[#060608] p-0 sm:p-2">
        <div
          className={`h-full w-full transition-all duration-200 overflow-hidden ${widthClass} ${
            viewportMode !== "desktop"
              ? "rounded-xl border border-white/12 shadow-2xl"
              : "rounded-md border border-white/8"
          }`}
        >
          {renderContent()}
        </div>
      </div>
    </div>
  );
}
