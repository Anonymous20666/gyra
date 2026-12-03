"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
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
  filterTemplatesByCategory,
  stepCarouselIndex,
  type StudioJob,
  type StudioSection,
  type StudioTemplate,
  type StudioWorkflow,
  type TemplateCategory,
} from "./studioCore";
import { useStudioEngine } from "./useStudioEngine";
import {
  BeforeAfterSlider,
  ConceptSwitchRibbon,
  StudioPaywallModal,
  StudioSectionBridge,
} from "./StudioPrimitives";

const CATEGORIES: readonly TemplateCategory[] = [
  "All",
  "Photo Edit",
  "Video",
  "Product",
  "Cinematic",
];

/**
 * CONCEPT B — PROFESSIONAL CREATOR WORKSPACE
 * Structured, precision dark studio workstation separating left Creation Inspector
 * (workflow, source upload, prompt, settings, credit ledger) from right Creative Stage
 * (animated visual template browser/slider + active preview + render monitor & queue).
 */
export default function ConceptBWorkspace() {
  const studio = useStudioEngine();

  const [activeCategory, setActiveCategory] = useState<TemplateCategory>("All");
  const [spotlightId, setSpotlightId] = useState<string>("reimagine");
  const [spotlightMode, setSpotlightMode] = useState<"still" | "motion" | "compare">("still");
  const [outputTab, setOutputTab] = useState<"renders" | "reel">("renders");
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [isDraggingTrack, setIsDraggingTrack] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const sliderTrackRef = useRef<HTMLDivElement>(null);
  const trackDragRef = useRef<{ active: boolean; startX: number; scrollLeft: number }>({
    active: false,
    startX: 0,
    scrollLeft: 0,
  });

  const filteredTemplates = useMemo(
    () => filterTemplatesByCategory(studio.templates, activeCategory),
    [studio.templates, activeCategory]
  );

  const spotlightTemplate: StudioTemplate = useMemo(() => {
    const exact = filteredTemplates.find((t) => t.id === spotlightId);
    return exact ?? filteredTemplates[0] ?? studio.templates[0];
  }, [filteredTemplates, spotlightId, studio.templates]);

  const spotlightIndex = useMemo(() => {
    const idx = filteredTemplates.findIndex((t) => t.id === spotlightTemplate?.id);
    return idx >= 0 ? idx : 0;
  }, [filteredTemplates, spotlightTemplate]);

  const selectSpotlight = (tpl: StudioTemplate) => {
    setSpotlightId(tpl.id);
    setSpotlightMode("still");
  };

  const stepSpotlight = (delta: number) => {
    if (filteredTemplates.length === 0) return;
    const nextIdx = stepCarouselIndex(spotlightIndex, delta, filteredTemplates.length);
    const nextTpl = filteredTemplates[nextIdx];
    if (nextTpl) {
      selectSpotlight(nextTpl);
      const track = sliderTrackRef.current;
      const card = track?.querySelector<HTMLElement>(`[data-template-card="${nextTpl.id}"]`);
      card?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    }
  };

  // Non-blocking drag-to-scroll for the animated horizontal template slider
  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.target instanceof Element && e.target.closest("button, a, input")) return;
    const track = sliderTrackRef.current;
    if (!track) return;
    trackDragRef.current = {
      active: true,
      startX: e.clientX,
      scrollLeft: track.scrollLeft,
    };
    setIsDraggingTrack(true);
  };

  const handleTrackPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!trackDragRef.current.active || !sliderTrackRef.current) return;
    const dx = e.clientX - trackDragRef.current.startX;
    sliderTrackRef.current.scrollLeft = trackDragRef.current.scrollLeft - dx;
  };

  const handleTrackPointerUp = () => {
    if (!trackDragRef.current.active) return;
    trackDragRef.current.active = false;
    setIsDraggingTrack(false);
  };

  const handleSubmitGeneration = () => {
    if (!studio.prompt.trim()) {
      document.getElementById("concept-b-prompt")?.focus();
    }
    setOutputTab("renders");
    setSelectedJobId(null);
    void studio.submitGeneration();
  };

  const handleRunPreview = () => {
    setOutputTab("renders");
    setSelectedJobId(null);
    studio.runInteractivePreview();
  };

  const activeList: readonly StudioJob[] =
    outputTab === "renders" ? studio.jobs : studio.demoReel;

  const activeMonitorJob: StudioJob | null = useMemo(() => {
    if (activeList.length === 0) return null;
    return activeList.find((j) => j.id === selectedJobId) ?? activeList[0];
  }, [activeList, selectedJobId]);

  const handleStyleToggle = (styleId: string) => {
    const next = studio.selectedStyleId === styleId ? null : styleId;
    studio.setSelectedStyleId(next);
    if (studio.selectedTemplate) {
      studio.setPrompt(composeTemplatePrompt(studio.selectedTemplate.prompt, next));
    }
  };

  const handleDropPhoto = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0] || null;
    if (file) studio.handlePhotoFile(file);
  };

  return (
    <div className="min-h-screen bg-[#080A0E] text-[#F2F4F8] selection:bg-[#1F5B7C]/40 selection:text-white">
      {/* Slim Concept Switcher */}
      <ConceptSwitchRibbon active="concept-b" />

      {/* Clean 3-Zone Top Bar */}
      <header className="sticky top-0 z-40 border-b border-[#1A202A] bg-[#080A0E]/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1600px] items-center justify-between gap-2 px-3 sm:gap-4 sm:px-6">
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

          {/* Zone 2: Ask / Imagine / Build Segmented Tabs */}
          <nav
            role="tablist"
            aria-label="Studio workspace sections"
            className="flex items-center gap-0.5 border border-[#1E2532] bg-[#0D1016] p-0.5 sm:gap-1"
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
                  className={`px-2.5 py-1.5 text-xs font-medium capitalize transition-colors cursor-pointer whitespace-nowrap shrink-0 sm:px-3.5 ${
                    active ? "bg-[#1F5B7C] text-white" : "text-zinc-400 hover:text-white"
                  }`}
                >
                  {sec}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Real Credits Balance + Top-up */}
          <div className="flex items-center gap-2 shrink-0 sm:gap-2.5">
            <Link
              href="/credits"
              className="inline-flex min-h-[34px] items-center gap-1.5 border border-[#233142] bg-[#0E131B] px-2.5 text-xs font-medium text-zinc-100 transition-colors hover:border-[#5B9EC2] hover:text-white whitespace-nowrap shrink-0 sm:min-h-[36px] sm:gap-2 sm:px-3"
              aria-label={`Wallet balance $${studio.creditSummary.balanceUsd.toFixed(2)}, add credits`}
            >
              <Coins className="h-3.5 w-3.5 text-[#6EB2D8]" />
              <span className="font-mono-tech tabular-nums">
                ${studio.creditSummary.balanceUsd.toFixed(2)}
              </span>
              <span className="hidden text-zinc-500 sm:inline">·</span>
              <span className="hidden font-mono-tech tabular-nums text-zinc-400 sm:inline">
                {studio.creditSummary.remainingRenders} renders
              </span>
              <Plus className="h-3.5 w-3.5 text-[#6EB2D8]" />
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
          <div className="mx-auto max-w-[1600px] lg:flex lg:min-h-[calc(100vh-92px)]">
            {/* ==============================================================
                LEFT PANE: STRUCTURED CREATION INSPECTOR
               ============================================================== */}
            <aside
              aria-label="Generation inspector and controls"
              className="w-full shrink-0 border-b border-[#1A202A] bg-[#0C0F14] lg:w-[400px] xl:w-[420px] lg:border-b-0 lg:border-r"
            >
              <div className="flex h-full flex-col justify-between p-5 sm:p-6">
                <div className="space-y-6">
                  {/* Inspector Header */}
                  <div className="border-b border-[#1A202A] pb-4">
                    <h1 className="font-display text-xl font-semibold tracking-tight text-white">
                      Imagine Workspace
                    </h1>
                    <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                      Create 720p cinematic video from text prompts, animate your own photos, or
                      apply curated Studio templates.
                    </p>
                  </div>

                  {/* Step 01: Workflow Selector */}
                  <div>
                    <p className="text-xs font-medium text-zinc-300">01. Generation Workflow</p>
                    <div
                      role="radiogroup"
                      aria-label="Generation workflow"
                      className="mt-2.5 grid grid-cols-3 gap-1.5"
                    >
                      {(
                        [
                          {
                            id: "text-to-video",
                            label: "Text to Video",
                            sub: "Prompt only",
                            icon: Clapperboard,
                          },
                          {
                            id: "animate-photo",
                            label: "Animate Photo",
                            sub: "Image + motion",
                            icon: ImagePlus,
                          },
                          {
                            id: "template",
                            label: "Template",
                            sub: "Guided look",
                            icon: Layers,
                          },
                        ] as {
                          id: StudioWorkflow;
                          label: string;
                          sub: string;
                          icon: typeof Clapperboard;
                        }[]
                      ).map((wf) => {
                        const Icon = wf.icon;
                        const active = studio.workflow === wf.id;
                        return (
                          <button
                            key={wf.id}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => studio.setWorkflow(wf.id)}
                            className={`flex flex-col items-start border p-2.5 text-left transition-colors cursor-pointer ${
                              active
                                ? "border-[#5B9EC2] bg-[#10212E] text-white"
                                : "border-[#1E2531] bg-[#090B10] text-zinc-400 hover:border-[#2E394A] hover:text-zinc-200"
                            }`}
                          >
                            <Icon
                              className={`h-4 w-4 ${active ? "text-[#78BCE0]" : "text-zinc-500"}`}
                            />
                            <span className="mt-2 text-xs font-medium leading-tight">
                              {wf.label}
                            </span>
                            <span className="mt-0.5 text-[10px] text-zinc-500">{wf.sub}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Step 02: Reference Photo Uploader */}
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-medium text-zinc-300">
                        02. Source Image{" "}
                        <span className="font-normal text-zinc-500">
                          ({studio.workflow === "animate-photo" ? "Required" : "Optional"})
                        </span>
                      </p>
                      {studio.referencePreview && (
                        <button
                          type="button"
                          onClick={studio.clearReferencePhoto}
                          className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-white cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                          <span>Clear</span>
                        </button>
                      )}
                    </div>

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

                    <div
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={handleDropPhoto}
                      className="mt-2.5"
                    >
                      {studio.referencePreview ? (
                        <div className="flex items-center gap-3 border border-[#2B465B] bg-[#080B10] p-2.5">
                          <div className="h-16 w-24 shrink-0 overflow-hidden bg-black">
                            <img
                              src={studio.referencePreview}
                              alt="Uploaded source frame"
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-medium text-white">
                              {studio.referenceName || "Reference image"}
                            </p>
                            <p className="mt-0.5 text-[11px] text-zinc-400">
                              Anchored as initial motion frame
                            </p>
                            <button
                              type="button"
                              onClick={() => fileInputRef.current?.click()}
                              className="mt-1.5 text-[11px] font-medium text-[#7BC0E3] hover:text-white cursor-pointer"
                            >
                              Replace file
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="flex w-full items-center gap-3 border border-dashed border-[#273140] bg-[#090B10] px-4 py-3.5 text-left transition-colors hover:border-[#5B9EC2] hover:bg-[#0E1620] cursor-pointer"
                        >
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center border border-[#202938] bg-[#0F131B] text-zinc-300">
                            <Upload className="h-4 w-4" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-white">
                              Drop or upload a reference photo
                            </p>
                            <p className="mt-0.5 text-[11px] text-zinc-500">
                              PNG, JPG, or WebP up to 10 MB
                            </p>
                          </div>
                        </button>
                      )}
                    </div>

                    {/* Sample Reference Frames */}
                    <div className="mt-2.5">
                      <p className="mb-1.5 text-[11px] text-zinc-500">Or load a sample frame:</p>
                      <div className="grid grid-cols-3 gap-1.5">
                        {SAMPLE_REFERENCE_PHOTOS.map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() =>
                              studio.useSampleReferencePhoto(s.src, s.label, s.suggestedPrompt)
                            }
                            className="group flex flex-col overflow-hidden border border-[#1E2532] bg-[#090B10] text-left transition-colors hover:border-[#5B9EC2] cursor-pointer"
                          >
                            <div className="h-11 w-full overflow-hidden bg-black">
                              <img
                                src={s.src}
                                alt=""
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                              />
                            </div>
                            <span className="truncate px-1.5 py-1 text-[10px] font-medium text-zinc-300 group-hover:text-white">
                              {s.label}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Step 03: Prompt & Active Template */}
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="concept-b-prompt" className="text-xs font-medium text-zinc-300">
                        03. Prompt & Direction
                      </label>
                      <span className="font-mono-tech text-[11px] tabular-nums text-zinc-500">
                        {studio.prompt.length} / {STUDIO_ENGINE_SPECS.maxPromptLength}
                      </span>
                    </div>

                    {studio.selectedTemplate && (
                      <div className="mt-2 flex items-center justify-between gap-2 border border-[#243B4D] bg-[#0B1721] px-3 py-2 text-xs">
                        <span className="truncate text-[#9DD1EC]">
                          Template active: <strong className="text-white">{studio.selectedTemplate.label}</strong>
                        </span>
                        <button
                          type="button"
                          onClick={studio.clearSelectedTemplate}
                          aria-label="Detach active template"
                          className="text-zinc-400 hover:text-white cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}

                    <textarea
                      id="concept-b-prompt"
                      rows={4}
                      value={studio.prompt}
                      onChange={(e) => studio.setPrompt(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                          handleSubmitGeneration();
                        }
                      }}
                      maxLength={STUDIO_ENGINE_SPECS.maxPromptLength}
                      placeholder="Describe subject, camera movement, lighting, and pacing..."
                      className="mt-2.5 w-full resize-none border border-[#222A37] bg-[#07090D] p-3.5 text-sm leading-relaxed text-white placeholder:text-zinc-500 focus:border-[#5B9EC2] focus:outline-none"
                    />

                    {/* Style presets for style-supported templates */}
                    {studio.selectedTemplate?.supportsStyle && (
                      <div className="mt-3">
                        <p className="text-[11px] font-medium text-zinc-400">Style Treatment</p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {TEMPLATE_STYLES.map((st) => {
                            const active = studio.selectedStyleId === st.id;
                            return (
                              <button
                                key={st.id}
                                type="button"
                                aria-pressed={active}
                                onClick={() => handleStyleToggle(st.id)}
                                className={`min-h-[30px] border px-2.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                                  active
                                    ? "border-[#5B9EC2] bg-[#1F5B7C] text-white"
                                    : "border-[#202835] bg-[#090B10] text-zinc-300 hover:border-zinc-500 hover:text-white"
                                }`}
                              >
                                {st.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Quick Prompt Starters */}
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {PROMPT_STARTERS.slice(0, 3).map((starter) => (
                        <button
                          key={starter.id}
                          type="button"
                          onClick={() => {
                            studio.setPrompt(starter.prompt);
                            studio.setAspectRatio(starter.aspect);
                          }}
                          className="border border-[#1D2430] bg-[#090B10] px-2.5 py-1 text-[11px] text-zinc-400 transition-colors hover:border-[#394A60] hover:text-white cursor-pointer"
                        >
                          {starter.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Step 04: Output Settings & Real Cost Ledger */}
                  <div className="border-t border-[#1A202A] pt-5">
                    <p className="text-xs font-medium text-zinc-300">04. Output & Credit Summary</p>

                    {/* Aspect Ratio Switch */}
                    <div
                      role="group"
                      aria-label="Output aspect ratio"
                      className="mt-2.5 grid grid-cols-2 gap-2"
                    >
                      <button
                        type="button"
                        aria-pressed={studio.aspectRatio === "16:9"}
                        onClick={() => studio.setAspectRatio("16:9")}
                        className={`flex min-h-[40px] items-center justify-center gap-2 border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          studio.aspectRatio === "16:9"
                            ? "border-[#5B9EC2] bg-[#10212E] text-white"
                            : "border-[#1F2633] bg-[#090B10] text-zinc-400 hover:text-white"
                        }`}
                      >
                        <RectangleHorizontal className="h-4 w-4" />
                        <span>16:9 Widescreen</span>
                      </button>
                      <button
                        type="button"
                        aria-pressed={studio.aspectRatio === "9:16"}
                        onClick={() => studio.setAspectRatio("9:16")}
                        className={`flex min-h-[40px] items-center justify-center gap-2 border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          studio.aspectRatio === "9:16"
                            ? "border-[#5B9EC2] bg-[#10212E] text-white"
                            : "border-[#1F2633] bg-[#090B10] text-zinc-400 hover:text-white"
                        }`}
                      >
                        <RectangleVertical className="h-4 w-4" />
                        <span>9:16 Vertical</span>
                      </button>
                    </div>

                    {/* Crisp Spec Key-Value Table */}
                    <dl className="mt-4 divide-y divide-[#171C26] border-y border-[#171C26] text-xs">
                      <div className="flex items-center justify-between py-2">
                        <dt className="text-zinc-500">Video Model</dt>
                        <dd className="font-mono-tech text-zinc-200">
                          {STUDIO_ENGINE_SPECS.shortModelName}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between py-2">
                        <dt className="text-zinc-500">Output Spec</dt>
                        <dd className="font-mono-tech tabular-nums text-zinc-200">
                          {STUDIO_ENGINE_SPECS.resolution} · {STUDIO_ENGINE_SPECS.frameRate} fps ·{" "}
                          {STUDIO_ENGINE_SPECS.frameCount}f (~{STUDIO_ENGINE_SPECS.durationSeconds}s)
                        </dd>
                      </div>
                      <div className="flex items-center justify-between py-2">
                        <dt className="text-zinc-500">Render Cost</dt>
                        <dd className="font-mono-tech tabular-nums text-[#8BC8EA]">
                          ${STUDIO_ENGINE_SPECS.costUsd.toFixed(2)} · ≈ ₦
                          {STUDIO_ENGINE_SPECS.costNgn.toLocaleString()}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  {/* Validation / Status Alerts */}
                  {studio.error && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 border border-red-500/35 bg-red-950/30 p-3 text-xs leading-relaxed text-red-200"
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
                    <div className="flex items-center justify-between gap-2 border border-[#243B4D] bg-[#0B151E] px-3 py-2.5 text-xs text-[#A8D5EE]">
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

                {/* Primary Submit Actions */}
                <div className="mt-6 space-y-2.5 pt-2">
                  <button
                    type="button"
                    onClick={handleSubmitGeneration}
                    disabled={studio.generating}
                    className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 bg-[#1F5B7C] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#286F96] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer whitespace-nowrap"
                  >
                    {studio.generating ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Queuing Render…</span>
                      </>
                    ) : (
                      <>
                        <span>
                          Generate Video · ${STUDIO_ENGINE_SPECS.costUsd.toFixed(2)}
                        </span>
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </button>

                  {!studio.isAuthenticated && (
                    <button
                      type="button"
                      onClick={handleRunPreview}
                      disabled={studio.generating}
                      className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 border border-[#242D3B] bg-[#090B10] px-4 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-400 hover:text-white disabled:opacity-40 cursor-pointer whitespace-nowrap"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>Run Interactive Preview (Demo)</span>
                    </button>
                  )}

                  <p className="text-center text-[11px] text-zinc-500">
                    SuperGyra membership required for live video renders ·{" "}
                    <Link href="/upgrade" className="text-zinc-300 underline underline-offset-2 hover:text-white">
                      View plans
                    </Link>
                  </p>
                </div>
              </div>
            </aside>

            {/* ==============================================================
                RIGHT PANE: VISUAL TEMPLATE BROWSER + ACTIVE OUTPUT STAGE
               ============================================================== */}
            <div className="min-w-0 flex-1 bg-[#080A0E]">
              {/* Top Zone: High-Resolution Visual Template Browser & Animated Slider */}
              <section
                aria-label="Visual template browser"
                className="border-b border-[#1A202A] p-5 sm:p-7"
              >
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h2 className="font-display text-lg font-semibold tracking-tight text-white">
                      Template Library
                    </h2>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Browse curated visual treatments, compare results, and load directly into the
                      inspector.
                    </p>
                  </div>

                  {/* Category Filter Tabs + Slider Navigation */}
                  <div className="flex flex-wrap items-center gap-3">
                    <div
                      role="tablist"
                      aria-label="Template categories"
                      className="inline-flex flex-wrap border border-[#1E2532] bg-[#0D1016] p-0.5"
                    >
                      {CATEGORIES.map((cat) => {
                        const active = activeCategory === cat;
                        return (
                          <button
                            key={cat}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            onClick={() => {
                              setActiveCategory(cat);
                              setSpotlightMode("still");
                            }}
                            className={`px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                              active ? "bg-white text-black" : "text-zinc-400 hover:text-white"
                            }`}
                          >
                            {cat}
                          </button>
                        );
                      })}
                    </div>

                    <div className="inline-flex border border-[#222A37] bg-[#0D1016]">
                      <button
                        type="button"
                        onClick={() => stepSpotlight(-1)}
                        aria-label="Previous template card"
                        className="inline-flex h-9 w-9 items-center justify-center text-zinc-300 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => stepSpotlight(1)}
                        aria-label="Next template card"
                        className="inline-flex h-9 w-9 items-center justify-center border-l border-[#222A37] text-zinc-300 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Animated High-Res Horizontal Template Slider Track */}
                <div
                  ref={sliderTrackRef}
                  data-testid="concept-b-template-slider"
                  onPointerDown={handleTrackPointerDown}
                  onPointerMove={handleTrackPointerMove}
                  onPointerUp={handleTrackPointerUp}
                  onPointerCancel={handleTrackPointerUp}
                  className={`mt-5 flex gap-4 overflow-x-auto pb-3 gyra-scroll snap-x snap-mandatory ${
                    isDraggingTrack ? "cursor-grabbing select-none" : "cursor-grab"
                  }`}
                >
                  {filteredTemplates.map((tpl) => {
                    const isFocused = spotlightTemplate?.id === tpl.id;
                    const isLoaded = studio.selectedTemplateId === tpl.id;
                    return (
                      <div
                        key={tpl.id}
                        data-template-card={tpl.id}
                        className={`group relative w-[290px] sm:w-[350px] shrink-0 snap-start border transition-all duration-200 ${
                          isFocused
                            ? "border-[#5B9EC2] bg-[#0E151E]"
                            : "border-[#1C222E] bg-[#0B0E13] hover:border-[#324054]"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => selectSpotlight(tpl)}
                          className="block w-full text-left cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#5B9EC2]"
                        >
                          <div className="relative aspect-[16/10] w-full overflow-hidden bg-black">
                            <img
                              src={tpl.previewAfter}
                              alt={tpl.label}
                              draggable={false}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.04]"
                            />
                            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent" />
                            <div className="absolute inset-x-0 bottom-0 p-3.5">
                              <p className="text-[11px] text-zinc-300">
                                {tpl.category} · {tpl.outputLabel}
                              </p>
                              <p className="font-display mt-0.5 text-lg font-semibold text-white">
                                {tpl.label}
                              </p>
                            </div>
                          </div>
                        </button>

                        <div className="flex items-center justify-between gap-2 border-t border-[#181E29] px-3.5 py-2.5">
                          <span className="font-mono-tech text-[11px] tabular-nums text-zinc-400">
                            ${tpl.credits.toFixed(2)} · {tpl.recommendedAspect}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              selectSpotlight(tpl);
                              studio.applyTemplate(tpl, tpl.supportsStyle ? studio.selectedStyleId : null);
                            }}
                            className={`inline-flex min-h-[32px] items-center gap-1.5 px-3 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                              isLoaded
                                ? "bg-[#1F5B7C] text-white"
                                : "border border-[#2A3546] text-zinc-200 hover:border-white hover:text-white"
                            }`}
                          >
                            {isLoaded ? (
                              <>
                                <Check className="h-3.5 w-3.5" />
                                <span>Loaded</span>
                              </>
                            ) : (
                              <>
                                <Wand2 className="h-3.5 w-3.5" />
                                <span>Load</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Active Template Large Preview Stage */}
                {spotlightTemplate && (
                  <div className="mt-5 grid grid-cols-1 border border-[#1E2532] bg-[#0B0E14] xl:grid-cols-12">
                    {/* Large Visual Media Preview */}
                    <div className="relative bg-black xl:col-span-7">
                      <div className="relative aspect-[16/10] w-full overflow-hidden">
                        {spotlightMode === "compare" && spotlightTemplate.hasBeforeAfter ? (
                          <BeforeAfterSlider
                            beforeSrc={spotlightTemplate.previewBefore}
                            afterSrc={spotlightTemplate.previewAfter}
                            beforeLabel="Original"
                            afterLabel={spotlightTemplate.label}
                            alt={spotlightTemplate.label}
                            className="h-full w-full"
                          />
                        ) : spotlightMode === "motion" && spotlightTemplate.videoPreviewSrc ? (
                          <video
                            key={spotlightTemplate.videoPreviewSrc}
                            src={spotlightTemplate.videoPreviewSrc}
                            poster={spotlightTemplate.previewAfter}
                            autoPlay
                            loop
                            muted
                            playsInline
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <img
                            src={spotlightTemplate.previewAfter}
                            alt={`${spotlightTemplate.label} high-resolution preview`}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        )}

                        {/* Clean Stage View Mode Toggle */}
                        <div className="absolute left-3 top-3 z-20 inline-flex border border-white/[0.14] bg-black/80 p-0.5 backdrop-blur-sm">
                          <button
                            type="button"
                            onClick={() => setSpotlightMode("still")}
                            className={`px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                              spotlightMode === "still"
                                ? "bg-white text-black"
                                : "text-zinc-300 hover:text-white"
                            }`}
                          >
                            Preview
                          </button>
                          {spotlightTemplate.videoPreviewSrc && (
                            <button
                              type="button"
                              onClick={() => setSpotlightMode("motion")}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                                spotlightMode === "motion"
                                  ? "bg-white text-black"
                                  : "text-zinc-300 hover:text-white"
                              }`}
                            >
                              <Play className="h-3 w-3" />
                              <span>Motion</span>
                            </button>
                          )}
                          {spotlightTemplate.hasBeforeAfter && (
                            <button
                              type="button"
                              onClick={() => setSpotlightMode("compare")}
                              className={`px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                                spotlightMode === "compare"
                                  ? "bg-white text-black"
                                  : "text-zinc-300 hover:text-white"
                              }`}
                            >
                              Before / After
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Template Detail Spec Column */}
                    <div className="flex flex-col justify-between border-t border-[#1A202A] p-5 xl:col-span-5 xl:border-l xl:border-t-0">
                      <div>
                        <p className="text-xs text-zinc-400">
                          {spotlightTemplate.category} · {spotlightTemplate.outputLabel}
                        </p>
                        <h3 className="font-display mt-1 text-2xl font-semibold tracking-tight text-white">
                          {spotlightTemplate.label}
                        </h3>
                        <p className="mt-2 text-sm leading-relaxed text-zinc-300">
                          {spotlightTemplate.description}
                        </p>

                        <div className="mt-4 border border-[#1A212D] bg-[#080A0F] p-3">
                          <p className="text-[11px] font-medium text-zinc-500">Template Prompt</p>
                          <p className="mt-1 text-xs leading-relaxed text-zinc-300">
                            {spotlightTemplate.prompt}
                          </p>
                        </div>
                      </div>

                      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#181E29] pt-4">
                        <div className="font-mono-tech text-xs tabular-nums text-zinc-400">
                          <span className="text-white">${spotlightTemplate.credits.toFixed(2)}</span>{" "}
                          · {spotlightTemplate.modelDisplay}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            studio.applyTemplate(
                              spotlightTemplate,
                              spotlightTemplate.supportsStyle ? studio.selectedStyleId : null
                            )
                          }
                          className="inline-flex min-h-[40px] items-center gap-2 bg-white px-4 text-xs font-semibold text-black transition-colors hover:bg-zinc-200 cursor-pointer whitespace-nowrap"
                        >
                          <Wand2 className="h-3.5 w-3.5" />
                          <span>Load into Inspector</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </section>

              {/* Bottom Zone: Output Preview Monitor & Render History */}
              <section aria-label="Output monitor and render queue" className="p-5 sm:p-7">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1A202A] pb-4">
                  <div>
                    <h2 className="font-display text-lg font-semibold tracking-tight text-white">
                      Render Monitor & Outputs
                    </h2>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Inspect active jobs, scrub finished renders, or review Gyra reference outputs.
                    </p>
                  </div>

                  <div
                    role="tablist"
                    aria-label="Output library view"
                    className="inline-flex border border-[#1E2532] bg-[#0D1016] p-0.5"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={outputTab === "renders"}
                      onClick={() => setOutputTab("renders")}
                      className={`px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        outputTab === "renders"
                          ? "bg-[#1F5B7C] text-white"
                          : "text-zinc-400 hover:text-white"
                      }`}
                    >
                      Your Queue ({studio.jobs.length})
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={outputTab === "reel"}
                      onClick={() => setOutputTab("reel")}
                      className={`px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        outputTab === "reel"
                          ? "bg-[#1F5B7C] text-white"
                          : "text-zinc-400 hover:text-white"
                      }`}
                    >
                      Sample Reel ({studio.demoReel.length})
                    </button>
                  </div>
                </div>

                {activeMonitorJob ? (
                  <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-12">
                    {/* Primary Active Video Monitor */}
                    <div className="border border-[#1D2431] bg-[#0B0E14] xl:col-span-8">
                      <div className="relative aspect-video w-full bg-black">
                        {activeMonitorJob.status === "completed" && activeMonitorJob.video_url ? (
                          <video
                            key={activeMonitorJob.video_url}
                            src={activeMonitorJob.video_url}
                            poster={activeMonitorJob.poster_url ?? undefined}
                            controls
                            loop
                            muted
                            playsInline
                            className="h-full w-full object-cover"
                          />
                        ) : activeMonitorJob.status === "error" ? (
                          <div className="flex h-full flex-col items-center justify-center p-6 text-center">
                            <AlertCircle className="h-6 w-6 text-red-400" />
                            <p className="mt-2 text-sm font-medium text-red-300">
                              Render failed
                            </p>
                            <p className="mt-1 text-xs text-zinc-500">
                              {activeMonitorJob.error || "Unknown error"}
                            </p>
                          </div>
                        ) : (
                          <div className="flex h-full flex-col items-center justify-center p-6 text-center">
                            <Loader2 className="h-7 w-7 animate-spin text-[#6EB2D8]" />
                            <p className="mt-3 text-sm font-medium text-white">
                              {activeMonitorJob.status === "queued"
                                ? "Queued on GPU cluster…"
                                : "Rendering 720p frames…"}
                            </p>
                            <p className="mt-1 font-mono-tech text-xs text-zinc-400">
                              {activeMonitorJob.isDemoPreview
                                ? "Interactive Demo Preview · No credit charge"
                                : `Estimated ${STUDIO_ENGINE_SPECS.estimatedTimeLabel}`}
                            </p>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#181E29] px-4 py-3">
                        <div className="min-w-0 flex-1">
                          <p className="text-xs text-zinc-400">
                            <span>{activeMonitorJob.aspectRatio || "16:9"}</span>
                            <span className="mx-1.5">·</span>
                            <span>720p · 24 fps</span>
                            {activeMonitorJob.isDemoPreview && (
                              <>
                                <span className="mx-1.5">·</span>
                                <span className="text-[#8BC8EA]">Demo Preview</span>
                              </>
                            )}
                          </p>
                          <p className="mt-1 text-xs text-zinc-200 line-clamp-2">
                            {activeMonitorJob.prompt}
                          </p>
                        </div>

                        {activeMonitorJob.status === "completed" && activeMonitorJob.video_url && (
                          <button
                            type="button"
                            onClick={() =>
                              void studio.downloadVideo(
                                activeMonitorJob.video_url!,
                                activeMonitorJob.prompt
                              )
                            }
                            className="inline-flex min-h-[36px] items-center gap-1.5 border border-[#273244] px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-white hover:text-white cursor-pointer whitespace-nowrap"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Download MP4</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Queue Filmstrip List */}
                    <div className="space-y-2 xl:col-span-4">
                      <p className="text-xs font-medium text-zinc-400">
                        {outputTab === "renders" ? "Recent Renders" : "Reference Clips"}
                      </p>
                      <div className="max-h-[340px] space-y-2 overflow-y-auto pr-1 gyra-scroll">
                        {activeList.map((job) => {
                          const selected = job.id === activeMonitorJob.id;
                          return (
                            <button
                              key={job.id}
                              type="button"
                              onClick={() => setSelectedJobId(job.id)}
                              className={`flex w-full items-start gap-3 border p-2.5 text-left transition-colors cursor-pointer ${
                                selected
                                  ? "border-[#5B9EC2] bg-[#0F1A24]"
                                  : "border-[#1A202C] bg-[#0B0E14] hover:border-[#2C3748]"
                              }`}
                            >
                              <div className="flex h-12 w-20 shrink-0 items-center justify-center overflow-hidden bg-black">
                                {job.poster_url ? (
                                  <img
                                    src={job.poster_url}
                                    alt=""
                                    referrerPolicy="no-referrer"
                                    className="h-full w-full object-cover"
                                  />
                                ) : (
                                  <Film className="h-4 w-4 text-zinc-600" />
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-medium text-zinc-100 line-clamp-2">
                                  {job.prompt}
                                </p>
                                <p className="mt-1 font-mono-tech text-[10px] text-zinc-400">
                                  {job.status === "completed"
                                    ? "Completed"
                                    : job.status === "error"
                                      ? "Failed"
                                      : "Rendering"}
                                  {job.isDemoPreview ? " · Demo" : ""}
                                </p>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="mt-5 flex flex-col items-start justify-between gap-5 border border-[#1B222E] bg-[#0B0E14] p-6 sm:flex-row sm:items-center sm:p-8">
                    <div className="max-w-lg">
                      <Film className="h-5 w-5 text-zinc-500" />
                      <h3 className="font-display mt-2.5 text-lg font-semibold text-white">
                        Ready to render your first clip
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                        Configure a workflow in the inspector on the left or load any template above.
                        Every render generates a 720p, 24 fps clip (~5 seconds) for $
                        {STUDIO_ENGINE_SPECS.costUsd.toFixed(2)}.
                      </p>
                      <div className="mt-4 flex flex-wrap gap-2.5">
                        <button
                          type="button"
                          onClick={handleRunPreview}
                          className="inline-flex min-h-[38px] items-center gap-2 bg-[#1F5B7C] px-4 text-xs font-medium text-white transition-colors hover:bg-[#286F96] cursor-pointer whitespace-nowrap"
                        >
                          <Play className="h-3.5 w-3.5" />
                          <span>Test Output Monitor (Demo)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setOutputTab("reel")}
                          className="inline-flex min-h-[38px] items-center border border-[#263042] px-4 text-xs font-medium text-zinc-300 transition-colors hover:border-white hover:text-white cursor-pointer whitespace-nowrap"
                        >
                          Browse Sample Reel
                        </button>
                      </div>
                    </div>

                    <div className="border-t border-[#1A202A] pt-4 text-xs text-zinc-400 sm:max-w-xs sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0">
                      <p className="font-medium text-zinc-200">Still Image Generation</p>
                      <p className="mt-1 leading-relaxed">
                        Gyra Flux &amp; Gyra Pro Ultra image editing currently run inside Gyra Chat.
                      </p>
                      <Link
                        href="/dashboard"
                        className="mt-2 inline-flex items-center gap-1 font-medium text-[#7BC0E3] hover:text-white"
                      >
                        <span>Open Gyra Chat</span>
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </div>
                )}
              </section>
            </div>
          </div>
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
