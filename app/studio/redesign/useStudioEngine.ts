"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase, isSupabaseConfigured } from "@/app/supabase";
import {
  DEMO_REEL_SAMPLES,
  FALLBACK_API_TEMPLATES,
  STUDIO_ENGINE_SPECS,
  composeTemplatePrompt,
  computeCreditSummary,
  enrichStudioTemplates,
  validateGenerationInput,
  validateImageUploadFile,
  type RawApiTemplate,
  type StudioAspectRatio,
  type StudioJob,
  type StudioSection,
  type StudioTemplate,
  type StudioWorkflow,
} from "./studioCore";

export type PaywallReason = "supergyra" | "credits";

export interface StudioEngineState {
  // Navigation & workflow
  section: StudioSection;
  setSection: (section: StudioSection) => void;
  workflow: StudioWorkflow;
  setWorkflow: (workflow: StudioWorkflow) => void;

  // Prompt & generation parameters
  prompt: string;
  setPrompt: (value: string) => void;
  aspectRatio: StudioAspectRatio;
  setAspectRatio: (ratio: StudioAspectRatio) => void;
  selectedStyleId: string | null;
  setSelectedStyleId: (styleId: string | null) => void;

  // Templates
  templates: StudioTemplate[];
  templatesLoading: boolean;
  selectedTemplateId: string | null;
  selectedTemplate: StudioTemplate | null;
  applyTemplate: (template: StudioTemplate, styleId?: string | null) => void;
  clearSelectedTemplate: () => void;

  // Reference image upload
  referencePreview: string | null;
  referenceName: string | null;
  handlePhotoFile: (file: File | null) => void;
  useSampleReferencePhoto: (src: string, label: string, suggestedPrompt?: string) => void;
  clearReferencePhoto: () => void;

  // Auth, subscription & credits (real backend)
  isAuthenticated: boolean;
  isSuperVinsin: boolean;
  creditsUsd: number;
  creditSummary: ReturnType<typeof computeCreditSummary>;
  accountLoading: boolean;

  // Generation jobs (real + optional preview reel)
  jobs: StudioJob[];
  demoReel: readonly StudioJob[];
  generating: boolean;
  error: string | null;
  clearError: () => void;
  notice: string | null;
  clearNotice: () => void;

  // Paywall
  showPaywall: boolean;
  paywallReason: PaywallReason;
  closePaywall: () => void;

  // Actions
  submitGeneration: (overridePrompt?: string) => Promise<void>;
  runInteractivePreview: () => void;
  downloadVideo: (url: string, name: string) => Promise<void>;
}

/**
 * Single shared Studio state & API hook used by both Concept A and Concept B.
 * Connects directly to existing Vinsin backend routes:
 * - GET  /api/v1/video/templates
 * - GET  /api/v1/subscription/status
 * - GET  /api/v1/video/history
 * - POST /api/v1/video/generate
 * - GET  /api/v1/video/status/[id]
 */
