import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { guardCodingRoute } from "@/app/lib/coding/authGuard";

export const dynamic = "force-dynamic";

function getOAuthStateSecret(): string {
  return (
    process.env.GYRA_VAULT_MASTER_KEY?.trim() ||
    process.env.GYRA_WORKSPACE_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    "gyra-oauth-dev-state-key"
  );
}

export async function GET(req: NextRequest) {
  const guard = await guardCodingRoute(req, {
    bucket: "github-oauth-start",
    limitPerMin: 30,
    requireMutation: false,
  });
  if (!guard.ok) return guard.response;

  const clientId = process.env.GITHUB_CLIENT_ID?.trim();
  const clientSecret = process.env.GITHUB_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    return NextResponse.json(
      {
        ok: false,
        oauthConfigured: false,
        error:
          "GitHub OAuth is not configured on this server (set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET). Connect using a GitHub Personal Access Token instead.",
      },
      { status: 501 },
    );
  }

  const project = req.nextUrl.searchParams.get("project") || "gyra-starter";
  const nonce = crypto.randomBytes(16).toString("hex");
  const payload = Buffer.from(
    JSON.stringify({
      nonce,
      userId: guard.ctx.userId || "anon",
      project,
      ts: Date.now(),
    }),
  ).toString("base64url");
  const sig = crypto
    .createHmac("sha256", getOAuthStateSecret())
    .update(payload)
    .digest("base64url");
  const state = `${payload}.${sig}`;

  const proto = req.headers.get("x-forwarded-proto") || "https";
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || "127.0.0.1:3001";
  const callbackUrl =
    process.env.GITHUB_OAUTH_CALLBACK_URL?.trim() ||
    `${proto}://${host}/api/coding/github/oauth/callback`;

  const authUrl = new URL("https://github.com/login/oauth/authorize");
  authUrl.searchParams.set("client_id", clientId);
  authUrl.searchParams.set("redirect_uri", callbackUrl);
  authUrl.searchParams.set("scope", "repo read:user");
  authUrl.searchParams.set("state", state);

  const res = NextResponse.redirect(authUrl.toString(), { status: 302 });
  res.cookies.set("gyra_gh_oauth_state", state, {
    httpOnly: true,
    sameSite: "lax",
    secure: proto === "https",
    maxAge: 600,
    path: "/",
  });
  return res;
}
