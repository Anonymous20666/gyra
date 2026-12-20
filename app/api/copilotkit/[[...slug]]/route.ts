import { NextRequest, NextResponse } from "next/server";
import {
  BuiltInAgent,
  CopilotRuntime,
  createCopilotEndpoint,
} from "@copilotkit/runtime/v2";
import { PROTOCOL_VERSION } from "@ag-ui/core";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

function buildRuntime() {
  const modelSpec = process.env.OPENAI_API_KEY
    ? (`openai/${process.env.GYRA_COPILOT_MODEL || "gpt-4o-mini"}` as const)
    : process.env.ANTHROPIC_API_KEY
      ? (`anthropic/${process.env.GYRA_COPILOT_MODEL || "claude-sonnet-4-20250514"}` as const)
      : null;

  const defaultAgent = modelSpec
    ? new BuiltInAgent({
        model: modelSpec,
        prompt:
          "You are Vinsin, an autonomous AI coding agent operating inside isolated VPS workspaces with AG-UI and browser-use CDP tools.",
      })
    : ({
        agentId: "default",
        description: "Vinsin AG-UI Local Coding Agent",
      } as unknown as BuiltInAgent);

  const runtime = new CopilotRuntime({
    agents: {
      default: defaultAgent,
    },
  });

  return {
    provider: modelSpec ? modelSpec.split("/")[0] : "local-ag-ui",
    configured: Boolean(modelSpec),
    endpoint: createCopilotEndpoint({
      runtime,
      basePath: "/api/copilotkit",
    }),
  };
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug?: string[] }> },
) {
  const { slug } = await context.params;
  const { provider, configured, endpoint } = buildRuntime();

  // Direct health check on GET /api/copilotkit
  if (!slug || slug.length === 0) {
    return NextResponse.json({
      ok: true,
      runtime: "copilotkit-v2",
      protocol: "ag-ui",
      protocolVersion: PROTOCOL_VERSION,
      provider,
      configured,
    });
  }

  return endpoint.fetch(req);
}

export async function POST(req: NextRequest) {
  const { endpoint } = buildRuntime();
  return endpoint.fetch(req);
}
