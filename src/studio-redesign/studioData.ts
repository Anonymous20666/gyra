export type StudioSection = "ask" | "imagine" | "build";
export type GenerationWorkflow = "text-to-video" | "animate-photo" | "template";
export type AspectRatio = "16:9" | "9:16";

export interface StudioTemplate {
  id: string;
  label: string;
  category: string;
  tagline: string;
  description: string;
  prompt: string;
  heroImage: string;
  beforeImage: string;
  afterImage: string;
  model: string;
  creditsUsd: number;
  recommendedRatio: AspectRatio;
  durationLabel: string;
}

export interface StudioJob {
  id: string;
  request_id: string;
  prompt: string;
  status: "queued" | "in_progress" | "completed" | "error";
  video_url?: string | null;
  thumbnail_url?: string | null;
  error?: string | null;
  created_at: string;
  aspect_ratio?: AspectRatio;
  workflow?: GenerationWorkflow;
  isDemoPreview?: boolean;
}

export const REAL_VIDEO_MODEL = "fal-ai/ltx-video-13b-distilled";
export const REAL_VIDEO_SPEC = "720p · 24fps · 5s (121 frames)";

export const STYLE_MODIFIERS = [
  { id: "cinematic", label: "Anamorphic Cinema" },
  { id: "editorial", label: "Editorial Film" },
  { id: "macro", label: "Studio Macro" },
  { id: "architectural", label: "Architectural Daylight" },
  { id: "noir", label: "Low-Key Noir" },
  { id: "golden", label: "Golden Hour" },
] as const;

export const CURATED_PROMPTS = [
  "Slow dolly push-in across a handcrafted mechanical chronograph on dark basalt, crisp rim lighting",
  "Sweeping aerial glide over Victoria Island Lagos at dusk, warm golden reflections on the lagoon",
  "Close-up steam rising off sculptural ceramic vessels in a sunlit minimalist concrete atelier",
  "Cinematic tracking shot of rain beading on glass as city lights bokeh in the background",
];

/**
 * Curated high-resolution visual showcase mapping real Vinsin `/showcase/*-hd.webp` assets
 * onto Vinsin Studio's real template catalog (eliminating blurry/duplicated external thumbnails).
 */
