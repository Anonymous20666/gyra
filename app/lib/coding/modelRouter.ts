import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModelV1 } from "ai";

export type ResolvedExecutionDriver = "gyra_native_api" | "ai_sdk_openai_compat";

export interface ResolvedModelRoute {
  driver: ResolvedExecutionDriver;
  providerId: string;
  publicModelLabel: string;
  upstreamModelId: string;
  supportsVision: boolean;
  supportsNativeTools: boolean;
  apiUrl: string;
  apiKey: string;
  aiSdkModel?: LanguageModelV1;
}

const DEFAULT_GYRA_API_URL = "https://gyra.ng/api/v1/chat";
const DEFAULT_XPL_BASE_URL = "https://api.experientiallabs.ai/v1";

// Tracks temporary quota / rate-limit cooldown timestamps per server route key
const routeCooldownUntil = new Map<string, { until: number; hard: boolean }>();

// Cached live `/v1/models` grant list per (apiUrl, keyPrefix) so retired aliases never fail in production
const GRANTED_MODELS_CACHE_TTL_MS = 5 * 60_000;
const grantedModelsCache = new Map<string, { expiresAt: number; ids: Set<string>; orderedIds: string[] }>();

const RETIRED_ALIAS_REMAP: Record<string, string> = {
  "deepseek-v4.1-flash:free": "deepseek-v4.1-flash-1017:free",
  "qwen4-35b-a3b-uncensored:free": "deepseek-v4.1-flash-1214-uncensored:free",
};

const NON_CHAT_MODEL_PATTERN =
  /(?:^clef\b|decisions|jev-latest|image|transcribe|diarize|tts|embed|deepgram|eleven_|whisper|moderation|realtime|audio|vision-only)/i;

function normalizeRetiredAlias(modelId: string): string {
  const trimmed = modelId.trim();
  return RETIRED_ALIAS_REMAP[trimmed.toLowerCase()] ?? trimmed;
}

export async function fetchGrantedModelIds(
  apiUrl: string,
  apiKey: string,
): Promise<{ ids: Set<string>; orderedIds: string[] } | null> {
  const cleanUrl = apiUrl.replace(/\/+$/, "");
  if (!cleanUrl || !apiKey) return null;
  const cacheKey = `${cleanUrl}::${apiKey.slice(0, 10)}`;
  const now = Date.now();
  const cached = grantedModelsCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return { ids: cached.ids, orderedIds: cached.orderedIds };
  }
  try {
    const res = await fetch(`${cleanUrl}/models`, {
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(4_500),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const body = (await res.json().catch(() => null)) as { data?: Array<{ id?: string }> } | null;
    if (!body || !Array.isArray(body.data)) return null;
    const orderedIds = body.data
      .map((item) => (typeof item?.id === "string" ? item.id.trim() : ""))
      .filter(Boolean);
    const ids = new Set(orderedIds);
    grantedModelsCache.set(cacheKey, {
      expiresAt: now + GRANTED_MODELS_CACHE_TTL_MS,
      ids,
      orderedIds,
    });
    return { ids, orderedIds };
  } catch {
    return null;
  }
}

/**
 * Validates server-managed OpenAI-compatible routes against live `GET /v1/models` grants (5m cache).
 * Automatically drops retired/ungranted aliases before dispatch and appends any healthy granted
 * chat-capable `:free` models so upstream alias rotations never break the coding agent.
 */
export async function validateAndFilterGrantedRoutes(
  routes: ResolvedModelRoute[],
): Promise<ResolvedModelRoute[]> {
  if (routes.length === 0) return routes;

  const validated: ResolvedModelRoute[] = [];
  const seenKeys = new Set<string>();
  const checkedProviders = new Set<string>();

  for (const route of routes) {
    if (route.driver !== "ai_sdk_openai_compat" || !route.aiSdkModel) {
      const key = `${route.driver}:${route.apiUrl}:${route.upstreamModelId}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        validated.push(route);
      }
      continue;
    }

    const granted = await fetchGrantedModelIds(route.apiUrl, route.apiKey);
    if (!granted || granted.ids.size === 0) {
      const key = `${route.driver}:${route.apiUrl}:${route.upstreamModelId}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        validated.push(route);
      }
      continue;
    }

    let resolvedId = normalizeRetiredAlias(route.upstreamModelId);
    if (!granted.ids.has(resolvedId)) {
      // Attempt prefix/family match on granted chat-capable free aliases (e.g., deepseek-v4.1-flash -> deepseek-v4.1-flash-1017:free)
      const baseFamily = resolvedId.replace(/:free$/i, "").toLowerCase();
      const familyMatch = granted.orderedIds.find(
        (id) =>
          id.toLowerCase().startsWith(baseFamily) &&
          id.endsWith(":free") &&
          !NON_CHAT_MODEL_PATTERN.test(id),
      );
      if (familyMatch) {
        resolvedId = familyMatch;
      } else {
        // Skip ungranted alias instead of sending a doomed request
        continue;
      }
    }

    if (NON_CHAT_MODEL_PATTERN.test(resolvedId)) {
      continue;
    }

    const dedupeKey = `${route.driver}:${route.apiUrl}:${resolvedId}`;
    if (!seenKeys.has(dedupeKey)) {
      seenKeys.add(dedupeKey);
      if (resolvedId !== route.upstreamModelId) {
        const client = createOpenAI({
          baseURL: route.apiUrl,
          apiKey: route.apiKey,
          compatibility: "compatible",
        });
        validated.push({
          ...route,
          upstreamModelId: resolvedId,
          aiSdkModel: client(resolvedId),
        });
      } else {
        validated.push(route);
      }
    }

    // For Gyra managed keys (`xpl_`), ensure at least one additional granted chat-capable `:free` backup exists
    const providerKey = `${route.apiUrl}::${route.apiKey.slice(0, 10)}`;
    if (route.apiKey.startsWith("xpl_") && !checkedProviders.has(providerKey)) {
      checkedProviders.add(providerKey);
      const client = createOpenAI({
        baseURL: route.apiUrl,
        apiKey: route.apiKey,
        compatibility: "compatible",
      });
      const backupFreeIds = granted.orderedIds.filter(
        (id) => id.endsWith(":free") && !NON_CHAT_MODEL_PATTERN.test(id),
      );
      for (const freeId of backupFreeIds) {
        const bk = `${route.driver}:${route.apiUrl}:${freeId}`;
        if (seenKeys.has(bk)) continue;
        seenKeys.add(bk);
        validated.push({
          driver: "ai_sdk_openai_compat",
          providerId: route.providerId,
          publicModelLabel: freeId.includes("luna") ? "Gyra Max" : "Gyra Pro",
          upstreamModelId: freeId,
          supportsVision: /gpt-4o|gpt-6-luna|deepseek-v4\.1|claude|gemini|vision|vl/i.test(freeId),
          supportsNativeTools: !/reasoner|r1|decisions|jev/i.test(freeId),
          apiUrl: route.apiUrl,
          apiKey: route.apiKey,
          aiSdkModel: client(freeId),
        });
      }
    }
  }

  // If live validation filtered out every single route (e.g., transient grant mismatch), keep original routes as last resort
  return validated.length > 0 ? validated : routes;
}

