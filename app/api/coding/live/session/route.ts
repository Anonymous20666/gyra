import { NextResponse } from "next/server";
import { getClientIP, rateLimit, rateLimitResponse } from "@/app/api/security";
import {
  buildWorkspaceSessionCookieHeader,
  isMainProjectLoginEnforced,
  isSameOriginBrowserRequest,
  issueWorkspaceSessionToken,
  maybeBridgeToCloudRuntime,
  verifyMainGyraUserFromRequest,
} from "@/app/lib/coding/authGuard";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const ip = getClientIP(req);
  const rl = rateLimit(`coding:session-init:${ip}`, 30, 60_000);
  if (!rl.success) return rateLimitResponse(rl.resetAt);

  const clientHeader = req.headers.get("x-gyra-client");
  const isBridged = req.headers.get("x-gyra-bridged") === "1";
  if (clientHeader !== "gyra-forge" && !isBridged && !isSameOriginBrowserRequest(req)) {
    return NextResponse.json(
      { ok: false, error: "Session initialization requires a first-party Vinsin workspace client." },
      { status: 403 },
    );
  }

  const loginEnforced = isMainProjectLoginEnforced(req);
  const verifiedUser = await verifyMainGyraUserFromRequest(req);

  if (loginEnforced && !verifiedUser) {
    return NextResponse.json(
      {
        ok: false,
        code: "login_required",
        error: "Sign in to your Vinsin account to launch Vinsin Coding.",
      },
      { status: 401 },
    );
  }

  // If running on Vercel (`gyra.ng`), also initialize session on the Cloud Runtime AND set same-origin cookie on `gyra.ng`
  const bridged = await maybeBridgeToCloudRuntime(req);
  const proto =
    req.headers.get("x-forwarded-proto") || new URL(req.url).protocol.replace(":", "");
  const secure = proto === "https";
  const actorSub = verifiedUser ? `supa:${verifiedUser.id}` : "forge";

  if (bridged && bridged.ok) {
    const upstreamSetCookie = bridged.headers.get("set-cookie");
    const res = NextResponse.json({
      ok: true,
      sessionActive: true,
      userId: verifiedUser?.id ?? null,
    });
    res.headers.set(
      "Set-Cookie",
      upstreamSetCookie || buildWorkspaceSessionCookieHeader(issueWorkspaceSessionToken(actorSub), secure),
    );
    return res;
  }

  const token = issueWorkspaceSessionToken(actorSub);
  const res = NextResponse.json({
    ok: true,
    sessionActive: true,
    userId: verifiedUser?.id ?? null,
  });
  res.headers.set("Set-Cookie", buildWorkspaceSessionCookieHeader(token, secure));
  return res;
}
