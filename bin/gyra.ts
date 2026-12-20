#!/usr/bin/env node
/**
 * Vinsin Headless Agent CLI & CI Runner
 *
 * Runs the exact same `runDurableAgentExecution` engine that powers the Vinsin web workspace
 * in non-interactive headless / CI environments with configurable budgets, autonomy, and JSON output.
 *
 * Usage:
 *   node --experimental-strip-types --import ./scripts/ts-loader.mjs bin/gyra.ts \
 *     --project my-app --prompt "/test" --autonomy autonomous --max-usd 1.50 --json
 *
 * Exit codes:
 *   0 = completed cleanly
 *   1 = execution error or invalid usage
 *   2 = stopped at execution budget or waiting approval
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

// Load .env.local if present
const envPath = path.join(REPO_ROOT, ".env.local");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq > 0) {
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
      if (!process.env[k]) process.env[k] = v;
    }
  }
}

import type { ExecutionModeKind } from "../app/lib/coding/capabilityRegistry";
import { runDurableAgentExecution } from "../app/lib/coding/durableAgentRunner";
import { parseBudgetHeaderOrBody } from "../app/lib/coding/usageBudget";
import { createVpsProjectOnDisk, sanitizeProjectSlug } from "../app/lib/coding/vpsFs";

function parseArgs(argv: string[]): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith("--")) {
      out[key] = true;
    } else {
      out[key] = next;
      i += 1;
    }
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || args.h) {
    console.log(
      [
        "Vinsin Headless Coding Agent CLI",
        "",
        "Options:",
        "  --project <slug>       Workspace project slug (default: gyra-starter)",
        "  --prompt <text>        Task prompt or slash command (/test, /review, /audit, ...)",
        "  --mode <mode>          build | plan | review | debug (default: build)",
        "  --autonomy <level>     supervised | balanced | autonomous (default: autonomous)",
        "  --model <id>           Model ID override",
        "  --max-tokens <n>       Hard total token limit",
        "  --max-usd <n>          Hard estimated USD spend limit",
        "  --max-steps <n>        Hard agent step limit (default: 40)",
        "  --json                 Emit structured JSON summary on stdout",
      ].join("\n"),
    );
    process.exit(0);
  }

  const prompt = typeof args.prompt === "string" ? args.prompt.trim() : "";
  if (!prompt) {
    console.error("Error: --prompt is required. Run with --help for usage.");
    process.exit(1);
  }

  const slug = sanitizeProjectSlug(typeof args.project === "string" ? args.project : "gyra-starter");
  createVpsProjectOnDisk(slug, "blank");

  const modeRaw = typeof args.mode === "string" ? args.mode : "build";
  const mode: ExecutionModeKind =
    modeRaw === "plan" || modeRaw === "review" || modeRaw === "debug" ? modeRaw : "build";
  const autonomyRaw = typeof args.autonomy === "string" ? args.autonomy : "autonomous";
  const autonomy =
    autonomyRaw === "supervised" || autonomyRaw === "balanced" ? autonomyRaw : "autonomous";
  const jsonMode = Boolean(args.json);

  const budget = parseBudgetHeaderOrBody({
    maxTokens: args["max-tokens"],
    maxCostUsd: args["max-usd"],
    maxSteps: args["max-steps"] ?? 40,
  });

  const abortController = new AbortController();
  process.on("SIGINT", () => abortController.abort());
  process.on("SIGTERM", () => abortController.abort());

  let finalUsage: Record<string, unknown> | null = null;
  let finalVerification: Record<string, unknown> | null = null;
  let prose = "";
  const toolLog: Array<{ tool: string; ok?: boolean }> = [];

  const taskId = `cli-${Date.now()}`;
  const res = await runDurableAgentExecution({
    taskId,
    projectSlug: slug,
    conversationId: `cli-${slug}`,
    mode,
    autonomy,
    modelId: typeof args.model === "string" ? args.model : undefined,
    messages: [{ role: "user", content: prompt }],
    budget,
    taskSignal: abortController.signal,
    emitEvent: (ev) => {
      const t = String(ev.type ?? "");
      if (t === "TEXT_MESSAGE_CONTENT" && typeof ev.delta === "string") {
        prose += ev.delta;
        if (!jsonMode) process.stdout.write(ev.delta);
      } else if (t === "TOOL_CALL_START" && typeof ev.toolName === "string") {
        toolLog.push({ tool: ev.toolName });
        if (!jsonMode) process.stderr.write(`\n[tool] ${ev.toolName}\n`);
      } else if (t === "CUSTOM" && ev.name === "gyra:usage_update") {
        finalUsage = (ev.value as Record<string, unknown>) ?? null;
      } else if (t === "RUN_FINISHED") {
        if (ev.usage) finalUsage = ev.usage as Record<string, unknown>;
        if (ev.verification) finalVerification = ev.verification as Record<string, unknown>;
      }
    },
  });

  if (jsonMode) {
    console.log(
      JSON.stringify(
        {
          ok: res.status === "completed",
          status: res.status,
          project: res.activeProject,
          taskId,
          toolsCalled: toolLog.length,
          usage: finalUsage,
          verification: finalVerification,
          output: prose.trim(),
          error: res.errorMessage ?? null,
        },
        null,
        2,
      ),
    );
  } else {
    process.stdout.write("\n");
  }

  const usageObj = finalUsage as { budgetExhausted?: boolean } | null;
  const budgetExhausted = Boolean(usageObj?.budgetExhausted);
  if (budgetExhausted || res.status === "waiting_approval") {
    process.exit(2);
  }
  process.exit(res.status === "completed" ? 0 : 1);
}

void main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