export function useStudioEngine(): StudioEngineState {
  const [section, setSection] = useState<StudioSection>("imagine");
  const [workflow, setWorkflow] = useState<StudioWorkflow>("text-to-video");
  const [prompt, setPrompt] = useState("");
  const [aspectRatio, setAspectRatio] = useState<StudioAspectRatio>("16:9");
  const [selectedStyleId, setSelectedStyleId] = useState<string | null>(null);

  const [templates, setTemplates] = useState<StudioTemplate[]>(() =>
    enrichStudioTemplates(FALLBACK_API_TEMPLATES)
  );
  const [templatesLoading, setTemplatesLoading] = useState(true);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);

  const [referencePreview, setReferencePreview] = useState<string | null>(null);
  const [referenceBase64, setReferenceBase64] = useState<string | null>(null);
  const [referenceName, setReferenceName] = useState<string | null>(null);

  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isSuperVinsin, setIsSuperVinsin] = useState(false);
  const [creditsUsd, setCreditsUsd] = useState(0);
  const [accountLoading, setAccountLoading] = useState(true);

  const [jobs, setJobs] = useState<StudioJob[]>([]);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [showPaywall, setShowPaywall] = useState(false);
  const [paywallReason, setPaywallReason] = useState<PaywallReason>("supergyra");

  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const previewTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewFinishRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const selectedTemplate = useMemo(
    () => templates.find((t) => t.id === selectedTemplateId) ?? null,
    [templates, selectedTemplateId]
  );

  const creditSummary = useMemo(
    () => computeCreditSummary(creditsUsd, STUDIO_ENGINE_SPECS.costUsd),
    [creditsUsd]
  );

  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  const pollJob = useCallback(
    (requestId: string) => {
      stopPolling();
      pollRef.current = setInterval(async () => {
        try {
          const {
            data: { session },
          } = await supabase.auth.getSession();
          const headers: Record<string, string> = {};
          if (session?.access_token) {
            headers["x-gyra-user-token"] = session.access_token;
          }

          const res = await fetch(`/api/v1/video/status/${encodeURIComponent(requestId)}`, {
            headers,
          });
          const data = await res.json();

          if (data?.status === "completed" && data?.videoUrl) {
            setJobs((prev) =>
              prev.map((j) =>
                j.request_id === requestId
                  ? { ...j, status: "completed", video_url: data.videoUrl }
                  : j
              )
            );
            setGenerating(false);
            stopPolling();
          } else if (data?.error) {
            setJobs((prev) =>
              prev.map((j) =>
                j.request_id === requestId
                  ? { ...j, status: "error", error: data.error.message || "Render failed" }
                  : j
              )
            );
            setGenerating(false);
            stopPolling();
          } else {
            setJobs((prev) =>
              prev.map((j) =>
                j.request_id === requestId ? { ...j, status: "in_progress" } : j
              )
            );
          }
        } catch {
          // Keep polling on transient client network glitches
        }
      }, 3000);
    },
    [stopPolling]
  );

  // Hydrate real templates, subscription, credits, and history
  useEffect(() => {
    let active = true;

    const loadAll = async () => {
      try {
        const tRes = await fetch("/api/v1/video/templates");
        if (tRes.ok) {
          const tData = (await tRes.json()) as { templates?: RawApiTemplate[] };
          if (active && Array.isArray(tData.templates) && tData.templates.length > 0) {
            setTemplates(enrichStudioTemplates(tData.templates));
          }
        }
      } catch {
        // Fallback templates already loaded synchronously
      } finally {
        if (active) setTemplatesLoading(false);
      }

      if (!isSupabaseConfigured) {
        if (active) setAccountLoading(false);
        return;
      }

      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData.session?.access_token;
        if (!token) {
          if (active) {
            setIsAuthenticated(false);
            setAccountLoading(false);
          }
          return;
        }

        if (active) setIsAuthenticated(true);

        const [subRes, histRes] = await Promise.all([
          fetch("/api/v1/subscription/status", {
            headers: { Authorization: `Bearer ${token}` },
          }),
          fetch("/api/v1/video/history", {
            headers: { Authorization: `Bearer ${token}` },
          }),
        ]);

        if (active && subRes.ok) {
          const subData = await subRes.json();
          setCreditsUsd(Number(subData?.creditsUsd || 0));
          setIsSuperVinsin(Boolean(subData?.isSuperVinsin));
        }

        if (active && histRes.ok) {
          const histData = await histRes.json();
          if (Array.isArray(histData?.jobs)) {
            const mapped: StudioJob[] = histData.jobs.map((j: Record<string, unknown>) => ({
              id: String(j.id ?? ""),
              request_id: String(j.request_id ?? ""),
              prompt: String(j.prompt ?? ""),
              status: (j.status as StudioJob["status"]) || "queued",
              video_url: (j.video_url as string | null) ?? null,
              error: (j.error as string | null) ?? null,
              created_at: String(j.created_at ?? new Date().toISOString()),
            }));
            setJobs(mapped);
            const pending = mapped.find(
              (j) => j.status === "queued" || j.status === "in_progress"
            );
            if (pending) pollJob(pending.request_id);
          }
        }
      } catch {
        // Non-fatal in preview environment
      } finally {
        if (active) setAccountLoading(false);
      }
    };

    void loadAll();

    return () => {
      active = false;
      stopPolling();
      if (previewTimerRef.current) clearTimeout(previewTimerRef.current);
      if (previewFinishRef.current) clearTimeout(previewFinishRef.current);
    };
  }, [pollJob, stopPolling]);

  const handlePhotoFile = useCallback((file: File | null) => {
    setError(null);
    if (!file) {
      setReferencePreview(null);
      setReferenceBase64(null);
      setReferenceName(null);
      return;
    }

    const check = validateImageUploadFile(file);
    if (!check.ok) {
      setError(check.reason);
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : null;
      if (result) {
        setReferencePreview(result);
        setReferenceBase64(result);
        setReferenceName(file.name);
        setWorkflow((prev) => (prev === "text-to-video" ? "animate-photo" : prev));
        setNotice(`Attached "${file.name}" for image-to-video animation.`);
      }
    };
    reader.onerror = () => {
      setError("Could not read that image file. Try a different PNG, JPG, or WebP.");
    };
    reader.readAsDataURL(file);
  }, []);

  const useSampleReferencePhoto = useCallback(
    (src: string, label: string, suggestedPrompt?: string) => {
      setError(null);
      setReferencePreview(src);
      // Sample assets live on local static paths (not data URLs); if user submits live
      // generation we'll fetch & convert or use text-to-video gracefully.
      setReferenceBase64(null);
      setReferenceName(`${label} (sample frame)`);
      setWorkflow((prev) => (prev === "text-to-video" ? "animate-photo" : prev));
      if (suggestedPrompt && !prompt.trim()) {
        setPrompt(suggestedPrompt);
      }
      setNotice(`Loaded "${label}" sample reference frame.`);
    },
    [prompt]
  );

  const clearReferencePhoto = useCallback(() => {
    setReferencePreview(null);
    setReferenceBase64(null);
    setReferenceName(null);
  }, []);

  const applyTemplate = useCallback((template: StudioTemplate, styleId: string | null = null) => {
    setError(null);
    setSelectedTemplateId(template.id);
    setSelectedStyleId(styleId);
    setWorkflow("template");
    setAspectRatio(template.recommendedAspect);
    setPrompt(composeTemplatePrompt(template.prompt, styleId));
    setNotice(`Template "${template.label}" loaded into composer.`);
  }, []);

  const clearSelectedTemplate = useCallback(() => {
    setSelectedTemplateId(null);
    setSelectedStyleId(null);
  }, []);

  const submitGeneration = useCallback(
    async (overridePrompt?: string) => {
      if (generating) return;
      setError(null);
      setNotice(null);

      const rawPrompt = overridePrompt ?? prompt;
      const finalPrompt =
        selectedTemplate && selectedStyleId
          ? composeTemplatePrompt(rawPrompt, selectedStyleId)
          : rawPrompt.trim();

      const validation = validateGenerationInput({
        prompt: finalPrompt,
        workflow,
        hasReferenceImage: Boolean(referencePreview),
      });

      if (!validation.ok) {
        setError(validation.reason);
        return;
      }

      if (!isSupabaseConfigured) {
        setError(
          "Live generation requires a signed-in Vinsin account with Supabase & fal.ai configured. Use Interactive Preview to inspect the render workflow safely."
        );
        return;
      }

      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) {
        setError(
          "Sign in to your Vinsin account to run a live $2.00 render, or click Interactive Preview to test the workflow states without charging credits."
        );
        return;
      }

      setGenerating(true);

      try {
        const res = await fetch("/api/v1/video/generate", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-gyra-user-token": token,
          },
          body: JSON.stringify({
            prompt: finalPrompt,
            aspectRatio,
            imageBase64: referenceBase64 ?? undefined,
          }),
        });

        const data = await res.json().catch(() => ({}));

        if (res.status === 402) {
          setPaywallReason(
            data?.error?.code === "insufficient_credits" ? "credits" : "supergyra"
          );
          setShowPaywall(true);
          setGenerating(false);
          // Notice: we preserve the user's prompt so they never lose their work!
          return;
        }

        if (!res.ok || !data?.requestId) {
          setError(data?.error?.message || "Could not queue video generation.");
          setGenerating(false);
          return;
        }

        if (typeof data.newBalance === "number") {
          setCreditsUsd(data.newBalance);
        }

        setJobs((prev) => [
          {
            id: `live-${Date.now()}`,
            request_id: data.requestId,
            prompt: finalPrompt,
            status: "queued",
            created_at: new Date().toISOString(),
            aspectRatio,
            workflow,
            isDemoPreview: false,
          },
          ...prev,
        ]);

        setPrompt("");
        setReferencePreview(null);
        setReferenceBase64(null);
        setReferenceName(null);
        setNotice("Render queued on LTX-Video 13B. Typically completes in 30–90 seconds.");
        pollJob(data.requestId);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Network error while queuing render.";
        setError(msg);
        setGenerating(false);
      }
    },
    [
      aspectRatio,
      generating,
      pollJob,
      prompt,
      referenceBase64,
      referencePreview,
      selectedStyleId,
      selectedTemplate,
      workflow,
    ]
  );

  /**
   * Explicitly labeled client-side workflow preview for comparing Concept A and Concept B
   * when signed out or testing UI states. NEVER claims a live render or credit charge occurred.
   */
  const runInteractivePreview = useCallback(() => {
    if (generating) return;
    setError(null);

    const previewPrompt =
      prompt.trim() ||
      selectedTemplate?.prompt ||
      "Cinematic slow camera glide across a coastal pavilion at twilight, 24fps";

    const validation = validateGenerationInput({
      prompt: previewPrompt,
      workflow,
      hasReferenceImage: Boolean(referencePreview),
    });

    if (!validation.ok) {
      setError(validation.reason);
      return;
    }

    const previewId = `demo-preview-${Date.now()}`;
    const chosenClip =
      selectedTemplate?.videoPreviewSrc ??
      (workflow === "animate-photo"
        ? "/video-samples/editorial-muse.mp4"
        : "/video-samples/pavilion-relight.mp4");
    const chosenPoster =
      referencePreview ??
      selectedTemplate?.previewAfter ??
      "/video-samples/pavilion-relight-f001.webp";

    setGenerating(true);
    setNotice("Preview simulation running (demo mode — no live API call or credit charge).");
    setJobs((prev) => [
      {
        id: previewId,
        request_id: previewId,
        prompt: previewPrompt,
        status: "queued",
        poster_url: chosenPoster,
        created_at: new Date().toISOString(),
        aspectRatio,
        workflow,
        isDemoPreview: true,
      },
      ...prev,
    ]);

    previewTimerRef.current = setTimeout(() => {
      setJobs((prev) =>
        prev.map((j) => (j.id === previewId ? { ...j, status: "in_progress" } : j))
      );
    }, 850);

    previewFinishRef.current = setTimeout(() => {
      setJobs((prev) =>
        prev.map((j) =>
          j.id === previewId
            ? {
                ...j,
                status: "completed",
                video_url: chosenClip,
              }
            : j
        )
      );
      setGenerating(false);
      setNotice("Demo preview complete. Sign in with SuperVinsin to run live 720p renders.");
    }, 2200);
  }, [aspectRatio, generating, prompt, referencePreview, selectedTemplate, workflow]);

  const downloadVideo = useCallback(async (url: string, name: string) => {
    try {
      const res = await fetch(url);
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objectUrl;
      a.download = `${name.replace(/[^a-z0-9]/gi, "_").slice(0, 40) || "gyra_video"}.mp4`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(objectUrl);
    } catch {
      setError("Could not download this video file.");
    }
  }, []);

  return {
    section,
    setSection,
    workflow,
    setWorkflow,
    prompt,
    setPrompt,
    aspectRatio,
    setAspectRatio,
    selectedStyleId,
    setSelectedStyleId,
    templates,
    templatesLoading,
    selectedTemplateId,
    selectedTemplate,
    applyTemplate,
    clearSelectedTemplate,
    referencePreview,
    referenceName,
    handlePhotoFile,
    useSampleReferencePhoto,
    clearReferencePhoto,
    isAuthenticated,
    isSuperVinsin,
    creditsUsd,
    creditSummary,
    accountLoading,
    jobs,
    demoReel: DEMO_REEL_SAMPLES,
    generating,
    error,
    clearError: () => setError(null),
    notice,
    clearNotice: () => setNotice(null),
    showPaywall,
    paywallReason,
    closePaywall: () => setShowPaywall(false),
    submitGeneration,
    runInteractivePreview,
    downloadVideo,
  };
}
