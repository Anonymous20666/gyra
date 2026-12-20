import fs from "node:fs";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import {
  assertSafeExternalUrl,
  callMcpConnectorTool,
  listPublicMcpConnectors,
  type McpDiscoveredTool,
} from "./devPack";
import { decryptWorkspaceSecretsMap, scrubWorkspaceSecretValues } from "./secretsVault";
import { buildSanitizedWorkspaceEnv, resolveProjectRoot, sanitizeProjectSlug } from "./vpsFs";

export interface WorkspaceMcpServerSpec {
  transport?: "stdio" | "http" | "sse" | "streamable-http";
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  enabled?: boolean;
}

export interface WorkspaceMcpConfigFile {
  mcpServers: Record<string, WorkspaceMcpServerSpec>;
}

const ALLOWED_STDIO_BINARIES = new Set([
  "node",
  "npx",
  "python3",
  "python",
  "uvx",
  "uv",
  "bun",
  "bunx",
  "deno",
  "sh",
  "bash",
]);

function workspaceMcpConfigPath(rawSlug: string): string {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  return path.join(root, ".gyra", "mcp.json");
}

export function readWorkspaceMcpConfig(rawSlug: string): WorkspaceMcpConfigFile {
  const fp = workspaceMcpConfigPath(rawSlug);
  if (!fs.existsSync(fp)) {
    return { mcpServers: {} };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(fp, "utf8")) as WorkspaceMcpConfigFile;
    if (parsed && typeof parsed.mcpServers === "object" && parsed.mcpServers !== null) {
      return parsed;
    }
  } catch {
    // malformed .gyra/mcp.json
  }
  return { mcpServers: {} };
}

export function upsertWorkspaceMcpServer(
  rawSlug: string,
  serverName: string,
  spec: WorkspaceMcpServerSpec,
): WorkspaceMcpConfigFile {
  const slug = sanitizeProjectSlug(rawSlug);
  const cleanName = serverName.trim().replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 48);
  if (!cleanName) throw new Error("MCP server name is required.");

  if (spec.url) {
    assertSafeExternalUrl(spec.url);
  } else if (spec.command) {
    const baseBin = path.basename(spec.command.trim());
    if (!ALLOWED_STDIO_BINARIES.has(baseBin)) {
      throw new Error(
        `Unsupported stdio MCP binary "${baseBin}". Permitted runtimes: ${Array.from(ALLOWED_STDIO_BINARIES).join(", ")}`,
      );
    }
  } else {
    throw new Error("MCP server spec requires either `command` (stdio) or `url` (http/sse).");
  }

  const current = readWorkspaceMcpConfig(slug);
  current.mcpServers[cleanName] = {
    ...spec,
    enabled: spec.enabled ?? true,
  };
  const fp = workspaceMcpConfigPath(slug);
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  fs.writeFileSync(fp, JSON.stringify(current, null, 2) + "\n", "utf8");
  return current;
}

export function removeWorkspaceMcpServer(rawSlug: string, serverName: string): WorkspaceMcpConfigFile {
  const slug = sanitizeProjectSlug(rawSlug);
  const current = readWorkspaceMcpConfig(slug);
  delete current.mcpServers[serverName.trim()];
  const fp = workspaceMcpConfigPath(slug);
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  fs.writeFileSync(fp, JSON.stringify(current, null, 2) + "\n", "utf8");
  return current;
}

function interpolateSecrets(raw: string, secrets: Record<string, string>): string {
  return raw.replace(/\$\{([A-Z][A-Z0-9_]{0,63})\}/g, (_m, key: string) => secrets[key] ?? "");
}

export interface McpDiscoveredResource {
  uri: string;
  name: string;
  description?: string;
  mimeType?: string;
}

export interface McpDiscoveredPrompt {
  name: string;
  description?: string;
  arguments?: Array<{ name: string; description?: string; required?: boolean }>;
}

interface PooledMcpSession {
  key: string;
  client: Client;
  transport: StdioClientTransport | StreamableHTTPClientTransport | SSEClientTransport;
  lastUsedAt: number;
  timer: NodeJS.Timeout;
}

const MCP_SESSION_IDLE_TTL_MS = 60_000;
const mcpSessionPool = new Map<string, PooledMcpSession>();

