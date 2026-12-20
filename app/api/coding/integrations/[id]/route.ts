import { NextRequest, NextResponse } from "next/server";
import { guardCodingRoute } from "@/app/lib/coding/authGuard";
import { runLiveIntegrationHealthCheck } from "@/app/lib/coding/adapters/cloudAndOpsAdapters";
import {
  clearEncryptedGitHubToken,
  saveEncryptedGitHubToken,
} from "@/app/lib/coding/devPack";
import {
  getIntegrationSpec,
  getPublicIntegrationState,
  revokeIntegrationConnection,
  saveIntegrationConnection,
  type IntegrationPermissionLevel,
} from "@/app/lib/coding/integrationRegistry";
import { appendAuditEvent, queryAuditEvents } from "@/app/lib/coding/runtimeDb";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const guard = await guardCodingRoute(req, {
    bucket: "integration-detail-read",
    limitPerMin: 120,
    requireMutation: false,
  });
  if (!guard.ok) return guard.response;

  const { id } = await context.params;
  const project = req.nextUrl.searchParams.get("project") || "gyra-starter";
  const state = getPublicIntegrationState(id, project);
  if (!state) {
    return NextResponse.json({ ok: false, error: `Unknown integration "${id}".` }, { status: 404 });
  }

  const activity = queryAuditEvents({
    q: `integration:${id}`,
    limit: 25,
  });

  return NextResponse.json({
    ok: true,
    integration: state,
    activity: activity.events,
  });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const guard = await guardCodingRoute(req, {
    bucket: "integration-mutate",
    limitPerMin: 60,
    requireMutation: true,
  });
  if (!guard.ok) return guard.response;

  const { id } = await context.params;
  const spec = getIntegrationSpec(id);
  if (!spec) {
    return NextResponse.json({ ok: false, error: `Unknown integration "${id}".` }, { status: 404 });
  }

  try {
    const body = (await req.json()) as {
      action?: "connect" | "health_check" | "update_config" | "revoke";
      project?: string;
      credentials?: Record<string, string>;
      enabled?: boolean;
      permissionLevel?: IntegrationPermissionLevel;
      enabledToolsets?: string[];
      selectedScope?: string;
    };

    if (body.action === "revoke") {
      revokeIntegrationConnection(id);
      if (id === "github") {
        clearEncryptedGitHubToken(guard.ctx.userId || "default");
      }
      appendAuditEvent({
        projectSlug: body.project,
        userId: guard.ctx.userId,
        category: "security",
        action: `integration:${id}:revoked`,
        status: "ok",
        summary: `Revoked access and wiped stored credentials for ${spec.name}`,
      });
      return NextResponse.json({
        ok: true,
        revoked: true,
        integration: getPublicIntegrationState(id, body.project),
      });
    }

    if (body.action === "connect") {
      // Save encrypted credentials first, then run a REAL live verification probe!
      saveIntegrationConnection({
        id,
        credentials: body.credentials,
        enabled: true,
        permissionLevel: body.permissionLevel,
        enabledToolsets: body.enabledToolsets,
        selectedScope: body.selectedScope,
      });
      if (id === "github" && body.credentials?.token?.trim()) {
        saveEncryptedGitHubToken(guard.ctx.userId || "default", body.credentials.token.trim());
      }
      const probe = await runLiveIntegrationHealthCheck(id);
      saveIntegrationConnection({
        id,
        enabled: probe.ok,
        health: {
          status: probe.ok
            ? spec.authKind === "none"
              ? "ready_local"
              : "connected"
            : "error",
          latencyMs: probe.latencyMs,
          error: probe.ok ? null : probe.detail,
        },
      });
      appendAuditEvent({
        projectSlug: body.project,
        userId: guard.ctx.userId,
        category: "security",
        action: `integration:${id}:connect`,
        status: probe.ok ? "ok" : "error",
        summary: probe.ok
          ? `Connected & verified ${spec.name} (${probe.latencyMs}ms)`
          : `Failed to verify ${spec.name}: ${probe.detail.slice(0, 200)}`,
      });
      return NextResponse.json(
        {
          ok: probe.ok,
          probe,
          resources: probe.resources ?? [],
          integration: getPublicIntegrationState(id, body.project),
          error: probe.ok ? undefined : probe.detail,
        },
        { status: probe.ok ? 200 : 400 },
      );
    }

    if (body.action === "health_check") {
      const probe = await runLiveIntegrationHealthCheck(id);
      saveIntegrationConnection({
        id,
        health: {
          status: probe.ok
            ? spec.authKind === "none"
              ? "ready_local"
              : "connected"
            : "error",
          latencyMs: probe.latencyMs,
          error: probe.ok ? null : probe.detail,
        },
      });
      appendAuditEvent({
        projectSlug: body.project,
        userId: guard.ctx.userId,
        category: "tool",
        action: `integration:${id}:health_check`,
        status: probe.ok ? "ok" : "warn",
        summary: `${spec.name} health check: ${probe.detail.slice(0, 200)} (${probe.latencyMs}ms)`,
      });
      return NextResponse.json({
        ok: probe.ok,
        probe,
        resources: probe.resources ?? [],
        integration: getPublicIntegrationState(id, body.project),
      });
    }

    if (body.action === "update_config") {
      const validPerm =
        body.permissionLevel === "read_only" ||
        body.permissionLevel === "ask_before_write" ||
        body.permissionLevel === "read_write"
          ? body.permissionLevel
          : undefined;
      saveIntegrationConnection({
        id,
        enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
        permissionLevel: validPerm,
        enabledToolsets: Array.isArray(body.enabledToolsets)
          ? body.enabledToolsets.map(String)
          : undefined,
        selectedScope: typeof body.selectedScope === "string" ? body.selectedScope : undefined,
      });
      appendAuditEvent({
        projectSlug: body.project,
        userId: guard.ctx.userId,
        category: "security",
        action: `integration:${id}:config_updated`,
        status: "ok",
        summary: `Updated ${spec.name} settings (permission=${validPerm ?? "unchanged"}, enabled=${String(body.enabled ?? "unchanged")})`,
      });
      return NextResponse.json({
        ok: true,
        integration: getPublicIntegrationState(id, body.project),
      });
    }

    return NextResponse.json({ ok: false, error: "Unsupported integration action." }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Integration operation failed." },
      { status: 400 },
    );
  }
}
