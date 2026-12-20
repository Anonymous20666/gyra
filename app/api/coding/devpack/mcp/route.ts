import { NextRequest, NextResponse } from "next/server";
import { guardCodingRoute } from "@/app/lib/coding/authGuard";
import {
  callMcpConnectorTool,
  deleteMcpConnector,
  discoverMcpConnectorTools,
  listPublicMcpConnectors,
  toggleMcpConnector,
  toPublicMcpConnector,
  upsertMcpConnector,
} from "@/app/lib/coding/devPack";
import {
  discoverAllWorkspaceMcpTools,
  invokeWorkspaceMcpTool,
  readWorkspaceMcpConfig,
  readWorkspaceMcpResource,
  removeWorkspaceMcpServer,
  upsertWorkspaceMcpServer,
} from "@/app/lib/coding/mcpWorkspaceClient";
import { sanitizeProjectSlug } from "@/app/lib/coding/vpsFs";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const guard = await guardCodingRoute(req, { bucket: "devpack-mcp-read", limitPerMin: 90 });
  if (!guard.ok) return guard.response;
  const projectParam = req.nextUrl.searchParams.get("project");
  const discover = req.nextUrl.searchParams.get("discover") === "1";
  const slug = projectParam ? sanitizeProjectSlug(projectParam) : null;

  let workspaceServers: Array<{
    name: string;
    transport: string;
    command?: string;
    args?: string[];
    url?: string;
    enabled: boolean;
    status?: "connected" | "error" | "untested";
    tools?: unknown[];
    resources?: unknown[];
    prompts?: unknown[];
    error?: string;
  }> = [];

  if (slug) {
    const cfg = readWorkspaceMcpConfig(slug);
    if (discover) {
      const discovered = await discoverAllWorkspaceMcpTools(slug);
      const map = new Map(
        discovered.servers
          .filter((s) => s.source === "workspace_mcp_json")
          .map((s) => [s.name, s]),
      );
      workspaceServers = Object.entries(cfg.mcpServers).map(([name, spec]) => {
        const hit = map.get(name);
        return {
          name,
          transport: spec.transport || (spec.command ? "stdio" : "http"),
          command: spec.command,
          args: spec.args,
          url: spec.url,
          enabled: spec.enabled !== false,
          status: hit?.status ?? "untested",
          tools: hit?.tools ?? [],
          resources: hit?.resources ?? [],
          prompts: hit?.prompts ?? [],
          error: hit?.error,
        };
      });
    } else {
      workspaceServers = Object.entries(cfg.mcpServers).map(([name, spec]) => ({
        name,
        transport: spec.transport || (spec.command ? "stdio" : "http"),
        command: spec.command,
        args: spec.args,
        url: spec.url,
        enabled: spec.enabled !== false,
        status: "untested",
      }));
    }
  }

  return NextResponse.json({
    ok: true,
    connectors: listPublicMcpConnectors(),
    workspaceServers,
  });
}

export async function POST(req: NextRequest) {
  const guard = await guardCodingRoute(req, {
    bucket: "devpack-mcp-mutate",
    limitPerMin: 45,
    requireMutation: true,
  });
  if (!guard.ok) return guard.response;
  try {
    const body = (await req.json()) as {
      action?:
        | "upsert"
        | "test"
        | "toggle"
        | "delete"
        | "call"
        | "workspace_upsert"
        | "workspace_delete"
        | "workspace_discover"
        | "workspace_call"
        | "workspace_read_resource";
      id?: string;
      project?: string;
      name?: string;
      url?: string;
      transport?: "http" | "sse" | "stdio";
      command?: string;
      args?: string[];
      env?: Record<string, string>;
      authHeader?: string;
      enabled?: boolean;
      toolName?: string;
      toolArgs?: Record<string, unknown>;
      uri?: string;
    };

    if (body.action === "workspace_upsert") {
      const slug = sanitizeProjectSlug(body.project || "gyra-starter");
      const cfg = upsertWorkspaceMcpServer(slug, body.name ?? "", {
        transport: body.transport ?? (body.command ? "stdio" : "http"),
        command: body.command,
        args: body.args,
        env: body.env,
        url: body.url,
        enabled: body.enabled ?? true,
      });
      const discovered = await discoverAllWorkspaceMcpTools(slug);
      return NextResponse.json({
        ok: true,
        config: cfg,
        discovered,
        connectors: listPublicMcpConnectors(),
      });
    }

    if (body.action === "workspace_delete" && body.name) {
      const slug = sanitizeProjectSlug(body.project || "gyra-starter");
      const cfg = removeWorkspaceMcpServer(slug, body.name);
      return NextResponse.json({ ok: true, config: cfg, connectors: listPublicMcpConnectors() });
    }

    if (body.action === "workspace_discover") {
      const slug = sanitizeProjectSlug(body.project || "gyra-starter");
      const discovered = await discoverAllWorkspaceMcpTools(slug);
      return NextResponse.json({ ok: true, discovered, connectors: listPublicMcpConnectors() });
    }

    if (body.action === "workspace_call" && body.toolName) {
      const slug = sanitizeProjectSlug(body.project || "gyra-starter");
      const res = await invokeWorkspaceMcpTool(slug, body.name, body.toolName, body.toolArgs ?? {});
      return NextResponse.json(res, { status: res.ok ? 200 : 400 });
    }

    if (body.action === "workspace_read_resource" && body.name && body.uri) {
      const slug = sanitizeProjectSlug(body.project || "gyra-starter");
      const res = await readWorkspaceMcpResource(slug, body.name, body.uri);
      return NextResponse.json(res, { status: res.ok ? 200 : 400 });
    }

    if (body.action === "upsert") {
      const saved = upsertMcpConnector({
        id: body.id,
        name: body.name ?? "",
        url: body.url ?? "",
        transport: body.transport === "sse" ? "sse" : "http",
        authHeader: body.authHeader,
        enabled: body.enabled,
      });
      const test = await discoverMcpConnectorTools(saved.id);
      return NextResponse.json({
        ok: true,
        connector: test.connector ?? toPublicMcpConnector(saved),
        connected: test.ok,
        latencyMs: test.latencyMs,
        warning: test.ok ? undefined : test.error,
        connectors: listPublicMcpConnectors(),
      });
    }

    if (body.action === "test" && body.id) {
      const res = await discoverMcpConnectorTools(body.id);
      return NextResponse.json({
        ...res,
        connectors: listPublicMcpConnectors(),
      });
    }

    if (body.action === "toggle" && body.id) {
      const updated = toggleMcpConnector(body.id, Boolean(body.enabled));
      if (!updated) {
        return NextResponse.json({ ok: false, error: "Connector not found." }, { status: 404 });
      }
      return NextResponse.json({
        ok: true,
        connector: toPublicMcpConnector(updated),
        connectors: listPublicMcpConnectors(),
      });
    }

    if (body.action === "delete" && body.id) {
      deleteMcpConnector(body.id);
      return NextResponse.json({
        ok: true,
        connectors: listPublicMcpConnectors(),
      });
    }

    if (body.action === "call" && body.id && body.toolName) {
      const res = await callMcpConnectorTool(
        body.id,
        body.toolName,
        (body.toolArgs ?? (body.args as unknown as Record<string, unknown>)) ?? {},
      );
      return NextResponse.json(res, { status: res.ok ? 200 : 400 });
    }

    return NextResponse.json({ ok: false, error: "Unsupported MCP action." }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "MCP request failed." },
      { status: 400 },
    );
  }
}
