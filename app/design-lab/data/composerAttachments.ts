import { formatVoiceDuration } from "./voiceNoteEngine";

export type UploadedFileCategory = "image" | "video" | "audio" | "text";

export interface QueuedImageAttachment {
  id: string;
  name: string;
  sizeBytes: number;
  mimeType: string;
  previewUrl: string;
  blob?: Blob;
  uploadedWorkspacePath?: string;
  annotatedNote?: string;
}

export interface QueuedVideoAttachment {
  id: string;
  name: string;
  sizeBytes: number;
  mimeType: string;
  previewUrl: string;
  posterDataUrl: string | null;
  durationSec: number | null;
  width: number | null;
  height: number | null;
  uploadStatus: "uploading" | "ready" | "error";
  uploadProgress: number;
  uploadedWorkspacePath?: string;
  uploadError?: string;
  blob?: Blob;
}

export interface QueuedTextFileAttachment {
  id: string;
  name: string;
  sizeBytes: number;
  lineCount: number;
  content: string;
}

export interface QueuedAudioClip {
  id: string;
  label: string;
  source: "recorded" | "uploaded";
  audioBuffer: AudioBuffer | null;
  blob: Blob | null;
  peaks: number[];
  durationSec: number;
  trimStartSec: number;
  trimEndSec: number;
  liveTranscript: string;
}

export interface ResolvedAudioTranscript {
  id: string;
  label: string;
  source: "recorded" | "uploaded";
  transcript: string | null;
  durationSec: number;
  trimStartSec: number;
  trimEndSec: number;
}

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|avif|bmp|svg|heic|heif)$/i;
const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|ogv|mkv|avi)$/i;
const AUDIO_EXT_RE = /\.(mp3|wav|m4a|ogg|oga|opus|aac|flac|mp4a)$/i;

export function classifyUploadedFile(fileName: string, mimeType = ""): UploadedFileCategory {
  const mime = mimeType.toLowerCase();
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  if (IMAGE_EXT_RE.test(fileName)) return "image";
  if (VIDEO_EXT_RE.test(fileName)) return "video";
  if (AUDIO_EXT_RE.test(fileName)) return "audio";
  return "text";
}

export function formatAttachmentBytes(bytes: number): string {
  const safe = Math.max(0, Number.isFinite(bytes) ? bytes : 0);
  if (safe < 1024) return `${Math.round(safe)} B`;
  if (safe < 1024 * 1024) return `${(safe / 1024).toFixed(1)} KB`;
  return `${(safe / (1024 * 1024)).toFixed(1)} MB`;
}

export function countTextLines(content: string): number {
  if (!content) return 0;
  return content.split(/\r\n|\r|\n/).length;
}

export function isClipTrimmed(clip: Pick<QueuedAudioClip, "durationSec" | "trimStartSec" | "trimEndSec">): boolean {
  return clip.trimStartSec > 0.05 || clip.trimEndSec < clip.durationSec - 0.05;
}

export function getClipKeptDuration(clip: Pick<QueuedAudioClip, "trimStartSec" | "trimEndSec">): number {
  return Math.max(0.1, Math.round((clip.trimEndSec - clip.trimStartSec) * 100) / 100);
}

export function nextVoiceNoteLabel(existing: ReadonlyArray<Pick<QueuedAudioClip, "source">>): string {
  const recordedCount = existing.filter((item) => item.source === "recorded").length;
  return `Voice ${recordedCount + 1}`;
}

export function removeAudioClipAndSelectNext<T extends { id: string }>(
  clips: ReadonlyArray<T>,
  removeId: string,
  activeId: string | null,
): { clips: T[]; nextActiveId: string | null } {
  const idx = clips.findIndex((c) => c.id === removeId);
  if (idx === -1) {
    return { clips: [...clips], nextActiveId: activeId };
  }
  const nextClips = clips.filter((c) => c.id !== removeId);
  if (nextClips.length === 0) {
    return { clips: [], nextActiveId: null };
  }
  if (activeId !== removeId) {
    return { clips: nextClips, nextActiveId: activeId };
  }
  const fallback = nextClips[Math.min(idx, nextClips.length - 1)];
  return { clips: nextClips, nextActiveId: fallback?.id ?? null };
}

