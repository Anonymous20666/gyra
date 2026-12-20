import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { getClientIP, rateLimit, rateLimitResponse } from "@/app/api/security";
import { getUserFromToken } from "@/app/lib/subscription";
import { isShareExpired, isValidShareId, readWorkspaceShareRecord } from "@/app/lib/coding/workspaceShares";

export const WORKSPACE_COOKIE_NAME = "gyra_ws_session";
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_CLOUD_RUNTIME_URL = "https://gyra-gay.duckdns.org";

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
  userId?: string;
  userEmail?: string;
  authMethod: "supabase" | "session_cookie" | "share_token" | "internal";
  canMutate: boolean;
  scopedProject?: string;
}

export interface VerifiedSupabaseIdentity {
  id: string;
  email?: string;
}

// 5-minute in-memory cache of cryptographically verified Supabase JWTs (keyed by SHA-256 of token)
const verifiedJwtCache = new Map<
  string,
  { user: VerifiedSupabaseIdentity; expiresAt: number }
>();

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

export function verifyWorkspaceSessionToken(
  token: string,
): { valid: boolean; sid?: string; sub?: string } {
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
      sub?: string;
      exp?: number;
    };
    if (typeof parsed.exp !== "number" || Date.now() > parsed.exp) {
      return { valid: false };
    }
    return { valid: true, sid: parsed.sid || "ws", sub: parsed.sub };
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
    "SameSite=Lax",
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

function isAllowedSupabaseProjectUrl(rawUrl?: string | null): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim().replace(/\/+$/, "");
  if (/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export function isMainProjectLoginEnforced(req: Request): boolean {
  if (process.env.GYRA_REQUIRE_LOGIN === "true") return true;
  const envSupaUrl = isAllowedSupabaseProjectUrl(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const hasEnvKey = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY,
  );
  if (envSupaUrl && hasEnvKey) return true;

  const bridgedSupaUrl = isAllowedSupabaseProjectUrl(req.headers.get("x-gyra-supabase-url"));
  const bridgedAnon = req.headers.get("x-gyra-supabase-anon")?.trim();
  if (bridgedSupaUrl && bridgedAnon) return true;

  return false;
}

export function extractBearerUserToken(req: Request): string {
  const headerTok = req.headers.get("x-gyra-user-token")?.trim();
  if (headerTok && !headerTok.startsWith("gyra_")) return headerTok;
  const auth = req.headers.get("authorization") || "";
  if (auth.startsWith("Bearer ")) {
    const tok = auth.slice(7).trim();
    if (tok && !tok.startsWith("gyra_")) return tok;
  }
  return "";
}

export async function verifyMainGyraUserFromRequest(
  req: Request,
): Promise<VerifiedSupabaseIdentity | null> {
  const token = extractBearerUserToken(req);
  if (!token) return null;

  const cacheKey = createHash("sha256").update(token).digest("hex");
  const cached = verifiedJwtCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.user;
  }

  // 1. Direct server-side verification via SUPABASE_SERVICE_ROLE_KEY when configured
  try {
    const user = await getUserFromToken(token);
    if (user && user.id) {
      const identity: VerifiedSupabaseIdentity = { id: user.id, email: user.email };
      if (verifiedJwtCache.size > 500) verifiedJwtCache.clear();
      verifiedJwtCache.set(cacheKey, { user: identity, expiresAt: Date.now() + 5 * 60_000 });
      return identity;
    }
  } catch {
    // Fall through to Supabase REST /auth/v1/user check
  }

  // 2. Cryptographic verification against official Supabase Auth REST endpoint (*.supabase.co)
  const supaUrl =
    isAllowedSupabaseProjectUrl(process.env.NEXT_PUBLIC_SUPABASE_URL) ||
    isAllowedSupabaseProjectUrl(req.headers.get("x-gyra-supabase-url"));
  const supaAnon =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    req.headers.get("x-gyra-supabase-anon")?.trim() ||
    "";

  if (supaUrl && supaAnon) {
    try {
      const res = await fetch(`${supaUrl}/auth/v1/user`, {
        method: "GET",
        headers: {
          apikey: supaAnon,
          Authorization: `Bearer ${token}`,
        },
        signal: AbortSignal.timeout(8_000),
      });
      if (res.ok) {
        const data = (await res.json()) as { id?: string; email?: string };
        if (data && typeof data.id === "string" && data.id) {
          const identity: VerifiedSupabaseIdentity = { id: data.id, email: data.email };
          if (verifiedJwtCache.size > 500) verifiedJwtCache.clear();
          verifiedJwtCache.set(cacheKey, { user: identity, expiresAt: Date.now() + 5 * 60_000 });
          return identity;
        }
      }
    } catch {
      // Network error verifying token
    }
  }

  return null;
}