function evictPooledMcpSession(key: string): void {
  const sess = mcpSessionPool.get(key);
  if (!sess) return;
  mcpSessionPool.delete(key);
  clearTimeout(sess.timer);
  void Promise.allSettled([
    sess.client.close().catch(() => null),
    sess.transport.close().catch(() => null),
  ]);
}

function schedulePoolEviction(key: string): NodeJS.Timeout {
  const t = setTimeout(() => evictPooledMcpSession(key), MCP_SESSION_IDLE_TTL_MS);
  t.unref?.();
  return t;
}

async function withWorkspaceMcpSpecClient<T>(
  rawSlug: string,
  serverName: string,
  spec: WorkspaceMcpServerSpec,
  timeoutMs: number,
  fn: (client: Client) => Promise<T>,
): Promise<T> {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  const vaultSecrets = decryptWorkspaceSecretsMap(slug);
  const poolKey = `${slug}::${serverName}::${spec.command ?? spec.url ?? ""}`;

  const timer = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error(`MCP server "${serverName}" timed out after ${timeoutMs}ms`)), timeoutMs),
  );

  // Reuse live pooled session if healthy
  const existing = mcpSessionPool.get(poolKey);
  if (existing) {
    clearTimeout(existing.timer);
    existing.lastUsedAt = Date.now();
    existing.timer = schedulePoolEviction(poolKey);
    try {
      return await Promise.race([fn(existing.client), timer]);
    } catch {
      evictPooledMcpSession(poolKey);
      // Fall through to reconnect freshly once
    }
  }

  const client = new Client({ name: `gyra-workspace-${slug}`, version: "1.0.0" });
  let transport: StdioClientTransport | StreamableHTTPClientTransport | SSEClientTransport | null = null;

  try {
    if (spec.command && (!spec.transport || spec.transport === "stdio")) {
      const baseBin = path.basename(spec.command.trim());
      if (!ALLOWED_STDIO_BINARIES.has(baseBin)) {
        throw new Error(`Disallowed stdio MCP command: ${baseBin}`);
      }
      const baseEnv = buildSanitizedWorkspaceEnv(slug);
      const mergedEnv: Record<string, string> = {};
      for (const [k, v] of Object.entries(baseEnv)) {
        if (typeof v === "string") mergedEnv[k] = v;
      }
      for (const [k, v] of Object.entries(spec.env ?? {})) {
        mergedEnv[k] = interpolateSecrets(String(v), vaultSecrets);
      }
      const resolvedArgs = (spec.args ?? []).map((a) => interpolateSecrets(String(a), vaultSecrets));
      transport = new StdioClientTransport({
        command: spec.command.trim(),
        args: resolvedArgs,
        cwd: root,
        env: mergedEnv,
        stderr: "pipe",
      });
      await Promise.race([client.connect(transport), timer]);
    } else if (spec.url) {
      const safeUrl = assertSafeExternalUrl(interpolateSecrets(spec.url, vaultSecrets));
      const headers: Record<string, string> = {};
      for (const [hk, hv] of Object.entries(spec.headers ?? {})) {
        headers[hk] = interpolateSecrets(String(hv), vaultSecrets);
      }
      if (spec.transport === "sse") {
        transport = new SSEClientTransport(safeUrl, {
          requestInit: Object.keys(headers).length ? { headers } : undefined,
        });
        await Promise.race([client.connect(transport), timer]);
      } else {
        try {
          transport = new StreamableHTTPClientTransport(safeUrl, {
            requestInit: Object.keys(headers).length ? { headers } : undefined,
          });
          await Promise.race([client.connect(transport), timer]);
        } catch {
          transport = new SSEClientTransport(safeUrl, {
            requestInit: Object.keys(headers).length ? { headers } : undefined,
          });
          await Promise.race([client.connect(transport), timer]);
        }
      }
    } else {
      throw new Error(`MCP server "${serverName}" is missing command or url.`);
    }

    const result = await Promise.race([fn(client), timer]);
    if (transport) {
      mcpSessionPool.set(poolKey, {
        key: poolKey,
        client,
        transport,
        lastUsedAt: Date.now(),
        timer: schedulePoolEviction(poolKey),
      });
    }
    return result;
  } catch (err) {
    await Promise.allSettled([
      client.close().catch(() => null),
      transport ? transport.close().catch(() => null) : Promise.resolve(),
    ]);
    throw err;
  }
}

