import { NGN_PER_USD, VIDEO_COST_USD, usdToNgn } from "@/app/lib/paymentConfig";

export type StudioSection = "ask" | "imagine" | "build";
export type StudioWorkflow = "text-to-video" | "animate-photo" | "template";
export type StudioAspectRatio = "16:9" | "9:16";
export type TemplateCategory = "All" | "Photo Edit" | "Video" | "Product" | "Cinematic";

export interface RawApiTemplate {
  id: string;
  label: string;
  category: string;
  prompt: string;
  description: string;
  previewBefore: string;
  previewAfter: string;
  model: string;
  credits: number;
}

export interface StudioTemplate {
  id: string;
  label: string;
  category: Exclude<TemplateCategory, "All">;
  prompt: string;
  description: string;
  previewBefore: string;
  previewAfter: string;
  videoPreviewSrc?: string;
  hasBeforeAfter: boolean;
  supportsStyle: boolean;
  recommendedWorkflow: StudioWorkflow;
  recommendedAspect: StudioAspectRatio;
  outputLabel: string;
  modelDisplay: string;
  credits: number;
}

export interface StudioJob {
  id: string;
  request_id: string;
  prompt: string;
  status: "queued" | "in_progress" | "completed" | "error";
  video_url?: string | null;
  poster_url?: string | null;
  error?: string | null;
  created_at: string;
  aspectRatio?: StudioAspectRatio;
  workflow?: StudioWorkflow;
  isDemoPreview?: boolean;
}

export interface StyleOption {
  id: string;
  label: string;
  modifier: string;
}

export const STUDIO_ENGINE_SPECS = {
  backendModelId: "fal-ai/ltx-video-13b-distilled",
  displayModelName: "Vinsin Motion · LTX-Video 13B",
  shortModelName: "LTX-Video 13B",
  resolution: "720p",
  frameRate: 24,
  frameCount: 121,
  durationSeconds: 5,
  maxPromptLength: 2000,
  costUsd: VIDEO_COST_USD,
  costNgn: usdToNgn(VIDEO_COST_USD),
  ngnPerUsd: NGN_PER_USD,
  estimatedTimeLabel: "30–90s",
} as const;

export const TEMPLATE_STYLES: readonly StyleOption[] = [
  { id: "cinematic", label: "Cinematic Film", modifier: "cinematic 35mm film grade, natural contrast" },
  { id: "chibi", label: "Chibi 3D", modifier: "chibi-style tactile 3D miniature character" },
  { id: "comic", label: "Graphic Comic", modifier: "crisp ink graphic novel illustration" },
  { id: "3d", label: "Sculpted 3D", modifier: "high-craft studio 3D render with soft rim lighting" },
  { id: "70s", label: "70s Street", modifier: "1970s warm Kodak street photography look" },
  { id: "80s-anime", label: "80s Anime", modifier: "1980s hand-painted cel anime aesthetic" },
  { id: "film", label: "Sunday Film", modifier: "warm Sunday morning natural film grain" },
] as const;

export const PROMPT_STARTERS: readonly {
  id: string;
  label: string;
  workflow: StudioWorkflow;
  aspect: StudioAspectRatio;
  prompt: string;
}[] = [
  {
    id: "lagos-dusk",
    label: "Victoria Island twilight drone",
    workflow: "text-to-video",
    aspect: "16:9",
    prompt:
      "Slow cinematic drone glide over Victoria Island lagoon at twilight, calm dark water mirroring architectural warm tungsten lights, subtle haze, 24fps",
  },
  {
    id: "editorial-motion",
    label: "Studio portrait subtle motion",
    workflow: "animate-photo",
    aspect: "9:16",
    prompt:
      "Subtle 85mm cinema motion from this portrait, gentle natural head turn, soft wind movement, luminous key light and shallow bokeh background",
  },
  {
    id: "product-orbit",
    label: "Luxury product 18° orbit",
    workflow: "animate-photo",
    aspect: "16:9",
    prompt:
      "Smooth 18-degree macro orbital camera glide around the product on honed dark stone, soft sweeping rim highlight across metallic surfaces",
  },
  {
    id: "rain-window",
    label: "Rain on glass slow motion",
    workflow: "text-to-video",
    aspect: "16:9",
    prompt:
      "Intimate slow-motion shot of warm evening raindrops streaking down a dark window overlooking blurred amber city traffic, shallow depth of field",
  },
] as const;