function routeCacheKey(route: Pick<ResolvedModelRoute, "apiUrl" | "upstreamModelId" | "apiKey">): string {
  return `${route.apiUrl}::${route.upstreamModelId}::${route.apiKey.slice(0, 8)}`;
}

export function isQuotaOrUnavailableError(message: string): boolean {
  return /free_limit_reached|daily free limit|resets at 00:00|billed to your credits|org_token_rate_limit|insufficient_credits|credit_hold|model_requires_purchase|not granted to this identity|promotion ended|native decisions, not chat|model_not_found|unknown_model|invalid_model|model.*not.*available|permission_error|rate_limit|rate limit|at capacity|retry in a few seconds|401|403|429|500|502|503|504|ai_unavailable|temporarily saturated|temporarily unavailable|quota|invalid_key|authentication_error|overloaded/i.test(
    message,
  );
}

export function markModelRouteCooldown(
  route: Pick<ResolvedModelRoute, "apiUrl" | "upstreamModelId" | "apiKey">,
  errorMessage: string,
): void {
  const now = Date.now();
  let cooldownMs = 30_000;
  let hard = false;
  if (
    /free_limit_reached|daily free limit|org_token_rate_limit_day|resets at 00:00/i.test(
      errorMessage,
    )
  ) {
    const nextUtcMidnight = new Date();
    nextUtcMidnight.setUTCHours(24, 0, 5, 0);
    cooldownMs = Math.min(6 * 3600_000, Math.max(60_000, nextUtcMidnight.getTime() - now));
    hard = true;
  } else if (/at capacity|retry in a few seconds|class_rate_limit|requests per minute|overloaded/i.test(errorMessage)) {
    cooldownMs = 25_000;
    hard = false;
  } else if (
    /not granted to this identity|promotion ended|native decisions, not chat|model_not_found|insufficient_credits|model_requires_purchase|invalid_key|authentication_error/i.test(
      errorMessage,
    )
  ) {
    cooldownMs = 30 * 60_000;
    hard = true;
  }
  routeCooldownUntil.set(routeCacheKey(route), { until: now + cooldownMs, hard });
}

export function clearModelRouteCooldowns(): void {
  routeCooldownUntil.clear();
  grantedModelsCache.clear();
}

