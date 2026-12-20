import {
  getPublicIntegrationState,
  listAllPublicIntegrations,
  type IntegrationPermissionLevel,
  type PublicIntegrationState,
} from "./integrationRegistry";
import { appendAuditEvent } from "./runtimeDb";

export interface RoutedToolSelection {
  selectedIntegrations: Array<{
    id: string;
    name: string;
    status: PublicIntegrationState["status"];
    permissionLevel: IntegrationPermissionLevel;
    enabledToolsets: string[];
    relevanceScore: number;
    reason: string;
  }>;
  allowedExternalToolNames: Set<string>;
  recommendedUnconnected: Array<{
    id: string;
    name: string;
    tagline: string;
    missingKeys: string[];
    reason: string;
  }>;
  promptBriefing: string;
}

export interface ToolPermissionCheck {
  allowed: boolean;
  requiresApproval: boolean;
  reason?: string;
}

/**
 * Intelligent Task-Aware Tool Router.
 * Selects ONLY the relevant, enabled, healthy integrations & toolsets for the current
 * user task and workspace stack so the model is never flooded with 100 irrelevant tools.
 */
export function routeIntegrationsForTask(params: {
  prompt: string;
  projectSlug: string;
  framework?: string;
  dependencies?: string[];
  maxActiveIntegrations?: number;
}): RoutedToolSelection {
  const promptLower = (params.prompt || "").toLowerCase();
  const fwLower = (params.framework || "").toLowerCase();
  const depsLower = new Set((params.dependencies ?? []).map((d) => d.toLowerCase()));
  const all = listAllPublicIntegrations(params.projectSlug);
  const maxActive = Math.max(2, Math.min(8, params.maxActiveIntegrations ?? 5));

  const scoredConnected: Array<{
    state: PublicIntegrationState;
    score: number;
    reason: string;
  }> = [];
  const recommendedUnconnected: RoutedToolSelection["recommendedUnconnected"] = [];

  for (const state of all) {
    const { spec } = state;
    let score = 0;
    const reasons: string[] = [];

    // Direct provider mention in prompt gets strongest weight
    if (promptLower.includes(spec.id.replace("_mcp", "")) || promptLower.includes(spec.name.toLowerCase())) {
      score += 10;
      reasons.push("explicitly requested");
    }

    // Keyword intent scoring
    let kwHits = 0;
    for (const kw of spec.routingKeywords) {
      if (promptLower.includes(kw)) {
        kwHits += 1;
        if (kwHits <= 2) reasons.push(`matches "${kw}"`);
      }
    }
    score += Math.min(8, kwHits * 3);

    // Workspace stack & dependency matching
    if (spec.stackTriggers?.some((st) => fwLower.includes(st))) {
      score += 2;
      reasons.push(`fits ${params.framework}`);
    }
    if (spec.id === "supabase" && (depsLower.has("@supabase/supabase-js") || depsLower.has("@supabase/ssr"))) {
      score += 3;
      reasons.push("project uses @supabase");
    }
    if (spec.id === "sentry" && Array.from(depsLower).some((d) => d.startsWith("@sentry/"))) {
      score += 3;
      reasons.push("project uses @sentry");
    }
    if (spec.id === "neon" && depsLower.has("@neondatabase/serverless")) {
      score += 3;
      reasons.push("project uses @neondatabase");
    }

    const isActive = state.enabled && (state.status === "connected" || state.status === "ready_local");
    if (isActive) {
      // Context7 & Security Scanners stay lightweight baseline helpers when score >= 2
      if (score > 0 || spec.id === "context7") {
        scoredConnected.push({
          state,
          score: score > 0 ? score : 1,
          reason: reasons.join(", ") || "baseline version-aware docs",
        });
      }
    } else if (score >= 6) {
      // Only suggest connecting an unconnected provider when the task clearly needs it!
      recommendedUnconnected.push({
        id: spec.id,
        name: spec.name,
        tagline: spec.tagline,
        missingKeys: state.missingRequiredKeys,
        reason: reasons.join(", "),
      });
    }
  }

  scoredConnected.sort((a, b) => b.score - a.score);
  const chosen = scoredConnected.slice(0, maxActive);
  const allowedExternalToolNames = new Set<string>();

  const selectedIntegrations = chosen.map(({ state, score, reason }) => {
    const activeToolsets = state.spec.toolsets.filter((ts) => state.enabledToolsets.includes(ts.id));
    for (const ts of activeToolsets) {
      // Respect read_only policy right at routing time so mutating tools aren't even exposed!
      if (state.permissionLevel === "read_only" && ts.mutating) continue;
      for (const tn of ts.toolNames) allowedExternalToolNames.add(tn);
    }
    return {
      id: state.spec.id,
      name: state.spec.name,
      status: state.status,
      permissionLevel: state.permissionLevel,
      enabledToolsets: activeToolsets.map((ts) => ts.id),
      relevanceScore: score,
      reason,
    };
  });

  const briefingLines: string[] = [];
  if (selectedIntegrations.length > 0) {
    briefingLines.push("ACTIVE TASK-ROUTED INTEGRATIONS:");
    for (const item of selectedIntegrations) {
      briefingLines.push(
        `- ${item.name} [${item.status}, policy=${item.permissionLevel}, toolsets=${item.enabledToolsets.join(",")}] (${item.reason})`,
      );
    }
  }
  if (recommendedUnconnected.length > 0) {
    briefingLines.push(
      "UNCONNECTED INTEGRATIONS RELEVANT TO THIS TASK (do NOT pretend they are connected; call request_integration_auth if needed):",
    );
    for (const rec of recommendedUnconnected.slice(0, 3)) {
      briefingLines.push(
        `- ${rec.name} (${rec.id}): ${rec.tagline}${rec.missingKeys.length ? ` — needs ${rec.missingKeys.join(", ")}` : ""}`,
      );
    }
  }

  return {
    selectedIntegrations,
    allowedExternalToolNames,
    recommendedUnconnected: recommendedUnconnected.slice(0, 3),
    promptBriefing: briefingLines.join("\n"),
  };
}