export const SAMPLE_REFERENCE_PHOTOS: readonly {
  id: string;
  label: string;
  src: string;
  suggestedPrompt: string;
}[] = [
  {
    id: "sample-portrait",
    label: "Editorial Portrait",
    src: "/studio-templates/headshot-after.jpg",
    suggestedPrompt:
      "Animate with gentle 85mm cinema camera drift, soft natural eye movement and subtle sculpted studio light shift across the backdrop",
  },
  {
    id: "sample-product",
    label: "Studio Product",
    src: "/studio-templates/ecommerce-after.jpg",
    suggestedPrompt:
      "Smooth macro orbital sweep around the matte-black espresso unit on dark slate with delicate steam rising in warm studio light",
  },
  {
    id: "sample-coast",
    label: "Volcanic Coast",
    src: "/studio-templates/loop-after.jpg",
    suggestedPrompt:
      "Calm aerial glide over curling ocean waves and black volcanic sand at golden hour twilight with drifting sea mist",
  },
] as const;

export const DEMO_REEL_SAMPLES: readonly StudioJob[] = [
  {
    id: "sample-reel-1",
    request_id: "sample-editorial-muse",
    prompt:
      "Intimate 85mm cinema close-up in a softly lit warm beauty studio, subtle natural motion and luminous skin tones.",
    status: "completed",
    video_url: "/video-samples/editorial-muse.mp4",
    poster_url: "/video-samples/editorial-muse-f001.webp",
    created_at: "2026-12-01T14:20:00.000Z",
    aspectRatio: "16:9",
    workflow: "animate-photo",
    isDemoPreview: true,
  },
  {
    id: "sample-reel-2",
    request_id: "sample-pavilion-relight",
    prompt:
      "Calm architectural dolly glide across a cantilevered concrete pavilion over still water at blue hour, warm 2700K soffit reflections.",
    status: "completed",
    video_url: "/video-samples/pavilion-relight.mp4",
    poster_url: "/video-samples/pavilion-relight-f001.webp",
    created_at: "2026-12-01T11:05:00.000Z",
    aspectRatio: "16:9",
    workflow: "text-to-video",
    isDemoPreview: true,
  },
  {
    id: "sample-reel-3",
    request_id: "sample-monitor-orbit",
    prompt:
      "Smooth 18-degree macro studio orbital glide around a precision-milled obsidian aluminum acoustic monitor, sweeping steel-blue rim light.",
    status: "completed",
    video_url: "/video-samples/monitor-orbit.mp4",
    poster_url: "/video-samples/monitor-orbit-f001.webp",
    created_at: "2026-11-30T19:40:00.000Z",
    aspectRatio: "16:9",
    workflow: "animate-photo",
    isDemoPreview: true,
  },
  {
    id: "sample-reel-4",
    request_id: "sample-tourbillon-flare",
    prompt:
      "Horological macro motion study tracking brushed Grade-5 titanium bridges and sapphire reflections under controlled studio rim light.",
    status: "completed",
    video_url: "/video-samples/tourbillon-flare.mp4",
    poster_url: "/video-samples/tourbillon-flare-f001.webp",
    created_at: "2026-11-29T16:12:00.000Z",
    aspectRatio: "16:9",
    workflow: "template",
    isDemoPreview: true,
  },
];

/**
 * High-resolution local visual assets mapped to Vinsin Studio's real templates
 * from /api/v1/video/templates. Replaces brittle external Unsplash URLs with
 * crisp, consistent local photography and motion video loops.
 */
const CURATED_TEMPLATE_VISUALS: Record<
  string,
  {
    previewBefore: string;
    previewAfter: string;
    videoPreviewSrc?: string;
    hasBeforeAfter: boolean;
    supportsStyle: boolean;
    recommendedWorkflow: StudioWorkflow;
    recommendedAspect: StudioAspectRatio;
    outputLabel: string;
  }
