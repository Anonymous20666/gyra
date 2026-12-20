import { NextResponse } from "next/server";
import { guardCodingRoute } from "@/app/lib/coding/authGuard";
import { discoverPlatformCapabilities, type ExecutionModeKind } from "@/app/lib/coding/capabilityRegistry";
import { discoverProviderModels, pingModelEndpoint } from "@/app/lib/coding/modelRouter";
import { sanitizeProjectSlug } from "@/app/lib/coding/vpsFs";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const guard = await guardCodingRoute(req, { bucket: "capabilities", limitPerMin: 120 });
  if (!guard.ok) return guard.response;

  const url = new URL(req.url);
  const slug = sanitizeProjectSlug(url.searchParams.get("project") || "gyra-starter");
  const mode = (url.searchParams.get("mode") as ExecutionModeKind) || "build";

  const manifest = await discoverPlatformCapabilities(slug, req, mode);
  return NextResponse.json({ ok: true, manifest });
}

export async function POST(req: Request) {
  const guard = await guardCodingRoute(req, { bucket: "model-ping", limitPerMin: 25 });
  if (!guard.ok) return guard.response;

  try {
    const body = (await req.json()) as {
      action?: string;
      provider?: string;
      baseUrl?: string;
      apiKey?: string;
      modelId?: string;
    };

    if (body.action === "discover_models") {
      const discovery = await discoverProviderModels({
        baseUrl: body.baseUrl,
        apiKey: body.apiKey,
      });
      return NextResponse.json(discovery, { status: discovery.ok ? 200 : 400 });
    }

    if (body.action === "ping_model") {
      const ping = await pingModelEndpoint({
        provider: body.provider,
        baseUrl: body.baseUrl,
        apiKey: body.apiKey,
        modelId: body.modelId,
      });
      return NextResponse.json(ping, { status: ping.ok ? 200 : 400 });
    }

    return NextResponse.json({ ok: false, error: "Unsupported capability action." }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Capability probe failed" },
      { status: 500 },
    );
  }
}
