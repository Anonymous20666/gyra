import { NextResponse } from "next/server";
import { getClientIP, rateLimit, rateLimitResponse } from "@/app/api/security";
import {
  buildWorkspaceSessionCookieHeader,
  isSameOriginBrowserRequest,
  issueWorkspaceSessionToken,
} from "@/app/lib/coding/authGuard";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const ip = getClientIP(req);
  const rl = rateLimit(`coding:session-init:${ip}`, 30, 60_000);
  if (!rl.success) return rateLimitResponse(rl.resetAt);

  const clientHeader = req.headers.get("x-gyra-client");
  if (clientHeader !== "gyra-forge" && !isSameOriginBrowserRequest(req)) {
    return NextResponse.json(
      { ok: false, error: "Session initialization requires a first-party Gyra workspace client." },
      { status: 403 },
    );
  }

  const proto = req.headers.get("x-forwarded-proto") || new URL(req.url).protocol.replace(":", "");
  const secure = proto === "https";
  const token = issueWorkspaceSessionToken("forge");

  const res = NextResponse.json({
    ok: true,
    sessionActive: true,
  });
  res.headers.set("Set-Cookie", buildWorkspaceSessionCookieHeader(token, secure));
  return res;
}
