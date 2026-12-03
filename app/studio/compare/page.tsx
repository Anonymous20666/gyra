import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowUpRight,
  Check,
  Film,
  Image as ImageIcon,
  Layers,
  LayoutPanelLeft,
  SlidersHorizontal,
  Sparkles,
  Wallet,
} from "lucide-react";
import GyraMark from "../../components/GyraMark";
import { ConceptSwitchRibbon } from "../redesign/StudioPrimitives";
import { STUDIO_ENGINE_SPECS } from "../redesign/studioCore";

export const metadata: Metadata = {
  title: "Gyra Studio — Compare Redesign Concepts",
  description:
    "Side-by-side comparison of Concept A (Cinematic Creative Studio) and Concept B (Professional Creator Workspace) grounded in Gyra Studio's real backend capabilities.",
};

const COMPARISON_ROWS = [
  {
    dimension: "Visual philosophy",
    conceptA:
      "Media-first gallery. Edge-to-edge editorial frames, restrained chrome, and cinematic focus on visual craft.",
    conceptB:
      "Structured creator workstation. Persistent docked inspector, explicit parameters, and active output monitor.",
  },
  {
    dimension: "Template showcase",
    conceptA:
      "Full-bleed interactive hero carousel with drag/swipe, live motion preview, interactive Before/After split slider, and a wide filmstrip deck.",
    conceptB:
      "Category-filtered horizontal high-resolution template slider paired with a live spotlight preview and one-click load into the inspector.",
  },
  {
    dimension: "Prompt & photo workflow",
    conceptA:
      "Integrated bottom-anchored composer dock with explicit Text-to-Video / Animate Photo / Template tabs, aspect ratio selector, and drag-and-drop still frame.",
    conceptB:
      "Dedicated left creation inspector organizing mode, reference photo upload, style presets, prompt starters, and pre-flight cost checks above the fold.",
  },
  {
    dimension: "Generation outputs",
    conceptA:
      "Editorial Screening Room below the stage displaying live render queue status, local reel samples, and click-to-inspect modal playback.",
    conceptB:
      "Dedicated Output Monitor & Render Queue pane with live progress state, aspect badge, full playback controls, and download actions.",
  },
  {
    dimension: "Best suited for",
    conceptA:
      "First-impression brand elevation, visual inspiration, and creators exploring templates before refining prompts.",
    conceptB:
      "Repeat production workflows, precise parameter visibility, transparent credit planning, and power users iterating rapidly.",
  },
] as const;

const AUDIT_FACTS = [
  {
    icon: Film,
    title: "Real Imagine engine",
    detail: `Backed by ${STUDIO_ENGINE_SPECS.backendModelId} via /api/v1/video/generate (${STUDIO_ENGINE_SPECS.resolution}, ${STUDIO_ENGINE_SPECS.frameRate} fps, ${STUDIO_ENGINE_SPECS.frameCount} frames ≈ ${STUDIO_ENGINE_SPECS.durationSeconds}s). Supports Text-to-Video and Image-to-Video photo animation.`,
  },
  {
    icon: SlidersHorizontal,
    title: "Unlocked aspect ratio",
    detail:
      "The backend already accepts aspectRatio (16:9 or 9:16), but current /studio never exposed it. Both redesign concepts surface this real control directly.",
  },
  {
    icon: Wallet,
    title: "Real pricing & credits",
    detail: `Each live render costs $${STUDIO_ENGINE_SPECS.costUsd.toFixed(2)} (≈ ₦${STUDIO_ENGINE_SPECS.costNgn.toLocaleString()}) and requires an active SuperGyra subscription plus sufficient balance via /api/v1/subscription/status.`,
  },
  {
    icon: Layers,
    title: "Honest Ask & Build routing",
    detail:
      "Inside production /studio, Ask and Build are empty 'coming soon' views. Both concepts route directly to Gyra Chat (/dashboard) with prompt handoff and Gyra Coding (/coding).",
  },
] as const;

