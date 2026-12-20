"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Blocks,
  Bot,
  Check,
  Cpu,
  FolderLock,
  Keyboard,
  RotateCcw,
  Shield,
  Sliders,
  Sparkles,
  User,
  X,
} from "lucide-react";
import {
  computeSessionTokenUsage,
  getChangedFiles,
  type AgentRun,
  type ConnectorItem,
  type ConversationThread,
  type ModelEndpoint,
  type PrototypeProject,
  type PrototypeSettingsState,
  type WorkspaceCheckpoint,
  type WorkspaceFile,
} from "../data/prototypeEngine";

type SettingsSection =
  | "general"
  | "insights"
  | "agent"
  | "models"
  | "workspace"
  | "shortcuts";

const SECTIONS: Array<{
  id: SettingsSection;
  label: string;
  caption: string;
  Icon: typeof Sliders;
}> = [
  { id: "general", label: "General & Experience", caption: "Theme, clarity & reading comfort", Icon: Sliders },
  { id: "insights", label: "Usage & Insights", caption: "Context budget & session analytics", Icon: BarChart3 },
  { id: "agent", label: "Agent & Autonomy", caption: "Approvals, memory & guardrails", Icon: Shield },
  { id: "models", label: "Models & Endpoints", caption: "Reasoning profiles & BYOK", Icon: Cpu },
  { id: "workspace", label: "Workspace & Connectors", caption: "Sandbox folder & integrations", Icon: Blocks },
  { id: "shortcuts", label: "Shortcuts & Account", caption: "Keybindings & profile", Icon: Keyboard },
];

