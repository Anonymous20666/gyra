"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FileAudio,
  Loader2,
  Mic,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  X,
} from "lucide-react";
import {
  MIN_TRIM_GAP_SEC,
  clampTrimRange,
  computeWaveformBarStates,
  formatVoiceDuration,
} from "../data/voiceNoteEngine";
import {
  getClipKeptDuration,
  isClipTrimmed,
  type QueuedAudioClip,
} from "../data/composerAttachments";

export type VoiceNoteClip = QueuedAudioClip;

interface VoiceNoteComposerBarProps {
  dark: boolean;
  isRecording: boolean;
  resumingClip: QueuedAudioClip | null;
  liveElapsedSec: number;
  liveLevels: number[];
  clips: QueuedAudioClip[];
  activeClipId: string | null;
  transcribingClipId: string | null;
  onSelectClip: (clipId: string) => void;
  onStopRecording: () => void;
  onDiscardRecording: () => void;
  onRemoveClip: (clipId: string) => void;
  onResumeClip: (clipId: string) => void;
  onRecordAnother: () => void;
  onChangeTrim: (clipId: string, startSec: number, endSec: number) => void;
  onTranscribeClipToPrompt: (clipId: string) => void;
}

export function VoiceNoteComposerBar({
  dark,
  isRecording,
  resumingClip,
  liveElapsedSec,
  liveLevels,
  clips,
  activeClipId,
  transcribingClipId,
  onSelectClip,
  onStopRecording,
  onDiscardRecording,
  onRemoveClip,
  onResumeClip,
  onRecordAnother,
  onChangeTrim,
  onTranscribeClipToPrompt,
}: VoiceNoteComposerBarProps) {
  const [playingClipId, setPlayingClipId] = useState<string | null>(null);
  const [playheadSec, setPlayheadSec] = useState(0);
  const [draggingHandle, setDraggingHandle] = useState<"start" | "end" | null>(null);

  const trackRef = useRef<HTMLDivElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  const htmlAudioRef = useRef<HTMLAudioElement | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const rafRef = useRef<number | null>(null);
  const playStartCtxTimeRef = useRef(0);
  const playStartOffsetSecRef = useRef(0);
  const playEndSecRef = useRef(0);

  const activeClip = useMemo(() => {
    if (clips.length === 0) return null;
    return clips.find((c) => c.id === activeClipId) ?? clips[clips.length - 1] ?? null;
  }, [clips, activeClipId]);

  const stopPlayback = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (sourceRef.current) {
      try {
        sourceRef.current.onended = null;
        sourceRef.current.stop();
        sourceRef.current.disconnect();
      } catch {
        // already stopped
      }
      sourceRef.current = null;
    }
    if (htmlAudioRef.current) {
      htmlAudioRef.current.pause();
      htmlAudioRef.current = null;
    }
    setPlayingClipId(null);
  }, []);

  useEffect(() => {
    return () => {
      stopPlayback();
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
      if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
        void audioCtxRef.current.close();
      }
    };
  }, [stopPlayback]);

  const effectivePlayhead = useMemo(() => {
    if (!activeClip) return 0;
    if (playheadSec < activeClip.trimStartSec || playheadSec > activeClip.trimEndSec) {
      return activeClip.trimStartSec;
    }
    return playheadSec;
  }, [activeClip, playheadSec]);

  const startPlaybackFrom = useCallback(
    async (clip: QueuedAudioClip, fromSec?: number) => {
      stopPlayback();

      const startAt =
        typeof fromSec === "number" &&
        fromSec >= clip.trimStartSec &&
        fromSec < clip.trimEndSec - 0.04
          ? fromSec
          : clip.trimStartSec;
      const playDur = Math.max(0.08, clip.trimEndSec - startAt);

      if (clip.audioBuffer) {
        const AudioCtxCtor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!audioCtxRef.current || audioCtxRef.current.state === "closed") {
          audioCtxRef.current = new AudioCtxCtor();
        }
        const ctx = audioCtxRef.current;
        if (ctx.state === "suspended") {
          await ctx.resume();
        }
        const src = ctx.createBufferSource();
        src.buffer = clip.audioBuffer;
        src.connect(ctx.destination);
        sourceRef.current = src;

        playStartCtxTimeRef.current = ctx.currentTime;
        playStartOffsetSecRef.current = startAt;
        playEndSecRef.current = clip.trimEndSec;

        src.onended = () => {
          if (sourceRef.current === src) {
            stopPlayback();
            setPlayheadSec(clip.trimStartSec);
          }
        };

        src.start(0, startAt, playDur);
        setPlayingClipId(clip.id);

        const tick = () => {
          if (!audioCtxRef.current || sourceRef.current !== src) return;
          const elapsed = audioCtxRef.current.currentTime - playStartCtxTimeRef.current;
          const cur = Math.min(playEndSecRef.current, playStartOffsetSecRef.current + elapsed);
          setPlayheadSec(cur);
          if (cur < playEndSecRef.current - 0.015) {
            rafRef.current = window.requestAnimationFrame(tick);
          }
        };
        rafRef.current = window.requestAnimationFrame(tick);
        return;
      }

      if (clip.blob) {
        if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
        const url = URL.createObjectURL(clip.blob);
        blobUrlRef.current = url;
        const audio = new Audio(url);
        audio.currentTime = startAt;
        htmlAudioRef.current = audio;
        setPlayingClipId(clip.id);
        void audio.play().catch(() => stopPlayback());

        const tick = () => {
          if (htmlAudioRef.current !== audio || audio.paused) return;
          const cur = audio.currentTime;
          setPlayheadSec(Math.min(clip.trimEndSec, cur));
          if (cur >= clip.trimEndSec - 0.02 || audio.ended) {
            stopPlayback();
            setPlayheadSec(clip.trimStartSec);
            return;
          }
          rafRef.current = window.requestAnimationFrame(tick);
        };
        rafRef.current = window.requestAnimationFrame(tick);
      }
    },
    [stopPlayback],
  );

  const togglePlayActive = () => {
    if (!activeClip) return;
    if (playingClipId === activeClip.id) {
      stopPlayback();
    } else {
      void startPlaybackFrom(activeClip, effectivePlayhead);
    }
  };

  const clientXToTimeSec = useCallback(
    (clientX: number): number => {
      const el = trackRef.current;
      if (!el || !activeClip) return 0;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return 0;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      return ratio * activeClip.durationSec;
    },
    [activeClip],
  );

  const handleTrimPointerMove = useCallback(
    (handle: "start" | "end", clientX: number) => {
      if (!activeClip) return;
      const t = clientXToTimeSec(clientX);
      const next =
        handle === "start"
          ? clampTrimRange(t, activeClip.trimEndSec, activeClip.durationSec, MIN_TRIM_GAP_SEC)
          : clampTrimRange(activeClip.trimStartSec, t, activeClip.durationSec, MIN_TRIM_GAP_SEC);
      onChangeTrim(activeClip.id, next.startSec, next.endSec);
      setPlayheadSec(next.startSec);
    },
    [clientXToTimeSec, activeClip, onChangeTrim],
  );

  const barStates = useMemo(() => {
    if (!activeClip) return [];
    return computeWaveformBarStates(
      activeClip.peaks,
      activeClip.durationSec,
      activeClip.trimStartSec,
      activeClip.trimEndSec,
      effectivePlayhead,
    );
  }, [activeClip, effectivePlayhead]);

  // Vinsin's native cool matte obsidian surfaces (zero warm/brown tint, zero glass blur)
  const cardSurface = dark
    ? "border-white/[0.08] bg-[#0C0D11]"
    : "border-slate-200 bg-[#F6F7FA]";
  const muted = dark ? "text-[#8C93A3]" : "text-slate-500";

  if (!isRecording && clips.length === 0) return null;

  const isPlayingActive = Boolean(activeClip && playingClipId === activeClip.id);
  const keptDuration = activeClip ? getClipKeptDuration(activeClip) : 0;
  const trimmed = activeClip ? isClipTrimmed(activeClip) : false;
  const startPct = activeClip
    ? (activeClip.trimStartSec / Math.max(0.1, activeClip.durationSec)) * 100
    : 0;
  const endPct = activeClip
    ? (activeClip.trimEndSec / Math.max(0.1, activeClip.durationSec)) * 100
    : 100;
  const playheadPct = activeClip
    ? (effectivePlayhead / Math.max(0.1, activeClip.durationSec)) * 100
    : 0;
  const isTranscribingActive = Boolean(activeClip && transcribingClipId === activeClip.id);

  return (
    <div className="space-y-2">
      {/* Compact Multi-Audio / Multi-Voice Queue Selector Strip */}
      {clips.length > 0 && (clips.length > 1 || isRecording) && (
        <div
          role="list"
          aria-label="Queued voice notes and audio files"
          className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {clips.map((clip) => {
            const selected = !isRecording && activeClip?.id === clip.id;
            const clipKept = getClipKeptDuration(clip);
            const clipTrimmed = isClipTrimmed(clip);
            return (
              <div
                key={clip.id}
                role="listitem"
                className={`inline-flex shrink-0 items-center rounded-lg border transition-colors ${
                  selected
                    ? dark
                      ? "border-sky-400/40 bg-[#171B24] text-[#F4F6FA]"
                      : "border-[#2563EB]/35 bg-white text-slate-900"
                    : dark
                      ? "border-white/[0.08] bg-[#0C0D11] text-[#B7BECC] hover:border-white/[0.16]"
                      : "border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300"
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    stopPlayback();
                    onSelectClip(clip.id);
                    setPlayheadSec(clip.trimStartSec);
                  }}
                  className="inline-flex h-7 items-center gap-1.5 pl-2 pr-1.5 text-[11.5px] font-medium cursor-pointer whitespace-nowrap"
                >
                  {clip.source === "recorded" ? (
                    <Mic className="h-3 w-3 shrink-0 text-sky-400" />
                  ) : (
                    <FileAudio className="h-3 w-3 shrink-0 text-sky-400" />
                  )}
                  <span className="max-w-[104px] truncate">{clip.label}</span>
                  <span className={`font-mono text-[10.5px] tabular-nums ${muted}`}>
                    {formatVoiceDuration(clipKept)}
                  </span>
                  {clipTrimmed && (
                    <span className={`text-[10px] ${muted}`}>· cut</span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (playingClipId === clip.id) stopPlayback();
                    onRemoveClip(clip.id);
                  }}
                  aria-label={`Remove ${clip.label}`}
                  className={`flex h-7 w-6 items-center justify-center rounded-r-lg cursor-pointer transition-colors ${
                    dark
                      ? "text-[#7F8796] hover:bg-white/[0.08] hover:text-white"
                      : "text-slate-400 hover:bg-black/[0.06] hover:text-slate-900"
                  }`}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            );
          })}

          {!isRecording && (
            <button
              type="button"
              onClick={() => {
                stopPlayback();
                onRecordAnother();
              }}
              aria-label="Record another voice note"
              className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-dashed px-2 text-[11.5px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
                dark
                  ? "border-white/[0.15] text-[#B7BECC] hover:border-white/[0.28] hover:text-white"
                  : "border-slate-300 text-slate-600 hover:border-slate-400 hover:text-slate-900"
              }`}
            >
              <Plus className="h-3 w-3" />
              <span>Add VN</span>
            </button>
          )}
        </div>
      )}

      {/* Live Recording Bar */}
      {isRecording && (
        <div
          role="region"
          aria-label="Live voice note recording"
          className={`rounded-xl border px-3 py-2.5 space-y-2 ${cardSurface}`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="h-2 w-2 shrink-0 rounded-full bg-rose-500" />
              <span className="font-mono text-[11.5px] font-semibold tabular-nums text-rose-400 whitespace-nowrap">
                {resumingClip
                  ? `${resumingClip.label} · ${formatVoiceDuration(getClipKeptDuration(resumingClip) + liveElapsedSec)}`
                  : `REC · ${formatVoiceDuration(liveElapsedSec)}`}
              </span>
              <span className={`hidden sm:inline truncate text-[11px] ${muted}`}>
                {resumingClip
                  ? resumingClip.trimEndSec < resumingClip.durationSec - 0.05
                    ? `Continuing from cut ${formatVoiceDuration(resumingClip.trimEndSec)} (+${formatVoiceDuration(liveElapsedSec)})`
                    : `Continuing recording (+${formatVoiceDuration(liveElapsedSec)})`
                  : "Pause to cut, listen, or resume anytime"}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={onDiscardRecording}
                aria-label={resumingClip ? "Cancel resumed take" : "Discard current voice recording"}
                title={resumingClip ? "Cancel resumed take (keeps paused clip)" : "Discard recording"}
                className={`flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer transition-colors ${
                  dark
                    ? "bg-white/[0.05] text-[#A2A8B6] hover:bg-rose-500/15 hover:text-rose-400"
                    : "bg-black/[0.05] text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                }`}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onStopRecording}
                aria-label="Stop and edit voice note"
                className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-rose-600 px-2.5 text-[11.5px] font-semibold text-white hover:bg-rose-500 cursor-pointer transition-colors whitespace-nowrap"
              >
                <Square className="h-2.5 w-2.5 fill-current" />
                <span>Pause &amp; Edit</span>
              </button>
            </div>
          </div>

          <div className="flex h-7 items-center gap-[2.5px] overflow-hidden px-0.5">
            {Array.from({ length: 42 }, (_, i) => {
              const visibleLevels = liveLevels.slice(-42);
              const offset = 42 - visibleLevels.length;
              const amp = i < offset ? 0.14 : visibleLevels[i - offset] ?? 0.14;
              return (
                <span
                  key={i}
                  className="flex-1 rounded-full bg-rose-400/85 transition-all duration-75"
                  style={{ height: `${Math.max(16, Math.round(amp * 100))}%` }}
                />
              );
            })}
          </div>
        </div>
      )}

      {/* Active Clip Non-Destructive Ghost-Particle Trim Editor */}
      {!isRecording && activeClip && (
        <div
          role="region"
          aria-label={`Audio trim editor for ${activeClip.label}`}
          className={`rounded-xl border px-3 py-2.5 space-y-2 ${cardSurface}`}
        >
          {/* Compact Single-Row Controls */}
          <div className="flex items-center justify-between gap-1.5 sm:gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <button
                type="button"
                onClick={togglePlayActive}
                aria-label={isPlayingActive ? `Pause ${activeClip.label}` : `Play ${activeClip.label}`}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#2563EB] text-white hover:bg-[#1D4ED8] cursor-pointer transition-colors"
              >
                {isPlayingActive ? (
                  <Pause className="h-3.5 w-3.5 fill-current" />
                ) : (
                  <Play className="h-3.5 w-3.5 translate-x-[0.5px] fill-current" />
                )}
              </button>

              <div className="flex items-center gap-1.5 min-w-0">
                <span className={`truncate text-[12px] font-medium ${dark ? "text-[#F1F3F8]" : "text-slate-900"}`}>
                  {activeClip.label}
                </span>
                <span className={`shrink-0 font-mono text-[11px] tabular-nums ${muted}`}>
                  {formatVoiceDuration(
                    isPlayingActive
                      ? Math.max(0, effectivePlayhead - activeClip.trimStartSec)
                      : keptDuration,
                  )}
                  {trimmed && (
                    <span className="hidden sm:inline">/{formatVoiceDuration(activeClip.durationSec)}</span>
                  )}
                </span>
                {trimmed && (
                  <button
                    type="button"
                    onClick={() => {
                      stopPlayback();
                      onChangeTrim(activeClip.id, 0, activeClip.durationSec);
                      setPlayheadSec(0);
                    }}
                    title="Restore cut voice particles back to full audio"
                    aria-label="Restore full clip"
                    className={`inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-[10.5px] font-medium cursor-pointer transition-colors ${
                      dark
                        ? "bg-white/[0.07] text-[#D2D7E2] hover:bg-white/[0.12] hover:text-white"
                        : "bg-slate-200/80 text-slate-700 hover:bg-slate-200 hover:text-slate-950"
                    }`}
                  >
                    <RotateCcw className="h-2.5 w-2.5" />
                    <span className="hidden sm:inline">Restore</span>
                  </button>
                )}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {/* Resume / Continue Recording (continues from pause or from the cut point!) */}
              <button
                type="button"
                onClick={() => {
                  stopPlayback();
                  onResumeClip(activeClip.id);
                }}
                title={
                  activeClip.trimEndSec < activeClip.durationSec - 0.05
                    ? `Resume recording from cut point (${formatVoiceDuration(activeClip.trimEndSec)})`
                    : `Continue recording ${activeClip.label} from ${formatVoiceDuration(activeClip.trimEndSec)}`
                }
                aria-label={`Resume ${activeClip.label}`}
                className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
                  dark
                    ? "border-rose-400/30 bg-rose-500/12 text-rose-300 hover:bg-rose-500/20 hover:text-rose-200"
                    : "border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100"
                }`}
              >
                <Mic className="h-3 w-3" />
                <span>Resume</span>
              </button>

              <button
                type="button"
                onClick={() => onTranscribeClipToPrompt(activeClip.id)}
                disabled={isTranscribingActive}
                title="Convert kept audio slice into prompt text"
                aria-label={`Transcribe ${activeClip.label} to text`}
                className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium cursor-pointer transition-colors disabled:opacity-50 whitespace-nowrap ${
                  dark
                    ? "border-white/[0.1] bg-[#14161D] text-[#D8DDE8] hover:border-white/[0.2] hover:text-white"
                    : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                }`}
              >
                {isTranscribingActive ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Sparkles className="h-3 w-3 text-sky-400" />
                )}
                <span className="hidden sm:inline">{isTranscribingActive ? "…" : "To text"}</span>
                <span className="sm:hidden">{isTranscribingActive ? "…" : "Text"}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  stopPlayback();
                  onRemoveClip(activeClip.id);
                }}
                aria-label={`Delete ${activeClip.label}`}
                title="Delete audio clip"
                className={`flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer transition-colors ${
                  dark
                    ? "text-[#8C93A3] hover:bg-rose-500/15 hover:text-rose-400"
                    : "text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                }`}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Interactive Waveform + Non-Destructive Ghost Particle Trim Track */}
          <div
            ref={trackRef}
            onClick={(e) => {
              if (draggingHandle) return;
              const t = clientXToTimeSec(e.clientX);
              if (t >= activeClip.trimStartSec && t <= activeClip.trimEndSec) {
                setPlayheadSec(t);
                if (isPlayingActive) void startPlaybackFrom(activeClip, t);
              }
            }}
            className={`relative h-10 w-full select-none touch-none overflow-hidden rounded-lg border ${
              dark ? "border-white/[0.08] bg-[#08090C]" : "border-slate-200 bg-white"
            }`}
          >
            {/* Active Kept Selection Window */}
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute inset-y-0 border-y transition-[left,width] duration-75 ${
                dark
                  ? "border-sky-400/35 bg-sky-500/[0.06]"
                  : "border-[#2563EB]/30 bg-[#2563EB]/[0.05]"
              }`}
              style={{
                left: `${startPct}%`,
                width: `${Math.max(2, endPct - startPct)}%`,
              }}
            />

            {/* Waveform Bars + Cut Ghost Particles */}
            <div className="relative flex h-full w-full items-center px-1.5 gap-[2px]">
              {barStates.map((bar) => (
                <div
                  key={bar.index}
                  data-bar-status={bar.status}
                  className="relative flex h-full flex-1 items-center justify-center"
                >
                  {bar.status === "cut" ? (
                    <>
                      {bar.particles.map((pt) => (
                        <span
                          key={pt.id}
                          aria-hidden="true"
                          className={`pointer-events-none absolute rounded-full ${
                            dark ? "bg-sky-300/80" : "bg-slate-500"
                          }`}
                          style={{
                            top: `${pt.topPct}%`,
                            left: `calc(50% + ${pt.jitterX}px)`,
                            width: `${pt.sizePx}px`,
                            height: `${pt.sizePx}px`,
                            opacity: pt.opacity,
                            transform: "translate(-50%, -50%)",
                          }}
                        />
                      ))}
                    </>
                  ) : (
                    <span
                      aria-hidden="true"
                      className={`w-[2.5px] max-w-full rounded-full transition-colors duration-100 ${
                        bar.status === "played"
                          ? dark
                            ? "bg-sky-400"
                            : "bg-[#2563EB]"
                          : dark
                            ? "bg-[#DCE2EE]"
                            : "bg-slate-700"
                      }`}
                      style={{ height: `${Math.max(18, Math.round(bar.amplitude * 80))}%` }}
                    />
                  )}
                </div>
              ))}
            </div>

            {/* Playhead Scrub Line */}
            {(isPlayingActive || effectivePlayhead > activeClip.trimStartSec + 0.02) && (
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-y-1 w-[1.5px] ${
                  dark ? "bg-white" : "bg-slate-900"
                }`}
                style={{ left: `${playheadPct}%` }}
              />
            )}

            {/* Left Trim Handle */}
            <div
              role="slider"
              tabIndex={0}
              aria-label="Trim voice start"
              aria-valuemin={0}
              aria-valuemax={Number((activeClip.trimEndSec - MIN_TRIM_GAP_SEC).toFixed(2))}
              aria-valuenow={Number(activeClip.trimStartSec.toFixed(2))}
              onPointerDown={(e) => {
                e.stopPropagation();
                stopPlayback();
                setDraggingHandle("start");
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                if (draggingHandle !== "start") return;
                e.stopPropagation();
                handleTrimPointerMove("start", e.clientX);
              }}
              onPointerUp={(e) => {
                if (draggingHandle === "start") {
                  e.stopPropagation();
                  setDraggingHandle(null);
                }
              }}
              onPointerCancel={() => setDraggingHandle(null)}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                  e.preventDefault();
                  stopPlayback();
                  const delta = e.key === "ArrowRight" ? 0.25 : -0.25;
                  const next = clampTrimRange(
                    activeClip.trimStartSec + delta,
                    activeClip.trimEndSec,
                    activeClip.durationSec,
                  );
                  onChangeTrim(activeClip.id, next.startSec, next.endSec);
                  setPlayheadSec(next.startSec);
                }
              }}
              style={{ left: `${startPct}%` }}
              className="group absolute inset-y-0 z-10 flex w-6 -translate-x-1/2 cursor-ew-resize items-center justify-center touch-none focus:outline-none"
            >
              <span
                className={`flex h-6 w-2 items-center justify-center rounded-full border transition-transform group-hover:scale-y-105 ${
                  dark
                    ? draggingHandle === "start"
                      ? "border-[#08090C] bg-sky-300"
                      : "border-[#08090C] bg-sky-400"
                    : draggingHandle === "start"
                      ? "border-white bg-[#1D4ED8]"
                      : "border-white bg-[#2563EB]"
                }`}
              >
                <span className="h-2.5 w-[1.5px] rounded-full bg-[#08090C]" />
              </span>
            </div>

            {/* Right Trim Handle */}
            <div
              role="slider"
              tabIndex={0}
              aria-label="Trim voice end"
              aria-valuemin={Number((activeClip.trimStartSec + MIN_TRIM_GAP_SEC).toFixed(2))}
              aria-valuemax={Number(activeClip.durationSec.toFixed(2))}
              aria-valuenow={Number(activeClip.trimEndSec.toFixed(2))}
              onPointerDown={(e) => {
                e.stopPropagation();
                stopPlayback();
                setDraggingHandle("end");
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                if (draggingHandle !== "end") return;
                e.stopPropagation();
                handleTrimPointerMove("end", e.clientX);
              }}
              onPointerUp={(e) => {
                if (draggingHandle === "end") {
                  e.stopPropagation();
                  setDraggingHandle(null);
                }
              }}
              onPointerCancel={() => setDraggingHandle(null)}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                  e.preventDefault();
                  stopPlayback();
                  const delta = e.key === "ArrowRight" ? 0.25 : -0.25;
                  const next = clampTrimRange(
                    activeClip.trimStartSec,
                    activeClip.trimEndSec + delta,
                    activeClip.durationSec,
                  );
                  onChangeTrim(activeClip.id, next.startSec, next.endSec);
                  setPlayheadSec(next.startSec);
                }
              }}
              style={{ left: `${endPct}%` }}
              className="group absolute inset-y-0 z-10 flex w-6 -translate-x-1/2 cursor-ew-resize items-center justify-center touch-none focus:outline-none"
            >
              <span
                className={`flex h-6 w-2 items-center justify-center rounded-full border transition-transform group-hover:scale-y-105 ${
                  dark
                    ? draggingHandle === "end"
                      ? "border-[#08090C] bg-sky-300"
                      : "border-[#08090C] bg-sky-400"
                    : draggingHandle === "end"
                      ? "border-white bg-[#1D4ED8]"
                      : "border-white bg-[#2563EB]"
                }`}
              >
                <span className="h-2.5 w-[1.5px] rounded-full bg-[#08090C]" />
              </span>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 text-[10.5px]">
            <span className={`truncate ${muted}`}>
              {activeClip.trimEndSec < activeClip.durationSec - 0.05
                ? `Cut kept as particles · Resume continues from ${formatVoiceDuration(activeClip.trimEndSec)}`
                : trimmed
                  ? "Cut audio stays as particles · Resume to continue recording"
                  : "Drag handles to cut · Resume to continue recording"}
            </span>
            <span className={`shrink-0 font-mono text-[10px] tabular-nums ${muted}`}>
              {formatVoiceDuration(activeClip.trimStartSec)}–{formatVoiceDuration(activeClip.trimEndSec)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
