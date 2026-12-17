#!/usr/bin/env node
/**
 * End-to-end verification for:
 * 1. Freeze-in-place on rate-limit / lag error + zero-clearing exact-spot Continue (`mergePreservedRunSnapshot`)
 * 2. Real AI codebase-aware post-work suggestions (`generateAiCodebaseSuggestions`) against an actual workspace
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const envPath = path.join(REPO_ROOT, ".env.local");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq > 0) {
      const k = t.slice(0, eq).trim();
      const v = t.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
      if (!process.env[k]) process.env[k] = v;
    }
  }
}

import {
  applyAgUiEventToRun,
  createPendingLiveAgentRun,
  mergePreservedRunSnapshot,
} from "../app/design-lab/data/liveWorkspaceAdapter";
import { generateAiCodebaseSuggestions } from "../app/lib/coding/codebaseSuggestions";
import { listVpsProjectsOnDisk } from "../app/lib/coding/vpsFs";

async function main() {
  // --- TEST 1: Freeze-in-place on rate limit + zero-clearing Continue ---
  let run = createPendingLiveAgentRun({
    id: "run-freeze-1",
    prompt: "Build the interactive vehicle configurator",
    mode: "build",
    modelLabel: "Gyra Max",
  });

  run = applyAgUiEventToRun(
    run,
    {
      type: "TOOL_CALL_START",
      seq: 1,
      toolCallId: "tc-write-1",
      toolName: "write_file",
      args: { path: "public/index.html" },
    },
    "bailey",
  );
  run = applyAgUiEventToRun(
    run,
    {
      type: "TOOL_CALL_RESULT",
      seq: 2,
      toolCallId: "tc-write-1",
      toolName: "write_file",
      result: { ok: true, path: "public/index.html", additions: 42, deletions: 0 },
    },
    "bailey",
  );
  run = applyAgUiEventToRun(
    run,
    {
      type: "TEXT_MESSAGE_CONTENT",
      seq: 3,
      delta: "Created public/index.html structure. Next I will wire public/app.js.",
    },
    "bailey",
  );

  // Mid-work rate-limit error arrives!
  run = applyAgUiEventToRun(
    run,
    {
      type: "RUN_ERROR",
      seq: 4,
      message: "Model rate limit reached. Everything built so far is saved right where Gyra stopped.",
    },
    "bailey",
  );

  assert.equal(run.status, "error");
  assert.equal((run.timelineItems ?? []).filter((i) => i.kind === "tool").length, 1);
  assert.equal((run.timelineItems ?? []).filter((i) => i.kind === "prose").length, 1);
  assert.equal((run.timelineItems ?? []).filter((i) => i.kind === "error").length, 1);

  // User clicks "Continue from here": freeze prior non-error items into preservedTimelinePrefix
  const frozenPrefix = (run.timelineItems ?? []).filter((i) => i.kind !== "error");
  const continuedLocal = {
    ...run,
    status: "running" as const,
    lastAckSeq: 0,
    errorMessage: undefined,
    preservedTimelinePrefix: frozenPrefix,
    preservedSummaryPrefix: run.summary,
    timelineItems: frozenPrefix,
  };

  // New backend task emits a fresh snapshot for the resumed step (only has tc-write-2!)
  let freshServerSnap = createPendingLiveAgentRun({
    id: "task-resumed-2",
    prompt: "Build the interactive vehicle configurator",
    mode: "build",
    modelLabel: "Gyra Max",
  });
  freshServerSnap = applyAgUiEventToRun(
    freshServerSnap,
    {
      type: "TOOL_CALL_START",
      seq: 1,
      toolCallId: "tc-write-2",
      toolName: "write_file",
      args: { path: "public/app.js" },
    },
    "bailey",
  );
  freshServerSnap = applyAgUiEventToRun(
    freshServerSnap,
    {
      type: "TOOL_CALL_RESULT",
      seq: 2,
      toolCallId: "tc-write-2",
      toolName: "write_file",
      result: { ok: true, path: "public/app.js", additions: 88, deletions: 0 },
    },
    "bailey",
  );
  freshServerSnap = applyAgUiEventToRun(
    freshServerSnap,
    { type: "TEXT_MESSAGE_CONTENT", seq: 3, delta: "Finished wiring public/app.js cleanly." },
    "bailey",
  );
  freshServerSnap = applyAgUiEventToRun(freshServerSnap, { type: "RUN_FINISHED", seq: 4 }, "bailey");

  const merged = mergePreservedRunSnapshot(continuedLocal, freshServerSnap, {
    taskId: "task-resumed-2",
    lastAckSeq: 4,
    connectionState: "live",
  });

  const mergedToolIds = (merged.timelineItems ?? [])
    .filter((it) => it.kind === "tool")
    .map((it) => it.id);
  assert.deepEqual(mergedToolIds, ["tc-write-1", "tc-write-2"], "Both pre-pause and post-continue tool items MUST be preserved!");
  assert.ok(merged.summary.includes("Created public/index.html"), "Prior prose must not be wiped!");
  assert.ok(merged.summary.includes("Finished wiring public/app.js"), "Continued prose must be appended!");
  assert.equal(merged.status, "completed");

  // --- TEST 2: Real AI Codebase-Aware Suggestions against real workspace on disk ---
  const projects = listVpsProjectsOnDisk();
  const targetSlug =
    projects.find((p) => p.slug === "bailey")?.slug ?? projects[0]?.slug ?? "gyra-starter";
  const req = new Request("http://127.0.0.1:3001/api/coding/live/suggestions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
  });
  const sugRes = await generateAiCodebaseSuggestions({
    req,
    projectSlug: targetSlug,
    lastPrompt: "Build the interactive site with responsive styling",
    lastSummary: "Updated HTML, CSS, and interactive JS controls and verified live preview.",
    forceRefresh: true,
  });

  assert.ok(sugRes.suggestions.length >= 2, `Expected >=2 suggestions, got ${sugRes.suggestions.length}`);
  for (const s of sugRes.suggestions) {
    assert.ok(s.label.length >= 4, `Invalid label: ${s.label}`);
    assert.ok(s.prompt.length >= 12, `Invalid prompt: ${s.prompt}`);
  }

  console.log(
    `PASS verify-freeze-continue-and-ai-suggestions project=${targetSlug} analyzedFiles=${sugRes.analyzedFiles} source=${sugRes.source} model=${sugRes.modelLabel || "fallback"} count=${sugRes.suggestions.length}`,
  );
  for (const s of sugRes.suggestions) {
    console.log(`  - [${s.kind}] ${s.label} (${s.rationale || ""})`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
