"use client";

import { EventType, gyraAgUi } from "./agUiProtocol";
import type { ActivityItem, ContextTag, DiffFile, VirtualFile, VpsProjectSummary } from "./demoTypes";
import { useCodingStore } from "./workspaceStore";

export interface LiveWorkspaceBootstrap {
  ok: boolean;
  activeProjectSlug: string;
  projects: VpsProjectSummary[];
  files: Record<string, VirtualFile>;
  llm: {
    configured: boolean;
    provider: "groq" | "openai" | "deepseek" | "openrouter" | "custom" | null;
    model: string | null;
  };
}

function clock(): string {
  return new Date().toTimeString().slice(0, 8);
}

export async function loadRealVpsWorkspace(
  projectSlug?: string,
): Promise<LiveWorkspaceBootstrap | null> {
  try {
    const query = projectSlug ? `?project=${encodeURIComponent(projectSlug)}` : "";
    const res = await fetch(`/api/coding/live/workspace${query}`, { cache: "no-store" });
    if (!res.ok) return null;
    const data = (await res.json()) as LiveWorkspaceBootstrap;
    if (!data.ok) return null;

    const firstFile = Object.keys(data.files).sort()[0] ?? null;
    const activeProj =
      data.projects.find((p) => p.slug === data.activeProjectSlug) ?? data.projects[0];

    useCodingStore.setState((state) => ({
      vpsProjects: data.projects,
      activeProjectId: activeProj?.id ?? state.activeProjectId,
      sandbox: {
        checked: true,
        configured: data.llm.configured,
        sandboxId: activeProj?.rootPath ?? "/srv/workspaces/gyra-starter",
        previewUrl: null,
      },
      live: {
        ...state.live,
        files: data.files,
        activeFilePath:
          state.live.activeFilePath && data.files[state.live.activeFilePath]
            ? state.live.activeFilePath
            : firstFile,
        availableTabs: ["preview", "code", "diff", "terminal", "browser", "arena"],
        activeTab: state.experienceMode === "simple" ? "preview" : state.live.activeTab || "preview",
      },
    }));

    return data;
  } catch {
    return null;
  }
}

export async function runRealVpsShellTurn(
  projectSlug: string,
  command: string,
): Promise<void> {
  const store = useCodingStore.getState();
  const ts = clock();
  const astId = `live-sh-${Date.now()}`;

  store.pushMessage({
    id: `live-usr-sh-${Date.now()}`,
    role: "user",
    timestamp: ts,
    text: `!${command}`,
  });

  store.pushMessage({
    id: astId,
    role: "assistant",
    timestamp: ts,
    worked: {
      id: `wk-sh-${Date.now()}`,
      durationSec: 1,
      isRunning: true,
      stepsCompleted: 0,
      stepsTotal: 1,
      defaultExpanded: true,
      subGroups: [
        {
          id: `sg-sh-${Date.now()}`,
          summary: `Running command in /srv/workspaces/${projectSlug}`,
          defaultExpanded: true,
          items: [
            {
              id: "sh-cmd",
              kind: "command",
              label: `Running ${command}`,
              command,
              output: "Executing…",
              status: "running",
              defaultExpanded: true,
            },
          ],
        },
      ],
    },
  });

  try {
    const res = await fetch("/api/coding/live/workspace", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "exec_command", project: projectSlug, command }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      stdout?: string;
      stderr?: string;
      exitCode?: number;
      durationMs?: number;
      files?: Record<string, VirtualFile>;
      error?: string;
    };

    const output = [data.stdout, data.stderr, data.error].filter(Boolean).join("\n").trim() || "(no output)";
    const ok = data.exitCode === 0;

    if (data.files) {
      useCodingStore.setState((s) => ({
        live: { ...s.live, files: data.files! },
      }));
    }

    useCodingStore.getState().appendTerminalLine({
      id: `term-live-${Date.now()}`,
      text: `$ ${command}\n${output}`,
      kind: ok ? "success" : "error",
      timestamp: clock(),
    });

    useCodingStore.getState().updateMessage(astId, (m) => ({
      ...m,
      worked: {
        id: `wk-sh-${Date.now()}`,
        durationSec: Math.max(1, Math.round((data.durationMs ?? 500) / 1000)),
        isRunning: false,
        stepsCompleted: 1,
        stepsTotal: 1,
        defaultExpanded: true,
        subGroups: [
          {
            id: `sg-sh-${Date.now()}`,
            summary: ok ? `Ran ${command}` : `Command failed (exit ${data.exitCode ?? 1})`,
            defaultExpanded: true,
            items: [
              {
                id: "sh-cmd",
                kind: ok ? "command" : "error",
                label: `Ran ${command}`,
                command,
                output,
                exitCode: data.exitCode ?? 1,
                status: ok ? "done" : "error",
                defaultExpanded: true,
              },
            ],
          },
        ],
      },
      text: ok
        ? `Executed \`${command}\` in \`/srv/workspaces/${projectSlug}\` (exit 0).`
        : `Command \`${command}\` exited with code \`${data.exitCode ?? 1}\`.`,
    }));
  } catch (err) {
    useCodingStore.getState().updateMessage(astId, (m) => ({
      ...m,
      text: err instanceof Error ? err.message : "Failed to execute command.",
    }));
  }
}

