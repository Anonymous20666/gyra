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

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const guard = await guardCodingRoute(req, { bucket: "devpack-mcp-read", limitPerMin: 90 });
  if (!guard.ok) return guard.response;
  return NextResponse.json({
    ok: true,
    connectors: listPublicMcpConnectors(),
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
      action?: "upsert" | "test" | "toggle" | "delete" | "call";
      id?: string;
      name?: string;
      url?: string;
      transport?: "http" | "sse";
      authHeader?: string;
      enabled?: boolean;
      toolName?: string;
      args?: Record<string, unknown>;
    };

    if (body.action === "upsert") {
      const saved = upsertMcpConnector({
        id: body.id,
        name: body.name ?? "",
        url: body.url ?? "",
        transport: body.transport,
        authHeader: body.authHeader,
        enabled: body.enabled,
      });
      // Automatically test and discover tools upon adding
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
      const res = await callMcpConnectorTool(body.id, body.toolName, body.args ?? {});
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