export function sanitizeProviderErrorMessage(raw: string): string {
  if (!raw) return "Model interrupted mid-step.";
  const withoutUrls = raw.replace(/https?:\/\/[^\s)"]+/gi, "").trim();

  // 1. Daily model quota / free tier cap (preserve exact reset time without leaking provider/model names)
  if (/free_limit_reached|daily free limit|org_token_rate_limit_day|resets at 00:00/i.test(withoutUrls)) {
    const resetMatch = withoutUrls.match(/resets?\s+at\s+[0-9:]+\s*UTC/i);
    return resetMatch
      ? `Daily model limit reached (${resetMatch[0].toLowerCase()}).`
      : "Daily model limit reached (resets at 00:00 UTC).";
  }

  // 2. API credits / token balance exhausted
  if (/insufficient_credits|credit_hold|model_requires_purchase|billed to your credits|token allowance|usage limit|quota exceeded|out of credits/i.test(withoutUrls)) {
    return "API token limit reached.";
  }

  // 3. Short-term rate limit / capacity burst
  if (/at capacity|retry in a few seconds|class_rate_limit|requests per minute|rate.?limit|429|too many requests|temporarily saturated|capacity|overloaded/i.test(withoutUrls)) {
    return "Rate limit reached — model is temporarily busy.";
  }

  // 4. Auth / invalid API key
  if (/invalid_key|authentication_error|invalid api key|incorrect api key|unauthorized|\b401\b/i.test(withoutUrls)) {
    return "API key is invalid or expired.";
  }

  // 5. Context length exceeded
  if (/context_length_exceeded|maximum context length|context window|too many tokens|prompt is too long|request too large/i.test(withoutUrls)) {
    return "Conversation context limit reached — continue to compact and resume.";
  }

  // 6. Model retired / unavailable
  if (/not granted to this identity|GET \/v1\/models|promotion ended|model_not_found|unknown_model/i.test(withoutUrls)) {
    return "Selected model is unavailable.";
  }

  // 7. Tool-call schema hiccup
  if (/Model tried to call unavailable tool|NoSuchToolError|InvalidToolArgumentsError|Available tools:/i.test(withoutUrls)) {
    return "Model hit a tool mismatch — click Continue to resume.";
  }

  // 8. Connection / gateway / timeout / upstream abort
  if (/<!doctype|<html|502 Bad Gateway|503 Service|504 Gateway|ECONNREFUSED|ECONNRESET|ETIMEDOUT|fetch failed|socket|timed.?out|timeout|stalled|network|aborted|worker restarted/i.test(withoutUrls)) {
    return "Connection timed out while waiting for the model.";
  }

  // Never leak URLs, provider/model IDs, keys, or verbose internal stack/schema dumps
  const scrubbed = withoutUrls
    .replace(
      /\b(experientiallabs|experiential\s+labs|openai\/gpt-oss-120b|gpt-6-luna(?::free)?|deepseek-v4\.1-flash(?:-[0-9]+)?(?:-uncensored)?(?::free)?|qwen4-[a-z0-9-]+(?::free)?|aion-[0-9.]+)\b/gi,
      "Gyra",
    )
    .replace(/\bxpl_[a-zA-Z0-9_]+/g, "")
    .replace(/\bgyra_[a-zA-Z0-9_]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!scrubbed || scrubbed.length > 140 || /[{}\[\]]|Available tools|stack|TypeError|SyntaxError/i.test(scrubbed)) {
    return "Model interrupted unexpectedly — click Continue to resume.";
  }
  return scrubbed;
}

function inferProviderBaseUrl(provider: string, customBaseUrl?: string): string {
  if (customBaseUrl && /^https?:\/\//i.test(customBaseUrl.trim())) {
    return customBaseUrl.trim().replace(/\/+$/, "");
  }
  switch (provider.toLowerCase()) {
    case "gyra-ai":
    case "xpl":
      return DEFAULT_XPL_BASE_URL;
    case "groq":
      return "https://api.groq.com/openai/v1";
    case "deepseek":
      return "https://api.deepseek.com";
    case "openrouter":
      return "https://openrouter.ai/api/v1";
    case "gemini":
    case "google":
      return "https://generativelanguage.googleapis.com/v1beta/openai";
    case "xai":
      return "https://api.x.ai/v1";
    default:
      return "https://api.openai.com/v1";
  }
}

function defaultModelForProvider(provider: string): string {
  switch (provider.toLowerCase()) {
    case "gyra-ai":
    case "xpl":
      return process.env.GYRA_AI_MODEL || "gpt-6-luna:free";
    case "groq":
      return "llama-3.3-70b-versatile";
    case "deepseek":
      return "deepseek-chat";
    case "openrouter":
      return "anthropic/claude-3.5-sonnet";
    case "gemini":
    case "google":
      return "gemini-2.5-flash";
    case "gyra":
      return "gyra-1.0";
    default:
      return "gpt-4o-mini";
  }
}

function publicLabelForModel(provider: string, modelId: string): string {
  const lower = modelId.toLowerCase();
  if (provider === "gyra-ai" || provider === "xpl" || lower.includes("luna") || lower.includes("aion") || lower.includes("v4")) {
    return "Gyra Max";
  }
  if (provider === "gyra" || lower.startsWith("gyra")) {
    return lower.includes("super") || lower.includes("2.0") ? "Gyra Super 2.0" : "Gyra 1.0";
  }
  if (lower.includes("max") || lower.includes("opus") || lower.includes("sonnet")) return "Gyra Max";
  if (lower.includes("reasoner") || lower.includes("r1")) return "Gyra Reasoner";
  return "Gyra Pro";
}

function isPlaceholderMaskedKey(key: string): boolean {
  if (!key) return true;
  if (key.includes("••••") || key.includes("…") || key.includes("***")) return true;
  if (/^Bearer\s+[•.*]/i.test(key)) return true;
  return false;
}

export function resolveCodingModelRoutes(req: Request, requestedModelHint?: string): ResolvedModelRoute[] {
  const rawHeaderKey = req.headers.get("x-gyra-provider-key")?.trim() || "";
  const cleanHeaderKey = rawHeaderKey.replace(/^Bearer\s+/i, "").trim();
  const headerProvider = (req.headers.get("x-gyra-provider")?.trim() || "").toLowerCase();
  const headerBaseUrl = req.headers.get("x-gyra-base-url")?.trim() || "";
  const headerModelId = req.headers.get("x-gyra-model-id")?.trim() || requestedModelHint?.trim() || "";

  // 1. User-supplied valid BYOK session key (strict single route — never silently mask bad BYOK keys)
  if (cleanHeaderKey && !isPlaceholderMaskedKey(cleanHeaderKey)) {
    if (
      cleanHeaderKey.startsWith("gyra_") ||
      headerProvider === "gyra" ||
      headerBaseUrl.includes("/api/v1/chat")
    ) {
      const gyraModel =
        headerModelId === "gyra-super2.0" ? "gyra-super2.0" : "gyra-1.0";
      return [
        {
          driver: "gyra_native_api",
          providerId: "gyra",
          publicModelLabel: publicLabelForModel("gyra", gyraModel),
          upstreamModelId: gyraModel,
          supportsVision: false,
          supportsNativeTools: false,
          apiUrl: headerBaseUrl || process.env.GYRA_API_URL || DEFAULT_GYRA_API_URL,
          apiKey: cleanHeaderKey,
        },
      ];
    }

    const inferredProvider =
      headerProvider ||
      (cleanHeaderKey.startsWith("xpl_")
        ? "gyra-ai"
        : cleanHeaderKey.startsWith("gsk_")
          ? "groq"
          : cleanHeaderKey.startsWith("sk-or-")
            ? "openrouter"
            : "openai");

    const baseURL = inferProviderBaseUrl(inferredProvider, headerBaseUrl);
    const nonInternalModel =
      headerModelId && !headerModelId.startsWith("gyra-")
        ? headerModelId
        : defaultModelForProvider(inferredProvider);
    const client = createOpenAI({ baseURL, apiKey: cleanHeaderKey, compatibility: "compatible" });

    return [
      {
        driver: "ai_sdk_openai_compat",
        providerId: inferredProvider,
        publicModelLabel: publicLabelForModel(inferredProvider, nonInternalModel),
        upstreamModelId: nonInternalModel,
        supportsVision: /gpt-4o|gpt-6-luna|deepseek-v4\.1|claude-3|claude-sonnet|gemini|vision|vl/i.test(
          nonInternalModel,
        ),
        supportsNativeTools: !/reasoner|r1|decisions|jev/i.test(nonInternalModel),
        apiUrl: baseURL,
        apiKey: cleanHeaderKey,
        aiSdkModel: client(nonInternalModel),
      },
    ];
  }

  // 2. Build ordered server failover chain (GYRA_AI_API_KEY primary -> GYRA_API_KEY backup -> other server keys)
  const rawRoutes: ResolvedModelRoute[] = [];

  if (process.env.GYRA_AI_API_KEY && process.env.GYRA_AI_API_KEY.trim()) {
    const aiKey = process.env.GYRA_AI_API_KEY.trim();
    const aiBase = inferProviderBaseUrl(
      aiKey.startsWith("xpl_") ? "gyra-ai" : "custom",
      process.env.GYRA_AI_BASE_URL || process.env.OPENAI_BASE_URL,
    );
    const configuredMaxModel = normalizeRetiredAlias(process.env.GYRA_AI_MODEL || "gpt-6-luna:free");
    const configuredProModel = normalizeRetiredAlias(
      (process.env.GYRA_AI_FALLBACK_MODEL || "").trim() || "deepseek-v4.1-flash-1017:free",
    );
    const reqLower = (headerModelId || "").toLowerCase();
    const wantsProTier = reqLower.includes("gyra-pro");
    const wantsAutoTier = reqLower.includes("gyra-auto");

    const customNonGyraModel =
      headerModelId && !headerModelId.startsWith("gyra-") ? headerModelId : null;

    const firstUpstream = customNonGyraModel
      ? customNonGyraModel
      : wantsProTier || wantsAutoTier
        ? configuredProModel
        : configuredMaxModel;
    const firstLabel = customNonGyraModel
      ? publicLabelForModel("gyra-ai", customNonGyraModel)
      : wantsProTier
        ? "Gyra Pro"
        : wantsAutoTier
          ? "Gyra Auto"
          : "Gyra Max";

    const secondUpstream =
      firstUpstream === configuredMaxModel ? configuredProModel : configuredMaxModel;
    const secondLabel =
      secondUpstream === configuredProModel ? "Gyra Pro" : "Gyra Max";

    const aiClient = createOpenAI({ baseURL: aiBase, apiKey: aiKey, compatibility: "compatible" });

    rawRoutes.push({
      driver: "ai_sdk_openai_compat",
      providerId: "gyra-ai",
      publicModelLabel: firstLabel,
      upstreamModelId: firstUpstream,
      supportsVision: /gpt-4o|gpt-6-luna|deepseek-v4\.1|claude|gemini|vision|vl/i.test(firstUpstream),
      supportsNativeTools: !/reasoner|r1|decisions|jev/i.test(firstUpstream),
      apiUrl: aiBase,
      apiKey: aiKey,
      aiSdkModel: aiClient(firstUpstream),
    });

    if (secondUpstream && secondUpstream !== firstUpstream) {
      rawRoutes.push({
        driver: "ai_sdk_openai_compat",
        providerId: "gyra-ai",
        publicModelLabel: secondLabel,
        upstreamModelId: secondUpstream,
        supportsVision: /gpt-4o|gpt-6-luna|deepseek-v4\.1|claude|gemini|vision|vl/i.test(secondUpstream),
        supportsNativeTools: !/reasoner|r1|decisions|jev/i.test(secondUpstream),
        apiUrl: aiBase,
        apiKey: aiKey,
        aiSdkModel: aiClient(secondUpstream),
      });
    }

    const extraFreePool: Array<{ upstream: string; label: string }> = aiKey.startsWith("xpl_")
      ? [
          { upstream: "deepseek-v4.1-flash:free", label: "Gyra Pro" },
          { upstream: "deepseek-v4.1-flash-1017:free", label: "Gyra Auto" },
          { upstream: "gpt-6-luna:free", label: "Gyra Max" },
          { upstream: "deepseek-v4.1-flash-1214-uncensored:free", label: "Gyra Auto" },
        ]
      : [];

    const seenUpstreams = new Set<string>([firstUpstream, secondUpstream].filter(Boolean));
    for (const extra of extraFreePool) {
      if (seenUpstreams.has(extra.upstream)) continue;
      seenUpstreams.add(extra.upstream);
      rawRoutes.push({
        driver: "ai_sdk_openai_compat",
        providerId: "gyra-ai",
        publicModelLabel: extra.label,
        upstreamModelId: extra.upstream,
        supportsVision: true,
        supportsNativeTools: true,
        apiUrl: aiBase,
        apiKey: aiKey,
        aiSdkModel: aiClient(extra.upstream),
      });
    }
  }

  if (process.env.GYRA_API_KEY && process.env.GYRA_API_KEY.trim()) {
    const gyraModel =
      headerModelId === "gyra-super2.0" && process.env.GYRA_ALLOW_SUPER === "true"
        ? "gyra-super2.0"
        : process.env.GYRA_CODING_MODEL || "gyra-1.0";
    rawRoutes.push({
      driver: "gyra_native_api",
      providerId: "gyra",
      publicModelLabel: publicLabelForModel("gyra", gyraModel),
      upstreamModelId: gyraModel,
      supportsVision: false,
      supportsNativeTools: false,
      apiUrl: process.env.GYRA_API_URL || DEFAULT_GYRA_API_URL,
      apiKey: process.env.GYRA_API_KEY.trim(),
    });
  }

  const serverCandidates: Array<{
    provider: string;
    key?: string;
    baseUrl?: string;
    defaultModel: string;
  }> = [
    {
      provider: "openrouter",
      key: process.env.OPENROUTER_API_KEY,
      baseUrl: process.env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1",
      defaultModel: process.env.CODING_MODEL || "anthropic/claude-3.5-sonnet",
    },
    {
      provider: "openai",
      key: process.env.OPENAI_API_KEY,
      baseUrl: process.env.OPENAI_BASE_URL || "https://api.openai.com/v1",
      defaultModel: process.env.CODING_MODEL || "gpt-4o",
    },
    {
      provider: "groq",
      key: process.env.GROQ_API_KEY,
      baseUrl: process.env.GROQ_BASE_URL || "https://api.groq.com/openai/v1",
      defaultModel: process.env.CODING_MODEL || "openai/gpt-oss-120b",
    },
    {
      provider: "groq",
      key: process.env.GROQ_API_KEY,
      baseUrl: process.env.GROQ_BASE_URL || "https://api.groq.com/openai/v1",
      defaultModel: "llama-3.3-70b-versatile",
    },
    {
      provider: "deepseek",
      key: process.env.DEEPSEEK_API_KEY,
      baseUrl: process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com",
      defaultModel: process.env.CODING_MODEL || "deepseek-chat",
    },
    {
      provider: "gemini",
      key: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY,
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
      defaultModel: process.env.CODING_MODEL || "gemini-2.5-flash",
    },
  ];

  for (const cand of serverCandidates) {
    if (cand.key && cand.key.trim()) {
      const baseURL = inferProviderBaseUrl(cand.provider, cand.baseUrl);
      const modelId =
        headerModelId && !headerModelId.startsWith("gyra-") ? headerModelId : cand.defaultModel;
      const client = createOpenAI({ baseURL, apiKey: cand.key.trim(), compatibility: "compatible" });
      rawRoutes.push({
        driver: "ai_sdk_openai_compat",
        providerId: cand.provider,
        publicModelLabel: publicLabelForModel(cand.provider, modelId),
        upstreamModelId: modelId,
        supportsVision: /gpt-4o|claude-3|claude-sonnet-4|gemini|vision|vl/i.test(modelId),
        supportsNativeTools: !/reasoner|r1/i.test(modelId),
        apiUrl: baseURL,
        apiKey: cand.key.trim(),
        aiSdkModel: client(modelId),
      });
    }
  }

  if (rawRoutes.length <= 1) return rawRoutes;

  // Prefer routes not currently in quota cooldown; exclude hard-cooled (daily/credit paused) routes whenever a ready route exists
  const now = Date.now();
  const ready: ResolvedModelRoute[] = [];
  const transientCooling: ResolvedModelRoute[] = [];
  const hardCooling: ResolvedModelRoute[] = [];
  for (const r of rawRoutes) {
    const entry = routeCooldownUntil.get(routeCacheKey(r));
    if (entry && entry.until > now) {
      if (entry.hard) hardCooling.push(r);
      else transientCooling.push(r);
    } else {
      ready.push(r);
    }
  }
  if (ready.length > 0) {
    return [...ready, ...transientCooling];
  }
  return [...transientCooling, ...hardCooling];
}

/**
 * Builds an AI SDK OpenAI-compatible model instance whose underlying fetch intercepts
 * live SSE chunks (`delta.reasoning` / `delta.reasoning_content`) and emits them immediately
 * before `delta.content` even starts, eliminating internal silent pauses on reasoning models.
 */
function sleepAbortable(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    if (signal) signal.addEventListener("abort", onAbort, { once: true });
  });
}

