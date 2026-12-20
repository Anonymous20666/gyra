import { createClient } from "@supabase/supabase-js";
import { getUserFromToken } from "@/app/lib/subscription";
import { POST as chatPost } from "@/app/api/v1/chat/route";
import { POST as videoGeneratePost } from "@/app/api/v1/video/generate/route";
import { GET as videoStatusGet } from "@/app/api/v1/video/status/[id]/route";
import { POST as voicePost } from "@/app/api/v1/voice/route";
import { POST as musicSearchPost } from "@/app/api/v1/media/music/search/route";
import { POST as youtubeTranscriptPost } from "@/app/api/v1/media/youtube/transcript/route";
import { POST as youtubeMetadataPost } from "@/app/api/v1/media/youtube/metadata/route";
import { POST as tiktokMetadataPost } from "@/app/api/v1/media/tiktok/metadata/route";
import { POST as mediaTranscribePost } from "@/app/api/v1/media/transcribe/route";

function getAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase env.");
  return createClient(url, key, { auth: { persistSession: false } });
}

function extractBearerToken(req: Request): string {
  const header = req.headers.get("authorization") || "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : "";
}

type EndpointCategory = "ai" | "media";

const ENDPOINT_CATEGORY: Record<string, EndpointCategory> = {
  "chat-completions": "ai",
  "video-generate": "ai",
  "video-status": "ai",
  "voice-synthesis": "ai",
  "music-search": "media",
  "youtube-transcript": "media",
  "youtube-metadata": "media",
  "tiktok-metadata": "media",
  "media-transcribe": "media",
};

const ENDPOINT_REQUIRES_API_KEY = new Set<string>([
  "chat-completions",
  "music-search",
  "youtube-transcript",
  "youtube-metadata",
  "tiktok-metadata",
  "media-transcribe",
]);

function copyForwardHeaders(req: Request, headers: Headers) {
  for (const name of ["x-forwarded-for", "x-real-ip", "user-agent"]) {
    const val = req.headers.get(name);
    if (val) headers.set(name, val);
  }
}

