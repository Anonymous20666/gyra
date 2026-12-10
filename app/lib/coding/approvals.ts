// app/lib/coding/approvals.ts
// Disk-synchronized approval queue for actions that modify sensitive project state,
// execute high-risk shell commands, or require supervised operator sign-off.

import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DANGEROUS_PATTERNS } from "./types";

export type ApprovalKind =
  | "write_file"
  | "delete_file"
  | "run_command"
  | "git_commit"
  | "git_discard"
  | "install"
  | "env_secret";

export type ApprovalStatus = "pending" | "approved" | "denied" | "expired";

export interface ApprovalRequest {
  id: string;
  projectSlug?: string;
  kind: ApprovalKind;
  title: string;
  detail: string;
  paths: string[];
  command: string | null;
  createdAt: string;
  status: ApprovalStatus;
  resolvedAt: string | null;
  note: string | null;
}

import os from "node:os";

const MAX_HISTORY = 200;
function resolveApprovalsFile(): string {
  const root =
    process.env.GYRA_WORKSPACES_ROOT?.trim() ||
    (!process.env.VERCEL ? "/srv/workspaces" : path.join(os.tmpdir(), "gyra-workspaces"));
  try {
    fs.mkdirSync(path.join(root, ".gyra-devpack"), { recursive: true });
    return path.join(root, ".gyra-devpack", "approvals.json");
  } catch {
    const fb = path.join(os.tmpdir(), "gyra-workspaces", ".gyra-devpack");
    fs.mkdirSync(fb, { recursive: true });
    return path.join(fb, "approvals.json");
  }
}
const APPROVALS_FILE = resolveApprovalsFile();
const queue = new Map<string, ApprovalRequest>();

function syncFromDisk(): void {
  try {
    if (!fs.existsSync(APPROVALS_FILE)) return;
    const parsed = JSON.parse(fs.readFileSync(APPROVALS_FILE, "utf8")) as ApprovalRequest[];
    if (!Array.isArray(parsed)) return;
    for (const item of parsed) {
      if (item && typeof item.id === "string") {
        queue.set(item.id, item);
      }
    }
  } catch {
    // ignore corrupt disk cache
  }
}

function syncToDisk(): void {
  try {
    fs.mkdirSync(path.dirname(APPROVALS_FILE), { recursive: true });
    const items = [...queue.values()]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, MAX_HISTORY);
    fs.writeFileSync(APPROVALS_FILE, JSON.stringify(items, null, 2), { mode: 0o600 });
  } catch {
    // non-fatal on read-only FS
  }
}

export interface RequestApprovalInput {
  projectSlug?: string;
  kind: ApprovalKind;
  title: string;
  detail?: string;
  paths?: string[];
  command?: string | null;
}

