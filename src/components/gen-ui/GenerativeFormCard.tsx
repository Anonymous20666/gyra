"use client";

import { useState } from "react";
import { CheckCircle2, KeyRound, Rocket, SlidersHorizontal } from "lucide-react";
import type { GenerativeFormBlock } from "@/src/lib/demoTypes";
import { useCodingStore } from "@/src/lib/workspaceStore";

export function GenerativeFormCard({
  messageId,
  block,
}: {
  messageId: string;
  block: GenerativeFormBlock;
}) {
  const updateBlock = useCodingStore((s) => s.updateBlock);
  const orchestrator = useCodingStore((s) => s.orchestrator);

  const [env, setEnv] = useState(block.values.environment);
  const [secret, setSecret] = useState(block.values.webhookSecret);
  const [region, setRegion] = useState(block.values.region);
  const [edgeCache, setEdgeCache] = useState(block.values.enableEdgeCache);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (block.submitted) return;
    if (!secret.trim().startsWith("whsec_") || secret.trim().length < 16) {
      setError("Webhook secret must start with whsec_ and be at least 16 characters.");
      return;
    }
    setError(null);
    const values = {
      environment: env,
      webhookSecret: secret.trim(),
      region,
      enableEdgeCache: edgeCache,
    };
    updateBlock<GenerativeFormBlock>(messageId, block.id, (prev) => ({
      ...prev,
      submitted: true,
      values,
    }));
    orchestrator.resolveGate(block.gateId, values);
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-lg border border-sky-500/30 bg-[#111113] overflow-hidden"
    >
      <div className="flex items-start justify-between gap-2 border-b border-white/8 bg-sky-500/[0.06] px-3.5 py-2.5">
        <div className="flex items-start gap-2">
          <SlidersHorizontal className="mt-0.5 h-3.5 w-3.5 text-sky-400 shrink-0" />
          <div>
            <h4 className="text-[12.5px] font-semibold text-zinc-100">{block.title}</h4>
            <p className="mt-0.5 text-[11px] text-zinc-400">{block.description}</p>
          </div>
        </div>
        <span className="shrink-0 rounded border border-sky-500/30 bg-sky-500/15 px-1.5 py-0.5 font-mono text-[9.5px] text-sky-300">
          {block.submitted ? "Configured" : "Input Needed"}
        </span>
      </div>

      <div className="p-3.5 space-y-3 text-[11.5px]">
        {/* Environment */}
        <div>
          <label className="block text-[10.5px] font-medium text-zinc-400 mb-1.5">
            Target Environment
          </label>
          <div className="grid grid-cols-3 gap-1.5">
            {(["production", "staging", "preview"] as const).map((option) => (
              <button
                key={option}
                type="button"
                disabled={block.submitted}
                onClick={() => setEnv(option)}
                className={`rounded border px-2.5 py-1.5 font-mono text-[11px] capitalize transition-colors ${
                  env === option
                    ? "border-sky-400/60 bg-sky-500/15 text-sky-100"
                    : "border-white/8 bg-[#09090B] text-zinc-400 hover:border-white/20"
                }`}
              >
                {option}
              </button>
            ))}
          </div>
        </div>

        {/* Webhook secret */}
        <div>
          <label
            htmlFor={`secret-${block.id}`}
            className="flex items-center justify-between text-[10.5px] font-medium text-zinc-400 mb-1"
          >
            <span className="inline-flex items-center gap-1">
              <KeyRound className="h-3 w-3" /> Stripe Webhook Signing Secret
            </span>
            <span className="font-mono text-[9.5px] text-zinc-500">whsec_*</span>
          </label>
          <input
            id={`secret-${block.id}`}
            type="text"
            value={secret}
            disabled={block.submitted}
            onChange={(e) => {
              setSecret(e.target.value);
              if (error) setError(null);
            }}
            className="w-full rounded border border-white/10 bg-[#09090B] px-2.5 py-1.5 font-mono text-[11px] text-zinc-100 outline-none focus:border-sky-400/60 disabled:opacity-60"
          />
          {error && <p className="mt-1 text-[10.5px] text-rose-400">{error}</p>}
        </div>

        {/* Region + edge cache */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label
              htmlFor={`region-${block.id}`}
              className="block text-[10.5px] font-medium text-zinc-400 mb-1"
            >
              Vercel Compute Region
            </label>
            <select
              id={`region-${block.id}`}
              value={region}
              disabled={block.submitted}
              onChange={(e) => setRegion(e.target.value as typeof region)}
              className="w-full rounded border border-white/10 bg-[#09090B] px-2.5 py-1.5 font-mono text-[11px] text-zinc-100 outline-none focus:border-sky-400/60"
            >
              <option value="iad1">iad1 — Washington, D.C. (US East)</option>
              <option value="sfo1">sfo1 — San Francisco (US West)</option>
              <option value="fra1">fra1 — Frankfurt (EU Central)</option>
              <option value="sin1">sin1 — Singapore (AP South)</option>
            </select>
          </div>

          <div className="flex items-end pb-1">
            <label className="inline-flex items-center gap-2 text-[11.5px] text-zinc-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={edgeCache}
                disabled={block.submitted}
                onChange={(e) => setEdgeCache(e.target.checked)}
                className="h-3.5 w-3.5 accent-sky-400"
              />
              <span>Purge Edge Cache on deploy</span>
            </label>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between border-t border-white/8 bg-[#0C0C0E] px-3.5 py-2.5">
        {block.submitted ? (
          <div className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-emerald-300">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Env vars encrypted &amp; synced to Vercel ({env} · {region})
          </div>
        ) : (
          <>
            <span className="font-mono text-[10px] text-zinc-500">
              Validated locally before MCP dispatch
            </span>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-md bg-zinc-100 px-3 py-1.5 text-[11.5px] font-semibold text-zinc-950 hover:bg-white transition-colors cursor-pointer"
            >
              <Rocket className="h-3 w-3" />
              Save &amp; Deploy Fix
            </button>
          </>
        )}
      </div>
    </form>
  );
}
