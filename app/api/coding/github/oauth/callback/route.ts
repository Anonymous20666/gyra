import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { saveEncryptedGitHubToken } from "@/app/lib/coding/devPack";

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
  const clientId = process.env.GITHUB_CLIENT_ID?.trim();
  const clientSecret = process.env.GITHUB_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    return NextResponse.redirect(new URL("/coding?github_oauth=unconfigured", req.url));
  }

  const code = req.nextUrl.searchParams.get("code")?.trim();
  const state = req.nextUrl.searchParams.get("state")?.trim();
  const cookieState = req.cookies.get("gyra_gh_oauth_state")?.value?.trim();

  if (!code || !state || !cookieState || state !== cookieState) {
    return NextResponse.redirect(new URL("/coding?github_oauth=invalid_state", req.url));
  }

  const [payload, sig] = state.split(".");
  if (!payload || !sig) {
    return NextResponse.redirect(new URL("/coding?github_oauth=invalid_state", req.url));
  }
  const expectedSig = crypto
    .createHmac("sha256", getOAuthStateSecret())
    .update(payload)
    .digest("base64url");
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) {
    return NextResponse.redirect(new URL("/coding?github_oauth=invalid_sig", req.url));
  }

  let parsedState: { userId?: string; project?: string } = {};
  try {
    parsedState = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      userId?: string;
      project?: string;
    };
  } catch {
    return NextResponse.redirect(new URL("/coding?github_oauth=invalid_state", req.url));
  }

  const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      state,
    }),
    signal: AbortSignal.timeout(12_000),
  });
  const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
    access_token?: string;
    error_description?: string;
  };
  if (!tokenRes.ok || !tokenJson.access_token) {
    return NextResponse.redirect(new URL("/coding?github_oauth=token_exchange_failed", req.url));
  }

  saveEncryptedGitHubToken(parsedState.userId || "default", tokenJson.access_token);

  const res = NextResponse.redirect(new URL("/coding?github_oauth=connected", req.url));
  res.cookies.delete("gyra_gh_oauth_state");
  return res;
}