export const CURATED_TEMPLATES: StudioTemplate[] = [
  {
    id: "reimagine",
    label: "Editorial Reimagine",
    category: "Photo Transform",
    tagline: "Restyle any still into living cinema",
    description:
      "Transform a portrait or scene into a tactile 35mm film sequence with controlled lighting, subtle atmospheric motion, and preserved subject identity.",
    prompt: "Reimagine this scene in a modern 35mm cinematic look with subtle camera drift and soft key light",
    heroImage: "/showcase/muse-hd.webp",
    beforeImage: "/showcase/edit-before.webp",
    afterImage: "/showcase/edit-after.webp",
    model: REAL_VIDEO_MODEL,
    creditsUsd: 2.0,
    recommendedRatio: "16:9",
    durationLabel: "5s · 720p",
  },
  {
    id: "horology-macro",
    label: "Luxury Product Motion",
    category: "Product",
    tagline: "Studio tabletop lighting & micro-motion",
    description:
      "Turn a static product photo into a slow-gliding commercial hero shot with specular reflections, soft studio shadows, and macro depth of field.",
    prompt: "Clean studio product motion shot with slow orbital camera move, soft specular rim light, and crisp shadows",
    heroImage: "/showcase/horology-hd.webp",
    beforeImage: "/showcase/hardware-hd.webp",
    afterImage: "/showcase/horology-hd.webp",
    model: REAL_VIDEO_MODEL,
    creditsUsd: 2.0,
    recommendedRatio: "16:9",
    durationLabel: "5s · 720p",
  },
  {
    id: "lagos-cinema",
    label: "Urban Night Motion",
    category: "Cinematic",
    tagline: "Atmospheric street depth & light trails",
    description:
      "Bring cityscapes and street photography to life with natural parallax, passing light reflections, and handheld documentary cadence.",
    prompt: "Cinematic urban night tracking shot with natural parallax, warm reflections, and atmospheric depth",
    heroImage: "/showcase/video-ref-lagos.webp",
    beforeImage: "/showcase/kyoto-hd.webp",
    afterImage: "/showcase/video-ref-lagos.webp",
    model: REAL_VIDEO_MODEL,
    creditsUsd: 2.0,
    recommendedRatio: "16:9",
    durationLabel: "5s · 720p",
  },
  {
    id: "pavilion-loop",
    label: "Architectural Loop",
    category: "Video Loop",
    tagline: "Seamless daylight & shadow movement",
    description:
      "Animate architectural interiors and pavilions with calm sunlight progression, subtle wind in foliage, and seamless looping motion.",
    prompt: "Seamless architectural loop with gentle sunlight shifting across travertine stone and calm water reflections",
    heroImage: "/showcase/pavilion-hd.webp",
    beforeImage: "/showcase/interior-hd.webp",
    afterImage: "/showcase/pavilion-hd.webp",
    model: REAL_VIDEO_MODEL,
    creditsUsd: 2.0,
    recommendedRatio: "16:9",
    durationLabel: "5s · 720p",
  },
  {
    id: "headshot",
    label: "Studio Portrait Alive",
    category: "Portrait",
    tagline: "Natural micro-expression & studio light",
    description:
      "Convert any portrait into a composed editorial studio video with soft key lighting, gentle depth breathing, and clean neutral framing.",
    prompt: "Professional studio portrait with soft key lighting, gentle natural movement, and shallow depth of field",
    heroImage: "/showcase/portrait-hd.webp",
    beforeImage: "/showcase/portrait-hd.webp",
    afterImage: "/showcase/muse-hd.webp",
    model: REAL_VIDEO_MODEL,
    creditsUsd: 2.0,
    recommendedRatio: "9:16",
    durationLabel: "5s · 720p",
  },
  {
    id: "fragrance-film",
    label: "Fragrance & Glass",
    category: "Product",
    tagline: "Caustic light refraction & mist",
    description:
      "Craft commercial-grade glass, optics, and fragrance sequences with refractive caustics, rising mist, and slow-motion precision.",
    prompt: "Commercial glass and fragrance film with caustic light refraction, subtle mist, and slow macro pan",
    heroImage: "/showcase/fragrance-hd.webp",
    beforeImage: "/showcase/optics-hd.webp",
    afterImage: "/showcase/fragrance-hd.webp",
    model: REAL_VIDEO_MODEL,
    creditsUsd: 2.0,
    recommendedRatio: "9:16",
    durationLabel: "5s · 720p",
  },
  {
    id: "alpine-aerial",
    label: "Alpine & Horizon",
    category: "Cinematic",
    tagline: "Sweeping wide-angle aerial drift",
    description:
      "Generate expansive landscape and aerospace cinematography with slow cloud movement, crisp atmospheric haze, and 24fps film cadence.",
    prompt: "Wide-angle aerial cinematography gliding over alpine ridges with drifting clouds and crisp morning light",
    heroImage: "/showcase/alpine-hd.webp",
    beforeImage: "/showcase/aero-hd.webp",
    afterImage: "/showcase/alpine-hd.webp",
    model: REAL_VIDEO_MODEL,
    creditsUsd: 2.0,
    recommendedRatio: "16:9",
    durationLabel: "5s · 720p",
  },
];

export const ISOLATED_DEMO_JOBS: StudioJob[] = [
  {
    id: "demo_job_1",
    request_id: "demo_req_01",
    prompt: "Sweeping aerial glide over Lagos waterfront at twilight, crisp reflections on dark water",
    status: "completed",
    video_url: "/products-hero-bg.mp4",
    thumbnail_url: "/showcase/video-ref-lagos.webp",
    created_at: new Date(Date.now() - 1000 * 60 * 14).toISOString(),
    aspect_ratio: "16:9",
    workflow: "text-to-video",
    isDemoPreview: true,
  },
];