> = {
  reimagine: {
    previewBefore: "/studio-templates/reimagine-before.jpg",
    previewAfter: "/studio-templates/reimagine-after.jpg",
    videoPreviewSrc: "/video-samples/pavilion-relight.mp4",
    hasBeforeAfter: true,
    supportsStyle: true,
    recommendedWorkflow: "template",
    recommendedAspect: "16:9",
    outputLabel: "Relight & Style Motion",
  },
  space: {
    previewBefore: "/studio-templates/space-scene.jpg",
    previewAfter: "/studio-templates/space-scene.jpg",
    videoPreviewSrc: "/video-samples/aero-windtunnel.mp4",
    hasBeforeAfter: false,
    supportsStyle: false,
    recommendedWorkflow: "text-to-video",
    recommendedAspect: "16:9",
    outputLabel: "Cinematic Scene · 16:9",
  },
  headshot: {
    previewBefore: "/studio-templates/reimagine-before.jpg",
    previewAfter: "/studio-templates/headshot-after.jpg",
    videoPreviewSrc: "/video-samples/editorial-muse.mp4",
    hasBeforeAfter: false,
    supportsStyle: false,
    recommendedWorkflow: "animate-photo",
    recommendedAspect: "9:16",
    outputLabel: "Studio Portrait Motion",
  },
  ecommerce: {
    previewBefore: "/studio-templates/ecommerce-after.jpg",
    previewAfter: "/studio-templates/ecommerce-after.jpg",
    videoPreviewSrc: "/video-samples/monitor-orbit.mp4",
    hasBeforeAfter: false,
    supportsStyle: false,
    recommendedWorkflow: "animate-photo",
    recommendedAspect: "16:9",
    outputLabel: "Product Showcase Orbit",
  },
  loop: {
    previewBefore: "/studio-templates/loop-after.jpg",
    previewAfter: "/studio-templates/loop-after.jpg",
    videoPreviewSrc: "/video-samples/pavilion-relight.mp4",
    hasBeforeAfter: false,
    supportsStyle: false,
    recommendedWorkflow: "text-to-video",
    recommendedAspect: "16:9",
    outputLabel: "Seamless Motion Loop",
  },
  chibi: {
    previewBefore: "/studio-templates/headshot-after.jpg",
    previewAfter: "/studio-templates/chibi-character.jpg",
    hasBeforeAfter: true,
    supportsStyle: true,
    recommendedWorkflow: "animate-photo",
    recommendedAspect: "9:16",
    outputLabel: "Stylized 3D Character",
  },
  "bg-removal": {
    previewBefore: "/studio-templates/reimagine-before.jpg",
    previewAfter: "/studio-templates/bg-change-after.jpg",
    videoPreviewSrc: "/video-samples/optics-aperture.mp4",
    hasBeforeAfter: true,
    supportsStyle: false,
    recommendedWorkflow: "animate-photo",
    recommendedAspect: "16:9",
    outputLabel: "Scene Replacement",
  },
  "smart-resize": {
    previewBefore: "/studio-templates/smart-resize-after.jpg",
    previewAfter: "/studio-templates/smart-resize-after.jpg",
    videoPreviewSrc: "/video-samples/tourbillon-flare.mp4",
    hasBeforeAfter: false,
    supportsStyle: false,
    recommendedWorkflow: "animate-photo",
    recommendedAspect: "16:9",
    outputLabel: "Widescreen Reframe",
  },
};