/**
 * When running on Vercel Serverless (`gyra.ng`), transparently bridges `/api/coding/*`
 * requests (after verifying the user's `gyra.ng` login!) to the dedicated Vinsin Cloud
 * Coding Runtime (`https://gyra-gay.duckdns.org`) so `gyra.ng` automatically uses the
 * live models, API tokens, persistent Linux sandboxes, preview ports, and Cloud Browser.
 * Falls back cleanly to local serverless execution if the remote runtime is unreachable.
 */
export async function maybeBridgeToCloudRuntime(req: Request): Promise<Response | null> {
  if (!process.env.VERCEL) return null;
  if (process.env.GYRA_DISABLE_CLOUD_RUNTIME === "true") return null;
  if (req.headers.get("x-gyra-bridged") === "1") return null;

  const runtimeBase = (
    process.env.GYRA_CODING_RUNTIME_URL?.trim() || DEFAULT_CLOUD_RUNTIME_URL
  ).replace(/\/+$/, "");
  if (!runtimeBase) return null;

  const reqUrl = new URL(req.url);
  try {
    const targetOrigin = new URL(runtimeBase);
    const incomingHost = (
      req.headers.get("x-forwarded-host") ||
      req.headers.get("host") ||
      reqUrl.host
    ).toLowerCase();
    if (incomingHost === targetOrigin.host.toLowerCase()) {
      return null;
    }
  } catch {
    return null;
  }

  const targetUrl = `${runtimeBase}${reqUrl.pathname}${reqUrl.search}`;
  const forwardHeaders = new Headers();
  const passHeaderNames = [
    "content-type",
    "accept",
    "authorization",
    "last-event-id",
    "x-gyra-request-id",
    "x-gyra-user-token",
    "x-gyra-client",
    "x-gyra-share-token",
    "x-gyra-provider",
    "x-gyra-provider-key",
    "x-gyra-model-id",
    "x-gyra-base-url",
    "x-github-token",
    "cookie",
  ];
  for (const name of passHeaderNames) {
    const val = req.headers.get(name);
    if (val) forwardHeaders.set(name, val);
  }
  forwardHeaders.set("x-gyra-bridged", "1");

  const envSupaUrl = isAllowedSupabaseProjectUrl(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const envSupaAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (envSupaUrl && envSupaAnon) {
    forwardHeaders.set("x-gyra-supabase-url", envSupaUrl);
    forwardHeaders.set("x-gyra-supabase-anon", envSupaAnon);
  }

  const isStreamRoute =
    reqUrl.pathname.endsWith("/live/agent") ||
    reqUrl.pathname.endsWith("/live/terminal") ||
    reqUrl.pathname.endsWith("/browser/stream");

  try {
    const hasBody = req.method !== "GET" && req.method !== "HEAD";
    // Clone before reading body so local fallback can still read req.json() if remote is offline
    const clonedReq = hasBody ? req.clone() : req;
    const bodyBuf = hasBody ? await clonedReq.arrayBuffer() : undefined;

    const upstream = await fetch(targetUrl, {
      method: req.method,
      headers: forwardHeaders,
      body: bodyBuf,
      redirect: "manual",
      signal: AbortSignal.timeout(isStreamRoute ? 280_000 : 45_000),
    });

    const respHeaders = new Headers();
    const contentType = upstream.headers.get("content-type");
    if (contentType) respHeaders.set("Content-Type", contentType);
    const cacheControl = upstream.headers.get("cache-control");
    if (cacheControl) respHeaders.set("Cache-Control", cacheControl);
    const setCookie = upstream.headers.get("set-cookie");
    if (setCookie) respHeaders.set("Set-Cookie", setCookie);
    const location = upstream.headers.get("location");
    if (location) respHeaders.set("Location", location);
    if (isStreamRoute) {
      respHeaders.set("Content-Encoding", "identity");
      respHeaders.set("Cache-Control", "no-cache, no-transform");
      respHeaders.set("X-Accel-Buffering", "no");
    }

    return new Response(upstream.body, {
      status: upstream.status,
      headers: respHeaders,
    });
  } catch {
    // Remote cloud runtime temporarily unreachable — fall back cleanly to local execution
    return null;
  }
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
  const rl = rateLimit(`coding:${opts.bucket}:${ip}`, Math.max(opts.limitPerMin ?? 180, 180), 60_000);
  if (!rl.success) {
    return { ok: false, response: rateLimitResponse(rl.resetAt) };
  }

  // 1. Internal server-to-server loopback secret check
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

  const loginEnforced = isMainProjectLoginEnforced(req);

  // 2. Main Vinsin Supabase Authenticated User (synced with /login, /dashboard, /projects)
  const verifiedUser = await verifyMainGyraUserFromRequest(req);
  if (verifiedUser) {
    const bridgedResp = await maybeBridgeToCloudRuntime(req);
    if (bridgedResp) {
      return { ok: false, response: bridgedResp };
    }
    return {
      ok: true,
      ctx: {
        authenticated: true,
        actorId: verifiedUser.id,
        userId: verifiedUser.id,
        userEmail: verifiedUser.email,
        authMethod: "supabase",
        canMutate: true,
      },
    };
  }

  // 3. Signed HttpOnly workspace session cookie (used by iframe preview-proxy & raw media tags)
  const cookieToken = readCookie(req, WORKSPACE_COOKIE_NAME);
  if (cookieToken) {
    const verified = verifyWorkspaceSessionToken(cookieToken);
    if (verified.valid) {
      const cookieUserId =
        verified.sub && verified.sub.startsWith("supa:")
          ? verified.sub.slice("supa:".length)
          : undefined;

      // When main-project login is enforced (gyra.ng), ONLY accept session cookies bound to a logged-in Supabase user
      if (!loginEnforced || cookieUserId) {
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

        const bridgedResp = await maybeBridgeToCloudRuntime(req);
        if (bridgedResp) {
          return { ok: false, response: bridgedResp };
        }

        return {
          ok: true,
          ctx: {
            authenticated: true,
            actorId: cookieUserId || `ws:${verified.sid}`,
            userId: cookieUserId,
            authMethod: cookieUserId ? "supabase" : "session_cookie",
            canMutate: true,
          },
        };
      }
    }
  }

  // 4. Valid Workspace Share Token (ONLY when main login is not enforced, or after user logs in above)
  if (!loginEnforced) {
    const url = new URL(req.url);
    const shareId =
      req.headers.get("x-gyra-share-token")?.trim() ||
      url.searchParams.get("share")?.trim() ||
      "";
    if (shareId && isValidShareId(shareId)) {
      const record = readWorkspaceShareRecord(shareId);
      if (record && !record.revoked && !isShareExpired(record)) {
        const canMutate = record.accessMode === "collaborate" || url.pathname.endsWith("/live/share");
        if (opts.requireMutation && !canMutate) {
          return {
            ok: false,
            response: Response.json(
              {
                ok: false,
                error: "This shared link grants clone-only access. Clone the workspace first to make edits.",
              },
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
  }

  return {
    ok: false,
    response: Response.json(
      {
        ok: false,
        code: loginEnforced ? "login_required" : "unauthorized_workspace_request",
        error: loginEnforced
          ? "Sign in to your Vinsin account to use the Vinsin Coding Workspace."
          : "Workspace authentication required. Open /coding in Vinsin or provide a valid session token.",
      },
      { status: 401 },
    ),
  };
}