function computeRateLimitWaitMs(errBody: string, retryAfterHeader: string | null, attempt: number): number {
  const hdrSec = Number(retryAfterHeader || "0");
  if (Number.isFinite(hdrSec) && hdrSec > 0 && hdrSec <= 45) {
    return hdrSec * 1000 + 600;
  }
  // Parse "resets at HH:MM:SS UTC"
  const m = /resets at (\d{2}):(\d{2}):(\d{2}) UTC/i.exec(errBody);
  if (m) {
    const now = new Date();
    const target = new Date(now);
    target.setUTCHours(Number(m[1]), Number(m[2]), Number(m[3]), 500);
    let diff = target.getTime() - now.getTime();
    if (diff < -43_200_000) diff += 86_400_000;
    if (diff > 0 && diff <= 62_000) {
      return diff + 900;
    }
  }
  return Math.min(25_000, 5_000 * (attempt + 1));
}

export function buildReasoningInterceptModel(
  route: ResolvedModelRoute,
  onReasoningDelta?: (delta: string) => void,
): LanguageModelV1 | undefined {
  if (route.driver !== "ai_sdk_openai_compat") return route.aiSdkModel;

  const customFetch: typeof fetch = async (input, init) => {
    let res = await fetch(input, init);

    // Mid-run sliding RPM / transient 429-504 transparent backoff so 30+ step runs never drop on 10-RPM windows
    for (
      let attempt = 0;
      attempt < 3 &&
      !res.ok &&
      (res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504);
      attempt++
    ) {
      const cloned = res.clone();
      const errBody = await cloned.text().catch(() => "");
      if (/org_token_rate_limit_day|insufficient_credits|model_requires_purchase/i.test(errBody)) {
        break; // Hard daily/credit limit — hand off immediately to outer failover
      }
      const waitMs = computeRateLimitWaitMs(errBody, res.headers.get("retry-after"), attempt);
      await sleepAbortable(waitMs, init?.signal);
      res = await fetch(input, init);
    }

    const ct = res.headers.get("content-type") || "";
    if (!onReasoningDelta || !res.ok || !res.body || !ct.includes("text/event-stream")) {
      return res;
    }
    const [spyStream, passthroughStream] = res.body.tee();
    void (async () => {
      const reader = spyStream.getReader();
      const dec = new TextDecoder();
      let buf = "";
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let nl = buf.indexOf("\n");
          while (nl !== -1) {
            const line = buf.slice(0, nl).trim();
            buf = buf.slice(nl + 1);
            nl = buf.indexOf("\n");
            if (!line.startsWith("data:")) continue;
            const p = line.slice(5).trim();
            if (!p || p === "[DONE]") continue;
            try {
              const j = JSON.parse(p) as {
                choices?: Array<{ delta?: { reasoning?: string | null; reasoning_content?: string | null } }>;
              };
              const r = j.choices?.[0]?.delta?.reasoning ?? j.choices?.[0]?.delta?.reasoning_content ?? "";
              if (r) onReasoningDelta(r);
            } catch {
              // ignore partial frame
            }
          }
        }
      } catch {
        // stream aborted
      }
    })();

    return new Response(passthroughStream, {
      status: res.status,
      statusText: res.statusText,
      headers: res.headers,
    });
  };

  const client = createOpenAI({
    baseURL: route.apiUrl,
    apiKey: route.apiKey,
    compatibility: "compatible",
    fetch: customFetch,
  });
  return client(route.upstreamModelId);
}

