import { createOpenAI } from "@ai-sdk/openai";
import { streamText, tool, type CoreMessage } from "ai";
import { EventType } from "@ag-ui/core";
import { z } from "zod";
import {
  deleteWorkspaceFileOnDisk,
  detectLiveLlmStatus,
  readWorkspaceFilesOnDisk,
  resolveSafeFile,
  runVpsShellCommand,
  sanitizeProjectSlug,
  writeWorkspaceFileOnDisk,
} from "@/app/lib/coding/vpsFs";
import {
  callMcpConnectorTool,
  cloneGitHubRepoToWorkspace,
  commitAndPushWorkspace,
  createGitHubPullRequest,
  getWorkspaceGitStatus,
  installWorkspacePackages,
  listGitHubRepositories,
  listPublicMcpConnectors,
  readWorkspacePackages,
  removeWorkspacePackages,
  resolveGitHubToken,
  searchNpmRegistry,
} from "@/app/lib/coding/devPack";
import fs from "node:fs";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

const BROWSER_USE_BASE = process.env.GYRA_BROWSER_USE_URL || "http://127.0.0.1:3015";

function resolveModelClient(req: Request) {
  const headerKey = req.headers.get("x-gyra-provider-key")?.trim();
  const headerProvider = req.headers.get("x-gyra-provider")?.trim().toLowerCase();

  if (headerKey) {
    if (headerProvider === "groq") {
      return {
        provider: "groq",
        modelName: "llama-3.3-70b-versatile",
        client: createOpenAI({ baseURL: "https://api.groq.com/openai/v1", apiKey: headerKey }),
      };
    }
    if (headerProvider === "deepseek") {
      return {
        provider: "deepseek",
        modelName: "deepseek-chat",
        client: createOpenAI({ baseURL: "https://api.deepseek.com", apiKey: headerKey }),
      };
    }
    return {
      provider: "openai",
      modelName: "gpt-4o-mini",
      client: createOpenAI({ apiKey: headerKey }),
    };
  }

  const status = detectLiveLlmStatus();
  if (!status.configured || !status.provider || !status.model) {
    return null;
  }

  if (status.provider === "custom") {
    return {
      provider: "custom",
      modelName: status.model,
      client: createOpenAI({
        baseURL: process.env.GYRA_AI_BASE_URL || process.env.OPENAI_BASE_URL || "https://api.openai.com/v1",
        apiKey: process.env.GYRA_AI_API_KEY,
      }),
    };
  }
  if (status.provider === "openrouter") {
    return {
      provider: "openrouter",
      modelName: status.model,
      client: createOpenAI({
        baseURL: process.env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1",
        apiKey: process.env.OPENROUTER_API_KEY,
      }),
    };
  }
  if (status.provider === "groq") {
    return {
      provider: "groq",
      modelName: status.model,
      client: createOpenAI({
        baseURL: process.env.GROQ_BASE_URL || "https://api.groq.com/openai/v1",
        apiKey: process.env.GROQ_API_KEY,
      }),
    };
  }
  if (status.provider === "deepseek") {
    return {
      provider: "deepseek",
      modelName: status.model,
      client: createOpenAI({
        baseURL: process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com",
        apiKey: process.env.DEEPSEEK_API_KEY,
      }),
    };
  }
  return {
    provider: "openai",
    modelName: status.model,
    client: createOpenAI({
      baseURL: process.env.OPENAI_BASE_URL || undefined,
      apiKey: process.env.OPENAI_API_KEY,
    }),
  };
}

