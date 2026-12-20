import { generateText } from "ai";
import crypto from "node:crypto";
import type { AgentSmartSuggestion } from "@/app/design-lab/data/prototypeEngine";
import {
  resolveCodingModelRoutes,
  streamGyraNativeChatCompletion,
  validateAndFilterGrantedRoutes,
} from "./modelRouter";
import { readProjectMemoryOnDisk } from "./projectMemory";
import { readWorkspaceFilesOnDisk, sanitizeProjectSlug } from "./vpsFs";
import { inspectWorkspaceProject } from "./workspaceIntel";

export interface GenerateCodebaseSuggestionsInput {
  req: Request;
  projectSlug: string;
  conversationId?: string;
  runId?: string;
  modelId?: string;
  lastPrompt?: string;
  lastSummary?: string;
  filesTouched?: string[];
  forceRefresh?: boolean;
}

export interface GenerateCodebaseSuggestionsResult {
  suggestions: AgentSmartSuggestion[];
  source: "ai" | "workspace_analysis";
  modelLabel?: string;
  analyzedFiles: number;
  cached?: boolean;
}

const SUGGESTION_CACHE_TTL_MS = 3 * 60_000;
const suggestionCache = new Map<
  string,
  { expiresAt: number; result: GenerateCodebaseSuggestionsResult }
>();

const VALID_KINDS = new Set<AgentSmartSuggestion["kind"]>([
  "browser",
  "terminal",
  "security",
  "visual",
  "deploy",
  "plan",
  "qa",
]);

function computeWorkspaceSignature(
  files: Record<string, { content?: string; isBinary?: boolean; byteSize?: number }>,
): string {
  const hash = crypto.createHash("sha1");
  const keys = Object.keys(files).sort().slice(0, 60);
  for (const k of keys) {
    const f = files[k];
    hash.update(k);
    hash.update(":");
    hash.update(String(f?.byteSize ?? f?.content?.length ?? 0));
    if (f?.content && !f.isBinary) {
      hash.update(f.content.slice(0, 120));
    }
    hash.update("|");
  }
  return hash.digest("hex").slice(0, 14);
}