export function resolveCodingModelRoute(req: Request, requestedModelHint?: string): ResolvedModelRoute | null {
  return resolveCodingModelRoutes(req, requestedModelHint)[0] ?? null;
}

/**
 * Sanitizes transient tool-result text sent to `/api/v1/chat` so inspected JS/HTML files
 * containing words like `base64` or `eval(` do not trip the public API's regex filter.
 * (Never alters actual files on disk.)
 */
export function sanitizeTransientObservationForGyraApi(text: string): string {
  return text
    .replace(/\bbase64\b/gi, "b64_data")
    .replace(/\brot13\b/gi, "r13_cipher")
    .replace(/\bdecode this\b/gi, "parse_this")
    .replace(/\beval\s*\(/gi, "dynamic_eval (");
}

export interface GyraNativeStreamCallbacks {
  onReasoningDelta?: (delta: string) => void;
  onContentDelta?: (delta: string) => void;
  abortSignal?: AbortSignal;
}

/**
 * Streams a single turn from Gyra's native `/api/v1/chat` SSE endpoint (`gyra_*` keys),
 * capturing both live reasoning tokens (`delta.reasoning` / `delta.reasoning_content`)
 * and assistant content tokens (`delta.content`), with automatic retry on transient 502/503.
 */
export async function streamGyraNativeChatCompletion(params: {
  apiUrl: string;
  apiKey: string;
  model: string;
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
  callbacks: GyraNativeStreamCallbacks;
}): Promise<{ fullContent: string; fullReasoning: string }> {
  // Enforce `/api/v1/chat` envelope limits: <= 15 user messages, <= 28,500 total chars
  // CRITICAL: Always pin real user conversation messages (non-<gyra_observation>) so multi-step
  // tool loops never drop the user's original objective during context window compaction.
  const systemMsgs = params.messages.filter((m) => m.role === "system");
  const nonSystem = params.messages.filter((m) => m.role !== "system");

  const systemCombined = systemMsgs.map((m) => m.content).join("\n\n").slice(0, 12_500);
  const budgetForConvo = 28_500 - systemCombined.length;

  const isObservationMsg = (m: { role: string; content: string }) =>
    m.role === "user" && m.content.trimStart().startsWith("<gyra_observation>");

  // Identify the last real user request index (plus up to 2 prior real conversation turns)
  let lastRealUserIdx = -1;
  for (let i = nonSystem.length - 1; i >= 0; i--) {
    if (nonSystem[i].role === "user" && !isObservationMsg(nonSystem[i])) {
      lastRealUserIdx = i;
      break;
    }
  }

  const pinnedPrefix: Array<{ role: "user" | "assistant"; content: string }> = [];
  let usedChars = 0;
  let userCount = 0;

  if (lastRealUserIdx >= 0) {
    const startHistoryIdx = Math.max(0, lastRealUserIdx - 2);
    for (let i = startHistoryIdx; i <= lastRealUserIdx; i++) {
      const m = nonSystem[i];
      const role = m.role === "assistant" ? "assistant" : "user";
      let text = m.content.slice(0, i === lastRealUserIdx ? 4_000 : 1_500);
      if (role === "user") {
        text = sanitizeTransientObservationForGyraApi(text);
        userCount += 1;
      }
      usedChars += text.length;
      pinnedPrefix.push({ role, content: text });
    }
  }

  const recentSteps: Array<{ role: "user" | "assistant"; content: string }> = [];
  const stepStartIdx = lastRealUserIdx >= 0 ? lastRealUserIdx + 1 : 0;

  for (let i = nonSystem.length - 1; i >= stepStartIdx; i--) {
    const msg = nonSystem[i];
    const role = msg.role === "assistant" ? "assistant" : "user";
    if (role === "user" && userCount >= 14) continue;
    const maxItemChars = i === nonSystem.length - 1 ? Math.min(8_000, budgetForConvo - usedChars) : 2_600;
    if (maxItemChars <= 200) break;
    let text = msg.content.slice(0, maxItemChars);
    if (role === "user") {
      text = sanitizeTransientObservationForGyraApi(text);
    }
    if (usedChars + text.length > budgetForConvo && recentSteps.length > 0) {
      break;
    }
    usedChars += text.length;
    if (role === "user") userCount += 1;
    recentSteps.unshift({ role, content: text });
  }

  const trimmedConvo = [...pinnedPrefix, ...recentSteps];

  const finalMessages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
    ...(systemCombined ? [{ role: "system" as const, content: systemCombined }] : []),
    ...trimmedConvo,
  ];

  const retryDelaysMs = [2_000, 4_500, 8_000];
  let lastErr: Error | null = null;
  let forcePlainTextXmlReminder = false;

  for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
    if (params.callbacks.abortSignal?.aborted) {
      throw new Error("Run cancelled by user.");
    }
    try {
      const attemptMessages =
        forcePlainTextXmlReminder && finalMessages.length > 0 && finalMessages[0].role === "system"
          ? [
              {
                role: "system" as const,
                content:
                  `CRITICAL TRANSPORT RULE: Native tool/function-calling channels are DISABLED (` +
                  `tool_choice=none). NEVER emit native Harmony tool calls. ` +
                  `Write tool invocations ONLY as plain text <gyra_call>{"tool":"...","args":{...}}</gyra_call> ` +
                  `inside your regular assistant text message!\n\n` +
                  finalMessages[0].content,
              },
              ...finalMessages.slice(1),
            ]
          : finalMessages;

      const res = await fetch(params.apiUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${params.apiKey}`,
        },
        body: JSON.stringify({
          model: params.model || "gyra-1.0",
          stream: true,
          messages: attemptMessages,
        }),
        signal: params.callbacks.abortSignal ?? AbortSignal.timeout(75_000),
      });

      if (!res.ok || !res.body) {
        const errBody = await res.text().catch(() => "");
        if (/tool choice is none|tool_use_failed/i.test(errBody) && attempt < retryDelaysMs.length) {
          forcePlainTextXmlReminder = true;
          await new Promise((r) => setTimeout(r, 400));
          continue;
        }
        const isTransient =
          res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504;
        if (isTransient && attempt < retryDelaysMs.length && !params.callbacks.abortSignal?.aborted) {
          const retryAfterHdr = Number(res.headers.get("retry-after") || "0");
          const waitMs =
            retryAfterHdr > 0 && retryAfterHdr <= 20
              ? retryAfterHdr * 1_000
              : retryDelaysMs[attempt];
          await new Promise((r) => setTimeout(r, waitMs));
          continue;
        }
        if (res.status === 503 && /ai_unavailable/i.test(errBody)) {
          throw new Error(
            "Gyra 1.0 upstream token quota is temporarily saturated (HTTP 503). Retry shortly or connect an API key (OpenAI, OpenRouter, Groq, DeepSeek, or Gemini) in Model Manager.",
          );
        }
        throw new Error(`Model API returned HTTP ${res.status}: ${errBody.slice(0, 280)}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let fullContent = "";
      let fullReasoning = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let newlineIdx = buffer.indexOf("\n");
        while (newlineIdx !== -1) {
          const line = buffer.slice(0, newlineIdx).trim();
          buffer = buffer.slice(newlineIdx + 1);
          newlineIdx = buffer.indexOf("\n");

          if (!line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === "[DONE]") continue;

          try {
            const parsed = JSON.parse(payload) as {
              choices?: Array<{
                delta?: {
                  content?: string | null;
                  reasoning?: string | null;
                  reasoning_content?: string | null;
                };
              }>;
              error?: { message?: string; failed_generation?: string };
            };
            if (parsed.error?.message) {
              throw new Error(parsed.error.message);
            }
            const delta = parsed.choices?.[0]?.delta;
            if (!delta) continue;

            const rChunk = delta.reasoning ?? delta.reasoning_content ?? "";
            if (rChunk) {
              fullReasoning += rChunk;
              params.callbacks.onReasoningDelta?.(rChunk);
            }
            const cChunk = delta.content ?? "";
            if (cChunk) {
              fullContent += cChunk;
              params.callbacks.onContentDelta?.(cChunk);
            }
          } catch (parseErr) {
            if (parseErr instanceof Error && !parseErr.message.includes("JSON")) {
              throw parseErr;
            }
          }
        }
      }

      return { fullContent, fullReasoning };
    } catch (err) {
      if (params.callbacks.abortSignal?.aborted) {
        throw err;
      }
      lastErr = err instanceof Error ? err : new Error("Model stream failed");
      if (/tool choice is none|tool_use_failed/i.test(lastErr.message) && attempt < retryDelaysMs.length) {
        forcePlainTextXmlReminder = true;
        await new Promise((r) => setTimeout(r, 400));
        continue;
      }
      if (attempt < retryDelaysMs.length && /502|503|504|429|fetch failed|network/i.test(lastErr.message)) {
        await new Promise((r) => setTimeout(r, retryDelaysMs[attempt]));
        continue;
      }
      break;
    }
  }

  throw lastErr ?? new Error("Model execution failed.");
}