function encodeAgUi(event: Record<string, unknown>): Uint8Array {
  return new TextEncoder().encode(`data: ${JSON.stringify({ timestamp: Date.now(), ...event })}\n\n`);
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      project?: string;
      folderPrefix?: string;
      messages?: Array<{ role: string; content: string }>;
    };

    const slug = sanitizeProjectSlug(body.project || "gyra-starter");
    const folderPrefix = body.folderPrefix ? body.folderPrefix.replace(/^\/+|\/+$/g, "") : "";
    const resolved = resolveModelClient(req);
    const { token: githubToken } = resolveGitHubToken(req);

    if (!resolved) {
      return Response.json(
        {
          ok: false,
          configured: false,
          error:
            "Live AI execution requires an active model API key. Open Workspace Settings to connect a session key and start building.",
        },
        { status: 503 },
      );
    }

    const coreMessages: CoreMessage[] = (body.messages ?? [])
      .filter((m) => typeof m.content === "string" && m.content.trim().length > 0)
      .slice(-24)
      .map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: m.content,
      }));

    if (coreMessages.length === 0) {
      return Response.json({ ok: false, error: "At least one message is required." }, { status: 400 });
    }

    const prefixPath = (rel: string) => {
      const clean = rel.replace(/^\/+/, "");
      if (!folderPrefix) return clean;
      return clean.startsWith(`${folderPrefix}/`) ? clean : `${folderPrefix}/${clean}`;
    };

    const stream = new ReadableStream({
      async start(controller) {
        const send = (ev: Record<string, unknown>) => controller.enqueue(encodeAgUi(ev));
        const runId = `run-${Date.now()}`;

        send({
          type: EventType.RUN_STARTED,
          runId,
          project: slug,
          provider: resolved.provider,
          model: resolved.modelName,
        });

        try {
          const tools = {
            list_files: tool({
              description: "List all files currently in the active VPS project directory.",
              parameters: z.object({}),
              execute: async () => {
                const callId = `tc-list-${Date.now()}`;
                send({ type: EventType.TOOL_CALL_START, toolCallId: callId, toolName: "list_files", args: {} });
                const files = readWorkspaceFilesOnDisk(slug);
                const list = Object.keys(files).sort();
                send({
                  type: EventType.TOOL_CALL_RESULT,
                  toolCallId: callId,
                  toolName: "list_files",
                  result: { count: list.length, files: list },
                });
                send({ type: EventType.TOOL_CALL_END, toolCallId: callId });
                return list.length > 0 ? list.join("\n") : "(empty workspace)";
              },
            }),

            read_file: tool({
              description: "Read a file from the VPS project before editing it.",
              parameters: z.object({ path: z.string() }),
              execute: async ({ path: rel }) => {
                const target = prefixPath(rel);
                const callId = `tc-read-${Date.now()}`;
                send({ type: EventType.TOOL_CALL_START, toolCallId: callId, toolName: "read_file", args: { path: target } });
                const { abs } = resolveSafeFile(slug, target);
                const content = fs.existsSync(abs) ? fs.readFileSync(abs, "utf8") : "";
                const lines = content.split("\n").length;
                send({
                  type: EventType.TOOL_CALL_RESULT,
                  toolCallId: callId,
                  toolName: "read_file",
                  result: { path: target, lines, exists: fs.existsSync(abs) },
                });
                send({ type: EventType.TOOL_CALL_END, toolCallId: callId });
                return fs.existsSync(abs) ? content.slice(0, 24_000) : `File not found: ${target}`;
              },
            }),

            write_file: tool({
              description: "Create or overwrite a file in the active VPS project directory.",
              parameters: z.object({
                path: z.string(),
                content: z.string(),
              }),
              execute: async ({ path: rel, content }) => {
                const target = prefixPath(rel);
                const callId = `tc-write-${Date.now()}`;
                send({
                  type: EventType.TOOL_CALL_START,
                  toolCallId: callId,
                  toolName: "write_file",
                  args: { path: target },
                });
                const info = writeWorkspaceFileOnDisk(slug, target, content);
                send({
                  type: EventType.TOOL_CALL_RESULT,
                  toolCallId: callId,
                  toolName: "write_file",
                  result: { ...info, content },
                });
                send({ type: EventType.TOOL_CALL_END, toolCallId: callId });
                return `Wrote ${info.path} (+${info.additions} -${info.deletions})`;
              },
            }),

            delete_file: tool({
              description: "Delete a file from the active VPS project directory.",
              parameters: z.object({ path: z.string() }),
              execute: async ({ path: rel }) => {
                const target = prefixPath(rel);
                const callId = `tc-del-${Date.now()}`;
                send({ type: EventType.TOOL_CALL_START, toolCallId: callId, toolName: "delete_file", args: { path: target } });
                deleteWorkspaceFileOnDisk(slug, target);
                send({
                  type: EventType.TOOL_CALL_RESULT,
                  toolCallId: callId,
                  toolName: "delete_file",
                  result: { path: target, deleted: true },
                });
                send({ type: EventType.TOOL_CALL_END, toolCallId: callId });
                return `Deleted ${target}`;
              },
            }),

            run_command: tool({
              description: "Execute a shell command inside the active VPS project directory (e.g., npm test, node src/index.js, git status).",
              parameters: z.object({ command: z.string() }),
              execute: async ({ command }) => {
                const callId = `tc-cmd-${Date.now()}`;
                send({
                  type: EventType.TOOL_CALL_START,
                  toolCallId: callId,
                  toolName: "run_command",
                  args: { command },
                });
                const res = await runVpsShellCommand(slug, command);
                send({
                  type: EventType.TOOL_CALL_RESULT,
                  toolCallId: callId,
                  toolName: "run_command",
                  result: { command, ...res },
                });
                send({ type: EventType.TOOL_CALL_END, toolCallId: callId });
                return `Exit ${res.exitCode}\n${res.stdout}\n${res.stderr}`.trim();
              },
            }),

            browser_inspect: tool({
              description: "Inspect the live Gyra cloud browser session (current URL, page title, interactive DOM elements, and console/network errors). Use this to take over directly from where the user is browsing.",
              parameters: z.object({}),
              execute: async () => {
                const callId = `tc-bi-${Date.now()}`;
                send({ type: EventType.TOOL_CALL_START, toolCallId: callId, toolName: "browser_inspect", args: {} });
                const res = await fetch(`${BROWSER_USE_BASE}/session/state`, { cache: "no-store" });
                const data = (await res.json()) as {
                  url?: string;
                  title?: string;
                  elements?: Array<{ index: number; tag: string; label: string }>;
                  consoleLogs?: Array<{ level: string; message: string }>;
                };
                const summary = {
                  url: data.url,
                  title: data.title,
                  elements: (data.elements ?? []).slice(0, 20).map((e) => `[${e.index}] <${e.tag}> ${e.label}`),
                  errors: (data.consoleLogs ?? []).filter((l) => l.level === "error").map((l) => l.message),
                };
                send({
                  type: EventType.TOOL_CALL_RESULT,
                  toolCallId: callId,
                  toolName: "browser_inspect",
                  result: summary,
                });
                send({ type: EventType.TOOL_CALL_END, toolCallId: callId });
                return JSON.stringify(summary);
              },
            }),

            browser_navigate: tool({
              description: "Navigate the live Gyra cloud browser to a URL.",
              parameters: z.object({ url: z.string() }),
              execute: async ({ url }) => {
                const callId = `tc-bn-${Date.now()}`;
                send({ type: EventType.TOOL_CALL_START, toolCallId: callId, toolName: "browser_navigate", args: { url } });
                const res = await fetch(`${BROWSER_USE_BASE}/session/navigate`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ url }),
                });
                const data = (await res.json()) as { url?: string; title?: string; detail?: string };
                send({
                  type: EventType.TOOL_CALL_RESULT,
                  toolCallId: callId,
                  toolName: "browser_navigate",
                  result: { ok: res.ok, url: data.url ?? url, title: data.title ?? data.detail },
                });
                send({ type: EventType.TOOL_CALL_END, toolCallId: callId });
                return res.ok ? `Navigated to ${data.url} (${data.title})` : `Failed: ${data.detail}`;
              },
            }),

            manage_packages: tool({
              description: "Search npm, list installed packages, or install/remove npm dependencies inside the active project workspace.",
              parameters: z.object({
                action: z.enum(["list", "search", "install", "remove"]),
                query: z.string().optional(),
                packages: z.array(z.string()).optional(),
                dev: z.boolean().optional(),
              }),
              execute: async ({ action, query, packages, dev }) => {
                const callId = `tc-pkg-${Date.now()}`;
                send({
                  type: EventType.TOOL_CALL_START,
                  toolCallId: callId,
                  toolName: "manage_packages",
                  args: { action, query, packages },
                });
                try {
                  let out: unknown;
                  if (action === "list") {
                    out = readWorkspacePackages(slug);
                  } else if (action === "search") {
                    out = await searchNpmRegistry(query || "");
                  } else if (action === "install") {
                    out = await installWorkspacePackages(slug, packages ?? [], Boolean(dev));
                  } else {
                    out = await removeWorkspacePackages(slug, packages ?? []);
                  }
                  send({ type: EventType.TOOL_CALL_RESULT, toolCallId: callId, toolName: "manage_packages", result: { ok: true, action } });
                  send({ type: EventType.TOOL_CALL_END, toolCallId: callId });
                  return JSON.stringify(out).slice(0, 12_000);
                } catch (err) {
                  const msg = err instanceof Error ? err.message : "Package operation failed";
                  send({ type: EventType.TOOL_CALL_RESULT, toolCallId: callId, toolName: "manage_packages", result: { ok: false, error: msg } });
                  send({ type: EventType.TOOL_CALL_END, toolCallId: callId });
                  return `Error: ${msg}`;
                }
              },
            }),

            github_status_and_repos: tool({
              description: "Inspect the active workspace's git status/branch and list the user's connected GitHub repositories.",
              parameters: z.object({ query: z.string().optional() }),
              execute: async ({ query }) => {
                const callId = `tc-gh-list-${Date.now()}`;
                send({ type: EventType.TOOL_CALL_START, toolCallId: callId, toolName: "github_status_and_repos", args: { query } });
                const gitStatus = await getWorkspaceGitStatus(slug);
                let repos: unknown[] = [];
                if (githubToken) {
                  try {
                    repos = (await listGitHubRepositories(githubToken, query)).slice(0, 15);
                  } catch {
                    repos = [];
                  }
                }
                const payload = { connected: Boolean(githubToken), gitStatus, repos };
                send({ type: EventType.TOOL_CALL_RESULT, toolCallId: callId, toolName: "github_status_and_repos", result: { connected: Boolean(githubToken), branch: gitStatus.branch } });
                send({ type: EventType.TOOL_CALL_END, toolCallId: callId });
                return JSON.stringify(payload).slice(0, 12_000);
              },
            }),

            github_clone_repo: tool({
              description: "Clone a GitHub repository (owner/repo) into an isolated project workspace.",
              parameters: z.object({ repo: z.string(), targetSlug: z.string().optional() }),
              execute: async ({ repo, targetSlug }) => {
                const callId = `tc-gh-clone-${Date.now()}`;
                send({ type: EventType.TOOL_CALL_START, toolCallId: callId, toolName: "github_clone_repo", args: { repo } });
                try {
                  const cloned = await cloneGitHubRepoToWorkspace(githubToken, repo, targetSlug);
                  send({ type: EventType.TOOL_CALL_RESULT, toolCallId: callId, toolName: "github_clone_repo", result: { ok: true, slug: cloned.slug, fileCount: cloned.fileCount } });
                  send({ type: EventType.TOOL_CALL_END, toolCallId: callId });
                  return `Cloned ${cloned.fullName} into workspace "${cloned.slug}" (${cloned.fileCount} files).`;
                } catch (err) {
                  const msg = err instanceof Error ? err.message : "Clone failed";
                  send({ type: EventType.TOOL_CALL_RESULT, toolCallId: callId, toolName: "github_clone_repo", result: { ok: false, error: msg } });
                  send({ type: EventType.TOOL_CALL_END, toolCallId: callId });
                  return `Error: ${msg}`;
                }
              },
            }),

            github_commit_push: tool({
              description: "Stage, commit, and push the active workspace changes to its connected GitHub repository.",
              parameters: z.object({ message: z.string(), branch: z.string().optional() }),
              execute: async ({ message, branch }) => {
                const callId = `tc-gh-push-${Date.now()}`;
                send({ type: EventType.TOOL_CALL_START, toolCallId: callId, toolName: "github_commit_push", args: { message, branch } });
                if (!githubToken) {
                  send({ type: EventType.TOOL_CALL_RESULT, toolCallId: callId, toolName: "github_commit_push", result: { ok: false, error: "GitHub not connected" } });
                  send({ type: EventType.TOOL_CALL_END, toolCallId: callId });
                  return "GitHub is not connected yet. Ask the user to connect GitHub inside Dev Pack.";
                }
                try {
                  const pushed = await commitAndPushWorkspace(githubToken, slug, message, branch);
                  send({ type: EventType.TOOL_CALL_RESULT, toolCallId: callId, toolName: "github_commit_push", result: { ok: true, ...pushed } });
                  send({ type: EventType.TOOL_CALL_END, toolCallId: callId });
                  return `Pushed commit ${pushed.commitSha} to branch ${pushed.branch}.`;
                } catch (err) {
                  const msg = err instanceof Error ? err.message : "Push failed";
                  send({ type: EventType.TOOL_CALL_RESULT, toolCallId: callId, toolName: "github_commit_push", result: { ok: false, error: msg } });
                  send({ type: EventType.TOOL_CALL_END, toolCallId: callId });
                  return `Error: ${msg}`;
                }
              },
            }),

            github_create_pr: tool({
              description: "Open a GitHub Pull Request from the active workspace's current feature branch.",
              parameters: z.object({ title: z.string(), body: z.string().optional(), base: z.string().optional() }),
              execute: async ({ title, body: prBody, base }) => {
                const callId = `tc-gh-pr-${Date.now()}`;
                send({ type: EventType.TOOL_CALL_START, toolCallId: callId, toolName: "github_create_pr", args: { title } });
                if (!githubToken) {
                  send({ type: EventType.TOOL_CALL_RESULT, toolCallId: callId, toolName: "github_create_pr", result: { ok: false, error: "GitHub not connected" } });
                  send({ type: EventType.TOOL_CALL_END, toolCallId: callId });
                  return "GitHub is not connected yet. Ask the user to connect GitHub inside Dev Pack.";
                }
                try {
                  const pr = await createGitHubPullRequest(githubToken, slug, title, prBody, base);
                  send({ type: EventType.TOOL_CALL_RESULT, toolCallId: callId, toolName: "github_create_pr", result: { ok: true, ...pr } });
                  send({ type: EventType.TOOL_CALL_END, toolCallId: callId });
                  return `Opened Pull Request #${pr.number}: ${pr.url}`;
                } catch (err) {
                  const msg = err instanceof Error ? err.message : "PR creation failed";
                  send({ type: EventType.TOOL_CALL_RESULT, toolCallId: callId, toolName: "github_create_pr", result: { ok: false, error: msg } });
                  send({ type: EventType.TOOL_CALL_END, toolCallId: callId });
                  return `Error: ${msg}`;
                }
              },
            }),

            mcp_list_tools: tool({
              description: "List all enabled MCP connectors and their discovered tools available in the user's Dev Pack.",
              parameters: z.object({}),
              execute: async () => {
                const callId = `tc-mcp-list-${Date.now()}`;
                send({ type: EventType.TOOL_CALL_START, toolCallId: callId, toolName: "mcp_list_tools", args: {} });
                const enabled = listPublicMcpConnectors()
                  .filter((c) => c.enabled)
                  .map((c) => ({
                    id: c.id,
                    name: c.name,
                    status: c.lastStatus,
                    tools: c.tools.map((t) => ({ name: t.name, description: t.description })),
                  }));
                send({ type: EventType.TOOL_CALL_RESULT, toolCallId: callId, toolName: "mcp_list_tools", result: { count: enabled.length } });
                send({ type: EventType.TOOL_CALL_END, toolCallId: callId });
                return JSON.stringify(enabled);
              },
            }),

            mcp_call_tool: tool({
              description: "Execute a live tool on an enabled MCP connector discovered via mcp_list_tools.",
              parameters: z.object({
                connector: z.string().describe("Connector ID or name"),
                toolName: z.string().describe("Exact MCP tool name"),
                arguments: z.record(z.unknown()).optional(),
              }),
              execute: async ({ connector, toolName, arguments: toolArgs }) => {
                const callId = `tc-mcp-call-${Date.now()}`;
                send({ type: EventType.TOOL_CALL_START, toolCallId: callId, toolName: "mcp_call_tool", args: { connector, toolName } });
                const res = await callMcpConnectorTool(connector, toolName, toolArgs ?? {});
                send({ type: EventType.TOOL_CALL_RESULT, toolCallId: callId, toolName: "mcp_call_tool", result: { ok: res.ok, connector, toolName } });
                send({ type: EventType.TOOL_CALL_END, toolCallId: callId });
                return res.output;
              },
            }),
          };

          const enabledMcpSummary = listPublicMcpConnectors()
            .filter((c) => c.enabled)
            .map((c) => `${c.name} (${c.tools.length} tools)`)
            .join(", ");

          const result = streamText({
            model: resolved.client(resolved.modelName),
            system: `You are Gyra, a senior autonomous coding agent working inside the isolated project workspace "${slug}"${folderPrefix ? ` (subfolder ${folderPrefix})` : ""}.
You have real tools for filesystem editing, shell execution, live cloud browser inspection, npm package management (manage_packages), GitHub repository workflows (github_status_and_repos, github_clone_repo, github_commit_push, github_create_pr), and live MCP connectors (mcp_list_tools, mcp_call_tool).
Active Dev Pack status: GitHub=${githubToken ? "connected" : "not connected"}; Enabled MCP Connectors=${enabledMcpSummary || "none"}.
Always inspect files before editing, verify your changes with real commands when appropriate, and give concise, factual engineering summaries. Never invent tool outputs or claim edits you did not execute.`,
            messages: coreMessages,
            tools,
            maxSteps: 12,
          });

          const messageId = `msg-${Date.now()}`;
          send({ type: EventType.TEXT_MESSAGE_START, messageId, role: "assistant" });

          for await (const delta of result.textStream) {
            if (delta) {
              send({ type: EventType.TEXT_MESSAGE_CONTENT, messageId, delta });
            }
          }

          send({ type: EventType.TEXT_MESSAGE_END, messageId });
          send({
            type: EventType.STATE_SNAPSHOT,
            files: readWorkspaceFilesOnDisk(slug),
          });
          send({ type: EventType.RUN_FINISHED, runId });
        } catch (err) {
          send({
            type: EventType.RUN_ERROR,
            message: err instanceof Error ? err.message : "Live agent run failed",
          });
        } finally {
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (err) {
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : "Invalid agent request" },
      { status: 500 },
    );
  }
}