export async function discoverAllWorkspaceMcpTools(rawSlug: string): Promise<{
  servers: Array<{
    name: string;
    source: "workspace_mcp_json" | "global_connector";
    transport: string;
    status: "connected" | "error";
    tools: McpDiscoveredTool[];
    resources?: McpDiscoveredResource[];
    prompts?: McpDiscoveredPrompt[];
    error?: string;
  }>;
  totalTools: number;
}> {
  const slug = sanitizeProjectSlug(rawSlug);
  const cfg = readWorkspaceMcpConfig(slug);
  const servers: Array<{
    name: string;
    source: "workspace_mcp_json" | "global_connector";
    transport: string;
    status: "connected" | "error";
    tools: McpDiscoveredTool[];
    resources?: McpDiscoveredResource[];
    prompts?: McpDiscoveredPrompt[];
    error?: string;
  }> = [];

  for (const [name, spec] of Object.entries(cfg.mcpServers)) {
    if (spec.enabled === false) continue;
    const transportLabel = spec.transport || (spec.command ? "stdio" : "http");
    try {
      const discovered = await withWorkspaceMcpSpecClient(slug, name, spec, 15_000, async (client) => {
        const res = await client.listTools();
        const tools = (res.tools ?? []).map((t) => ({
          name: t.name,
          description: t.description ?? "",
          inputSchema: (t.inputSchema as Record<string, unknown> | undefined) ?? undefined,
        }));
        const resources = await client
          .listResources()
          .then((r) =>
            (r.resources ?? []).map((item) => ({
              uri: item.uri,
              name: item.name,
              description: item.description,
              mimeType: item.mimeType,
            })),
          )
          .catch(() => [] as McpDiscoveredResource[]);
        const prompts = await client
          .listPrompts()
          .then((p) =>
            (p.prompts ?? []).map((item) => ({
              name: item.name,
              description: item.description,
              arguments: item.arguments,
            })),
          )
          .catch(() => [] as McpDiscoveredPrompt[]);
        return { tools, resources, prompts };
      });
      servers.push({
        name,
        source: "workspace_mcp_json",
        transport: transportLabel,
        status: "connected",
        tools: discovered.tools,
        resources: discovered.resources,
        prompts: discovered.prompts,
      });
    } catch (err) {
      servers.push({
        name,
        source: "workspace_mcp_json",
        transport: transportLabel,
        status: "error",
        tools: [],
        resources: [],
        prompts: [],
        error: scrubWorkspaceSecretValues(err instanceof Error ? err.message : "MCP discovery failed", slug),
      });
    }
  }

  for (const globalConn of listPublicMcpConnectors().filter((c) => c.enabled)) {
    servers.push({
      name: globalConn.name,
      source: "global_connector",
      transport: globalConn.transport,
      status: globalConn.lastStatus === "error" ? "error" : "connected",
      tools: globalConn.tools,
      error: globalConn.lastError,
    });
  }

  const totalTools = servers.reduce((acc, s) => acc + s.tools.length, 0);
  return { servers, totalTools };
}

