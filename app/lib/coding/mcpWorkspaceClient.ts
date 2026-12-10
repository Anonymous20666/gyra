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
  const client = new Client({ name: `gyra-workspace-${slug}`, version: "1.0.0" });

  let transport: StdioClientTransport | StreamableHTTPClientTransport | SSEClientTransport | null = null;

  const timer = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error(`MCP server "${serverName}" timed out after ${timeoutMs}ms`)), timeoutMs),
  );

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

    return await Promise.race([fn(client), timer]);
  } finally {
    await Promise.allSettled([
      client.close().catch(() => null),
      transport ? transport.close().catch(() => null) : Promise.resolve(),
    ]);
  }
}

export async function discoverAllWorkspaceMcpTools(rawSlug: string): Promise<{
  servers: Array<{
    name: string;
    source: "workspace_mcp_json" | "global_connector";
    transport: string;
    status: "connected" | "error";
    tools: McpDiscoveredTool[];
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
    error?: string;
  }> = [];

  for (const [name, spec] of Object.entries(cfg.mcpServers)) {
    if (spec.enabled === false) continue;
    const transportLabel = spec.transport || (spec.command ? "stdio" : "http");
    try {
      const tools = await withWorkspaceMcpSpecClient(slug, name, spec, 15_000, async (client) => {
        const res = await client.listTools();
        return (res.tools ?? []).map((t) => ({
          name: t.name,
          description: t.description ?? "",
          inputSchema: (t.inputSchema as Record<string, unknown> | undefined) ?? undefined,
        }));
      });
      servers.push({
        name,
        source: "workspace_mcp_json",
        transport: transportLabel,
        status: "connected",
        tools,
      });
    } catch (err) {
      servers.push({
        name,
        source: "workspace_mcp_json",
        transport: transportLabel,
        status: "error",
        tools: [],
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
