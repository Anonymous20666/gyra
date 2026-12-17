import { generateText, tool, type CoreMessage, type CoreTool } from "ai";
import { z } from "zod";
import { multiEditWorkspaceFileOnDisk } from "./fuzzyPatch";
import { findSymbolReferences, getSymbolHoverInfo } from "./lspIntel";
import {
  buildReasoningInterceptModel,
  isQuotaOrUnavailableError,
  resolveCodingModelRoutes,
  streamGyraNativeChatCompletion,
  validateAndFilterGrantedRoutes,
  type ResolvedModelRoute,
} from "./modelRouter";
import { readProjectMemoryOnDisk } from "./projectMemory";
import {
  createWorkspaceDirectoryOnDisk,
  readWorkspaceFileRange,
  readWorkspaceFilesOnDisk,
  runVpsShellCommand,
  sanitizeProjectSlug,
  writeWorkspaceFileOnDisk,
} from "./vpsFs";
import {
  findWorkspaceSymbols,
  formatProjectIntelBriefing,
  inspectWorkspaceProject,
  runWorkspaceDiagnostics,
  runWorkspaceTests,
  searchWorkspaceCode,
} from "./workspaceIntel";

export interface CompactableMessage {
  role: string;
  content: string;
  images?: Array<{ name?: string; mimeType?: string; dataUrl: string }>;
}

export interface ContextCompactionResult {
  messages: CompactableMessage[];
  compacted: boolean;
  estimatedTokensBefore: number;
  estimatedTokensAfter: number;
  tokenLimit: number;
  thresholdTokens: number;
  compactedCount: number;
  summaryDigest: string;
}

export function estimateTokenCount(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 3.8);
}

