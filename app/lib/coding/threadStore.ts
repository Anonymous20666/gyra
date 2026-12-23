import fs from "node:fs";
import path from "node:path";
import { VPS_WORKSPACES_ROOT, sanitizeProjectSlug } from "@/app/lib/coding/vpsFs";

const THREADS_DIR = path.join(VPS_WORKSPACES_ROOT, ".gyra-threads");

export interface PersistedProjectThreads {
  conversations: unknown[] | null;
  settings: Record<string, unknown> | null;
}

/**
 * Strips heavy ephemeral fields (such as `preTurnSnapshot`, which stores a full copy of
 * every workspace file per turn — bloating single thread files to 3+ MB!) before persisting
 * or sending over the network. Real workspace rollback is handled by Git checkpoints on disk.
 */
function compactRunForStorage(rawRun: unknown): unknown {
  if (!rawRun || typeof rawRun !== "object") return rawRun;
  const run = { ...(rawRun as Record<string, unknown>) };
  // Never store full multi-hundred-KB project snapshots or temporary stream prefixes inside chat thread JSON
  delete run.preTurnSnapshot;
  delete run.preservedTimelinePrefix;

  // Compact oversized tool-output/diff strings inside steps & timelineItems while keeping user prompts & replies 100% intact
  const capField = (val: unknown, maxLen: number): unknown => {
    if (typeof val !== "string" || val.length <= maxLen) return val;
    return `${val.slice(0, maxLen)}\n…[compacted in history]`;
  };

  if (Array.isArray(run.steps)) {
    run.steps = run.steps.map((s) => {
      if (!s || typeof s !== "object") return s;
      const item = { ...(s as Record<string, unknown>) };
      if ("detail" in item) item.detail = capField(item.detail, 2400);
      if ("output" in item) item.output = capField(item.output, 2400);
      if ("diff" in item) item.diff = capField(item.diff, 4000);
      return item;
    });
  }

  if (Array.isArray(run.timelineItems)) {
    run.timelineItems = run.timelineItems.map((t) => {
      if (!t || typeof t !== "object") return t;
      const item = { ...(t as Record<string, unknown>) };
      if ("detail" in item) item.detail = capField(item.detail, 2400);
      if ("output" in item) item.output = capField(item.output, 2400);
      if ("diff" in item) item.diff = capField(item.diff, 4000);
      if ("content" in item && item.kind !== "commentary" && item.kind !== "answer") {
        item.content = capField(item.content, 4000);
      }
      return item;
    });
  }

  if (Array.isArray(run.inlinePreviews)) {
    run.inlinePreviews = run.inlinePreviews.map((p) => {
      if (!p || typeof p !== "object") return p;
      const item = { ...(p as Record<string, unknown>) };
      if ("code" in item) item.code = capField(item.code, 4000);
      if ("diff" in item) item.diff = capField(item.diff, 4000);
      return item;
    });
  }

  if (Array.isArray(run.diffSuggestions)) {
    run.diffSuggestions = run.diffSuggestions.map((d) => {
      if (!d || typeof d !== "object") return d;
      const item = { ...(d as Record<string, unknown>) };
      if ("before" in item) item.before = capField(item.before, 8000);
      if ("after" in item) item.after = capField(item.after, 8000);
      return item;
    });
  }
  return run;
}

export function compactConversationsForStorage(conversations: unknown[]): unknown[] {
  return conversations.slice(0, 40).map((rawConv) => {
    if (!rawConv || typeof rawConv !== "object") return rawConv;
    const conv = { ...(rawConv as Record<string, unknown>) };
    if (Array.isArray(conv.runs)) {
      conv.runs = conv.runs.map(compactRunForStorage);
    }
    return conv;
  });
}

export function threadFilePath(slug: string, userId?: string): string {
  const safe = sanitizeProjectSlug(slug);
  fs.mkdirSync(THREADS_DIR, { recursive: true });
  if (userId) {
    const safeUser = userId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 36);
    if (safeUser) {
      return path.join(THREADS_DIR, `u_${safeUser}__${safe}.json`);
    }
  }
  return path.join(THREADS_DIR, `${safe}.json`);
}

export function readPersistedProjectThreads(
  slug: string,
  userId?: string,
): PersistedProjectThreads {
  const fp = threadFilePath(slug, userId);
  if (!fs.existsSync(fp)) {
    return { conversations: null, settings: null };
  }
  try {
    const data = JSON.parse(fs.readFileSync(fp, "utf8")) as {
      conversations?: unknown[];
      settings?: Record<string, unknown>;
    };
    const compacted = Array.isArray(data.conversations)
      ? compactConversationsForStorage(data.conversations)
      : null;
    return {
      conversations: compacted,
      settings: data.settings ?? null,
    };
  } catch {
    return { conversations: null, settings: null };
  }
}

export function writePersistedProjectThreads(
  slug: string,
  payload: { conversations?: unknown[]; settings?: Record<string, unknown> | null },
  userId?: string,
): void {
  const fp = threadFilePath(slug, userId);
  const existing = readPersistedProjectThreads(slug, userId);
  const next = {
    updatedAt: new Date().toISOString(),
    conversations: Array.isArray(payload.conversations)
      ? compactConversationsForStorage(payload.conversations)
      : existing.conversations ?? [],
    settings: payload.settings ?? existing.settings ?? null,
  };
  fs.writeFileSync(fp, JSON.stringify(next), { mode: 0o600 });
}
