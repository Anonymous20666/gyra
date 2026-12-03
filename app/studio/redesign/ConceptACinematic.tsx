"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Coins,
  Download,
  Film,
  ImagePlus,
  Layers,
  Loader2,
  Play,
  Plus,
  RectangleHorizontal,
  RectangleVertical,
  Upload,
  Wand2,
  X,
} from "lucide-react";
import GyraMark from "@/app/components/GyraMark";
import {
  PROMPT_STARTERS,
  SAMPLE_REFERENCE_PHOTOS,
  STUDIO_ENGINE_SPECS,
  TEMPLATE_STYLES,
  composeTemplatePrompt,
  stepCarouselIndex,
  type StudioJob,
  type StudioSection,
  type StudioTemplate,
  type StudioWorkflow,
} from "./studioCore";
import { useStudioEngine } from "./useStudioEngine";
import {
  BeforeAfterSlider,
  ConceptSwitchRibbon,
  StudioPaywallModal,
  StudioSectionBridge,
} from "./StudioPrimitives";

/**
 * CONCEPT A — CINEMATIC CREATIVE STUDIO
 * Media-first, immersive creative generation showcase with an interactive
 * full-width animated hero template carousel, natural composer integration,
 * photo animation workflow, and cinema screening gallery.
 */
export default function ConceptACinematic() {
  const studio = useStudioEngine();

  // Hero carousel state
  const [heroIndex, setHeroIndex] = useState(0);
  const [heroViewMode, setHeroViewMode] = useState<"still" | "motion" | "compare">("still");
  const [galleryTab, setGalleryTab] = useState<"yours" | "reel">("yours");
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffsetPx, setDragOffsetPx] = useState(0);

  const dragStartRef = useRef<{ x: number; y: number; active: boolean; dragging: boolean }>({
    x: 0,
    y: 0,
    active: false,
    dragging: false,
  });
  const fileInputRef = useRef<HTMLInputElement>(null);
  const promptInputRef = useRef<HTMLTextAreaElement>(null);
  const composerRef = useRef<HTMLDivElement>(null);

  const templates = studio.templates;
  const totalTemplates = templates.length;
  const activeHero: StudioTemplate = templates[heroIndex] ?? templates[0];

  // Reset hero overlay view mode if switching to a template without compare/motion
  const selectHeroIndex = (nextIdx: number) => {
    const safeIdx = stepCarouselIndex(nextIdx, 0, totalTemplates);
    setHeroIndex(safeIdx);
    setHeroViewMode("still");
  };

  const nudgeHero = (delta: number) => {
    selectHeroIndex(stepCarouselIndex(heroIndex, delta, totalTemplates));
  };

  // Non-blocking horizontal swipe handler scoped strictly to the hero image canvas
  const handleCarouselPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.target instanceof Element && e.target.closest("button, a, input, textarea, video")) {
      return;
    }
    if (heroViewMode === "compare") return;
    dragStartRef.current = { x: e.clientX, y: e.clientY, active: true, dragging: false };
    setDragOffsetPx(0);
  };

  const handleCarouselPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current.active) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    if (!dragStartRef.current.dragging) {
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 10) {
        dragStartRef.current.active = false;
        return;
      }
      if (Math.abs(dx) > 12) {
        dragStartRef.current.dragging = true;
        setIsDragging(true);
      } else {
        return;
      }
    }
    setDragOffsetPx(Math.max(-220, Math.min(220, dx)));
  };

  const handleCarouselPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current.active) return;
    const dx = e.clientX - dragStartRef.current.x;
    const wasDragging = dragStartRef.current.dragging;
    dragStartRef.current = { x: 0, y: 0, active: false, dragging: false };
    setIsDragging(false);
    setDragOffsetPx(0);
    if (wasDragging) {
      if (dx <= -48) {
        nudgeHero(1);
      } else if (dx >= 48) {
        nudgeHero(-1);
      }
    }
  };

  const handleSubmitGeneration = () => {
    if (!studio.prompt.trim()) {
      promptInputRef.current?.focus();
    }
    setGalleryTab("yours");
    void studio.submitGeneration();
  };

  const handleRunPreview = () => {
    setGalleryTab("yours");
    studio.runInteractivePreview();
  };

  const handleLoadHeroTemplate = (tpl: StudioTemplate) => {
    studio.applyTemplate(tpl, tpl.supportsStyle ? studio.selectedStyleId : null);
    composerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    window.setTimeout(() => promptInputRef.current?.focus({ preventScroll: true }), 260);
  };

  const handleStyleToggle = (styleId: string) => {
    const next = studio.selectedStyleId === styleId ? null : styleId;
    studio.setSelectedStyleId(next);
    if (studio.selectedTemplate) {
      studio.setPrompt(composeTemplatePrompt(studio.selectedTemplate.prompt, next));
    }
  };

  const visibleGalleryJobs: readonly StudioJob[] =
    galleryTab === "yours" ? studio.jobs : studio.demoReel;

  const prevTemplate = templates[stepCarouselIndex(heroIndex, -1, totalTemplates)];
  const nextTemplate = templates[stepCarouselIndex(heroIndex, 1, totalTemplates)];

  return (
    <div className="min-h-screen bg-[#050506] text-[#F4F5F7] selection:bg-[#1F5B7C]/40 selection:text-white">
      {/* Slim Concept Switcher */}
      <ConceptSwitchRibbon active="concept-a" />

      {/* Clean 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#050506]/92 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-2 px-3 sm:gap-4 sm:px-8">
          {/* Zone 1: Brand */}
          <Link
            href="/"
            className="flex items-center gap-2 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5B9EC2] sm:gap-2.5"
          >
            <GyraMark size={22} />
            <span className="font-display text-sm font-semibold tracking-tight text-white sm:text-base">
              Gyra<span className="hidden sm:inline"> Studio</span>
            </span>
          </Link>

          {/* Zone 2: Ask / Imagine / Build Tabs */}
          <nav
            role="tablist"
            aria-label="Studio workspace sections"
            className="flex items-center gap-3.5 sm:gap-8"
          >
            {(["ask", "imagine", "build"] as const).map((sec: StudioSection) => {
              const active = studio.section === sec;
              return (
                <button
                  key={sec}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => studio.setSection(sec)}
                  className={`relative py-4 text-xs font-medium capitalize transition-colors cursor-pointer whitespace-nowrap shrink-0 sm:text-sm ${
                    active ? "text-white" : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {sec}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-[2px] bg-white"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Real Credits Balance / Top-up */}
          <div className="flex items-center gap-2 shrink-0 sm:gap-3">
            <Link
              href="/credits"
              className="inline-flex min-h-[34px] items-center gap-1.5 border border-white/[0.12] bg-[#0C0E13] px-2.5 text-xs font-medium text-zinc-100 transition-colors hover:border-[#5B9EC2] hover:text-white whitespace-nowrap shrink-0 sm:min-h-[36px] sm:gap-2 sm:px-3"
              aria-label={`Credits balance $${studio.creditSummary.balanceUsd.toFixed(2)}, add credits`}
            >
              <Coins className="h-3.5 w-3.5 text-[#6EB2D8]" />
              <span className="font-mono-tech tabular-nums">
                ${studio.creditSummary.balanceUsd.toFixed(2)}
              </span>
              <Plus className="h-3.5 w-3.5 text-zinc-400" />
            </Link>
          </div>
        </div>
      </header>

      <main>
        {studio.section !== "imagine" ? (
          <StudioSectionBridge
            section={studio.section}
            onReturnToImagine={() => studio.setSection("imagine")}
          />
        ) : (
          <>
            {/* ==============================================================
                SECTION 1: IMMERSIVE CINEMATIC TEMPLATE HERO CAROUSEL
               ============================================================== */}
            <section
              aria-label="Featured Studio Templates Showcase"
              className="border-b border-white/[0.07] bg-[#050506] pb-10 pt-6 sm:pb-14 sm:pt-8"
            >
              <div className="mx-auto max-w-[1440px] px-4 sm:px-8">
                {/* Editorial Section Header */}
                <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium text-zinc-400">
                      Create from Template · Swipe or browse curated visual treatments
                    </p>
                    <h1 className="font-display mt-1 text-2xl font-semibold tracking-tight text-white sm:text-3xl [text-wrap:balance]">
                      Direct motion from still frames or imagination
                    </h1>
                  </div>

                  {/* Carousel Navigation Arrows + Counter */}
                  <div className="flex items-center gap-3">
                    <span className="font-mono-tech text-xs tabular-nums text-zinc-400">
                      {String(heroIndex + 1).padStart(2, "0")} /{" "}
                      {String(totalTemplates).padStart(2, "0")}
                    </span>
                    <div className="inline-flex border border-white/[0.12] bg-[#0A0C10]">
                      <button
                        type="button"
                        onClick={() => nudgeHero(-1)}
                        aria-label="Previous template"
                        className="inline-flex h-10 w-10 items-center justify-center text-zinc-200 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => nudgeHero(1)}
                        aria-label="Next template"
                        className="inline-flex h-10 w-10 items-center justify-center border-l border-white/[0.12] text-zinc-200 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Immersive Multi-Frame Horizontal Showcase Track */}
                <div
                  data-testid="concept-a-hero-carousel"
                  onKeyDown={(e) => {
                    if (e.key === "ArrowRight") nudgeHero(1);
                    if (e.key === "ArrowLeft") nudgeHero(-1);
                  }}
                  tabIndex={0}
                  aria-roledescription="carousel"
                  aria-label="Studio templates carousel"
                  className="relative overflow-hidden outline-none focus-visible:ring-1 focus-visible:ring-[#5B9EC2]"
                >
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-stretch">
                    {/* Left Peek Frame (Desktop) */}
                    {prevTemplate && (
                      <button
                        type="button"
                        onClick={() => nudgeHero(-1)}
                        aria-label={`Switch to ${prevTemplate.label}`}
                        className="group relative z-10 hidden overflow-hidden border border-white/[0.08] bg-[#0B0C10] text-left transition-all duration-300 hover:border-white/25 lg:col-span-2 lg:block cursor-pointer"
                      >
                        <img
                          src={prevTemplate.previewAfter}
                          alt={prevTemplate.label}
                          draggable={false}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover opacity-55 transition-all duration-500 group-hover:scale-105 group-hover:opacity-80"
                        />
                        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-black/20" />
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 p-4">
                          <p className="text-[11px] text-zinc-400">{prevTemplate.category}</p>
                          <p className="font-display mt-0.5 truncate text-base font-medium text-white">
                            {prevTemplate.label}
                          </p>
                        </div>
                      </button>
                    )}

                    {/* Center Active Hero Frame */}
                    <div
                      onPointerDown={handleCarouselPointerDown}
                      onPointerMove={handleCarouselPointerMove}
                      onPointerUp={handleCarouselPointerUp}
                      onPointerLeave={handleCarouselPointerUp}
                      onPointerCancel={handleCarouselPointerUp}
                      style={{
                        transform: `translate3d(${dragOffsetPx * 0.35}px, 0, 0)`,
                        transition: isDragging
                          ? "none"
                          : "transform 280ms cubic-bezier(0.16, 1, 0.3, 1)",
                      }}
                      className={`relative overflow-hidden border border-white/[0.14] bg-[#0A0C10] touch-pan-y select-none lg:col-span-8 ${
                        heroViewMode === "compare"
                          ? "cursor-default"
                          : isDragging
                            ? "cursor-grabbing"
                            : "cursor-grab"
                      }`}
                    >
                      <div className="relative h-[400px] sm:h-[460px] lg:h-[520px] w-full overflow-hidden">
                        {heroViewMode === "compare" && activeHero.hasBeforeAfter ? (
                          <BeforeAfterSlider
                            beforeSrc={activeHero.previewBefore}
                            afterSrc={activeHero.previewAfter}
                            beforeLabel="Source Frame"
                            afterLabel={activeHero.label}
                            alt={activeHero.label}
                            className="h-full w-full"
                          />
                        ) : heroViewMode === "motion" && activeHero.videoPreviewSrc ? (
                          <video
                            key={activeHero.videoPreviewSrc}
                            src={activeHero.videoPreviewSrc}
                            poster={activeHero.previewAfter}
                            autoPlay
                            loop
                            muted
                            playsInline
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <img
                            key={activeHero.previewAfter}
                            src={activeHero.previewAfter}
                            alt={`${activeHero.label} preview`}
                            draggable={false}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover transition-transform duration-700 ease-out"
                          />
                        )}

                        {/* Measured Cinema Gradient Scrim for 4.5:1 text legibility */}
                        {heroViewMode !== "compare" && (
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/92 via-black/38 to-black/15"
                          />
                        )}

                        {/* Top-Right View Mode Controls (Motion / Compare / Still) */}
                        <div className="absolute right-4 top-4 z-20 flex items-center gap-1.5 bg-black/75 p-1 backdrop-blur-md border border-white/[0.12]">
                          <button
                            type="button"
                            onClick={() => setHeroViewMode("still")}
                            className={`px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                              heroViewMode === "still"
                                ? "bg-white text-black"
                                : "text-zinc-300 hover:text-white"
                            }`}
                          >
                            Preview
                          </button>
                          {activeHero.videoPreviewSrc && (
                            <button
                              type="button"
                              onClick={() => setHeroViewMode("motion")}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                                heroViewMode === "motion"
                                  ? "bg-white text-black"
                                  : "text-zinc-300 hover:text-white"
                              }`}
                            >
                              <Play className="h-3 w-3" />
                              Motion
                            </button>
                          )}
                          {activeHero.hasBeforeAfter && (
                            <button
                              type="button"
                              onClick={() => setHeroViewMode("compare")}
                              className={`px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                                heroViewMode === "compare"
                                  ? "bg-white text-black"
                                  : "text-zinc-300 hover:text-white"
                              }`}
                            >
                              Before / After
                            </button>
                          )}
                        </div>

                        {/* Bottom Hero Editorial Caption & Direct Action */}
                        {heroViewMode !== "compare" && (
                          <div className="absolute inset-x-0 bottom-0 z-20 p-5 sm:p-8">
                            <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
                              <div className="max-w-xl">
                                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-zinc-300">
                                  <span>{activeHero.category}</span>
                                  <span aria-hidden="true">·</span>
                                  <span>{activeHero.outputLabel}</span>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono-tech tabular-nums text-[#8BC8EA]">
                                    ${activeHero.credits.toFixed(2)}
                                  </span>
                                </p>
                                <h2 className="font-display mt-1.5 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
                                  {activeHero.label}
                                </h2>
                                <p className="mt-2 text-sm leading-relaxed text-zinc-300 line-clamp-2">
                                  {activeHero.description}
                                </p>
                              </div>

                              <div className="flex items-center gap-2.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleLoadHeroTemplate(activeHero)}
                                  className="inline-flex min-h-[44px] items-center gap-2 bg-white px-5 text-sm font-semibold text-black transition-colors hover:bg-zinc-200 cursor-pointer whitespace-nowrap"
                                >
                                  <Wand2 className="h-4 w-4" />
                                  <span>Use Template</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Compare Footer Bar so user still has CTA during Before/After drag */}
                      {heroViewMode === "compare" && (
                        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.1] bg-[#090B0F] px-5 py-3.5">
                          <div>
                            <p className="text-sm font-semibold text-white">{activeHero.label}</p>
                            <p className="text-xs text-zinc-400">
                              Drag horizontally across the frame to compare original vs transformed output.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleLoadHeroTemplate(activeHero)}
                            className="inline-flex min-h-[40px] items-center gap-2 bg-white px-4 text-xs font-semibold text-black transition-colors hover:bg-zinc-200 cursor-pointer whitespace-nowrap"
                          >
                            <span>Use Template</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Right Peek Frame (Desktop) */}
                    {nextTemplate && (
                      <button
                        type="button"
                        onClick={() => nudgeHero(1)}
                        aria-label={`Switch to ${nextTemplate.label}`}
                        className="group relative hidden overflow-hidden border border-white/[0.08] bg-[#0B0C10] text-left transition-all duration-300 hover:border-white/25 lg:col-span-2 lg:block cursor-pointer"
                      >
                        <img
                          src={nextTemplate.previewAfter}
                          alt={nextTemplate.label}
                          draggable={false}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover opacity-55 transition-all duration-500 group-hover:scale-105 group-hover:opacity-80"
                        />
                        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-black/20" />
                        <div className="absolute inset-x-0 bottom-0 p-4">
                          <p className="text-[11px] text-zinc-400">{nextTemplate.category}</p>
                          <p className="font-display mt-0.5 truncate text-base font-medium text-white">
                            {nextTemplate.label}
                          </p>
                        </div>
                      </button>
                    )}
                  </div>

                  {/* Interactive Filmstrip Thumbnail Rail (All 8 High-Res Templates) */}
                  <div className="mt-4 flex gap-2.5 overflow-x-auto pb-1 gyra-scroll">
                    {templates.map((item, idx) => {
                      const active = idx === heroIndex;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => selectHeroIndex(idx)}
                          aria-pressed={active}
                          className={`group relative flex w-44 shrink-0 items-center gap-3 border p-2 text-left transition-all cursor-pointer sm:w-52 ${
                            active
                              ? "border-[#5B9EC2] bg-[#0D151D]"
                              : "border-white/[0.08] bg-[#090B0E] hover:border-white/25"
                          }`}
                        >
                          <div className="h-12 w-16 shrink-0 overflow-hidden bg-black">
                            <img
                              src={item.previewAfter}
                              alt={item.label}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p
                              className={`truncate text-xs font-medium ${
                                active ? "text-white" : "text-zinc-300 group-hover:text-white"
                              }`}
                            >
                              {item.label}
                            </p>
                            <p className="mt-0.5 truncate text-[11px] text-zinc-500">
                              {item.category}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </section>

            {/* ==============================================================
                SECTION 2: INTEGRATED CINEMA COMPOSER & PHOTO ANIMATION DECK
               ============================================================== */}
            <section
              ref={composerRef}
              aria-label="Scene composer and photo animation"
              className="border-b border-white/[0.07] bg-[#08090C] py-10 sm:py-14"
            >
              <div className="mx-auto max-w-[1440px] px-4 sm:px-8">
                {/* Workflow Mode Bar */}
                <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
                  <div
                    role="tablist"
                    aria-label="Creation workflow"
                    className="inline-flex flex-wrap border border-white/[0.1] bg-[#0D0F14] p-1"
                  >
                    {(
                      [
                        { id: "text-to-video", label: "Text to Video", icon: Clapperboard },
                        { id: "animate-photo", label: "Animate Photo", icon: ImagePlus },
                        { id: "template", label: "Template Transform", icon: Layers },
                      ] as { id: StudioWorkflow; label: string; icon: typeof Clapperboard }[]
                    ).map((item) => {
                      const Icon = item.icon;
                      const active = studio.workflow === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => studio.setWorkflow(item.id)}
                          className={`inline-flex min-h-[38px] items-center gap-2 px-4 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                            active
                              ? "bg-[#1F5B7C] text-white"
                              : "text-zinc-400 hover:text-white"
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5" />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Real Engine Specs (Clean Unboxed Typography) */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
                    <span>{STUDIO_ENGINE_SPECS.shortModelName}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tech tabular-nums">
                      {STUDIO_ENGINE_SPECS.resolution} · {STUDIO_ENGINE_SPECS.frameRate} fps ·{" "}
                      {STUDIO_ENGINE_SPECS.durationSeconds}s
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tech tabular-nums text-[#8BC8EA]">
                      ${STUDIO_ENGINE_SPECS.costUsd.toFixed(2)} / render
                    </span>
                  </div>
                </div>

                {/* Split Composer Deck: Reference Frame Stage (Left) + Prompt & Controls (Right) */}
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                  {/* Left 4 cols: Photo Upload & Sample Reference Picker */}
                  <div className="border border-white/[0.1] bg-[#0B0D12] p-5 lg:col-span-4">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold text-white">
                        {studio.workflow === "text-to-video"
                          ? "Optional Reference Frame"
                          : "Source Photo to Animate"}
                      </h2>
                      {studio.referencePreview && (
                        <button
                          type="button"
                          onClick={studio.clearReferencePhoto}
                          className="inline-flex items-center gap-1 text-xs text-zinc-400 transition-colors hover:text-white cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-zinc-400">
                      Attach a still frame to anchor framing, lighting, and subject identity.
                    </p>

                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        studio.handlePhotoFile(e.target.files?.[0] || null);
                        e.target.value = "";
                      }}
                      className="hidden"
                    />

                    {studio.referencePreview ? (
                      <div className="mt-4 overflow-hidden border border-[#2C475C] bg-black">
                        <div className="relative aspect-[16/10] w-full overflow-hidden">
                          <img
                            src={studio.referencePreview}
                            alt="Uploaded reference frame"
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        </div>
                        <div className="flex items-center justify-between gap-2 border-t border-white/[0.08] px-3 py-2 text-xs">
                          <span className="truncate text-zinc-300">
                            {studio.referenceName || "Attached image"}
                          </span>
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="font-medium text-[#7BC0E3] hover:text-white cursor-pointer whitespace-nowrap"
                          >
                            Replace
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="mt-4 flex aspect-[16/10] w-full flex-col items-center justify-center gap-2 border border-dashed border-white/[0.18] bg-[#07080B] px-4 text-center transition-colors hover:border-[#5B9EC2] hover:bg-[#0B1218] cursor-pointer"
                      >
                        <Upload className="h-5 w-5 text-zinc-300" />
                        <span className="text-sm font-medium text-white">Upload a photo</span>
                        <span className="text-xs text-zinc-500">PNG, JPG, or WebP up to 10 MB</span>
                      </button>
                    )}

                    {/* Quick 1-click sample frames so testers can try Animate Photo immediately */}
                    <div className="mt-4 border-t border-white/[0.07] pt-3.5">
                      <p className="text-[11px] font-medium text-zinc-400">
                        Or test with a studio frame
                      </p>
                      <div className="mt-2 grid grid-cols-3 gap-2">
                        {SAMPLE_REFERENCE_PHOTOS.map((sample) => (
                          <button
                            key={sample.id}
                            type="button"
                            onClick={() =>
                              studio.useSampleReferencePhoto(
                                sample.src,
                                sample.label,
                                sample.suggestedPrompt
                              )
                            }
                            className="group relative aspect-[4/3] overflow-hidden border border-white/[0.1] bg-black transition-colors hover:border-[#5B9EC2] cursor-pointer"
                            title={`Use ${sample.label}`}
                          >
                            <img
                              src={sample.src}
                              alt={sample.label}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover opacity-80 transition-transform duration-300 group-hover:scale-105 group-hover:opacity-100"
                            />
                            <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-black/75 px-1.5 py-0.5 text-[10px] text-zinc-200 truncate">
                              {sample.label}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Right 8 cols: Integrated Prompt Composer & Generation Bar */}
                  <div className="flex flex-col justify-between border border-white/[0.1] bg-[#0B0D12] p-5 sm:p-6 lg:col-span-8">
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label
                          htmlFor="concept-a-prompt"
                          className="text-sm font-semibold text-white"
                        >
                          Scene Direction & Motion Prompt
                        </label>
                        {studio.selectedTemplate && (
                          <div className="flex items-center gap-2 text-xs text-[#8BC8EA]">
                            <span>Template: {studio.selectedTemplate.label}</span>
                            <button
                              type="button"
                              onClick={studio.clearSelectedTemplate}
                              aria-label="Clear active template"
                              className="text-zinc-400 hover:text-white cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      <textarea
                        ref={promptInputRef}
                        id="concept-a-prompt"
                        rows={4}
                        value={studio.prompt}
                        onChange={(e) => studio.setPrompt(e.target.value)}
                        onKeyDown={(e) => {
                          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                            handleSubmitGeneration();
                          }
                        }}
                        maxLength={STUDIO_ENGINE_SPECS.maxPromptLength}
                        placeholder="Describe camera movement, lighting, atmosphere, and subject action..."
                        className="mt-3 w-full resize-none border border-white/[0.1] bg-[#06070A] p-4 text-[15px] leading-relaxed text-white placeholder:text-zinc-500 focus:border-[#5B9EC2] focus:outline-none"
                      />

                      {/* Style Modifiers when active template supports styles */}
                      {studio.selectedTemplate?.supportsStyle && (
                        <div className="mt-4">
                          <p className="text-xs font-medium text-zinc-400">Visual Style Modifier</p>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {TEMPLATE_STYLES.map((st) => {
                              const active = studio.selectedStyleId === st.id;
                              return (
                                <button
                                  key={st.id}
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() => handleStyleToggle(st.id)}
                                  className={`min-h-[34px] border px-3 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                                    active
                                      ? "border-[#5B9EC2] bg-[#1F5B7C] text-white"
                                      : "border-white/[0.1] bg-[#080A0F] text-zinc-300 hover:border-white/30 hover:text-white"
                                  }`}
                                >
                                  {st.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Concise Prompt Starters */}
                      <div className="mt-4 flex flex-wrap items-center gap-2">
                        <span className="text-xs text-zinc-500">Quick directions:</span>
                        {PROMPT_STARTERS.map((starter) => (
                          <button
                            key={starter.id}
                            type="button"
                            onClick={() => {
                              studio.setPrompt(starter.prompt);
                              studio.setAspectRatio(starter.aspect);
                            }}
                            className="border border-white/[0.08] bg-[#080A0E] px-2.5 py-1 text-xs text-zinc-300 transition-colors hover:border-white/30 hover:text-white cursor-pointer"
                          >
                            {starter.label}
                          </button>
                        ))}
                      </div>

                      {/* Feedback Messages */}
                      {studio.error && (
                        <div
                          role="alert"
                          className="mt-4 flex items-start gap-2.5 border border-red-500/35 bg-red-950/30 px-4 py-3 text-xs leading-relaxed text-red-200"
                        >
                          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                          <span className="flex-1">{studio.error}</span>
                          <button
                            type="button"
                            onClick={studio.clearError}
                            aria-label="Dismiss error"
                            className="text-red-300 hover:text-white cursor-pointer"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}

                      {studio.notice && !studio.error && (
                        <div className="mt-4 flex items-center justify-between gap-2.5 border border-[#243B4D] bg-[#0A141D] px-4 py-2.5 text-xs text-[#A8D5EE]">
                          <span className="flex items-center gap-2">
                            <Check className="h-3.5 w-3.5 shrink-0" />
                            <span>{studio.notice}</span>
                          </span>
                          <button
                            type="button"
                            onClick={studio.clearNotice}
                            aria-label="Dismiss notice"
                            className="text-zinc-400 hover:text-white cursor-pointer"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Bottom Action & Settings Bar */}
                    <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-white/[0.08] pt-5">
                      <div className="flex flex-wrap items-center gap-4">
                        {/* Real Backend-Supported Aspect Ratio Selector */}
                        <div
                          role="group"
                          aria-label="Video aspect ratio"
                          className="inline-flex border border-white/[0.12] bg-[#07080B]"
                        >
                          <button
                            type="button"
                            aria-pressed={studio.aspectRatio === "16:9"}
                            onClick={() => studio.setAspectRatio("16:9")}
                            className={`inline-flex min-h-[38px] items-center gap-1.5 px-3 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                              studio.aspectRatio === "16:9"
                                ? "bg-white text-black"
                                : "text-zinc-400 hover:text-white"
                            }`}
                          >
                            <RectangleHorizontal className="h-3.5 w-3.5" />
                            <span>16:9</span>
                          </button>
                          <button
                            type="button"
                            aria-pressed={studio.aspectRatio === "9:16"}
                            onClick={() => studio.setAspectRatio("9:16")}
                            className={`inline-flex min-h-[38px] items-center gap-1.5 border-l border-white/[0.12] px-3 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                              studio.aspectRatio === "9:16"
                                ? "bg-white text-black"
                                : "text-zinc-400 hover:text-white"
                            }`}
                          >
                            <RectangleVertical className="h-3.5 w-3.5" />
                            <span>9:16</span>
                          </button>
                        </div>

                        <div className="text-xs text-zinc-400">
                          <span className="font-mono-tech tabular-nums text-zinc-200">
                            {studio.prompt.length}/{STUDIO_ENGINE_SPECS.maxPromptLength}
                          </span>
                          <span className="mx-2 text-zinc-600">·</span>
                          <span className="font-mono-tech tabular-nums">
                            ${STUDIO_ENGINE_SPECS.costUsd.toFixed(2)} (₦
                            {STUDIO_ENGINE_SPECS.costNgn.toLocaleString()})
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5">
                        {!studio.isAuthenticated && (
                          <button
                            type="button"
                            onClick={handleRunPreview}
                            disabled={studio.generating}
                            className="inline-flex min-h-[44px] items-center gap-2 border border-white/[0.16] bg-transparent px-4 text-xs font-medium text-zinc-200 transition-colors hover:border-white hover:text-white disabled:opacity-40 cursor-pointer whitespace-nowrap"
                          >
                            <Play className="h-3.5 w-3.5" />
                            <span>Preview Workflow</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={handleSubmitGeneration}
                          disabled={studio.generating}
                          className="inline-flex min-h-[44px] items-center gap-2 bg-white px-6 text-sm font-semibold text-black transition-colors hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer whitespace-nowrap"
                        >
                          {studio.generating ? (
                            <>
                              <Loader2 className="h-4 w-4 animate-spin" />
                              <span>Rendering…</span>
                            </>
                          ) : (
                            <>
                              <span>Generate Video</span>
                              <ArrowRight className="h-4 w-4" />
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* ==============================================================
                SECTION 3: CINEMA SCREENING ROOM (YOUR GENERATIONS & SHOWREEL)
               ============================================================== */}
            <section
              aria-label="Your creations and studio showreel"
              className="bg-[#050506] py-12 sm:py-16"
            >
              <div className="mx-auto max-w-[1440px] px-4 sm:px-8">
                <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-4">
                  <div>
                    <h2 className="font-display text-2xl font-semibold tracking-tight text-white">
                      Screening Room
                    </h2>
                    <p className="mt-1 text-xs text-zinc-400">
                      {galleryTab === "yours"
                        ? "Your queued and completed Studio renders. Videos typically complete in 30–90 seconds."
                        : "Reference 720p motion studies demonstrating Gyra LTX-Video 13B visual quality."}
                    </p>
                  </div>

                  <div
                    role="tablist"
                    aria-label="Screening room filter"
                    className="inline-flex border border-white/[0.1] bg-[#0B0D11] p-0.5"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={galleryTab === "yours"}
                      onClick={() => setGalleryTab("yours")}
                      className={`px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        galleryTab === "yours"
                          ? "bg-white text-black"
                          : "text-zinc-400 hover:text-white"
                      }`}
                    >
                      Your Renders ({studio.jobs.length})
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={galleryTab === "reel"}
                      onClick={() => setGalleryTab("reel")}
                      className={`px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        galleryTab === "reel"
                          ? "bg-white text-black"
                          : "text-zinc-400 hover:text-white"
                      }`}
                    >
                      Gyra Sample Reel ({studio.demoReel.length})
                    </button>
                  </div>
                </div>

                {galleryTab === "yours" && studio.jobs.length === 0 ? (
                  <div className="grid grid-cols-1 gap-6 border border-white/[0.08] bg-[#090B0E] p-8 sm:p-12 lg:grid-cols-12 lg:items-center">
                    <div className="lg:col-span-7">
                      <Film className="h-6 w-6 text-zinc-500" />
                      <h3 className="font-display mt-3 text-xl font-semibold text-white">
                        No Studio renders yet
                      </h3>
                      <p className="mt-2 max-w-lg text-sm leading-relaxed text-zinc-400">
                        Select any template above, attach a photograph to animate, or type a scene
                        prompt. Completed 720p videos appear here ready to watch and download.
                      </p>
                      <div className="mt-5 flex flex-wrap gap-3">
                        <button
                          type="button"
                          onClick={handleRunPreview}
                          className="inline-flex min-h-[42px] items-center gap-2 bg-[#1F5B7C] px-4 text-xs font-medium text-white transition-colors hover:bg-[#286F96] cursor-pointer whitespace-nowrap"
                        >
                          <Play className="h-3.5 w-3.5" />
                          <span>Run Demo Render Preview</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setGalleryTab("reel")}
                          className="inline-flex min-h-[42px] items-center gap-2 border border-white/[0.14] px-4 text-xs font-medium text-zinc-300 transition-colors hover:border-white hover:text-white cursor-pointer whitespace-nowrap"
                        >
                          <span>Watch Sample Reel</span>
                        </button>
                      </div>
                    </div>

                    <div className="border-t border-white/[0.08] pt-5 text-xs text-zinc-400 lg:col-span-5 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
                      <p className="font-medium text-zinc-200">Looking for still image generation?</p>
                      <p className="mt-1.5 leading-relaxed">
                        Text-to-image (Gyra Flux) and geometry-locked editing (Gyra Pro Ultra) are
                        currently live inside Gyra Chat for SuperGyra members while dedicated Studio
                        image workflows expand.
                      </p>
                      <Link
                        href="/dashboard"
                        className="mt-3 inline-flex items-center gap-1.5 font-medium text-[#7BC0E3] hover:text-white"
                      >
                        <span>Open Gyra Chat</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                    {visibleGalleryJobs.map((job) => (
                      <article
                        key={job.id}
                        className="overflow-hidden border border-white/[0.09] bg-[#0A0C10]"
                      >
                        <div className="relative aspect-video w-full bg-black">
                          {job.status === "completed" && job.video_url ? (
                            <video
                              src={job.video_url}
                              poster={job.poster_url ?? undefined}
                              controls
                              loop
                              muted
                              playsInline
                              className="h-full w-full object-cover"
                            />
                          ) : job.status === "error" ? (
                            <div className="flex h-full flex-col items-center justify-center px-6 text-center">
                              <AlertCircle className="h-6 w-6 text-red-400" />
                              <p className="mt-2 text-sm font-medium text-red-300">
                                Generation failed
                              </p>
                              <p className="mt-1 text-xs text-zinc-500">
                                {job.error || "Upstream render service returned an error."}
                              </p>
                            </div>
                          ) : (
                            <div className="relative flex h-full flex-col items-center justify-center bg-[#07090D]">
                              {job.poster_url && (
                                <img
                                  src={job.poster_url}
                                  alt="Rendering preview"
                                  referrerPolicy="no-referrer"
                                  className="absolute inset-0 h-full w-full object-cover opacity-25 blur-[2px]"
                                />
                              )}
                              <div className="relative z-10 flex flex-col items-center text-center">
                                <Loader2 className="h-7 w-7 animate-spin text-[#6EB2D8]" />
                                <p className="mt-3 text-sm font-medium text-white">
                                  {job.status === "queued"
                                    ? "Queued for GPU rendering…"
                                    : "Synthesizing 720p motion frames…"}
                                </p>
                                <p className="mt-1 font-mono-tech text-xs text-zinc-400">
                                  {job.isDemoPreview
                                    ? "Interactive Demo Preview · No credit charge"
                                    : `Estimated ${STUDIO_ENGINE_SPECS.estimatedTimeLabel}`}
                                </p>
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="flex items-start justify-between gap-4 border-t border-white/[0.08] p-4">
                          <div className="min-w-0 flex-1">
                            <p className="text-xs text-zinc-400">
                              <span>{job.aspectRatio || "16:9"}</span>
                              <span className="mx-1.5" aria-hidden="true">
                                ·
                              </span>
                              <span>720p · 24 fps</span>
                              {job.isDemoPreview && (
                                <>
                                  <span className="mx-1.5" aria-hidden="true">
                                    ·
                                  </span>
                                  <span className="text-[#8BC8EA]">Demo Preview</span>
                                </>
                              )}
                            </p>
                            <p className="mt-1.5 text-sm leading-relaxed text-zinc-200 line-clamp-2">
                              {job.prompt}
                            </p>
                          </div>

                          {job.status === "completed" && job.video_url && (
                            <button
                              type="button"
                              onClick={() => void studio.downloadVideo(job.video_url!, job.prompt)}
                              className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 border border-white/[0.12] px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-white hover:text-white cursor-pointer whitespace-nowrap"
                              aria-label="Download video"
                            >
                              <Download className="h-3.5 w-3.5" />
                              <span>Save</span>
                            </button>
                          )}
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </>
        )}
      </main>

      <StudioPaywallModal
        open={studio.showPaywall}
        reason={studio.paywallReason}
        balanceUsd={studio.creditsUsd}
        onClose={studio.closePaywall}
      />
    </div>
  );
}