function summarizeSingleMessagePreservingArtifacts(msg: CompactableMessage): string {
  const raw = msg.content || "";
  if (raw.length <= 420) return raw;

  // Extract file paths, diff stats, error codes, and decision bullets so compaction never loses critical state
  const fileRefs = Array.from(
    new Set(
      (raw.match(/(?:\/workspace\/[a-zA-Z0-9._/-]+|[a-zA-Z0-9._/-]+\.(?:tsx?|jsx?|py|json|sql|html|css|md|yml|sh))/g) ??
        []).slice(0, 12),
    ),
  );
  const diffLines = raw
    .split("\n")
    .filter((l) => /^(\+\+\+|---|@@|\[\w[\w\s]+:)/.test(l.trim()))
    .slice(0, 6);

  const head = raw.slice(0, 260).replace(/\s+/g, " ").trim();
  const tail = raw.slice(-140).replace(/\s+/g, " ").trim();
  const metaParts = [
    head,
    fileRefs.length > 0 ? `Files: ${fileRefs.join(", ")}` : "",
    diffLines.length > 0 ? `Markers: ${diffLines.join(" | ")}` : "",
    `… ${tail}`,
  ].filter(Boolean);

  return metaParts.join(" · ");
}

/**
 * Summarizes older conversation/tool-output turns once estimated token usage crosses 70%
 * of `maxContextTokens` (default 128,000), keeping file paths, decisions, diffs, and the
 * most recent `keepRecentMessages` turns completely intact.
 */
export function compactConversationContext(
  messages: CompactableMessage[],
  opts?: {
    maxContextTokens?: number;
    thresholdRatio?: number;
    keepRecentMessages?: number;
    systemPromptTokens?: number;
  },
): ContextCompactionResult {
  const tokenLimit = Math.max(4_000, opts?.maxContextTokens ?? 128_000);
  const ratio = opts?.thresholdRatio ?? 0.7;
  const thresholdTokens = Math.floor(tokenLimit * ratio);
  const sysTokens = opts?.systemPromptTokens ?? 0;
  const keepRecent = Math.max(4, opts?.keepRecentMessages ?? 10);

  const msgTokens = messages.reduce((acc, m) => acc + estimateTokenCount(m.content) + 8, 0);
  const estimatedTokensBefore = sysTokens + msgTokens;

  if (estimatedTokensBefore <= thresholdTokens || messages.length <= keepRecent) {
    return {
      messages,
      compacted: false,
      estimatedTokensBefore,
      estimatedTokensAfter: estimatedTokensBefore,
      tokenLimit,
      thresholdTokens,
      compactedCount: 0,
      summaryDigest: "",
    };
  }

  const splitIdx = Math.max(1, messages.length - keepRecent);
  const older = messages.slice(0, splitIdx);
  const recent = messages.slice(splitIdx);

  const digestLines = older.map((m, idx) => {
    const roleTag = m.role === "assistant" ? "Assistant/Tool" : "User";
    return `${idx + 1}. [${roleTag}] ${summarizeSingleMessagePreservingArtifacts(m)}`;
  });

  const summaryDigest = [
    `[COMPACTED CONTEXT SUMMARY — ${older.length} earlier turns condensed at >=70% context threshold; file paths, decisions & diffs preserved]`,
    ...digestLines,
  ].join("\n");

  const compactedMessages: CompactableMessage[] = [
    {
      role: "user",
      content: summaryDigest,
    },
    ...recent,
  ];

  const estimatedTokensAfter =
    sysTokens + compactedMessages.reduce((acc, m) => acc + estimateTokenCount(m.content) + 8, 0);

  return {
    messages: compactedMessages,
    compacted: true,
    estimatedTokensBefore,
    estimatedTokensAfter,
    tokenLimit,
    thresholdTokens,
    compactedCount: older.length,
    summaryDigest,
  };
}

export type SubagentMode = "explore" | "implement" | "test";

export interface SpawnSubagentInput {
  slug: string;
  task: string;
  mode: SubagentMode;
  allowedTools?: string[];
  targetFiles?: string[];
  modelRoute: ResolvedModelRoute;
  fallbackRoutes?: ResolvedModelRoute[];
  abortSignal?: AbortSignal;
}

export interface SpawnSubagentResult {
  ok: boolean;
  mode: SubagentMode;
  project: string;
  stepsUsed: number;
  toolsUsed: string[];
  modifiedFiles: string[];
  diagnosticsPassed: boolean | null;
  summary: string;
}

export async function runIsolatedSubagent(input: SpawnSubagentInput): Promise<SpawnSubagentResult> {
  const slug = sanitizeProjectSlug(input.slug);
  const intel = await inspectWorkspaceProject(slug);
  const mem = readProjectMemoryOnDisk(slug);
  const modifiedFiles = new Set<string>();
  const toolsUsed: string[] = [];
  let diagnosticsPassed: boolean | null = null;

  const targetScopeSet =
    input.targetFiles && input.targetFiles.length > 0
      ? new Set(input.targetFiles.map((f) => f.replace(/^\/+/, "").trim()).filter(Boolean))
      : null;

  const assertFileTargetAllowed = (relPath: string) => {
    const clean = relPath.replace(/^\/+/, "");
    if (targetScopeSet && !targetScopeSet.has(clean)) {
      throw new Error(
        `Subagent file write restricted to target_files [${Array.from(targetScopeSet).join(", ")}]; "${clean}" is out of scope.`,
      );
    }
  };

  const allCandidateTools: Record<string, CoreTool> = {
    list_files: tool({
      description: "List workspace files (optional prefix filter).",
      parameters: z.object({ prefix: z.string().optional() }),
      execute: async ({ prefix }) => {
        toolsUsed.push("list_files");
        const all = Object.keys(readWorkspaceFilesOnDisk(slug, 260)).sort();
        const filtered = prefix ? all.filter((p) => p.startsWith(prefix.replace(/^\/+/, ""))) : all;
        return filtered.join("\n") || "(empty workspace)";
      },
    }),
    read_file: tool({
      description: "Read a file with 1-based line numbers.",
      parameters: z.object({
        path: z.string(),
        startLine: z.number().optional(),
        endLine: z.number().optional(),
      }),
      execute: async ({ path: relPath, startLine, endLine }) => {
        toolsUsed.push("read_file");
        const r = readWorkspaceFileRange(slug, relPath, startLine, endLine);
        return r.exists ? `File: ${r.path} (${r.startLine}-${r.endLine}/${r.totalLines})\n${r.formatted}` : `Not found: ${relPath}`;
      },
    }),
    search_code: tool({
      description: "Fast ripgrep search across workspace files.",
      parameters: z.object({ query: z.string(), glob: z.string().optional() }),
      execute: async ({ query, glob }) => {
        toolsUsed.push("search_code");
        const res = await searchWorkspaceCode(slug, query, { glob, maxResults: 40 });
        return res.matches.map((m) => `${m.file}:${m.line}:${m.column}: ${m.text}`).join("\n") || "0 matches";
      },
    }),
    find_symbol: tool({
      description: "Locate symbol definitions across workspace files.",
      parameters: z.object({ query: z.string().optional() }),
      execute: async ({ query }) => {
        toolsUsed.push("find_symbol");
        const res = findWorkspaceSymbols(slug, query);
        return res.symbols.slice(0, 40).map((s) => `${s.kind} ${s.name} — ${s.file}:${s.line}`).join("\n") || "0 symbols";
      },
    }),
    find_references: tool({
      description: "Find all cross-file usages, imports, and call sites of a symbol.",
      parameters: z.object({
        symbol_name: z.string().optional(),
        file: z.string().optional(),
        line: z.number().optional(),
        column: z.number().optional(),
      }),
      execute: async (args) => {
        toolsUsed.push("find_references");
        const res = await findSymbolReferences(slug, args);
        return JSON.stringify(res, null, 2).slice(0, 6000);
      },
    }),
    get_hover_info: tool({
      description: "Inspect LSP type signature and documentation for a symbol at file:line:column.",
      parameters: z.object({
        file: z.string(),
        line: z.number(),
        column: z.number().optional(),
        symbol_name: z.string().optional(),
      }),
      execute: async (args) => {
        toolsUsed.push("get_hover_info");
        const res = await getSymbolHoverInfo(slug, args);
        return JSON.stringify(res, null, 2);
      },
    }),
    read_project_memory: tool({
      description: "Read GYRA.md project conventions and architecture notes.",
      parameters: z.object({ section: z.string().optional() }),
      execute: async ({ section }) => {
        toolsUsed.push("read_project_memory");
        const m = readProjectMemoryOnDisk(slug, section);
        return m.exists ? m.content : "GYRA.md does not exist yet.";
      },
    }),
    multi_edit_file: tool({
      description: "Atomically edit a file with 3-tier fuzzy matching.",
      parameters: z.object({
        path: z.string(),
        edits: z.array(
          z.object({
            old_text: z.string(),
            new_text: z.string(),
            expected_replacements: z.number().optional(),
          }),
        ),
      }),
      execute: async ({ path: relPath, edits }) => {
        toolsUsed.push("multi_edit_file");
        assertFileTargetAllowed(relPath);
        const res = multiEditWorkspaceFileOnDisk(slug, relPath, edits);
        if (!res.ok) {
          return `Edit failed on ${res.path} (hunk #${res.failedHunkIndex + 1}): ${res.reason}\nContext near line ${res.nearestLine}:\n${res.surroundingContext}`;
        }
        modifiedFiles.add(res.path);
        return `Updated ${res.path} (+${res.additions} -${res.deletions})\n${res.diff.slice(0, 2000)}`;
      },
    }),
    write_file: tool({
      description: "Create or overwrite a file inside the workspace.",
      parameters: z.object({ path: z.string(), content: z.string() }),
      execute: async ({ path: relPath, content }) => {
        toolsUsed.push("write_file");
        assertFileTargetAllowed(relPath);
        const res = writeWorkspaceFileOnDisk(slug, relPath, content);
        modifiedFiles.add(res.path);
        return `Wrote ${res.path} (+${res.additions} -${res.deletions})`;
      },
    }),
    create_directory: tool({
      description: "Create a subdirectory inside the workspace.",
      parameters: z.object({ path: z.string() }),
      execute: async ({ path: relPath }) => {
        toolsUsed.push("create_directory");
        const created = createWorkspaceDirectoryOnDisk(slug, relPath);
        return `Created directory ${created}`;
      },
    }),
    run_diagnostics: tool({
      description: "Run workspace static analyzers (tsc, eslint, pyright, syntax).",
      parameters: z.object({}),
      execute: async () => {
        toolsUsed.push("run_diagnostics");
        const d = await runWorkspaceDiagnostics(slug);
        diagnosticsPassed = d.passed;
        return JSON.stringify(d, null, 2).slice(0, 6000);
      },
    }),
    run_tests: tool({
      description: "Run the workspace test suite.",
      parameters: z.object({ command: z.string().optional() }),
      execute: async ({ command }) => {
        toolsUsed.push("run_tests");
        const t = await runWorkspaceTests(slug, command);
        return JSON.stringify(t, null, 2).slice(0, 6000);
      },
    }),
    run_command: tool({
      description: "Run a bounded verification shell command.",
      parameters: z.object({ command: z.string() }),
      execute: async ({ command }) => {
        toolsUsed.push("run_command");
        const r = await runVpsShellCommand(slug, command, { timeoutMs: 30_000, abortSignal: input.abortSignal });
        return `exit=${r.exitCode}\n${r.stdout}\n${r.stderr}`.trim().slice(0, 6000);
      },
    }),
  };

  const modeDefaults: Record<SubagentMode, string[]> = {
    explore: [
      "list_files",
      "read_file",
      "search_code",
      "find_symbol",
      "find_references",
      "get_hover_info",
      "read_project_memory",
    ],
    implement: [
      "list_files",
      "read_file",
      "search_code",
      "find_symbol",
      "find_references",
      "get_hover_info",
      "read_project_memory",
      "multi_edit_file",
      "write_file",
      "create_directory",
      "run_diagnostics",
    ],
    test: [
      "list_files",
      "read_file",
      "search_code",
      "find_references",
      "run_diagnostics",
      "run_tests",
      "run_command",
    ],
  };

  const allowedNames = new Set(modeDefaults[input.mode]);
  if (input.allowedTools && input.allowedTools.length > 0) {
    const requested = new Set(input.allowedTools);
    for (const name of Array.from(allowedNames)) {
      if (!requested.has(name)) allowedNames.delete(name);
    }
  }

  const scopedTools: Record<string, CoreTool> = {};
  for (const name of allowedNames) {
    if (allCandidateTools[name]) scopedTools[name] = allCandidateTools[name];
  }

  const subSystem = [
    `You are an isolated Gyra Sub-Agent running in "${input.mode.toUpperCase()}" mode inside /workspace/${slug}.`,
    formatProjectIntelBriefing(intel),
    mem.exists ? `GYRA.md Memory:\n${mem.content.slice(0, 2000)}` : "",
    targetScopeSet ? `Restricted Target Files: ${Array.from(targetScopeSet).join(", ")}` : "",
    `Complete the delegated task concisely using your tools and return a crisp technical summary of findings, exact file:line references, and verification results.`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const allCandidateRoutes = [
    input.modelRoute,
    ...(input.fallbackRoutes ?? []),
    ...resolveCodingModelRoutes(new Request("http://127.0.0.1:3001/api/coding/live/agent")),
  ].filter(Boolean);

  const seenRouteKeys = new Set<string>();
  const dedupedRoutes = allCandidateRoutes.filter((r) => {
    const key = `${r.driver}:${r.providerId}:${r.upstreamModelId}`;
    if (seenRouteKeys.has(key)) return false;
    seenRouteKeys.add(key);
    return true;
  });

  if (dedupedRoutes.length === 0) {
    return {
      ok: false,
      mode: input.mode,
      project: slug,
      stepsUsed: 0,
      toolsUsed: [],
      modifiedFiles: [],
      diagnosticsPassed: null,
      summary: "No configured model route available for subagent delegation.",
    };
  }

  // Prefer native tool-calling routes first, then gyra_native_api XML tool loop
  const validatedRoutes = await validateAndFilterGrantedRoutes(dedupedRoutes);
  const orderedRoutes = [
    ...validatedRoutes.filter((r) => Boolean(r.aiSdkModel)),
    ...validatedRoutes.filter((r) => !r.aiSdkModel && r.driver === "gyra_native_api"),
  ];

  const messages: CoreMessage[] = [{ role: "user", content: input.task }];
  let lastErr: unknown = null;
  for (let i = 0; i < orderedRoutes.length; i++) {
    const candidate = orderedRoutes[i];
    try {
      if (candidate.aiSdkModel) {
        const model = buildReasoningInterceptModel(candidate) ?? candidate.aiSdkModel;
        const result = await generateText({
          model,
          system: subSystem,
          messages,
          tools: scopedTools,
          maxSteps: 12,
          maxTokens: 4096,
          abortSignal: input.abortSignal,
        });

        return {
          ok: true,
          mode: input.mode,
          project: slug,
          stepsUsed: result.steps?.length ?? 1,
          toolsUsed: Array.from(new Set(toolsUsed)),
          modifiedFiles: Array.from(modifiedFiles),
          diagnosticsPassed,
          summary: (result.text || "Subagent completed task.").trim().slice(0, 4000),
        };
      }

      // gyra_native_api XML <gyra_call> bounded subagent loop
      const nativePrompt =
        `${subSystem}\n\n` +
        `Invoke allowed tools [${Object.keys(scopedTools).join(", ")}] ONLY via <gyra_call>{"tool":"NAME","args":{...}}</gyra_call>, wait for <gyra_observation>, then return your concise summary without <gyra_call> tags.`;
      const loopMsgs: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
        { role: "system", content: nativePrompt },
        { role: "user", content: input.task },
      ];
      let finalSummary = "";
      let stepsUsed = 0;
      for (let step = 0; step < 8; step++) {
        stepsUsed += 1;
        const turn = await streamGyraNativeChatCompletion({
          apiUrl: candidate.apiUrl,
          apiKey: candidate.apiKey,
          model: candidate.upstreamModelId,
          messages: loopMsgs,
          callbacks: { abortSignal: input.abortSignal },
        });
        const combined = `${turn.fullContent}\n${turn.fullReasoning}`;
        const callMatches = Array.from(combined.matchAll(/<gyra_call>([\s\S]*?)<\/gyra_call>/g));
        if (callMatches.length === 0) {
          finalSummary = (turn.fullContent || turn.fullReasoning || "Subagent completed task.").trim();
          break;
        }
        const obsList: string[] = [];
        const executedXml: string[] = [];
        for (const m of callMatches) {
          try {
            const parsed = JSON.parse(m[1].trim()) as { tool?: string; args?: Record<string, unknown> };
            const tName = String(parsed.tool ?? "");
            const tArgs = parsed.args ?? {};
            executedXml.push(`<gyra_call>${JSON.stringify({ tool: tName, args: tArgs })}</gyra_call>`);
            const toolDef = scopedTools[tName];
            if (!toolDef || !toolDef.execute) {
              obsList.push(`[Tool: ${tName}] Error: Tool not permitted in ${input.mode} subagent.`);
            } else {
              const out = await toolDef.execute(tArgs as never, {
                toolCallId: `sub-${step}-${tName}`,
                messages: [],
                abortSignal: input.abortSignal,
              });
              obsList.push(`[Tool: ${tName}]\n${String(out)}`);
            }
          } catch (parseErr) {
            obsList.push(`Invalid <gyra_call> JSON: ${parseErr instanceof Error ? parseErr.message : "parse error"}`);
          }
        }
        loopMsgs.push({ role: "assistant", content: executedXml.join("\n") });
        loopMsgs.push({
          role: "user",
          content: `<gyra_observation>\n${obsList.join("\n---\n")}\n</gyra_observation>\nNow emit the next <gyra_call> or write your final concise summary.`,
        });
      }

      return {
        ok: true,
        mode: input.mode,
        project: slug,
        stepsUsed,
        toolsUsed: Array.from(new Set(toolsUsed)),
        modifiedFiles: Array.from(modifiedFiles),
        diagnosticsPassed,
        summary: (finalSummary || "Subagent completed task.").slice(0, 4000),
      };
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (i + 1 < orderedRoutes.length && isQuotaOrUnavailableError(msg)) {
        continue;
      }
      throw err;
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error("Subagent execution failed");
}
