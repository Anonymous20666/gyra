import dns from "node:dns/promises";
import net from "node:net";
import * as cheerio from "cheerio";

const BROWSER_USE_BASE = process.env.GYRA_BROWSER_USE_URL || "http://127.0.0.1:3015";

export interface LiveCrawledPage {
  url: string;
  path: string;
  title: string;
  status: number;
  depth: number;
  rawBytes: number;
  cleanTokens: number;
  headings: string[];
  linksFound: number;
  codeBlocks: number;
  summary: string;
  markdownSection: string;
}

export interface LiveCrawlResult {
  targetUrl: string;
  domain: string;
  strategy: "adaptive" | "bfs_docs" | "focused";
  maxDepth: number;
  jsRendered: boolean;
  robotsRespected: boolean;
  totalRawBytes: number;
  totalCleanTokens: number;
  tokenReductionPct: number;
  durationMs: number;
  pages: LiveCrawledPage[];
  markdown: string;
  structuredJson: string;
  savedFilePath: string;
}

function isRestrictedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    if (
      ip.startsWith("10.") ||
      ip.startsWith("127.") ||
      ip.startsWith("169.254.") ||
      ip.startsWith("192.168.") ||
      ip.startsWith("0.")
    ) {
      return true;
    }
    const second = Number(ip.split(".")[1] ?? "0");
    if (ip.startsWith("172.") && second >= 16 && second <= 31) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const low = ip.toLowerCase();
    return low === "::1" || low.startsWith("fc") || low.startsWith("fd") || low.startsWith("fe80");
  }
  return true;
}

export async function validatePublicCrawlUrl(rawUrl: string): Promise<URL> {
  const trimmed = rawUrl.trim();
  const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const parsed = new URL(normalized);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Only http:// and https:// URLs can be crawled.");
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal"
  ) {
    throw new Error("Crawling internal or local hosts is prohibited.");
  }
  if (net.isIP(host)) {
    if (isRestrictedIp(host)) throw new Error("Crawling private or loopback IPs is prohibited.");
    return parsed;
  }
  const records = await dns.lookup(host, { all: true });
  if (records.length === 0) throw new Error(`Unable to resolve hostname ${host}.`);
  for (const rec of records) {
    if (isRestrictedIp(rec.address)) {
      throw new Error(`Host ${host} resolves to a restricted non-public IP address.`);
    }
  }
  return parsed;
}

async function checkRobotsAllowed(origin: string, targetPath: string): Promise<boolean> {
  try {
    const res = await fetch(`${origin}/robots.txt`, {
      headers: { "User-Agent": "GyraCrawler/1.0" },
      signal: AbortSignal.timeout(3_500),
    });
    if (!res.ok) return true;
    const txt = await res.text();
    let appliesToWildcard = false;
    for (const rawLine of txt.split(/\r?\n/)) {
      const line = rawLine.split("#")[0].trim();
      if (!line) continue;
      if (/^user-agent:\s*\*/i.test(line)) {
        appliesToWildcard = true;
      } else if (/^user-agent:/i.test(line)) {
        appliesToWildcard = false;
      } else if (appliesToWildcard && /^disallow:/i.test(line)) {
        const rule = line.replace(/^disallow:\s*/i, "").trim();
        if (rule === "/" || (rule.length > 1 && targetPath.startsWith(rule))) {
          return false;
        }
      }
    }
    return true;
  } catch {
    return true;
  }
}

async function fetchPageHtml(url: string, jsRender: boolean): Promise<{ html: string; status: number; finalUrl: string }> {
  if (jsRender) {
    try {
      const res = await fetch(`${BROWSER_USE_BASE}/crawl/render`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, waitMs: 550 }),
        signal: AbortSignal.timeout(16_000),
      });
      if (res.ok) {
        const data = (await res.json()) as { html?: string; status?: number; url?: string };
        if (data.html) {
          return { html: data.html, status: data.status ?? 200, finalUrl: data.url || url };
        }
      }
    } catch {
      // fall back to direct HTTP fetch if headless daemon is busy
    }
  }

  const res = await fetch(url, {
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; GyraWorkspaceCrawler/1.0)",
      Accept: "text/html,application/xhtml+xml",
    },
    redirect: "follow",
    signal: AbortSignal.timeout(12_000),
  });
  const html = await res.text();
  return { html, status: res.status, finalUrl: res.url || url };
}

