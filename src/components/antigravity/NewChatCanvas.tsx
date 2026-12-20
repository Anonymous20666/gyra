"use client";

import { Folder, Globe, Layers, Monitor, Sparkles, Wallet } from "lucide-react";
import type { ContextTag } from "@/src/lib/demoTypes";
import { useCodingStore } from "@/src/lib/workspaceStore";
import { ActionHint } from "./ActionHint";

const STARTER_CARDS = [
  {
    id: "st-landing",
    title: "Product Landing Page",
    subtitle: "Clean hero, pricing tiers, and interactive FAQ",
    prompt: "Build a clean, responsive SaaS product landing page with pricing tiers and an interactive FAQ section",
    Icon: Layers,
    hint: "Creates a live clickable website preview you can customize in plain English.",
  },
  {
    id: "st-portfolio",
    title: "Personal Portfolio",
    subtitle: "Project showcase cards, bio, and contact form",
    prompt: "Build a minimalist personal portfolio website with a project grid, about section, and working contact form",
    Icon: Globe,
    hint: "Scaffolds a full portfolio app with responsive mobile and desktop layout.",
  },
  {
    id: "st-tracker",
    title: "Expense & Budget Tracker",
    subtitle: "Add transactions, categories, and live monthly totals",
    prompt: "Build an interactive personal expense tracker where I can add expenses, filter by category, and see live totals",
    Icon: Wallet,
    hint: "Builds a working interactive tool with instant calculations in the live preview.",
  },
  {
    id: "st-compare",
    title: "Compare 2 Designs Side-by-Side",
    subtitle: "Let two AI coders build separate versions to pick from",
    prompt: "Build an interactive pricing calculator with annual toggle and instant quote breakdown",
    enableDual: true,
    Icon: Sparkles,
    hint: "Turns on Compare 2 (Option A vs Option B) so you test two live previews and pick the best one.",
  },
];

/**
 * Calm, mature "New Conversation" empty canvas matching Antigravity Screenshot 5.
 * Gives complete beginners effortless 1-click starting points while staying understated
 * and uncluttered for senior engineers.
 */
export function NewChatCanvas({
  onPickPrompt,
}: {
  onPickPrompt: (prompt: string, tags: ContextTag[]) => void;
}) {
  const vpsProjects = useCodingStore((s) => s.vpsProjects);
  const activeProjectId = useCodingStore((s) => s.activeProjectId);
  const experienceMode = useCodingStore((s) => s.experienceMode);
  const setExperienceMode = useCodingStore((s) => s.setExperienceMode);
  const setDualMode = useCodingStore((s) => s.setDualMode);

  const activeProj = vpsProjects.find((p) => p.id === activeProjectId) ?? vpsProjects[0];

  return (
    <div className="flex min-h-full flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-[640px] space-y-7 text-center">
        {/* Subtle monochrome Vinsin emblem + calm greeting (Screenshot 5) */}
        <div className="space-y-3">
          <div className="mx-auto grid h-11 w-11 place-items-center rounded-2xl border border-white/[0.08] bg-[#141418] font-mono text-[18px] font-semibold text-zinc-200 shadow-inner">
            G
          </div>
          <h1 className="text-[22px] sm:text-[25px] font-medium tracking-tight text-zinc-100">
            What are we building next?
          </h1>
          <p className="mx-auto max-w-md text-[13px] leading-relaxed text-zinc-500">
            Describe your app, feature, or fix in plain English. Hover or press-and-hold any control anytime to see what it does.
          </p>
        </div>

        {/* 4 Subtle Tactile Starter Cards */}
        <div className="grid grid-cols-1 gap-2.5 text-left sm:grid-cols-2">
          {STARTER_CARDS.map(({ id, title, subtitle, prompt, Icon, hint, enableDual }) => (
            <ActionHint
              key={id}
              title={title}
              description={hint}
              side="top"
              className="w-full"
            >
              <button
                type="button"
                onClick={() => {
                  if (enableDual) setDualMode(true);
                  onPickPrompt(prompt, []);
                }}
                className="group flex w-full items-start gap-3 rounded-xl border border-white/[0.07] bg-[#111114] px-3.5 py-3 text-left hover:border-white/16 hover:bg-[#17171C] active:scale-[0.99] transition-all cursor-pointer"
              >
                <div className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-white/[0.08] bg-[#18181D] text-zinc-400 group-hover:text-zinc-100 transition-colors">
                  <Icon className="h-3.5 w-3.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[12.5px] font-medium text-zinc-200 group-hover:text-white">
                    {title}
                  </div>
                  <p className="mt-0.5 text-[11px] leading-snug text-zinc-500">
                    {subtitle}
                  </p>
                </div>
              </button>
            </ActionHint>
          ))}
        </div>

        {/* Clean Pre-Chat Context Strip matching Screenshot 5 bottom rail */}
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1 font-mono text-[11px] text-zinc-500">
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.06] bg-[#111114] px-2.5 py-1">
            <Monitor className="h-3 w-3 text-emerald-400" />
            Live VPS
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.06] bg-[#111114] px-2.5 py-1">
            <Folder className="h-3 w-3 text-sky-400" />
            {activeProj?.name ?? "gyra-starter"}
          </span>
          <button
            type="button"
            onClick={() => setExperienceMode(experienceMode === "simple" ? "pro" : "simple")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#111114] px-2.5 py-1 text-zinc-300 hover:border-white/18 hover:bg-[#18181D] cursor-pointer"
          >
            <Sparkles className="h-3 w-3 text-zinc-400" />
            {experienceMode === "simple" ? "Simple Mode (click for Pro)" : "Pro IDE Mode"}
          </button>
        </div>
      </div>
    </div>
  );
}
