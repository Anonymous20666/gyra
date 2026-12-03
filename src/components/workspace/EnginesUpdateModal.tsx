"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Cpu,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";

interface EngineEntry {
  id: string;
  name: string;
  packageName: string;
  installed: string;
  latest: string;
  updateAvailable: boolean;
  healthy: boolean;
  detail: string;
}

interface UpdatesPayload {
  ok: boolean;
  checkedAt?: string;
  engines?: EngineEntry[];
  autoUpdate?: {
    autoUpdateEnabled: boolean;
    schedule: string;
    lastRunAt: string | null;
    lastStatus: string;
    logs: string[];
  };
}

export function EnginesUpdateModal({
  open,
  onClose,
  sessionProvider = "groq",
  sessionApiKey = "",
  onChangeSessionProvider,
  onChangeSessionApiKey,
}: {
  open: boolean;
  onClose: () => void;
  sessionProvider?: "groq" | "openai" | "deepseek";
  sessionApiKey?: string;
  onChangeSessionProvider?: (p: "groq" | "openai" | "deepseek") => void;
  onChangeSessionApiKey?: (key: string) => void;
}) {
  const [data, setData] = useState<UpdatesPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [updatingTarget, setUpdatingTarget] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/coding/updates", { cache: "no-store" });
      const json = (await res.json()) as UpdatesPayload;
      setData(json);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      void loadStatus();
    }
  }, [open, loadStatus]);

  if (!open) return null;

  const toggleAuto = async () => {
    const nextVal = !(data?.autoUpdate?.autoUpdateEnabled ?? true);
    const res = await fetch("/api/coding/updates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "toggle_auto", enabled: nextVal }),
    });
    if (res.ok) {
      void loadStatus();
    }
  };

  const triggerUpdate = async (target: "browser-use" | "copilotkit" | "all") => {
    setUpdatingTarget(target);
    try {
      await fetch("/api/coding/updates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "run_update", target }),
      });
      setTimeout(() => {
        void loadStatus();
        setUpdatingTarget(null);
      }, 2200);
    } catch {
      setUpdatingTarget(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3">
      <div
        onClick={onClose}
        className="fixed inset-0 bg-black/70"
        aria-hidden="true"
      />
      <div className="relative z-10 flex max-h-[88dvh] w-full max-w-[540px] flex-col overflow-hidden rounded-2xl border border-white/12 bg-[#141417] shadow-[0_28px_80px_rgba(0,0,0,0.9)]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-sky-400" />
            <div>
              <h3 className="text-[13.5px] font-semibold text-zinc-100">
                Agent Engines &amp; Auto-Update
              </h3>
              <p className="font-mono text-[10px] text-zinc-500">
                AG-UI · CopilotKit · browser-use CDP (rollback-protected)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => void loadStatus()}
              disabled={loading}
              title="Check upstream versions"
              aria-label="Check upstream versions"
              className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close engines panel"
              className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 gyra-scroll">
          {(data?.engines ?? []).map((eng) => (
            <div
              key={eng.id}
              className="rounded-xl border border-white/[0.08] bg-[#0E0E11] p-3 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={`h-2 w-2 rounded-full shrink-0 ${
                        eng.healthy ? "bg-emerald-400" : "bg-amber-400"
                      }`}
                    />
                    <span className="truncate text-[12.5px] font-medium text-zinc-100">
                      {eng.name}
                    </span>
                  </div>
                  <div className="mt-0.5 font-mono text-[10.5px] text-zinc-500">
                    {eng.packageName} · {eng.detail}
                  </div>
                </div>

                <div className="shrink-0 text-right font-mono text-[11px] tabular-nums">
                  <div className="text-zinc-200">v{eng.installed}</div>
                  {eng.updateAvailable ? (
                    <span className="text-[10px] text-sky-400">
                      v{eng.latest} available
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-0.5 text-[10px] text-emerald-400">
                      <CheckCircle2 className="h-2.5 w-2.5" /> Up to date
                    </span>
                  )}
                </div>
              </div>
            </div>
          ))}

          {/* Optional Session AI Provider Key for immediate live /coding tool execution */}
          {onChangeSessionApiKey && onChangeSessionProvider && (
            <div className="rounded-xl border border-white/[0.08] bg-[#0E0E11] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-zinc-100">
                  <KeyRound className="h-3.5 w-3.5 text-amber-400" />
                  Live AI Provider Key (Session Memory Only)
                </span>
                {sessionApiKey ? (
                  <span className="font-mono text-[10px] text-emerald-400">Active</span>
                ) : (
                  <span className="font-mono text-[10px] text-zinc-500">Optional override</span>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(["groq", "openai", "deepseek"] as const).map((prov) => (
                  <button
                    key={prov}
                    type="button"
                    onClick={() => onChangeSessionProvider(prov)}
                    className={`rounded-md border px-2 py-1 font-mono text-[10.5px] uppercase cursor-pointer ${
                      sessionProvider === prov
                        ? "border-sky-400/50 bg-sky-500/15 text-sky-200"
                        : "border-white/10 bg-[#09090B] text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {prov}
                  </button>
                ))}
              </div>
              <input
                type="password"
                value={sessionApiKey}
                onChange={(e) => onChangeSessionApiKey(e.target.value)}
                placeholder={`Paste ${sessionProvider.toUpperCase()}_API_KEY for this session (or configure .env.local)`}
                className="w-full rounded-lg border border-white/10 bg-[#09090B] px-2.5 py-1.5 font-mono text-[11px] text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-sky-400/50"
              />
            </div>
          )}

          {/* Auto-Update Schedule Toggle */}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#0E0E11] px-3.5 py-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-[12px] font-medium text-zinc-100">
                  Nightly Auto-Update ({data?.autoUpdate?.schedule ?? "daily 04:00"})
                </div>
                <div className="text-[11px] text-zinc-500">
                  Runs smoke test + build check; auto-rolls back on any failure
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void toggleAuto()}
              aria-pressed={data?.autoUpdate?.autoUpdateEnabled ?? true}
              className={`relative h-5 w-9 shrink-0 rounded-full transition-colors cursor-pointer ${
                data?.autoUpdate?.autoUpdateEnabled ? "bg-emerald-500" : "bg-zinc-700"
              }`}
            >
              <span
                className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-transform ${
                  data?.autoUpdate?.autoUpdateEnabled ? "left-4.5" : "left-0.5"
                }`}
              />
            </button>
          </div>

          {/* Audit Log */}
          {data?.autoUpdate?.logs && data.autoUpdate.logs.length > 0 && (
            <div className="rounded-xl border border-white/[0.07] bg-[#0A0A0D] p-2.5">
              <div className="mb-1.5 font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                Recent Update Audit Log
              </div>
              <pre className="max-h-28 overflow-y-auto font-mono text-[10.5px] leading-relaxed text-zinc-400 whitespace-pre-wrap gyra-scroll">
                {data.autoUpdate.logs.slice(-8).join("\n")}
              </pre>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] bg-[#101013] px-4 py-2.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={updatingTarget !== null}
              onClick={() => void triggerUpdate("browser-use")}
              className="rounded-lg border border-white/10 bg-[#18181C] px-2.5 py-1.5 font-mono text-[11px] text-zinc-300 hover:bg-[#202026] disabled:opacity-40 cursor-pointer"
            >
              Update browser-use
            </button>
            <button
              type="button"
              disabled={updatingTarget !== null}
              onClick={() => void triggerUpdate("copilotkit")}
              className="rounded-lg border border-white/10 bg-[#18181C] px-2.5 py-1.5 font-mono text-[11px] text-zinc-300 hover:bg-[#202026] disabled:opacity-40 cursor-pointer"
            >
              Update CopilotKit
            </button>
          </div>

          <button
            type="button"
            disabled={updatingTarget !== null}
            onClick={() => void triggerUpdate("all")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-3 py-1.5 text-[11.5px] font-semibold text-zinc-950 hover:bg-white disabled:opacity-40 cursor-pointer"
          >
            {updatingTarget && <Loader2 className="h-3 w-3 animate-spin" />}
            Update All Safely
          </button>
        </div>
      </div>
    </div>
  );
}