function extractCleanPage(
  html: string,
  pageUrl: URL,
  status: number,
  depth: number,
): { page: LiveCrawledPage; sameOriginLinks: string[] } {
  const rawBytes = Buffer.byteLength(html, "utf8");
  const $ = cheerio.load(html);

  const sameOriginLinks: string[] = [];
  $("a[href]").each((_i, el) => {
    const href = $(el).attr("href");
    if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("javascript:")) return;
    try {
      const next = new URL(href, pageUrl.toString());
      next.hash = "";
      if (next.origin === pageUrl.origin && (next.protocol === "http:" || next.protocol === "https:")) {
        if (!/\.(png|jpg|jpeg|gif|svg|webp|pdf|zip|mp4|css|js|ico)$/i.test(next.pathname)) {
          sameOriginLinks.push(next.toString());
        }
      }
    } catch {
      // ignore invalid URL
    }
  });

  const codeBlocks = $("pre, code").length;
  const title =
    $("title").first().text().trim() ||
    $("h1").first().text().trim() ||
    pageUrl.pathname ||
    pageUrl.hostname;

  $("script, style, noscript, svg, iframe, nav, footer, header, aside, [aria-hidden='true']").remove();

  const headings: string[] = [];
  $("h1, h2, h3").each((_i, el) => {
    const h = $(el).text().replace(/\s+/g, " ").trim();
    if (h && headings.length < 12) headings.push(h);
  });

  const blocks: string[] = [];
  $("h1, h2, h3, p, li, pre").each((_i, el) => {
    const tag = (el.tagName || "").toLowerCase();
    const text = $(el).text().replace(/\s+/g, " ").trim();
    if (!text || text.length < 3) return;
    if (tag === "h1") blocks.push(`## ${text}`);
    else if (tag === "h2") blocks.push(`### ${text}`);
    else if (tag === "h3") blocks.push(`#### ${text}`);
    else if (tag === "li") blocks.push(`- ${text}`);
    else if (tag === "pre") blocks.push(`\`\`\`\n${$(el).text().trim().slice(0, 1200)}\n\`\`\``);
    else blocks.push(text);
  });

  const bodyMarkdown =
    blocks.length > 0
      ? blocks.slice(0, 45).join("\n\n").slice(0, 4_800)
      : $("body").text().replace(/\s+/g, " ").trim().slice(0, 3_600);

  const summary =
    $("meta[name='description']").attr("content")?.trim() ||
    blocks.find((b) => !b.startsWith("#") && !b.startsWith("```") && b.length > 35)?.slice(0, 220) ||
    title;

  const cleanTokens = Math.max(12, Math.round(bodyMarkdown.length / 4));
  const markdownSection = `## ${title}\n- **URL**: \`${pageUrl.toString()}\` (HTTP ${status} · Depth ${depth} · ${cleanTokens} clean tokens)\n- **Summary**: ${summary}\n\n${bodyMarkdown}`;

  return {
    page: {
      url: pageUrl.toString(),
      path: pageUrl.pathname || "/",
      title: title.slice(0, 120),
      status,
      depth,
      rawBytes,
      cleanTokens,
      headings,
      linksFound: sameOriginLinks.length,
      codeBlocks,
      summary: summary.slice(0, 240),
      markdownSection,
    },
    sameOriginLinks: Array.from(new Set(sameOriginLinks)),
  };
}

