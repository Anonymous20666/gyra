import {
  getClientIP,
  logSecurityEvent,
  rateLimit,
  rateLimitResponse,
} from "../../security";
import { resolveAiUserAuth } from "@/app/lib/apiUserAuth";

const GROQ_STT_URL = "https://api.groq.com/openai/v1/audio/transcriptions";
const MAX_BYTES = 15 * 1024 * 1024;

export async function POST(req: Request) {
  try {
    const clientIP = getClientIP(req);
    const auth = await resolveAiUserAuth(req);

    // Rate-limit: tighter for anonymous dashboard voice users, higher for authenticated users
    const ipLimit = rateLimit(
      auth.ok ? `transcribe-user:${auth.userId}` : `transcribe-ip:${clientIP}`,
      auth.ok ? 30 : 10,
      60 * 1000
    );
    if (!ipLimit.success) {
      logSecurityEvent("rate_limit", { ip: clientIP, path: "/api/v1/transcribe" });
      return rateLimitResponse(ipLimit.resetAt);
    }

    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return Response.json(
        { error: { code: "invalid_request", message: "Expected multipart/form-data." } },
        { status: 400 }
      );
    }

    const audio = form.get("audio");
    if (!(audio instanceof Blob)) {
      return Response.json(
        { error: { code: "invalid_request", message: "Missing `audio` file field." } },
        { status: 400 }
      );
    }

    if (audio.size === 0) {
      return Response.json(
        { error: { code: "invalid_request", message: "Audio recording is empty." } },
        { status: 400 }
      );
    }

    if (audio.size > MAX_BYTES) {
      return Response.json(
        { error: { code: "payload_too_large", message: "Audio file too large (max 15MB)." } },
        { status: 413 }
      );
    }

    if (!process.env.GROQ_API_KEY) {
      return Response.json(
        { error: { code: "provider_unavailable", message: "Speech transcription is not configured." } },
        { status: 503 }
      );
    }

    const filename =
      audio instanceof File && audio.name ? audio.name : "speech.webm";

    const groqForm = new FormData();
    groqForm.append("file", audio, filename);
    groqForm.append("model", "whisper-large-v3-turbo");
    groqForm.append("response_format", "verbose_json");
    groqForm.append("temperature", "0");

    const res = await fetch(GROQ_STT_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
      },
      body: groqForm,
      signal: AbortSignal.timeout(45_000),
    });

    if (!res.ok) {
      console.error("voice transcribe groq non-OK:", res.status);
      return Response.json(
        { error: { code: "provider_error", message: "Transcription failed." } },
        { status: 502 }
      );
    }

    const data = await res.json();
    return Response.json({
      text: data?.text || "",
      language: data?.language || null,
      duration: data?.duration || null,
    });
  } catch (err: any) {
    console.error("voice transcribe error:", err);
    return Response.json(
      { error: { code: "internal_error", message: err?.message || "Transcription failed." } },
      { status: 500 }
    );
  }
}