export default function StudioComparePage() {
  return (
    <div className="min-h-screen bg-[#06070A] text-[#F4F5F7] antialiased">
      <ConceptSwitchRibbon active="compare" />

      {/* Top Navigation Header */}
      <header className="border-b border-[#181B23] bg-[#06070A]/95">
        <div className="mx-auto flex max-w-[1360px] items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <div className="flex items-center gap-3">
            <Link href="/" className="flex items-center gap-2.5 text-white hover:opacity-90">
              <GyraMark size={24} className="text-white" />
              <span className="font-display text-lg font-semibold tracking-tight">Gyra Studio</span>
            </Link>
            <span className="hidden h-4 w-px bg-[#222734] sm:inline-block" />
            <span className="hidden text-xs text-zinc-400 sm:inline">
              Redesign Comparison Hub
            </span>
          </div>
          <Link
            href="/studio"
            className="inline-flex items-center gap-1.5 border border-[#232836] bg-[#0D1017] px-3.5 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-[#3A4357] hover:text-white"
          >
            Open Current Studio
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-[1360px] px-5 py-10 sm:px-8 sm:py-14">
        {/* Intro */}
        <section className="max-w-3xl">
          <p className="font-mono-tech text-[11px] uppercase tracking-[0.2em] text-[#5EB0D9]">
            Two Independent Studio Directions
          </p>
          <h1 className="mt-3 font-display text-3xl font-semibold tracking-tight text-white sm:text-5xl">
            Compare Concept A and Concept B
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-zinc-400 sm:text-base">
            Both prototypes share a single clean engine wired to Gyra&apos;s real backend routes (
            <span className="font-mono-tech text-xs text-zinc-300">/api/v1/video/*</span> and{" "}
            <span className="font-mono-tech text-xs text-zinc-300">/api/v1/subscription/status</span>
            ), replace all emoji icons with crisp Lucide vector controls, and feature high-resolution
            local visual showcases. Open each concept independently on desktop or mobile to evaluate
            the layout, motion carousel, and workflow ergonomics.
          </p>
        </section>

        {/* Concept Launch Cards */}
        <section
          aria-label="Design Concepts"
          className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-2"
        >
          {/* Concept A Card */}
          <article className="group flex flex-col overflow-hidden border border-[#1E232F] bg-[#0A0C12] transition-colors hover:border-[#30394C]">
            <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#0D1017]">
              <img
                src="/studio-templates/reimagine-after.jpg"
                alt="Concept A Cinematic Creative Studio preview"
                className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.03]"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0A0C12] via-[#0A0C12]/35 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 flex items-end justify-between p-5 sm:p-6">
                <div>
                  <span className="inline-flex items-center gap-1.5 border border-white/15 bg-black/55 px-2.5 py-1 font-mono-tech text-[11px] uppercase tracking-[0.14em] text-zinc-200 backdrop-blur-sm">
                    <Sparkles className="h-3 w-3 text-[#5EB0D9]" />
                    Concept A
                  </span>
                  <h2 className="mt-2.5 font-display text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                    Cinematic Creative Studio
                  </h2>
                </div>
              </div>
            </div>

            <div className="flex flex-1 flex-col justify-between p-5 sm:p-6">
              <div>
                <p className="text-sm leading-relaxed text-zinc-300">
                  An immersive, media-first studio that turns &ldquo;Create from Template&rdquo;
                  into a large interactive hero showcase. Drag or swipe between high-res scenes,
                  compare Before &amp; After transformations directly on the canvas, preview real
                  video motion, and compose prompts in a refined bottom dock.
                </p>
                <ul className="mt-5 space-y-2.5 text-xs text-zinc-400">
                  <li className="flex items-start gap-2.5">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#5EB0D9]" />
                    <span>
                      Full-width animated template carousel with drag, keyboard, and filmstrip
                      controls
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#5EB0D9]" />
                    <span>
                      Live Still / Before-After / Motion view modes right inside the hero showcase
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#5EB0D9]" />
                    <span>
                      Integrated prompt &amp; reference photo dock + editorial Screening Room
                    </span>
                  </li>
                </ul>
              </div>

              <div className="mt-6 flex items-center justify-between border-t border-[#1A1F2B] pt-5">
                <span className="font-mono-tech text-xs text-zinc-500">/studio/concept-a</span>
                <Link
                  href="/studio/concept-a"
                  className="inline-flex items-center gap-2 bg-[#1F5B7C] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#276E95]"
                >
                  Launch Concept A
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          </article>

          {/* Concept B Card */}
          <article className="group flex flex-col overflow-hidden border border-[#1E232F] bg-[#0A0C12] transition-colors hover:border-[#30394C]">
            <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#0D1017]">
              <img
                src="/studio-templates/ecommerce-after.jpg"
                alt="Concept B Professional Creator Workspace preview"
                className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.03]"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0A0C12] via-[#0A0C12]/35 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 flex items-end justify-between p-5 sm:p-6">
                <div>
                  <span className="inline-flex items-center gap-1.5 border border-white/15 bg-black/55 px-2.5 py-1 font-mono-tech text-[11px] uppercase tracking-[0.14em] text-zinc-200 backdrop-blur-sm">
                    <LayoutPanelLeft className="h-3 w-3 text-[#5EB0D9]" />
                    Concept B
                  </span>
                  <h2 className="mt-2.5 font-display text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                    Professional Creator Workspace
                  </h2>
                </div>
              </div>
            </div>

            <div className="flex flex-1 flex-col justify-between p-5 sm:p-6">
              <div>
                <p className="text-sm leading-relaxed text-zinc-300">
                  A structured dark workstation built for clarity, repeatability, and fast creative
                  iteration. Separates creation controls, active output monitoring, and a visual
                  horizontal template browser into clean, disciplined surfaces with transparent
                  engine specs and credit math.
                </p>
                <ul className="mt-5 space-y-2.5 text-xs text-zinc-400">
                  <li className="flex items-start gap-2.5">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#5EB0D9]" />
                    <span>
                      Docked Creation Inspector with clear workflow switcher, photo dropzone &amp;
                      styles
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#5EB0D9]" />
                    <span>
                      High-resolution horizontal template slider with category tabs &amp; live
                      spotlight
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#5EB0D9]" />
                    <span>
                      Explicit model telemetry (LTX-Video 13B, 720p, 24fps, $2.00) &amp; Render
                      Queue
                    </span>
                  </li>
                </ul>
              </div>

              <div className="mt-6 flex items-center justify-between border-t border-[#1A1F2B] pt-5">
                <span className="font-mono-tech text-xs text-zinc-500">/studio/concept-b</span>
                <Link
                  href="/studio/concept-b"
                  className="inline-flex items-center gap-2 bg-white px-4 py-2 text-xs font-semibold text-[#06070A] transition-colors hover:bg-zinc-200"
                >
                  Launch Concept B
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          </article>
        </section>

        {/* Side-by-Side Comparison Matrix */}
        <section className="mt-14" aria-labelledby="comparison-heading">
          <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
            <div>
              <p className="font-mono-tech text-[11px] uppercase tracking-[0.18em] text-zinc-500">
                Architectural Breakdown
              </p>
              <h2
                id="comparison-heading"
                className="mt-1.5 font-display text-2xl font-semibold tracking-tight text-white"
              >
                Visual &amp; Usability Differences
              </h2>
            </div>
            <span className="text-xs text-zinc-500">
              Production /studio remains untouched for baseline comparison
            </span>
          </div>

          <div className="mt-5 overflow-x-auto border border-[#1B202B] bg-[#090B10]">
            <table className="w-full min-w-[680px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#1B202B] bg-[#0D1017] text-xs uppercase tracking-wider text-zinc-400">
                  <th className="w-[180px] px-5 py-3.5 font-mono-tech font-medium">Dimension</th>
                  <th className="px-5 py-3.5 font-medium text-white">
                    Concept A · Cinematic Creative Studio
                  </th>
                  <th className="px-5 py-3.5 font-medium text-white">
                    Concept B · Professional Creator Workspace
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#161A24] text-xs leading-relaxed text-zinc-300">
                {COMPARISON_ROWS.map((row) => (
                  <tr key={row.dimension} className="align-top">
                    <td className="px-5 py-4 font-medium text-zinc-200">{row.dimension}</td>
                    <td className="px-5 py-4 text-zinc-400">{row.conceptA}</td>
                    <td className="px-5 py-4 text-zinc-400">{row.conceptB}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Product Audit Ground Truth */}
        <section className="mt-14" aria-labelledby="audit-heading">
          <div className="flex items-center gap-2">
            <ImageIcon className="h-4 w-4 text-[#5EB0D9]" />
            <p className="font-mono-tech text-[11px] uppercase tracking-[0.18em] text-zinc-400">
              Grounded in Phase One Codebase Audit
            </p>
          </div>
          <h2
            id="audit-heading"
            className="mt-1.5 font-display text-2xl font-semibold tracking-tight text-white"
          >
            Verified Gyra Studio Capabilities &amp; Constraints
          </h2>

          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
            {AUDIT_FACTS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="border border-[#1A1F2B] bg-[#090B10] p-5"
                >
                  <div className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 text-[#5EB0D9]" />
                    <h3 className="text-sm font-semibold text-white">{item.title}</h3>
                  </div>
                  <p className="mt-2.5 text-xs leading-relaxed text-zinc-400">{item.detail}</p>
                </div>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
}