export async function invokeWorkspaceMcpTool(
  rawSlug: string,
  serverOrConnector: string | undefined,
  toolName: string,
  args: Record<string, unknown>,
): Promise<{ ok: boolean; server: string; output: string; isError?: boolean }> {
  const slug = sanitizeProjectSlug(rawSlug);
  const cfg = readWorkspaceMcpConfig(slug);
  const cleanTarget = (serverOrConnector || "").trim();

  // 1. Match explicit workspace .gyra/mcp.json server name
  if (cleanTarget && cfg.mcpServers[cleanTarget] && cfg.mcpServers[cleanTarget].enabled !== false) {
    try {
      const output = await withWorkspaceMcpSpecClient(
        slug,
        cleanTarget,
        cfg.mcpServers[cleanTarget],
        30_000,
        async (client) => {
          const result = await client.callTool({ name: toolName, arguments: args });
          const text = Array.isArray(result.content)
            ? result.content
                .map((item) =>
                  item && typeof item === "object" && "text" in item && typeof item.text === "string"
                    ? item.text
                    : JSON.stringify(item),
                )
                .join("\n")
            : JSON.stringify(result);
          return { text, isError: Boolean(result.isError) };
        },
      );
      return {
        ok: !output.isError,
        server: cleanTarget,
        output: scrubWorkspaceSecretValues(output.text.slice(0, 24_000), slug),
        isError: output.isError,
      };
    } catch (err) {
      return {
        ok: false,
        server: cleanTarget,
        output: scrubWorkspaceSecretValues(err instanceof Error ? err.message : "MCP call failed", slug),
        isError: true,
      };
    }
  }

  // 2. If server omitted, search enabled workspace .gyra/mcp.json servers for matching tool name
  if (!cleanTarget) {
    for (const [name, spec] of Object.entries(cfg.mcpServers)) {
      if (spec.enabled === false) continue;
      try {
        const matched = await withWorkspaceMcpSpecClient(slug, name, spec, 30_000, async (client) => {
          const list = await client.listTools();
          if (!(list.tools ?? []).some((t) => t.name === toolName)) return null;
          const result = await client.callTool({ name: toolName, arguments: args });
          const text = Array.isArray(result.content)
            ? result.content
                .map((item) =>
                  item && typeof item === "object" && "text" in item && typeof item.text === "string"
                    ? item.text
                    : JSON.stringify(item),
                )
                .join("\n")
            : JSON.stringify(result);
          return { text, isError: Boolean(result.isError) };
        });
        if (matched) {
          return {
            ok: !matched.isError,
            server: name,
            output: scrubWorkspaceSecretValues(matched.text.slice(0, 24_000), slug),
            isError: matched.isError,
          };
        }
      } catch {
        // try next server
      }
    }
  }

  // 3. Fallback to global DevPack HTTP/SSE MCP connectors
  const fallbackRes = await callMcpConnectorTool(cleanTarget || toolName, toolName, args);
  return {
    ok: fallbackRes.ok,
    server: cleanTarget || "global_connector",
    output: scrubWorkspaceSecretValues(fallbackRes.output, slug),
    isError: fallbackRes.isError,
  };
}

export async function readWorkspaceMcpResource(
  rawSlug: string,
  serverName: string,
  uri: string,
): Promise<{ ok: boolean; server: string; uri: string; content: string }> {
  const slug = sanitizeProjectSlug(rawSlug);
  const cfg = readWorkspaceMcpConfig(slug);
  const spec = cfg.mcpServers[serverName.trim()];
  if (!spec || spec.enabled === false) {
    return {
      ok: false,
      server: serverName,
      uri,
      content: `Workspace MCP server "${serverName}" not found or disabled.`,
    };
  }
  try {
    const content = await withWorkspaceMcpSpecClient(slug, serverName.trim(), spec, 20_000, async (client) => {
      const res = await client.readResource({ uri });
      return (res.contents ?? [])
        .map((c) => ("text" in c && typeof c.text === "string" ? c.text : JSON.stringify(c)))
        .join("\n");
    });
    return {
      ok: true,
      server: serverName.trim(),
      uri,
      content: scrubWorkspaceSecretValues(content.slice(0, 24_000), slug),
    };
  } catch (err) {
    return {
      ok: false,
      server: serverName.trim(),
      uri,
      content: scrubWorkspaceSecretValues(err instanceof Error ? err.message : "Failed to read MCP resource", slug),
    };
  }
}

export async function getWorkspaceMcpPrompt(
  rawSlug: string,
  serverName: string,
  promptName: string,
  args?: Record<string, string>,
): Promise<{ ok: boolean; server: string; promptName: string; messages: unknown[] }> {
  const slug = sanitizeProjectSlug(rawSlug);
  const cfg = readWorkspaceMcpConfig(slug);
  const spec = cfg.mcpServers[serverName.trim()];
  if (!spec || spec.enabled === false) {
    return { ok: false, server: serverName, promptName, messages: [] };
  }
  try {
    const messages = await withWorkspaceMcpSpecClient(slug, serverName.trim(), spec, 20_000, async (client) => {
      const res = await client.getPrompt({ name: promptName, arguments: args });
      return res.messages ?? [];
    });
    return { ok: true, server: serverName.trim(), promptName, messages };
  } catch {
    return { ok: false, server: serverName.trim(), promptName, messages: [] };
  }
}