export interface MultiAttachmentPromptInput {
  draftText: string;
  tagLabels: string[];
  uploadedFilePaths: string[];
  images: ReadonlyArray<
    Pick<QueuedImageAttachment, "name" | "sizeBytes" | "uploadedWorkspacePath" | "annotatedNote">
  >;
  videos?: ReadonlyArray<
    Pick<
      QueuedVideoAttachment,
      "name" | "sizeBytes" | "durationSec" | "uploadedWorkspacePath"
    >
  >;
  audioResults: ReadonlyArray<ResolvedAudioTranscript>;
}

/**
 * Bundles typed text, context tags, uploaded workspace files, staged images,
 * and one or more voice notes / uploaded audio clips into one clean prompt
 * dispatched only when the user explicitly clicks Send.
 */
export function buildMultiAttachmentPromptBundle(input: MultiAttachmentPromptInput): string {
  const prefixTokens: string[] = [];
  const seen = new Set<string>();

  for (const label of input.tagLabels) {
    const trimmed = label.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      prefixTokens.push(trimmed);
    }
  }

  for (const filePath of input.uploadedFilePaths) {
    const cleanPath = filePath.trim();
    if (!cleanPath) continue;
    const mention = `@${cleanPath.split("/").pop() ?? cleanPath}`;
    if (!seen.has(mention)) {
      seen.add(mention);
      prefixTokens.push(mention);
    }
  }

  const sections: string[] = [];
  const cleanDraft = input.draftText.trim();
  if (cleanDraft) {
    sections.push(cleanDraft);
  }

  if (input.audioResults.length > 0) {
    const audioLines = input.audioResults.map((item) => {
      const kept = getClipKeptDuration(item);
      const trimmed = isClipTrimmed(item);
      const range = `${formatVoiceDuration(item.trimStartSec)}–${formatVoiceDuration(item.trimEndSec)}`;
      const tag = item.source === "recorded" ? item.label : `Audio: ${item.label}`;
      if (item.transcript && item.transcript.trim()) {
        const suffix = trimmed ? ` (trimmed ${range})` : "";
        return input.audioResults.length === 1 && !cleanDraft
          ? item.transcript.trim()
          : `[${tag}${suffix}] ${item.transcript.trim()}`;
      }
      return `[${tag} · ${formatVoiceDuration(kept)}${trimmed ? `, range ${range}` : ""}]`;
    });
    sections.push(audioLines.join("\n"));
  }

  if (input.images.length > 0) {
    const imgSummary = input.images
      .map((img) => {
        const loc = img.uploadedWorkspacePath ? ` at @${img.uploadedWorkspacePath}` : "";
        const note = img.annotatedNote ? ` · ${img.annotatedNote}` : "";
        return `[Image: ${img.name} (${formatAttachmentBytes(img.sizeBytes)})${loc}${note}]`;
      })
      .join(" ");
    sections.push(imgSummary);
  }

  if (input.videos && input.videos.length > 0) {
    const vidSummary = input.videos
      .map((vid) => {
        const dur =
          typeof vid.durationSec === "number" && vid.durationSec > 0
            ? ` · ${formatVoiceDuration(vid.durationSec)}`
            : "";
        const loc = vid.uploadedWorkspacePath ? ` at @${vid.uploadedWorkspacePath}` : "";
        return `[Video: ${vid.name} (${formatAttachmentBytes(vid.sizeBytes)}${dur})${loc}]`;
      })
      .join(" ");
    sections.push(vidSummary);
  }

  const prefix = prefixTokens.length > 0 ? `${prefixTokens.join(" ")} ` : "";
  const body = sections.join("\n").trim();
  return `${prefix}${body}`.trim();
}

export function getTotalQueuedAttachmentCount(counts: {
  audioCount: number;
  imageCount: number;
  videoCount?: number;
  fileCount: number;
  tagCount: number;
}): number {
  return (
    counts.audioCount +
    counts.imageCount +
    (counts.videoCount ?? 0) +
    counts.fileCount +
    counts.tagCount
  );
}
