import type { QueuedTextFileAttachment } from "./composerAttachments";
import type { ActiveQuestionFlow } from "./prototypeEngine";

export interface PersistedLinkPreviewRecord {
  id: string;
  url: string;
  title: string;
  domain: string;
  description?: string;
  image?: string;
  siteName?: string;
  customTitle?: boolean;
}

export interface PersistedComposerTag {
  id: string;
  kind: "file" | "slash" | "context";
  label: string;
  detail: string;
}

export interface PersistedImageRecord {
  id: string;
  name: string;
  sizeBytes: number;
  mimeType: string;
  blob: Blob;
}

export interface PersistedVideoRecord {
  id: string;
  name: string;
  sizeBytes: number;
  mimeType: string;
  durationSec: number | null;
  width: number | null;
  height: number | null;
  posterDataUrl: string | null;
  uploadedWorkspacePath?: string;
  uploadStatus: "uploading" | "ready" | "error";
  uploadProgress: number;
  blob: Blob;
}

export interface PersistedAudioClipRecord {
  id: string;
  label: string;
  source: "recorded" | "uploaded";
  blob: Blob | null;
  peaks: number[];
  durationSec: number;
  trimStartSec: number;
  trimEndSec: number;
  liveTranscript: string;
}

export interface PersistedComposerDraft {
  key: string;
  updatedAt: number;
  draft: string;
  tags: PersistedComposerTag[];
  files: QueuedTextFileAttachment[];
  images: PersistedImageRecord[];
  videos: PersistedVideoRecord[];
  audioClips: PersistedAudioClipRecord[];
  activeAudioId: string | null;
  links?: PersistedLinkPreviewRecord[];
}

const DB_NAME = "gyra_composer_drafts_v1";
const STORE_NAME = "drafts";
const DB_VERSION = 1;
const TEXT_PREFIX = "gyra_composer_text_v1:";
const QFLOW_PREFIX = "gyra_qflow_v1:";

export function saveQuestionFlowSync(key: string, flow: ActiveQuestionFlow | null): void {
  if (typeof window === "undefined") return;
  try {
    const cleanKey = `${QFLOW_PREFIX}${key || "default"}`;
    if (!flow || !Array.isArray(flow.questions) || flow.questions.length === 0) {
      window.localStorage.removeItem(cleanKey);
      return;
    }
    window.localStorage.setItem(cleanKey, JSON.stringify(flow));
  } catch {
    // ignore storage quota errors
  }
}

export function loadQuestionFlowSync(key: string): ActiveQuestionFlow | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${QFLOW_PREFIX}${key || "default"}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActiveQuestionFlow> | null;
    if (!parsed || !Array.isArray(parsed.questions) || parsed.questions.length === 0) {
      return null;
    }
    return {
      id: typeof parsed.id === "string" ? parsed.id : `qflow-${Date.now()}`,
      title: typeof parsed.title === "string" ? parsed.title : "Clarification",
      submitLabel: typeof parsed.submitLabel === "string" ? parsed.submitLabel : undefined,
      questions: parsed.questions,
      currentIndex:
        typeof parsed.currentIndex === "number"
          ? Math.max(0, Math.min(parsed.questions.length - 1, parsed.currentIndex))
          : 0,
      answers:
        parsed.answers && typeof parsed.answers === "object"
          ? (parsed.answers as Record<string, string | string[]>)
          : {},
      customDrafts:
        parsed.customDrafts && typeof parsed.customDrafts === "object"
          ? (parsed.customDrafts as Record<string, string>)
          : {},
    };
  } catch {
    return null;
  }
}

function textStorageKey(key: string): string {
  return `${TEXT_PREFIX}${key || "default"}`;
}

/**
 * Synchronous localStorage mirror for instant 0ms recovery of typed text and tags
 * even if the tab crashes or reloads immediately after a keystroke.
 */
export function saveComposerTextSync(
  key: string,
  draft: string,
  tags: PersistedComposerTag[],
): void {
  if (typeof window === "undefined") return;
  try {
    const cleanKey = textStorageKey(key);
    if (!draft && tags.length === 0) {
      window.localStorage.removeItem(cleanKey);
      return;
    }
    window.localStorage.setItem(
      cleanKey,
      JSON.stringify({
        draft,
        tags,
        updatedAt: Date.now(),
      }),
    );
  } catch {
    // localStorage quota or private browsing restriction
  }
}

export function loadComposerTextSync(
  key: string,
): { draft: string; tags: PersistedComposerTag[] } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(textStorageKey(key));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      draft?: unknown;
      tags?: unknown;
    };
    return {
      draft: typeof parsed.draft === "string" ? parsed.draft : "",
      tags: Array.isArray(parsed.tags)
        ? (parsed.tags as PersistedComposerTag[]).filter(
            (t) => t && typeof t.id === "string" && typeof t.label === "string",
          )
        : [],
    };
  } catch {
    return null;
  }
}

export function clearComposerTextSync(key: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(textStorageKey(key));
  } catch {
    // ignore
  }
}

function openDraftDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || typeof window.indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "key" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveComposerDraftIdb(record: PersistedComposerDraft): Promise<void> {
  const db = await openDraftDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const isEmpty =
        !record.draft &&
        record.tags.length === 0 &&
        record.files.length === 0 &&
        record.images.length === 0 &&
        record.videos.length === 0 &&
        record.audioClips.length === 0 &&
        (record.links?.length ?? 0) === 0;
      if (isEmpty) {
        store.delete(record.key);
      } else {
        store.put(record);
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function loadComposerDraftIdb(key: string): Promise<PersistedComposerDraft | null> {
  const db = await openDraftDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        const result = req.result as PersistedComposerDraft | undefined;
        db.close();
        resolve(result ?? null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function clearComposerDraftIdb(key: string): Promise<void> {
  clearComposerTextSync(key);
  const db = await openDraftDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}