export async function POST(req: Request) {
  try {
    const sessionToken = extractBearerToken(req);
    if (!sessionToken) {
      return Response.json(
        {
          error: {
            code: "unauthorized",
            message: "Sign in to Vinsin to run requests with saved account credentials.",
          },
        },
        { status: 401 }
      );
    }

    const user = await getUserFromToken(sessionToken);
    if (!user) {
      return Response.json(
        {
          error: {
            code: "unauthorized",
            message: "Your Vinsin session has expired. Please sign in again.",
          },
        },
        { status: 401 }
      );
    }

    const contentType = req.headers.get("content-type") || "";
    let endpointId = "";
    let keyId = "";
    let jsonBody: Record<string, unknown> = {};
    let multipartForm: FormData | null = null;

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      endpointId = String(form.get("endpointId") || "").trim();
      keyId = String(form.get("keyId") || "").trim();
      multipartForm = new FormData();
      const audio = form.get("audio");
      if (audio instanceof Blob) {
        const filename = audio instanceof File && audio.name ? audio.name : "audio.webm";
        multipartForm.append("audio", audio, filename);
      }
      const language = form.get("language");
      if (typeof language === "string" && language.trim()) {
        multipartForm.append("language", language.trim());
      }
    } else {
      const parsed = (await req.json().catch(() => null)) as {
        endpointId?: string;
        keyId?: string;
        body?: Record<string, unknown>;
      } | null;

      if (!parsed || typeof parsed !== "object") {
        return Response.json(
          { error: { code: "invalid_json", message: "Request body must be valid JSON." } },
          { status: 400 }
        );
      }

      endpointId = String(parsed.endpointId || "").trim();
      keyId = String(parsed.keyId || "").trim();
      jsonBody =
        parsed.body && typeof parsed.body === "object" && !Array.isArray(parsed.body)
          ? parsed.body
          : {};
    }

    const expectedCategory = ENDPOINT_CATEGORY[endpointId];
    if (!expectedCategory) {
      return Response.json(
        {
          error: {
            code: "unknown_endpoint",
            message: `Unsupported playground endpoint: ${endpointId || "(empty)"}`,
          },
        },
        { status: 400 }
      );
    }

    let resolvedApiKey: string | null = null;
    if (keyId) {
      const admin = getAdmin();
      const { data: keyRow, error: keyErr } = await admin
        .from("api_keys")
        .select("id, user_id, key, category, active")
        .eq("id", keyId)
        .eq("user_id", user.id)
        .eq("active", true)
        .maybeSingle();

      if (keyErr || !keyRow) {
        return Response.json(
          {
            error: {
              code: "invalid_api_key",
              message: "Selected API key was not found or has been revoked.",
            },
          },
          { status: 404 }
        );
      }

      const keyCategory = (keyRow.category || "ai") as string;
      if (keyCategory !== expectedCategory) {
        return Response.json(
          {
            error: {
              code: "wrong_category",
              message: `Selected key is scoped to "${keyCategory}", but this endpoint requires a "${expectedCategory}" key.`,
            },
          },
          { status: 403 }
        );
      }

      resolvedApiKey = String(keyRow.key || "").trim();
    } else if (ENDPOINT_REQUIRES_API_KEY.has(endpointId)) {
      return Response.json(
        {
          error: {
            code: "missing_api_key",
            message: `Select an active ${expectedCategory.toUpperCase()} API key or generate one in Console.`,
          },
        },
        { status: 400 }
      );
    }

    const reqOrigin = new URL(req.url).origin;
    const forwardHeaders = new Headers();
    copyForwardHeaders(req, forwardHeaders);
    forwardHeaders.set("x-gyra-user-token", sessionToken);
    if (resolvedApiKey) {
      forwardHeaders.set("authorization", `Bearer ${resolvedApiKey}`);
    }

    const makeJsonRequest = (path: string) => {
      const headers = new Headers(forwardHeaders);
      headers.set("content-type", "application/json");
      return new Request(`${reqOrigin}${path}`, {
        method: "POST",
        headers,
        body: JSON.stringify(jsonBody),
      });
    };

    switch (endpointId) {
      case "chat-completions":
        return await chatPost(makeJsonRequest("/api/v1/chat"));

      case "video-generate":
        return await videoGeneratePost(makeJsonRequest("/api/v1/video/generate"));

      case "video-status": {
        const jobId = String(jsonBody.id || "").trim();
        if (!jobId) {
          return Response.json(
            { error: { code: "invalid_request", message: "`id` is required to check video job status." } },
            { status: 400 }
          );
        }
        const statusReq = new Request(
          `${reqOrigin}/api/v1/video/status/${encodeURIComponent(jobId)}`,
          { method: "GET", headers: forwardHeaders }
        );
        return await videoStatusGet(statusReq, {
          params: Promise.resolve({ id: jobId }),
        });
      }

      case "voice-synthesis":
        return await voicePost(makeJsonRequest("/api/v1/voice"));

      case "music-search":
        return await musicSearchPost(makeJsonRequest("/api/v1/media/music/search"));

      case "youtube-transcript":
        return await youtubeTranscriptPost(makeJsonRequest("/api/v1/media/youtube/transcript"));

      case "youtube-metadata":
        return await youtubeMetadataPost(makeJsonRequest("/api/v1/media/youtube/metadata"));

      case "tiktok-metadata":
        return await tiktokMetadataPost(makeJsonRequest("/api/v1/media/tiktok/metadata"));

      case "media-transcribe": {
        if (multipartForm) {
          const formReq = new Request(`${reqOrigin}/api/v1/media/transcribe`, {
            method: "POST",
            headers: forwardHeaders,
            body: multipartForm,
          });
          return await mediaTranscribePost(formReq);
        }
        return await mediaTranscribePost(makeJsonRequest("/api/v1/media/transcribe"));
      }

      default:
        return Response.json(
          { error: { code: "unknown_endpoint", message: "Unsupported endpoint." } },
          { status: 400 }
        );
    }
  } catch (err: unknown) {
    console.error("playground execute error:", err);
    return Response.json(
      {
        error: {
          code: "internal_error",
          message:
            err instanceof Error ? err.message : "Failed to execute playground request.",
        },
      },
      { status: 500 }
    );
  }
}
