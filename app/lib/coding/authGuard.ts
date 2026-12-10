import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { getClientIP, rateLimit, rateLimitResponse } from "@/app/api/security";
import { getUserFromToken } from "@/app/lib/subscription";
import { isShareExpired, isValidShareId, readWorkspaceShareRecord } from "@/app/lib/coding/workspaceShares";

export const WORKSPACE_COOKIE_NAME = "gyra_ws_session";
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

let fallbackRuntimeSecret: string | null = null;

function getSigningSecret(): string {
  const configured = process.env.GYRA_WORKSPACE_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (configured && configured.length >= 16) return configured;
  if (!fallbackRuntimeSecret) {
    fallbackRuntimeSecret = randomBytes(32).toString("hex");
  }
  return fallbackRuntimeSecret;
}

export interface WorkspaceAuthContext {
  authenticated: boolean;
  actorId: string;
  authMethod: "supabase" | "session_cookie" | "share_token" | "internal";
  canMutate: boolean;
  scopedProject?: string;
}

function signPayload(payloadB64: string): string {
  return createHmac("sha256", getSigningSecret()).update(payloadB64).digest("base64url");
}

export function issueWorkspaceSessionToken(actorHint = "web"): string {
  const payload = {
    sid: randomBytes(12).toString("hex"),
    sub: actorHint,
    iat: Date.now(),
    exp: Date.now() + SESSION_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = signPayload(payloadB64);
  return `${payloadB64}.${sig}`;
}

export function verifyWorkspaceSessionToken(token: string): { valid: boolean; sid?: string } {
  if (!token || !token.includes(".")) return { valid: false };
  const [payloadB64, sig] = token.split(".");
  if (!payloadB64 || !sig) return { valid: false };
  const expected = signPayload(payloadB64);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { valid: false };
  }
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as {
      sid?: string;
      exp?: number;
    };
    if (typeof parsed.exp !== "number" || Date.now() > parsed.exp) {
      return { valid: false };
    }
    return { valid: true, sid: parsed.sid || "ws" };
  } catch {
    return { valid: false };
  }
}

function readCookie(req: Request, name: string): string | null {
  const raw = req.headers.get("cookie");
  if (!raw) return null;
  for (const part of raw.split(";")) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf("=");
    if (eq > 0 && trimmed.slice(0, eq) === name) {
      return decodeURIComponent(trimmed.slice(eq + 1));
    }
  }
  return null;
}

export function buildWorkspaceSessionCookieHeader(token: string, secure: boolean): string {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  const flags = [
    `${WORKSPACE_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    `Max-Age=${maxAge}`,
  ];
  if (secure) flags.push("Secure");
  return flags.join("; ");
}

export function isSameOriginBrowserRequest(req: Request): boolean {
  const secFetchSite = req.headers.get("sec-fetch-site");
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    return false;
  }
  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || "").toLowerCase();
  const origin = req.headers.get("origin");
  if (origin && host) {
    try {
      if (new URL(origin).host.toLowerCase() !== host) return false;
    } catch {
      return false;
    }
  }
  const referer = req.headers.get("referer");
  if (!origin && referer && host) {
    try {
      if (new URL(referer).host.toLowerCase() !== host) return false;
    } catch {
      return false;
    }
  }
  return Boolean(origin || referer || secFetchSite === "same-origin");
}

export interface GuardOptions {
  bucket: string;
  limitPerMin?: number;
  requireMutation?: boolean;
  requireCsrfHeader?: boolean;
}

export async function guardCodingRoute(
  req: Request,
  opts: GuardOptions,
): Promise<{ ok: true; ctx: WorkspaceAuthContext } | { ok: false; response: Response }> {
  const ip = getClientIP(req);
  const rl = rateLimit(`coding:${opts.bucket}:${ip}`, opts.limitPerMin ?? 60, 60_000);
  if (!rl.success) {
    return { ok: false, response: rateLimitResponse(rl.resetAt) };
  }

  // 1. Internal server-to-server loopback secret check (for local acceptance harness & proxy)
  const internalHeader = req.headers.get("x-gyra-internal-secret")?.trim();
  if (internalHeader) {
    const secret = getSigningSecret();
    const a = Buffer.from(internalHeader);
    const b = Buffer.from(secret);
    if (a.length === b.length && timingSafeEqual(a, b)) {
      return {
        ok: true,
        ctx: {
          authenticated: true,
          actorId: "internal-system",
          authMethod: "internal",
          canMutate: true,
        },
      };
    }
  }

  // 2. Supabase authenticated Gyra user token
  const userToken =
    req.headers.get("x-gyra-user-token")?.trim() ||
    (req.headers.get("authorization")?.startsWith("Bearer ")
      ? req.headers.get("authorization")!.slice(7).trim()
      : "");
  if (userToken && !userToken.startsWith("gyra_")) {
    try {
      const user = await getUserFromToken(userToken);
      if (user) {
        return {
          ok: true,
          ctx: {
            authenticated: true,
            actorId: user.id,
            authMethod: "supabase",
            canMutate: true,
          },
        };
      }
    } catch {
      // fall through to session cookie or share token
    }
  }

  // 3. Valid Workspace Share Token (guest developer invite)
  const url = new URL(req.url);
  const shareId = req.headers.get("x-gyra-share-token")?.trim() || url.searchParams.get("share")?.trim() || "";
  if (shareId && isValidShareId(shareId)) {
    const record = readWorkspaceShareRecord(shareId);
    if (record && !record.revoked && !isShareExpired(record)) {
      const canMutate = record.accessMode === "collaborate" || url.pathname.endsWith("/live/share");
      if (opts.requireMutation && !canMutate) {
        return {
          ok: false,
          response: Response.json(
            { ok: false, error: "This shared link grants clone-only access. Clone the workspace first to make edits." },
            { status: 403 },
          ),
        };
      }
      return {
        ok: true,
        ctx: {
          authenticated: true,
          actorId: `share:${record.id}`,
          authMethod: "share_token",
          canMutate,
          scopedProject: record.projectSlug,
        },
      };
    }
  }

  // 4. Signed first-party HttpOnly workspace session cookie (+ CSRF checks on mutating methods)
  const cookieToken = readCookie(req, WORKSPACE_COOKIE_NAME);
  if (cookieToken) {
    const verified = verifyWorkspaceSessionToken(cookieToken);
    if (verified.valid) {
      const isMutatingMethod = req.method !== "GET" && req.method !== "HEAD";
      if (isMutatingMethod) {
        const csrfHeader = req.headers.get("x-gyra-client");
        if ((opts.requireCsrfHeader ?? true) && !csrfHeader && !isSameOriginBrowserRequest(req)) {
          return {
            ok: false,
            response: Response.json(
              { ok: false, error: "Cross-origin workspace mutation blocked." },
              { status: 403 },
            ),
          };
        }
      }
      return {
        ok: true,
        ctx: {
          authenticated: true,
          actorId: `ws:${verified.sid}`,
          authMethod: "session_cookie",
          canMutate: true,
        },
      };
    }
  }

  return {
    ok: false,
    response: Response.json(
      {
        ok: false,
        code: "unauthorized_workspace_request",
        error: "Workspace authentication required. Open /coding in Gyra or provide a valid session token.",
      },
      { status: 401 },
    ),
  };
}