/**
 * Enforces per-integration connection status, enabled toolset check, and permission level
 * before invoking any external adapter or MCP tool.
 */
export function checkIntegrationToolPermission(
  integrationId: string,
  toolName: string,
  isMutating: boolean,
): ToolPermissionCheck {
  const state = getPublicIntegrationState(integrationId);
  if (!state) {
    return { allowed: false, requiresApproval: false, reason: `Unknown integration "${integrationId}".` };
  }
  if (!state.enabled || (state.status !== "connected" && state.status !== "ready_local")) {
    return {
      allowed: false,
      requiresApproval: false,
      reason: `Integration "${state.spec.name}" is ${state.statusLabel} (${state.statusDetail}). Ask the user to connect it in Integration Manager.`,
    };
  }
  const owningToolset = state.spec.toolsets.find((ts) => ts.toolNames.includes(toolName));
  if (owningToolset && !state.enabledToolsets.includes(owningToolset.id)) {
    return {
      allowed: false,
      requiresApproval: false,
      reason: `Toolset "${owningToolset.label}" is disabled for ${state.spec.name}.`,
    };
  }
  const mutates = isMutating || Boolean(owningToolset?.mutating);
  if (mutates && state.permissionLevel === "read_only") {
    return {
      allowed: false,
      requiresApproval: false,
      reason: `${state.spec.name} is set to Read-Only permission. Change permission in Integration Manager to allow write actions.`,
    };
  }
  if (mutates && state.permissionLevel === "ask_before_write") {
    return { allowed: true, requiresApproval: true };
  }
  return { allowed: true, requiresApproval: false };
}

/**
 * Executes an integration call with bounded timeout, automatic retry on transient HTTP/network
 * failures (429/502/503/timeout), and unified SQLite audit logging.
 */
export async function executeWithIntegrationGuard<T>(params: {
  integrationId: string;
  action: string;
  projectSlug?: string;
  taskId?: string;
  conversationId?: string;
  timeoutMs?: number;
  maxRetries?: number;
  fn: () => Promise<T>;
}): Promise<T> {
  const timeoutMs = Math.max(3_000, Math.min(60_000, params.timeoutMs ?? 20_000));
  const maxRetries = Math.max(0, Math.min(2, params.maxRetries ?? 1));
  const started = Date.now();
  let lastErr: unknown = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const result = await Promise.race([
        params.fn(),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`${params.integrationId}.${params.action} timed out after ${timeoutMs}ms`)), timeoutMs),
        ),
      ]);
      appendAuditEvent({
        taskId: params.taskId,
        conversationId: params.conversationId,
        projectSlug: params.projectSlug,
        category: "tool",
        action: `integration:${params.integrationId}:${params.action}`,
        status: "ok",
        summary: `${params.integrationId} · ${params.action} succeeded in ${Date.now() - started}ms`,
        details: { integrationId: params.integrationId, durationMs: Date.now() - started, attempts: attempt + 1 },
      });
      return result;
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const transient = /429|502|503|504|timed out|ECONNRESET|fetch failed/i.test(msg);
      if (transient && attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 900 * (attempt + 1)));
        continue;
      }
      appendAuditEvent({
        taskId: params.taskId,
        conversationId: params.conversationId,
        projectSlug: params.projectSlug,
        category: "tool",
        action: `integration:${params.integrationId}:${params.action}`,
        status: "error",
        summary: `${params.integrationId} · ${params.action} failed: ${msg.slice(0, 260)}`,
        details: { integrationId: params.integrationId, durationMs: Date.now() - started, attempts: attempt + 1 },
      });
      throw err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("Integration execution failed.");
}

/**
 * Safely executes independent read-only tool operations in parallel (capped concurrency 4).
 */
export async function runReadOnlyBatchInParallel<T>(
  tasks: Array<{ id: string; run: () => Promise<T> }>,
  maxConcurrency = 4,
): Promise<Array<{ id: string; ok: boolean; value?: T; error?: string }>> {
  const results: Array<{ id: string; ok: boolean; value?: T; error?: string }> = [];
  let cursor = 0;
  const cap = Math.max(1, Math.min(4, maxConcurrency));
  const worker = async () => {
    while (cursor < tasks.length) {
      const idx = cursor++;
      const item = tasks[idx];
      try {
        const value = await item.run();
        results[idx] = { id: item.id, ok: true, value };
      } catch (err) {
        results[idx] = {
          id: item.id,
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(cap, tasks.length) }, () => worker()));
  return results;
}