function selectKeyCodebaseExcerpts(
  files: Record<string, { path: string; content: string; isBinary?: boolean }>,
  filesTouched: string[] = [],
): Array<{ path: string; snippet: string }> {
  const paths = Object.keys(files).filter((p) => {
    const f = files[p];
    if (!f || f.isBinary) return false;
    if (/(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|\.DS_Store)$/i.test(p)) return false;
    if (/\.(png|jpg|jpeg|webp|gif|mp4|webm|mov|woff2?|ttf|ico|pdf|zip|sqlite|db)$/i.test(p)) {
      return false;
    }
    return true;
  });

  const touchedSet = new Set(
    filesTouched.map((p) => p.replace(/^\/+/, "").replace(/^workspace\/[^/]+\//, "")),
  );

  const scorePath = (p: string): number => {
    let score = 0;
    if (touchedSet.has(p)) score += 100;
    if (/^package\.json$/i.test(p)) score += 80;
    if (/(^|\/)(index\.html|app\.(js|ts|tsx|py)|server\.(js|ts)|main\.(js|ts|tsx|py|go|rs)|bot\.(js|ts|py))$/i.test(p)) {
      score += 65;
    }
    if (/(^|\/)(page|layout|route)\.(tsx?|jsx?)$/i.test(p)) score += 55;
    if (/\.css$/i.test(p)) score += 35;
    if (/^readme\.md$/i.test(p)) score += 25;
    if (/test|spec/i.test(p)) score += 20;
    return score;
  };

  const ranked = [...paths].sort((a, b) => scorePath(b) - scorePath(a) || a.localeCompare(b));
  const selected = ranked.slice(0, 5);
  const out: Array<{ path: string; snippet: string }> = [];
  let totalBudget = 3_400;

  for (const p of selected) {
    if (totalBudget <= 200) break;
    const raw = (files[p]?.content || "").trim();
    if (!raw) continue;
    const take = Math.min(720, totalBudget);
    out.push({
      path: p,
      snippet: raw.length > take ? `${raw.slice(0, take)}\n/* ...truncated */` : raw,
    });
    totalBudget -= Math.min(raw.length, take);
  }
  return out;
}

function parseAiSuggestionsJson(raw: string): AgentSmartSuggestion[] {
  let text = raw.trim();
  // Strip markdown code fences if present
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  if (fence && fence[1]) {
    text = fence[1].trim();
  }
  // Extract first JSON object or array
  const arrStart = text.indexOf("[");
  const objStart = text.indexOf("{");
  let candidate = text;
  if (objStart !== -1 && (arrStart === -1 || objStart < arrStart)) {
    const end = text.lastIndexOf("}");
    if (end > objStart) candidate = text.slice(objStart, end + 1);
  } else if (arrStart !== -1) {
    const end = text.lastIndexOf("]");
    if (end > arrStart) candidate = text.slice(arrStart, end + 1);
  }

  const parsed = JSON.parse(candidate) as unknown;
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === "object" && Array.isArray((parsed as { suggestions?: unknown }).suggestions)
      ? (parsed as { suggestions: unknown[] }).suggestions
      : [];

  const out: AgentSmartSuggestion[] = [];
  const seenLabels = new Set<string>();
  for (let i = 0; i < list.length && out.length < 4; i += 1) {
    const item = list[i] as Record<string, unknown> | null;
    if (!item || typeof item !== "object") continue;
    const label = String(item.label ?? item.title ?? "").replace(/\s+/g, " ").trim();
    const prompt = String(item.prompt ?? "").replace(/\s+/g, " ").trim();
    const rationale =
      typeof item.rationale === "string" && item.rationale.trim()
        ? item.rationale.replace(/\s+/g, " ").trim().slice(0, 140)
        : undefined;
    const rawKind = String(item.kind ?? "visual").toLowerCase().trim() as AgentSmartSuggestion["kind"];
    const kind: AgentSmartSuggestion["kind"] = VALID_KINDS.has(rawKind) ? rawKind : "visual";

    if (!label || label.length < 4 || !prompt || prompt.length < 10) continue;
    const normKey = label.toLowerCase();
    if (seenLabels.has(normKey)) continue;
    seenLabels.add(normKey);

    out.push({
      id: `ai-sug-${i + 1}-${crypto.createHash("sha1").update(normKey).digest("hex").slice(0, 6)}`,
      label: label.slice(0, 56),
      prompt: prompt.slice(0, 420),
      kind,
      rationale,
      source: "ai",
    });
  }
  return out;
}

/**
 * Deterministic codebase-grounded fallback used ONLY if no AI key is configured
 * or the upstream model is temporarily rate-limited. References actual workspace files.
 */
export function buildCodebaseGroundedFallbackSuggestions(
  projectSlug: string,
  files: Record<string, { path: string; content: string; isBinary?: boolean }>,
  intel: Awaited<ReturnType<typeof inspectWorkspaceProject>>,
): AgentSmartSuggestion[] {
  const paths = Object.keys(files).sort();
  const hasHtml = paths.find((p) => /\.html?$/i.test(p));
  const hasCss = paths.find((p) => /\.css$/i.test(p));
  const hasJsApp = paths.find((p) => /(^|\/)(app|main|index|client)\.(js|ts|tsx|jsx)$/i.test(p));
  const hasServer = paths.find((p) => /(^|\/)(server|api|bot|main)\.(js|ts|py|go)$/i.test(p));
  const hasTests = paths.some((p) => /test|spec/i.test(p));
  const hasReadme = paths.some((p) => /^readme\.md$/i.test(p));

  const out: AgentSmartSuggestion[] = [];

  if (hasHtml && hasJsApp) {
    out.push({
      id: "ws-sug-ui-polish",
      label: `Refine interactions in ${hasJsApp.split("/").pop()}`,
      prompt: `Inspect ${hasHtml} and ${hasJsApp} in ${projectSlug}, identify UX or state-handling gaps, and add smoother interactive controls and keyboard navigation.`,
      kind: "visual",
      rationale: `Grounded in ${hasHtml} and ${hasJsApp}`,
      source: "workspace_analysis",
    });
  } else if (hasServer) {
    out.push({
      id: "ws-sug-api-harden",
      label: `Harden validation in ${hasServer.split("/").pop()}`,
      prompt: `Inspect ${hasServer} in ${projectSlug} and add strict input validation, structured JSON error responses, and clean health/status reporting.`,
      kind: "security",
      rationale: `Grounded in ${hasServer}`,
      source: "workspace_analysis",
    });
  }

  if (hasCss || hasHtml) {
    out.push({
      id: "ws-sug-responsive",
      label: `Audit mobile layout (${(hasCss || hasHtml || "").split("/").pop()})`,
      prompt: `Inspect ${hasCss || hasHtml} in ${projectSlug}, start the live preview, and verify responsive layout and zero console errors at 390px mobile and 1440px desktop.`,
      kind: "browser",
      rationale: `Verify live rendering of ${hasCss || hasHtml}`,
      source: "workspace_analysis",
    });
  }

  if (!hasTests) {
    out.push({
      id: "ws-sug-tests",
      label: `Add smoke tests for ${projectSlug}`,
      prompt: `Create an automated test suite covering the core routes and logic in ${projectSlug} and run the tests to verify everything passes.`,
      kind: "terminal",
      rationale: "No test files detected in this workspace yet",
      source: "workspace_analysis",
    });
  } else if (intel.scripts.test) {
    out.push({
      id: "ws-sug-run-tests",
      label: "Run test suite & fix gaps",
      prompt: `Run the workspace tests (${intel.scripts.test}) in ${projectSlug}, inspect coverage gaps, and add edge-case assertions.`,
      kind: "terminal",
      rationale: `Test script detected: ${intel.scripts.test}`,
      source: "workspace_analysis",
    });
  }

  if (!hasReadme || out.length < 3) {
    out.push({
      id: "ws-sug-deploy",
      label: `Check production readiness (${intel.framework})`,
      prompt: `Audit ${projectSlug} (${intel.framework}) for missing env documentation, error states, and deployment readiness, then summarize exact next steps.`,
      kind: "deploy",
      rationale: `Stack detected: ${intel.framework}`,
      source: "workspace_analysis",
    });
  }

  return out.slice(0, 4);
}

/**
 * Generates Google AI Studio-style post-work suggestions grounded in the real workspace
 * codebase, recent edits, and conversation digest using the active AI model.
 */
export async function generateAiCodebaseSuggestions(
  input: GenerateCodebaseSuggestionsInput,
): Promise<GenerateCodebaseSuggestionsResult> {
  const slug = sanitizeProjectSlug(input.projectSlug);
  const files = readWorkspaceFilesOnDisk(slug, 60);
  const filePaths = Object.keys(files).sort();
  const intel = await inspectWorkspaceProject(slug);
  const signature = computeWorkspaceSignature(files);
  const cacheKey = `${slug}:${input.runId || "latest"}:${signature}`;

  if (!input.forceRefresh) {
    const cached = suggestionCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { ...cached.result, cached: true };
    }
  }

  if (filePaths.length === 0) {
    const emptyResult: GenerateCodebaseSuggestionsResult = {
      suggestions: [
        {
          id: "empty-qa",
          label: "Guide me with Q&A",
          prompt: "Ask me 2-3 quick clarifying questions so we can architect and build my project cleanly.",
          kind: "qa",
          action: "trigger_qa",
          rationale: "Workspace has no files yet",
          source: "workspace_analysis",
        },
        {
          id: "empty-scaffold",
          label: "Scaffold a full-stack app",
          prompt: "Create a modern full-stack web app in this workspace with clean styling, an API backend, and a live preview.",
          kind: "visual",
          rationale: "Start fresh in this isolated workspace",
          source: "workspace_analysis",
        },
      ],
      source: "workspace_analysis",
      analyzedFiles: 0,
    };
    return emptyResult;
  }

  const excerpts = selectKeyCodebaseExcerpts(files, input.filesTouched);
  const memory = readProjectMemoryOnDisk(slug);

  const codebaseContext = [
    `PROJECT: /workspace/${slug}`,
    `FRAMEWORK / STACK: ${intel.frameworkLabel || intel.framework} (${intel.primaryLanguage}, pm: ${intel.packageManager}, deps: ${intel.dependencies.slice(0, 14).join(", ") || "none"})`,
    `SCRIPTS: ${Object.entries(intel.scripts).map(([k, v]) => `${k}="${v}"`).join(", ") || "(none)"}`,
    `FILES (${filePaths.length}): ${filePaths.slice(0, 45).join(", ")}`,
    input.lastPrompt ? `LATEST USER REQUEST: ${input.lastPrompt.slice(0, 320)}` : "",
    input.lastSummary ? `LATEST COMPLETED WORK: ${input.lastSummary.slice(0, 520)}` : "",
    input.filesTouched && input.filesTouched.length > 0
      ? `RECENTLY TOUCHED FILES: ${input.filesTouched.slice(0, 12).join(", ")}`
      : "",
    memory?.exists && memory.content
      ? `PROJECT MEMORY (GYRA.md):\n${memory.content.slice(0, 600)}`
      : "",
    `KEY FILE EXCERPTS:\n${excerpts
      .map((ex) => `--- ${ex.path} ---\n${ex.snippet}`)
      .join("\n\n")}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const systemPrompt = [
    "You are Vinsin's codebase-aware next-step suggestion engine (modeled after Google AI Studio after-work suggestions).",
    "Analyze the real files, architecture, and latest completed work in the project below, and suggest 3 to 4 concrete, high-value next improvements or features the user would genuinely want to build next.",
    "STRICT RULES:",
    "- Every suggestion MUST be grounded in the actual files, components, UI, or backend code you read.",
    "- Do NOT suggest things already built in the files, and do NOT output generic fluff like 'Improve UI' or 'Enhance performance'.",
    "- `label`: 4 to 7 crisp, direct words (e.g., 'Add dark/light switcher in styles.css', 'Add SQLite persistence to server.js'). No buzzwords.",
    "- `prompt`: 1-2 specific sentences referencing the exact file(s) and concrete behavior so Vinsin can execute it immediately when clicked.",
    "- `kind`: one of 'visual' | 'browser' | 'terminal' | 'security' | 'deploy' | 'plan' | 'qa'.",
    "- `rationale`: 1 short concrete note explaining why this helps this codebase.",
    "Return ONLY valid raw JSON matching: {\"suggestions\":[{\"label\":\"...\",\"prompt\":\"...\",\"kind\":\"visual\",\"rationale\":\"...\"}]}",
  ].join("\n");

  try {
    const rawRoutes = resolveCodingModelRoutes(input.req, input.modelId);
    const routes = await validateAndFilterGrantedRoutes(rawRoutes);

    for (const activeRoute of routes.slice(0, 2)) {
      try {
        let rawText = "";
        if (activeRoute.driver === "ai_sdk_openai_compat" && activeRoute.aiSdkModel) {
          const res = await generateText({
            model: activeRoute.aiSdkModel,
            system: systemPrompt,
            prompt: codebaseContext,
            maxTokens: 2_400,
            temperature: 0.35,
            abortSignal: AbortSignal.timeout(22_000),
          });
          rawText = res.text || "";
        } else {
          const res = await streamGyraNativeChatCompletion({
            apiUrl: activeRoute.apiUrl,
            apiKey: activeRoute.apiKey,
            model: activeRoute.upstreamModelId,
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: codebaseContext },
            ],
            callbacks: {
              onContentDelta: () => {},
            },
          });
          rawText = res.fullContent || "";
        }

        const aiSuggestions = parseAiSuggestionsJson(rawText);
        if (aiSuggestions.length >= 2) {
          const result: GenerateCodebaseSuggestionsResult = {
            suggestions: aiSuggestions,
            source: "ai",
            modelLabel: activeRoute.publicModelLabel,
            analyzedFiles: filePaths.length,
          };
          suggestionCache.set(cacheKey, {
            expiresAt: Date.now() + SUGGESTION_CACHE_TTL_MS,
            result,
          });
          return result;
        }
      } catch {
        // Try next granted model route cleanly
      }
    }
  } catch {
    // Gracefully fall back to deterministic codebase-grounded analysis if all models are unavailable
  }

  const fallbackResult: GenerateCodebaseSuggestionsResult = {
    suggestions: buildCodebaseGroundedFallbackSuggestions(slug, files, intel),
    source: "workspace_analysis",
    analyzedFiles: filePaths.length,
  };
  suggestionCache.set(cacheKey, {
    expiresAt: Date.now() + 45_000,
    result: fallbackResult,
  });
  return fallbackResult;
}
