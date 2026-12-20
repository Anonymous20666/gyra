import { getGitHubAccountInfo, listGitHubRepositories } from "../devPack";
import {
  getIntegrationSpec,
  isHostBinaryInstalled,
  resolveIntegrationCredentials,
} from "../integrationRegistry";
import { probeBrowserToolingHealth } from "./browserMcpBridge";
import { probeContext7Health } from "./context7Docs";
import { listBitbucketRepositories, listGitLabProjects, verifyGitLabConnection } from "./gitProviders";

/* ==================== VERCEL NATIVE API ADAPTER ==================== */

function getVercelAuth() {
  const creds = resolveIntegrationCredentials("vercel");
  const token = creds.token || process.env.VERCEL_TOKEN?.trim() || "";
  if (!token) throw new Error("Vercel is not connected. Add VERCEL_TOKEN in Integration Manager.");
  return { token, teamId: creds.teamId || process.env.VERCEL_TEAM_ID?.trim() || "" };
}

export async function vercelListProjects() {
  const { token, teamId } = getVercelAuth();
  const qs = teamId ? `?teamId=${encodeURIComponent(teamId)}&limit=25` : "?limit=25";
  const res = await fetch(`https://api.vercel.com/v9/projects${qs}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`Vercel API error (HTTP ${res.status})`);
  const json = (await res.json()) as {
    projects?: Array<{ id: string; name: string; framework?: string | null; updatedAt?: number }>;
  };
  return (json.projects ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    framework: p.framework || "unknown",
    updatedAt: p.updatedAt ? new Date(p.updatedAt).toISOString() : null,
  }));
}

export async function vercelListDeployments(projectNameOrId?: string) {
  const { token, teamId } = getVercelAuth();
  const url = new URL("https://api.vercel.com/v6/deployments");
  url.searchParams.set("limit", "15");
  if (teamId) url.searchParams.set("teamId", teamId);
  if (projectNameOrId?.trim()) url.searchParams.set("projectId", projectNameOrId.trim());
  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`Vercel deployments error (HTTP ${res.status})`);
  const json = (await res.json()) as {
    deployments?: Array<{
      uid: string;
      name: string;
      url?: string;
      state?: string;
      target?: string | null;
      created?: number;
    }>;
  };
  return (json.deployments ?? []).map((d) => ({
    id: d.uid,
    name: d.name,
    url: d.url ? `https://${d.url}` : null,
    state: d.state || "UNKNOWN",
    target: d.target || "preview",
    createdAt: d.created ? new Date(d.created).toISOString() : null,
  }));
}

export async function vercelGetDeploymentLogs(deploymentId: string) {
  const { token, teamId } = getVercelAuth();
  const qs = teamId ? `?teamId=${encodeURIComponent(teamId)}&limit=100` : "?limit=100";
  const res = await fetch(
    `https://api.vercel.com/v3/deployments/${encodeURIComponent(deploymentId)}/events${qs}`,
    {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(12_000),
    },
  );
  if (!res.ok) throw new Error(`Vercel build logs error (HTTP ${res.status})`);
  const events = (await res.json()) as Array<{ type?: string; payload?: { text?: string }; text?: string }>;
  return (Array.isArray(events) ? events : [])
    .map((e) => e.payload?.text || e.text || "")
    .filter(Boolean)
    .slice(-80)
    .join("\n")
    .slice(0, 8_000);
}

/* ==================== CLOUDFLARE NATIVE API ADAPTER ==================== */

function getCloudflareAuth() {
  const creds = resolveIntegrationCredentials("cloudflare");
  const apiToken = creds.apiToken || process.env.CLOUDFLARE_API_TOKEN?.trim() || "";
  const accountId = creds.accountId || process.env.CLOUDFLARE_ACCOUNT_ID?.trim() || "";
  if (!apiToken || !accountId) {
    throw new Error("Cloudflare requires CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID in Integration Manager.");
  }
  return { apiToken, accountId };
}

