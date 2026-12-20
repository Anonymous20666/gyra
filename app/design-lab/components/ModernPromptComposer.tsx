"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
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
  Film,
  FolderGit2,
  FolderKanban,
  FolderLock,
  GitPullRequest,
  Globe,
  HelpCircle,
  Image as ImageIcon,
  Loader2,
  Mic,
  MicOff,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Scissors,
  Slash,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { BrandLogo, FileTypeIcon } from "./BrandFileIcons";
import { extractChatMediaAttachments } from "./ChatMediaAttachmentStrip";
import {
  MediaAnnotatorModal,
  type MediaAnnotatorSaveResult,
  type MediaAnnotatorTarget,
} from "./MediaAnnotatorModal";
import { QuestionSuggestionDock } from "./QuestionSuggestionDock";
import { VoiceNoteComposerBar } from "./VoiceNoteComposerBar";
import {
  computeSessionTokenUsage,
  formatReasoningEffortLabel,
  getProviderEffortLevels,
  isTerminalMcpConnected,
  type ActiveQuestionFlow,
  type AgentRun,
  type ConnectorItem,
  type ExecutionMode,
  type ModelEndpoint,
  type PrototypeProject,
  type QueuedPromptItem,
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
  type QueuedVideoAttachment,
  type ResolvedAudioTranscript,
} from "../data/composerAttachments";
import {
  clearComposerDraftIdb,
  loadComposerDraftIdb,
  loadComposerTextSync,
  saveComposerDraftIdb,
  saveComposerTextSync,
} from "../data/composerDraftStore";
import { getWorkspaceUserAuthToken } from "../data/liveWorkspaceAdapter";
import { fetchLinkPreviewClient } from "./SmartLinkifiedText";
import {
  formatCompactUrlDisplay,
  sanitizeLinkHref,
  stripTrailingUrlPunctuation,
} from "@/app/lib/coding/messageFormatting";

interface QueuedLinkPreview {
  id: string;
  url: string;
  title: string;
  domain: string;
  description?: string;
  image?: string;
  siteName?: string;
  loading: boolean;
  customTitle?: boolean;
}

interface ComposerTag {
  id: string;
  kind: "file" | "slash" | "context";
  label: string;
  detail: string;
}

const SLASH_ACTIONS: ComposerTag[] = [
  { id: "sl-test", kind: "slash", label: "/test", detail: "Run diagnostics & tests with auto-repair" },
  { id: "sl-review", kind: "slash", label: "/review", detail: "Read-only senior code review for bugs & regressions" },
  { id: "sl-audit", kind: "slash", label: "/audit", detail: "Security, secret-hygiene & architecture audit" },
  { id: "sl-explain", kind: "slash", label: "/explain", detail: "Explain files or architecture in plain English" },
  { id: "sl-plan", kind: "slash", label: "/plan", detail: "Draft editable step-by-step plan before editing" },
  { id: "sl-diff", kind: "slash", label: "/diff", detail: "Inspect current Git diff & summarize changes" },
  { id: "sl-deploy", kind: "slash", label: "/deploy", detail: "Verify build & deploy or export Dockerfile" },
  { id: "sl-qa", kind: "slash", label: "/qa", detail: "Verify live preview in Cloud Browser & fix defects" },
  { id: "sl-ask", kind: "slash", label: "/ask", detail: "Clarify requirements with interactive Q&A choices" },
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

async function extractVideoMetadata(file: Blob): Promise<{
  durationSec: number | null;
  width: number | null;
  height: number | null;
  posterDataUrl: string | null;
}> {
  if (typeof document === "undefined") {
    return { durationSec: null, width: null, height: null, posterDataUrl: null };
  }
  const url = URL.createObjectURL(file);
  return new Promise((resolve) => {
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    let settled = false;

    const finish = (res: {
      durationSec: number | null;
      width: number | null;
      height: number | null;
      posterDataUrl: string | null;
    }) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.pause();
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
      resolve(res);
    };

    const timer = window.setTimeout(() => {
      finish({ durationSec: null, width: null, height: null, posterDataUrl: null });
    }, 2500);

    video.onloadedmetadata = () => {
      const durationSec =
        Number.isFinite(video.duration) && video.duration > 0
          ? Math.round(video.duration * 10) / 10
          : null;
      const width = video.videoWidth > 0 ? video.videoWidth : null;
      const height = video.videoHeight > 0 ? video.videoHeight : null;

      try {
        video.currentTime = durationSec && durationSec > 0.3 ? 0.15 : 0;
      } catch {
        finish({ durationSec, width, height, posterDataUrl: null });
      }
    };

    video.onseeked = () => {
      const durationSec =
        Number.isFinite(video.duration) && video.duration > 0
          ? Math.round(video.duration * 10) / 10
          : null;
      const width = video.videoWidth > 0 ? video.videoWidth : null;
      const height = video.videoHeight > 0 ? video.videoHeight : null;
      let posterDataUrl: string | null = null;
      try {
        if (video.videoWidth > 0 && video.videoHeight > 0) {
          const maxW = 240;
          const ratio = Math.min(1, maxW / video.videoWidth);
          const cw = Math.max(1, Math.round(video.videoWidth * ratio));
          const ch = Math.max(1, Math.round(video.videoHeight * ratio));
          const canvas = document.createElement("canvas");
          canvas.width = cw;
          canvas.height = ch;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.drawImage(video, 0, 0, cw, ch);
            posterDataUrl = canvas.toDataURL("image/jpeg", 0.72);
          }
        }
      } catch {
        posterDataUrl = null;
      }
      finish({ durationSec, width, height, posterDataUrl });
    };

    video.onerror = () => {
      finish({ durationSec: null, width: null, height: null, posterDataUrl: null });
    };

    video.src = url;
  });
}

