"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/app/supabase";
import { VIDEO_COST_USD } from "@/app/lib/paymentConfig";
import {
  CURATED_TEMPLATES,
  ISOLATED_DEMO_JOBS,
  REAL_VIDEO_MODEL,
  type AspectRatio,
  type GenerationWorkflow,
  type StudioJob,
  type StudioSection,
  type StudioTemplate,
} from "./studioData";

export function useStudioController() {
  const [section, setSection] = useState<StudioSection>("imagine");
  const [workflow, setWorkflow] = useState<GenerationWorkflow>("template");
  const [templates, setTemplates] = useState<StudioTemplate[]>(CURATED_TEMPLATES);
  const [selectedTemplateIndex, setSelectedTemplateIndex] = useState(0);

  const [prompt, setPrompt] = useState("");
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>("16:9");
  const [selectedStyle, setSelectedStyle] = useState<string>("cinematic");

  const [referencePreview, setReferencePreview] = useState<string | null>(null);
  const [referenceName, setReferenceName] = useState<string | null>(null);

  const [creditsUsd, setCreditsUsd] = useState<number>(0);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [loadingAccount, setLoadingAccount] = useState<boolean>(true);
  const [jobs, setJobs] = useState<StudioJob[]>([]);
  const [generating, setGenerating] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [paywall, setPaywall] = useState<"supergyra" | "credits" | null>(null);

  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const activeTemplate = templates[selectedTemplateIndex] ?? templates[0];

  // Connect to real Vinsin backend endpoints (templates, subscription/status, video/history)
  useEffect(() => {
    let mounted = true;

    const load = async () => {
      // 1. Merge live API template metadata while keeping our high-res local showcase assets
      try {
        const tRes = await fetch("/api/v1/video/templates");
        if (tRes.ok) {
          const tData = (await tRes.json()) as {
            templates?: Array<{ id: string; label: string; prompt: string; description: string; credits: number }>;
          };
          if (mounted && Array.isArray(tData.templates) && tData.templates.length > 0) {
            setTemplates((prev) =>
              prev.map((cur) => {
                const live = tData.templates?.find((x) => x.id === cur.id);
                return live
                  ? {
                      ...cur,
                      creditsUsd: typeof live.credits === "number" ? live.credits : cur.creditsUsd,
                    }
                  : cur;
              })
            );
          }
        }
      } catch {
        // Keep curated templates on network error
      }

      // 2. Check real Supabase auth session
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData.session?.access_token;
        if (!token) {
          if (mounted) {
            setIsAuthenticated(false);
            setJobs(ISOLATED_DEMO_JOBS);
            setLoadingAccount(false);
          }
          return;
        }

        if (mounted) setIsAuthenticated(true);

        const [subRes, histRes] = await Promise.all([
          fetch("/api/v1/subscription/status", {
            headers: { Authorization: `Bearer ${token}` },
          }),
          fetch("/api/v1/video/history", {
            headers: { Authorization: `Bearer ${token}` },
          }),
        ]);

        if (mounted && subRes.ok) {
          const subData = await subRes.json();
          setCreditsUsd(Number(subData?.creditsUsd || 0));
        }

        if (mounted && histRes.ok) {
          const histData = await histRes.json();
          const realJobs: StudioJob[] = (histData?.jobs || []).map((j: StudioJob) => ({
            id: j.id,
            request_id: j.request_id,
            prompt: j.prompt,
            status: j.status,
            video_url: j.video_url,
            error: j.error,
            created_at: j.created_at,
          }));
          setJobs(realJobs);
        }
      } catch {
        if (mounted) setJobs(ISOLATED_DEMO_JOBS);
      } finally {
        if (mounted) setLoadingAccount(false);
      }
    };

    void load();
    return () => {
      mounted = false;
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  const pollJob = useCallback((requestId: string) => {
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = setInterval(async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const headers: Record<string, string> = {};
        if (data.session?.access_token) {
          headers["x-gyra-user-token"] = data.session.access_token;
        }
        const res = await fetch(`/api/v1/video/status/${encodeURIComponent(requestId)}`, {
          headers,
        });
        const payload = await res.json();
        if (payload?.status === "completed" && payload?.videoUrl) {
          setJobs((prev) =>
            prev.map((j) =>
              j.request_id === requestId
                ? { ...j, status: "completed", video_url: payload.videoUrl }
                : j
            )
          );
          setGenerating(false);
          if (pollRef.current) clearInterval(pollRef.current);
        } else if (payload?.error) {
          setJobs((prev) =>
            prev.map((j) =>
              j.request_id === requestId
                ? { ...j, status: "error", error: payload.error.message }
                : j
            )
          );
          setGenerating(false);
          if (pollRef.current) clearInterval(pollRef.current);
        } else {
          setJobs((prev) =>
            prev.map((j) =>
              j.request_id === requestId ? { ...j, status: "in_progress" } : j
            )
          );
        }
      } catch {
        // Retry next tick
      }
    }, 3000);
  }, []);

  const handlePhotoUpload = useCallback((file: File | null) => {
    if (!file) {
      setReferencePreview(null);
      setReferenceName(null);
      return;
    }
    setReferenceName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      setReferencePreview(String(reader.result || ""));
      setWorkflow((prev) => (prev === "text-to-video" ? "animate-photo" : prev));
    };
    reader.readAsDataURL(file);
  }, []);

  const applyTemplateToComposer = useCallback((tpl: StudioTemplate, index?: number) => {
    if (typeof index === "number") setSelectedTemplateIndex(index);
    setWorkflow("template");
    setPrompt(tpl.prompt);
    setAspectRatio(tpl.recommendedRatio);
    setError(null);
  }, []);

  // Real production submission wired to POST /api/v1/video/generate
  const submitGeneration = useCallback(
    async (overridePrompt?: string) => {
      const basePrompt = (overridePrompt ?? prompt).trim();
      if (!basePrompt || generating) return;
      const finalPrompt =
        workflow === "template" && selectedStyle
          ? `${basePrompt}. Visual treatment: ${selectedStyle}.`
          : basePrompt;

      setError(null);
      setPaywall(null);

      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;

      // Never pretend a real generation/charge succeeded when unauthenticated
      if (!token) {
        setError(
          "Sign in to your SuperVinsin account to queue real fal-ai/ltx-video-13b-distilled renders ($2.00/video), or use Preview Demo Queue below to test the interactive loading & playback states."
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
            imageBase64: referencePreview ?? undefined,
          }),
        });
        const data = await res.json();

        if (res.status === 402) {
          setPaywall(data?.error?.code === "insufficient_credits" ? "credits" : "supergyra");
          setGenerating(false);
          return;
        }
        if (!res.ok || !data?.requestId) {
          setError(data?.error?.message || "Could not queue video generation.");
          setGenerating(false);
          return;
        }

        if (typeof data.newBalance === "number") setCreditsUsd(data.newBalance);

        setJobs((prev) => [
          {
            id: `live_${Date.now()}`,
            request_id: data.requestId,
            prompt: finalPrompt,
            status: "queued",
            created_at: new Date().toISOString(),
            aspect_ratio: aspectRatio,
            workflow,
          },
          ...prev.filter((j) => !j.isDemoPreview),
        ]);
        setPrompt("");
        pollJob(data.requestId);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Network error while queuing render.");
        setGenerating(false);
      }
    },
    [aspectRatio, generating, pollJob, prompt, referencePreview, selectedStyle, workflow]
  );

  // Clearly-isolated local UI state preview (never deducts credits or claims real backend output)
  const runIsolatedDemoQueue = useCallback(() => {
    if (generating) return;
    const p = prompt.trim() || activeTemplate.prompt;
    const demoId = `demo_preview_${Date.now()}`;
    setError(null);
    setGenerating(true);

    setJobs((prev) => [
      {
        id: demoId,
        request_id: demoId,
        prompt: p,
        status: "queued",
        created_at: new Date().toISOString(),
        aspect_ratio: aspectRatio,
        workflow,
        thumbnail_url: referencePreview || activeTemplate.heroImage,
        isDemoPreview: true,
      },
      ...prev,
    ]);

    window.setTimeout(() => {
      setJobs((prev) =>
        prev.map((j) => (j.id === demoId ? { ...j, status: "in_progress" } : j))
      );
    }, 800);

    window.setTimeout(() => {
      setJobs((prev) =>
        prev.map((j) =>
          j.id === demoId
            ? {
                ...j,
                status: "completed",
                video_url: "/products-hero-bg.mp4",
              }
            : j
        )
      );
      setGenerating(false);
    }, 2200);
  }, [activeTemplate, aspectRatio, generating, prompt, referencePreview, workflow]);

  return {
    section,
    setSection,
    workflow,
    setWorkflow,
    templates,
    selectedTemplateIndex,
    setSelectedTemplateIndex,
    activeTemplate,
    prompt,
    setPrompt,
    aspectRatio,
    setAspectRatio,
    selectedStyle,
    setSelectedStyle,
    referencePreview,
    referenceName,
    handlePhotoUpload,
    creditsUsd,
    costUsd: VIDEO_COST_USD,
    modelId: REAL_VIDEO_MODEL,
    isAuthenticated,
    loadingAccount,
    jobs,
    generating,
    error,
    setError,
    paywall,
    setPaywall,
    applyTemplateToComposer,
    submitGeneration,
    runIsolatedDemoQueue,
  };
}