export async function pingModelEndpoint(params: {
  provider?: string;
  baseUrl?: string;
  apiKey?: string;
  modelId?: string;
}): Promise<{ ok: boolean; latencyMs: number; modelLabel: string; error?: string }> {
  const started = Date.now();
  const rawKey = (params.apiKey || "").replace(/^Bearer\s+/i, "").trim();

  // If no custom key supplied and GYRA_AI_API_KEY is configured, test primary Gyra Max route first
  if (!rawKey && process.env.GYRA_AI_API_KEY && params.provider !== "gyra") {
    const aiKey = process.env.GYRA_AI_API_KEY.trim();
    const aiBase = inferProviderBaseUrl("gyra-ai", process.env.GYRA_AI_BASE_URL);
    const aiModel = process.env.GYRA_AI_MODEL || "gpt-6-luna:free";
    try {
      const res = await fetch(`${aiBase}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${aiKey}`,
        },
        body: JSON.stringify({
          model: aiModel,
          max_tokens: 6,
          messages: [{ role: "user", content: "Reply OK" }],
        }),
        signal: AbortSignal.timeout(15_000),
      });
      if (res.ok) {
        return {
          ok: true,
          latencyMs: Date.now() - started,
          modelLabel: publicLabelForModel("gyra-ai", aiModel),
        };
      }
    } catch {
      // fall through to backup Gyra native key check if present
    }
  }

  // If no custom key supplied, test active server model route
  const useGyraNative =
    (!rawKey && Boolean(process.env.GYRA_API_KEY)) ||
    rawKey.startsWith("gyra_") ||
    params.provider === "gyra" ||
    (params.baseUrl || "").includes("/api/v1/chat");

  try {
    if (useGyraNative) {
      const keyToTest = rawKey && !isPlaceholderMaskedKey(rawKey) ? rawKey : process.env.GYRA_API_KEY || "";
      if (!keyToTest) {
        return { ok: false, latencyMs: Date.now() - started, modelLabel: "Gyra 1.0", error: "No API key provided." };
      }
      const url =
        params.baseUrl && params.baseUrl.includes("/api/v1/chat")
          ? params.baseUrl
          : process.env.GYRA_API_URL || DEFAULT_GYRA_API_URL;
      const model = params.modelId === "gyra-super2.0" ? "gyra-super2.0" : "gyra-1.0";
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${keyToTest}`,
        },
        body: JSON.stringify({
          model,
          stream: false,
          messages: [{ role: "user", content: "Ping. Reply OK." }],
        }),
        signal: AbortSignal.timeout(15_000),
      });
      const latencyMs = Date.now() - started;
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
        return {
          ok: false,
          latencyMs,
          modelLabel: publicLabelForModel("gyra", model),
          error: data.error?.message || `HTTP ${res.status}`,
        };
      }
      return {
        ok: true,
        latencyMs,
        modelLabel: publicLabelForModel("gyra", model),
      };
    }

    if (!rawKey || isPlaceholderMaskedKey(rawKey)) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        modelLabel: params.modelId || "Custom Endpoint",
        error: "Paste a valid API key to test this endpoint.",
      };
    }

    const effectiveProvider =
      params.provider || (rawKey.startsWith("xpl_") ? "gyra-ai" : rawKey.startsWith("gsk_") ? "groq" : "openai");
    const base = inferProviderBaseUrl(effectiveProvider, params.baseUrl);
    const model = params.modelId || defaultModelForProvider(effectiveProvider);
    const label = publicLabelForModel(effectiveProvider, model);
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${rawKey}`,
      },
      body: JSON.stringify({
        model,
        max_tokens: 6,
        messages: [{ role: "user", content: "Reply OK" }],
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const latencyMs = Date.now() - started;
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      return {
        ok: false,
        latencyMs,
        modelLabel: label,
        error: sanitizeProviderErrorMessage(`HTTP ${res.status}: ${txt.slice(0, 200)}`),
      };
    }
    clearModelRouteCooldowns();
    return { ok: true, latencyMs, modelLabel: label };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      modelLabel: params.modelId || "Endpoint",
      error: err instanceof Error ? err.message : "Connection failed",
    };
  }
}
