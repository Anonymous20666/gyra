import type { WorkspaceAuthContext } from "./authGuard";
import {
  assertConversationProjectAccess,
  canUserAccessProject,
  getConversationWorkspace,
  getProjectOwner,
  sanitizeConversationId,
  sanitizeProjectSlug,
} from "./vpsFs";

export interface WorkspaceAccessCheckResult {
  ok: boolean;
  status: number;
  error?: string;
  slug?: string;
  conversationId?: string;
}

/**
 * Single source of truth for multi-user + conversation-level workspace isolation.
 * Enforces:
 *   1. Share token `scopedProject` cannot escape its bound project or mutate.
 *   2. User-level ownership (`canUserAccessProject` & `getProjectOwner`) blocks cross-user access.
 *   3. Conversation-level sandbox boundary (`assertConversationProjectAccess`) blocks cross-conversation access.
 */
export function assertWorkspaceAccess(
  auth: WorkspaceAuthContext,
  params: {
    projectSlug?: string | null;
    conversationId?: string | null;
    requireMutate?: boolean;
    allowCrossConversation?: boolean;
    autoAttachIfUnowned?: boolean;
  },
): WorkspaceAccessCheckResult {
  if (params.requireMutate && !auth.canMutate) {
    return {
      ok: false,
      status: 403,
      error: "Read-only session: mutations are not permitted.",
    };
  }

  const slug = params.projectSlug ? sanitizeProjectSlug(params.projectSlug) : "";
  const convId = sanitizeConversationId(params.conversationId);

  // 1. Enforce share-token project boundary strictly
  if (auth.scopedProject) {
    const scoped = sanitizeProjectSlug(auth.scopedProject);
    if (slug && slug !== scoped) {
      return {
        ok: false,
        status: 403,
        error: `Share link is strictly scoped to workspace "${scoped}".`,
      };
    }
    if (params.requireMutate) {
      return {
        ok: false,
        status: 403,
        error: "Shared preview links are read-only.",
      };
    }
    return { ok: true, status: 200, slug: scoped, conversationId: convId };
  }

  // 2. Enforce multi-user project ownership
  if (slug) {
    if (auth.userId) {
      if (!canUserAccessProject(auth.userId, slug)) {
        return {
          ok: false,
          status: 403,
          error: `Access denied: workspace "${slug}" belongs to another account.`,
        };
      }
    } else if (auth.authMethod !== "internal") {
      // Unbound session cookie cannot access a project explicitly owned by an authenticated user
      const owner = getProjectOwner(slug);
      if (owner) {
        return {
          ok: false,
          status: 403,
          error: `Sign in as the workspace owner to access "${slug}".`,
        };
      }
    }
  }

  // 3. Enforce conversation-level ownership & sandbox isolation
  if (convId && convId !== "all") {
    const convRec = getConversationWorkspace(convId, undefined, { createIfMissing: false });
    if (convRec && auth.userId && convRec.ownerUserId && convRec.ownerUserId !== auth.userId) {
      return {
        ok: false,
        status: 403,
        error: `Access denied: conversation "${convId}" belongs to another account.`,
      };
    }
    if (slug) {
      try {
        assertConversationProjectAccess(convId, slug, {
          allowCrossProject: params.allowCrossConversation,
          autoAttachIfUnowned: params.autoAttachIfUnowned,
        });
      } catch (err) {
        return {
          ok: false,
          status: 403,
          error: err instanceof Error ? err.message : "Conversation isolation boundary violated.",
        };
      }
    }
  }

  return { ok: true, status: 200, slug: slug || undefined, conversationId: convId || undefined };
}

/**
 * Enforces owner & workspace access on a durable agent task record.
 */
export function assertTaskAccess(
  auth: WorkspaceAuthContext,
  task: { userId?: string; projectSlug: string; conversationId?: string },
  requireMutate = false,
): WorkspaceAccessCheckResult {
  if (requireMutate && !auth.canMutate) {
    return { ok: false, status: 403, error: "Read-only session." };
  }
  if (auth.scopedProject && sanitizeProjectSlug(auth.scopedProject) !== sanitizeProjectSlug(task.projectSlug)) {
    return { ok: false, status: 403, error: "Share token cannot access this task." };
  }
  if (auth.userId && task.userId && task.userId !== auth.userId) {
    return { ok: false, status: 403, error: "Access denied: task belongs to another user." };
  }
  if (!auth.userId && task.userId && auth.authMethod !== "internal") {
    return { ok: false, status: 403, error: "Sign in to access this task." };
  }
  return assertWorkspaceAccess(auth, {
    projectSlug: task.projectSlug,
    conversationId: task.conversationId,
    requireMutate,
    autoAttachIfUnowned: false,
  });
}

/**
 * Enforces owner & workspace access on a durable terminal job record.
 */
export function assertTerminalJobAccess(
  auth: WorkspaceAuthContext,
  job: { userId?: string; projectSlug: string; conversationId?: string },
  requireMutate = false,
): WorkspaceAccessCheckResult {
  return assertTaskAccess(auth, job, requireMutate);
}

export function buildAccessDeniedResponse(check: WorkspaceAccessCheckResult): Response {
  return Response.json(
    {
      error: check.error || "Access denied.",
      code: "workspace_isolation_denied",
    },
    { status: check.status || 403 },
  );
}
