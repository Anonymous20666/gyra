"use client";

import {
  CheckCircle2,
  Circle,
  Loader2,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import type { QaVerificationBlock } from "@/src/lib/demoTypes";

export function QaVerificationCard({ block }: { block: QaVerificationBlock }) {
  const passed = block.checks.filter((c) => c.status === "passed").length;
  const total = block.checks.length;

  const badgeClass =
    block.overallStatus === "passed"
      ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-300"
      : block.overallStatus === "failed"
        ? "border-rose-500/35 bg-rose-500/12 text-rose-300"
        : block.overallStatus === "healing"
          ? "border-amber-500/35 bg-amber-500/12 text-amber-300"
          : "border-sky-500/35 bg-sky-500/12 text-sky-300";

  const badgeText =
    block.overallStatus === "passed"
      ? `${passed}/${total} E2E Checks Passed`
      : block.overallStatus === "failed"
        ? "Regression Detected (500)"
        : block.overallStatus === "healing"
          ? "Auto-Patching & Re-Testing"
          : "Running Browser QA";

  return (
    <div
      className={`rounded-lg border overflow-hidden transition-colors ${
        block.overallStatus === "passed"
          ? "border-emerald-500/30 bg-[#0F1412]"
          : block.overallStatus === "failed"
            ? "border-rose-500/30 bg-[#150F11]"
            : "border-white/10 bg-[#111113]"
      }`}
    >
      <div className="flex items-center justify-between gap-2 border-b border-white/8 px-3.5 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <ShieldCheck
            className={`h-3.5 w-3.5 shrink-0 ${
              block.overallStatus === "passed"
                ? "text-emerald-400"
                : block.overallStatus === "failed"
                  ? "text-rose-400"
                  : "text-sky-400"
            }`}
          />
          <h4 className="truncate text-[12.5px] font-semibold text-zinc-100">
            {block.title}
          </h4>
        </div>
        <span
          className={`shrink-0 rounded border px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums ${badgeClass}`}
        >
          {badgeText}
        </span>
      </div>

      <ul className="divide-y divide-white/[0.05]">
        {block.checks.map((check) => (
          <li key={check.id} className="flex items-start justify-between gap-2 px-3.5 py-2 text-[11.5px]">
            <div className="flex items-start gap-2 min-w-0">
              <span className="mt-0.5 shrink-0">
                {check.status === "passed" ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                ) : check.status === "failed" ? (
                  <XCircle className="h-3.5 w-3.5 text-rose-400" />
                ) : check.status === "running" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
                ) : (
                  <Circle className="h-3.5 w-3.5 text-zinc-600" />
                )}
              </span>
              <div className="min-w-0">
                <div className="font-medium text-zinc-200">{check.name}</div>
                <div
                  className={`font-mono text-[10.5px] mt-0.5 ${
                    check.status === "failed" ? "text-rose-300" : "text-zinc-500"
                  }`}
                >
                  {check.detail}
                </div>
              </div>
            </div>
            {check.durationMs !== undefined && (
              <span className="shrink-0 font-mono text-[10px] text-zinc-500 tabular-nums">
                {check.durationMs}ms
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