function SettingSwitch({
  checked,
  onToggle,
  dark,
  label,
}: {
  checked: boolean;
  onToggle: () => void;
  dark: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onToggle}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
        checked ? "bg-[#2563EB]" : dark ? "bg-zinc-700" : "bg-zinc-300"
      }`}
    >
      <span
        className={`inline-block h-4.5 w-4.5 rounded-full bg-white shadow-xs transition-transform ${
          checked ? "translate-x-5.5" : "translate-x-1"
        }`}
      />
    </button>
  );
}

export function UnifiedSettingsModal({
  open,
  onClose,
  settings,
  onChange,
  runs = [],
  conversations = [],
  files = {},
  models = [],
  activeModelId,
  onSelectModel,
  onOpenModelManager,
  connectors = [],
  onToggleConnector,
  onOpenConnectors,
  checkpoints = [],
  activeProject,
  projectRootFolder,
  appliedDiffIds = {},
}: {
  open: boolean;
  onClose: () => void;
  settings: PrototypeSettingsState;
  onChange: (patch: Partial<PrototypeSettingsState>) => void;
  runs?: AgentRun[];
  conversations?: ConversationThread[];
  files?: Record<string, WorkspaceFile>;
  models?: ModelEndpoint[];
  activeModelId?: string;
  onSelectModel?: (id: string) => void;
  onOpenModelManager?: () => void;
  connectors?: ConnectorItem[];
  onToggleConnector?: (id: string) => void;
  onOpenConnectors?: (view?: "overview" | "browse") => void;
  checkpoints?: WorkspaceCheckpoint[];
  activeProject?: PrototypeProject;
  projectRootFolder?: string;
  appliedDiffIds?: Record<string, boolean>;
}) {
  const [section, setSection] = useState<SettingsSection>("general");

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const activeModel = useMemo(
    () => models.find((m) => m.id === activeModelId) ?? models[0],
    [models, activeModelId],
  );

  const tokenUsage = useMemo(
    () => computeSessionTokenUsage(runs, "", activeModel, Object.keys(files).length),
    [runs, activeModel, files],
  );

  const changedFiles = useMemo(() => getChangedFiles(files), [files]);
  const connectedCount = useMemo(
    () => connectors.filter((c) => c.connected).length,
    [connectors],
  );
  const appliedPatchesCount = useMemo(
    () => Object.values(appliedDiffIds).filter(Boolean).length,
    [appliedDiffIds],
  );
  const allSessionRuns = useMemo(() => {
    const merged = new Map<string, AgentRun>();
    for (const r of runs) merged.set(r.id, r);
    for (const conv of conversations) {
      for (const r of conv.runs) {
        if (!merged.has(r.id)) merged.set(r.id, r);
      }
    }
    return Array.from(merged.values());
  }, [conversations, runs]);

  if (!open) return null;

  const dark = settings.theme === "dark";
  const panelBg = dark
    ? "bg-[#0F1014] text-[#F4F4F6] border-white/[0.1]"
    : "bg-white text-[#0C0E12] border-black/[0.1]";
  const sideBg = dark
    ? "bg-[#0A0B0E] border-white/[0.08]"
    : "bg-[#F7F6F2] border-black/[0.08]";
  const surfaceBg = dark
    ? "bg-[#14161C] border-white/[0.08]"
    : "bg-[#FAF9F6] border-black/[0.08]";
  const muted = dark ? "text-[#8F96A3]" : "text-[#525866]";
  const rowBorder = dark ? "border-white/[0.08]" : "border-black/[0.08]";
  const clarity = settings.responseClarity ?? "plain";
  const autoScroll = settings.autoScrollChat ?? true;
  const streamCards = settings.streamPreviewCards ?? true;

  const handleResetDefaults = () => {
    onChange({
      theme: "dark",
      fontScale: "default",
      autonomy: "ask_destructive",
      autoSaveEditor: true,
      liveFollowAgent: true,
      defaultModelProfile: "balanced",
      webSearchEnabled: true,
      memoryEnabled: true,
      connectorDiscovery: true,
      responseClarity: "plain",
      autoScrollChat: true,
      streamPreviewCards: true,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Vinsin Studio Settings"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2.5 sm:p-6 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`flex h-[min(680px,92vh)] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border shadow-2xl ${panelBg}`}
      >
        {/* Header */}
        <div className={`flex h-13 shrink-0 items-center justify-between border-b px-4 sm:px-5 ${rowBorder}`}>
          <div className="flex min-w-0 items-center gap-2.5">
            <Sliders className={`h-4 w-4 shrink-0 ${dark ? "text-sky-400" : "text-[#2563EB]"}`} />
            <h2 className="text-[14px] font-semibold tracking-tight">Settings</h2>
            <span className={`hidden sm:inline text-[12px] ${muted}`}>
              · Workspace Experience, Insights &amp; Controls
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className={`flex h-8 w-8 items-center justify-center rounded-lg cursor-pointer transition-colors ${
              dark
                ? "text-zinc-400 hover:bg-white/[0.08] hover:text-white"
                : "text-zinc-500 hover:bg-black/[0.06] hover:text-zinc-900"
            }`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          {/* Left Category Rail */}
          <nav
            aria-label="Settings sections"
            className={`flex shrink-0 gap-1 overflow-x-auto border-b p-2 sm:w-60 sm:flex-col sm:border-b-0 sm:border-r sm:p-2.5 ${sideBg}`}
          >
            {SECTIONS.map(({ id, label, caption, Icon }) => {
              const active = section === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSection(id)}
                  className={`flex shrink-0 items-start gap-2.5 rounded-xl px-3 py-2 text-left cursor-pointer transition-colors ${
                    active
                      ? dark
                        ? "bg-white/[0.1] text-white"
                        : "bg-white text-zinc-950 shadow-xs border border-black/[0.07]"
                      : dark
                        ? "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100"
                        : "text-zinc-600 hover:bg-black/[0.04] hover:text-zinc-950"
                  }`}
                >
                  <Icon
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      active ? (dark ? "text-sky-400" : "text-[#2563EB]") : muted
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-medium whitespace-nowrap">{label}</div>
                    <div className={`hidden sm:block truncate text-[10.5px] ${muted}`}>
                      {caption}
                    </div>
                  </div>
                </button>
              );
            })}
          </nav>

          {/* Right Scrollable Detail Canvas */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
            {/* 1. General & Experience */}
            {section === "general" && (
              <>
                <div>
                  <h3 className="text-[15px] font-semibold tracking-tight">General &amp; Experience</h3>
                  <p className={`mt-1 text-[12.5px] leading-relaxed ${muted}`}>
                    Tailor reading comfort, visual clarity, and how the coding agent communicates across your studio.
                  </p>
                </div>

                <div className={`divide-y rounded-xl border ${rowBorder} ${surfaceBg}`}>
                  <div className="flex flex-wrap items-center justify-between gap-4 p-4">
                    <div>
                      <div className="text-[13px] font-medium">Appearance</div>
                      <div className={`text-[11.5px] ${muted}`}>
                        Pure matte obsidian dark mode or crisp editorial light canvas
                      </div>
                    </div>
                    <div className={`inline-flex rounded-lg border p-0.5 ${rowBorder}`}>
                      {(["dark", "light"] as const).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => onChange({ theme: t })}
                          className={`rounded-md px-3 py-1 text-[12px] font-medium capitalize cursor-pointer transition-colors ${
                            settings.theme === t
                              ? "bg-[#2563EB] text-white"
                              : `${muted} hover:text-current`
                          }`}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-4 p-4">
                    <div>
                      <div className="text-[13px] font-medium">Default Explanation Clarity</div>
                      <div className={`text-[11.5px] ${muted}`}>
                        Choose calm plain-English summaries or expanded developer diagnostics
                      </div>
                    </div>
                    <div className={`inline-flex rounded-lg border p-0.5 ${rowBorder}`}>
                      {(
                        [
                          ["plain", "Plain English"],
                          ["dev", "Dev Details"],
                        ] as const
                      ).map(([val, lbl]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => onChange({ responseClarity: val })}
                          className={`rounded-md px-2.5 py-1 text-[12px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
                            clarity === val
                              ? "bg-[#2563EB] text-white"
                              : `${muted} hover:text-current`
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-4 p-4">
                    <div>
                      <div className="text-[13px] font-medium">Text Scale</div>
                      <div className={`text-[11.5px] ${muted}`}>
                        Adjust reading density across chat responses and workspace panels
                      </div>
                    </div>
                    <div className={`inline-flex rounded-lg border p-0.5 ${rowBorder}`}>
                      {(
                        [
                          ["compact", "Compact"],
                          ["default", "Default"],
                          ["large", "Comfortable"],
                        ] as const
                      ).map(([val, lbl]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => onChange({ fontScale: val })}
                          className={`rounded-md px-2.5 py-1 text-[12px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
                            settings.fontScale === val
                              ? "bg-[#2563EB] text-white"
                              : `${muted} hover:text-current`
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-4 p-4">
                    <div>
                      <div className="text-[13px] font-medium">Inline Live Preview Cards</div>
                      <div className={`text-[11.5px] ${muted}`}>
                        Surface interactive Browser, Security, and Deploy previews directly inside chat
                      </div>
                    </div>
                    <SettingSwitch
                      checked={streamCards}
                      onToggle={() => onChange({ streamPreviewCards: !streamCards })}
                      dark={dark}
                      label="Toggle inline live preview cards"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-4 p-4">
                    <div>
                      <div className="text-[13px] font-medium">Auto-follow agent lens</div>
                      <div className={`text-[11.5px] ${muted}`}>
                        Automatically focus the active file, browser URL, or test step while workspace is open
                      </div>
                    </div>
                    <SettingSwitch
                      checked={settings.liveFollowAgent}
                      onToggle={() => onChange({ liveFollowAgent: !settings.liveFollowAgent })}
                      dark={dark}
                      label="Toggle live follow agent lens"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-4 p-4">
                    <div>
                      <div className="text-[13px] font-medium">Auto-save code edits</div>
                      <div className={`text-[11.5px] ${muted}`}>
                        Automatically write editor changes to disk (you can always press ⌘S / Save manually)
                      </div>
                    </div>
                    <SettingSwitch
                      checked={settings.autoSaveEditor}
                      onToggle={() => onChange({ autoSaveEditor: !settings.autoSaveEditor })}
                      dark={dark}
                      label="Toggle auto-save code edits"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-4 p-4">
                    <div>
                      <div className="text-[13px] font-medium">Auto-scroll chat responses</div>
                      <div className={`text-[11.5px] ${muted}`}>
                        Follow incoming agent output smoothly unless you scroll up manually
                      </div>
                    </div>
                    <SettingSwitch
                      checked={autoScroll}
                      onToggle={() => onChange({ autoScrollChat: !autoScroll })}
                      dark={dark}
                      label="Toggle auto-scroll chat"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-4 p-4">
                    <div>
                      <div className="text-[13px] font-medium">Default execution mode</div>
                      <div className={`text-[11.5px] ${muted}`}>
                        Controls how Vinsin behaves at the start of each session
                      </div>
                    </div>
                    <select
                      aria-label="Default execution mode"
                      value={settings.defaultExecutionMode ?? "build"}
                      onChange={(e) =>
                        onChange({
                          defaultExecutionMode: e.target.value as PrototypeSettingsState["defaultExecutionMode"],
                        })
                      }
                      className={`rounded-lg border px-2.5 py-1.5 text-[12px] outline-none cursor-pointer ${
                        dark
                          ? "border-white/[0.12] bg-[#161820] text-zinc-100"
                          : "border-zinc-300 bg-white text-zinc-900"
                      }`}
                    >
                      <option value="build">Agent (Autonomous)</option>
                      <option value="plan">Plan (Read-only)</option>
                      <option value="ask">Ask (Q&amp;A Read-only)</option>
                      <option value="debug">Debug (Root-cause &amp; Fix)</option>
                      <option value="review">Review (Code &amp; Security Audit)</option>
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-4 p-4">
                    <div>
                      <div className="text-[13px] font-medium">Default workspace environment</div>
                      <div className={`text-[11.5px] ${muted}`}>
                        New conversations automatically provision an isolated sandbox unless you explicitly choose a connected VPS
                      </div>
                    </div>
                    <div className="inline-flex rounded-lg border border-white/[0.1] p-0.5 text-[11.5px]">
                      {(
                        [
                          ["sandbox", "Isolated Sandbox"],
                          ["vps", "Connected VPS"],
                        ] as const
                      ).map(([envId, envLabel]) => {
                        const active = (settings.environmentMode ?? "sandbox") === envId;
                        return (
                          <button
                            key={envId}
                            type="button"
                            onClick={() => onChange({ environmentMode: envId })}
                            className={`rounded-md px-2.5 py-1 font-medium cursor-pointer transition-colors ${
                              active
                                ? dark
                                  ? "bg-white/[0.12] text-white"
                                  : "bg-zinc-900 text-white"
                                : muted
                            }`}
                          >
                            {envLabel}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* 2. Usage & Insights */}
            {section === "insights" && (
              <>
                <div>
                  <h3 className="text-[15px] font-semibold tracking-tight">Usage &amp; Session Insights</h3>
                  <p className={`mt-1 text-[12.5px] leading-relaxed ${muted}`}>
                    Real-time visibility into your context window budget, workspace activity, and agent run efficiency.
                  </p>
                </div>

                {/* Live Context Budget Meter */}
                <div className={`rounded-xl border p-4 space-y-3 ${surfaceBg}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-[13px] font-semibold">Active Context Window</div>
                      <div className={`text-[11.5px] ${muted}`}>
                        {activeModel?.label ?? "Vinsin Max"} · {activeModel?.provider ?? "Vinsin"} ({tokenUsage.estCostLabel})
                      </div>
                    </div>
                    <div className="text-right font-mono text-[12px] font-semibold tabular-nums">
                      <span>{tokenUsage.formattedUsed}</span>
                      <span className={muted}> / {tokenUsage.formattedLimit}</span>
                      <span className={`ml-2 ${!tokenUsage.unlimited && tokenUsage.percentUsed > 75 ? "text-amber-400" : "text-emerald-400"}`}>
                        {tokenUsage.unlimited ? "Unlimited" : `${tokenUsage.percentUsed}%`}
                      </span>
                    </div>
                  </div>

                  <div className={`h-2 w-full overflow-hidden rounded-full ${dark ? "bg-white/[0.08]" : "bg-black/[0.08]"}`}>
                    <div
                      style={{
                        width: `${tokenUsage.unlimited ? 24 : Math.max(4, Math.min(100, tokenUsage.percentUsed))}%`,
                      }}
                      className={`h-full rounded-full transition-all ${
                        tokenUsage.severity === "critical"
                          ? "bg-rose-500"
                          : tokenUsage.severity === "caution"
                            ? "bg-amber-400"
                            : "bg-sky-400"
                      }`}
                    />
                  </div>

                  <div className={`flex flex-wrap items-center justify-between gap-2 text-[11.5px] ${muted}`}>
                    <span>
                      Workspace footprint: {Object.keys(files).length} files indexed · {changedFiles.length} modified
                    </span>
                    <span className="font-mono tabular-nums">
                      {tokenUsage.unlimited
                        ? "Unlimited · automatic context compaction"
                        : tokenUsage.severity === "healthy"
                          ? "Optimal headroom"
                          : tokenUsage.severity === "caution"
                            ? "Consider starting a fresh conversation soon"
                            : "Near limit — start a new thread"}
                    </span>
                  </div>
                </div>

                {/* 4-Column Tabular Session KPI Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[
                    { label: "Conversations", value: String(conversations.length || 1), sub: "Across projects" },
                    { label: "Agent Runs", value: String(allSessionRuns.length), sub: "Recorded turns" },
                    { label: "Patches Applied", value: String(appliedPatchesCount), sub: `${checkpoints.length} checkpoints` },
                    { label: "Connected Tools", value: `${connectedCount}/${connectors.length || 1}`, sub: "Active MCPs" },
                  ].map((kpi) => (
                    <div key={kpi.label} className={`rounded-xl border p-3.5 ${surfaceBg}`}>
                      <div className={`text-[11px] font-medium ${muted}`}>{kpi.label}</div>
                      <div className="mt-1 font-mono text-[20px] font-semibold tabular-nums tracking-tight">
                        {kpi.value}
                      </div>
                      <div className={`mt-0.5 text-[11px] ${muted}`}>{kpi.sub}</div>
                    </div>
                  ))}
                </div>

                {/* Recent Runs Efficiency Breakdown */}
                <div className={`overflow-hidden rounded-xl border ${rowBorder} ${surfaceBg}`}>
                  <div className={`flex items-center justify-between border-b px-4 py-2.5 ${rowBorder}`}>
                    <span className="text-[12.5px] font-semibold">Recent Agent Turn Breakdown</span>
                    <span className={`font-mono text-[11px] tabular-nums ${muted}`}>
                      {allSessionRuns.length} turns
                    </span>
                  </div>
                  <div className={`divide-y ${rowBorder}`}>
                    {allSessionRuns.slice(0, 5).map((r) => (
                      <div
                        key={r.id}
                        className="flex items-center justify-between gap-3 px-4 py-2.5 text-[12px]"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium">{r.prompt}</div>
                          <div className={`mt-0.5 flex items-center gap-1.5 text-[11px] ${muted}`}>
                            <span>{r.modelUsed ?? "Vinsin Pro"}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {r.steps.filter((s) => s.status === "done").length}/{r.steps.length} steps
                            </span>
                          </div>
                        </div>
                        <div className="shrink-0 text-right font-mono text-[11px] tabular-nums">
                          <div>{r.durationSec}s</div>
                          <div className={muted}>{r.startedAt}</div>
                        </div>
                      </div>
                    ))}
                    {allSessionRuns.length === 0 && (
                      <div className={`px-4 py-6 text-center text-[12px] ${muted}`}>
                        Send your first prompt to start tracking session efficiency and context usage.
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}

            {/* 3. Agent & Autonomy */}
            {section === "agent" && (
              <>
                <div>
                  <h3 className="text-[15px] font-semibold tracking-tight">Agent &amp; Autonomy</h3>
                  <p className={`mt-1 text-[12.5px] leading-relaxed ${muted}`}>
                    Control approval checkpoints, web research capabilities, and workspace memory guardrails.
                  </p>
                </div>

                <div className="space-y-2.5">
                  {(
                    [
                      [
                        "ask_destructive",
                        "Ask before shell & external actions",
                        "Recommended · Edits files smoothly inside your isolated workspace and confirms before running shell commands or publishing.",
                      ],
                      [
                        "plan_first",
                        "Always draft a plan first",
                        "Builds an editable step-by-step checklist for your approval before touching any files.",
                      ],
                      [
                        "auto_workspace",
                        "Autonomous inside sandbox",
                        "Runs multi-step edits, checks, and browser verification end-to-end inside your isolated project folder.",
                      ],
                    ] as const
                  ).map(([val, title, desc]) => {
                    const selected = settings.autonomy === val;
                    return (
                      <button
                        key={val}
                        type="button"
                        onClick={() => onChange({ autonomy: val })}
                        className={`flex w-full items-start gap-3 rounded-xl border p-3.5 text-left cursor-pointer transition-colors ${
                          selected
                            ? dark
                              ? "border-sky-400/55 bg-sky-500/10"
                              : "border-[#2563EB]/50 bg-sky-50/80"
                            : `${rowBorder} ${surfaceBg} hover:border-sky-400/35`
                        }`}
                      >
                        <Bot
                          className={`mt-0.5 h-4 w-4 shrink-0 ${
                            selected ? (dark ? "text-sky-400" : "text-[#2563EB]") : muted
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[13px] font-semibold">{title}</span>
                            {selected && (
                              <Check className={`h-4 w-4 shrink-0 ${dark ? "text-sky-400" : "text-[#2563EB]"}`} />
                            )}
                          </div>
                          <div className={`mt-0.5 text-[11.5px] leading-relaxed ${muted}`}>{desc}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className={`divide-y rounded-xl border ${rowBorder} ${surfaceBg}`}>
                  <div className="flex items-center justify-between gap-4 p-4">
                    <div>
                      <div className="text-[13px] font-medium">Web Search &amp; Smart Spider Crawler</div>
                      <div className={`text-[11.5px] ${muted}`}>
                        Allow the agent to look up live docs and crawl reference URLs cleanly into Markdown notes
                      </div>
                    </div>
                    <SettingSwitch
                      checked={settings.webSearchEnabled}
                      onToggle={() => onChange({ webSearchEnabled: !settings.webSearchEnabled })}
                      dark={dark}
                      label="Toggle web search and crawler"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-4 p-4">
                    <div>
                      <div className="text-[13px] font-medium">Project Memory</div>
                      <div className={`text-[11.5px] ${muted}`}>
                        Remember architecture decisions and preferred UI patterns within each project (GYRA.md / AGENTS.md)
                      </div>
                    </div>
                    <SettingSwitch
                      checked={settings.memoryEnabled}
                      onToggle={() => onChange({ memoryEnabled: !settings.memoryEnabled })}
                      dark={dark}
                      label="Toggle project memory"
                    />
                  </div>
                </div>

                {/* Real Per-Task Execution Budget Limits */}
                <div className={`rounded-xl border p-4 space-y-3 ${rowBorder} ${surfaceBg}`}>
                  <div>
                    <div className="text-[13px] font-semibold">Execution Budget Limits</div>
                    <div className={`text-[11.5px] ${muted}`}>
                      Optional per-task hard stop limits. Leave blank for unlimited advisory tracking (recommended for Vinsin Cloud).
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <label className="space-y-1 text-[11.5px]">
                      <span className={`font-medium ${muted}`}>Max Tokens</span>
                      <input
                        type="number"
                        min={0}
                        step={10000}
                        value={settings.budgetMaxTokens ?? ""}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          onChange({ budgetMaxTokens: v > 0 ? Math.floor(v) : undefined });
                        }}
                        placeholder="Unlimited"
                        className={`w-full rounded-lg border px-2.5 py-1.5 font-mono text-[12px] outline-none ${rowBorder} ${
                          dark ? "bg-[#0D0F13] text-zinc-100" : "bg-white text-zinc-900"
                        }`}
                      />
                    </label>
                    <label className="space-y-1 text-[11.5px]">
                      <span className={`font-medium ${muted}`}>Max Spend (USD)</span>
                      <input
                        type="number"
                        min={0}
                        step={0.25}
                        value={settings.budgetMaxCostUsd ?? ""}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          onChange({ budgetMaxCostUsd: v > 0 ? v : undefined });
                        }}
                        placeholder="Unlimited"
                        className={`w-full rounded-lg border px-2.5 py-1.5 font-mono text-[12px] outline-none ${rowBorder} ${
                          dark ? "bg-[#0D0F13] text-zinc-100" : "bg-white text-zinc-900"
                        }`}
                      />
                    </label>
                    <label className="space-y-1 text-[11.5px]">
                      <span className={`font-medium ${muted}`}>Max Steps</span>
                      <input
                        type="number"
                        min={4}
                        max={200}
                        value={settings.budgetMaxSteps ?? ""}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          onChange({ budgetMaxSteps: v >= 4 ? Math.min(200, Math.floor(v)) : undefined });
                        }}
                        placeholder="120 (default)"
                        className={`w-full rounded-lg border px-2.5 py-1.5 font-mono text-[12px] outline-none ${rowBorder} ${
                          dark ? "bg-[#0D0F13] text-zinc-100" : "bg-white text-zinc-900"
                        }`}
                      />
                    </label>
                  </div>
                </div>
              </>
            )}

            {/* 4. Models & Endpoints */}
            {section === "models" && (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-[15px] font-semibold tracking-tight">Models &amp; Endpoints</h3>
                    <p className={`mt-1 text-[12.5px] leading-relaxed ${muted}`}>
                      Switch your active reasoning model or connect custom OpenAI-compatible endpoints securely.
                    </p>
                  </div>
                  {onOpenModelManager && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenModelManager();
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-[#1D4ED8] cursor-pointer transition-colors whitespace-nowrap"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>Manage BYOK Endpoints</span>
                    </button>
                  )}
                </div>

                <div className={`divide-y rounded-xl border ${rowBorder} ${surfaceBg}`}>
                  {(
                    [
                      ["balanced", "Balanced Coding & Verification", "Default profile for full-stack edits, live previews, and browser checks"],
                      ["deep_reasoning", "Deep Architecture & Planning", "Extended multi-step reasoning for refactors, auth, and migrations"],
                      ["fast_coding", "Fast Iteration", "Snappy turnaround for copy updates, styling tweaks, and quick fixes"],
                    ] as const
                  ).map(([id, title, desc]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onChange({ defaultModelProfile: id })}
                      className="flex w-full items-center justify-between gap-3 p-3.5 text-left cursor-pointer"
                    >
                      <div>
                        <div className="text-[13px] font-medium">{title}</div>
                        <div className={`text-[11.5px] ${muted}`}>{desc}</div>
                      </div>
                      <span
                        className={`h-4 w-4 shrink-0 rounded-full border-2 ${
                          settings.defaultModelProfile === id
                            ? "border-[#2563EB] bg-[#2563EB]"
                            : dark
                              ? "border-zinc-600"
                              : "border-zinc-300"
                        }`}
                      />
                    </button>
                  ))}
                </div>

                {models.length > 0 && onSelectModel && (
                  <div className="space-y-2">
                    <div className={`text-[12px] font-semibold ${muted}`}>Available Models</div>
                    <div className={`divide-y rounded-xl border ${rowBorder} ${surfaceBg}`}>
                      {models.map((m) => {
                        const isActive = m.id === activeModel?.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => onSelectModel(m.id)}
                            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="text-[13px] font-medium truncate">{m.label}</div>
                              <div className={`font-mono text-[11px] ${muted}`}>
                                {m.provider} · {m.contextWindow} context · {m.tierNote}
                              </div>
                            </div>
                            {isActive ? (
                              <span className={`font-mono text-[11px] font-semibold ${dark ? "text-sky-400" : "text-[#2563EB]"}`}>
                                Active
                              </span>
                            ) : (
                              <span className={`text-[11.5px] ${muted}`}>Select</span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}

            {/* 5. Workspace & Connectors */}
            {section === "workspace" && (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-[15px] font-semibold tracking-tight">Workspace &amp; Connectors</h3>
                    <p className={`mt-1 text-[12.5px] leading-relaxed ${muted}`}>
                      Every project stays isolated inside its own folder with explicit connector permissions.
                    </p>
                  </div>
                  {onOpenConnectors && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenConnectors("browse");
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] font-medium cursor-pointer transition-colors whitespace-nowrap ${rowBorder} ${
                        dark ? "hover:bg-white/[0.06]" : "hover:bg-black/[0.04]"
                      }`}
                    >
                      <span>Browse Directory</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className={`rounded-xl border p-4 space-y-2 ${surfaceBg}`}>
                  <div className="flex items-center gap-2 text-[13px] font-semibold">
                    <FolderLock className="h-4 w-4 text-emerald-400" />
                    <span>{activeProject?.name ?? "Active Workspace"}</span>
                  </div>
                  <div className={`font-mono text-[11.5px] ${muted}`}>
                    {projectRootFolder ?? "/workspace/gyra-starter"}/ · {Object.keys(files).length} files · {checkpoints.length} time-travel checkpoints
                  </div>
                </div>

                <div className={`rounded-xl border p-4 space-y-2.5 ${rowBorder} ${surfaceBg}`}>
                  <div className="text-[13px] font-semibold">Live MCP Servers &amp; Dev Pack</div>
                  <p className={`text-[12px] leading-relaxed ${muted}`}>
                    Manage real HTTPS/SSE endpoints and workspace stdio MCP servers (`.gyra/mcp.json`), npm packages, and AES-256-GCM encrypted secrets from one unified manager.
                  </p>
                  {onOpenConnectors && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenConnectors("overview");
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-[#1D4ED8] cursor-pointer"
                    >
                      <span>Open MCP &amp; Secrets Manager</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </>
            )}

            {/* 6. Shortcuts & Account */}
            {section === "shortcuts" && (
              <>
                <div>
                  <h3 className="text-[15px] font-semibold tracking-tight">Shortcuts &amp; Account</h3>
                  <p className={`mt-1 text-[12.5px] leading-relaxed ${muted}`}>
                    Navigate conversations, workspace split panels, and commands without lifting your hands.
                  </p>
                </div>

                <div className={`divide-y rounded-xl border ${rowBorder} ${surfaceBg}`}>
                  {[
                    ["Toggle Conversations Sidebar", "⌘ B"],
                    ["Toggle Workspace Split Panel", "⌘ ."],
                    ["Search Files & Commands", "⌘ K"],
                    ["Open Settings", "⌘ ,"],
                    ["Send Prompt", "Enter"],
                  ].map(([action, keys]) => (
                    <div key={action} className="flex items-center justify-between gap-3 px-4 py-3 text-[12.5px]">
                      <span className="font-medium">{action}</span>
                      <kbd
                        className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium ${rowBorder} ${
                          dark ? "bg-white/[0.05] text-zinc-200" : "bg-white text-zinc-700"
                        }`}
                      >
                        {keys}
                      </kbd>
                    </div>
                  ))}
                </div>

                <div className={`flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4 ${surfaceBg}`}>
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#2563EB] text-sm font-semibold text-white">
                      <User className="h-4 w-4" />
                    </div>
                    <div>
                      <div className="text-[13px] font-semibold">Vinsin Studio Session</div>
                      <div className={`flex items-center gap-1.5 text-[11.5px] ${muted}`}>
                        <Activity className="h-3 w-3 text-emerald-400" />
                        <span>Isolated Sandbox · Preferences synced live</span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleResetDefaults}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] font-medium cursor-pointer transition-colors ${rowBorder} ${
                      dark ? "hover:bg-white/[0.06]" : "hover:bg-black/[0.04]"
                    }`}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Reset Defaults</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
