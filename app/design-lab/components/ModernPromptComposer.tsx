"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  AtSign,
  Blocks,
  Brain,
  Bug,
  Check,
  ChevronDown,
  ChevronRight,
  Command,
  FileAudio,
  FileUp,
  FolderGit2,
  FolderKanban,
  FolderLock,
  GitPullRequest,
  Globe,
  HelpCircle,
  Image as ImageIcon,
  Mic,
  MicOff,
  Plus,
  Slash,
  Square,
  X,
} from "lucide-react";
import { BrandLogo, FileTypeIcon } from "./BrandFileIcons";
import { QuestionSuggestionDock } from "./QuestionSuggestionDock";
import { VoiceNoteComposerBar } from "./VoiceNoteComposerBar";
import {
  computeSessionTokenUsage,
  isTerminalMcpConnected,
  type ActiveQuestionFlow,
  type AgentRun,
  type ConnectorItem,
  type ExecutionMode,
  type ModelEndpoint,
  type PrototypeProject,
  type ShipModalTab,
  type WorkspaceFile,
} from "../data/prototypeEngine";
import {
  buildPcmPeaks,
  encodePcmSliceToWav,
  formatVoiceDuration,
  normalizeWaveformPeaks,
  stitchVoiceClipPcm,
} from "../data/voiceNoteEngine";
import {
  buildMultiAttachmentPromptBundle,
  classifyUploadedFile,
  countTextLines,
  formatAttachmentBytes,
  getTotalQueuedAttachmentCount,
  nextVoiceNoteLabel,
  removeAudioClipAndSelectNext,
  type QueuedAudioClip,
  type QueuedImageAttachment,
  type QueuedTextFileAttachment,
  type ResolvedAudioTranscript,
} from "../data/composerAttachments";

interface ComposerTag {
  id: string;
  kind: "file" | "slash" | "context";
  label: string;
  detail: string;
}

const SLASH_ACTIONS: ComposerTag[] = [
  { id: "sl-diff", kind: "slash", label: "/diff", detail: "Generate scoped diff suggestions" },
  { id: "sl-plan", kind: "slash", label: "/plan", detail: "Draft editable implementation blueprint" },
  { id: "sl-crawl", kind: "slash", label: "/crawl", detail: "Launch Smart Spider E2E web crawler" },
  { id: "sl-ask", kind: "slash", label: "/ask", detail: "Ask clarifying Q&A questions before coding" },
  { id: "sl-qa", kind: "slash", label: "/qa", detail: "Verify route in Cloud Browser & capture logs" },
  { id: "sl-test", kind: "slash", label: "/test", detail: "Run unit tests & explain diagnostics" },
];

const QUICK_STARTERS = [
  {
    label: "Inspect workspace files",
    prompt: "List all files in this workspace and explain the project architecture",
    mode: "build" as ExecutionMode,
  },
  {
    label: "Draft implementation plan",
    prompt: "Read the workspace files and draft a step-by-step plan before making edits",
    mode: "plan" as ExecutionMode,
  },
  {
    label: "Run workspace tests",
    prompt: "!npm test",
    mode: "build" as ExecutionMode,
  },
];

let attachmentSeq = 1;
function nextAttachmentId(prefix: string): string {
  attachmentSeq += 1;
  return `${prefix}-${attachmentSeq}`;
}

async function decodeAudioBlobToPeaks(
  blob: Blob,
  fallbackDurationSec: number,
  fallbackLevels: number[],
): Promise<{
  audioBuffer: AudioBuffer | null;
  durationSec: number;
  peaks: number[];
}> {
  const AudioCtxCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

  if (!AudioCtxCtor) {
    return {
      audioBuffer: null,
      durationSec: Math.max(0.3, Math.round(fallbackDurationSec * 100) / 100),
      peaks: normalizeWaveformPeaks(fallbackLevels, 52),
    };
  }

  let decodeCtx: AudioContext | null = null;
  try {
    const arrBuf = await blob.arrayBuffer();
    decodeCtx = new AudioCtxCtor();
    const decoded = await decodeCtx.decodeAudioData(arrBuf.slice(0));
    const finalDuration = Math.max(0.3, decoded.duration);
    const ch = decoded.getChannelData(0);
    return {
      audioBuffer: decoded,
      durationSec: Math.round(finalDuration * 100) / 100,
      peaks: buildPcmPeaks(ch, 52),
    };
  } catch {
    return {
      audioBuffer: null,
      durationSec: Math.max(0.3, Math.round(fallbackDurationSec * 100) / 100),
      peaks: normalizeWaveformPeaks(fallbackLevels, 52),
    };
  } finally {
    if (decodeCtx && decodeCtx.state !== "closed") {
      void decodeCtx.close();
    }
  }
}

