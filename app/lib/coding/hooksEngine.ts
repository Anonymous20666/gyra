import fs from "node:fs";
import path from "node:path";
import { classifyCommandRisk } from "./approvals";
import { appendAuditEvent } from "./runtimeDb";
import { resolveProjectRoot, runVpsShellCommand, sanitizeProjectSlug } from "./vpsFs";

export type HookLifecycleEvent = "preToolUse" | "postToolUse" | "postEdit" | "preCommit";

export interface WorkspaceHookSpec {
  id?: string;
  /** Optional regex or exact tool name filter (e.g. "write_file|edit_file" or "*") */
  matcher?: string;
  /** Shell command to run inside the isolated workspace */
  command: string;
  /** Timeout in ms (default 15s, max 45s) */
  timeoutMs?: number;
  /** If true and preToolUse hook exits non-zero, blocks the tool execution */
  blocking?: boolean;
}

export interface WorkspaceHooksConfig {
  preToolUse?: WorkspaceHookSpec[];
  postToolUse?: WorkspaceHookSpec[];
  postEdit?: WorkspaceHookSpec[];
  preCommit?: WorkspaceHookSpec[];
}

export interface HookExecutionSummary {
  event: HookLifecycleEvent;
  ran: number;
  blocked: boolean;
  blockReason?: string;
  outputs: Array<{ command: string; exitCode: number; output: string; skippedReason?: string }>;
}

export function readWorkspaceHooksConfig(rawSlug: string): WorkspaceHooksConfig | null {
  const slug = sanitizeProjectSlug(rawSlug);
  const fp = path.join(resolveProjectRoot(slug), ".gyra", "hooks.json");
  if (!fs.existsSync(fp)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(fp, "utf8")) as WorkspaceHooksConfig;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function matchesHook(matcher: string | undefined, target: string): boolean {
  if (!matcher || matcher === "*") return true;
  try {
    return new RegExp(`^(?:${matcher})$`, "i").test(target);
  } catch {
    return matcher.toLowerCase() === target.toLowerCase();
  }
}

/**
 * Executes configured `.gyra/hooks.json` lifecycle hooks with command risk validation,
 * workspace sandboxing, bounded timeouts, and unified SQLite audit logging.
 */
export async function runWorkspaceHooks(params: {
  slug: string;
  event: HookLifecycleEvent;
  toolName: string;
  autonomy: "supervised" | "balanced" | "autonomous";
  filePath?: string;
  taskId?: string;
  conversationId?: string;
  userId?: string;
}): Promise<HookExecutionSummary> {
  const slug = sanitizeProjectSlug(params.slug);
  const cfg = readWorkspaceHooksConfig(slug);
  const hooks = cfg?.[params.event];
  if (!Array.isArray(hooks) || hooks.length === 0) {
    return { event: params.event, ran: 0, blocked: false, outputs: [] };
  }

  const matched = hooks
    .filter((h) => h && typeof h.command === "string" && h.command.trim() && matchesHook(h.matcher, params.toolName))
    .slice(0, 6);

  if (matched.length === 0) {
    return { event: params.event, ran: 0, blocked: false, outputs: [] };
  }

  const outputs: HookExecutionSummary["outputs"] = [];
  let blocked = false;
  let blockReason: string | undefined;

  for (const hook of matched) {
    const cmd = hook.command
      .trim()
      .replace(/\$GYRA_TOOL/g, params.toolName)
      .replace(/\$GYRA_FILE/g, params.filePath ?? "");

    const risk = classifyCommandRisk(cmd, params.autonomy);
    if (risk.blocked || (risk.requiresApproval && params.autonomy !== "autonomous")) {
      const reason = risk.blocked
        ? `Hook command blocked by security policy: ${risk.reason}`
        : `High-risk hook command skipped (requires autonomous mode or manual approval): ${risk.reason}`;
      outputs.push({ command: cmd, exitCode: 126, output: reason, skippedReason: reason });
      appendAuditEvent({
        taskId: params.taskId,
        conversationId: params.conversationId,
        projectSlug: slug,
        userId: params.userId,
        category: "hook",
        action: `${params.event}:${params.toolName}`,
        status: "blocked",
        summary: reason,
        details: { command: cmd },
      });
      continue;
    }

    const timeoutMs = Math.min(45_000, Math.max(2_000, hook.timeoutMs ?? 15_000));
    const res = await runVpsShellCommand(slug, cmd, { timeoutMs });
    const combined = [res.stdout, res.stderr].filter(Boolean).join("\n").trim().slice(0, 2_000);
    outputs.push({ command: cmd, exitCode: res.exitCode, output: combined });

    appendAuditEvent({
      taskId: params.taskId,
      conversationId: params.conversationId,
      projectSlug: slug,
      userId: params.userId,
      category: "hook",
      action: `${params.event}:${params.toolName}`,
      status: res.exitCode === 0 ? "ok" : "error",
      summary: `Hook "${cmd.slice(0, 80)}" exited ${res.exitCode}`,
      details: { command: cmd, exitCode: res.exitCode, output: combined.slice(0, 800) },
    });

    if (res.exitCode !== 0 && (params.event === "preToolUse" || params.event === "preCommit") && hook.blocking !== false) {
      blocked = true;
      blockReason = `Blocked by ${params.event} hook ("${cmd.slice(0, 80)}", exit ${res.exitCode}): ${combined.slice(0, 400)}`;
      break;
    }
  }

  return {
    event: params.event,
    ran: outputs.length,
    blocked,
    blockReason,
    outputs,
  };
}
