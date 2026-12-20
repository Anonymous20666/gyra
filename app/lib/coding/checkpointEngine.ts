import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import {
  createGitCheckpoint,
  ensureLocalGitRepo,
  listGitCheckpoints,
  type GitCheckpointRecord,
} from "./gitSafety";
import { appendAuditEvent } from "./runtimeDb";
import { invalidateWorkspaceLspCache } from "./lspIntel";
import { invalidateIndexedFile } from "./repoIndex";
import { resolveProjectRoot, sanitizeProjectSlug } from "./vpsFs";

const execFileAsync = promisify(execFile);

export interface CheckpointMetaExtended extends GitCheckpointRecord {
  taskId?: string;
  conversationId?: string;
  touchedFiles?: string[];
}

export interface CheckpointDiffFile {
  path: string;
  status: "modified" | "added_since_checkpoint" | "deleted_since_checkpoint";
  isBinary: boolean;
  additions: number;
  deletions: number;
  diff: string;
  /** True when the file changed since checkpoint creation AND was not recorded in this turn's touchedFiles */
  userModifiedUnrelated: boolean;
}

export interface CheckpointDiffPreview {
  checkpoint: CheckpointMetaExtended;
  files: CheckpointDiffFile[];
  totalChanged: number;
  unrelatedUserEditCount: number;
}

export interface SafeCheckpointRestoreResult {
  checkpoint: CheckpointMetaExtended;
  restoredFiles: string[];
  removedFiles: string[];
  preservedUserFiles: string[];
}

function buildGitEnv(extra?: Record<string, string | undefined>): NodeJS.ProcessEnv {
  return {
    NODE_ENV: process.env.NODE_ENV ?? "production",
    PATH: process.env.PATH || "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
    HOME: process.env.HOME || "/tmp",
    LANG: process.env.LANG || "C.UTF-8",
    GIT_TERMINAL_PROMPT: "0",
    ...(extra ?? {}),
  };
}

function extendedMetaPath(root: string): string {
  return path.join(root, ".git", "gyra-checkpoints-ext.json");
}

