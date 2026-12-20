"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Coins,
  Cpu,
  Download,
  Film,
  ImagePlus,
  Layers,
  Loader2,
  MessageSquare,
  Play,
  Plus,
  Ratio,
  Sliders,
  Sparkles,
  Terminal,
  Upload,
  X,
} from "lucide-react";
import Logo from "@/app/Logo";
import { useStudioController } from "./useStudioController";
import { CURATED_PROMPTS, REAL_VIDEO_SPEC, STYLE_MODIFIERS } from "./studioData";
import { cn } from "./cn";

export function ConceptBWorkspace() {
  const studio = useStudioController();
  const fileRef = useRef<HTMLInputElement>(null);
  const sliderRef = useRef<HTMLDivElement>(null);
  const [activeCategory, setActiveCategory] = useState<string>("All");

  const categories = useMemo(
    () => ["All", ...Array.from(new Set(studio.templates.map((t) => t.category)))],
    [studio.templates]
  );

  const visibleTemplates = useMemo(
    () =>
      activeCategory === "All"
        ? studio.templates
        : studio.templates.filter((t) => t.category === activeCategory),
    [activeCategory, studio.templates]
  );

  const scrollSlider = (dir: -1 | 1) => {
    const el = sliderRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * 340, behavior: "smooth" });
  };

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100 antialiased flex flex-col">
      {/* Structured Workspace Top Bar */}
      <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#0B0B0E]">
        <div className="mx-auto flex h-13 max-w-[1440px] items-center justify-between gap-3 px-4 py-2.5 sm:px-5">
          <div className="flex items-center gap-3 min-w-0">
            <Link href="/studio" className="flex items-center gap-2 shrink-0">
              <Logo size={24} animated={false} />
              <span className="text-[13px] font-semibold tracking-wider text-zinc-100">
                VINSIN
              </span>
              <span className="hidden sm:inline font-mono text-[10px] uppercase tracking-[0.16em] text-zinc-500">
                Studio
              </span>
            </Link>

            <div className="hidden md:inline-flex items-center rounded-lg border border-white/[0.08] bg-[#09090B] p-0.5 text-[11px]">
              <Link
                href="/studio/concept-a"
                className="rounded-md px-2.5 py-1 text-zinc-400 hover:text-zinc-100 transition-colors"
              >
                Concept A · Cinematic
              </Link>
              <span className="rounded-md bg-zinc-800 px-2.5 py-1 font-medium text-zinc-100">
                Concept B · Workspace
              </span>
            </div>
          </div>

          {/* Section Switcher */}
          <nav
            aria-label="Studio sections"
            className="inline-flex items-center rounded-lg border border-white/[0.08] bg-[#09090B] p-0.5"
          >
            {(["ask", "imagine", "build"] as const).map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => studio.setSection(sec)}
                className={cn(
                  "rounded-md px-3 py-1 text-[12px] font-medium capitalize transition-colors",
                  studio.section === sec
                    ? "bg-zinc-800 text-zinc-100"
                    : "text-zinc-500 hover:text-zinc-200"
                )}
              >
                {sec}
              </button>
            ))}
          </nav>

          {/* Right Wallet + Mobile Concept Switch */}
          <div className="flex items-center gap-2 shrink-0">
            <Link
              href="/studio/concept-a"
              className="md:hidden rounded-md border border-white/[0.1] bg-[#121216] px-2.5 py-1 text-[11px] font-medium text-zinc-300"
            >
              Try A
            </Link>
            <Link
              href="/credits"
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.09] bg-[#121216] px-2.5 py-1.5 font-mono text-[11.5px] text-zinc-200 hover:border-white/[0.2] tabular-nums"
            >
              <Coins className="h-3.5 w-3.5 text-emerald-400" />
              <span>${studio.creditsUsd.toFixed(2)}</span>
              <Plus className="h-3 w-3 text-zinc-500" />
            </Link>
          </div>
        </div>
      </header>

      {/* Ask / Build Bridge Views */}
      {studio.section !== "imagine" ? (
        <main className="mx-auto flex flex-1 max-w-xl flex-col items-center justify-center px-6 py-16 text-center space-y-4">
          <div className="grid h-12 w-12 place-items-center rounded-xl border border-white/[0.1] bg-[#121216] text-zinc-200">
            {studio.section === "ask" ? (
              <MessageSquare className="h-5 w-5" />
            ) : (
              <Terminal className="h-5 w-5" />
            )}
          </div>
          <h1 className="text-xl font-semibold text-zinc-100">
            {studio.section === "ask"
              ? "Ask Mode → Vinsin Chat"
              : "Build Mode → Vinsin Coding Workspace"}
          </h1>
          <p className="text-[13px] leading-relaxed text-zinc-400">
            {studio.section === "ask"
              ? "Studio's Ask tab is currently a placeholder in production. Launch Vinsin Chat for full multi-model reasoning, voice, and memory."
              : "Studio's Build tab is currently a placeholder in production. Launch Vinsin Coding for full autonomous builds, CodeMirror 6, and live preview."}
          </p>
          <div className="flex items-center gap-2.5 pt-2">
            <Link
              href={studio.section === "ask" ? "/dashboard" : "/coding"}
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-4 py-2 text-[12.5px] font-semibold text-zinc-950 hover:bg-white"
            >
              <span>Open {studio.section === "ask" ? "Vinsin Chat" : "Vinsin Coding"}</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
            <button
              type="button"
              onClick={() => studio.setSection("imagine")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-4 py-2 text-[12.5px] text-zinc-300 hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Imagine</span>
            </button>
          </div>
        </main>
      ) : (
        /* 2-COLUMN PROFESSIONAL CREATOR WORKSPACE */
        <main className="mx-auto w-full max-w-[1440px] flex-1 grid grid-cols-1 lg:grid-cols-[410px_1fr] divide-y lg:divide-y-0 lg:divide-x divide-white/[0.08]">
          {/* LEFT COLUMN: STRUCTURED COMPOSER & RENDER INSPECTOR */}
          <aside className="bg-[#0B0B0E] p-4 sm:p-5 space-y-5 lg:overflow-y-auto">
            {/* 1. Workflow Selector */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-zinc-500">
                  1 · Workflow
                </label>
                <span className="font-mono text-[10.5px] text-zinc-500">Video · 720p</span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: "text-to-video", label: "Text to Video", icon: Film },
                    { id: "animate-photo", label: "Animate Photo", icon: ImagePlus },
                    { id: "template", label: "Template", icon: Layers },
                  ] as const
                ).map((wf) => {
                  const Icon = wf.icon;
                  const active = studio.workflow === wf.id;
                  return (
                    <button
                      key={wf.id}
                      type="button"
                      onClick={() => studio.setWorkflow(wf.id)}
                      className={cn(
                        "flex flex-col items-center justify-center gap-1.5 rounded-xl border px-2 py-2.5 text-[11.5px] font-medium transition-colors",
                        active
                          ? "border-zinc-200 bg-zinc-100 text-zinc-950"
                          : "border-white/[0.08] bg-[#111114] text-zinc-400 hover:border-white/[0.18] hover:text-zinc-100"
                      )}
                    >
                      <Icon className="h-4 w-4" />
                      <span>{wf.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2. Reference Image Uploader */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-zinc-500">
                  2 · Reference Frame {studio.workflow === "text-to-video" ? "(Optional)" : ""}
                </span>
                {studio.referencePreview && (
                  <button
                    type="button"
                    onClick={() => studio.handlePhotoUpload(null)}
                    className="font-mono text-[10.5px] text-zinc-400 hover:text-white"
                  >
                    Clear
                  </button>
                )}
              </div>

              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                onChange={(e) => studio.handlePhotoUpload(e.target.files?.[0] || null)}
                className="hidden"
              />

              {studio.referencePreview ? (
                <div className="relative overflow-hidden rounded-xl border border-emerald-500/35 bg-[#111114]">
                  <img
                    src={studio.referencePreview}
                    alt="Uploaded reference"
                    className="h-36 w-full object-cover"
                  />
                  <div className="flex items-center justify-between px-3 py-2 font-mono text-[11px] text-zinc-300">
                    <span className="truncate">{studio.referenceName || "reference-frame.jpg"}</span>
                    <button
                      type="button"
                      onClick={() => studio.handlePhotoUpload(null)}
                      aria-label="Remove image"
                      className="rounded p-0.5 text-zinc-400 hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="flex w-full items-center gap-3 rounded-xl border border-dashed border-white/[0.14] bg-[#101013] px-3.5 py-3 text-left hover:border-white/[0.3] transition-colors"
                >
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-white/[0.08] bg-[#16161B] text-zinc-300">
                    <Upload className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[12.5px] font-medium text-zinc-200">
                      Upload still to animate
                    </p>
                    <p className="text-[11px] text-zinc-500">
                      PNG, JPG, or WebP · Uploaded via fal.storage
                    </p>
                  </div>
                </button>
              )}
            </div>

            {/* 3. Prompt & Visual Treatment */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="concept-b-prompt"
                  className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-zinc-500"
                >
                  3 · Scene Prompt
                </label>
                <span className="font-mono text-[10.5px] text-zinc-500 tabular-nums">
                  {studio.prompt.length} / 2000
                </span>
              </div>

              <textarea
                id="concept-b-prompt"
                rows={4}
                maxLength={2000}
                value={studio.prompt}
                onChange={(e) => studio.setPrompt(e.target.value)}
                placeholder="Describe subject, camera trajectory, lighting, and atmosphere…"
                className="w-full resize-none rounded-xl border border-white/[0.1] bg-[#111114] p-3 text-[13px] leading-relaxed text-zinc-100 placeholder:text-zinc-500 focus:border-white/[0.28] focus:outline-none"
              />

              <div className="flex flex-wrap gap-1.5">
                {STYLE_MODIFIERS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => studio.setSelectedStyle(m.id)}
                    className={cn(
                      "rounded-md border px-2 py-1 text-[11px] transition-colors",
                      studio.selectedStyle === m.id
                        ? "border-zinc-200 bg-zinc-800 text-zinc-100"
                        : "border-white/[0.07] bg-[#111114] text-zinc-400 hover:text-zinc-200"
                    )}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 4. Render Parameters & Transparent Cost */}
            <div className="rounded-xl border border-white/[0.08] bg-[#111114] p-3.5 space-y-3">
              <div className="flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-[0.14em] text-zinc-400">
                <Sliders className="h-3.5 w-3.5" />
                <span>4 · Render Settings</span>
              </div>

              {/* Aspect Ratio */}
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: "16:9", label: "16:9 Widescreen", sub: "Cinema / Desktop" },
                    { id: "9:16", label: "9:16 Vertical", sub: "Reels / Mobile" },
                  ] as const
                ).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => studio.setAspectRatio(r.id)}
                    className={cn(
                      "rounded-lg border px-2.5 py-2 text-left transition-colors",
                      studio.aspectRatio === r.id
                        ? "border-zinc-200 bg-zinc-800/90 text-zinc-100"
                        : "border-white/[0.07] bg-[#09090B] text-zinc-400 hover:text-zinc-200"
                    )}
                  >
                    <div className="flex items-center gap-1.5 font-mono text-[11.5px] font-medium">
                      <Ratio className="h-3 w-3" />
                      <span>{r.label}</span>
                    </div>
                    <p className="mt-0.5 text-[10.5px] text-zinc-500">{r.sub}</p>
                  </button>
                ))}
              </div>

              {/* Real Model & Cost Transparency */}
              <div className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.06] bg-[#09090B] px-3 font-mono text-[11px]">
                <div className="flex items-center justify-between py-2">
                  <span className="flex items-center gap-1.5 text-zinc-500">
                    <Cpu className="h-3 w-3" />
                    Model
                  </span>
                  <span className="text-zinc-200 truncate max-w-[200px]">{studio.modelId}</span>
                </div>
                <div className="flex items-center justify-between py-2">
                  <span className="text-zinc-500">Output</span>
                  <span className="text-zinc-300">{REAL_VIDEO_SPEC}</span>
                </div>
                <div className="flex items-center justify-between py-2 tabular-nums">
                  <span className="text-zinc-500">Render Cost</span>
                  <span className="text-emerald-400 font-semibold">
                    ${studio.costUsd.toFixed(2)} / video
                  </span>
                </div>
              </div>
            </div>

            {/* Error Feedback */}
            {studio.error && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/[0.08] p-3 text-[12px] text-amber-200 space-y-2">
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                  <span>{studio.error}</span>
                </div>
              </div>
            )}

            {/* Primary Submit + Isolated Demo Trigger */}
            <div className="space-y-2">
              <button
                type="button"
                disabled={studio.generating || !studio.prompt.trim()}
                onClick={() => void studio.submitGeneration()}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-100 py-3 text-[13px] font-semibold text-zinc-950 hover:bg-white disabled:opacity-35 transition-colors"
              >
                {studio.generating ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                <span>
                  {studio.generating
                    ? "Queuing Render…"
                    : `Generate Video · $${studio.costUsd.toFixed(2)}`}
                </span>
              </button>

              {!studio.isAuthenticated && (
                <button
                  type="button"
                  disabled={studio.generating}
                  onClick={studio.runIsolatedDemoQueue}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-[#111114] py-2 font-mono text-[11.5px] text-zinc-300 hover:border-white/[0.22] hover:text-white disabled:opacity-40 transition-colors"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>Test Isolated Demo Queue (No Charge)</span>
                </button>
              )}
            </div>
          </aside>

          {/* RIGHT COLUMN: LARGE ANIMATED TEMPLATE SLIDER + LIVE RENDER QUEUE */}
          <section className="min-w-0 p-4 sm:p-6 space-y-8 lg:overflow-y-auto">
            {/* 1. SOPHISTICATED ANIMATED TEMPLATE BROWSER */}
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-zinc-100">
                    Visual Templates
                  </h1>
                  <p className="text-[12.5px] text-zinc-500">
                    Select any template to pre-configure prompt, framing, and visual direction.
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => scrollSlider(-1)}
                    aria-label="Scroll templates left"
                    className="grid h-8 w-8 place-items-center rounded-lg border border-white/[0.09] bg-[#111114] text-zinc-300 hover:bg-zinc-800 hover:text-white transition-colors"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => scrollSlider(1)}
                    aria-label="Scroll templates right"
                    className="grid h-8 w-8 place-items-center rounded-lg border border-white/[0.09] bg-[#111114] text-zinc-300 hover:bg-zinc-800 hover:text-white transition-colors"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Category Filter Strip */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setActiveCategory(cat)}
                    className={cn(
                      "shrink-0 rounded-lg border px-3 py-1 text-[12px] font-medium transition-colors",
                      activeCategory === cat
                        ? "border-zinc-200 bg-zinc-100 text-zinc-950"
                        : "border-white/[0.08] bg-[#111114] text-zinc-400 hover:text-zinc-100"
                    )}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              {/* Large High-Resolution Horizontal Slider */}
              <div
                ref={sliderRef}
                className="flex gap-4 overflow-x-auto pb-3 snap-x snap-mandatory no-scrollbar"
              >
                {visibleTemplates.map((tpl) => {
                  const fullIndex = studio.templates.findIndex((t) => t.id === tpl.id);
                  const isSelected = studio.activeTemplate.id === tpl.id && studio.prompt === tpl.prompt;
                  return (
                    <motion.article
                      key={tpl.id}
                      whileHover={{ y: -2 }}
                      transition={{ duration: 0.2 }}
                      className={cn(
                        "group snap-start shrink-0 w-[300px] sm:w-[360px] overflow-hidden rounded-2xl border bg-[#111114] flex flex-col",
                        isSelected ? "border-emerald-400/60" : "border-white/[0.08] hover:border-white/[0.2]"
                      )}
                    >
                      <div className="relative aspect-[16/10] w-full overflow-hidden bg-black">
                        <img
                          src={tpl.heroImage}
                          alt={tpl.label}
                          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent" />
                        <div className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-md border border-white/[0.14] bg-black/70 px-2 py-0.5 font-mono text-[10px] text-zinc-200 backdrop-blur">
                          <span>{tpl.category}</span>
                          <span className="text-zinc-500">·</span>
                          <span>{tpl.recommendedRatio}</span>
                        </div>
                        <div className="absolute inset-x-3.5 bottom-3">
                          <h3 className="text-[15px] font-semibold text-white">{tpl.label}</h3>
                          <p className="text-[11.5px] text-zinc-300">{tpl.tagline}</p>
                        </div>
                      </div>

                      <div className="flex flex-1 flex-col justify-between gap-3 p-3.5">
                        <p className="text-[12px] leading-relaxed text-zinc-400 line-clamp-2">
                          {tpl.description}
                        </p>
                        <div className="flex items-center justify-between pt-1">
                          <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                            {tpl.durationLabel} · ${tpl.creditsUsd.toFixed(2)}
                          </span>
                          <button
                            type="button"
                            onClick={() => studio.applyTemplateToComposer(tpl, fullIndex)}
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-semibold transition-colors",
                              isSelected
                                ? "border border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                                : "bg-zinc-100 text-zinc-950 hover:bg-white"
                            )}
                          >
                            {isSelected ? (
                              <>
                                <Check className="h-3.5 w-3.5" />
                                <span>Loaded</span>
                              </>
                            ) : (
                              <span>Load Template</span>
                            )}
                          </button>
                        </div>
                      </div>
                    </motion.article>
                  );
                })}
              </div>
            </div>

            {/* Quick Starter Prompts */}
            <div className="space-y-2">
              <p className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-zinc-500">
                Starter Prompts
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {CURATED_PROMPTS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => {
                      studio.setWorkflow("text-to-video");
                      studio.setPrompt(item);
                    }}
                    className="rounded-xl border border-white/[0.07] bg-[#101013] px-3.5 py-2.5 text-left text-[12px] leading-snug text-zinc-300 hover:border-white/[0.18] hover:text-white transition-colors"
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>

            {/* 2. LIVE OUTPUT & RENDER QUEUE */}
            <div className="space-y-3.5">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-[15px] font-semibold text-zinc-100">
                    Output Queue &amp; Library
                  </h2>
                  <p className="text-[12px] text-zinc-500">
                    {studio.isAuthenticated
                      ? "Live jobs from /api/v1/video/history"
                      : "Isolated demo output · Sign in for real SuperVinsin renders"}
                  </p>
                </div>
                <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                  {studio.jobs.length} total
                </span>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                {studio.jobs.map((job) => (
                  <div
                    key={job.id}
                    className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#111114]"
                  >
                    <div className="relative aspect-video bg-black">
                      {job.status === "completed" && job.video_url ? (
                        <video
                          src={job.video_url}
                          poster={job.thumbnail_url ?? undefined}
                          controls
                          loop
                          muted
                          playsInline
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full flex-col items-center justify-center gap-2 bg-[#09090B]">
                          <Loader2 className="h-5 w-5 animate-spin text-zinc-200" />
                          <span className="font-mono text-[11px] text-zinc-400">
                            {job.status === "queued" ? "Queued…" : "Rendering 720p…"}
                          </span>
                        </div>
                      )}
                      {job.isDemoPreview && (
                        <span className="absolute left-2.5 top-2.5 rounded border border-white/[0.14] bg-black/75 px-2 py-0.5 font-mono text-[10px] text-zinc-300">
                          Demo Preview
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-3 p-3">
                      <p className="line-clamp-2 text-[12px] text-zinc-300">{job.prompt}</p>
                      {job.status === "completed" && job.video_url && (
                        <a
                          href={job.video_url}
                          download
                          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-white/[0.1] px-2 py-1 font-mono text-[10.5px] text-zinc-300 hover:bg-zinc-800 hover:text-white"
                        >
                          <Download className="h-3 w-3" />
                          <span>Save</span>
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </main>
      )}
    </div>
  );
}
