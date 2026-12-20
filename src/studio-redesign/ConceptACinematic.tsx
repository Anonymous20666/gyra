"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Coins,
  Download,
  Film,
  ImagePlus,
  Layers,
  Loader2,
  MessageSquare,
  Play,
  Plus,
  Ratio,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  Upload,
  X,
} from "lucide-react";
import Logo from "@/app/Logo";
import { useStudioController } from "./useStudioController";
import { CURATED_PROMPTS, REAL_VIDEO_SPEC, STYLE_MODIFIERS } from "./studioData";
import { cn } from "./cn";

export function ConceptACinematic() {
  const studio = useStudioController();
  const fileRef = useRef<HTMLInputElement>(null);
  const [showBefore, setShowBefore] = useState(false);

  const tpl = studio.activeTemplate;
  const total = studio.templates.length;

  const goPrev = () => {
    setShowBefore(false);
    studio.setSelectedTemplateIndex((studio.selectedTemplateIndex - 1 + total) % total);
  };

  const goNext = () => {
    setShowBefore(false);
    studio.setSelectedTemplateIndex((studio.selectedTemplateIndex + 1) % total);
  };

  return (
    <div className="min-h-screen bg-[#060608] text-zinc-100 antialiased selection:bg-zinc-200 selection:text-zinc-950">
      {/* Minimal Cinematic Top Bar */}
      <header className="sticky top-0 z-40 border-b border-white/[0.07] bg-[#060608]/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1380px] items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <Link href="/studio" className="flex items-center gap-2.5 shrink-0">
              <Logo size={24} animated={false} />
              <span className="text-[13px] font-semibold tracking-[0.18em] text-zinc-100">
                VINSIN
              </span>
              <span className="hidden sm:inline font-mono text-[10px] tracking-[0.2em] text-zinc-500">
                STUDIO
              </span>
            </Link>

            {/* Concept A / B Comparison Switcher */}
            <div className="hidden md:inline-flex items-center rounded-full border border-white/[0.08] bg-[#0D0D10] p-0.5 text-[11px]">
              <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 font-medium text-zinc-950">
                Concept A · Cinematic
              </span>
              <Link
                href="/studio/concept-b"
                className="rounded-full px-2.5 py-0.5 text-zinc-400 hover:text-zinc-100 transition-colors"
              >
                Concept B · Workspace
              </Link>
            </div>
          </div>

          {/* Real Studio Section Switcher: Ask | Imagine | Build */}
          <nav
            aria-label="Studio sections"
            className="flex items-center gap-1 rounded-full border border-white/[0.08] bg-[#0D0D10] p-0.5"
          >
            {(["ask", "imagine", "build"] as const).map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => studio.setSection(sec)}
                className={cn(
                  "rounded-full px-3.5 py-1 text-[12px] font-medium capitalize transition-colors",
                  studio.section === sec
                    ? "bg-zinc-100 text-zinc-950"
                    : "text-zinc-400 hover:text-zinc-100"
                )}
              >
                {sec}
              </button>
            ))}
          </nav>

          {/* Right: Credits Wallet + Mobile Concept Switch */}
          <div className="flex items-center gap-2 shrink-0">
            <Link
              href="/studio/concept-b"
              className="md:hidden rounded-full border border-white/[0.1] bg-[#101014] px-2.5 py-1 text-[11px] font-medium text-zinc-300"
            >
              Try B
            </Link>
            <Link
              href="/credits"
              className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.1] bg-[#101014] px-3 py-1.5 font-mono text-[11.5px] text-zinc-200 hover:border-white/[0.22] transition-colors tabular-nums"
            >
              <Coins className="h-3.5 w-3.5 text-zinc-400" />
              <span>${studio.creditsUsd.toFixed(2)}</span>
              <Plus className="h-3 w-3 text-zinc-500" />
            </Link>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-[1380px] px-4 sm:px-6 pt-5 pb-40">
        {studio.section === "ask" && (
          <section className="mx-auto max-w-2xl py-16 text-center space-y-5">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-white/[0.1] bg-[#101014] text-zinc-200">
              <MessageSquare className="h-5 w-5" />
            </div>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
              Vinsin Ask lives in Chat
            </h1>
            <p className="text-[14px] leading-relaxed text-zinc-400">
              In the current Studio codebase, the Ask tab is a placeholder while full multi-model reasoning, voice, and memory live in Vinsin Dashboard. Open Ask directly or switch back to Imagine.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <Link
                href="/dashboard"
                className="inline-flex items-center gap-2 rounded-full bg-zinc-100 px-5 py-2.5 text-[13px] font-semibold text-zinc-950 hover:bg-white transition-colors"
              >
                <span>Open Vinsin Chat</span>
                <ArrowUpRight className="h-4 w-4" />
              </Link>
              <button
                type="button"
                onClick={() => studio.setSection("imagine")}
                className="inline-flex items-center gap-2 rounded-full border border-white/[0.12] px-5 py-2.5 text-[13px] font-medium text-zinc-300 hover:text-white transition-colors"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Return to Imagine</span>
              </button>
            </div>
          </section>
        )}

        {studio.section === "build" && (
          <section className="mx-auto max-w-2xl py-16 text-center space-y-5">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-white/[0.1] bg-[#101014] text-zinc-200">
              <Terminal className="h-5 w-5" />
            </div>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
              Vinsin Build lives in the Coding Workspace
            </h1>
            <p className="text-[14px] leading-relaxed text-zinc-400">
              The Build tab in production Studio is currently unimplemented, while full autonomous coding, CodeMirror 6, live browser QA, and E2B execution live at /coding.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <Link
                href="/coding"
                className="inline-flex items-center gap-2 rounded-full bg-zinc-100 px-5 py-2.5 text-[13px] font-semibold text-zinc-950 hover:bg-white transition-colors"
              >
                <span>Launch Vinsin Coding</span>
                <ArrowUpRight className="h-4 w-4" />
              </Link>
              <button
                type="button"
                onClick={() => studio.setSection("imagine")}
                className="inline-flex items-center gap-2 rounded-full border border-white/[0.12] px-5 py-2.5 text-[13px] font-medium text-zinc-300 hover:text-white transition-colors"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Return to Imagine</span>
              </button>
            </div>
          </section>
        )}

        {studio.section === "imagine" && (
          <div className="space-y-10">
            {/* 1. IMMERSIVE CINEMATIC HERO TEMPLATE SHOWCASE */}
            <section aria-label="Featured Creative Templates" className="space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="font-mono text-[10.5px] uppercase tracking-[0.2em] text-zinc-500">
                    Imagine · Motion &amp; Photo Animation
                  </p>
                  <h1 className="mt-1 text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-50">
                    Direct scenes with studio precision
                  </h1>
                </div>

                {/* Workflow Quick Pills */}
                <div className="flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-[#0D0D10] p-1">
                  {(
                    [
                      { id: "template", label: "Templates", icon: Layers },
                      { id: "animate-photo", label: "Animate Photo", icon: ImagePlus },
                      { id: "text-to-video", label: "Text to Video", icon: Film },
                    ] as const
                  ).map((wf) => {
                    const Icon = wf.icon;
                    return (
                      <button
                        key={wf.id}
                        type="button"
                        onClick={() => {
                          studio.setWorkflow(wf.id);
                          if (wf.id === "animate-photo" && !studio.referencePreview) {
                            fileRef.current?.click();
                          }
                        }}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-medium transition-colors",
                          studio.workflow === wf.id
                            ? "bg-zinc-100 text-zinc-950"
                            : "text-zinc-400 hover:text-zinc-100"
                        )}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        <span>{wf.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Giant Swipeable / Draggable Widescreen Hero Stage */}
              <div className="relative h-[420px] sm:h-[500px] lg:h-[540px] w-full overflow-hidden rounded-3xl border border-white/[0.09] bg-[#0B0B0E]">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={`${tpl.id}-${showBefore ? "before" : "after"}`}
                    initial={{ opacity: 0.35, scale: 1.03 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0.25, scale: 0.99 }}
                    transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                    drag="x"
                    dragConstraints={{ left: 0, right: 0 }}
                    dragElastic={0.14}
                    onDragEnd={(_, info) => {
                      if (info.offset.x < -60) goNext();
                      else if (info.offset.x > 60) goPrev();
                    }}
                    className="absolute inset-0 cursor-grab active:cursor-grabbing"
                  >
                    <img
                      src={showBefore ? tpl.beforeImage : tpl.heroImage}
                      alt={tpl.label}
                      className="h-full w-full object-cover select-none pointer-events-none"
                    />
                  </motion.div>
                </AnimatePresence>

                {/* Controlled Cinematic Vignette for crisp legibility */}
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#060608] via-[#060608]/35 to-transparent" />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#060608]/75 via-transparent to-transparent" />

                {/* Top Controls inside Hero */}
                <div className="absolute inset-x-4 top-4 sm:inset-x-6 sm:top-6 flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-2 rounded-full border border-white/[0.12] bg-[#060608]/75 px-3 py-1 backdrop-blur-md">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    <span className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-zinc-200">
                      {tpl.category}
                    </span>
                    <span className="text-zinc-600">·</span>
                    <span className="font-mono text-[10.5px] text-zinc-400">
                      {tpl.durationLabel}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowBefore((v) => !v)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[11px] backdrop-blur-md transition-colors",
                        showBefore
                          ? "border-zinc-200 bg-zinc-100 text-zinc-950 font-semibold"
                          : "border-white/[0.14] bg-[#060608]/75 text-zinc-200 hover:border-white/[0.3]"
                      )}
                    >
                      <SlidersHorizontal className="h-3 w-3" />
                      <span>{showBefore ? "Viewing Source Still" : "Compare Source"}</span>
                    </button>

                    <div className="hidden sm:flex items-center gap-1">
                      <button
                        type="button"
                        onClick={goPrev}
                        aria-label="Previous template"
                        className="grid h-8 w-8 place-items-center rounded-full border border-white/[0.14] bg-[#060608]/75 text-zinc-200 backdrop-blur-md hover:bg-zinc-100 hover:text-zinc-950 transition-colors"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={goNext}
                        aria-label="Next template"
                        className="grid h-8 w-8 place-items-center rounded-full border border-white/[0.14] bg-[#060608]/75 text-zinc-200 backdrop-blur-md hover:bg-zinc-100 hover:text-zinc-950 transition-colors"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Bottom Editorial Metadata & Direct Action */}
                <div className="absolute inset-x-4 bottom-5 sm:inset-x-8 sm:bottom-8 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  <div className="max-w-xl space-y-2">
                    <p className="font-mono text-[11px] text-zinc-400">
                      {String(studio.selectedTemplateIndex + 1).padStart(2, "0")} /{" "}
                      {String(total).padStart(2, "0")} · {tpl.tagline}
                    </p>
                    <h2 className="text-2xl sm:text-4xl font-semibold tracking-tight text-white">
                      {tpl.label}
                    </h2>
                    <p className="text-[13px] sm:text-[14px] leading-relaxed text-zinc-300">
                      {tpl.description}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => studio.applyTemplateToComposer(tpl)}
                      className="inline-flex items-center gap-2 rounded-full bg-zinc-100 px-5 py-2.5 text-[13px] font-semibold text-zinc-950 hover:bg-white transition-colors"
                    >
                      <Sparkles className="h-4 w-4" />
                      <span>Use Template · ${tpl.creditsUsd.toFixed(2)}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => fileRef.current?.click()}
                      className="inline-flex items-center gap-2 rounded-full border border-white/[0.18] bg-[#060608]/70 px-4 py-2.5 text-[13px] font-medium text-zinc-100 backdrop-blur-md hover:bg-white/[0.1] transition-colors"
                    >
                      <Upload className="h-4 w-4" />
                      <span>Attach Photo</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Animated Horizontal Filmstrip Carousel */}
              <div className="flex items-center gap-3 overflow-x-auto pb-2 no-scrollbar">
                {studio.templates.map((item, idx) => {
                  const active = idx === studio.selectedTemplateIndex;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setShowBefore(false);
                        studio.setSelectedTemplateIndex(idx);
                      }}
                      className={cn(
                        "group relative shrink-0 w-[210px] sm:w-[250px] aspect-[16/10] overflow-hidden rounded-2xl border text-left transition-all",
                        active
                          ? "border-zinc-100 ring-1 ring-zinc-100/40"
                          : "border-white/[0.08] opacity-70 hover:opacity-100 hover:border-white/[0.22]"
                      )}
                    >
                      <img
                        src={item.heroImage}
                        alt={item.label}
                        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-transparent" />
                      <div className="absolute inset-x-3 bottom-2.5">
                        <p className="font-mono text-[9.5px] uppercase tracking-wider text-zinc-400">
                          {item.category}
                        </p>
                        <p className="truncate text-[13px] font-medium text-white">
                          {item.label}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 2. ANIMATE YOUR STILL + STYLE TREATMENT STRIP */}
            <section className="grid gap-4 md:grid-cols-12">
              <div className="md:col-span-5 rounded-2xl border border-white/[0.08] bg-[#0C0C0F] p-4 flex items-center gap-4">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => studio.handlePhotoUpload(e.target.files?.[0] || null)}
                  className="hidden"
                />
                {studio.referencePreview ? (
                  <div className="relative h-20 w-24 shrink-0 overflow-hidden rounded-xl border border-white/[0.15]">
                    <img
                      src={studio.referencePreview}
                      alt="Uploaded reference"
                      className="h-full w-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => studio.handlePhotoUpload(null)}
                      aria-label="Remove reference photo"
                      className="absolute right-1.5 top-1.5 grid h-5 w-5 place-items-center rounded-full bg-black/80 text-white"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="flex h-20 w-24 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-white/[0.16] bg-[#09090B] text-zinc-400 hover:border-white/[0.35] hover:text-zinc-100 transition-colors"
                  >
                    <ImagePlus className="h-5 w-5" />
                    <span className="font-mono text-[10px]">Upload</span>
                  </button>
                )}

                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-medium text-zinc-100">
                    {studio.referencePreview ? "Reference frame attached" : "Animate your own photo"}
                  </p>
                  <p className="mt-0.5 text-[12px] text-zinc-400">
                    {studio.referenceName
                      ? `${studio.referenceName} — uploads to fal storage on render`
                      : "Attach any still image to turn it into a 5s 720p motion sequence."}
                  </p>
                </div>
              </div>

              <div className="md:col-span-7 rounded-2xl border border-white/[0.08] bg-[#0C0C0F] p-4 flex flex-col justify-between gap-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-medium text-zinc-100">
                    Visual Treatment
                  </span>
                  <span className="font-mono text-[10.5px] text-zinc-500">
                    {studio.modelId} · {REAL_VIDEO_SPEC}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {STYLE_MODIFIERS.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => studio.setSelectedStyle(m.id)}
                      className={cn(
                        "rounded-full border px-3 py-1 text-[11.5px] transition-colors",
                        studio.selectedStyle === m.id
                          ? "border-zinc-100 bg-zinc-100 text-zinc-950 font-medium"
                          : "border-white/[0.09] bg-[#09090B] text-zinc-400 hover:text-zinc-100"
                      )}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* Error Banner (Honest Auth / API Feedback) */}
            {studio.error && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/[0.07] px-4 py-3 text-[12.5px] text-amber-200">
                <div className="flex items-center gap-2.5">
                  <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" />
                  <span>{studio.error}</span>
                </div>
                <button
                  type="button"
                  onClick={studio.runIsolatedDemoQueue}
                  className="shrink-0 rounded-full border border-amber-400/40 bg-amber-400/15 px-3 py-1 font-mono text-[11px] font-semibold text-amber-100 hover:bg-amber-400/25"
                >
                  Preview Demo Queue
                </button>
              </div>
            )}

            {/* 3. GENERATION REEL */}
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-[16px] font-semibold text-zinc-100">Your Reel</h2>
                  <p className="text-[12px] text-zinc-500">
                    {studio.isAuthenticated
                      ? "Synced with your Vinsin video history"
                      : "Isolated demo preview reel · Sign in for real renders"}
                  </p>
                </div>
                <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                  {studio.jobs.length} {studio.jobs.length === 1 ? "clip" : "clips"}
                </span>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                {studio.jobs.map((job) => (
                  <article
                    key={job.id}
                    className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0C0C0F]"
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
                        <div className="flex h-full flex-col items-center justify-center gap-2.5 bg-[#09090B]">
                          <Loader2 className="h-6 w-6 animate-spin text-zinc-200" />
                          <span className="font-mono text-[11px] text-zinc-400">
                            {job.status === "queued" ? "Queued on fal.ai…" : "Rendering 720p frames…"}
                          </span>
                        </div>
                      )}
                      {job.isDemoPreview && (
                        <span className="absolute left-3 top-3 rounded-full border border-white/[0.15] bg-black/75 px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-zinc-300 backdrop-blur">
                          Demo Preview
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-3 p-3.5">
                      <p className="line-clamp-2 text-[12.5px] text-zinc-300">{job.prompt}</p>
                      {job.status === "completed" && job.video_url && (
                        <a
                          href={job.video_url}
                          download
                          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-white/[0.1] px-2.5 py-1 font-mono text-[11px] text-zinc-300 hover:bg-white/[0.08] hover:text-white"
                        >
                          <Download className="h-3 w-3" />
                          <span>MP4</span>
                        </a>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </section>
          </div>
        )}
      </main>

      {/* FLOATING CINEMATIC DIRECTOR BAR */}
      {studio.section === "imagine" && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.08] bg-[#060608]/95 backdrop-blur-xl px-3 sm:px-6 py-3">
          <div className="mx-auto max-w-4xl space-y-2">
            {!studio.prompt && (
              <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
                {CURATED_PROMPTS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => studio.setPrompt(s)}
                    className="shrink-0 rounded-full border border-white/[0.08] bg-[#0E0E12] px-3 py-1 text-[11.5px] text-zinc-400 hover:border-white/[0.2] hover:text-zinc-100 transition-colors"
                  >
                    {s.slice(0, 56)}…
                  </button>
                ))}
              </div>
            )}

            <div className="rounded-2xl border border-white/[0.12] bg-[#0E0E12] p-2.5 flex flex-col gap-2">
              <div className="flex items-center gap-2.5 px-1">
                <input
                  type="text"
                  value={studio.prompt}
                  onChange={(e) => studio.setPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void studio.submitGeneration();
                  }}
                  placeholder="Describe the scene, camera movement, and lighting…"
                  className="min-w-0 flex-1 bg-transparent text-[14px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px] transition-colors",
                      studio.referencePreview
                        ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                        : "border-white/[0.09] bg-[#141418] text-zinc-300 hover:text-white"
                    )}
                  >
                    <ImagePlus className="h-3 w-3" />
                    <span>{studio.referencePreview ? "Photo Attached" : "Photo"}</span>
                  </button>

                  {/* Real backend aspectRatio selector (16:9 | 9:16) */}
                  <div className="inline-flex items-center rounded-full border border-white/[0.09] bg-[#141418] p-0.5 font-mono text-[11px]">
                    {(["16:9", "9:16"] as const).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => studio.setAspectRatio(r)}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full px-2 py-0.5 transition-colors",
                          studio.aspectRatio === r
                            ? "bg-zinc-100 text-zinc-950 font-semibold"
                            : "text-zinc-400 hover:text-zinc-100"
                        )}
                      >
                        <Ratio className="h-2.5 w-2.5" />
                        <span>{r}</span>
                      </button>
                    ))}
                  </div>

                  <span className="hidden sm:inline-flex items-center gap-1 rounded-full border border-white/[0.07] bg-[#141418] px-2.5 py-1 font-mono text-[11px] text-zinc-400 tabular-nums">
                    <span>720p</span>
                    <span className="text-zinc-600">·</span>
                    <span>${studio.costUsd.toFixed(2)}</span>
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {!studio.isAuthenticated && (
                    <button
                      type="button"
                      disabled={studio.generating}
                      onClick={studio.runIsolatedDemoQueue}
                      className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.12] px-3 py-1.5 font-mono text-[11px] text-zinc-300 hover:text-white disabled:opacity-40"
                    >
                      <Play className="h-3 w-3" />
                      <span>Demo</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={studio.generating || !studio.prompt.trim()}
                    onClick={() => void studio.submitGeneration()}
                    className="inline-flex items-center gap-1.5 rounded-full bg-zinc-100 px-4 py-1.5 text-[12.5px] font-semibold text-zinc-950 hover:bg-white disabled:opacity-35 transition-colors"
                  >
                    {studio.generating ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ArrowRight className="h-3.5 w-3.5" />
                    )}
                    <span>Generate</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