function readExtendedMeta(
  root: string,
): Record<string, { taskId?: string; conversationId?: string; touchedFiles?: string[] }> {
  const fp = extendedMetaPath(root);
  if (!fs.existsSync(fp)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(fp, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeExtendedMeta(
  root: string,
  map: Record<string, { taskId?: string; conversationId?: string; touchedFiles?: string[] }>,
): void {
  const fp = extendedMetaPath(root);
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  fs.writeFileSync(fp, JSON.stringify(map, null, 2), { mode: 0o600 });
}

export async function createTurnCheckpoint(
  rawSlug: string,
  opts?: { taskId?: string; label?: string; conversationId?: string; userId?: string },
): Promise<CheckpointMetaExtended> {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  const base = await createGitCheckpoint(slug, opts?.label || "Pre-turn auto checkpoint");
  const ext = readExtendedMeta(root);
  ext[base.id] = {
    taskId: opts?.taskId,
    conversationId: opts?.conversationId,
    touchedFiles: [],
  };
  writeExtendedMeta(root, ext);

  appendAuditEvent({
    taskId: opts?.taskId,
    conversationId: opts?.conversationId,
    projectSlug: slug,
    userId: opts?.userId,
    category: "checkpoint",
    action: "create_checkpoint",
    status: "ok",
    summary: `Created checkpoint ${base.id} (${base.label}, ${base.fileCount} files)`,
    details: { checkpointId: base.id, commitSha: base.commitSha, treeSha: base.treeSha },
  });

  return { ...base, taskId: opts?.taskId, conversationId: opts?.conversationId, touchedFiles: [] };
}

export function recordCheckpointTouchedFile(
  rawSlug: string,
  checkpointId: string,
  relPath: string,
): void {
  if (!checkpointId || !relPath) return;
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  const clean = relPath.replace(/^\/+/, "");
  const ext = readExtendedMeta(root);
  const entry = ext[checkpointId] ?? { touchedFiles: [] };
  const list = Array.isArray(entry.touchedFiles) ? entry.touchedFiles : [];
  if (!list.includes(clean)) {
    list.push(clean);
    entry.touchedFiles = list.slice(0, 200);
    ext[checkpointId] = entry;
    writeExtendedMeta(root, ext);
  }
}

export function listWorkspaceCheckpoints(rawSlug: string): CheckpointMetaExtended[] {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  const list = listGitCheckpoints(slug);
  const ext = readExtendedMeta(root);
  return list
    .map((cp) => ({
      ...cp,
      taskId: ext[cp.id]?.taskId,
      conversationId: ext[cp.id]?.conversationId,
      touchedFiles: ext[cp.id]?.touchedFiles ?? [],
    }))
    .reverse();
}

function isSafeWorkspaceRel(rel: string): boolean {
  if (!rel || rel.includes("..") || rel.startsWith("/")) return false;
  if (rel.startsWith(".git/") || rel === ".git") return false;
  if (rel.startsWith(".env") || rel.startsWith(".gyra/vault")) return false;
  return true;
}

/**
 * Generates an accurate per-file diff preview between a saved Git tree checkpoint
 * and the current working tree, flagging any files edited outside the turn's touched set.
 */
export async function previewCheckpointDiff(
  rawSlug: string,
  checkpointId: string,
): Promise<CheckpointDiffPreview> {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  await ensureLocalGitRepo(slug);

  const list = listWorkspaceCheckpoints(slug);
  const target = list.find((c) => c.id === checkpointId || c.commitSha.startsWith(checkpointId));
  if (!target) {
    throw new Error(`Checkpoint "${checkpointId}" not found in ${slug}.`);
  }

  const tmpIndex = path.join(root, ".git", `gyra-diff-idx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
  const env = buildGitEnv({ GIT_INDEX_FILE: tmpIndex });

  try {
    // Snapshot current working tree into temporary index to compare directly against checkpoint treeSha
    await execFileAsync("git", ["add", "-A"], { cwd: root, env, timeout: 15_000 });
    const { stdout: curTreeOut } = await execFileAsync("git", ["write-tree"], {
      cwd: root,
      env,
      timeout: 10_000,
    });
    const currentTreeSha = curTreeOut.trim();

    // Name-status diff from checkpoint -> current workspace
    const { stdout: nameStatusRaw } = await execFileAsync(
      "git",
      ["diff-tree", "-r", "--name-status", target.treeSha, currentTreeSha],
      { cwd: root, env: buildGitEnv(), timeout: 10_000, maxBuffer: 2_000_000 },
    );

    const touchedSet = new Set(target.touchedFiles ?? []);
    const hasTouchedTracking = touchedSet.size > 0;
    const files: CheckpointDiffFile[] = [];

    const lines = nameStatusRaw
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);

    for (const line of lines.slice(0, 120)) {
      const parts = line.split("\t");
      const code = (parts[0] || "M").trim();
      const rel = (parts[1] || "").trim();
      if (!isSafeWorkspaceRel(rel)) continue;

      const status: CheckpointDiffFile["status"] =
        code.startsWith("A")
          ? "added_since_checkpoint"
          : code.startsWith("D")
            ? "deleted_since_checkpoint"
            : "modified";

      const { stdout: fileDiff } = await execFileAsync(
        "git",
        ["diff", "--no-color", "-U3", target.treeSha, currentTreeSha, "--", rel],
        { cwd: root, env: buildGitEnv(), timeout: 6_000, maxBuffer: 512_000 },
      ).catch(() => ({ stdout: "" }));

      const isBinary = /Binary files .* differ/i.test(fileDiff);
      let additions = 0;
      let deletions = 0;
      if (!isBinary) {
        for (const dl of fileDiff.split("\n")) {
          if (dl.startsWith("+") && !dl.startsWith("+++")) additions += 1;
          else if (dl.startsWith("-") && !dl.startsWith("---")) deletions += 1;
        }
      }

      const userModifiedUnrelated = hasTouchedTracking && !touchedSet.has(rel);
      files.push({
        path: rel,
        status,
        isBinary,
        additions,
        deletions,
        diff: isBinary ? "(Binary file changed — lossless byte restore supported)" : fileDiff.slice(0, 6_000),
        userModifiedUnrelated,
      });
    }

    return {
      checkpoint: target,
      files,
      totalChanged: files.length,
      unrelatedUserEditCount: files.filter((f) => f.userModifiedUnrelated).length,
    };
  } finally {
    if (fs.existsSync(tmpIndex)) fs.rmSync(tmpIndex, { force: true });
  }
}

/**
 * Safely restores selected files (or all turn-touched files) from a checkpoint's exact Git tree,
 * preserving binary files, >260KB files, and unrelated user edits unless explicitly selected.
 */
export async function restoreCheckpointSafe(
  rawSlug: string,
  checkpointId: string,
  opts?: {
    selectedFiles?: string[];
    preserveUnrelatedUserEdits?: boolean;
    taskId?: string;
    conversationId?: string;
    userId?: string;
  },
): Promise<SafeCheckpointRestoreResult> {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  const preview = await previewCheckpointDiff(slug, checkpointId);
  const target = preview.checkpoint;

  const preserveUnrelated = opts?.preserveUnrelatedUserEdits !== false;
  const explicitSet =
    Array.isArray(opts?.selectedFiles) && opts.selectedFiles.length > 0
      ? new Set(opts.selectedFiles.map((f) => f.replace(/^\/+/, "")))
      : null;

  const filesToProcess: CheckpointDiffFile[] = [];
  const preservedUserFiles: string[] = [];

  for (const item of preview.files) {
    if (explicitSet) {
      if (explicitSet.has(item.path)) {
        filesToProcess.push(item);
      } else {
        preservedUserFiles.push(item.path);
      }
    } else if (preserveUnrelated && item.userModifiedUnrelated) {
      preservedUserFiles.push(item.path);
    } else {
      filesToProcess.push(item);
    }
  }

  const restoredFiles: string[] = [];
  const removedFiles: string[] = [];
  const tmpIndex = path.join(root, ".git", `gyra-sel-restore-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
  const env = buildGitEnv({ GIT_INDEX_FILE: tmpIndex });

  try {
    const toCheckout: string[] = [];
    for (const item of filesToProcess) {
      if (!isSafeWorkspaceRel(item.path)) continue;
      if (item.status === "added_since_checkpoint") {
        const abs = path.resolve(root, item.path);
        if (abs.startsWith(root + path.sep) && fs.existsSync(abs)) {
          fs.rmSync(abs, { force: true });
          removedFiles.push(item.path);
          invalidateIndexedFile(slug, item.path);
        }
      } else {
        toCheckout.push(item.path);
      }
    }

    if (toCheckout.length > 0) {
      await execFileAsync("git", ["read-tree", target.treeSha], { cwd: root, env, timeout: 10_000 });
      await execFileAsync("git", ["checkout-index", "-f", "--", ...toCheckout], {
        cwd: root,
        env,
        timeout: 15_000,
      });
      for (const rel of toCheckout) {
        restoredFiles.push(rel);
        invalidateIndexedFile(slug, rel);
      }
    }

    invalidateWorkspaceLspCache(slug);
  } finally {
    if (fs.existsSync(tmpIndex)) fs.rmSync(tmpIndex, { force: true });
  }

  appendAuditEvent({
    taskId: opts?.taskId,
    conversationId: opts?.conversationId,
    projectSlug: slug,
    userId: opts?.userId,
    category: "checkpoint",
    action: "restore_checkpoint_safe",
    status: "ok",
    summary: `Restored ${restoredFiles.length} file(s), removed ${removedFiles.length}, preserved ${preservedUserFiles.length} unrelated file(s) from ${target.id}`,
    details: {
      checkpointId: target.id,
      restoredFiles,
      removedFiles,
      preservedUserFiles,
    },
  });

  return {
    checkpoint: target,
    restoredFiles,
    removedFiles,
    preservedUserFiles,
  };
}
