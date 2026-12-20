export interface WebResearchHit {
  title: string;
  url: string;
  snippet: string;
  sourceType: "official_registry" | "official_docs" | "web";
}

export interface NpmPackageCheck {
  name: string;
  latestVersion: string | null;
  deprecated: string | null;
  description: string;
  homepage: string | null;
  nodeEngines: string | null;
  publishedAt: string | null;
}

export interface LiveWebSearchResult {
  ok: boolean;
  query: string;
  mode: "general" | "npm" | "docs";
  verifiedAt: string;
  npmPackage?: NpmPackageCheck | null;
  results: WebResearchHit[];
}

const OFFICIAL_DOMAINS = [
  "core.telegram.org",
  "react.dev",
  "nextjs.org",
  "nodejs.org",
  "developer.mozilla.org",
  "typescriptlang.org",
  "tailwindcss.com",
  "sqlite.org",
  "docs.python.org",
  "npmjs.com",
  "pypi.org",
  "playwright.dev",
  "codemirror.net",
  "vite.dev",
];

function stripHtmlTags(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function decodeDdgRedirectUrl(href: string): string {
  try {
    if (href.includes("uddg=")) {
      const u = new URL(href.startsWith("//") ? `https:${href}` : href, "https://html.duckduckgo.com");
      const target = u.searchParams.get("uddg");
      if (target) return decodeURIComponent(target);
    }
  } catch {
    // ignore malformed redirect
  }
  return href.startsWith("//") ? `https:${href}` : href;
}

async function inspectExactNpmPackage(pkgName: string): Promise<NpmPackageCheck | null> {
  const cleaned = pkgName.trim().toLowerCase();
  if (!/^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/.test(cleaned)) {
    return null;
  }
  try {
    const res = await fetch(`https://registry.npmjs.org/${encodeURIComponent(cleaned).replace("%40", "@")}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(7_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      name?: string;
      description?: string;
      homepage?: string;
      "dist-tags"?: { latest?: string };
      time?: Record<string, string>;
      versions?: Record<
        string,
        {
          deprecated?: string;
          engines?: { node?: string };
        }
      >;
    };
    const latest = data["dist-tags"]?.latest ?? null;
    const latestMeta = latest && data.versions ? data.versions[latest] : undefined;
    return {
      name: data.name || cleaned,
      latestVersion: latest,
      deprecated: latestMeta?.deprecated ? String(latestMeta.deprecated) : null,
      description: String(data.description || ""),
      homepage: data.homepage ? String(data.homepage) : null,
      nodeEngines: latestMeta?.engines?.node ? String(latestMeta.engines.node) : null,
      publishedAt: latest && data.time?.[latest] ? data.time[latest] : null,
    };
  } catch {
    return null;
  }
}

async function searchDuckDuckGoHtml(query: string, maxResults = 8): Promise<WebResearchHit[]> {
  try {
    const form = new URLSearchParams({ q: query });
    const res = await fetch("https://html.duckduckgo.com/html/", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36",
      },
      body: form.toString(),
      signal: AbortSignal.timeout(8_500),
    });
    if (!res.ok) return [];
    const html = await res.text();
    const hits: WebResearchHit[] = [];

    const blockRegex = /<div class="links_main[\s\S]*?<\/div>\s*<\/div>/gi;
    let m = blockRegex.exec(html);
    while (m && hits.length < maxResults) {
      const block = m[0];
      const titleMatch = /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(block);
      const snippetMatch = /<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>|<div[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/div>/i.exec(
        block,
      );
      if (titleMatch) {
        const url = decodeDdgRedirectUrl(titleMatch[1]);
        const title = stripHtmlTags(titleMatch[2]);
        const snippet = stripHtmlTags(snippetMatch?.[1] || snippetMatch?.[2] || "");
        if (/^https?:\/\//i.test(url) && title) {
          const isOfficial = OFFICIAL_DOMAINS.some((d) => url.includes(d));
          hits.push({
            title,
            url,
            snippet: snippet.slice(0, 320),
            sourceType: isOfficial ? "official_docs" : "web",
          });
        }
      }
      m = blockRegex.exec(html);
    }
    return hits;
  } catch {
    return [];
  }
}

async function searchNpmObjectsFallback(query: string): Promise<WebResearchHit[]> {
  try {
    const res = await fetch(
      `https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(query)}&size=5`,
      { signal: AbortSignal.timeout(6_500) },
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      objects?: Array<{
        package?: {
          name?: string;
          version?: string;
          description?: string;
          date?: string;
          links?: { npm?: string; homepage?: string };
        };
      }>;
    };
    return (data.objects ?? [])
      .map((o) => o.package)
      .filter((p): p is NonNullable<typeof p> => Boolean(p?.name))
      .map((p) => ({
        title: `${p.name}@${p.version ?? "latest"}`,
        url: p.links?.homepage || p.links?.npm || `https://www.npmjs.com/package/${p.name}`,
        snippet: `${p.description || "npm package"} (published ${p.date ? p.date.slice(0, 10) : "current"})`,
        sourceType: "official_registry" as const,
      }));
  } catch {
    return [];
  }
}

