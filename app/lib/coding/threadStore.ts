import fs from "node:fs";
import path from "node:path";
import { VPS_WORKSPACES_ROOT, sanitizeProjectSlug } from "@/app/lib/coding/vpsFs";

const THREADS_DIR = path.join(VPS_WORKSPACES_ROOT, ".gyra-threads");

export interface PersistedProjectThreads {
  conversations: unknown[] | null;
  settings: Record<string, unknown> | null;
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
    return {
      conversations: Array.isArray(data.conversations) ? data.conversations : null,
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
      ? payload.conversations.slice(0, 40)
      : existing.conversations ?? [],
    settings: payload.settings ?? existing.settings ?? null,
  };
  fs.writeFileSync(fp, JSON.stringify(next), { mode: 0o600 });
}