export async function cloudflareListResources() {
  const { apiToken, accountId } = getCloudflareAuth();
  const headers = { Authorization: `Bearer ${apiToken}`, "Content-Type": "application/json" };
  const [workersRes, pagesRes, kvRes] = await Promise.all([
    fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/scripts`, { headers, signal: AbortSignal.timeout(10_000) }).catch(() => null),
    fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/pages/projects`, { headers, signal: AbortSignal.timeout(10_000) }).catch(() => null),
    fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/storage/kv/namespaces`, { headers, signal: AbortSignal.timeout(10_000) }).catch(() => null),
  ]);
  const workers = workersRes?.ok ? (((await workersRes.json()) as { result?: Array<{ id: string }> }).result ?? []).map((w) => w.id) : [];
  const pages = pagesRes?.ok ? (((await pagesRes.json()) as { result?: Array<{ name: string; subdomain?: string }> }).result ?? []).map((p) => ({ name: p.name, url: p.subdomain ? `https://${p.subdomain}` : null })) : [];
  const kvNamespaces = kvRes?.ok ? (((await kvRes.json()) as { result?: Array<{ id: string; title: string }> }).result ?? []).map((k) => ({ id: k.id, title: k.title })) : [];
  return { accountId, workers, pages, kvNamespaces };
}

/* ==================== SENTRY NATIVE API ADAPTER ==================== */

function getSentryAuth() {
  const creds = resolveIntegrationCredentials("sentry");
  const authToken = creds.authToken || process.env.SENTRY_AUTH_TOKEN?.trim() || "";
  const orgSlug = creds.orgSlug || process.env.SENTRY_ORG?.trim() || "";
  if (!authToken) throw new Error("Sentry is not connected. Add SENTRY_AUTH_TOKEN in Integration Manager.");
  return { authToken, orgSlug };
}

export async function sentryListIssues(projectSlug?: string) {
  const { authToken, orgSlug } = getSentryAuth();
  let org = orgSlug;
  if (!org) {
    const orgRes = await fetch("https://sentry.io/api/0/organizations/", {
      headers: { Authorization: `Bearer ${authToken}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!orgRes.ok) throw new Error(`Sentry organizations check failed (HTTP ${orgRes.status})`);
    const orgs = (await orgRes.json()) as Array<{ slug: string }>;
    org = orgs[0]?.slug || "";
  }
  if (!org) throw new Error("No Sentry organization found for this token.");

  const url = projectSlug
    ? `https://sentry.io/api/0/projects/${encodeURIComponent(org)}/${encodeURIComponent(projectSlug)}/issues/?query=is:unresolved&limit=15`
    : `https://sentry.io/api/0/organizations/${encodeURIComponent(org)}/issues/?query=is:unresolved&limit=15`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${authToken}` },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`Sentry issues error (HTTP ${res.status})`);
  const issues = (await res.json()) as Array<{
    id: string;
    shortId: string;
    title: string;
    culprit?: string;
    count?: string;
    level?: string;
    permalink?: string;
    lastSeen?: string;
  }>;
  return {
    organization: org,
    issues: issues.map((i) => ({
      id: i.id,
      shortId: i.shortId,
      title: i.title,
      culprit: i.culprit || "",
      eventsCount: i.count || "1",
      level: i.level || "error",
      url: i.permalink || "",
      lastSeen: i.lastSeen || "",
    })),
  };
}

export async function sentryGetIssueLatestEvent(issueId: string) {
  const { authToken } = getSentryAuth();
  const res = await fetch(`https://sentry.io/api/0/issues/${encodeURIComponent(issueId)}/events/latest/`, {
    headers: { Authorization: `Bearer ${authToken}` },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`Sentry event fetch failed (HTTP ${res.status})`);
  const ev = (await res.json()) as {
    eventID?: string;
    title?: string;
    message?: string;
    entries?: Array<{ type?: string; data?: unknown }>;
  };
  const exc = ev.entries?.find((e) => e.type === "exception")?.data;
  return {
    eventId: ev.eventID,
    title: ev.title,
    message: ev.message,
    exception: exc ? JSON.stringify(exc).slice(0, 6_000) : null,
  };
}

/* ==================== LINEAR GRAPHQL ADAPTER ==================== */

function getLinearAuth() {
  const creds = resolveIntegrationCredentials("linear");
  const apiKey = creds.apiKey || process.env.LINEAR_API_KEY?.trim() || "";
  if (!apiKey) throw new Error("Linear is not connected. Add LINEAR_API_KEY in Integration Manager.");
  return apiKey;
}

export async function linearListIssues(teamKey?: string) {
  const apiKey = getLinearAuth();
  const query = `query {
    issues(first: 20, orderBy: updatedAt${teamKey ? `, filter: { team: { key: { eq: ${JSON.stringify(teamKey)} } } }` : ""}) {
      nodes { id identifier title priority url state { name } assignee { name } team { key name } }
    }
  }`;
  const res = await fetch("https://api.linear.app/graphql", {
    method: "POST",
    headers: { Authorization: apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`Linear API error (HTTP ${res.status})`);
  const json = (await res.json()) as {
    data?: {
      issues?: {
        nodes?: Array<{
          id: string;
          identifier: string;
          title: string;
          url: string;
          state?: { name: string };
          assignee?: { name: string };
          team?: { key: string; name: string };
        }>;
      };
    };
  };
  return (json.data?.issues?.nodes ?? []).map((n) => ({
    id: n.id,
    identifier: n.identifier,
    title: n.title,
    state: n.state?.name || "Unknown",
    assignee: n.assignee?.name || "Unassigned",
    team: n.team?.key || "",
    url: n.url,
  }));
}

export async function linearCreateIssue(params: { title: string; description?: string; teamId: string }) {
  const apiKey = getLinearAuth();
  const query = `mutation($input: IssueCreateInput!) {
    issueCreate(input: $input) { success issue { id identifier title url } }
  }`;
  const res = await fetch("https://api.linear.app/graphql", {
    method: "POST",
    headers: { Authorization: apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables: { input: params } }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`Linear create issue failed (HTTP ${res.status})`);
  return await res.json();
}

/* ==================== FIGMA REST ADAPTER ==================== */

function getFigmaAuth() {
  const creds = resolveIntegrationCredentials("figma");
  const accessToken = creds.accessToken || process.env.FIGMA_ACCESS_TOKEN?.trim() || "";
  if (!accessToken) throw new Error("Figma is not connected. Add FIGMA_ACCESS_TOKEN in Integration Manager.");
  return accessToken;
}

export async function figmaInspectFile(fileKeyOrUrl: string) {
  const token = getFigmaAuth();
  const keyMatch = /figma\.com\/(?:file|design)\/([a-zA-Z0-9]+)/i.exec(fileKeyOrUrl);
  const fileKey = keyMatch ? keyMatch[1] : fileKeyOrUrl.trim();
  const res = await fetch(`https://api.figma.com/v1/files/${encodeURIComponent(fileKey)}?depth=2`, {
    headers: { "X-Figma-Token": token },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`Figma API error (HTTP ${res.status})`);
  const data = (await res.json()) as {
    name?: string;
    lastModified?: string;
    document?: { children?: Array<{ id: string; name: string; type: string; children?: Array<{ id: string; name: string; type: string }> }> };
    styles?: Record<string, { name: string; styleType: string }>;
  };
  return {
    fileKey,
    name: data.name || fileKey,
    lastModified: data.lastModified || "",
    pages: (data.document?.children ?? []).map((p) => ({
      id: p.id,
      name: p.name,
      frames: (p.children ?? []).slice(0, 20).map((f) => ({ id: f.id, name: f.name, type: f.type })),
    })),
    styleCount: Object.keys(data.styles ?? {}).length,
  };
}

/* ==================== SUPABASE & NEON ADAPTERS ==================== */

export async function supabaseListProjects() {
  const creds = resolveIntegrationCredentials("supabase");
  const token = creds.accessToken || process.env.SUPABASE_ACCESS_TOKEN?.trim() || "";
  if (!token) throw new Error("Supabase is not connected. Add SUPABASE_ACCESS_TOKEN in Integration Manager.");
  const res = await fetch("https://api.supabase.com/v1/projects", {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`Supabase Management API error (HTTP ${res.status})`);
  const data = (await res.json()) as Array<{ id: string; name: string; region: string; status: string }>;
  return data.map((p) => ({ ref: p.id, name: p.name, region: p.region, status: p.status }));
}

export async function neonListProjects() {
  const creds = resolveIntegrationCredentials("neon");
  const apiKey = creds.apiKey || process.env.NEON_API_KEY?.trim() || "";
  if (!apiKey) throw new Error("Neon is not connected. Add NEON_API_KEY in Integration Manager.");
  const res = await fetch("https://console.neon.tech/api/v2/projects", {
    headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`Neon API error (HTTP ${res.status})`);
  const json = (await res.json()) as { projects?: Array<{ id: string; name: string; region_id: string }> };
  return (json.projects ?? []).map((p) => ({ id: p.id, name: p.name, region: p.region_id }));
}

export async function neonListBranches(projectId: string) {
  const creds = resolveIntegrationCredentials("neon");
  const apiKey = creds.apiKey || process.env.NEON_API_KEY?.trim() || "";
  if (!apiKey) throw new Error("Neon is not connected.");
  const res = await fetch(`https://console.neon.tech/api/v2/projects/${encodeURIComponent(projectId)}/branches`, {
    headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`Neon branches error (HTTP ${res.status})`);
  const json = (await res.json()) as { branches?: Array<{ id: string; name: string; primary?: boolean }> };
  return json.branches ?? [];
}

/* ==================== UNIFIED LIVE HEALTH PROBE & RESOURCE LISTER ==================== */

export async function runLiveIntegrationHealthCheck(integrationId: string): Promise<{
  ok: boolean;
  latencyMs: number;
  detail: string;
  resources?: Array<{ id: string; label: string }>;
}> {
  const started = Date.now();
  const spec = getIntegrationSpec(integrationId);
  if (!spec) return { ok: false, latencyMs: 0, detail: `Unknown integration "${integrationId}".` };

  try {
    switch (integrationId) {
      case "github": {
        const creds = resolveIntegrationCredentials("github");
        const tok = creds.token || process.env.GITHUB_TOKEN?.trim() || "";
        if (!tok) return { ok: false, latencyMs: Date.now() - started, detail: "No GitHub token configured." };
        const [acc, repos] = await Promise.all([getGitHubAccountInfo(tok), listGitHubRepositories(tok)]);
        return {
          ok: true,
          latencyMs: Date.now() - started,
          detail: `Connected as @${acc.login} (${repos.length} repositories accessible).`,
          resources: repos.slice(0, 30).map((r) => ({ id: r.fullName, label: `${r.fullName}${r.private ? " (private)" : ""}` })),
        };
      }
      case "gitlab": {
        const u = await verifyGitLabConnection();
        const projs = await listGitLabProjects();
        return {
          ok: true,
          latencyMs: Date.now() - started,
          detail: `Connected as @${u.username} (${projs.length} projects).`,
          resources: projs.map((p) => ({ id: p.fullName, label: p.fullName })),
        };
      }
      case "bitbucket": {
        const repos = await listBitbucketRepositories();
        return {
          ok: true,
          latencyMs: Date.now() - started,
          detail: `Connected (${repos.length} Bitbucket repositories).`,
          resources: repos.map((r) => ({ id: r.fullName, label: r.fullName })),
        };
      }
      case "playwright_mcp":
      case "chrome_devtools_mcp":
        return await probeBrowserToolingHealth(integrationId);
      case "context7":
        return await probeContext7Health();
      case "serena": {
        const hasUv = isHostBinaryInstalled("uvx");
        return {
          ok: hasUv,
          latencyMs: Date.now() - started,
          detail: hasUv
            ? "uvx runtime installed — Serena MCP ready for multi-language LSP navigation."
            : "uvx is not installed on host (built-in TypeScript LSP & Repo Index remain active).",
        };
      }
      case "security_scanners": {
        const hasGl = isHostBinaryInstalled("gitleaks");
        const hasSg = isHostBinaryInstalled("semgrep");
        return {
          ok: true,
          latencyMs: Date.now() - started,
          detail: `Active scanners: ${[hasGl ? "Gitleaks" : null, hasSg ? "Semgrep" : null, "npm audit", "Vinsin SAST & Secret Guard"].filter(Boolean).join(", ")}.`,
        };
      }
      case "vercel": {
        const projs = await vercelListProjects();
        return {
          ok: true,
          latencyMs: Date.now() - started,
          detail: `Connected to Vercel (${projs.length} projects).`,
          resources: projs.map((p) => ({ id: p.id, label: `${p.name} (${p.framework})` })),
        };
      }
      case "cloudflare": {
        const res = await cloudflareListResources();
        return {
          ok: true,
          latencyMs: Date.now() - started,
          detail: `Connected to Cloudflare (${res.workers.length} Workers, ${res.pages.length} Pages, ${res.kvNamespaces.length} KV).`,
          resources: [
            ...res.pages.map((p) => ({ id: p.name, label: `Pages: ${p.name}` })),
            ...res.workers.map((w) => ({ id: w, label: `Worker: ${w}` })),
          ],
        };
      }
      case "sentry": {
        const out = await sentryListIssues();
        return {
          ok: true,
          latencyMs: Date.now() - started,
          detail: `Connected to Sentry org "${out.organization}" (${out.issues.length} unresolved issues).`,
          resources: [{ id: out.organization, label: `Org: ${out.organization}` }],
        };
      }
      case "linear": {
        const issues = await linearListIssues();
        const teams = Array.from(new Set(issues.map((i) => i.team).filter(Boolean)));
        return {
          ok: true,
          latencyMs: Date.now() - started,
          detail: `Connected to Linear (${issues.length} recent issues).`,
          resources: teams.map((t) => ({ id: t, label: `Team ${t}` })),
        };
      }
      case "figma": {
        const token = getFigmaAuth();
        const res = await fetch("https://api.figma.com/v1/me", {
          headers: { "X-Figma-Token": token },
          signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) throw new Error(`Figma auth failed (HTTP ${res.status})`);
        const me = (await res.json()) as { handle?: string; email?: string };
        return {
          ok: true,
          latencyMs: Date.now() - started,
          detail: `Connected to Figma as ${me.handle || me.email || "authenticated user"}.`,
        };
      }
      case "supabase": {
        const projs = await supabaseListProjects();
        return {
          ok: true,
          latencyMs: Date.now() - started,
          detail: `Connected to Supabase (${projs.length} projects).`,
          resources: projs.map((p) => ({ id: p.ref, label: `${p.name} (${p.region})` })),
        };
      }
      case "neon": {
        const projs = await neonListProjects();
        return {
          ok: true,
          latencyMs: Date.now() - started,
          detail: `Connected to Neon (${projs.length} Postgres projects).`,
          resources: projs.map((p) => ({ id: p.id, label: `${p.name} (${p.region})` })),
        };
      }
      default:
        return { ok: false, latencyMs: Date.now() - started, detail: "No health probe registered." };
    }
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      detail: err instanceof Error ? err.message : "Connection check failed.",
    };
  }
}