export async function runLiveWebCrawl(params: {
  url: string;
  strategy?: "adaptive" | "bfs_docs" | "focused";
  maxDepth?: number;
  maxPages?: number;
  jsRender?: boolean;
}): Promise<LiveCrawlResult> {
  const started = Date.now();
  const seedUrl = await validatePublicCrawlUrl(params.url);
  const strategy = params.strategy ?? "adaptive";
  const maxDepth = Math.min(Math.max(params.maxDepth ?? 2, 1), 3);
  const maxPages =
    strategy === "focused" ? 1 : Math.min(Math.max(params.maxPages ?? (maxDepth === 1 ? 3 : 5), 1), 6);
  const jsRender = Boolean(params.jsRender);

  const robotsAllowed = await checkRobotsAllowed(seedUrl.origin, seedUrl.pathname || "/");
  if (!robotsAllowed) {
    throw new Error(`Crawling ${seedUrl.pathname || "/"} is disallowed by ${seedUrl.origin}/robots.txt.`);
  }

  const visited = new Set<string>();
  const queue: Array<{ url: string; depth: number }> = [{ url: seedUrl.toString(), depth: 0 }];
  const pages: LiveCrawledPage[] = [];

  while (queue.length > 0 && pages.length < maxPages) {
    const item = queue.shift()!;
    if (visited.has(item.url)) continue;
    visited.add(item.url);

    try {
      const target = await validatePublicCrawlUrl(item.url);
      const allowed = item.depth === 0 ? true : await checkRobotsAllowed(target.origin, target.pathname || "/");
      if (!allowed) continue;

      const { html, status, finalUrl } = await fetchPageHtml(target.toString(), jsRender);
      const finalParsed = new URL(finalUrl);
      const { page, sameOriginLinks } = extractCleanPage(html, finalParsed, status, item.depth);
      pages.push(page);

      if (item.depth < maxDepth && pages.length < maxPages) {
        // Prioritize doc/guide/api subpaths in adaptive & bfs_docs modes
        const ranked = sameOriginLinks.sort((a, b) => {
          const score = (u: string) => (/\/(docs|api|guide|reference|getting-started)/i.test(u) ? 0 : 1);
          return score(a) - score(b);
        });
        for (const nextLink of ranked.slice(0, 8)) {
          if (!visited.has(nextLink)) {
            queue.push({ url: nextLink, depth: item.depth + 1 });
          }
        }
      }
    } catch (err) {
      if (pages.length === 0) throw err;
    }
  }

  const totalRawBytes = pages.reduce((acc, p) => acc + p.rawBytes, 0);
  const totalCleanTokens = pages.reduce((acc, p) => acc + p.cleanTokens, 0);
  const rawTokenEquiv = Math.max(1, Math.round(totalRawBytes / 4));
  const tokenReductionPct = Math.max(0, Math.min(99, Math.round((1 - totalCleanTokens / rawTokenEquiv) * 100)));
  const slugSafeDomain = seedUrl.hostname.replace(/[^a-z0-9.-]+/gi, "-").toLowerCase();
  const savedFilePath = `src/crawled/${slugSafeDomain.replace(/\./g, "-")}.md`;

  const markdown = [
    `# Crawled Knowledge: ${seedUrl.hostname}`,
    `> Source: ${seedUrl.toString()} · Strategy: ${strategy} · Engine: ${jsRender ? "Vinsin Headless Engine" : "Vinsin Fast Fetch"} · Pages: ${pages.length} · Token reduction: ${tokenReductionPct}%`,
    "",
    ...pages.map((p) => p.markdownSection),
  ].join("\n\n");

  const structuredJson = JSON.stringify(
    {
      domain: seedUrl.hostname,
      source: seedUrl.toString(),
      crawledAt: new Date().toISOString(),
      pagesCount: pages.length,
      totalRawBytes,
      totalCleanTokens,
      tokenReductionPct,
      pages: pages.map((p) => ({
        url: p.url,
        title: p.title,
        status: p.status,
        depth: p.depth,
        cleanTokens: p.cleanTokens,
        headings: p.headings,
        summary: p.summary,
      })),
    },
    null,
    2,
  );

  return {
    targetUrl: seedUrl.toString(),
    domain: seedUrl.hostname,
    strategy,
    maxDepth,
    jsRendered: jsRender,
    robotsRespected: true,
    totalRawBytes,
    totalCleanTokens,
    tokenReductionPct,
    durationMs: Date.now() - started,
    pages,
    markdown,
    structuredJson,
    savedFilePath,
  };
}