export const FALLBACK_API_TEMPLATES: readonly RawApiTemplate[] = [
  {
    id: "reimagine",
    label: "Reimagine",
    category: "Photo Edit",
    prompt: "Reimagine this photo in a modern cinematic style",
    description:
      "Transform lighting, atmosphere, and visual treatment across your photograph with controllable film and stylized looks.",
    previewBefore: "/studio-templates/reimagine-before.jpg",
    previewAfter: "/studio-templates/reimagine-after.jpg",
    model: STUDIO_ENGINE_SPECS.backendModelId,
    credits: VIDEO_COST_USD,
  },
  {
    id: "space",
    label: "Space Scene",
    category: "Cinematic",
    prompt:
      "Cinematic space scene, nebula, a small figure standing on the edge, glowing teal particles",
    description:
      "Place your subject against an expansive basalt horizon and deep volumetric cosmic atmosphere.",
    previewBefore: "/studio-templates/space-scene.jpg",
    previewAfter: "/studio-templates/space-scene.jpg",
    model: STUDIO_ENGINE_SPECS.backendModelId,
    credits: VIDEO_COST_USD,
  },
  {
    id: "headshot",
    label: "Professional Headshot",
    category: "Photo Edit",
    prompt: "Professional studio headshot with soft key light and neutral background",
    description:
      "Elevate a portrait with sculpted studio key lighting, refined depth, and subtle camera motion.",
    previewBefore: "/studio-templates/reimagine-before.jpg",
    previewAfter: "/studio-templates/headshot-after.jpg",
    model: STUDIO_ENGINE_SPECS.backendModelId,
    credits: VIDEO_COST_USD,
  },
  {
    id: "ecommerce",
    label: "E-Commerce Photos",
    category: "Product",
    prompt: "Clean product shot on a studio background with soft shadows",
    description:
      "Stage products on minimal dark architectural surfaces with smooth orbital lighting reveals.",
    previewBefore: "/studio-templates/ecommerce-after.jpg",
    previewAfter: "/studio-templates/ecommerce-after.jpg",
    model: STUDIO_ENGINE_SPECS.backendModelId,
    credits: VIDEO_COST_USD,
  },
  {
    id: "loop",
    label: "Loop",
    category: "Video",
    prompt: "Create a seamless loop of this scene",
    description:
      "Turn dramatic landscapes or still frames into calm, continuous atmospheric motion loops.",
    previewBefore: "/studio-templates/loop-after.jpg",
    previewAfter: "/studio-templates/loop-after.jpg",
    model: STUDIO_ENGINE_SPECS.backendModelId,
    credits: VIDEO_COST_USD,
  },
  {
    id: "chibi",
    label: "Chibi",
    category: "Photo Edit",
    prompt: "Turn this photo into a chibi-style 3D character",
    description:
      "Reinterpret a portrait as a tactile miniature 3D collectible figure with studio rim lighting.",
    previewBefore: "/studio-templates/headshot-after.jpg",
    previewAfter: "/studio-templates/chibi-character.jpg",
    model: STUDIO_ENGINE_SPECS.backendModelId,
    credits: VIDEO_COST_USD,
  },
  {
    id: "bg-removal",
    label: "BG Removal & Change",
    category: "Photo Edit",
    prompt: "Remove the background and place the subject in a new setting",
    description:
      "Isolate your primary subject and composite it seamlessly into a dramatic new environment.",
    previewBefore: "/studio-templates/reimagine-before.jpg",
    previewAfter: "/studio-templates/bg-change-after.jpg",
    model: STUDIO_ENGINE_SPECS.backendModelId,
    credits: VIDEO_COST_USD,
  },
  {
    id: "smart-resize",
    label: "Smart Resize",
    category: "Photo Edit",
    prompt: "Smartly resize and reframe to a cinematic 16:9 aspect",
    description:
      "Expand framing cleanly to widescreen 16:9 while preserving composition and subject focus.",
    previewBefore: "/studio-templates/smart-resize-after.jpg",
    previewAfter: "/studio-templates/smart-resize-after.jpg",
    model: STUDIO_ENGINE_SPECS.backendModelId,
    credits: VIDEO_COST_USD,
  },
];

function normalizeCategory(raw: string): Exclude<TemplateCategory, "All"> {
  if (raw === "Video" || raw === "Product" || raw === "Cinematic" || raw === "Photo Edit") {
    return raw;
  }
  return "Photo Edit";
}

/**
 * Enrich templates returned by GET /api/v1/video/templates with high-resolution
 * local imagery, motion previews, and truthful backend model labels.
 */
export function enrichStudioTemplates(rawList: readonly RawApiTemplate[]): StudioTemplate[] {
  const source = rawList.length > 0 ? rawList : FALLBACK_API_TEMPLATES;
  const preferredOrder = [
    "reimagine",
    "ecommerce",
    "headshot",
    "loop",
    "space",
    "bg-removal",
    "smart-resize",
    "chibi",
  ];

  const mapped: StudioTemplate[] = source.map((t) => {
    const curated = CURATED_TEMPLATE_VISUALS[t.id];
    const fallbackPreview = "/studio-templates/reimagine-after.jpg";

    return {
      id: t.id,
      label: t.label,
      category: normalizeCategory(t.category),
      prompt: t.prompt,
      description: t.description,
      previewBefore: curated?.previewBefore ?? fallbackPreview,
      previewAfter: curated?.previewAfter ?? fallbackPreview,
      videoPreviewSrc: curated?.videoPreviewSrc,
      hasBeforeAfter: curated?.hasBeforeAfter ?? false,
      supportsStyle: curated?.supportsStyle ?? false,
      recommendedWorkflow: curated?.recommendedWorkflow ?? "template",
      recommendedAspect: curated?.recommendedAspect ?? "16:9",
      outputLabel: curated?.outputLabel ?? "720p Motion Render",
      modelDisplay: STUDIO_ENGINE_SPECS.shortModelName,
      credits: typeof t.credits === "number" && t.credits > 0 ? t.credits : VIDEO_COST_USD,
    };
  });

  return mapped.sort((a, b) => {
    const idxA = preferredOrder.indexOf(a.id);
    const idxB = preferredOrder.indexOf(b.id);
    const rankA = idxA === -1 ? 99 : idxA;
    const rankB = idxB === -1 ? 99 : idxB;
    return rankA - rankB;
  });
}