export function ModernPromptComposer({
  dark,
  variant,
  draftKey,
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
  onUpdateModelEffort,
  onRemoveModel,
  onOpenModelManager,
  runs = [],
  questionFlow,
  onUpdateQuestionFlow,
  onSubmitQuestionFlow,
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
  queuedPrompts = [],
  onEditQueuedPrompt,
  onDeleteQueuedPrompt,
  onSteerQueuedPrompt,
  onRevertSteeringToPrompt,
  hero = false,
  onOpenPalette,
  ariaLabel = "Prompt Vinsin",
  onNotify,
  externalInsert,
}: {
  dark: boolean;
  variant: "atelier" | "forge" | "conductor";
  draftKey?: string;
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
  onUpdateModelEffort?: (id: string, effort: string) => void;
  onRemoveModel?: (id: string) => void;
  onOpenModelManager: () => void;
  runs?: AgentRun[];
  questionFlow?: ActiveQuestionFlow | null;
  onUpdateQuestionFlow?: (nextFlow: ActiveQuestionFlow) => void;
  onSubmitQuestionFlow?: (finalFlow: ActiveQuestionFlow) => void;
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
  queuedPrompts?: QueuedPromptItem[];
  onEditQueuedPrompt?: (id: string) => void;
  onDeleteQueuedPrompt?: (id: string) => void;
  onSteerQueuedPrompt?: (id: string) => void;
  onRevertSteeringToPrompt?: (id: string) => void;
  hero?: boolean;
  onOpenPalette?: () => void;
  ariaLabel?: string;
  onNotify?: (msg: string) => void;
  externalInsert?: { text: string; nonce: number; replace?: boolean } | null;
}) {
  const resolvedDraftKey = (draftKey || activeProject?.slug || "default").trim();
  const [draft, setDraft] = useState("");
  useEffect(() => {
    if (!externalInsert || !externalInsert.text) return;
    setDraft((prev) => {
      if (externalInsert.replace) return externalInsert.text;
      return prev ? `${prev.trimEnd()}\n${externalInsert.text}` : externalInsert.text;
    });
    window.setTimeout(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    }, 30);
  }, [externalInsert]);
  const [tags, setTags] = useState<ComposerTag[]>([]);
  const [queuedImages, setQueuedImages] = useState<QueuedImageAttachment[]>([]);
  const [queuedVideos, setQueuedVideos] = useState<QueuedVideoAttachment[]>([]);
  const [queuedFiles, setQueuedFiles] = useState<QueuedTextFileAttachment[]>([]);
  const [queuedLinks, setQueuedLinks] = useState<QueuedLinkPreview[]>([]);
  const [editingLinkId, setEditingLinkId] = useState<string | null>(null);
  const [editLinkTitle, setEditLinkTitle] = useState("");
  const [editLinkUrl, setEditLinkUrl] = useState("");
  const [audioClips, setAudioClips] = useState<QueuedAudioClip[]>([]);
  const [activeAudioId, setActiveAudioId] = useState<string | null>(null);
  const [previewVideoId, setPreviewVideoId] = useState<string | null>(null);
  const [activeMediaEditor, setActiveMediaEditor] = useState<MediaAnnotatorTarget | null>(null);
  const [queueCollapsed, setQueueCollapsed] = useState(false);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  const hydratedDraftKeyRef = useRef<string | null>(null);
  const draftPersistTimerRef = useRef<number | null>(null);
  const videoXhrMapRef = useRef<Map<string, XMLHttpRequest>>(new Map());
  const latestStateRef = useRef({
    draft: "",
    tags: [] as ComposerTag[],
    files: [] as QueuedTextFileAttachment[],
    images: [] as QueuedImageAttachment[],
    videos: [] as QueuedVideoAttachment[],
    links: [] as QueuedLinkPreview[],
    audioClips: [] as QueuedAudioClip[],
    activeAudioId: null as string | null,
    isRecording: false,
    resolvedDraftKey,
  });

  const [picker, setPicker] = useState<"mention" | "slash" | null>(null);
  const [pickerFilter, setPickerFilter] = useState("");
  const [pickerIdx, setPickerIdx] = useState(0);
  const [addOpen, setAddOpen] = useState(false);
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [confirmRemoveModelId, setConfirmRemoveModelId] = useState<string | null>(null);
  const [tokenOpen, setTokenOpen] = useState(false);

  const [isRecording, setIsRecording] = useState(false);
  const [resumingClipId, setResumingClipId] = useState<string | null>(null);
  const [voiceElapsedSec, setVoiceElapsedSec] = useState(0);
  const [voiceLiveLevels, setVoiceLiveLevels] = useState<number[]>([]);
  const [transcribingClipId, setTranscribingClipId] = useState<string | null>(null);
  const [submittingQueue, setSubmittingQueue] = useState(false);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const modelMenuRef = useRef<HTMLDivElement | null>(null);
  const modeMenuRef = useRef<HTMLDivElement | null>(null);
  const fileUploadRef = useRef<HTMLInputElement | null>(null);
  const photoUploadRef = useRef<HTMLInputElement | null>(null);
  const videoUploadRef = useRef<HTMLInputElement | null>(null);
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

  const syncTextareaHeight = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    const minH = hero ? 48 : 34;
    const vhCap =
      typeof window !== "undefined" && window.innerHeight > 0
        ? Math.max(168, Math.round(window.innerHeight * 0.3))
        : 240;
    const maxH = Math.min(hero ? 260 : 230, vhCap);
    el.style.height = "auto";
    const measured = el.scrollHeight;
    const nextH = Math.min(maxH, Math.max(minH, measured));
    el.style.height = `${nextH}px`;
    el.style.overflowY = measured > maxH + 2 ? "auto" : "hidden";
  }, [hero]);

  useLayoutEffect(() => {
    syncTextareaHeight();
  }, [draft, syncTextareaHeight]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onResize = () => syncTextareaHeight();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [syncTextareaHeight]);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      if (!modelMenuRef.current || !modelMenuRef.current.contains(target)) {
        setModelOpen(false);
        setTokenOpen(false);
        setConfirmRemoveModelId(null);
      }

      if (!modeMenuRef.current || !modeMenuRef.current.contains(target)) {
        setModeMenuOpen(false);
      }

      if (!target.closest?.('[data-composer-add-menu="true"]')) {
        setAddOpen(false);
      }

      if (rootRef.current && !rootRef.current.contains(target)) {
        setProjectPickerOpen(false);
        setPicker(null);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setAddOpen(false);
        setProjectPickerOpen(false);
        setModelOpen(false);
        setModeMenuOpen(false);
        setTokenOpen(false);
        setConfirmRemoveModelId(null);
        setPicker(null);
      }
    };

    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  useEffect(() => {
    const urls = imageUrlsRef.current;
    const xhrs = videoXhrMapRef.current;
    return () => {
      for (const xhr of xhrs.values()) {
        try {
          xhr.abort();
        } catch {
          // ignore
        }
      }
      xhrs.clear();
      for (const url of urls) {
        URL.revokeObjectURL(url);
      }
      urls.clear();
    };
  }, []);

  // Keep latest state snapshot accessible to pagehide/beforeunload handlers
  useEffect(() => {
    latestStateRef.current = {
      draft,
      tags,
      files: queuedFiles,
      images: queuedImages,
      videos: queuedVideos,
      links: queuedLinks,
      audioClips,
      activeAudioId,
      isRecording,
      resolvedDraftKey,
    };
  }, [draft, tags, queuedFiles, queuedImages, queuedVideos, queuedLinks, audioClips, activeAudioId, isRecording, resolvedDraftKey]);

  // Automatically resume any video upload that failed during a network drop once back online
  useEffect(() => {
    const handleOnline = () => {
      const snap = latestStateRef.current;
      for (const vid of snap.videos) {
        if (!vid.uploadedWorkspacePath && vid.uploadStatus === "error" && vid.blob) {
          uploadVideoToWorkspace(vid.id, vid.blob, vid.name, activeProject.slug);
        }
      }
    };
    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProject.slug]);

  const uploadVideoToWorkspace = (
    videoId: string,
    fileBlob: Blob,
    fileName: string,
    projectSlug: string,
  ) => {
    const prevXhr = videoXhrMapRef.current.get(videoId);
    if (prevXhr) {
      try {
        prevXhr.abort();
      } catch {
        // ignore
      }
    }

    setQueuedVideos((prev) =>
      prev.map((v) =>
        v.id === videoId
          ? { ...v, uploadStatus: "uploading", uploadProgress: 2, uploadError: undefined }
          : v,
      ),
    );

    const form = new FormData();
    form.append("file", fileBlob, fileName);
    form.append("project", projectSlug);

    const xhr = new XMLHttpRequest();
    videoXhrMapRef.current.set(videoId, xhr);
    xhr.open("POST", "/api/coding/live/upload", true);
    xhr.setRequestHeader("x-gyra-client", "gyra-forge");
    const token = getWorkspaceUserAuthToken();
    if (token) {
      xhr.setRequestHeader("Authorization", `Bearer ${token}`);
      xhr.setRequestHeader("x-gyra-user-token", token);
    }

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        const pct = Math.max(2, Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
        setQueuedVideos((prev) =>
          prev.map((v) =>
            v.id === videoId && v.uploadStatus === "uploading"
              ? { ...v, uploadProgress: pct }
              : v,
          ),
        );
      }
    };

    xhr.onload = () => {
      videoXhrMapRef.current.delete(videoId);
      try {
        const parsed = JSON.parse(xhr.responseText || "{}") as {
          ok?: boolean;
          path?: string;
          error?: string;
        };
        if (xhr.status >= 200 && xhr.status < 300 && parsed.ok && parsed.path) {
          setQueuedVideos((prev) =>
            prev.map((v) =>
              v.id === videoId
                ? {
                    ...v,
                    uploadStatus: "ready",
                    uploadProgress: 100,
                    uploadedWorkspacePath: parsed.path,
                    uploadError: undefined,
                  }
                : v,
            ),
          );
          return;
        }
        const errMsg = parsed.error || `Upload failed (HTTP ${xhr.status})`;
        setQueuedVideos((prev) =>
          prev.map((v) =>
            v.id === videoId
              ? { ...v, uploadStatus: "error", uploadError: errMsg }
              : v,
          ),
        );
      } catch {
        setQueuedVideos((prev) =>
          prev.map((v) =>
            v.id === videoId
              ? { ...v, uploadStatus: "error", uploadError: `Upload failed (HTTP ${xhr.status})` }
              : v,
          ),
        );
      }
    };

    xhr.onerror = () => {
      videoXhrMapRef.current.delete(videoId);
      setQueuedVideos((prev) =>
        prev.map((v) =>
          v.id === videoId
            ? { ...v, uploadStatus: "error", uploadError: "Network error — click retry" }
            : v,
        ),
      );
    };

    xhr.send(form);
  };

  // Hydrate persisted text, tags, files, images, videos, and voice notes (VN) whenever draftKey changes
  useEffect(() => {
    let cancelled = false;
    hydratedDraftKeyRef.current = null;

    // 1. Instant 0ms restore of typed text & tags from localStorage mirror
    const syncSaved = loadComposerTextSync(resolvedDraftKey);
    if (syncSaved) {
      setDraft(syncSaved.draft);
      setTags(syncSaved.tags);
    } else {
      setDraft("");
      setTags([]);
    }
    setQueuedFiles([]);
    setQueuedImages([]);
    setQueuedVideos([]);
    setQueuedLinks([]);
    setAudioClips([]);
    setActiveAudioId(null);

    // 2. Full binary restoration (VNs, images, videos, files) from IndexedDB
    void (async () => {
      const saved = await loadComposerDraftIdb(resolvedDraftKey);
      if (cancelled) return;
      if (saved) {
        if (!syncSaved || saved.updatedAt >= Date.now() - 86_400_000) {
          if (saved.draft && (!syncSaved || !syncSaved.draft)) {
            setDraft(saved.draft);
          }
          if (saved.tags.length > 0 && (!syncSaved || syncSaved.tags.length === 0)) {
            setTags(saved.tags);
          }
        }
        setQueuedFiles(saved.files ?? []);
        setQueuedLinks(
          (saved.links ?? []).map((l) => ({
            ...l,
            loading: false,
          })),
        );

        const restoredImages: QueuedImageAttachment[] = (saved.images ?? []).map((img) => {
          const previewUrl = URL.createObjectURL(img.blob);
          imageUrlsRef.current.add(previewUrl);
          return {
            id: img.id,
            name: img.name,
            sizeBytes: img.sizeBytes,
            mimeType: img.mimeType,
            previewUrl,
            blob: img.blob,
          };
        });
        setQueuedImages(restoredImages);

        const restoredVideos: QueuedVideoAttachment[] = (saved.videos ?? []).map((vid) => {
          const previewUrl = URL.createObjectURL(vid.blob);
          imageUrlsRef.current.add(previewUrl);
          const alreadyUploaded = Boolean(vid.uploadedWorkspacePath);
          return {
            id: vid.id,
            name: vid.name,
            sizeBytes: vid.sizeBytes,
            mimeType: vid.mimeType,
            previewUrl,
            posterDataUrl: vid.posterDataUrl ?? null,
            durationSec: vid.durationSec ?? null,
            width: vid.width ?? null,
            height: vid.height ?? null,
            uploadStatus: alreadyUploaded ? "ready" : "uploading",
            uploadProgress: alreadyUploaded ? 100 : 0,
            uploadedWorkspacePath: vid.uploadedWorkspacePath,
            blob: vid.blob,
          };
        });
        setQueuedVideos(restoredVideos);

        const restoredClips: QueuedAudioClip[] = [];
        for (const clip of saved.audioClips ?? []) {
          if (clip.blob) {
            const decoded = await decodeAudioBlobToPeaks(clip.blob, clip.durationSec, clip.peaks);
            if (cancelled) return;
            restoredClips.push({
              id: clip.id,
              label: clip.label,
              source: clip.source,
              audioBuffer: decoded.audioBuffer,
              blob: clip.blob,
              peaks: clip.peaks.length > 0 ? clip.peaks : decoded.peaks,
              durationSec: clip.durationSec || decoded.durationSec,
              trimStartSec: Math.min(clip.trimStartSec, Math.max(0, (clip.durationSec || decoded.durationSec) - 0.1)),
              trimEndSec: Math.min(clip.trimEndSec, clip.durationSec || decoded.durationSec),
              liveTranscript: clip.liveTranscript ?? "",
            });
          } else {
            restoredClips.push({
              id: clip.id,
              label: clip.label,
              source: clip.source,
              audioBuffer: null,
              blob: null,
              peaks: clip.peaks,
              durationSec: clip.durationSec,
              trimStartSec: clip.trimStartSec,
              trimEndSec: clip.trimEndSec,
              liveTranscript: clip.liveTranscript ?? "",
            });
          }
        }
        if (cancelled) return;
        setAudioClips(restoredClips);
        setActiveAudioId(
          saved.activeAudioId && restoredClips.some((c) => c.id === saved.activeAudioId)
            ? saved.activeAudioId
            : restoredClips[0]?.id ?? null,
        );

        // Auto-resume any video upload that was interrupted by a page reload
        for (const vid of restoredVideos) {
          if (!vid.uploadedWorkspacePath && vid.blob) {
            uploadVideoToWorkspace(vid.id, vid.blob, vid.name, activeProject.slug);
          }
        }
      }
      hydratedDraftKeyRef.current = resolvedDraftKey;
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedDraftKey]);

  // Persist typed text & tags synchronously on every edit, and full binary snapshot to IndexedDB
  useEffect(() => {
    if (hydratedDraftKeyRef.current !== resolvedDraftKey) return;
    saveComposerTextSync(resolvedDraftKey, draft, tags);

    if (draftPersistTimerRef.current !== null) {
      window.clearTimeout(draftPersistTimerRef.current);
    }
    draftPersistTimerRef.current = window.setTimeout(() => {
      void saveComposerDraftIdb({
        key: resolvedDraftKey,
        updatedAt: Date.now(),
        draft,
        tags,
        files: queuedFiles,
        images: queuedImages
          .filter((img): img is QueuedImageAttachment & { blob: Blob } => Boolean(img.blob))
          .map((img) => ({
            id: img.id,
            name: img.name,
            sizeBytes: img.sizeBytes,
            mimeType: img.mimeType,
            blob: img.blob,
          })),
        videos: queuedVideos
          .filter((vid): vid is QueuedVideoAttachment & { blob: Blob } => Boolean(vid.blob))
          .map((vid) => ({
            id: vid.id,
            name: vid.name,
            sizeBytes: vid.sizeBytes,
            mimeType: vid.mimeType,
            durationSec: vid.durationSec,
            width: vid.width,
            height: vid.height,
            posterDataUrl: vid.posterDataUrl,
            uploadedWorkspacePath: vid.uploadedWorkspacePath,
            uploadStatus: vid.uploadStatus,
            uploadProgress: vid.uploadProgress,
            blob: vid.blob,
          })),
        audioClips: audioClips.map((c) => ({
          id: c.id,
          label: c.label,
          source: c.source,
          blob: c.blob,
          peaks: c.peaks,
          durationSec: c.durationSec,
          trimStartSec: c.trimStartSec,
          trimEndSec: c.trimEndSec,
          liveTranscript: c.liveTranscript,
        })),
        activeAudioId,
        links: queuedLinks.map((l) => ({
          id: l.id,
          url: l.url,
          title: l.title,
          domain: l.domain,
          description: l.description,
          image: l.image,
          siteName: l.siteName,
          customTitle: l.customTitle,
        })),
      });
    }, queuedImages.length > 0 || queuedVideos.length > 0 || queuedFiles.length > 0 || audioClips.length > 0 || queuedLinks.length > 0 ? 0 : 120);

    return () => {
      if (draftPersistTimerRef.current !== null) {
        window.clearTimeout(draftPersistTimerRef.current);
      }
    };
  }, [
    resolvedDraftKey,
    draft,
    tags,
    queuedFiles,
    queuedImages,
    queuedVideos,
    queuedLinks,
    audioClips,
    activeAudioId,
  ]);

  // Emergency flush on reload / tab close (including capturing any active in-progress voice recording!)
  useEffect(() => {
    const flushNow = () => {
      const snap = latestStateRef.current;
      if (hydratedDraftKeyRef.current !== snap.resolvedDraftKey) return;
      saveComposerTextSync(snap.resolvedDraftKey, snap.draft, snap.tags);

      const clipsToSave = snap.audioClips.map((c) => ({
        id: c.id,
        label: c.label,
        source: c.source,
        blob: c.blob,
        peaks: c.peaks,
        durationSec: c.durationSec,
        trimStartSec: c.trimStartSec,
        trimEndSec: c.trimEndSec,
        liveTranscript: c.liveTranscript,
      }));

      if (snap.isRecording && recordChunksRef.current.length > 0) {
        const inProgressBlob = new Blob(recordChunksRef.current, {
          type: mediaRecorderRef.current?.mimeType || "audio/webm",
        });
        const approxDur = Math.max(0.5, Math.round((recordRawLevelsRef.current.length * 0.075) * 10) / 10);
        clipsToSave.push({
          id: `vn-recovered-${Date.now()}`,
          label: nextVoiceNoteLabel(clipsToSave),
          source: "recorded",
          blob: inProgressBlob,
          peaks: normalizeWaveformPeaks(recordRawLevelsRef.current, 52),
          durationSec: approxDur,
          trimStartSec: 0,
          trimEndSec: approxDur,
          liveTranscript: liveSpeechTextRef.current.trim(),
        });
      }

      void saveComposerDraftIdb({
        key: snap.resolvedDraftKey,
        updatedAt: Date.now(),
        draft: snap.draft,
        tags: snap.tags,
        files: snap.files,
        images: snap.images
          .filter((img): img is QueuedImageAttachment & { blob: Blob } => Boolean(img.blob))
          .map((img) => ({
            id: img.id,
            name: img.name,
            sizeBytes: img.sizeBytes,
            mimeType: img.mimeType,
            blob: img.blob,
          })),
        videos: snap.videos
          .filter((vid): vid is QueuedVideoAttachment & { blob: Blob } => Boolean(vid.blob))
          .map((vid) => ({
            id: vid.id,
            name: vid.name,
            sizeBytes: vid.sizeBytes,
            mimeType: vid.mimeType,
            durationSec: vid.durationSec,
            width: vid.width,
            height: vid.height,
            posterDataUrl: vid.posterDataUrl,
            uploadedWorkspacePath: vid.uploadedWorkspacePath,
            uploadStatus: vid.uploadStatus,
            uploadProgress: vid.uploadProgress,
            blob: vid.blob,
          })),
        audioClips: clipsToSave,
        activeAudioId: snap.activeAudioId ?? clipsToSave[clipsToSave.length - 1]?.id ?? null,
        links: snap.links.map((l) => ({
          id: l.id,
          url: l.url,
          title: l.title,
          domain: l.domain,
          description: l.description,
          image: l.image,
          siteName: l.siteName,
          customTitle: l.customTitle,
        })),
      });
    };

    const onVisChange = () => {
      if (document.visibilityState === "hidden") flushNow();
    };

    window.addEventListener("pagehide", flushNow);
    window.addEventListener("beforeunload", flushNow);
    document.addEventListener("visibilitychange", onVisChange);
    return () => {
      window.removeEventListener("pagehide", flushNow);
      window.removeEventListener("beforeunload", flushNow);
      document.removeEventListener("visibilitychange", onVisChange);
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
    forcedCategory?: "image" | "video" | "audio" | "text",
  ) => {
    if (!fileList || fileList.length === 0) return;
    const incoming = Array.from(fileList);
    const addedImages: QueuedImageAttachment[] = [];
    const addedVideos: Array<{ item: QueuedVideoAttachment; file: File }> = [];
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
          blob: file,
        });
      } else if (kind === "video") {
        const vidId = nextAttachmentId("vid");
        const previewUrl = URL.createObjectURL(file);
        imageUrlsRef.current.add(previewUrl);
        const meta = await extractVideoMetadata(file);
        addedVideos.push({
          file,
          item: {
            id: vidId,
            name: file.name,
            sizeBytes: file.size,
            mimeType: file.type || "video/mp4",
            previewUrl,
            posterDataUrl: meta.posterDataUrl,
            durationSec: meta.durationSec,
            width: meta.width,
            height: meta.height,
            uploadStatus: "uploading",
            uploadProgress: 2,
            blob: file,
          },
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
    if (addedVideos.length > 0) {
      setQueuedVideos((prev) => [...prev, ...addedVideos.map((v) => v.item)]);
      for (const { item, file } of addedVideos) {
        uploadVideoToWorkspace(item.id, file, file.name, activeProject.slug);
      }
    }
    if (addedTextFiles.length > 0) {
      setQueuedFiles((prev) => [...prev, ...addedTextFiles]);
    }
    if (addedAudioClips.length > 0) {
      setAudioClips((prev) => [...prev, ...addedAudioClips]);
      setActiveAudioId(addedAudioClips[addedAudioClips.length - 1].id);
    }

    const totalAdded =
      addedImages.length + addedVideos.length + addedTextFiles.length + addedAudioClips.length;
    if (totalAdded > 0) {
      onNotify?.(
        addedVideos.length > 0
          ? `Uploading ${addedVideos.length} video${addedVideos.length > 1 ? "s" : ""} into workspace…`
          : `Staged ${totalAdded} item${totalAdded > 1 ? "s" : ""} in prompt — press Send when ready`,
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

  const removeQueuedVideo = (id: string) => {
    const activeXhr = videoXhrMapRef.current.get(id);
    if (activeXhr) {
      try {
        activeXhr.abort();
      } catch {
        // ignore
      }
      videoXhrMapRef.current.delete(id);
    }
    if (previewVideoId === id) setPreviewVideoId(null);
    setQueuedVideos((prev) => {
      const target = prev.find((v) => v.id === id);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
        imageUrlsRef.current.delete(target.previewUrl);
      }
      return prev.filter((v) => v.id !== id);
    });
  };

  const removeQueuedFile = (id: string) => {
    setQueuedFiles((prev) => prev.filter((f) => f.id !== id));
  };

  const stageSmartLinkPreview = (rawUrl: string) => {
    const { cleanUrl } = stripTrailingUrlPunctuation(rawUrl.trim());
    const safe = sanitizeLinkHref(cleanUrl);
    if (!safe || safe.kind !== "external") return;
    const canonical = safe.safeHref;
    const dom = formatCompactUrlDisplay(canonical, 36).domain;
    const linkId = nextAttachmentId("lnk");

    setQueuedLinks((prev) => {
      if (prev.some((l) => l.url === canonical)) return prev;
      return [
        ...prev.slice(-4),
        {
          id: linkId,
          url: canonical,
          title: dom,
          domain: dom,
          loading: true,
        },
      ];
    });

    void fetchLinkPreviewClient(canonical).then((meta) => {
      setQueuedLinks((prev) =>
        prev.map((item) => {
          if (item.id !== linkId) return item;
          if (!meta) return { ...item, loading: false };
          return {
            ...item,
            url: meta.url || item.url,
            title: item.customTitle ? item.title : meta.title || item.title,
            domain: meta.domain || item.domain,
            description: meta.description,
            image: meta.image,
            siteName: meta.siteName,
            loading: false,
          };
        }),
      );
    });
  };

  const startEditLink = (item: QueuedLinkPreview) => {
    setEditingLinkId(item.id);
    setEditLinkTitle(item.title);
    setEditLinkUrl(item.url);
  };

  const saveEditedLink = (id: string) => {
    const nextTitle = editLinkTitle.trim();
    const rawNextUrl = editLinkUrl.trim();
    const safeNext = sanitizeLinkHref(rawNextUrl);
    setQueuedLinks((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const resolvedUrl =
          safeNext && safeNext.kind === "external" ? safeNext.safeHref : item.url;
        const resolvedDomain = formatCompactUrlDisplay(resolvedUrl, 36).domain;
        return {
          ...item,
          url: resolvedUrl,
          domain: resolvedDomain,
          title: nextTitle || resolvedDomain,
          customTitle: true,
          loading: false,
        };
      }),
    );
    setEditingLinkId(null);
  };

  const removeQueuedLink = (id: string) => {
    if (editingLinkId === id) setEditingLinkId(null);
    setQueuedLinks((prev) => prev.filter((l) => l.id !== id));
  };

  const handleRemoveAudioClip = (clipId: string) => {
    setAudioClips((prev) => {
      const res = removeAudioClipAndSelectNext(prev, clipId, activeAudioId);
      setActiveAudioId(res.nextActiveId);
      return res.clips;
    });
  };

  const uploadImageBlobToWorkspace = async (
    blob: Blob,
    fileName: string,
    projectSlug: string,
  ): Promise<string | undefined> => {
    try {
      const form = new FormData();
      form.append("project", projectSlug);
      form.append("file", blob, fileName);
      const token = getWorkspaceUserAuthToken();
      const headers: Record<string, string> = { "x-gyra-client": "1" };
      if (token) headers["Authorization"] = `Bearer ${token}`;
      const res = await fetch("/api/coding/live/upload", {
        method: "POST",
        headers,
        body: form,
      });
      if (!res.ok) return undefined;
      const data = (await res.json()) as { ok?: boolean; path?: string };
      return data.ok && data.path ? data.path : undefined;
    } catch {
      return undefined;
    }
  };

  const handleSaveMediaEditor = (result: MediaAnnotatorSaveResult) => {
    const editingTarget = activeMediaEditor;
    setActiveMediaEditor(null);
    if (!editingTarget) return;

    if (result.kind === "image" && result.blob) {
      imageUrlsRef.current.add(result.previewUrl);
      const noteParts: string[] = [];
      if (result.cropped) noteParts.push("cropped");
      if (result.annotationCount > 0) {
        noteParts.push(
          `annotated with ${result.annotationCount} visual callout${result.annotationCount === 1 ? "" : "s"}`,
        );
      }
      const annotatedNote = noteParts.length > 0 ? noteParts.join(" & ") : undefined;
      setQueuedImages((prev) =>
        prev.map((img) => {
          if (img.id !== editingTarget.id) return img;
          if (img.previewUrl && img.previewUrl.startsWith("blob:")) {
            URL.revokeObjectURL(img.previewUrl);
            imageUrlsRef.current.delete(img.previewUrl);
          }
          return {
            ...img,
            name: result.name,
            sizeBytes: result.sizeBytes,
            mimeType: result.mimeType,
            previewUrl: result.previewUrl,
            blob: result.blob,
            uploadedWorkspacePath: undefined,
            annotatedNote,
          };
        }),
      );
      onNotify?.(
        annotatedNote
          ? `Updated ${result.name} (${annotatedNote})`
          : `Saved edited image ${result.name}`,
      );
      return;
    }

    if (result.kind === "video") {
      setQueuedVideos((prev) =>
        prev.map((vid) => {
          if (vid.id !== editingTarget.id) return vid;
          return {
            ...vid,
            name: result.name,
            sizeBytes: result.sizeBytes || vid.sizeBytes,
            mimeType: result.mimeType || vid.mimeType,
            previewUrl: result.previewUrl,
            durationSec: result.durationSec ?? vid.durationSec,
            posterDataUrl: result.posterDataUrl ?? vid.posterDataUrl,
            uploadedWorkspacePath: result.uploadedWorkspacePath ?? vid.uploadedWorkspacePath,
            uploadStatus: "ready",
            uploadProgress: 100,
            uploadError: undefined,
          };
        }),
      );

      if (result.annotatedFrameImage) {
        imageUrlsRef.current.add(result.annotatedFrameImage.previewUrl);
        setQueuedImages((prev) => [
          ...prev,
          {
            id: nextAttachmentId("img"),
            name: result.annotatedFrameImage!.name,
            sizeBytes: result.annotatedFrameImage!.sizeBytes,
            mimeType: result.annotatedFrameImage!.mimeType,
            previewUrl: result.annotatedFrameImage!.previewUrl,
            blob: result.annotatedFrameImage!.blob,
            annotatedNote: `annotated video keyframe (${result.annotationCount} callout${result.annotationCount === 1 ? "" : "s"})`,
          },
        ]);
      }

      onNotify?.(
        result.trimmedRange
          ? `Saved cut video ${result.name}`
          : `Saved annotated video ${result.name}`,
      );
    }
  };

  const handleSend = async () => {
    if (isRecording) {
      stopVoiceRecording(false);
      return;
    }

    const clean = draft.trim();
    const hasUploadingVideo = queuedVideos.some((v) => v.uploadStatus === "uploading");
    if (hasUploadingVideo) {
      onNotify?.("Wait for video upload to finish before sending");
      return;
    }

    const hasAnything =
      Boolean(clean) ||
      tags.length > 0 ||
      queuedImages.length > 0 ||
      queuedVideos.length > 0 ||
      queuedFiles.length > 0 ||
      queuedLinks.length > 0 ||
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

      let draftWithSmartLinks = clean;
      const unreferencedSmartLinks: string[] = [];
      for (const lnk of queuedLinks) {
        const safeTitle = lnk.title.replace(/[\[\]\r\n]/g, "").trim() || lnk.domain;
        const mdLink = `[${safeTitle}](${lnk.url})`;
        if (draftWithSmartLinks.includes(lnk.url)) {
          draftWithSmartLinks = draftWithSmartLinks.split(lnk.url).join(mdLink);
        } else {
          unreferencedSmartLinks.push(mdLink);
        }
      }
      if (unreferencedSmartLinks.length > 0) {
        draftWithSmartLinks = draftWithSmartLinks
          ? `${draftWithSmartLinks}\n${unreferencedSmartLinks.join("  ")}`
          : unreferencedSmartLinks.join("  ");
      }

      let uploadedImages = queuedImages;
      if (queuedImages.length > 0) {
        uploadedImages = await Promise.all(
          queuedImages.map(async (img) => {
            if (img.uploadedWorkspacePath || !img.blob) return img;
            const savedPath = await uploadImageBlobToWorkspace(
              img.blob,
              img.name,
              activeProject.slug,
            );
            return savedPath ? { ...img, uploadedWorkspacePath: savedPath } : img;
          }),
        );
      }

      const finalPrompt = buildMultiAttachmentPromptBundle({
        draftText: draftWithSmartLinks,
        tagLabels: tags.map((t) => t.label),
        uploadedFilePaths: uploadedPaths,
        images: uploadedImages,
        videos: queuedVideos,
        audioResults,
      });

      if (!finalPrompt) return;

      onSubmit(finalPrompt, execMode);

      for (const img of queuedImages) {
        URL.revokeObjectURL(img.previewUrl);
        imageUrlsRef.current.delete(img.previewUrl);
      }
      for (const vid of queuedVideos) {
        URL.revokeObjectURL(vid.previewUrl);
        imageUrlsRef.current.delete(vid.previewUrl);
      }
      setDraft("");
      setTags([]);
      setQueuedImages([]);
      setQueuedVideos([]);
      setQueuedFiles([]);
      setQueuedLinks([]);
      setEditingLinkId(null);
      setAudioClips([]);
      setActiveAudioId(null);
      setPreviewVideoId(null);
      setPicker(null);
      void clearComposerDraftIdb(resolvedDraftKey);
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

  // Seamless dash-canvas matte prompt box with quiet hairline (matches Antigravity)
  const frameClass = dark
    ? isDraggingFiles
      ? "rounded-[14px] border border-white/[0.22] bg-[#121318]"
      : "rounded-[14px] border border-white/[0.07] bg-[#0F1014] focus-within:border-white/[0.14]"
    : isDraggingFiles
      ? "rounded-[14px] border border-zinc-400 bg-[#F8F6F1]"
      : "rounded-[14px] border border-[#DDD9D0] bg-[#FAF8F4] focus-within:border-zinc-400";

  // Mature opaque matte charcoal-graphite surfaces (zero glass, zero flashy neon accents)
  const popoverBg = dark
    ? "border-white/[0.11] bg-[#15161A] text-[#E6E7EC] shadow-[0_14px_32px_rgba(0,0,0,0.72)]"
    : "border-[#D6D2C9] bg-[#F7F5F0] text-[#17181C] shadow-[0_12px_28px_rgba(15,23,42,0.12)]";

  const tileBg = dark
    ? "bg-[#1B1C21] border-white/[0.08] hover:bg-[#22242A] text-[#E6E7EC]"
    : "bg-[#EFECE6] border-[#DDD8CE] hover:bg-[#E7E3DA] text-[#17181C]";

  const muted = dark ? "text-[#8B8F9A]" : "text-[#585E6B]";
  const iconBtn = dark
    ? "text-[#9A9FA9] hover:bg-white/[0.06] hover:text-[#ECEEF2]"
    : "text-[#525866] hover:bg-black/[0.05] hover:text-[#111317]";

  const tokenBarColor =
    tokenUsage.severity === "critical"
      ? dark
        ? "#C26B72"
        : "#B54850"
      : tokenUsage.severity === "caution"
        ? dark
          ? "#C29B5C"
          : "#A17635"
        : dark
          ? "#7B8A9C"
          : "#5F6F82";

  const tokenTextClass =
    tokenUsage.severity === "critical"
      ? dark
        ? "text-[#D48A90]"
        : "text-[#A34249]"
      : tokenUsage.severity === "caution"
        ? dark
          ? "text-[#CFB07A]"
          : "text-[#8C652B]"
        : muted;

  const tokenLinearPct = tokenUsage.unlimited
    ? 28
    : Math.max(8, Math.min(100, tokenUsage.percentUsed));

  const sendBtn = dark
    ? "bg-[#E2E4E8] text-[#111215] hover:bg-white disabled:bg-white/[0.06] disabled:text-white/25"
    : "bg-[#1C1E22] text-[#F5F5F4] hover:bg-[#111215] disabled:bg-black/[0.07] disabled:text-black/30";

  const hasUploadingVideo = queuedVideos.some((v) => v.uploadStatus === "uploading");
  const totalQueued =
    getTotalQueuedAttachmentCount({
      audioCount: audioClips.length,
      imageCount: queuedImages.length,
      videoCount: queuedVideos.length,
      fileCount: queuedFiles.length,
      tagCount: tags.length,
    }) + queuedLinks.length;

  const hasTrayItems =
    tags.length > 0 ||
    queuedImages.length > 0 ||
    queuedVideos.length > 0 ||
    queuedFiles.length > 0 ||
    queuedLinks.length > 0 ||
    audioClips.length > 0 ||
    isRecording;

  const activePreviewVideo = previewVideoId
    ? queuedVideos.find((v) => v.id === previewVideoId) ?? null
    : null;

  const canSend =
    !hasUploadingVideo &&
    (Boolean(draft.trim()) || totalQueued > 0 || isRecording);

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
        ref={videoUploadRef}
        type="file"
        accept="video/*"
        multiple
        data-testid="composer-video-input"
        onChange={(e) => {
          void ingestFilesIntoPromptBox(e.target.files, "video");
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
          data-composer-add-menu="true"
          className={`absolute bottom-[calc(100%+10px)] left-0 z-[70] w-full max-w-[352px] overflow-hidden rounded-2xl border p-3 space-y-2.5 ${popoverBg}`}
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

          {/* 5 Direct Multi-Prompt Attachment Tiles */}
          <div className="grid grid-cols-5 gap-1.5">
            <button
              type="button"
              onClick={() => fileUploadRef.current?.click()}
              className={`flex flex-col items-center justify-center gap-1 rounded-xl border py-2.5 px-1 cursor-pointer transition-colors ${tileBg}`}
            >
              <FileUp className="h-4 w-4" />
              <span className="text-[10.5px] font-medium">Files</span>
            </button>

            <button
              type="button"
              onClick={() => photoUploadRef.current?.click()}
              className={`flex flex-col items-center justify-center gap-1 rounded-xl border py-2.5 px-1 cursor-pointer transition-colors ${tileBg}`}
            >
              <ImageIcon className="h-4 w-4" />
              <span className="text-[10.5px] font-medium">Photos</span>
            </button>

            <button
              type="button"
              onClick={() => videoUploadRef.current?.click()}
              className={`flex flex-col items-center justify-center gap-1 rounded-xl border py-2.5 px-1 cursor-pointer transition-colors ${tileBg}`}
            >
              <Film className="h-4 w-4" />
              <span className="text-[10.5px] font-medium">Video</span>
            </button>

            <button
              type="button"
              onClick={() => audioUploadRef.current?.click()}
              className={`flex flex-col items-center justify-center gap-1 rounded-xl border py-2.5 px-1 cursor-pointer transition-colors ${tileBg}`}
            >
              <FileAudio className="h-4 w-4" />
              <span className="text-[10.5px] font-medium">Audio</span>
            </button>

            <button
              type="button"
              onClick={() => void startVoiceRecording()}
              className={`flex flex-col items-center justify-center gap-1 rounded-xl border py-2.5 px-1 cursor-pointer transition-colors ${tileBg}`}
            >
              <Mic className="h-4 w-4" />
              <span className="text-[10.5px] font-medium">Voice</span>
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
                  webSearchEnabled ? (dark ? "bg-[#6E7F91]" : "bg-[#3A434D]") : dark ? "bg-white/15" : "bg-zinc-300"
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
                  memoryEnabled ? (dark ? "bg-[#6E7F91]" : "bg-[#3A434D]") : dark ? "bg-white/15" : "bg-zinc-300"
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

      {/* Slim Persistent Paginated Q&A Clarification Dock */}
      {!hero && questionFlow && onDismissQuestionFlow && (
        <QuestionSuggestionDock
          flow={questionFlow}
          dark={dark}
          onUpdateFlow={(nextFlow) => {
            if (onUpdateQuestionFlow) {
              onUpdateQuestionFlow(nextFlow);
            } else if (onChangeQuestionPage) {
              onChangeQuestionPage(nextFlow.currentIndex);
            }
          }}
          onSubmitFlow={(finalFlow) => {
            if (onSubmitQuestionFlow) {
              onSubmitQuestionFlow(finalFlow);
            } else if (onAnswerQuestion) {
              const cur = finalFlow.questions[finalFlow.currentIndex];
              const val = cur ? finalFlow.answers[cur.id] : "";
              onAnswerQuestion(Array.isArray(val) ? val.join(", ") : val || "");
            }
          }}
          onDismiss={onDismissQuestionFlow}
        />
      )}

      {/* Antigravity-Grade Collapsible Matte Queued Messages & Live Steering Dock */}
      {!hero && queuedPrompts.length > 0 && (() => {
        const steeringCount = queuedPrompts.filter((q) => q.status === "steering").length;
        const headerSubtitle =
          steeringCount > 0
            ? isRunning
              ? "Steering active run cleanly"
              : "Sending next"
            : "Sends after agent finishes working";
        return (
          <div
            role="region"
            aria-label="Queued messages"
            data-testid="prompt-queue-dock"
            className={`overflow-hidden rounded-2xl border transition-colors ${
              dark
                ? "border-white/[0.08] bg-[#121318] text-[#D7D9E0]"
                : "border-[#DDD9D0] bg-[#F7F6F2] text-[#1D1F24]"
            }`}
          >
            {/* Collapsible Header Bar (`Queued Messages  [3]  Sends after agent finishes working   v`) */}
            <button
              type="button"
              data-testid="queue-collapse-toggle"
              aria-expanded={!queueCollapsed}
              onClick={() => setQueueCollapsed((prev) => !prev)}
              className={`flex w-full min-w-0 items-center justify-between gap-2 px-3.5 py-2 text-left cursor-pointer transition-colors touch-manipulation ${
                dark ? "hover:bg-white/[0.025]" : "hover:bg-black/[0.025]"
              }`}
            >
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <span
                  className={`shrink-0 text-[12px] font-medium ${
                    dark ? "text-[#B8BECB]" : "text-[#3C424F]"
                  }`}
                >
                  Queued Messages
                </span>
                <span
                  data-testid="queue-count-badge"
                  className={`inline-flex shrink-0 items-center justify-center rounded-md px-1.5 py-0.5 font-mono text-[10.5px] font-medium leading-none tabular-nums ${
                    dark
                      ? "bg-white/[0.08] text-[#D8DCE6]"
                      : "bg-black/[0.07] text-[#282D38]"
                  }`}
                >
                  {queuedPrompts.length}
                </span>
                <span className={`min-w-0 truncate text-[11.5px] ${muted}`}>
                  {headerSubtitle}
                </span>
              </div>
              <ChevronDown
                className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${muted} ${
                  queueCollapsed ? "rotate-180" : ""
                }`}
              />
            </button>

            {/* Stacked Breathable 2-Line Queued Rows (fits 3 comfortably, scrolls smoothly when piled higher) */}
            {!queueCollapsed && (
              <div
                className={`gyra-code-scroll max-h-[216px] overflow-y-auto px-3.5 pb-2.5 pt-0.5 space-y-2.5 ${
                  dark ? "border-t border-white/[0.045]" : "border-t border-black/[0.05]"
                }`}
              >
                {queuedPrompts.map((item) => {
                  const isSteering = item.status === "steering";
                  const { cleanText, mediaItems } = extractChatMediaAttachments(
                    item.text,
                    activeProject?.slug,
                  );
                  const firstMedia = mediaItems[0];
                  const displayPromptText =
                    cleanText ||
                    (mediaItems.length === 1
                      ? firstMedia.name
                      : mediaItems.length > 1
                        ? `${mediaItems.length} media attachments`
                        : item.text);
                  return (
                    <div
                      key={item.id}
                      data-testid="queued-prompt-row"
                      data-queue-status={item.status}
                      className="group flex items-center justify-between gap-2.5 pt-1.5 first:pt-1 min-w-0"
                    >
                      {firstMedia && (
                        <div
                          data-testid="queued-media-thumb"
                          className={`relative h-8 w-8 shrink-0 overflow-hidden rounded-lg border ${
                            dark
                              ? "border-white/[0.12] bg-[#0B0C10]"
                              : "border-black/[0.12] bg-[#ECEAE2]"
                          }`}
                        >
                          {firstMedia.kind === "video" && firstMedia.rawUrl ? (
                            <>
                              <video
                                src={firstMedia.rawUrl}
                                muted
                                playsInline
                                preload="metadata"
                                className="h-full w-full object-cover"
                              />
                              <span
                                aria-hidden="true"
                                className="absolute inset-0 flex items-center justify-center bg-black/35 text-white"
                              >
                                <Play className="h-3 w-3 fill-current" />
                              </span>
                            </>
                          ) : firstMedia.rawUrl ? (
                            <img
                              src={firstMedia.rawUrl}
                              alt={firstMedia.name}
                              loading="lazy"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <span
                              aria-hidden="true"
                              className={`flex h-full w-full items-center justify-center ${muted}`}
                            >
                              {firstMedia.kind === "video" ? (
                                <Film className="h-3.5 w-3.5" />
                              ) : (
                                <ImageIcon className="h-3.5 w-3.5" />
                              )}
                            </span>
                          )}
                          {mediaItems.length > 1 && (
                            <span className="absolute bottom-0 right-0 rounded-tl bg-black/75 px-1 py-px font-mono text-[9px] font-semibold leading-none text-white tabular-nums">
                              +{mediaItems.length - 1}
                            </span>
                          )}
                        </div>
                      )}

                      <div className="min-w-0 flex-1 space-y-0.5">
                        {isSteering && (
                          <div className="inline-flex items-center gap-1.5 text-[10.5px] font-medium">
                            <span
                              aria-hidden="true"
                              className={`h-1.5 w-1.5 rounded-full animate-pulse ${
                                dark ? "bg-[#C2B290]" : "bg-[#8A7550]"
                              }`}
                            />
                            <span className={dark ? "text-[#C9BC9E]" : "text-[#7A6642]"}>
                              Steering now
                            </span>
                          </div>
                        )}
                        <p
                          title={displayPromptText}
                          className={`m-0 line-clamp-2 break-words text-[12.5px] leading-[1.45] ${
                            isSteering
                              ? dark
                                ? "text-[#F0F2F6]"
                                : "text-[#14161A]"
                              : dark
                                ? "text-[#D4D7E0]"
                                : "text-[#22262E]"
                          }`}
                        >
                          {displayPromptText}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-0.5">
                        {isSteering ? (
                          <>
                            <button
                              type="button"
                              data-testid="steer-revert-btn"
                              onClick={() => onRevertSteeringToPrompt?.(item.id)}
                              title="Pull back to prompt box"
                              aria-label="Pull steering prompt back to prompt box"
                              className={`flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer transition-colors touch-manipulation ${iconBtn}`}
                            >
                              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.85} />
                            </button>
                            <button
                              type="button"
                              data-testid="steer-cancel-btn"
                              onClick={() => onDeleteQueuedPrompt?.(item.id)}
                              title="Cancel and delete"
                              aria-label="Cancel and delete steering prompt"
                              className={`flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer transition-colors touch-manipulation ${iconBtn}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.85} />
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              data-testid="queue-steer-btn"
                              onClick={() => onSteerQueuedPrompt?.(item.id)}
                              title={isRunning ? "Steer live run now" : "Send now"}
                              aria-label={isRunning ? "Steer live run now" : "Send now"}
                              className={`flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer transition-colors touch-manipulation ${
                                dark
                                  ? "text-[#9EA5B5] hover:bg-white/[0.07] hover:text-white"
                                  : "text-[#586070] hover:bg-black/[0.06] hover:text-black"
                              }`}
                            >
                              <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.85} />
                            </button>
                            <button
                              type="button"
                              data-testid="queue-edit-btn"
                              onClick={() => onEditQueuedPrompt?.(item.id)}
                              title="Edit in prompt box"
                              aria-label="Edit queued prompt"
                              className={`flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer transition-colors touch-manipulation ${iconBtn}`}
                            >
                              <Pencil className="h-3.5 w-3.5" strokeWidth={1.8} />
                            </button>
                            <button
                              type="button"
                              data-testid="queue-delete-btn"
                              onClick={() => onDeleteQueuedPrompt?.(item.id)}
                              title="Delete from queue"
                              aria-label="Delete queued prompt"
                              className={`flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer transition-colors touch-manipulation ${iconBtn}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.8} />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      {/* Vinsin Precision Matte Prompt Box */}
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
          hero ? "px-3 pt-3 pb-2.5 sm:px-4 sm:pt-3.5 sm:pb-3" : "px-2.5 pt-2 pb-2 sm:px-3.5 sm:pt-3 sm:pb-2.5"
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
            {/* Compact Horizontal Media (Images + Videos) & Code File Strip */}
            {(queuedImages.length > 0 || queuedVideos.length > 0 || queuedFiles.length > 0) && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {queuedVideos.map((vid) => (
                  <div
                    key={vid.id}
                    data-testid="queued-video-card"
                    data-video-status={vid.uploadStatus}
                    title={vid.uploadedWorkspacePath ? `Saved to ${vid.uploadedWorkspacePath}` : vid.name}
                    className={`relative flex shrink-0 items-center gap-2 overflow-hidden rounded-lg border p-1 pr-1.5 ${
                      vid.uploadStatus === "error"
                        ? dark
                          ? "border-rose-500/40 bg-rose-950/25"
                          : "border-rose-300 bg-rose-50"
                        : dark
                          ? "border-white/[0.09] bg-[#0C0D11]"
                          : "border-slate-200 bg-slate-50"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setPreviewVideoId(vid.id)}
                      aria-label={`Preview video ${vid.name}`}
                      className="relative flex h-9 w-12 shrink-0 items-center justify-center overflow-hidden rounded-md border border-white/[0.08] bg-[#161922] cursor-pointer group"
                    >
                      {vid.posterDataUrl ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={vid.posterDataUrl}
                          alt={vid.name}
                          className="h-full w-full object-cover opacity-85 group-hover:opacity-100 transition-opacity"
                        />
                      ) : (
                        <Film className="h-4 w-4 text-sky-400" />
                      )}
                      <span className="absolute inset-0 flex items-center justify-center bg-black/25">
                        {vid.uploadStatus === "uploading" ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-300" />
                        ) : (
                          <Play className="h-3 w-3 fill-white text-white drop-shadow" />
                        )}
                      </span>
                      {typeof vid.durationSec === "number" && vid.durationSec > 0 && (
                        <span className="absolute bottom-0.5 right-0.5 rounded bg-black/75 px-1 font-mono text-[8.5px] leading-tight text-white tabular-nums">
                          {formatVoiceDuration(vid.durationSec)}
                        </span>
                      )}
                    </button>

                    <div className="min-w-0 max-w-[144px]">
                      <div className={`truncate text-[11.5px] font-medium ${dark ? "text-[#EEF1F7]" : "text-slate-900"}`}>
                        {vid.name}
                      </div>
                      <div className="flex items-center gap-1 font-mono text-[10px] tabular-nums">
                        {vid.uploadStatus === "uploading" ? (
                          <span className="text-sky-400" data-testid="video-upload-indicator">
                            Uploading · {vid.uploadProgress}%
                          </span>
                        ) : vid.uploadStatus === "ready" ? (
                          <span className={dark ? "text-emerald-400" : "text-emerald-700"} data-testid="video-upload-indicator">
                            Video · {formatAttachmentBytes(vid.sizeBytes)}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-rose-400" data-testid="video-upload-indicator">
                            <AlertCircle className="h-2.5 w-2.5 shrink-0" />
                            <span className="truncate">Upload failed</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {vid.uploadStatus === "error" && vid.blob && (
                      <button
                        type="button"
                        onClick={() =>
                          uploadVideoToWorkspace(vid.id, vid.blob!, vid.name, activeProject.slug)
                        }
                        aria-label={`Retry uploading ${vid.name}`}
                        title={vid.uploadError || "Retry upload"}
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-amber-400 hover:bg-white/[0.08] cursor-pointer"
                      >
                        <RefreshCw className="h-3 w-3" />
                      </button>
                    )}

                    {vid.uploadStatus !== "uploading" && (
                      <button
                        type="button"
                        data-testid="edit-queued-video-btn"
                        onClick={() =>
                          setActiveMediaEditor({
                            kind: "video",
                            id: vid.id,
                            name: vid.name,
                            srcUrl: vid.previewUrl,
                            mimeType: vid.mimeType,
                            blob: vid.blob,
                            uploadedWorkspacePath: vid.uploadedWorkspacePath,
                            durationSec: vid.durationSec,
                          })
                        }
                        title="Cut & annotate video for AI"
                        aria-label={`Edit video ${vid.name}`}
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md cursor-pointer transition-colors ${
                          dark
                            ? "text-[#9CC0E6] hover:bg-white/[0.08] hover:text-white"
                            : "text-[#1E4F85] hover:bg-black/[0.06]"
                        }`}
                      >
                        <Scissors className="h-3 w-3" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => removeQueuedVideo(vid.id)}
                      aria-label={`Remove video ${vid.name}`}
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md cursor-pointer transition-colors ${
                        dark
                          ? "text-[#8C93A3] hover:bg-white/[0.08] hover:text-white"
                          : "text-slate-400 hover:bg-black/[0.06] hover:text-slate-900"
                      }`}
                    >
                      <X className="h-3 w-3" />
                    </button>

                    {/* Live linear byte-progress bar pinned along bottom edge while uploading */}
                    {vid.uploadStatus === "uploading" && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-white/[0.08]"
                      >
                        <div
                          className="h-full bg-sky-400 transition-all duration-150"
                          style={{ width: `${Math.max(4, Math.min(100, vid.uploadProgress))}%` }}
                        />
                      </div>
                    )}
                  </div>
                ))}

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
                    <button
                      type="button"
                      onClick={() =>
                        setActiveMediaEditor({
                          kind: "image",
                          id: img.id,
                          name: img.name,
                          srcUrl: img.previewUrl,
                          mimeType: img.mimeType,
                          blob: img.blob,
                          uploadedWorkspacePath: img.uploadedWorkspacePath,
                        })
                      }
                      title="Crop & annotate image for AI"
                      aria-label={`Edit image ${img.name}`}
                      className="relative h-8 w-8 shrink-0 overflow-hidden rounded-md border border-white/[0.08] bg-[#161922] cursor-pointer group"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={img.previewUrl}
                        alt={img.name}
                        className="h-full w-full object-cover"
                      />
                    </button>
                    <div className="min-w-0 max-w-[120px]">
                      <div className={`truncate text-[11.5px] font-medium ${dark ? "text-[#EEF1F7]" : "text-slate-900"}`}>
                        {img.name}
                      </div>
                      <div className={`truncate font-mono text-[10px] tabular-nums ${muted}`}>
                        {img.annotatedNote ? "Edited · " : ""}
                        {formatAttachmentBytes(img.sizeBytes)}
                      </div>
                    </div>
                    <button
                      type="button"
                      data-testid="edit-queued-image-btn"
                      onClick={() =>
                        setActiveMediaEditor({
                          kind: "image",
                          id: img.id,
                          name: img.name,
                          srcUrl: img.previewUrl,
                          mimeType: img.mimeType,
                          blob: img.blob,
                          uploadedWorkspacePath: img.uploadedWorkspacePath,
                        })
                      }
                      title="Crop & annotate image (arrows, circles, boxes, text)"
                      aria-label={`Annotate image ${img.name}`}
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md cursor-pointer transition-colors ${
                        dark
                          ? "text-[#9CC0E6] hover:bg-white/[0.08] hover:text-white"
                          : "text-[#1E4F85] hover:bg-black/[0.06]"
                      }`}
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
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

            {/* Smart Link Previews (Auto-titled on paste, clickable, inline-editable title & URL) */}
            {queuedLinks.length > 0 && (
              <div
                data-testid="composer-smart-links-tray"
                className="flex flex-wrap items-center gap-1.5"
              >
                {queuedLinks.map((lnk) => {
                  const isEditingThis = editingLinkId === lnk.id;
                  if (isEditingThis) {
                    return (
                      <div
                        key={lnk.id}
                        data-testid="smart-link-editor"
                        className={`flex w-full flex-wrap items-center gap-1.5 rounded-lg border px-2 py-1.5 ${
                          dark
                            ? "border-white/[0.14] bg-[#0D0E12] text-[#E6E7EC]"
                            : "border-[#CFCAC0] bg-white text-[#17181C]"
                        }`}
                      >
                        <input
                          type="text"
                          value={editLinkTitle}
                          onChange={(e) => setEditLinkTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              saveEditedLink(lnk.id);
                            } else if (e.key === "Escape") {
                              setEditingLinkId(null);
                            }
                          }}
                          placeholder="Link title"
                          aria-label="Edit link title"
                          data-testid="smart-link-title-input"
                          autoFocus
                          className={`min-w-[120px] flex-1 rounded border px-2 py-1 text-[11.5px] outline-none ${
                            dark
                              ? "border-white/[0.1] bg-[#15161B] text-white"
                              : "border-zinc-300 bg-[#F7F5F0] text-zinc-900"
                          }`}
                        />
                        <input
                          type="url"
                          value={editLinkUrl}
                          onChange={(e) => setEditLinkUrl(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              saveEditedLink(lnk.id);
                            } else if (e.key === "Escape") {
                              setEditingLinkId(null);
                            }
                          }}
                          placeholder="https://..."
                          aria-label="Edit link URL"
                          data-testid="smart-link-url-input"
                          className={`min-w-[140px] flex-1 rounded border px-2 py-1 font-mono text-[11px] outline-none ${
                            dark
                              ? "border-white/[0.1] bg-[#15161B] text-[#C8CBD4]"
                              : "border-zinc-300 bg-[#F7F5F0] text-zinc-700"
                          }`}
                        />
                        <button
                          type="button"
                          data-testid="smart-link-save-btn"
                          onClick={() => saveEditedLink(lnk.id)}
                          title="Save link title & URL"
                          aria-label="Save link"
                          className={`flex h-6 w-6 items-center justify-center rounded-md text-[12px] cursor-pointer ${
                            dark
                              ? "bg-white/[0.12] text-white hover:bg-white/[0.2]"
                              : "bg-zinc-900 text-white hover:bg-zinc-800"
                          }`}
                        >
                          ✓
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingLinkId(null)}
                          title="Cancel edit"
                          aria-label="Cancel link edit"
                          className={`flex h-6 w-6 items-center justify-center rounded-md text-[13px] cursor-pointer ${iconBtn}`}
                        >
                          ×
                        </button>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={lnk.id}
                      data-testid="smart-link-chip"
                      title={lnk.description ? `${lnk.title} — ${lnk.description}` : lnk.url}
                      className={`flex max-w-full items-center gap-1.5 rounded-lg border px-2 py-1 text-[11.5px] ${
                        dark
                          ? "border-white/[0.09] bg-[#0D0E12] text-[#D7D9E0]"
                          : "border-[#D6D2C9] bg-[#F5F3EE] text-[#1D1F24]"
                      }`}
                    >
                      {lnk.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={lnk.image}
                          alt=""
                          className="h-4 w-4 shrink-0 rounded object-cover"
                        />
                      ) : lnk.loading ? (
                        <Loader2 className={`h-3 w-3 shrink-0 animate-spin ${muted}`} />
                      ) : (
                        <Globe className={`h-3 w-3 shrink-0 ${muted}`} />
                      )}
                      <a
                        href={lnk.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid="smart-link-anchor"
                        className={`min-w-0 max-w-[180px] sm:max-w-[260px] truncate font-medium hover:underline ${
                          dark ? "text-[#9CC0E6]" : "text-[#1E4F85]"
                        }`}
                      >
                        {lnk.loading ? `Resolving ${lnk.domain}…` : lnk.title}
                      </a>
                      <span className={`hidden sm:inline shrink-0 font-mono text-[10px] ${muted}`}>
                        {lnk.domain}
                      </span>
                      <button
                        type="button"
                        data-testid="smart-link-edit-btn"
                        onClick={() => startEditLink(lnk)}
                        title="Edit link title or URL"
                        aria-label={`Edit link ${lnk.title}`}
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded text-[11.5px] leading-none cursor-pointer transition-colors ${iconBtn}`}
                      >
                        ✎
                      </button>
                      <button
                        type="button"
                        data-testid="smart-link-remove-btn"
                        onClick={() => removeQueuedLink(lnk.id)}
                        title="Remove link"
                        aria-label={`Remove link ${lnk.title}`}
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded text-[13px] leading-none cursor-pointer transition-colors ${iconBtn}`}
                      >
                        ×
                      </button>
                    </div>
                  );
                })}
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
          onFocus={() => {
            setModelOpen(false);
            setTokenOpen(false);
            setAddOpen(false);
            setConfirmRemoveModelId(null);
          }}
          onKeyDown={handleKeyDown}
          onPaste={(e) => {
            const pastedFiles = e.clipboardData?.files;
            if (pastedFiles && pastedFiles.length > 0) {
              e.preventDefault();
              void ingestFilesIntoPromptBox(pastedFiles);
              return;
            }
            const pastedText = (e.clipboardData?.getData("text/plain") || "").trim();
            if (!pastedText) return;
            // Standalone URL paste -> automatically convert to clickable & editable Smart Link Preview chip!
            if (/^https?:\/\/[^\s<>"'`]+$/i.test(pastedText)) {
              const { cleanUrl } = stripTrailingUrlPunctuation(pastedText);
              const safe = sanitizeLinkHref(cleanUrl);
              if (safe && safe.kind === "external") {
                e.preventDefault();
                stageSmartLinkPreview(safe.safeHref);
                return;
              }
            }
            // Mixed prose + URL paste -> keep prose intact and attach Smart Link Previews for detected URLs
            const foundUrls = pastedText.match(/https?:\/\/[^\s<>"'`]+/gi);
            if (foundUrls && foundUrls.length > 0) {
              for (const rawU of foundUrls.slice(0, 3)) {
                stageSmartLinkPreview(rawU);
              }
            }
            // Ensure immediate smooth expansion after native paste settles
            window.requestAnimationFrame(() => syncTextareaHeight());
          }}
          placeholder={
            isDraggingFiles
              ? "Drop files, photos, videos, or audio into this prompt…"
              : placeholder
          }
          aria-label={ariaLabel}
          data-composer-textarea="true"
          className={`gyra-scroll w-full resize-none bg-transparent outline-none overscroll-contain [-webkit-overflow-scrolling:touch] ${
            hero ? "text-[13.5px] sm:text-[14.5px] leading-[1.48] sm:leading-[1.52]" : "text-[13px] sm:text-[14px] leading-[1.48] sm:leading-[1.52]"
          } ${
            dark
              ? "text-[#F4F6FA] placeholder:text-[#7D8596]"
              : "text-slate-900 placeholder:text-slate-500"
          }`}
        />

        {/* Vinsin Signature Mini-Precision Control Rail: Clean wrapping spacing to prevent collisions in narrower hero cards */}
        <div className="mt-1.5 sm:mt-2.5 flex flex-wrap items-center justify-between gap-x-1.5 sm:gap-x-2.5 gap-y-1.5">
          {/* Left Group: [ + ] + Model Selector with Straight Linear Token Bar directly beneath */}
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              data-composer-add-menu="true"
              onClick={() => {
                setAddOpen((v) => !v);
                setModelOpen(false);
                setTokenOpen(false);
                setConfirmRemoveModelId(null);
                setPicker(null);
              }}
              aria-label="Add files, photos, audio, or tools"
              title="Add files, photos, audio, voice, or workspace tools"
              className={`flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-full border cursor-pointer transition-colors ${
                addOpen
                  ? dark
                    ? "border-white/[0.18] bg-white/[0.1] text-white"
                    : "border-slate-300 bg-slate-100 text-slate-950"
                  : dark
                    ? "border-white/[0.07] bg-[#16181F] text-[#A8AFBF] hover:border-white/[0.15] hover:text-white"
                    : "border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:text-slate-950"
              }`}
            >
              <Plus className={`h-3.5 w-3.5 sm:h-4 sm:w-4 transition-transform ${addOpen ? "rotate-45" : ""}`} />
            </button>

            {/* Model Selector + Straight Linear Token Bar directly underneath */}
            <div ref={modelMenuRef} className="relative min-w-0 flex flex-col items-start">
              <button
                type="button"
                onClick={() => {
                  setModelOpen((v) => !v);
                  setConfirmRemoveModelId(null);
                  setTokenOpen(false);
                  setAddOpen(false);
                  setPicker(null);
                }}
                aria-label="Select model or custom AI endpoint"
                className={`inline-flex h-5 sm:h-5.5 max-w-full min-w-0 items-center gap-1 sm:gap-1.5 rounded-full px-1.5 text-[11px] sm:text-[12px] font-medium cursor-pointer transition-colors whitespace-nowrap ${iconBtn}`}
              >
                <BrandLogo
                  brand={activeModel?.provider ?? "gyra"}
                  size={12}
                  dark={dark}
                />
                <span className="max-w-[92px] sm:max-w-[140px] truncate">
                  {activeModel?.label ?? "Vinsin Max"}
                </span>
                {activeModel?.isCustom &&
                  activeModel.reasoningEffort &&
                  activeModel.reasoningEffort !== "auto" && (
                    <span
                      data-testid="composer-active-effort-badge"
                      className={`shrink-0 rounded-full px-1.5 py-[0.5px] font-mono text-[9.5px] font-medium ${
                        dark
                          ? "bg-white/[0.09] text-zinc-200"
                          : "bg-black/[0.07] text-zinc-700"
                      }`}
                    >
                      {formatReasoningEffortLabel(activeModel.reasoningEffort)}
                    </span>
                  )}
                <ChevronDown className="h-3 w-3 opacity-60 shrink-0" />
              </button>

              {/* Straight Linear Matte Token Usage Bar */}
              {tokenUsage.available && (
                <button
                  type="button"
                  data-testid="composer-token-meter"
                  onClick={() => {
                    setTokenOpen((v) => !v);
                    setModelOpen(false);
                    setAddOpen(false);
                    setPicker(null);
                  }}
                  aria-label={
                    tokenUsage.unlimited
                      ? `Token usage ${tokenUsage.formattedUsed} of unlimited`
                      : `Token usage ${tokenUsage.formattedUsed} of ${tokenUsage.formattedLimit}`
                  }
                  title={
                    tokenUsage.unlimited
                      ? `Unlimited tester tokens (${tokenUsage.formattedUsed} used · auto-compacting context)`
                      : `Context used: ${tokenUsage.formattedUsed} / ${tokenUsage.formattedLimit} (${tokenUsage.percentUsed}%)`
                  }
                  className={`mt-0.5 items-center gap-1 sm:gap-1.5 rounded px-1.5 py-0.5 cursor-pointer transition-opacity hover:opacity-100 ${
                    tokenUsage.unlimited || tokenUsage.percentUsed >= 60 ? "flex" : "hidden sm:flex"
                  }`}
                >
                  <span
                    className={`relative flex h-[2.5px] w-[42px] sm:w-[78px] items-center rounded-full ${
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
                      className="h-[4px] w-[4px] -ml-[2px] rounded-full transition-all duration-300"
                      style={{
                        backgroundColor: tokenBarColor,
                      }}
                    />
                  </span>
                  <span
                    className={`font-mono text-[9px] sm:text-[9.5px] font-medium tabular-nums tracking-tight whitespace-nowrap ${tokenTextClass}`}
                  >
                    {tokenUsage.formattedUsed}
                    <span className={`${tokenUsage.unlimited ? "inline" : hero ? "hidden xl:inline" : "hidden sm:inline"} opacity-65`}>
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
                  className={`absolute bottom-[calc(100%+10px)] left-0 z-[70] w-64 rounded-2xl border p-3 space-y-2.5 ${popoverBg}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold">Context &amp; Token Usage</span>
                    <span className={`font-mono text-[11px] font-semibold tabular-nums ${tokenTextClass}`}>
                      {tokenUsage.unlimited ? "Unlimited" : `${tokenUsage.percentUsed}%`}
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
                        {tokenUsage.unlimited
                          ? "∞ Unlimited"
                          : `${tokenUsage.remainingTokens.toLocaleString()} tok`}
                      </span>
                    </div>
                  </div>

                  <div
                    className={`flex items-center justify-between border-t pt-2 font-mono text-[10.5px] ${
                      dark ? "border-white/[0.08]" : "border-slate-200"
                    }`}
                  >
                    <span className={muted}>{activeModel?.label ?? "Vinsin Max"}</span>
                    <span className="font-semibold">{tokenUsage.estCostLabel}</span>
                  </div>
                </div>
              )}

              {/* Model Picker Popover */}
              {modelOpen && (
                <div
                  role="menu"
                  aria-label="AI models and compatible endpoints"
                  data-testid="model-picker-popover"
                  className={`absolute bottom-[calc(100%+10px)] left-0 z-[70] w-64 overflow-hidden rounded-2xl border p-1.5 ${popoverBg}`}
                >
                  <div className={`px-2.5 py-1 text-[10.5px] font-medium ${muted}`}>
                    AI Models
                  </div>
                  <div className="max-h-60 overflow-y-auto space-y-0.5">
                    {models.map((m) => {
                      const active = m.id === activeModel?.id;
                      const confirming = confirmRemoveModelId === m.id;
                      return (
                        <div key={m.id} className="space-y-1">
                          <div
                            className={`flex w-full items-center gap-1 rounded-xl transition-colors ${
                              active
                                ? dark
                                  ? "bg-white/[0.1] font-medium text-white"
                                  : "bg-slate-100 font-medium text-slate-950"
                                : dark
                                  ? "text-[#CBD1DE] hover:bg-white/[0.05]"
                                  : "text-slate-700 hover:bg-slate-50"
                            }`}
                          >
                            <button
                              type="button"
                              data-testid="model-picker-item"
                              data-model-id={m.id}
                              onClick={() => {
                                if (m.isCustom && active && onRemoveModel) {
                                  setConfirmRemoveModelId((prev) => (prev === m.id ? null : m.id));
                                  return;
                                }
                                onSelectModel(m.id);
                                setConfirmRemoveModelId(null);
                                setModelOpen(false);
                              }}
                              className="flex min-w-0 flex-1 items-center justify-between gap-2 px-2.5 py-1.5 text-left text-[12px] cursor-pointer"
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
                                {m.isCustom && m.reasoningEffort && m.reasoningEffort !== "auto"
                                  ? formatReasoningEffortLabel(m.reasoningEffort)
                                  : m.tierNote}
                              </span>
                            </button>

                            {m.isCustom && onRemoveModel && (
                              <button
                                type="button"
                                data-testid="model-picker-remove-trigger"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setConfirmRemoveModelId((prev) => (prev === m.id ? null : m.id));
                                }}
                                aria-label={`Remove ${m.label}`}
                                title={`Remove ${m.label}`}
                                className={`mr-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full cursor-pointer transition-colors ${
                                  confirming
                                    ? "bg-rose-500/20 text-rose-300"
                                    : `${muted} hover:bg-rose-500/15 hover:text-rose-300`
                                }`}
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            )}
                          </div>

                          {confirming && m.isCustom && onRemoveModel && (
                            <div
                              data-testid="model-picker-remove-confirm"
                              className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-[11px] ${
                                dark
                                  ? "border-rose-500/25 bg-rose-500/[0.08] text-rose-200"
                                  : "border-rose-200 bg-rose-50 text-rose-800"
                              }`}
                            >
                              <span className="truncate">Remove this API model?</span>
                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => setConfirmRemoveModelId(null)}
                                  className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium cursor-pointer ${
                                    dark ? "text-zinc-300 hover:bg-white/[0.08]" : "text-zinc-600 hover:bg-black/[0.05]"
                                  }`}
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  data-testid="model-picker-remove-confirm-btn"
                                  onClick={() => {
                                    onRemoveModel(m.id);
                                    setConfirmRemoveModelId(null);
                                  }}
                                  className="rounded-full bg-rose-500 px-2.5 py-0.5 text-[10.5px] font-semibold text-white hover:bg-rose-600 cursor-pointer"
                                >
                                  Remove
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Live Reasoning Effort Quick-Switcher when a custom API model is selected */}
                  {activeModel?.isCustom && onUpdateModelEffort && (() => {
                    const levels = getProviderEffortLevels(
                      activeModel.modelId,
                      activeModel.provider,
                      activeModel.supportedEfforts,
                    );
                    const cur = activeModel.reasoningEffort || "auto";
                    return (
                      <div
                        data-testid="model-picker-effort-bar"
                        className={`mt-1.5 border-t px-1.5 pt-2 pb-1 space-y-1.5 ${
                          dark ? "border-white/[0.08]" : "border-slate-200"
                        }`}
                      >
                        <div className="flex items-center justify-between px-1 text-[10px] font-medium">
                          <span className={muted}>Reasoning effort</span>
                          <span className="font-mono">{formatReasoningEffortLabel(cur)}</span>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {levels.map((lvl) => {
                            const selectedLvl = cur === lvl;
                            return (
                              <button
                                key={lvl}
                                type="button"
                                data-testid="model-picker-effort-pill"
                                data-effort={lvl}
                                aria-pressed={selectedLvl}
                                onClick={() => onUpdateModelEffort(activeModel.id, lvl)}
                                className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium cursor-pointer transition-colors ${
                                  selectedLvl
                                    ? dark
                                      ? "bg-zinc-100 text-zinc-950"
                                      : "bg-zinc-900 text-white"
                                    : dark
                                      ? "bg-white/[0.05] text-zinc-400 hover:bg-white/[0.1] hover:text-zinc-100"
                                      : "bg-black/[0.05] text-zinc-600 hover:bg-black/[0.09] hover:text-zinc-950"
                                }`}
                              >
                                {formatReasoningEffortLabel(lvl)}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}

                  <div className={`mt-1.5 border-t pt-1.5 ${dark ? "border-white/[0.08]" : "border-slate-200"}`}>
                    <button
                      type="button"
                      onClick={() => {
                        setModelOpen(false);
                        onOpenModelManager();
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-[11.5px] font-medium cursor-pointer transition-colors ${
                        dark
                          ? "text-[#D4D7DF] hover:bg-white/[0.06] hover:text-white"
                          : "text-[#262930] hover:bg-black/[0.05]"
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Plus className="h-3.5 w-3.5" />
                        <span>Model Providers</span>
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

          {/* Right Group: 5-Mode Execution Selector (Agent / Plan / Ask / Debug / Review) + Mic + Send */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <div ref={modeMenuRef} className="relative">
              {(() => {
                const MODES: ReadonlyArray<{
                  id: ExecutionMode;
                  label: string;
                  hint: string;
                  readOnly?: boolean;
                }> = [
                  { id: "build", label: "Agent", hint: "Plan, edit files, run commands, test & verify" },
                  { id: "plan", label: "Plan", hint: "Inspect project and propose plan before editing", readOnly: true },
                  { id: "ask", label: "Ask", hint: "Answer questions & explain code without edits", readOnly: true },
                  { id: "debug", label: "Debug", hint: "Investigate root causes, fix bugs & re-verify" },
                  { id: "review", label: "Review", hint: "Audit quality, security, types & regressions", readOnly: true },
                ];
                const current = MODES.find((m) => m.id === execMode) ?? MODES[0];
                return (
                  <>
                    <button
                      type="button"
                      data-testid="execution-mode-trigger"
                      aria-haspopup="menu"
                      aria-expanded={modeMenuOpen}
                      aria-label={`Execution mode: ${current.label}`}
                      onClick={() => setModeMenuOpen((v) => !v)}
                      className={`inline-flex h-6.5 sm:h-7 items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
                        dark
                          ? "border-white/[0.10] bg-[#16171C] text-[#E6E8EE] hover:border-white/[0.18] hover:bg-[#1D1F26]"
                          : "border-slate-300/90 bg-white text-zinc-800 hover:bg-slate-50"
                      }`}
                    >
                      <span>{current.label}</span>
                      <ChevronDown className="h-3 w-3 opacity-65" />
                    </button>

                    {modeMenuOpen && (
                      <div
                        role="menu"
                        data-testid="execution-mode-menu"
                        className={`absolute right-0 bottom-[calc(100%+7px)] z-[85] w-64 overflow-hidden rounded-xl border p-1 shadow-2xl ${
                          dark
                            ? "border-white/[0.10] bg-[#111216] text-zinc-200"
                            : "border-zinc-200 bg-white text-zinc-800"
                        }`}
                      >
                        {MODES.map((m) => {
                          const selected = m.id === execMode;
                          return (
                            <button
                              key={m.id}
                              type="button"
                              role="menuitemradio"
                              aria-checked={selected}
                              onClick={() => {
                                onChangeExecMode(m.id);
                                setModeMenuOpen(false);
                              }}
                              className={`flex w-full items-start justify-between gap-2 rounded-lg px-2.5 py-2 text-left cursor-pointer transition-colors ${
                                selected
                                  ? dark
                                    ? "bg-white/[0.08] text-white"
                                    : "bg-zinc-100 text-zinc-950"
                                  : dark
                                    ? "hover:bg-white/[0.05]"
                                    : "hover:bg-zinc-50"
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 text-[12px] font-medium leading-tight">
                                  <span>{m.label}</span>
                                  {m.readOnly && (
                                    <span
                                      className={`rounded px-1 py-0.5 font-mono text-[9px] uppercase ${
                                        dark
                                          ? "bg-white/[0.06] text-zinc-400"
                                          : "bg-zinc-200/80 text-zinc-600"
                                      }`}
                                    >
                                      Read-only
                                    </span>
                                  )}
                                </div>
                                <p className={`mt-0.5 text-[10.5px] leading-snug ${muted}`}>
                                  {m.hint}
                                </p>
                              </div>
                              {selected && <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-90" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </>
                );
              })()}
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
              className={`flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-full cursor-pointer transition-colors ${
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
                <MicOff className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              ) : (
                <Mic className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              )}
            </button>

            {/* Vinsin Signature Matte Send / Queue + Stop Controls */}
            {isRunning && onStop ? (
              <div className="flex shrink-0 items-center gap-1">
                {canSend && (
                  <button
                    type="button"
                    data-testid="composer-queue-submit-btn"
                    onClick={() => void handleSend()}
                    disabled={submittingQueue || Boolean(transcribingClipId)}
                    aria-label="Queue prompt while Vinsin works"
                    title="Queue prompt (Enter)"
                    className={`flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-full cursor-pointer transition-colors active:scale-95 ${sendBtn}`}
                  >
                    {hasUploadingVideo ? (
                      <Loader2 className="h-3.5 w-3.5 sm:h-4 sm:w-4 animate-spin" />
                    ) : (
                      <ArrowUp className="h-3.5 w-3.5 sm:h-4 sm:w-4" strokeWidth={2.2} />
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onStop}
                  aria-label="Stop agent run"
                  title="Stop agent run"
                  className={`flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-full border cursor-pointer transition-colors active:scale-95 ${
                    dark
                      ? "border-white/[0.12] bg-[#1F2127] text-zinc-200 hover:bg-[#2A2D35] hover:text-white"
                      : "border-zinc-300 bg-[#EAE7E0] text-zinc-800 hover:bg-[#DFDCD4]"
                  }`}
                >
                  <Square className="h-3 w-3 sm:h-3.5 sm:w-3.5 fill-current" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void handleSend()}
                disabled={!canSend || submittingQueue || Boolean(transcribingClipId)}
                aria-label={hasUploadingVideo ? "Uploading video…" : "Send prompt"}
                title={hasUploadingVideo ? "Uploading video…" : "Send prompt"}
                className={`flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-full cursor-pointer transition-colors active:scale-95 ${sendBtn}`}
              >
                {hasUploadingVideo ? (
                  <Loader2 className="h-3.5 w-3.5 sm:h-4 sm:w-4 animate-spin" />
                ) : (
                  <ArrowUp className="h-3.5 w-3.5 sm:h-4 sm:w-4" strokeWidth={2.2} />
                )}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Lightweight Inline Video Preview Modal when clicking a staged video thumbnail */}
      {activePreviewVideo && (
        <div
          role="dialog"
          aria-label={`Preview ${activePreviewVideo.name}`}
          onClick={() => setPreviewVideoId(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-2xl overflow-hidden rounded-2xl border shadow-2xl ${
              dark ? "border-white/12 bg-[#0F1014] text-white" : "border-slate-200 bg-white text-slate-900"
            }`}
          >
            <div className={`flex items-center justify-between border-b px-3.5 py-2.5 text-xs ${dark ? "border-white/10" : "border-slate-200"}`}>
              <div className="flex min-w-0 items-center gap-2">
                <Film className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                <span className="truncate font-medium">{activePreviewVideo.name}</span>
                <span className={`font-mono text-[10.5px] tabular-nums ${muted}`}>
                  {formatAttachmentBytes(activePreviewVideo.sizeBytes)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPreviewVideoId(null)}
                aria-label="Close video preview"
                className={`flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer ${iconBtn}`}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="bg-black">
              <video
                src={activePreviewVideo.previewUrl}
                controls
                autoPlay
                playsInline
                className="max-h-[70vh] w-full object-contain"
              />
            </div>
          </div>
        </div>
      )}
      {activeMediaEditor && (
        <MediaAnnotatorModal
          target={activeMediaEditor}
          projectSlug={activeProject.slug}
          dark={dark}
          onClose={() => setActiveMediaEditor(null)}
          onSave={handleSaveMediaEditor}
        />
      )}
    </div>
  );
}
