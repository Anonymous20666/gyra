import { createClient } from "@supabase/supabase-js";
import { getUserFromToken } from "./subscription";

function getAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

export function extractBearer(req: Request): string {
  const header = req.headers.get("authorization") || "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : "";
}

export type ResolvedUserAuth =
  | {
      ok: true;
      userId: string;
      source: "session" | "api-key";
      keyId?: string;
    }
  | {
      ok: false;
      code: string;
      message: string;
      status: number;
    };

/**
 * Resolves a Vinsin user from either:
 * 1) `x-gyra-user-token: <supabase_jwt>`
 * 2) `Authorization: Bearer gyra_<api_key>` (scoped AI API key)
 * 3) `Authorization: Bearer <supabase_jwt>`
 */
export async function resolveAiUserAuth(req: Request): Promise<ResolvedUserAuth> {
  const sessionHeader = (req.headers.get("x-gyra-user-token") || "").trim();
  if (sessionHeader) {
    const user = await getUserFromToken(sessionHeader);
    if (user) {
      return { ok: true, userId: user.id, source: "session" };
    }
  }

  const bearer = extractBearer(req);
  if (bearer) {
    if (bearer.startsWith("gyra_")) {
      const admin = getAdmin();
      if (!admin) {
        return {
          ok: false,
          code: "server_error",
          message: "Server authentication is not configured.",
          status: 500,
        };
      }
      const { data: keyRow, error } = await admin
        .from("api_keys")
        .select("id, user_id, category, active")
        .eq("key", bearer)
        .eq("active", true)
        .maybeSingle();

      if (error || !keyRow || !keyRow.user_id) {
        return {
          ok: false,
          code: "invalid_api_key",
          message: "This API key does not exist or has been revoked.",
          status: 401,
        };
      }

      if (keyRow.category && keyRow.category !== "ai") {
        return {
          ok: false,
          code: "wrong_category",
          message: "This endpoint requires an AI API key (gyra_...) or a signed-in Vinsin session.",
          status: 403,
        };
      }

      return {
        ok: true,
        userId: String(keyRow.user_id),
        source: "api-key",
        keyId: String(keyRow.id),
      };
    }

    const user = await getUserFromToken(bearer);
    if (user) {
      return { ok: true, userId: user.id, source: "session" };
    }
  }

  return {
    ok: false,
    code: "unauthorized",
    message: "Sign in or provide a valid Authorization: Bearer gyra_xxx key.",
    status: 401,
  };
}