export async function runLiveAgUiAgentTurn(params: {
  projectSlug: string;
  prompt: string;
  tags: ContextTag[];
  folderPrefix?: string;
  provider?: string;
  providerKey?: string;
  githubToken?: string;
  signal?: AbortSignal;
}): Promise<{ ok: boolean; needsKey?: boolean }> {
  const store = useCodingStore.getState();
  const ts = clock();

  store.pushMessage({
    id: `live-usr-${Date.now()}`,
    role: "user",
    timestamp: ts,
    text: params.prompt,
    tags: params.tags,
  });

  const history = useCodingStore
    .getState()
    .live.messages.filter((m) => m.text && m.text.trim().length > 0)
    .slice(-16)
    .map((m) => ({ role: m.role, content: m.text! }));

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (params.providerKey?.trim()) {
    headers["x-gyra-provider-key"] = params.providerKey.trim();
    if (params.provider) headers["x-gyra-provider"] = params.provider;
  }
  if (params.githubToken?.trim()) {
    headers["x-gyra-github-token"] = params.githubToken.trim();
  }

  const astId = `live-ast-${Date.now()}`;
  const startedMs = performance.now();
  const items: ActivityItem[] = [];
  const changedFiles = new Map<string, { additions: number; deletions: number }>();

  const syncAst = (text: string, isRunning: boolean, summary: string) => {
    const dur = Math.max(1, Math.round((performance.now() - startedMs) / 1000));
    const totals = Array.from(changedFiles.values()).reduce<{
      filesCount: number;
      additions: number;
      deletions: number;
    }>(
      (acc, v) => ({
        filesCount: acc.filesCount + 1,
        additions: acc.additions + v.additions,
        deletions: acc.deletions + v.deletions,
      }),
      { filesCount: 0, additions: 0, deletions: 0 },
    );

    useCodingStore.getState().updateMessage(astId, (m) => ({
      ...m,
      text,
      isStreaming: isRunning,
      worked:
        items.length > 0
          ? {
              id: `wk-${astId}`,
              durationSec: dur,
              isRunning,
              stepsCompleted: items.filter((i) => i.status !== "running").length,
              stepsTotal: items.length,
              changedSummary: !isRunning && totals.filesCount > 0 ? totals : undefined,
              subGroups: [
                {
                  id: `sg-${astId}`,
                  summary,
                  defaultExpanded: true,
                  items: items.map((i) => ({ ...i })),
                },
              ],
            }
          : undefined,
    }));
  };

  store.pushMessage({
    id: astId,
    role: "assistant",
    timestamp: ts,
    text: "",
    isStreaming: true,
  });

  try {
    const res = await fetch("/api/coding/live/agent", {
      method: "POST",
      headers,
      signal: params.signal,
      body: JSON.stringify({
        project: params.projectSlug,
        folderPrefix: params.folderPrefix,
        messages: history,
      }),
    });

    if (res.status === 503) {
      const info = (await res.json().catch(() => ({}))) as { error?: string };
      useCodingStore.getState().updateMessage(astId, (m) => ({
        ...m,
        isStreaming: false,
        text:
          info.error ||
          "Live AI execution is not connected yet. Open Settings to add a session API key, or run workspace commands with `!command` and use the Live Browser tab directly.",
      }));
      return { ok: false, needsKey: true };
    }

    if (!res.ok || !res.body) {
      const errText = await res.text().catch(() => "Live agent request failed");
      useCodingStore.getState().updateMessage(astId, (m) => ({
        ...m,
        isStreaming: false,
        text: `Live agent error (${res.status}): ${errText}`,
      }));
      return { ok: false };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    let accText = "";
    let summaryLabel = `Working in /srv/workspaces/${params.projectSlug}`;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });

      const chunks = buf.split("\n\n");
      buf = chunks.pop() ?? "";

      for (const chunk of chunks) {
        const line = chunk.trim();
        if (!line.startsWith("data:")) continue;
        const jsonStr = line.slice(5).trim();
        if (!jsonStr) continue;

        let ev: Record<string, unknown>;
        try {
          ev = JSON.parse(jsonStr) as Record<string, unknown>;
        } catch {
          continue;
        }

        const type = ev.type as string;
        if (type === EventType.TEXT_MESSAGE_CONTENT && typeof ev.delta === "string") {
          accText += ev.delta;
          syncAst(accText, true, summaryLabel);
        } else if (type === EventType.TOOL_CALL_START) {
          const toolName = String(ev.toolName ?? "tool");
          const toolCallId = String(ev.toolCallId ?? `tc-${Date.now()}`);
          const args = (ev.args as Record<string, unknown>) ?? {};
          gyraAgUi.emit(EventType.TOOL_CALL_START, { summary: toolName });

          if (toolName === "write_file") {
            const p = String(args.path ?? "file");
            items.push({
              id: toolCallId,
              kind: "file_edit",
              label: p.split("/").pop() ?? p,
              filePath: p,
              status: "running",
            });
            summaryLabel = `Writing ${p}`;
          } else if (toolName === "run_command") {
            const cmd = String(args.command ?? "");
            items.push({
              id: toolCallId,
              kind: "command",
              label: `Running ${cmd}`,
              command: cmd,
              output: "",
              status: "running",
            });
            summaryLabel = `Running ${cmd}`;
          } else if (toolName.startsWith("browser_")) {
            items.push({
              id: toolCallId,
              kind: "browser",
              label: `${toolName.replace("browser_", "Browser: ")} ${String(args.url ?? "")}`.trim(),
              status: "running",
            });
            summaryLabel = "Inspecting live browser session";
          } else if (toolName === "manage_packages") {
            const act = String(args.action ?? "install");
            const pkgs = Array.isArray(args.packages) ? args.packages.join(", ") : String(args.query ?? "");
            items.push({
              id: toolCallId,
              kind: "command",
              label: `Packages (${act}) ${pkgs}`.trim(),
              status: "running",
            });
            summaryLabel = `Managing packages (${act})`;
          } else if (toolName.startsWith("github_")) {
            items.push({
              id: toolCallId,
              kind: "command",
              label: `GitHub: ${toolName.replace("github_", "").replace(/_/g, " ")}`,
              status: "running",
            });
            summaryLabel = "Running GitHub workflow";
          } else if (toolName.startsWith("mcp_")) {
            items.push({
              id: toolCallId,
              kind: "command",
              label: toolName === "mcp_call_tool" ? `MCP: ${String(args.toolName ?? "tool")}` : "MCP: discover tools",
              status: "running",
            });
            summaryLabel = "Calling MCP connector";
          } else {
            items.push({
              id: toolCallId,
              kind: "file_read",
              label: String(args.path ?? toolName),
              filePath: typeof args.path === "string" ? args.path : undefined,
              status: "running",
            });
          }
          syncAst(accText, true, summaryLabel);
        } else if (type === EventType.TOOL_CALL_RESULT) {
          const toolCallId = String(ev.toolCallId ?? "");
          const toolName = String(ev.toolName ?? "");
          const result = (ev.result as Record<string, unknown>) ?? {};
          const idx = items.findIndex((i) => i.id === toolCallId);

          if (toolName === "write_file" && typeof result.path === "string") {
            const filePath = result.path;
            const content = String(result.content ?? "");
            const additions = Number(result.additions ?? 0);
            const deletions = Number(result.deletions ?? 0);
            changedFiles.set(filePath, { additions, deletions });

            useCodingStore.getState().upsertFile({
              path: filePath,
              language: filePath.endsWith(".tsx")
                ? "tsx"
                : filePath.endsWith(".css")
                  ? "css"
                  : filePath.endsWith(".json")
                    ? "json"
                    : filePath.endsWith(".md")
                      ? "md"
                      : "ts",
              content,
              modified: true,
              additions,
              deletions,
            });

            const nextDiff: DiffFile = {
              path: filePath,
              language: filePath.split(".").pop() ?? "ts",
              status: result.existed ? "modified" : "added",
              additions,
              deletions,
              scope: "last-turn",
              lines: content.split("\n").slice(0, 80).map((c, n) => ({
                type: "add",
                newLine: n + 1,
                content: c,
              })),
            };
            const prevDiffs = useCodingStore
              .getState()
              .live.diffs.filter((d) => d.path !== filePath);
            useCodingStore.getState().setDiffs([nextDiff, ...prevDiffs]);

            if (idx >= 0) {
              items[idx] = {
                ...items[idx],
                kind: result.existed ? "file_edit" : "file_create",
                additions,
                deletions,
                status: "done",
              };
            }
          } else if (toolName === "run_command") {
            const out = [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
            const exitCode = Number(result.exitCode ?? 0);
            useCodingStore.getState().appendTerminalLine({
              id: `term-${toolCallId}`,
              text: `$ ${String(result.command ?? "")}\n${out}`,
              kind: exitCode === 0 ? "success" : "error",
              timestamp: clock(),
            });
            if (idx >= 0) {
              items[idx] = {
                ...items[idx],
                label: `Ran ${String(result.command ?? "")}`,
                output: out || "(no output)",
                exitCode,
                status: exitCode === 0 ? "done" : "error",
              };
            }
          } else if (idx >= 0) {
            items[idx] = { ...items[idx], status: "done" };
          }
          syncAst(accText, true, summaryLabel);
        } else if (type === EventType.STATE_SNAPSHOT && ev.files) {
          useCodingStore.setState((s) => ({
            live: { ...s.live, files: ev.files as Record<string, VirtualFile> },
          }));
        } else if (type === EventType.RUN_ERROR) {
          accText += `\n\nError: ${String(ev.message ?? "Agent execution failed")}`;
          syncAst(accText, false, "Run interrupted");
        }
      }
    }

    syncAst(
      accText || "Completed live workspace operations.",
      false,
      items.length > 0 ? `Executed ${items.length} real workspace operations` : "Completed",
    );
    return { ok: true };
  } catch (err) {
    if ((err as Error)?.name === "AbortError") {
      syncAst("Stopped run.", false, "Stopped by user");
      return { ok: false };
    }
    syncAst(
      err instanceof Error ? err.message : "Live agent connection error.",
      false,
      "Connection error",
    );
    return { ok: false };
  }
}