export function classifyCommandRisk(
  command: string,
  autonomy: "supervised" | "balanced" | "autonomous" = "balanced",
): { blocked: boolean; requiresApproval: boolean; reason?: string } {
  const trimmed = command.trim();
  if (!trimmed) return { blocked: true, requiresApproval: false, reason: "Empty command." };

  // Hard host-level blocklist (never permitted even with approval)
  if (
    /\b(shutdown|reboot|poweroff|mkfs|fdisk|dd\s+if=|:\(\)\s*\{)\b/i.test(trimmed) ||
    /(?:^|\s)rm\s+-[a-zA-Z]*r[a-zA-Z]*f?[a-zA-Z]*\s+\/(?:\s|$|\*)/i.test(trimmed) ||
    /\b(cat|less|head|tail|grep|env|printenv)\b[^\n]*(\/var\/opt\/projects\/gyra\/\.env|\/etc\/shadow|\/proc\/1\/environ)/i.test(trimmed)
  ) {
    return {
      blocked: true,
      requiresApproval: false,
      reason: "Command targets restricted host system resources outside the isolated workspace.",
    };
  }

  for (const pattern of DANGEROUS_PATTERNS) {
    if (pattern.test(trimmed)) {
      return {
        blocked: false,
        requiresApproval: true,
        reason: `High-impact command matches safety gate (${pattern.source}).`,
      };
    }
  }

  if (
    /\b(rm\s+-rf|git\s+push\s+--force|git\s+reset\s+--hard|git\s+clean\s+-fd|drop\s+table|truncate\s+table)\b/i.test(
      trimmed,
    )
  ) {
    return {
      blocked: false,
      requiresApproval: true,
      reason: "Destructive workspace or git history modification requires operator approval.",
    };
  }

  if (autonomy === "supervised") {
    const isPureReadOnly = /^(ls|pwd|cat|head|tail|wc|find|rg|grep|git\s+(status|diff|log|branch)|node\s+-v|npm\s+-v|python3?\s+--version)(\s|$)/.test(
      trimmed,
    );
    if (!isPureReadOnly) {
      return {
        blocked: false,
        requiresApproval: true,
        reason: "Supervised autonomy mode gates non-read-only shell commands.",
      };
    }
  }

  return { blocked: false, requiresApproval: false };
}

export function requestApproval(input: RequestApprovalInput): ApprovalRequest {
  syncFromDisk();
  const request: ApprovalRequest = {
    id: randomUUID(),
    projectSlug: input.projectSlug,
    kind: input.kind,
    title: input.title,
    detail: input.detail ?? "",
    paths: input.paths ?? [],
    command: input.command ?? null,
    createdAt: new Date().toISOString(),
    status: "pending",
    resolvedAt: null,
    note: null,
  };

  queue.set(request.id, request);

  if (queue.size > MAX_HISTORY) {
    const oldest = [...queue.values()]
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .slice(0, queue.size - MAX_HISTORY);
    for (const entry of oldest) queue.delete(entry.id);
  }

  syncToDisk();
  return request;
}

export function listApprovals(status?: ApprovalStatus): ApprovalRequest[] {
  syncFromDisk();
  const all = [...queue.values()].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
  return status ? all.filter((entry) => entry.status === status) : all;
}

export function getApproval(id: string): ApprovalRequest | null {
  syncFromDisk();
  return queue.get(id) ?? null;
}

export function resolveApproval(
  id: string,
  approved: boolean,
  note?: string,
): ApprovalRequest | null {
  syncFromDisk();
  const existing = queue.get(id);
  if (!existing) return null;

  const resolved: ApprovalRequest = {
    ...existing,
    status: approved ? "approved" : "denied",
    resolvedAt: new Date().toISOString(),
    note: note ?? null,
  };

  queue.set(id, resolved);
  syncToDisk();
  return resolved;
}

/** Blocks until the user answers, abortSignal cancels, or timeout expires. Never throws. */
export function waitForApproval(
  id: string,
  timeoutMs = 120_000,
  abortSignal?: AbortSignal,
): Promise<ApprovalRequest | null> {
  const startedAt = Date.now();

  return new Promise((resolve) => {
    const tick = () => {
      if (abortSignal?.aborted) {
        const current = getApproval(id);
        if (current && current.status === "pending") {
          resolveApproval(id, false, "Run cancelled by user.");
        }
        resolve(getApproval(id));
        return;
      }
      const current = getApproval(id);
      if (!current) {
        resolve(null);
        return;
      }
      if (current.status !== "pending") {
        resolve(current);
        return;
      }
      if (Date.now() - startedAt >= timeoutMs) {
        const expired: ApprovalRequest = {
          ...current,
          status: "expired",
          resolvedAt: new Date().toISOString(),
          note: "Approval timed out after 120s.",
        };
        queue.set(id, expired);
        syncToDisk();
        resolve(expired);
        return;
      }
      setTimeout(tick, 350);
    };

    tick();
  });
}

export function clearApprovals(): void {
  queue.clear();
  syncToDisk();
}