export function filterTemplatesByCategory(
  templates: readonly StudioTemplate[],
  category: TemplateCategory
): StudioTemplate[] {
  if (category === "All") return [...templates];
  return templates.filter((t) => t.category === category);
}

/**
 * Compose final prompt submitted to POST /api/v1/video/generate,
 * optionally appending an explicit style modifier without duplication.
 */
export function composeTemplatePrompt(
  basePrompt: string,
  styleId: string | null
): string {
  const trimmed = basePrompt.trim();
  if (!trimmed) return "";
  if (!styleId) return trimmed;
  const found = TEMPLATE_STYLES.find((s) => s.id === styleId);
  if (!found) return trimmed;
  if (trimmed.toLowerCase().includes(found.modifier.toLowerCase())) {
    return trimmed;
  }
  const cleanEnd = trimmed.endsWith(".") ? trimmed.slice(0, -1) : trimmed;
  return `${cleanEnd}. Style: ${found.modifier}.`;
}

/**
 * Validate prompt & optional image inputs before hitting POST /api/v1/video/generate.
 */
export function validateGenerationInput(params: {
  prompt: string;
  workflow: StudioWorkflow;
  hasReferenceImage: boolean;
}): { ok: true } | { ok: false; reason: string } {
  const cleaned = params.prompt.trim();
  if (!cleaned) {
    return { ok: false, reason: "Describe the scene or motion you want to generate." };
  }
  if (cleaned.length > STUDIO_ENGINE_SPECS.maxPromptLength) {
    return {
      ok: false,
      reason: `Prompt exceeds the ${STUDIO_ENGINE_SPECS.maxPromptLength}-character limit.`,
    };
  }
  if (params.workflow === "animate-photo" && !params.hasReferenceImage) {
    return {
      ok: false,
      reason: "Attach a reference photo to animate, or switch to Text-to-Video.",
    };
  }
  return { ok: true };
}

/**
 * Compute real credit balance metrics using VIDEO_COST_USD ($2.00).
 */
export function computeCreditSummary(balanceUsd: number, costUsd = VIDEO_COST_USD) {
  const safeBalance = Number.isFinite(balanceUsd) && balanceUsd > 0 ? balanceUsd : 0;
  const safeCost = Number.isFinite(costUsd) && costUsd > 0 ? costUsd : VIDEO_COST_USD;
  const remainingRenders = Math.floor(safeBalance / safeCost);
  const canAfford = safeBalance >= safeCost;
  const shortfallUsd = canAfford ? 0 : Math.max(0, Number((safeCost - safeBalance).toFixed(2)));
  return {
    balanceUsd: Number(safeBalance.toFixed(2)),
    costUsd: Number(safeCost.toFixed(2)),
    costNgn: usdToNgn(safeCost),
    remainingRenders,
    canAfford,
    shortfallUsd,
  };
}

/**
 * Cyclic next/previous index helper for smooth carousel controls.
 */
export function stepCarouselIndex(
  currentIndex: number,
  delta: number,
  total: number
): number {
  if (total <= 0) return 0;
  return (((currentIndex + delta) % total) + total) % total;
}

/**
 * Validate uploaded reference image file (format + 10MB safe cap).
 */
export function validateImageUploadFile(file: {
  type: string;
  size: number;
}): { ok: true } | { ok: false; reason: string } {
  if (!file.type || !file.type.startsWith("image/")) {
    return { ok: false, reason: "Please choose a valid image file (PNG, JPG, or WebP)." };
  }
  const maxBytes = 10 * 1024 * 1024;
  if (file.size > maxBytes) {
    return { ok: false, reason: "Image must be under 10 MB for fast upload." };
  }
  return { ok: true };
}
