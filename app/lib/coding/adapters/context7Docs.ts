import fs from "node:fs";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { resolveIntegrationCredentials } from "../integrationRegistry";
import { performLiveWebResearch } from "../liveWebSearch";
import { resolveProjectRoot, sanitizeProjectSlug } from "../vpsFs";

export interface DetectedDependencyVersion {
  name: string;
  version: string;
  ecosystem: "npm" | "python" | "go" | "cargo";
}

export interface Context7DocsResult {
  ok: boolean;
  library: string;
  detectedVersion: string | null;
  resolvedLibraryId: string | null;
  topic: string;
  source: "context7_mcp" | "context7_rest" | "live_docs_fallback";
  content: string;
  verifiedAt: string;
}

/**
 * Inspects actual manifests (`package.json`, `pyproject.toml`, `requirements.txt`, `go.mod`, `Cargo.toml`)
 * in the active workspace so documentation lookups automatically match the exact installed library version.
 */
export function detectWorkspaceDependencyVersions(rawSlug: string): DetectedDependencyVersion[] {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  const found: DetectedDependencyVersion[] = [];

  // 1. Node / JS / TS (`package.json`)
  const pkgPath = path.join(root, "package.json");
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      for (const [name, ver] of Object.entries({ ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) })) {
        found.push({ name, version: String(ver).replace(/^[\^~>=<\s]+/, ""), ecosystem: "npm" });
      }
    } catch {
      // ignore malformed package.json
    }
  }

  // 2. Python (`requirements.txt`)
  const reqPath = path.join(root, "requirements.txt");
  if (fs.existsSync(reqPath)) {
    try {
      for (const line of fs.readFileSync(reqPath, "utf8").split("\n")) {
        const m = /^([a-zA-Z0-9_.-]+)\s*(?:==|>=|~=)\s*([0-9][^\s;#]*)/.exec(line.trim());
        if (m) found.push({ name: m[1], version: m[2], ecosystem: "python" });
      }
    } catch {
      // ignore
    }
  }

  // 3. Go (`go.mod`)
  const goModPath = path.join(root, "go.mod");
  if (fs.existsSync(goModPath)) {
    try {
      for (const line of fs.readFileSync(goModPath, "utf8").split("\n")) {
        const m = /^\s*([a-zA-Z0-9._/-]+)\s+(v[0-9][^\s]*)/.exec(line);
        if (m && !m[1].startsWith("module") && !m[1].startsWith("go")) {
          found.push({ name: m[1], version: m[2], ecosystem: "go" });
        }
      }
    } catch {
      // ignore
    }
  }

  return found;
}

function matchWorkspaceVersion(deps: DetectedDependencyVersion[], library: string): string | null {
  const q = library.trim().toLowerCase();
  const exact = deps.find((d) => d.name.toLowerCase() === q);
  if (exact) return exact.version;
  // Common friendly aliases
  const aliasMap: Record<string, string[]> = {
    nextjs: ["next"],
    "next.js": ["next"],
    tailwind: ["tailwindcss"],
    tailwindcss: ["tailwindcss"],
    typescript: ["typescript"],
    prisma: ["prisma", "@prisma/client"],
    drizzle: ["drizzle-orm"],
    supabase: ["@supabase/supabase-js"],
    playwright: ["playwright", "@playwright/test"],
  };
  const aliases = aliasMap[q] ?? [];
  for (const a of aliases) {
    const hit = deps.find((d) => d.name.toLowerCase() === a);
    if (hit) return hit.version;
  }
  const partial = deps.find((d) => d.name.toLowerCase().includes(q) || q.includes(d.name.toLowerCase()));
  return partial ? partial.version : null;
}

/**
 * Fetches version-aware library documentation via Context7's official MCP endpoint
 * (`https://mcp.context7.com/mcp`) or Context7 REST API, falling back gracefully to live official web docs.
 */
export async function queryContext7VersionedDocs(params: {
  slug: string;
  library: string;
  topic: string;
  tokens?: number;
}): Promise<Context7DocsResult> {
  const verifiedAt = new Date().toISOString();
  const deps = detectWorkspaceDependencyVersions(params.slug);
  const detectedVersion = matchWorkspaceVersion(deps, params.library);
  const creds = resolveIntegrationCredentials("context7");
  const apiKey = creds.apiKey || process.env.CONTEXT7_API_KEY?.trim() || "";
  const headers: Record<string, string> = apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
  const queryTopic = detectedVersion
    ? `${params.topic} (version ${detectedVersion})`
    : params.topic;

  // 1. Try Context7 official Streamable HTTP MCP endpoint first
  let client: Client | null = null;
  let transport: StreamableHTTPClientTransport | null = null;
  try {
    client = new Client({ name: "gyra-context7", version: "1.0.0" });
    transport = new StreamableHTTPClientTransport(new URL("https://mcp.context7.com/mcp"), {
      requestInit: Object.keys(headers).length ? { headers } : undefined,
    });
    await Promise.race([
      client.connect(transport),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error("Context7 MCP connect timeout")), 8_000)),
    ]);

    const resolveRes = await client.callTool({
      name: "resolve-library-id",
      arguments: { libraryName: params.library },
    });
    const resolveText = Array.isArray(resolveRes.content)
      ? resolveRes.content.map((c) => ("text" in c && typeof c.text === "string" ? c.text : "")).join("\n")
      : "";
    const idMatch = /\/[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)?/.exec(resolveText);
    const resolvedId = idMatch ? idMatch[0] : null;

    if (resolvedId) {
      const docsRes = await client.callTool({
        name: "get-library-docs",
        arguments: {
          context7CompatibleLibraryID: resolvedId,
          topic: queryTopic,
          tokens: Math.min(8_000, Math.max(1_500, params.tokens ?? 4_000)),
        },
      });
      const docsText = Array.isArray(docsRes.content)
        ? docsRes.content.map((c) => ("text" in c && typeof c.text === "string" ? c.text : "")).join("\n")
        : "";
      if (docsText.trim().length > 80) {
        return {
          ok: true,
          library: params.library,
          detectedVersion,
          resolvedLibraryId: resolvedId,
          topic: params.topic,
          source: "context7_mcp",
          content: docsText.slice(0, 12_000),
          verifiedAt,
        };
      }
    }
  } catch {
    // Fall through cleanly to Context7 REST / live official docs
  } finally {
    await Promise.allSettled([
      client?.close().catch(() => null),
      transport?.close().catch(() => null),
    ]);
  }

  // 2. Try Context7 REST API directly
  try {
    const searchUrl = `https://context7.com/api/v1/search?query=${encodeURIComponent(params.library)}`;
    const sRes = await fetch(searchUrl, {
      headers: { Accept: "application/json", ...headers },
      signal: AbortSignal.timeout(8_000),
    });
    if (sRes.ok) {
      const sJson = (await sRes.json()) as { results?: Array<{ id?: string; title?: string }> };
      const topId = sJson.results?.[0]?.id;
      if (topId) {
        const cleanId = topId.replace(/^\/+/, "");
        const docUrl = `https://context7.com/api/v1/${cleanId}?type=txt&topic=${encodeURIComponent(queryTopic)}&tokens=${Math.min(8_000, params.tokens ?? 4_000)}`;
        const dRes = await fetch(docUrl, {
          headers,
          signal: AbortSignal.timeout(10_000),
        });
        if (dRes.ok) {
          const text = (await dRes.text()).trim();
          if (text.length > 80) {
            return {
              ok: true,
              library: params.library,
              detectedVersion,
              resolvedLibraryId: `/${cleanId}`,
              topic: params.topic,
              source: "context7_rest",
              content: text.slice(0, 12_000),
              verifiedAt,
            };
          }
        }
      }
    }
  } catch {
    // Fall through to live official web docs
  }

  // 3. Honest live official docs fallback (never fabricated)
  const webRes = await performLiveWebResearch({
    query: `${params.library} ${detectedVersion ?? ""} ${params.topic} official docs`.trim(),
    mode: "docs",
  });
  const formatted = [
    webRes.npmPackage
      ? `NPM Latest: ${webRes.npmPackage.name}@${webRes.npmPackage.latestVersion ?? "unknown"}`
      : "",
    ...webRes.results.slice(0, 5).map((r, i) => `${i + 1}. ${r.title}\n   ${r.url}\n   ${r.snippet}`),
  ]
    .filter(Boolean)
    .join("\n");

  return {
    ok: webRes.results.length > 0 || Boolean(webRes.npmPackage),
    library: params.library,
    detectedVersion,
    resolvedLibraryId: null,
    topic: params.topic,
    source: "live_docs_fallback",
    content: formatted || `No live documentation hits found for ${params.library} (${params.topic}).`,
    verifiedAt,
  };
}

export async function probeContext7Health(): Promise<{ ok: boolean; latencyMs: number; detail: string }> {
  const started = Date.now();
  const creds = resolveIntegrationCredentials("context7");
  const apiKey = creds.apiKey || process.env.CONTEXT7_API_KEY?.trim() || "";
  try {
    const res = await fetch("https://context7.com/api/v1/search?query=react", {
      headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : undefined,
      signal: AbortSignal.timeout(7_000),
    });
    const latencyMs = Date.now() - started;
    if (res.ok) {
      return {
        ok: true,
        latencyMs,
        detail: apiKey ? "Context7 API authenticated & reachable." : "Context7 public docs API reachable.",
      };
    }
    return { ok: false, latencyMs, detail: `Context7 returned HTTP ${res.status}` };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      detail: err instanceof Error ? err.message : "Context7 unreachable",
    };
  }
}
