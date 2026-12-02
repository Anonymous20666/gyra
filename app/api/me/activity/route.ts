import { createClient } from "@supabase/supabase-js";
import { getUserFromToken } from "@/app/lib/subscription";

function getAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase env.");
  return createClient(url, key, { auth: { persistSession: false } });
}

function extractBearer(req: Request): string {
  const header = req.headers.get("authorization") || "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : "";
}

type ActivityRow = {
  id: string;
  endpoint: string;
  method: "GET" | "POST";
  category: "ai" | "media" | "network" | "utilities";
  status_code: number;
  cost_usd: number;
  latency_ms: number | null;
  model?: string;
  created_at: string;
};

export async function GET(req: Request) {
  try {
    const token = extractBearer(req);
    if (!token) return unauthorized();

    const user = await getUserFromToken(token);
    if (!user) return unauthorized();

    const admin = getAdmin();

    const [mediaRes, videoRes, txRes] = await Promise.all([
      admin
        .from("media_requests")
        .select("id, endpoint, status_code, cost_usd, created_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(100),
      admin
        .from("video_jobs")
        .select("id, request_id, model, status, created_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(50),
      admin
        .from("credit_transactions")
        .select("id, amount_usd, type, description, created_at")
        .eq("user_id", user.id)
        .eq("type", "spend")
        .order("created_at", { ascending: false })
        .limit(50),
    ]);

    const combined: ActivityRow[] = [];

    for (const m of mediaRes.data || []) {
      combined.push({
        id: `media_${m.id}`,
        endpoint: m.endpoint || "/api/v1/media",
        method: "POST",
        category: "media",
        status_code: Number(m.status_code ?? 200),
        cost_usd: Number(m.cost_usd || 0),
        latency_ms: null,
        created_at: m.created_at,
      });
    }

    for (const v of videoRes.data || []) {
      const status = String(v.status || "").toLowerCase();
      combined.push({
        id: `video_${v.id || v.request_id}`,
        endpoint: "/api/v1/video/generate",
        method: "POST",
        category: "ai",
        status_code: status === "error" || status === "failed" ? 500 : 200,
        cost_usd: 2.0,
        latency_ms: null,
        model: v.model || "gyra-video-1.0",
        created_at: v.created_at,
      });
    }

    for (const tx of txRes.data || []) {
      const desc = String(tx.description || "");
      // Avoid duplicating video generation entries already pulled from video_jobs
      if (desc.toLowerCase().startsWith("video generation")) continue;
      const isVoice = desc.toLowerCase().startsWith("voice synthesis");
      combined.push({
        id: `tx_${tx.id}`,
        endpoint: isVoice ? "/api/v1/voice" : "/api/v1/chat",
        method: "POST",
        category: "ai",
        status_code: 200,
        cost_usd: Math.abs(Number(tx.amount_usd || 0)),
        latency_ms: null,
        created_at: tx.created_at,
      });
    }

    combined.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));

    return Response.json({ activity: combined.slice(0, 120) });
  } catch (err: any) {
    return Response.json(
      { error: { code: "internal_error", message: err?.message } },
      { status: 500 }
    );
  }
}

function unauthorized() {
  return Response.json(
    { error: { code: "unauthorized", message: "Sign in required." } },
    { status: 401 }
  );
}
