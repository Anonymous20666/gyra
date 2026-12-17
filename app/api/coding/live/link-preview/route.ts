import dns from "node:dns/promises";
import net from "node:net";
import { guardCodingRoute } from "@/app/lib/coding/authGuard";

export const dynamic = "force-dynamic";

interface CachedLinkPreview {
  expiresAt: number;
  payload: {
    url: string;
    title: string;
    description?: string;
    image?: string;
    siteName?: string;
    domain: string;
    favicon?: string;
  };
}

const CACHE_TTL_MS = 10 * 60_000;
const previewCache = new Map<string, CachedLinkPreview>();

function isPrivateOrReservedIp(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) {
    const parts = ip.split(".").map((n) => Number(n));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (family === 6) {
    const low = ip.toLowerCase();
    if (low === "::" || low === "::1") return true;
    if (low.startsWith("fc") || low.startsWith("fd")) return true; // ULA
    if (low.startsWith("fe8") || low.startsWith("fe9") || low.startsWith("fea") || low.startsWith("feb")) {
      return true; // link-local
    }
    if (low.startsWith("::ffff:")) {
      return isPrivateOrReservedIp(low.slice("::ffff:".length));
    }
    return false;
  }
  return true;
}

async function assertPublicHttpUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http and https URLs are supported.");
  }
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    throw new Error("Local or internal hostnames are not allowed.");
  }
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error("Private IP addresses are not allowed.");
    }
    return parsed;
  }
  const records = await dns.lookup(host, { all: true });
  if (!records || records.length === 0) {
    throw new Error("Hostname could not be resolved.");
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error("Resolved address is private or reserved.");
    }
  }
  return parsed;
}

function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/\s+/g, " ")
    .trim();
}

function buildReadableFallbackTitle(parsed: URL): string {
  const domain = parsed.hostname.replace(/^www\./i, "");
  const segs = parsed.pathname
    .split("/")
    .map((s) => decodeURIComponent(s).trim())
    .filter(Boolean);
  if (segs.length === 0) return domain;
  const tail = segs.slice(-2).join(" / ").replace(/[-_]+/g, " ");
  return `${domain} — ${tail}`.slice(0, 96);
}

function extractMetaContent(html: string, attrName: "property" | "name", value: string): string {
  const re1 = new RegExp(
    `<meta[^>]+${attrName}=["']${value}["'][^>]+content=["']([^"']+)["'][^>]*>`,
    "i",
  );
  const m1 = re1.exec(html);
  if (m1?.[1]) return decodeHtmlEntities(m1[1]);
  const re2 = new RegExp(
    `<meta[^>]+content=["']([^"']+)["'][^>]+${attrName}=["']${value}["'][^>]*>`,
    "i",
  );
  const m2 = re2.exec(html);
  if (m2?.[1]) return decodeHtmlEntities(m2[1]);
  return "";
}

function resolveSafeSubUrl(candidate: string, base: URL): string | undefined {
  if (!candidate) return undefined;
  try {
    const resolved = new URL(candidate, base);
    if (resolved.protocol === "http:" || resolved.protocol === "https:") {
      return resolved.toString();
    }
  } catch {
    // ignore malformed relative url
  }
  return undefined;
}

async function fetchHtmlSafely(startUrl: URL): Promise<{ finalUrl: URL; html: string } | null> {
  let current = startUrl;
  for (let hop = 0; hop < 3; hop += 1) {
    const res = await fetch(current.toString(), {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(5_500),
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; GyraLinkPreview/1.0; +https://gyra.ng)",
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
      },
    });

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) return null;
      const nextUrl = new URL(loc, current);
      current = await assertPublicHttpUrl(nextUrl.toString());
      continue;
    }

    if (!res.ok || !res.body) return null;
    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    if (!contentType.includes("text/html") && !contentType.includes("application/xhtml")) {
      return { finalUrl: current, html: "" };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let html = "";
    let totalBytes = 0;
    const MAX_BYTES = 180_000;
    while (totalBytes < MAX_BYTES) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        html += decoder.decode(value, { stream: true });
        if (/<\/head>/i.test(html)) {
          void reader.cancel().catch(() => null);
          break;
        }
      }
    }
    return { finalUrl: current, html };
  }
  return null;
}

