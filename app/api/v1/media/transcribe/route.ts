import { authorizeMediaRequest, jsonError } from "@/app/lib/mediaAuth";

const GROQ_STT_URL = "https://api.groq.com/openai/v1/audio/transcriptions";
const MAX_BYTES = 25 * 1024 * 1024;
const REMOTE_FETCH_TIMEOUT_MS = 20_000;

function isPrivateOrDisallowedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "0.0.0.0" ||
    host === "::1"
  ) {
    return true;
  }

  // IPv4 private / loopback / link-local / CGNAT ranges
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  // IPv6 unique local / link local
  if (host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80")) {
    return true;
  }

  return false;
}

function inferFilename(mimeOrPath: string, fallback = "audio.webm"): string {
  const lower = mimeOrPath.toLowerCase();
  if (lower.includes("mpeg") || lower.endsWith(".mp3")) return "audio.mp3";
  if (lower.includes("wav") || lower.endsWith(".wav")) return "audio.wav";
  if (lower.includes("mp4") || lower.includes("m4a") || lower.endsWith(".m4a")) return "audio.m4a";
  if (lower.includes("ogg") || lower.endsWith(".ogg")) return "audio.ogg";
  if (lower.includes("flac") || lower.endsWith(".flac")) return "audio.flac";
  if (lower.includes("webm") || lower.endsWith(".webm")) return "audio.webm";
  return fallback;
}

export async function POST(req: Request) {
  const auth = await authorizeMediaRequest(req, "/api/v1/media/transcribe");
  if (!auth.ok) return auth.response;

  try {
    const contentType = req.headers.get("content-type") || "";
    let audioBlob: Blob | null = null;
    let filename = "audio.webm";
    let language = "";

    if (contentType.includes("multipart/form-data")) {
      let form: FormData;
      try {
        form = await req.formData();
      } catch {
        return jsonError("invalid_request", "Expected valid multipart/form-data.", 400);
      }

      const audio = form.get("audio");
      if (!(audio instanceof Blob)) {
        return jsonError("invalid_request", "Missing `audio` file field.", 400);
      }

      audioBlob = audio;
      filename =
        audio instanceof File && audio.name
          ? audio.name
          : inferFilename(audio.type || "", "audio.webm");
      const langField = form.get("language");
      if (typeof langField === "string") language = langField.trim();
    } else if (contentType.includes("application/json")) {
      const body = (await req.json().catch(() => null)) as {
        audioUrl?: string;
        language?: string;
      } | null;

      const audioUrl = String(body?.audioUrl || "").trim();
      if (!audioUrl) {
        return jsonError(
          "invalid_request",
          "Provide either multipart/form-data with an `audio` file or JSON `{ audioUrl }`.",
          400
        );
      }

      let parsedUrl: URL;
      try {
        parsedUrl = new URL(audioUrl);
      } catch {
        return jsonError("invalid_request", "Invalid `audioUrl` format.", 400);
      }

      if (parsedUrl.protocol !== "https:") {
        return jsonError("invalid_request", "`audioUrl` must use https://.", 400);
      }

      if (isPrivateOrDisallowedHost(parsedUrl.hostname)) {
        return jsonError("invalid_request", "`audioUrl` host is not permitted.", 400);
      }

      const remoteRes = await fetch(parsedUrl.toString(), {
        signal: AbortSignal.timeout(REMOTE_FETCH_TIMEOUT_MS),
      });

      if (!remoteRes.ok) {
        return jsonError(
          "fetch_failed",
          `Could not fetch audioUrl (HTTP ${remoteRes.status}).`,
          400
        );
      }

      const contentLength = Number(remoteRes.headers.get("content-length") || "0");
      if (contentLength > MAX_BYTES) {
        return jsonError("payload_too_large", "Audio file too large (max 25MB).", 413);
      }

      const arrayBuf = await remoteRes.arrayBuffer();
      if (arrayBuf.byteLength > MAX_BYTES) {
        return jsonError("payload_too_large", "Audio file too large (max 25MB).", 413);
      }
      if (arrayBuf.byteLength === 0) {
        return jsonError("invalid_request", "Fetched audio file is empty.", 400);
      }

      const remoteType = remoteRes.headers.get("content-type") || "audio/mpeg";
      audioBlob = new Blob([arrayBuf], { type: remoteType });
      filename = inferFilename(parsedUrl.pathname || remoteType, "audio.mp3");
      if (typeof body?.language === "string") language = body.language.trim();
    } else {
      return jsonError(
        "invalid_request",
        "Expected multipart/form-data (with `audio` file) or application/json (with `audioUrl`).",
        400
      );
    }

    if (!audioBlob) {
      return jsonError("invalid_request", "Missing audio input.", 400);
    }

    if (audioBlob.size > MAX_BYTES) {
      return jsonError(
        "payload_too_large",
        "Audio file too large (max 25MB).",
        413
      );
    }

    if (!process.env.GROQ_API_KEY) {
      return jsonError(
        "provider_unavailable",
        "Transcription is not configured.",
        503
      );
    }

    const groqForm = new FormData();
    groqForm.append("file", audioBlob, filename);
    groqForm.append("model", "whisper-large-v3-turbo");
    groqForm.append("response_format", "verbose_json");
    groqForm.append("temperature", "0");
    if (language && /^[a-z]{2,3}$/i.test(language)) {
      groqForm.append("language", language.toLowerCase());
    }

    const res = await fetch(GROQ_STT_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
      },
      body: groqForm,
      signal: AbortSignal.timeout(60_000),
    });

    if (!res.ok) {
      console.error("groq stt non-OK:", res.status);
      return jsonError("provider_error", "Transcription failed.", 502);
    }

    const data = await res.json();

    return Response.json({
      text: data?.text || "",
      language: data?.language || null,
      duration: data?.duration || null,
      segments: data?.segments || [],
      balanceAfter: auth.balanceAfter,
    });
  } catch (err: any) {
    console.error("media transcribe error:", err);
    return jsonError(
      "internal_error",
      err?.message || "Transcription failed.",
      500
    );
  }
}
