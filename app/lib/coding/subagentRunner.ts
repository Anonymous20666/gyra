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
import { loadRepositoryInstructions } from "./repoInstructions";
import { appendAuditEvent } from "./runtimeDb";
import { redactSecretsInText } from "./secretScanner";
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

export type SubagentMode =
  | "architect"
  | "explore"
  | "implement"
  | "frontend"
  | "backend"
  | "debugger"
  | "test"
  | "security"
  | "ui_reviewer"
  | "review"
  | "researcher";

export interface SpawnSubagentInput {
  slug: string;
  task: string;
  mode: SubagentMode;
  allowedTools?: string[];
  targetFiles?: string[];
  modelRoute: ResolvedModelRoute;
  fallbackRoutes?: ResolvedModelRoute[];
  abortSignal?: AbortSignal;
  taskId?: string;
  conversationId?: string;
}

export interface SubagentUsageReport {
  model: string;
  provider: string;
  promptTokens: number;
  completionTokens: number;
  source: "reported" | "estimated";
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
  usage?: SubagentUsageReport;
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
        assertFileTargetAllowed(relPath);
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
    architect: [
      "list_files",
      "read_file",
      "search_code",
      "find_symbol",
      "find_references",
      "get_hover_info",
      "read_project_memory",
    ],
    explore: [
      "list_files",
      "read_file",
      "search_code",
      "find_symbol",
      "find_references",
      "get_hover_info",
      "read_project_memory",
    ],
    researcher: [
      "list_files",
      "read_file",
      "search_code",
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
    frontend: [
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
    backend: [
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
      "run_tests",
    ],
    debugger: [
      "list_files",
      "read_file",
      "search_code",
      "find_symbol",
      "find_references",
      "get_hover_info",
      "read_project_memory",
      "multi_edit_file",
      "write_file",
      "run_diagnostics",
      "run_tests",
      "run_command",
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
    security: [
      "list_files",
      "read_file",
      "search_code",
      "find_symbol",
      "find_references",
      "read_project_memory",
      "run_diagnostics",
    ],
    ui_reviewer: [
      "list_files",
      "read_file",
      "search_code",
      "find_symbol",
      "read_project_memory",
      "run_diagnostics",
    ],
    review: [
      "list_files",
      "read_file",
      "search_code",
      "find_symbol",
      "find_references",
      "get_hover_info",
      "read_project_memory",
      "run_diagnostics",
    ],
  };

  const allowedNames = new Set(modeDefaults[input.mode] ?? modeDefaults.explore);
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

  const repoInstructions = loadRepositoryInstructions(slug, {
    targetFiles: input.targetFiles,
    maxTotalChars: 4_500,
  });
  const sanitizedTask = redactSecretsInText(input.task);

  const roleGuidance: Record<SubagentMode, string> = {
    architect: "Analyze system architecture, boundaries, dependencies, and propose clear modular designs without editing files.",
    explore: "Explore the repository thoroughly and return exact file:line citations without editing files.",
    researcher: "Inspect dependencies, configs, and conventions and summarize exact technical facts without editing files.",
    implement: "Implement clean, minimal edits within your assigned files and verify with run_diagnostics.",
    frontend: "Focus on accessible, responsive UI components, styling conventions, and TypeScript cleanliness.",
    backend: "Focus on API contracts, input validation, error handling, persistence, and tests.",
    debugger: "Reproduce errors, trace root causes from logs/tests, apply minimal targeted fixes, and verify they pass.",
    test: "Run tests, diagnose failures, and verify fixes with exact command/test output.",
    security: "Audit auth boundaries, input validation, path sandboxing, secret handling, and injection risks.",
    ui_reviewer: "Inspect layout hierarchy, responsive behavior, contrast, accessibility, and interactive wiring without editing files.",
    review: "Review code quality, edge cases, regressions, and type safety with exact file:line findings.",
  };

  const subSystem = [
    `You are an isolated Vinsin Sub-Agent running in "${input.mode.toUpperCase()}" specialist role inside /workspace/${slug}.`,
    roleGuidance[input.mode],
    formatProjectIntelBriefing(intel),
    repoInstructions.mergedPromptBlock || (mem.exists ? `GYRA.md Memory:\n${mem.content.slice(0, 2000)}` : ""),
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

  const messages: CoreMessage[] = [{ role: "user", content: sanitizedTask }];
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

        const rawU = result.usage as { promptTokens?: number; completionTokens?: number } | undefined;
        const hasReported =
          typeof rawU?.promptTokens === "number" &&
          typeof rawU?.completionTokens === "number" &&
          rawU.promptTokens + rawU.completionTokens > 0;
        const usage: SubagentUsageReport = {
          model: candidate.upstreamModelId,
          provider: candidate.providerId,
          promptTokens: hasReported
            ? Math.round(rawU!.promptTokens!)
            : Math.ceil((subSystem.length + sanitizedTask.length) / 3.8),
          completionTokens: hasReported
            ? Math.round(rawU!.completionTokens!)
            : Math.ceil((result.text?.length ?? 0) / 3.8),
          source: hasReported ? "reported" : "estimated",
        };

        const out: SpawnSubagentResult = {
          ok: true,
          mode: input.mode,
          project: slug,
          stepsUsed: result.steps?.length ?? 1,
          toolsUsed: Array.from(new Set(toolsUsed)),
          modifiedFiles: Array.from(modifiedFiles),
          diagnosticsPassed,
          summary: redactSecretsInText((result.text || "Subagent completed task.").trim().slice(0, 4000)),
          usage,
        };
        appendAuditEvent({
          taskId: input.taskId,
          conversationId: input.conversationId,
          projectSlug: slug,
          category: "subagent",
          action: `subagent:${input.mode}`,
          status: "ok",
          summary: `Sub-agent (${input.mode}) finished in ${out.stepsUsed} step(s), modified ${out.modifiedFiles.length} file(s)`,
          details: { toolsUsed: out.toolsUsed, modifiedFiles: out.modifiedFiles, usage },
        });
        return out;
      }

      // gyra_native_api XML <gyra_call> bounded subagent loop
      const nativePrompt =
        `${subSystem}\n\n` +
        `Invoke allowed tools [${Object.keys(scopedTools).join(", ")}] ONLY via <gyra_call>{"tool":"NAME","args":{...}}</gyra_call>, wait for <gyra_observation>, then return your concise summary without <gyra_call> tags.`;
      const loopMsgs: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
        { role: "system", content: nativePrompt },
        { role: "user", content: sanitizedTask },
      ];
      let finalSummary = "";
      let stepsUsed = 0;
      let nativePromptToks = 0;
      let nativeCompToks = 0;
      let anyReported = false;
      for (let step = 0; step < 8; step++) {
        stepsUsed += 1;
        const turn = await streamGyraNativeChatCompletion({
          apiUrl: candidate.apiUrl,
          apiKey: candidate.apiKey,
          model: candidate.upstreamModelId,
          messages: loopMsgs,
          callbacks: { abortSignal: input.abortSignal },
        });
        if (turn.usage) {
          anyReported = true;
          nativePromptToks += turn.usage.promptTokens;
          nativeCompToks += turn.usage.completionTokens;
        } else {
          nativePromptToks += Math.ceil(loopMsgs.reduce((s, m) => s + m.content.length, 0) / 3.8);
          nativeCompToks += Math.ceil((turn.fullContent.length + turn.fullReasoning.length) / 3.8);
        }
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

      const nativeUsage: SubagentUsageReport = {
        model: candidate.upstreamModelId,
        provider: candidate.providerId,
        promptTokens: nativePromptToks,
        completionTokens: nativeCompToks,
        source: anyReported ? "reported" : "estimated",
      };
      const nativeOut: SpawnSubagentResult = {
        ok: true,
        mode: input.mode,
        project: slug,
        stepsUsed,
        toolsUsed: Array.from(new Set(toolsUsed)),
        modifiedFiles: Array.from(modifiedFiles),
        diagnosticsPassed,
        summary: redactSecretsInText((finalSummary || "Subagent completed task.").slice(0, 4000)),
        usage: nativeUsage,
      };
      appendAuditEvent({
        taskId: input.taskId,
        conversationId: input.conversationId,
        projectSlug: slug,
        category: "subagent",
        action: `subagent:${input.mode}`,
        status: "ok",
        summary: `Sub-agent (${input.mode}) finished in ${nativeOut.stepsUsed} step(s), modified ${nativeOut.modifiedFiles.length} file(s)`,
        details: { toolsUsed: nativeOut.toolsUsed, modifiedFiles: nativeOut.modifiedFiles, usage: nativeUsage },
      });
      return nativeOut;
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

export interface ParallelSubagentTaskSpec {
  id?: string;
  task: string;
  mode: SubagentMode;
  targetFiles?: string[];
  allowedTools?: string[];
}

export interface ParallelSubagentRunResult {
  ok: boolean;
  project: string;
  results: Array<{ id: string; result: SpawnSubagentResult }>;
  allModifiedFiles: string[];
  writeScopeConflicts: string[];
  postVerification: { ran: boolean; passed: boolean; errorCount: number; summary: string };
}

const WRITE_CAPABLE_MODES = new Set<SubagentMode>(["implement", "frontend", "backend", "debugger", "test"]);

/**
 * Executes up to 3 specialist sub-agents in parallel with disjoint write-scope conflict
 * detection and automatic post-merge workspace diagnostics verification.
 */
export async function runParallelSubagents(params: {
  slug: string;
  tasks: ParallelSubagentTaskSpec[];
  modelRoute: ResolvedModelRoute;
  fallbackRoutes?: ResolvedModelRoute[];
  abortSignal?: AbortSignal;
  taskId?: string;
  conversationId?: string;
  maxConcurrency?: number;
}): Promise<ParallelSubagentRunResult> {
  const slug = sanitizeProjectSlug(params.slug);
  const cappedTasks = params.tasks.slice(0, 6);
  const maxConc = Math.max(1, Math.min(3, params.maxConcurrency ?? 3));

  // Detect overlapping write targets before spawning mutating sub-agents concurrently
  const writeScopeConflicts: string[] = [];
  const claimedWriteFiles = new Map<string, string>();
  const normalizedTasks = cappedTasks.map((t, idx) => ({
    ...t,
    id: t.id?.trim() || `sub-${idx + 1}-${t.mode}`,
  }));

  for (const t of normalizedTasks) {
    if (!WRITE_CAPABLE_MODES.has(t.mode)) continue;
    const files = (t.targetFiles ?? []).map((f) => f.replace(/^\/+/, "").trim()).filter(Boolean);
    for (const f of files) {
      const owner = claimedWriteFiles.get(f);
      if (owner && owner !== t.id) {
        writeScopeConflicts.push(`File "${f}" claimed by both ${owner} and ${t.id}`);
      } else {
        claimedWriteFiles.set(f, t.id);
      }
    }
  }

  // If write-scope conflicts exist OR multiple mutating subagents omit targetFiles, serialize mutating ones safely
  const mutatingWithoutScope = normalizedTasks.filter(
    (t) => WRITE_CAPABLE_MODES.has(t.mode) && (!t.targetFiles || t.targetFiles.length === 0),
  );
  const effectiveConcurrency =
    writeScopeConflicts.length > 0 || mutatingWithoutScope.length > 1 ? 1 : maxConc;

  const results: Array<{ id: string; result: SpawnSubagentResult }> = [];
  let cursor = 0;

  const worker = async () => {
    while (cursor < normalizedTasks.length) {
      const idx = cursor;
      cursor += 1;
      const spec = normalizedTasks[idx];
      try {
        const res = await runIsolatedSubagent({
          slug,
          task: spec.task,
          mode: spec.mode,
          targetFiles: spec.targetFiles,
          allowedTools: spec.allowedTools,
          modelRoute: params.modelRoute,
          fallbackRoutes: params.fallbackRoutes,
          abortSignal: params.abortSignal,
          taskId: params.taskId,
          conversationId: params.conversationId,
        });
        results[idx] = { id: spec.id, result: res };
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Subagent failed";
        results[idx] = {
          id: spec.id,
          result: {
            ok: false,
            mode: spec.mode,
            project: slug,
            stepsUsed: 0,
            toolsUsed: [],
            modifiedFiles: [],
            diagnosticsPassed: null,
            summary: `Subagent "${spec.id}" failed: ${msg}`,
          },
        };
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(effectiveConcurrency, normalizedTasks.length) }, () => worker()),
  );

  const allModifiedFiles = Array.from(
    new Set(results.flatMap((r) => r.result.modifiedFiles ?? [])),
  );

  let postVerification = {
    ran: false,
    passed: true,
    errorCount: 0,
    summary: "No files modified by sub-agents.",
  };

  if (allModifiedFiles.length > 0) {
    const diag = await runWorkspaceDiagnostics(slug);
    postVerification = {
      ran: true,
      passed: diag.passed,
      errorCount: diag.errorCount,
      summary: diag.passed
        ? `Post-subagent diagnostics passed (0 errors across ${allModifiedFiles.length} modified file(s)).`
        : `${diag.errorCount} diagnostic error(s) after sub-agent edits: ${diag.diagnostics
            .slice(0, 6)
            .map((d) => `${d.file}:${d.line} ${d.message}`)
            .join("; ")}`,
    };
  }

  return {
    ok: results.every((r) => r.result.ok) && postVerification.passed,
    project: slug,
    results,
    allModifiedFiles,
    writeScopeConflicts,
    postVerification,
  };
}
