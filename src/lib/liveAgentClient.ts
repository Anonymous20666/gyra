import type { ActivityItem, ContextTag, WorkedGroup } from "./demoTypes";
import { computeDiffStats, useCodingStore } from "./workspaceStore";

function parseJsonSafe(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

/**
 * Connects directly to Vinsin's real /api/coding Vercel AI SDK stream when
 * E2B_API_KEY + GROQ_API_KEY are configured on the server, translating real
 * tool calls and outputs into Antigravity WorkedActivityGroup entries.
 */
export async function runLiveSandboxTurn(
  prompt: string,
  tags: ContextTag[],
  signal?: AbortSignal,
): Promise<boolean> {
  const store = useCodingStore.getState();
  if (!store.sandbox.configured) return false;

  const ts = new Date().toTimeString().slice(0, 8);
  const startedAt = performance.now();

  store.pushMessage({
    id: `live-usr-${Date.now()}`,
    role: "user",
    timestamp: ts,
    text: prompt,
    tags,
  });

  const msgId = `live-ast-${Date.now()}`;
  const workedId = `worked-${Date.now()}`;
  const items: ActivityItem[] = [];
  const callIndex = new Map<string, ActivityItem>();

  const syncWorked = (isRunning: boolean) => {
    const durationSec = Math.max(1, (performance.now() - startedAt) / 1000);
    const hasFiles = items.some((i) => i.kind === "file_edit" || i.kind === "file_create");
    const hasCmd = items.some((i) => i.kind === "command" || i.kind === "error");
    const summaryParts = [
      items.some((i) => i.kind === "file_read" || i.kind === "search") ? "Explored files" : null,
      hasCmd ? "ran commands" : null,
      hasFiles ? "edited files" : null,
    ].filter(Boolean);

    const group: WorkedGroup = {
      id: workedId,
      durationSec,
      isRunning,
      stepsCompleted: items.filter((i) => i.status === "done").length,
      stepsTotal: Math.max(items.length, 1),
      subGroups:
        items.length > 0
          ? [
              {
                id: `${workedId}-sg1`,
                summary: summaryParts.join(", ") || "Executed workspace tools",
                items: [...items],
                defaultExpanded: false,
              },
            ]
          : [],
    };

    useCodingStore.getState().updateMessage(msgId, (m) => ({
      ...m,
      worked: items.length > 0 ? group : undefined,
    }));
  };

  store.pushMessage({
    id: msgId,
    role: "assistant",
    timestamp: ts,
    text: "",
    isStreaming: true,
  });

  try {
    const history = useCodingStore
      .getState()
      .live.messages.filter((m) => m.id !== msgId && (m.text || m.tags?.length))
      .map((m) => ({
        role: m.role,
        content: [
          m.tags?.length ? `[Context: ${m.tags.map((t) => t.detail ?? t.label).join(", ")}]` : "",
          m.text ?? "",
        ]
          .filter(Boolean)
          .join("\n"),
      }));

    const response = await fetch("/api/coding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: history,
        mode: "build",
        sandboxId: store.sandbox.sandboxId,
      }),
      signal,
    });

    if (!response.ok || !response.body) {
      const errText = await response.text().catch(() => `HTTP ${response.status}`);
      useCodingStore.getState().updateMessage(msgId, (m) => ({
        ...m,
        text: `Live sandbox returned an error (${response.status}): ${errText.slice(0, 280)}`,
        isStreaming: false,
      }));
      return true;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let fullText = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const rawLine of lines) {
        const line = rawLine.trim();
        const colon = line.indexOf(":");
        if (colon < 0) continue;
        const tag = line.slice(0, colon);
        const payload = parseJsonSafe(line.slice(colon + 1).trim());

        if (tag === "0" && typeof payload === "string") {
          fullText += payload;
          useCodingStore.getState().updateMessage(msgId, (m) => ({
            ...m,
            text: fullText,
          }));
        } else if (tag === "9" && payload && typeof payload === "object") {
          const rec = payload as {
            toolCallId?: string;
            toolName?: string;
            args?: Record<string, unknown>;
          };
          const name = rec.toolName ?? "tool";
          const args = rec.args ?? {};
          const filePath = typeof args.path === "string" ? args.path : undefined;

          const item: ActivityItem =
            name === "write_file" || name === "edit_file"
              ? {
                  id: rec.toolCallId ?? `tc-${Date.now()}-${items.length}`,
                  kind: name === "write_file" ? "file_create" : "file_edit",
                  label: filePath ?? name,
                  filePath,
                  status: "running",
                }
              : name === "execute_terminal" || name === "git"
                ? {
                    id: rec.toolCallId ?? `tc-${Date.now()}-${items.length}`,
                    kind: "command",
                    label:
                      name === "git"
                        ? `Ran git ${String(args.action ?? "")}`
                        : `Ran ${String(args.command ?? "command").slice(0, 52)}`,
                    command:
                      name === "git"
                        ? `git ${String(args.action ?? "status")}`
                        : String(args.command ?? ""),
                    status: "running",
                  }
                : name === "search_codebase"
                  ? {
                      id: rec.toolCallId ?? `tc-${Date.now()}-${items.length}`,
                      kind: "search",
                      label: `Searched "${String(args.query ?? "")}"`,
                      status: "running",
                    }
                  : {
                      id: rec.toolCallId ?? `tc-${Date.now()}-${items.length}`,
                      kind: "file_read",
                      label: filePath ?? String(args.path ?? "."),
                      filePath: filePath ?? ".",
                      status: "running",
                    };

          if (name === "write_file" && filePath && typeof args.content === "string") {
            const existing = useCodingStore.getState().live.files[filePath]?.content;
            const stats = computeDiffStats(existing, args.content);
            item.additions = stats.additions;
            item.deletions = stats.deletions;
            useCodingStore.getState().upsertFile({
              path: filePath,
              language: filePath.endsWith(".tsx") ? "tsx" : filePath.endsWith(".sql") ? "sql" : "ts",
              content: args.content,
              modified: true,
              additions: stats.additions,
              deletions: stats.deletions,
            });
          }

          items.push(item);
          if (rec.toolCallId) callIndex.set(rec.toolCallId, item);
          syncWorked(true);
        } else if (tag === "a" && payload && typeof payload === "object") {
          const rec = payload as { toolCallId?: string; result?: unknown };
          const target = rec.toolCallId ? callIndex.get(rec.toolCallId) : items[items.length - 1];
          if (target) {
            const out =
              typeof rec.result === "string" ? rec.result : JSON.stringify(rec.result, null, 2);
            target.output = out.slice(0, 2000);
            target.status = out.toLowerCase().includes("command failed") ? "error" : "done";
            if (target.kind === "command") {
              useCodingStore.getState().appendTerminalLine({
                id: `live-term-${Date.now()}-${Math.random()}`,
                text: `$ ${target.command ?? target.label}\n${out.slice(0, 400)}`,
                kind: target.status === "error" ? "error" : "info",
                timestamp: new Date().toTimeString().slice(0, 8),
              });
            }
            syncWorked(true);
          }
        } else if (tag === "3") {
          const errStr = typeof payload === "string" ? payload : "Agent stream error";
          items.push({
            id: `err-${Date.now()}`,
            kind: "error",
            label: "Execution error",
            output: errStr,
            status: "error",
          });
          syncWorked(false);
        }
      }
    }

    syncWorked(false);
    useCodingStore.getState().updateMessage(msgId, (m) => ({
      ...m,
      isStreaming: false,
    }));
    useCodingStore.getState().persistSession();
    return true;
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      syncWorked(false);
      useCodingStore.getState().updateMessage(msgId, (m) => ({
        ...m,
        text: (m.text || "") + "\n\nExecution cancelled.",
        isStreaming: false,
      }));
      return true;
    }
    useCodingStore.getState().updateMessage(msgId, (m) => ({
      ...m,
      text: `Live coding request failed: ${err instanceof Error ? err.message : "unknown error"}`,
      isStreaming: false,
    }));
    return true;
  }
}