export async function performLiveWebResearch(params: {
  query: string;
  mode?: "general" | "npm" | "docs";
}): Promise<LiveWebSearchResult> {
  const verifiedAt = new Date().toISOString();
  const query = params.query.trim();
  const mode = params.mode ?? "general";

  if (!query) {
    return { ok: false, query: "", mode, verifiedAt, results: [] };
  }

  let npmPackage: NpmPackageCheck | null = null;
  if (mode === "npm" || /^[a-z@][a-z0-9-_./]*$/i.test(query.split(/\s+/)[0])) {
    const candidatePkg = mode === "npm" ? query.split(/\s+/)[0] : query;
    if (!candidatePkg.includes(" ")) {
      npmPackage = await inspectExactNpmPackage(candidatePkg);
    }
  }

  const effectiveDdgQuery =
    mode === "docs" ? `${query} official documentation` : mode === "npm" ? `${query} npm package` : query;

  const [ddgHits, npmHits] = await Promise.all([
    searchDuckDuckGoHtml(effectiveDdgQuery, 8),
    mode === "npm" ? searchNpmObjectsFallback(query) : Promise.resolve([]),
  ]);

  // Rank official_docs & official_registry first
  const combined = [...npmHits, ...ddgHits];
  const seenUrls = new Set<string>();
  const deduped: WebResearchHit[] = [];
  for (const hit of combined) {
    if (seenUrls.has(hit.url)) continue;
    seenUrls.add(hit.url);
    deduped.push(hit);
  }
  deduped.sort((a, b) => {
    const rank = (s: WebResearchHit["sourceType"]) =>
      s === "official_docs" ? 0 : s === "official_registry" ? 1 : 2;
    return rank(a.sourceType) - rank(b.sourceType);
  });

  // Fallback to GitHub public repository search if DDG HTML gets throttled on general/docs queries
  if (deduped.length === 0) {
    try {
      const ghRes = await fetch(
        `https://api.github.com/search/repositories?q=${encodeURIComponent(query)}&per_page=5`,
        {
          headers: { Accept: "application/vnd.github+json", "User-Agent": "Vinsin-Coding-Agent" },
          signal: AbortSignal.timeout(6_000),
        },
      );
      if (ghRes.ok) {
        const ghData = (await ghRes.json()) as {
          items?: Array<{ full_name: string; html_url: string; description: string; updated_at: string }>;
        };
        for (const item of ghData.items ?? []) {
          deduped.push({
            title: item.full_name,
            url: item.html_url,
            snippet: `${item.description || "Repository"} (updated ${item.updated_at?.slice(0, 10) || "recent"})`,
            sourceType: "web",
          });
        }
      }
    } catch {
      // ignore fallback failure
    }
  }

  return {
    ok: true,
    query,
    mode,
    verifiedAt,
    npmPackage,
    results: deduped.slice(0, 8),
  };
}
