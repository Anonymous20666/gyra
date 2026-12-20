import { NextRequest, NextResponse } from "next/server";
import { guardCodingRoute } from "@/app/lib/coding/authGuard";
import {
  buildOwnerCredentialsChecklist,
  listAllPublicIntegrations,
} from "@/app/lib/coding/integrationRegistry";
import { getSandboxInfrastructureOverview } from "@/app/lib/coding/sandboxProvider";
import { sanitizeProjectSlug } from "@/app/lib/coding/vpsFs";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const guard = await guardCodingRoute(req, {
    bucket: "integrations-list",
    limitPerMin: 120,
    requireMutation: false,
  });
  if (!guard.ok) return guard.response;

  const project = sanitizeProjectSlug(req.nextUrl.searchParams.get("project") || "gyra-starter");
  const integrations = listAllPublicIntegrations(project);
  const sandboxes = getSandboxInfrastructureOverview();
  const ownerCredentialsChecklist = buildOwnerCredentialsChecklist();

  return NextResponse.json({
    ok: true,
    project,
    integrations,
    sandboxes,
    ownerCredentialsChecklist,
    oauthConfigured: {
      github: Boolean(process.env.GITHUB_CLIENT_ID?.trim() && process.env.GITHUB_CLIENT_SECRET?.trim()),
    },
  });
}