export function ModernPromptComposer({
  dark,
  variant,
  files,
  projects,
  activeProject,
  onSelectProject,
  connectors,
  webSearchEnabled,
  memoryEnabled,
  onToggleWebSearch,
  onToggleMemory,
  onOpenConnectors,
  onOpenShip,
  onOpenCrawler,
  onUploadFiles,
  models,
  activeModelId,
  onSelectModel,
  onOpenModelManager,
  runs = [],
  questionFlow,
  onAnswerQuestion,
  onChangeQuestionPage,
  onDismissQuestionFlow,
  onTriggerQuestionFlow,
  placeholder,
  execMode,
  onChangeExecMode,
  onSubmit,
  isRunning,
  onStop,
  hero = false,
  onOpenPalette,
  ariaLabel = "Prompt Gyra",
  onNotify,
  externalInsert,
}: {
  dark: boolean;
  variant: "atelier" | "forge" | "conductor";
  files: Record<string, WorkspaceFile>;
  projects: PrototypeProject[];
  activeProject: PrototypeProject;
  onSelectProject: (projectId: string) => void;
  connectors: ConnectorItem[];
  webSearchEnabled: boolean;
  memoryEnabled: boolean;
  onToggleWebSearch: (next: boolean) => void;
  onToggleMemory: (next: boolean) => void;
  onOpenConnectors: (initialView?: "overview" | "browse") => void;
  onOpenShip: (initialTab?: ShipModalTab) => void;
  onOpenCrawler?: () => void;
  onUploadFiles: (uploads: Array<{ name: string; content: string }>) => string[];
  models: ModelEndpoint[];
  activeModelId: string;
  onSelectModel: (id: string) => void;
  onOpenModelManager: () => void;
  runs?: AgentRun[];
  questionFlow?: ActiveQuestionFlow | null;
  onAnswerQuestion?: (answerText: string) => void;
  onChangeQuestionPage?: (nextIdx: number) => void;
  onDismissQuestionFlow?: () => void;
  onTriggerQuestionFlow?: () => void;
  placeholder: string;
  execMode: ExecutionMode;
  onChangeExecMode: (mode: ExecutionMode) => void;
  onSubmit: (prompt: string, mode: ExecutionMode) => void;
  isRunning?: boolean;
  onStop?: () => void;
  hero?: boolean;
  onOpenPalette?: () => void;
  ariaLabel?: string;
  onNotify?: (msg: string) => void;
  externalInsert?: { text: string; nonce: number } | null;
}) {
  const [draft, setDraft] = useState("");
  useEffect(() => {
    if (!externalInsert || !externalInsert.text) return;
    setDraft((prev) => (prev ? `${prev.trimEnd()}\n${externalInsert.text}` : externalInsert.text));
    window.setTimeout(() => textareaRef.current?.focus(), 30);
  }, [externalInsert]);
  const [tags, setTags] = useState<ComposerTag[]>([]);
  const [queuedImages, setQueuedImages] = useState<QueuedImageAttachment[]>([]);
  const [queuedFiles, setQueuedFiles] = useState<QueuedTextFileAttachment[]>([]);
  const [audioClips, setAudioClips] = useState<QueuedAudioClip[]>([]);
  const [activeAudioId, setActiveAudioId] = useState<string | null>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  const [picker, setPicker] = useState<"mention" | "slash" | null>(null);
  const [pickerFilter, setPickerFilter] = useState("");
  const [pickerIdx, setPickerIdx] = useState(0);
  const [addOpen, setAddOpen] = useState(false);
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [tokenOpen, setTokenOpen] = useState(false);

  const [isRecording, setIsRecording] = useState(false);
  const [resumingClipId, setResumingClipId] = useState<string | null>(null);
  const [voiceElapsedSec, setVoiceElapsedSec] = useState(0);
  const [voiceLiveLevels, setVoiceLiveLevels] = useState<number[]>([]);
  const [transcribingClipId, setTranscribingClipId] = useState<string | null>(null);
  const [submittingQueue, setSubmittingQueue] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const fileUploadRef = useRef<HTMLInputElement | null>(null);
  const photoUploadRef = useRef<HTMLInputElement | null>(null);
  const audioUploadRef = useRef<HTMLInputElement | null>(null);
  const imageUrlsRef = useRef<Set<string>>(new Set());

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordAudioCtxRef = useRef<AudioContext | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordRawLevelsRef = useRef<number[]>([]);
  const recordStartSecRef = useRef(0);
  const recordTickRef = useRef<number | null>(null);
  const recordCancelFlagRef = useRef(false);
  const resumingClipRef = useRef<QueuedAudioClip | null>(null);
  const speechRecRef = useRef<{ stop: () => void } | null>(null);
  const liveSpeechTextRef = useRef("");

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(hero ? 156 : 120, Math.max(hero ? 44 : 32, el.scrollHeight))}px`;
  }, [draft, hero]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setAddOpen(false);
        setProjectPickerOpen(false);
        setModelOpen(false);
        setTokenOpen(false);
        setPicker(null);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, []);

  useEffect(() => {
    const urls = imageUrlsRef.current;
    return () => {
      for (const url of urls) {
        URL.revokeObjectURL(url);
      }
      urls.clear();
    };
  }, []);

  const connectedCount = useMemo(
    () => connectors.filter((c) => c.connected).length,
    [connectors],
  );

  const terminalMcpConnected = isTerminalMcpConnected(connectors);

  const mentionItems = useMemo<ComposerTag[]>(() => {
    const fileItems: ComposerTag[] = Object.keys(files)
      .sort()
      .map((p) => ({
        id: `f-${p}`,
        kind: "file",
        label: `@${p.split("/").pop() ?? p}`,
        detail: p,
      }));
    return [
      ...fileItems,
      { id: "ctx-browser", kind: "context", label: "@browser", detail: "Active Cloud Browser DOM & console" },
      ...(terminalMcpConnected
        ? [{ id: "ctx-shell", kind: "context" as const, label: "@terminal", detail: "Latest Terminal MCP shell output" }]
        : []),
    ];
  }, [files, terminalMcpConnected]);

  const pickerItems = useMemo(() => {
    if (!picker) return [];
    const base = picker === "slash" ? SLASH_ACTIONS : mentionItems;
    const q = pickerFilter.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (i) => i.label.toLowerCase().includes(q) || i.detail.toLowerCase().includes(q),
    );
  }, [picker, pickerFilter, mentionItems]);

  const safeIdx = Math.min(pickerIdx, Math.max(0, pickerItems.length - 1));
  const activeModel = models.find((m) => m.id === activeModelId) ?? models[0];
  const tokenUsage = useMemo(
    () => computeSessionTokenUsage(runs, draft, activeModel, Object.keys(files).length),
    [runs, draft, activeModel, files],
  );

  const addTag = (tag: ComposerTag) => {
    setTags((prev) => (prev.some((t) => t.label === tag.label) ? prev : [...prev, tag]));
    if (tag.label === "/plan") onChangeExecMode("plan");
    if (tag.label === "/crawl") onOpenCrawler?.();
    if (tag.label === "/ask") onTriggerQuestionFlow?.();
    textareaRef.current?.focus();
  };

  const selectPickerItem = (item: ComposerTag) => {
    if (item.label === "/ask" && onTriggerQuestionFlow) {
      onTriggerQuestionFlow();
      setDraft((prev) => prev.replace(/(?:^|\s)[/@][^\s]*$/, "").trimStart());
      setPicker(null);
      setPickerFilter("");
      return;
    }
    addTag(item);
    setDraft((prev) => prev.replace(/(?:^|\s)[/@][^\s]*$/, "").trimStart());
    setPicker(null);
    setPickerFilter("");
  };

  const handleDraftChange = (val: string) => {
    setDraft(val);
    const slashMatch = val.match(/(?:^|\s)\/([^\s]*)$/);
    const mentionMatch = val.match(/(?:^|\s)@([^\s]*)$/);
    if (slashMatch) {
      setPicker("slash");
      setPickerFilter(slashMatch[1]);
      setPickerIdx(0);
    } else if (mentionMatch) {
      setPicker("mention");
      setPickerFilter(mentionMatch[1]);
      setPickerIdx(0);
    } else if (picker) {
      setPicker(null);
      setPickerFilter("");
    }
  };

  const transcribeTrimmedClip = async (clip: QueuedAudioClip): Promise<string | null> => {
    setTranscribingClipId(clip.id);
    try {
      let uploadBlob: Blob | null = null;
      let filename = "voice-note.wav";

      if (clip.audioBuffer) {
        const channel = clip.audioBuffer.getChannelData(0);
        const wavBuf = encodePcmSliceToWav(
          channel,
          clip.audioBuffer.sampleRate,
          clip.trimStartSec,
          clip.trimEndSec,
        );
        uploadBlob = new Blob([wavBuf], { type: "audio/wav" });
      } else if (clip.blob) {
        uploadBlob = clip.blob;
        filename = clip.source === "uploaded" ? clip.label : "voice-note.webm";
      }

      if (uploadBlob) {
        const form = new FormData();
        form.append("audio", uploadBlob, filename);
        const res = await fetch("/api/v1/transcribe", {
          method: "POST",
          body: form,
        });
        if (res.ok) {
          const data = (await res.json()) as { text?: string };
          const text = data.text?.trim();
          if (text) return text;
        }
      }

      if (clip.liveTranscript.trim()) {
        return clip.liveTranscript.trim();
      }
      return null;
    } catch {
      return clip.liveTranscript.trim() || null;
    } finally {
      setTranscribingClipId(null);
    }
  };

  const ingestFilesIntoPromptBox = async (
    fileList: FileList | File[] | null,
    forcedCategory?: "image" | "audio" | "text",
  ) => {
    if (!fileList || fileList.length === 0) return;
    const incoming = Array.from(fileList);
    const addedImages: QueuedImageAttachment[] = [];
    const addedTextFiles: QueuedTextFileAttachment[] = [];
    const addedAudioClips: QueuedAudioClip[] = [];

    for (const file of incoming) {
      const kind = forcedCategory ?? classifyUploadedFile(file.name, file.type);

      if (kind === "image") {
        const previewUrl = URL.createObjectURL(file);
        imageUrlsRef.current.add(previewUrl);
        addedImages.push({
          id: nextAttachmentId("img"),
          name: file.name,
          sizeBytes: file.size,
          mimeType: file.type || "image/png",
          previewUrl,
        });
      } else if (kind === "audio") {
        const decoded = await decodeAudioBlobToPeaks(file, 4.0, []);
        addedAudioClips.push({
          id: nextAttachmentId("aud"),
          label: file.name,
          source: "uploaded",
          audioBuffer: decoded.audioBuffer,
          blob: file,
          peaks: decoded.peaks,
          durationSec: decoded.durationSec,
          trimStartSec: 0,
          trimEndSec: decoded.durationSec,
          liveTranscript: "",
        });
      } else {
        let content = "";
        try {
          content = await file.text();
        } catch {
          content = `// Attached file: ${file.name}\n`;
        }
        addedTextFiles.push({
          id: nextAttachmentId("txt"),
          name: file.name,
          sizeBytes: file.size,
          lineCount: countTextLines(content),
          content,
        });
      }
    }

    if (addedImages.length > 0) {
      setQueuedImages((prev) => [...prev, ...addedImages]);
    }
    if (addedTextFiles.length > 0) {
      setQueuedFiles((prev) => [...prev, ...addedTextFiles]);
    }
    if (addedAudioClips.length > 0) {
      setAudioClips((prev) => [...prev, ...addedAudioClips]);
      setActiveAudioId(addedAudioClips[addedAudioClips.length - 1].id);
    }

    const totalAdded = addedImages.length + addedTextFiles.length + addedAudioClips.length;
    if (totalAdded > 0) {
      onNotify?.(
        `Staged ${totalAdded} item${totalAdded > 1 ? "s" : ""} in prompt — press Send when ready`,
      );
    }
    setAddOpen(false);
  };

  const removeQueuedImage = (id: string) => {
    setQueuedImages((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
        imageUrlsRef.current.delete(target.previewUrl);
      }
      return prev.filter((i) => i.id !== id);
    });
  };

  const removeQueuedFile = (id: string) => {
    setQueuedFiles((prev) => prev.filter((f) => f.id !== id));
  };

  const handleRemoveAudioClip = (clipId: string) => {
    setAudioClips((prev) => {
      const res = removeAudioClipAndSelectNext(prev, clipId, activeAudioId);
      setActiveAudioId(res.nextActiveId);
      return res.clips;
    });
  };

  const handleSend = async () => {
    if (isRecording) {
      stopVoiceRecording(false);
      return;
    }

    const clean = draft.trim();
    const hasAnything =
      Boolean(clean) ||
      tags.length > 0 ||
      queuedImages.length > 0 ||
      queuedFiles.length > 0 ||
      audioClips.length > 0;
    if (!hasAnything || submittingQueue) return;

    setSubmittingQueue(true);
    try {
      let uploadedPaths: string[] = [];
      if (queuedFiles.length > 0) {
        uploadedPaths = onUploadFiles(
          queuedFiles.map((f) => ({ name: f.name, content: f.content })),
        );
      }

      const audioResults: ResolvedAudioTranscript[] = [];
      let anyUntranscribed = false;
      for (const clip of audioClips) {
        const transcript = await transcribeTrimmedClip(clip);
        if (!transcript) anyUntranscribed = true;
        audioResults.push({
          id: clip.id,
          label: clip.label,
          source: clip.source,
          transcript,
          durationSec: clip.durationSec,
          trimStartSec: clip.trimStartSec,
          trimEndSec: clip.trimEndSec,
        });
      }

      if (anyUntranscribed && audioClips.length > 0) {
        onNotify?.("Audio queued into prompt — configure GROQ_API_KEY for automatic transcription");
      }

      const finalPrompt = buildMultiAttachmentPromptBundle({
        draftText: clean,
        tagLabels: tags.map((t) => t.label),
        uploadedFilePaths: uploadedPaths,
        images: queuedImages,
        audioResults,
      });

      if (!finalPrompt) return;

      onSubmit(finalPrompt, execMode);

      for (const img of queuedImages) {
        URL.revokeObjectURL(img.previewUrl);
        imageUrlsRef.current.delete(img.previewUrl);
      }
      setDraft("");
      setTags([]);
      setQueuedImages([]);
      setQueuedFiles([]);
      setAudioClips([]);
      setActiveAudioId(null);
      setPicker(null);
    } finally {
      setSubmittingQueue(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (picker && pickerItems.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setPickerIdx((i) => Math.min(pickerItems.length - 1, i + 1));
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setPickerIdx((i) => Math.max(0, i - 1));
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        selectPickerItem(pickerItems[safeIdx]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setPicker(null);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const cleanupVoiceResources = () => {
    if (recordTickRef.current !== null) {
      window.clearInterval(recordTickRef.current);
      recordTickRef.current = null;
    }
    if (speechRecRef.current) {
      try {
        speechRecRef.current.stop();
      } catch {
        // ignore
      }
      speechRecRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    if (recordAudioCtxRef.current && recordAudioCtxRef.current.state !== "closed") {
      void recordAudioCtxRef.current.close();
      recordAudioCtxRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      recordCancelFlagRef.current = true;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      cleanupVoiceResources();
    };
  }, []);

  const stopVoiceRecording = (discard = false) => {
    recordCancelFlagRef.current = discard;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        cleanupVoiceResources();
        resumingClipRef.current = null;
        setResumingClipId(null);
        setIsRecording(false);
      }
    } else {
      cleanupVoiceResources();
      resumingClipRef.current = null;
      setResumingClipId(null);
      setIsRecording(false);
    }
  };

  const startVoiceRecording = async (resumeTargetClipId?: string) => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      onNotify?.("Microphone access is not supported in this browser");
      return;
    }
    const targetClip = resumeTargetClipId
      ? audioClips.find((c) => c.id === resumeTargetClipId) ?? null
      : null;

    try {
      cleanupVoiceResources();
      recordCancelFlagRef.current = false;
      resumingClipRef.current = targetClip;
      setResumingClipId(targetClip?.id ?? null);
      recordChunksRef.current = [];
      recordRawLevelsRef.current = [];
      liveSpeechTextRef.current = "";

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const AudioCtxCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const audioCtx = new AudioCtxCtor();
      recordAudioCtxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const timeDomain = new Uint8Array(analyser.fftSize);

      const mimeType =
        typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
          ? "audio/webm;codecs=opus"
          : typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported("audio/mp4")
            ? "audio/mp4"
            : "";

      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const wasCancelled = recordCancelFlagRef.current;
        const resumeBase = resumingClipRef.current;
        resumingClipRef.current = null;
        const elapsed = Math.max(0.3, audioCtx.currentTime - recordStartSecRef.current);
        const capturedLevels = [...recordRawLevelsRef.current];
        const capturedTranscript = liveSpeechTextRef.current.trim();
        const chunks = [...recordChunksRef.current];
        cleanupVoiceResources();
        setResumingClipId(null);
        setIsRecording(false);

        if (wasCancelled || chunks.length === 0) {
          return;
        }

        const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });

        void (async () => {
          const decoded = await decodeAudioBlobToPeaks(blob, elapsed, capturedLevels);

          if (resumeBase) {
            const wasCutAtEnd = resumeBase.trimEndSec < resumeBase.durationSec - 0.05;
            const mergedTranscript = [resumeBase.liveTranscript, capturedTranscript]
              .filter(Boolean)
              .join(" ")
              .trim();

            if (resumeBase.audioBuffer && decoded.audioBuffer) {
              const stitched = stitchVoiceClipPcm(
                resumeBase.audioBuffer.getChannelData(0),
                resumeBase.audioBuffer.sampleRate,
                resumeBase.trimStartSec,
                resumeBase.trimEndSec,
                decoded.audioBuffer.getChannelData(0),
                decoded.audioBuffer.sampleRate,
              );

              let stitchedBuffer: AudioBuffer | null = null;
              try {
                const buildCtx = new AudioCtxCtor();
                try {
                  stitchedBuffer = buildCtx.createBuffer(
                    1,
                    stitched.samples.length,
                    stitched.sampleRate,
                  );
                  stitchedBuffer.copyToChannel(
                    new Float32Array(stitched.samples),
                    0,
                  );
                } finally {
                  void buildCtx.close();
                }
              } catch {
                stitchedBuffer = null;
              }

              const wavBuf = encodePcmSliceToWav(
                stitched.samples,
                stitched.sampleRate,
                0,
                stitched.durationSec,
              );
              const stitchedBlob = new Blob([wavBuf], { type: "audio/wav" });

              setAudioClips((prev) =>
                prev.map((c) =>
                  c.id === resumeBase.id
                    ? {
                        ...c,
                        audioBuffer: stitchedBuffer,
                        blob: stitchedBlob,
                        peaks: stitched.peaks,
                        durationSec: stitched.durationSec,
                        trimStartSec: stitched.trimStartSec,
                        trimEndSec: stitched.trimEndSec,
                        liveTranscript: mergedTranscript,
                      }
                    : c,
                ),
              );
              setActiveAudioId(resumeBase.id);
              onNotify?.(
                wasCutAtEnd
                  ? `Continued ${resumeBase.label} from cut point ${formatVoiceDuration(resumeBase.trimEndSec)}`
                  : `Continued ${resumeBase.label}`,
              );
              return;
            }

            // Fallback stitching if browser could not decode raw PCM
            const keptRatio = Math.max(
              0.05,
              Math.min(1, resumeBase.trimEndSec / Math.max(0.1, resumeBase.durationSec)),
            );
            const keptPeaks = resumeBase.peaks.slice(
              0,
              Math.max(2, Math.round(resumeBase.peaks.length * keptRatio)),
            );
            const combinedDuration =
              Math.round((resumeBase.trimEndSec + decoded.durationSec) * 100) / 100;
            const combinedPeaks = normalizeWaveformPeaks([...keptPeaks, ...decoded.peaks], 52);

            setAudioClips((prev) =>
              prev.map((c) =>
                c.id === resumeBase.id
                  ? {
                      ...c,
                      blob,
                      peaks: combinedPeaks,
                      durationSec: combinedDuration,
                      trimStartSec: Math.min(c.trimStartSec, combinedDuration - 0.25),
                      trimEndSec: combinedDuration,
                      liveTranscript: mergedTranscript,
                    }
                  : c,
              ),
            );
            setActiveAudioId(resumeBase.id);
            return;
          }

          const newId = nextAttachmentId("vn");
          setAudioClips((prev) => {
            const label = nextVoiceNoteLabel(prev);
            const nextClip: QueuedAudioClip = {
              id: newId,
              label,
              source: "recorded",
              audioBuffer: decoded.audioBuffer,
              blob,
              peaks: decoded.peaks,
              durationSec: decoded.durationSec,
              trimStartSec: 0,
              trimEndSec: decoded.durationSec,
              liveTranscript: capturedTranscript,
            };
            return [...prev, nextClip];
          });
          setActiveAudioId(newId);
        })();
      };

      const SpeechCtor =
        (window as unknown as {
          SpeechRecognition?: new () => {
            continuous: boolean;
            interimResults: boolean;
            lang: string;
            onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
            start: () => void;
            stop: () => void;
          };
          webkitSpeechRecognition?: new () => {
            continuous: boolean;
            interimResults: boolean;
            lang: string;
            onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
            start: () => void;
            stop: () => void;
          };
        }).SpeechRecognition ||
        (window as unknown as {
          webkitSpeechRecognition?: new () => {
            continuous: boolean;
            interimResults: boolean;
            lang: string;
            onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
            start: () => void;
            stop: () => void;
          };
        }).webkitSpeechRecognition;

      if (SpeechCtor) {
        try {
          const rec = new SpeechCtor();
          rec.continuous = true;
          rec.interimResults = true;
          rec.lang = "en-US";
          rec.onresult = (ev) => {
            const parts: string[] = [];
            for (let i = 0; i < ev.results.length; i += 1) {
              parts.push(ev.results[i]?.[0]?.transcript ?? "");
            }
            liveSpeechTextRef.current = parts.join(" ").trim();
          };
          rec.start();
          speechRecRef.current = rec;
        } catch {
          // SpeechRecognition optional
        }
      }

      recordStartSecRef.current = audioCtx.currentTime;
      setVoiceElapsedSec(0);
      setVoiceLiveLevels([]);
      setIsRecording(true);
      setAddOpen(false);
      recorder.start(150);

      recordTickRef.current = window.setInterval(() => {
        analyser.getByteTimeDomainData(timeDomain);
        let sumSq = 0;
        for (let i = 0; i < timeDomain.length; i += 1) {
          const centered = (timeDomain[i] - 128) / 128;
          sumSq += centered * centered;
        }
        const rms = Math.min(1, Math.sqrt(sumSq / timeDomain.length) * 3.2);
        const level = Math.max(0.14, Math.min(1, rms));
        recordRawLevelsRef.current.push(level);
        setVoiceLiveLevels((prev) => [...prev.slice(-59), level]);
        setVoiceElapsedSec(Math.max(0, audioCtx.currentTime - recordStartSecRef.current));
      }, 75);
    } catch {
      cleanupVoiceResources();
      resumingClipRef.current = null;
      setResumingClipId(null);
      setIsRecording(false);
      onNotify?.("Microphone permission denied — allow mic access to record a voice note");
    }
  };

  const toggleVoice = () => {
    if (isRecording) {
      stopVoiceRecording(false);
    } else {
      void startVoiceRecording();
    }
  };

  const handleTranscribeClipToPrompt = async (clipId: string) => {
    const clip = audioClips.find((c) => c.id === clipId);
    if (!clip) return;
    const text = await transcribeTrimmedClip(clip);
    if (text) {
      setDraft((prev) => (prev.trim() ? `${prev.trim()}\n${text}` : text));
      handleRemoveAudioClip(clipId);
      onNotify?.(`Transcribed ${clip.label} into prompt`);
      textareaRef.current?.focus();
    } else {
      onNotify?.("Could not transcribe automatically — configure GROQ_API_KEY or send the audio clip directly");
    }
  };

  // Gyra's native deep cool obsidian matte palette (matches #09090B canvas seamlessly — zero glass, zero warm brown clash)
  const frameClass = dark
    ? isDraggingFiles
      ? "rounded-[18px] border border-sky-400/45 bg-[#151820]"
      : "rounded-[18px] border border-white/[0.09] bg-[#111216] focus-within:border-white/[0.19]"
    : isDraggingFiles
      ? "rounded-[18px] border border-[#2563EB]/50 bg-[#F8FAFC]"
      : "rounded-[18px] border border-slate-200 bg-white focus-within:border-slate-400";

  const popoverBg = dark
    ? "border-white/[0.1] bg-[#121318] text-[#F1F3F8] shadow-[0_18px_42px_rgba(0,0,0,0.72)]"
    : "border-slate-200 bg-white text-slate-900 shadow-[0_14px_34px_rgba(15,23,42,0.12)]";

  const tileBg = dark
    ? "bg-[#181A21] border-white/[0.07] hover:bg-[#1F222B] text-[#EEF1F7]"
    : "bg-slate-50 border-slate-200 hover:bg-slate-100 text-slate-900";

  const muted = dark ? "text-[#8C93A3]" : "text-slate-500";
  const iconBtn = dark
    ? "text-[#9FA6B5] hover:bg-white/[0.07] hover:text-[#F4F6FA]"
    : "text-slate-600 hover:bg-black/[0.05] hover:text-slate-950";

  const tokenBarColor =
    tokenUsage.severity === "critical"
      ? dark
        ? "#FB7185"
        : "#DC2626"
      : tokenUsage.severity === "caution"
        ? dark
          ? "#F59E0B"
          : "#B45309"
        : dark
          ? "#38BDF8"
          : "#0F6CBD";

  const tokenTextClass =
    tokenUsage.severity === "critical"
      ? dark
        ? "text-rose-400"
        : "text-rose-700"
      : tokenUsage.severity === "caution"
        ? dark
          ? "text-amber-300"
          : "text-amber-700"
        : muted;

  const tokenLinearPct = Math.max(8, Math.min(100, tokenUsage.percentUsed));

  const sendBtn =
    variant === "atelier"
      ? dark
        ? "bg-[#F1F5F9] text-[#0B0D12] hover:bg-white disabled:bg-white/[0.07] disabled:text-white/25"
        : "bg-[#11141B] text-white hover:bg-[#1E293B] disabled:bg-black/[0.07] disabled:text-black/30"
      : "bg-[#2563EB] text-white hover:bg-[#1D4ED8] disabled:bg-white/[0.07] disabled:text-white/25";

  const totalQueued = getTotalQueuedAttachmentCount({
    audioCount: audioClips.length,
    imageCount: queuedImages.length,
    fileCount: queuedFiles.length,
    tagCount: tags.length,
  });

  const hasTrayItems =
    tags.length > 0 ||
    queuedImages.length > 0 ||
    queuedFiles.length > 0 ||
    audioClips.length > 0 ||
    isRecording;

  const canSend =
    Boolean(draft.trim()) ||
    totalQueued > 0 ||
    isRecording;

  return (
    <div ref={rootRef} className="relative space-y-2">
      {/* Hidden native pickers for multi-file, multi-photo, and multi-audio attachment */}
      <input
        ref={fileUploadRef}
        type="file"
        multiple
        onChange={(e) => {
          void ingestFilesIntoPromptBox(e.target.files);
          e.target.value = "";
        }}
        className="hidden"
      />
      <input
        ref={photoUploadRef}
        type="file"
        accept="image/*"
        multiple
        onChange={(e) => {
          void ingestFilesIntoPromptBox(e.target.files, "image");
          e.target.value = "";
        }}
        className="hidden"
      />
      <input
        ref={audioUploadRef}
        type="file"
        accept="audio/*"
        multiple
        onChange={(e) => {
          void ingestFilesIntoPromptBox(e.target.files, "audio");
          e.target.value = "";
        }}
        className="hidden"
      />

      {/* Subtle 1-line Quick Starters on Dashboard Hero when empty */}
      {hero && !draft && !hasTrayItems && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {QUICK_STARTERS.map((s) => (
            <button
              key={s.label}
              type="button"
              onClick={() => {
                onChangeExecMode(s.mode);
                setDraft(s.prompt);
                textareaRef.current?.focus();
              }}
              className={`shrink-0 rounded-lg border px-2.5 py-1 text-[11.5px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
                dark
                  ? "border-white/[0.08] bg-[#111216] text-[#B7BECC] hover:border-white/[0.17] hover:text-white"
                  : "border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:text-slate-950"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      )}

      {/* Floating @ Mention / / Slash Autocomplete Popover */}
      {picker && pickerItems.length > 0 && (
        <div
          role="listbox"
          aria-label={picker === "slash" ? "Quick actions" : "Mention context"}
          className={`absolute bottom-[calc(100%+8px)] left-0 right-0 z-40 max-h-56 overflow-y-auto rounded-2xl border p-1.5 ${popoverBg}`}
        >
          <div className={`px-2.5 py-1 text-[10.5px] font-medium ${muted}`}>
            {picker === "slash" ? "Workflows & Quick Actions" : "Attach Workspace Context"}
          </div>
          {pickerItems.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              onClick={() => selectPickerItem(item)}
              className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-[12px] cursor-pointer transition-colors ${
                idx === safeIdx
                  ? dark
                    ? "bg-white/[0.09] text-white"
                    : "bg-slate-100 text-slate-950"
                  : dark
                    ? "text-[#CBD1DE] hover:bg-white/[0.05]"
                    : "text-slate-700 hover:bg-slate-50"
              }`}
            >
              <span className="inline-flex items-center gap-2 font-mono text-[11.5px] font-medium">
                {item.kind === "file" ? (
                  <FileTypeIcon path={item.detail} size={14} dark={dark} />
                ) : item.kind === "slash" ? (
                  <Slash className="h-3.5 w-3.5 text-sky-400" />
                ) : (
                  <Globe className="h-3.5 w-3.5 text-emerald-400" />
                )}
                <span>{item.label}</span>
              </span>
              <span className={`truncate text-[11px] ${muted}`}>{item.detail}</span>
            </button>
          ))}
        </div>
      )}

      {/* Solid Matte [ + ] "Add to prompt" Sheet */}
      {addOpen && (
        <div
          role="dialog"
          aria-label="Add to prompt"
          className={`absolute bottom-[calc(100%+10px)] left-0 z-50 w-full max-w-[352px] overflow-hidden rounded-2xl border p-3 space-y-2.5 ${popoverBg}`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[12.5px] font-semibold tracking-tight">Add to prompt</span>
            <button
              type="button"
              onClick={() => {
                setAddOpen(false);
                setProjectPickerOpen(false);
              }}
              aria-label="Close add menu"
              className={`flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer ${iconBtn}`}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* 4 Direct Multi-Prompt Attachment Tiles */}
          <div className="grid grid-cols-4 gap-1.5">
            <button
              type="button"
              onClick={() => fileUploadRef.current?.click()}
              className={`flex flex-col items-center justify-center gap-1 rounded-xl border py-2.5 px-1.5 cursor-pointer transition-colors ${tileBg}`}
            >
              <FileUp className="h-4 w-4" />
              <span className="text-[11px] font-medium">Files</span>
            </button>

            <button
              type="button"
              onClick={() => photoUploadRef.current?.click()}
              className={`flex flex-col items-center justify-center gap-1 rounded-xl border py-2.5 px-1.5 cursor-pointer transition-colors ${tileBg}`}
            >
              <ImageIcon className="h-4 w-4" />
              <span className="text-[11px] font-medium">Photos</span>
            </button>

            <button
              type="button"
              onClick={() => audioUploadRef.current?.click()}
              className={`flex flex-col items-center justify-center gap-1 rounded-xl border py-2.5 px-1.5 cursor-pointer transition-colors ${tileBg}`}
            >
              <FileAudio className="h-4 w-4" />
              <span className="text-[11px] font-medium">Audio</span>
            </button>

            <button
              type="button"
              onClick={() => void startVoiceRecording()}
              className={`flex flex-col items-center justify-center gap-1 rounded-xl border py-2.5 px-1.5 cursor-pointer transition-colors ${tileBg}`}
            >
              <Mic className="h-4 w-4" />
              <span className="text-[11px] font-medium">Voice</span>
            </button>
          </div>

          {/* Workspace Context & Dev Tools */}
          <div
            className={`overflow-hidden rounded-xl border divide-y ${
              dark
                ? "border-white/[0.07] divide-white/[0.06] bg-[#161820]"
                : "border-slate-200 divide-slate-200 bg-slate-50"
            }`}
          >
            <button
              type="button"
              onClick={() => {
                setAddOpen(false);
                setPicker("mention");
                setPickerFilter("");
                setPickerIdx(0);
              }}
              className={`flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left cursor-pointer transition-colors ${
                dark ? "hover:bg-white/[0.04]" : "hover:bg-black/[0.03]"
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${dark ? "bg-white/[0.07]" : "bg-black/[0.05]"}`}>
                  <AtSign className="h-3.5 w-3.5" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[12px] font-medium leading-tight">Reference workspace file</span>
                  <span className={`block truncate text-[10.5px] ${muted}`}>Or type @ directly inside the prompt</span>
                </span>
              </span>
              <ChevronRight className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
            </button>

            <div>
              <button
                type="button"
                onClick={() => setProjectPickerOpen((v) => !v)}
                className={`flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left cursor-pointer transition-colors ${
                  dark ? "hover:bg-white/[0.04]" : "hover:bg-black/[0.03]"
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${dark ? "bg-white/[0.07]" : "bg-black/[0.05]"}`}>
                    <FolderKanban className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[12px] font-medium leading-tight">Isolated project folder</span>
                    <span className={`flex items-center gap-1 truncate font-mono text-[10px] ${muted}`}>
                      <FolderLock className="h-2.5 w-2.5 shrink-0 text-emerald-500" />
                      <span className="truncate">{activeProject.name}</span>
                    </span>
                  </span>
                </span>
                <ChevronRight
                  className={`h-3.5 w-3.5 shrink-0 transition-transform ${muted} ${
                    projectPickerOpen ? "rotate-90" : ""
                  }`}
                />
              </button>

              {projectPickerOpen && (
                <div className={`border-t px-2 py-1.5 space-y-0.5 ${dark ? "border-white/[0.06] bg-[#101218]" : "border-slate-200 bg-white"}`}>
                  {projects.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        onSelectProject(p.id);
                        setProjectPickerOpen(false);
                        onNotify?.(`Switched isolated folder to workspaces/${p.slug}/`);
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[11.5px] cursor-pointer ${
                        p.id === activeProject.id
                          ? dark
                            ? "bg-white/[0.09] font-medium text-white"
                            : "bg-slate-100 font-medium text-slate-950"
                          : `${muted} hover:text-current`
                      }`}
                    >
                      <span className="min-w-0 truncate">
                        <span className="block truncate">{p.name}</span>
                        <span className={`block truncate font-mono text-[10px] ${muted}`}>/{p.slug}/ · {p.fileCount} files</span>
                      </span>
                      {p.id === activeProject.id && <Check className="h-3 w-3 text-sky-400 shrink-0" />}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setAddOpen(false);
                onOpenShip("upload");
              }}
              className={`flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left cursor-pointer transition-colors ${
                dark ? "hover:bg-white/[0.04]" : "hover:bg-black/[0.03]"
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${dark ? "bg-white/[0.07]" : "bg-black/[0.05]"}`}>
                  <FolderGit2 className="h-3.5 w-3.5" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[12px] font-medium leading-tight">Import repository or ZIP</span>
                  <span className={`block truncate text-[10.5px] ${muted}`}>Clone Git repo into sandbox</span>
                </span>
              </span>
              <ChevronRight className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
            </button>

            <button
              type="button"
              onClick={() => {
                setAddOpen(false);
                onOpenShip("git");
              }}
              className={`flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left cursor-pointer transition-colors ${
                dark ? "hover:bg-white/[0.04]" : "hover:bg-black/[0.03]"
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${dark ? "bg-white/[0.07]" : "bg-black/[0.05]"}`}>
                  <GitPullRequest className="h-3.5 w-3.5 text-sky-400" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[12px] font-medium leading-tight">Push &amp; deploy project</span>
                  <span className={`block truncate text-[10.5px] ${muted}`}>GitHub PR · Vercel · Export ZIP</span>
                </span>
              </span>
              <ChevronRight className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
            </button>

            {onOpenCrawler && (
              <button
                type="button"
                onClick={() => {
                  setAddOpen(false);
                  onOpenCrawler();
                }}
                className={`flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left cursor-pointer transition-colors ${
                  dark ? "hover:bg-white/[0.04]" : "hover:bg-black/[0.03]"
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${dark ? "bg-white/[0.07]" : "bg-black/[0.05]"}`}>
                    <Bug className="h-3.5 w-3.5 text-amber-400" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[12px] font-medium leading-tight">Smart Spider web crawler</span>
                    <span className={`block truncate text-[10.5px] ${muted}`}>Crawl docs to clean Markdown &amp; JSON</span>
                  </span>
                </span>
                <ChevronRight className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
              </button>
            )}

            {onTriggerQuestionFlow && !questionFlow && (
              <button
                type="button"
                onClick={() => {
                  setAddOpen(false);
                  onTriggerQuestionFlow();
                }}
                className={`flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left cursor-pointer transition-colors ${
                  dark ? "hover:bg-white/[0.04]" : "hover:bg-black/[0.03]"
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${dark ? "bg-white/[0.07]" : "bg-black/[0.05]"}`}>
                    <HelpCircle className="h-3.5 w-3.5 text-emerald-400" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[12px] font-medium leading-tight">Guided Q&amp;A spec</span>
                    <span className={`block truncate text-[10.5px] ${muted}`}>Answer quick multiple-choice questions</span>
                  </span>
                </span>
                <ChevronRight className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
              </button>
            )}
          </div>

          {/* Capabilities & Connectors Switches */}
          <div
            className={`overflow-hidden rounded-xl border divide-y ${
              dark
                ? "border-white/[0.07] divide-white/[0.06] bg-[#161820]"
                : "border-slate-200 divide-slate-200 bg-slate-50"
            }`}
          >
            <div className="flex items-center justify-between gap-2 px-2.5 py-2">
              <span className="flex items-center gap-2 text-[12px] font-medium">
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${dark ? "bg-white/[0.07]" : "bg-black/[0.05]"}`}>
                  <Globe className="h-3.5 w-3.5" />
                </span>
                <span>Web search</span>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={webSearchEnabled}
                aria-label="Toggle web search"
                onClick={() => onToggleWebSearch(!webSearchEnabled)}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full cursor-pointer transition-colors ${
                  webSearchEnabled ? "bg-[#2563EB]" : dark ? "bg-white/15" : "bg-slate-300"
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                    webSearchEnabled ? "translate-x-[19px]" : "translate-x-[3px]"
                  }`}
                />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setAddOpen(false);
                onOpenConnectors("overview");
              }}
              className={`flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left cursor-pointer transition-colors ${
                dark ? "hover:bg-white/[0.04]" : "hover:bg-black/[0.03]"
              }`}
            >
              <span className="flex items-center gap-2 text-[12px] font-medium">
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${dark ? "bg-white/[0.07]" : "bg-black/[0.05]"}`}>
                  <Blocks className="h-3.5 w-3.5" />
                </span>
                <span>Connectors</span>
              </span>
              <span className={`inline-flex items-center gap-1 text-[11px] ${muted}`}>
                <span>{connectedCount} active</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </span>
            </button>

            <div className="flex items-center justify-between gap-2 px-2.5 py-2">
              <span className="flex items-center gap-2 text-[12px] font-medium">
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${dark ? "bg-white/[0.07]" : "bg-black/[0.05]"}`}>
                  <Brain className="h-3.5 w-3.5" />
                </span>
                <span>Memory</span>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={memoryEnabled}
                aria-label="Toggle workspace memory"
                onClick={() => onToggleMemory(!memoryEnabled)}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full cursor-pointer transition-colors ${
                  memoryEnabled ? "bg-[#2563EB]" : dark ? "bg-white/15" : "bg-slate-300"
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                    memoryEnabled ? "translate-x-[19px]" : "translate-x-[3px]"
                  }`}
                />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Ephemeral Paginated Q&A Suggestion Dock */}
      {!hero && questionFlow && onAnswerQuestion && onChangeQuestionPage && onDismissQuestionFlow && (
        <QuestionSuggestionDock
          flow={questionFlow}
          dark={dark}
          onAnswer={onAnswerQuestion}
          onChangePage={onChangeQuestionPage}
          onDismiss={onDismissQuestionFlow}
        />
      )}

      {/* Gyra Precision Matte Prompt Box */}
      <div
        data-testid="prompt-composer-card"
        onDragOver={(e) => {
          e.preventDefault();
          if (!isDraggingFiles) setIsDraggingFiles(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) {
            setIsDraggingFiles(false);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          setIsDraggingFiles(false);
          if (e.dataTransfer?.files?.length) {
            void ingestFilesIntoPromptBox(e.dataTransfer.files);
          }
        }}
        className={`transition-colors duration-150 ${frameClass} ${
          hero ? "px-3.5 pt-3.5 pb-3 sm:px-4" : "px-3.5 pt-3 pb-2.5"
        }`}
      >
        {/* Inside-the-Box Multi-Attachment Tray (Images + Files + Tags + Multi-VN / Audio) */}
        {hasTrayItems && (
          <div
            data-testid="prompt-attachment-tray"
            className={`mb-2.5 space-y-2 border-b pb-2.5 ${
              dark ? "border-white/[0.07]" : "border-slate-200/80"
            }`}
          >
            {/* Compact Horizontal Media & Code File Strip */}
            {(queuedImages.length > 0 || queuedFiles.length > 0) && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {queuedImages.map((img) => (
                  <div
                    key={img.id}
                    data-testid="queued-image-card"
                    className={`flex shrink-0 items-center gap-2 rounded-lg border p-1 pr-1.5 ${
                      dark
                        ? "border-white/[0.08] bg-[#0C0D11]"
                        : "border-slate-200 bg-slate-50"
                    }`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={img.previewUrl}
                      alt={img.name}
                      className="h-8 w-8 shrink-0 rounded-md border border-white/[0.08] bg-[#161922] object-cover"
                    />
                    <div className="min-w-0 max-w-[116px]">
                      <div className={`truncate text-[11.5px] font-medium ${dark ? "text-[#EEF1F7]" : "text-slate-900"}`}>
                        {img.name}
                      </div>
                      <div className={`font-mono text-[10px] tabular-nums ${muted}`}>
                        {formatAttachmentBytes(img.sizeBytes)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeQueuedImage(img.id)}
                      aria-label={`Remove image ${img.name}`}
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md cursor-pointer transition-colors ${
                        dark
                          ? "text-[#8C93A3] hover:bg-white/[0.08] hover:text-white"
                          : "text-slate-400 hover:bg-black/[0.06] hover:text-slate-900"
                      }`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}

                {queuedFiles.map((file) => (
                  <div
                    key={file.id}
                    data-testid="queued-file-card"
                    className={`flex shrink-0 items-center gap-2 rounded-lg border px-2 py-1.5 ${
                      dark
                        ? "border-white/[0.08] bg-[#0C0D11]"
                        : "border-slate-200 bg-slate-50"
                    }`}
                  >
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${
                        dark ? "bg-white/[0.06]" : "bg-black/[0.05]"
                      }`}
                    >
                      <FileTypeIcon path={file.name} size={14} dark={dark} />
                    </span>
                    <div className="min-w-0 max-w-[128px]">
                      <div className={`truncate text-[11.5px] font-medium ${dark ? "text-[#EEF1F7]" : "text-slate-900"}`}>
                        {file.name}
                      </div>
                      <div className={`font-mono text-[10px] tabular-nums ${muted}`}>
                        {file.lineCount > 0 ? `${file.lineCount}L · ` : ""}
                        {formatAttachmentBytes(file.sizeBytes)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeQueuedFile(file.id)}
                      aria-label={`Remove file ${file.name}`}
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md cursor-pointer transition-colors ${
                        dark
                          ? "text-[#8C93A3] hover:bg-white/[0.08] hover:text-white"
                          : "text-slate-400 hover:bg-black/[0.06] hover:text-slate-900"
                      }`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Removable @ Context / / Slash Reference Tags */}
            {tags.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {tags.map((t) => (
                  <span
                    key={t.label}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] ${
                      dark
                        ? "border-white/[0.09] bg-[#0C0D11] text-[#D8DDE8]"
                        : "border-slate-200 bg-slate-50 text-slate-700"
                    }`}
                  >
                    {t.kind === "file" && <FileTypeIcon path={t.detail} size={12} dark={dark} />}
                    <span>{t.label}</span>
                    <button
                      type="button"
                      onClick={() => setTags((prev) => prev.filter((x) => x.label !== t.label))}
                      aria-label={`Remove ${t.label}`}
                      className="opacity-65 hover:opacity-100 cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            {/* Multi-Voice Note & Uploaded Audio Recorder / Ghost-Particle Trim Editor */}
            {(isRecording || audioClips.length > 0) && (
              <VoiceNoteComposerBar
                dark={dark}
                isRecording={isRecording}
                resumingClip={
                  resumingClipId
                    ? audioClips.find((c) => c.id === resumingClipId) ?? null
                    : null
                }
                liveElapsedSec={voiceElapsedSec}
                liveLevels={voiceLiveLevels}
                clips={audioClips}
                activeClipId={activeAudioId}
                transcribingClipId={transcribingClipId}
                onSelectClip={setActiveAudioId}
                onStopRecording={() => stopVoiceRecording(false)}
                onDiscardRecording={() => stopVoiceRecording(true)}
                onRemoveClip={handleRemoveAudioClip}
                onResumeClip={(clipId) => void startVoiceRecording(clipId)}
                onRecordAnother={() => void startVoiceRecording()}
                onChangeTrim={(clipId, startSec, endSec) =>
                  setAudioClips((prev) =>
                    prev.map((c) =>
                      c.id === clipId ? { ...c, trimStartSec: startSec, trimEndSec: endSec } : c,
                    ),
                  )
                }
                onTranscribeClipToPrompt={(clipId) => void handleTranscribeClipToPrompt(clipId)}
              />
            )}

            {totalQueued > 1 && !isRecording && (
              <div className={`text-[10.5px] ${muted}`}>
                {totalQueued} staged in prompt · held until you send
              </div>
            )}
          </div>
        )}

        {/* Crisp Multiline Textarea */}
        <textarea
          ref={textareaRef}
          rows={hero ? 2 : 1}
          value={draft}
          onChange={(e) => handleDraftChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={(e) => {
            const pastedFiles = e.clipboardData?.files;
            if (pastedFiles && pastedFiles.length > 0) {
              e.preventDefault();
              void ingestFilesIntoPromptBox(pastedFiles);
            }
          }}
          placeholder={
            isDraggingFiles
              ? "Drop files, photos, or audio into this prompt…"
              : placeholder
          }
          aria-label={ariaLabel}
          className={`w-full resize-none bg-transparent outline-none ${
            hero ? "text-[14.5px] leading-[1.5]" : "text-[13.5px] sm:text-[14px] leading-[1.5]"
          } ${
            dark
              ? "text-[#F4F6FA] placeholder:text-[#7D8596]"
              : "text-slate-900 placeholder:text-slate-500"
          }`}
        />

        {/* Gyra Signature Mini-Precision Control Rail: Clean wrapping spacing to prevent collisions in narrower hero cards */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-2.5 gap-y-2">
          {/* Left Group: [ + ] + Model Selector with Straight Linear Token Bar directly beneath */}
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setAddOpen((v) => !v);
                setModelOpen(false);
                setTokenOpen(false);
                setPicker(null);
              }}
              aria-label="Add files, photos, audio, or tools"
              title="Add files, photos, audio, voice, or workspace tools"
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border cursor-pointer transition-colors ${
                addOpen
                  ? dark
                    ? "border-white/[0.18] bg-white/[0.1] text-white"
                    : "border-slate-300 bg-slate-100 text-slate-950"
                  : dark
                    ? "border-white/[0.07] bg-[#16181F] text-[#A8AFBF] hover:border-white/[0.15] hover:text-white"
                    : "border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:text-slate-950"
              }`}
            >
              <Plus className={`h-4 w-4 transition-transform ${addOpen ? "rotate-45" : ""}`} />
            </button>

            {/* Model Selector + Straight Linear Token Bar directly underneath */}
            <div className="relative min-w-0 flex flex-col items-start">
              <button
                type="button"
                onClick={() => {
                  setModelOpen((v) => !v);
                  setTokenOpen(false);
                  setAddOpen(false);
                  setPicker(null);
                }}
                aria-label="Select model or custom AI endpoint"
                className={`inline-flex h-5.5 max-w-full min-w-0 items-center gap-1.5 rounded-md px-1.5 text-[11.5px] sm:text-[12px] font-medium cursor-pointer transition-colors whitespace-nowrap ${iconBtn}`}
              >
                <BrandLogo
                  brand={activeModel?.provider ?? "gyra"}
                  size={13}
                  dark={dark}
                />
                <span className="max-w-[110px] sm:max-w-[140px] truncate">
                  {activeModel?.label ?? "Gyra Max"}
                </span>
                <ChevronDown className="h-3 w-3 opacity-60 shrink-0" />
              </button>

              {/* Straight Linear Matte Token Usage Bar right under Model Selector */}
              {tokenUsage.available && (
                <button
                  type="button"
                  onClick={() => {
                    setTokenOpen((v) => !v);
                    setModelOpen(false);
                    setAddOpen(false);
                    setPicker(null);
                  }}
                  aria-label={`Token usage ${tokenUsage.formattedUsed} of ${tokenUsage.formattedLimit}`}
                  title={`Context used: ${tokenUsage.formattedUsed} / ${tokenUsage.formattedLimit} (${tokenUsage.percentUsed}%)`}
                  className="mt-0.5 flex items-center gap-1.5 rounded px-1.5 py-0.5 cursor-pointer transition-opacity hover:opacity-100"
                >
                  <span
                    className={`relative flex h-[2.5px] w-[58px] sm:w-[78px] items-center rounded-full ${
                      dark ? "bg-white/[0.11]" : "bg-black/[0.1]"
                    }`}
                  >
                    <span
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${tokenLinearPct}%`,
                        backgroundColor: tokenBarColor,
                      }}
                    />
                    <span
                      aria-hidden="true"
                      className="h-[4.5px] w-[4.5px] -ml-[2px] rounded-full transition-all duration-300"
                      style={{
                        backgroundColor: tokenBarColor,
                      }}
                    />
                  </span>
                  <span
                    className={`font-mono text-[9.5px] font-medium tabular-nums tracking-tight whitespace-nowrap ${tokenTextClass}`}
                  >
                    {tokenUsage.formattedUsed}
                    <span className={`${hero ? "hidden xl:inline" : "hidden sm:inline"} opacity-65`}>
                      {" "}
                      / {tokenUsage.formattedLimit}
                    </span>
                  </span>
                </button>
              )}

              {/* Context & Token Breakdown Popover */}
              {tokenOpen && tokenUsage.available && (
                <div
                  role="dialog"
                  aria-label="Session token usage breakdown"
                  className={`absolute bottom-[calc(100%+10px)] left-0 z-50 w-64 rounded-2xl border p-3 space-y-2.5 ${popoverBg}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold">Context &amp; Token Usage</span>
                    <span className={`font-mono text-[11px] font-semibold tabular-nums ${tokenTextClass}`}>
                      {tokenUsage.percentUsed}%
                    </span>
                  </div>

                  <div
                    className={`h-1.5 w-full overflow-hidden rounded-full ${
                      dark ? "bg-white/10" : "bg-black/10"
                    }`}
                  >
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${tokenLinearPct}%`,
                        backgroundColor: tokenBarColor,
                      }}
                    />
                  </div>

                  <div className="space-y-1 text-[11px]">
                    <div className="flex items-center justify-between">
                      <span className={muted}>Used this session</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {tokenUsage.sessionTokens.toLocaleString()} tok
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className={muted}>Current draft</span>
                      <span className="font-mono font-semibold tabular-nums">
                        +{tokenUsage.draftTokens.toLocaleString()} tok
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className={muted}>Window remaining</span>
                      <span className={`font-mono font-semibold tabular-nums ${dark ? "text-emerald-400" : "text-emerald-700"}`}>
                        {tokenUsage.remainingTokens.toLocaleString()} tok
                      </span>
                    </div>
                  </div>

                  <div
                    className={`flex items-center justify-between border-t pt-2 font-mono text-[10.5px] ${
                      dark ? "border-white/[0.08]" : "border-slate-200"
                    }`}
                  >
                    <span className={muted}>{activeModel?.label ?? "Gyra Max"}</span>
                    <span className="font-semibold">{tokenUsage.estCostLabel}</span>
                  </div>
                </div>
              )}

              {/* Model Picker Popover */}
              {modelOpen && (
                <div
                  role="menu"
                  aria-label="AI models and compatible endpoints"
                  className={`absolute bottom-[calc(100%+10px)] left-0 z-50 w-64 overflow-hidden rounded-2xl border p-1.5 ${popoverBg}`}
                >
                  <div className={`px-2.5 py-1 text-[10.5px] font-medium ${muted}`}>
                    Models &amp; Custom Endpoints
                  </div>
                  <div className="max-h-56 overflow-y-auto space-y-0.5">
                    {models.map((m) => {
                      const active = m.id === activeModel?.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            onSelectModel(m.id);
                            setModelOpen(false);
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-[12px] cursor-pointer transition-colors ${
                            active
                              ? dark
                                ? "bg-white/[0.1] font-medium text-white"
                                : "bg-slate-100 font-medium text-slate-950"
                              : dark
                                ? "text-[#CBD1DE] hover:bg-white/[0.05]"
                                : "text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <BrandLogo brand={m.provider} size={14} dark={dark} />
                            <div className="min-w-0">
                              <div className="truncate leading-tight">{m.label}</div>
                              <div className={`truncate font-mono text-[10px] ${muted}`}>
                                {m.provider} · {m.contextWindow}
                              </div>
                            </div>
                          </div>
                          <span className={`shrink-0 font-mono text-[10px] ${m.isCustom ? "text-emerald-400" : muted}`}>
                            {m.tierNote}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className={`mt-1.5 border-t pt-1.5 ${dark ? "border-white/[0.08]" : "border-slate-200"}`}>
                    <button
                      type="button"
                      onClick={() => {
                        setModelOpen(false);
                        onOpenModelManager();
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-[11.5px] font-medium cursor-pointer transition-colors ${
                        dark
                          ? "text-sky-300 hover:bg-sky-500/12"
                          : "text-sky-700 hover:bg-sky-50"
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Plus className="h-3.5 w-3.5" />
                        <span>Bring your own API / endpoint</span>
                      </span>
                      <ChevronRight className="h-3.5 w-3.5 opacity-70" />
                    </button>
                  </div>
                </div>
              )}
            </div>

            {hero && onOpenPalette && (
              <button
                type="button"
                onClick={onOpenPalette}
                title="Command palette (Cmd+K)"
                aria-label="Open command palette"
                className={`hidden xl:inline-flex h-7 items-center gap-1 rounded-lg px-2 font-mono text-[10.5px] cursor-pointer transition-colors ${iconBtn}`}
              >
                <Command className="h-3 w-3" />
                <span>K</span>
              </button>
            )}
          </div>

          {/* Right Group: Mini Refined Agent | Plan Toggle + Mic + Send (generous gap-2 separation) */}
          <div className="flex shrink-0 items-center gap-2">
            {/* Mini Precision Agent / Plan Toggle */}
            <div
              role="group"
              aria-label="Execution mode"
              className={`inline-flex h-7 items-center rounded-lg p-0.5 text-[11px] font-medium ${
                dark
                  ? "border border-white/[0.07] bg-[#0B0C0F]"
                  : "border border-slate-200/80 bg-slate-100"
              }`}
            >
              {(
                [
                  ["build", "Agent"],
                  ["plan", "Plan"],
                ] as const
              ).map(([m, label]) => {
                const active = execMode === m;
                return (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onChangeExecMode(m)}
                    className={`h-6 rounded-md px-2 cursor-pointer transition-colors whitespace-nowrap ${
                      active
                        ? dark
                          ? "bg-[#1D2230] text-[#F4F6FA]"
                          : "bg-white text-slate-900"
                        : `${muted} hover:text-current`
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            {/* Mic Button (appends voice notes to multi-VN queue) */}
            <button
              type="button"
              onClick={toggleVoice}
              aria-label={
                isRecording
                  ? "Stop voice recording"
                  : audioClips.length > 0
                    ? "Record another voice note"
                    : "Record voice note"
              }
              title={
                isRecording
                  ? "Pause & edit voice note"
                  : audioClips.length > 0
                    ? "Record another voice note"
                    : "Record voice note"
              }
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg cursor-pointer transition-colors ${
                isRecording
                  ? "bg-rose-500/18 text-rose-400"
                  : audioClips.length > 0
                    ? dark
                      ? "bg-sky-500/15 text-sky-300 hover:bg-sky-500/22"
                      : "bg-sky-100 text-sky-700 hover:bg-sky-200/70"
                    : iconBtn
              }`}
            >
              {isRecording ? (
                <MicOff className="h-4 w-4" />
              ) : (
                <Mic className="h-4 w-4" />
              )}
            </button>

            {/* Gyra Signature Matte Send / Stop Button */}
            {isRunning && onStop ? (
              <button
                type="button"
                onClick={onStop}
                aria-label="Stop agent run"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-600/20 text-rose-400 hover:bg-rose-600/30 cursor-pointer transition-colors active:scale-95"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSend()}
                disabled={!canSend || submittingQueue || Boolean(transcribingClipId)}
                aria-label="Send prompt"
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg cursor-pointer transition-colors active:scale-95 ${sendBtn}`}
              >
                <ArrowUp className="h-4 w-4" strokeWidth={2.2} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