/**
 * POST /api/coding/live/link-preview
 * SSRF-hardened metadata resolver: fetches real page title, description, OG image,
 * and site name for pasted URLs so users get clean clickable & editable link titles.
 */
export async function POST(req: Request) {
  const guard = await guardCodingRoute(req, {
    bucket: "live-link-preview",
    limitPerMin: 60,
    requireMutation: false,
  });
  if (!guard.ok) return guard.response;

  try {
    const body = (await req.json()) as { url?: string };
    const rawUrl = String(body.url ?? "").trim();
    if (!rawUrl || rawUrl.length > 2_000) {
      return Response.json({ ok: false, error: "Valid URL is required." }, { status: 400 });
    }

    const parsed = await assertPublicHttpUrl(rawUrl);
    const cacheKey = parsed.toString();
    const cached = previewCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return Response.json({ ok: true, ...cached.payload, cached: true });
    }

    const domain = parsed.hostname.replace(/^www\./i, "");
    let title = buildReadableFallbackTitle(parsed);
    let description: string | undefined;
    let image: string | undefined;
    let siteName: string | undefined;
    let favicon: string | undefined = resolveSafeSubUrl("/favicon.ico", parsed);
    let finalUrl = parsed;

    try {
      const fetched = await fetchHtmlSafely(parsed);
      if (fetched) {
        finalUrl = fetched.finalUrl;
        const headHtml = fetched.html.slice(0, 120_000);
        const ogTitle =
          extractMetaContent(headHtml, "property", "og:title") ||
          extractMetaContent(headHtml, "name", "twitter:title");
        const titleTagMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(headHtml);
        const docTitle = titleTagMatch?.[1] ? decodeHtmlEntities(titleTagMatch[1]) : "";

        const resolvedTitle = (ogTitle || docTitle).slice(0, 120);
        if (resolvedTitle) title = resolvedTitle;

        const desc =
          extractMetaContent(headHtml, "property", "og:description") ||
          extractMetaContent(headHtml, "name", "description") ||
          extractMetaContent(headHtml, "name", "twitter:description");
        if (desc) description = desc.slice(0, 200);

        const rawImg =
          extractMetaContent(headHtml, "property", "og:image") ||
          extractMetaContent(headHtml, "name", "twitter:image");
        image = resolveSafeSubUrl(rawImg, finalUrl);

        const rawSite = extractMetaContent(headHtml, "property", "og:site_name");
        if (rawSite) siteName = rawSite.slice(0, 60);

        const iconMatch =
          /<link[^>]+rel=["'][^"']*icon[^"']*["'][^>]+href=["']([^"']+)["'][^>]*>/i.exec(headHtml) ||
          /<link[^>]+href=["']([^"']+)["'][^>]+rel=["'][^"']*icon[^"']*["'][^>]*>/i.exec(headHtml);
        if (iconMatch?.[1]) {
          favicon = resolveSafeSubUrl(iconMatch[1], finalUrl) ?? favicon;
        }
      }
    } catch {
      // Keep clean humanized fallback title if upstream site blocks bot fetch
    }

    const payload = {
      url: finalUrl.toString(),
      title,
      ...(description ? { description } : {}),
      ...(image ? { image } : {}),
      ...(siteName ? { siteName } : {}),
      domain: finalUrl.hostname.replace(/^www\./i, "") || domain,
      ...(favicon ? { favicon } : {}),
    };

    if (previewCache.size >= 200) {
      const oldestKey = previewCache.keys().next().value;
      if (oldestKey) previewCache.delete(oldestKey);
    }
    previewCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, payload });

    return Response.json({ ok: true, ...payload });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Invalid URL";
    return Response.json({ ok: false, error: msg }, { status: 400 });
  }
}
