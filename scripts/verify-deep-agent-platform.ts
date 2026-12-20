import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { VerificationLoopController } from "../app/lib/coding/verificationLoop";
import { TaskUsageBudgetTracker, estimateUsdForTokens, parseBudgetHeaderOrBody } from "../app/lib/coding/usageBudget";
import { loadRepositoryInstructions } from "../app/lib/coding/repoInstructions";
import { getWorkspaceRepoIndex, invalidateIndexedFile, selectRelevantContextFiles } from "../app/lib/coding/repoIndex";
import { scanTextForSecrets, scanWorkspaceFilesForSecrets, redactSecretsInText, isProtectedSecretFilePath } from "../app/lib/coding/secretScanner";
import { createTurnCheckpoint, previewCheckpointDiff, recordCheckpointTouchedFile, restoreCheckpointSafe } from "../app/lib/coding/checkpointEngine";
import { dispatchSlashCommand, listAvailableSlashCommands } from "../app/lib/coding/commandDispatcher";
import { runWorkspaceHooks } from "../app/lib/coding/hooksEngine";
import { appendAuditEvent, queryAuditEvents, upsertTaskUsageRecord, listTaskUsageRecords } from "../app/lib/coding/runtimeDb";
import { resolveGitHubToken, saveEncryptedGitHubToken, readEncryptedGitHubToken, clearEncryptedGitHubToken } from "../app/lib/coding/devPack";
import { createVpsProjectOnDisk, deleteWorkspaceFileOnDisk, resolveProjectRoot, writeWorkspaceFileOnDisk } from "../app/lib/coding/vpsFs";
import { runWorkspaceTests } from "../app/lib/coding/workspaceIntel";

async function main() {
  const slug = `verify-deep-agent-${Date.now()}`;
  createVpsProjectOnDisk(slug, "blank");
  const root = resolveProjectRoot(slug);

  try {
    // 1. VerificationLoopController: non-repetition guard + completion gate + bounded repair cycles
    const vl = new VerificationLoopController({ maxRepairCycles: 3 });
    assert.equal(vl.checkBeforeTool("run_command", { command: "npm test" }).blocked, false);
    vl.recordToolOutcome("run_command", { command: "npm test" }, false, "Exit 1: syntax error");
    vl.recordToolOutcome("run_command", { command: "npm test" }, false, "Exit 1: syntax error");
    assert.equal(vl.checkBeforeTool("run_command", { command: "npm test" }).blocked, true, "Should block identical 3rd failing attempt without edit");
    vl.recordCodeMutation("src/app.ts");
    assert.equal(vl.checkBeforeTool("run_command", { command: "npm test" }).blocked, false, "Code edit should unlock retry");
    assert.equal(vl.needsCompletionGate(), true, "Dirty code file with unrun diagnostics must trigger completion gate");
    vl.recordDiagnosticsResult(1, "src/app.ts:3 error");
    assert.equal(vl.canAttemptRepair(), true);
    const prompt1 = vl.consumeRepairCycle("TS2304");
    assert.match(prompt1, /Repair Cycle 1\/3/);
    vl.recordDiagnosticsResult(0, "clean");
    vl.recordTestResult({ passed: false, skipped: true, summary: "no runner" });
    assert.equal(vl.needsCompletionGate(), false, "Clean diagnostics + skipped tests should pass completion gate");
    console.log("PASS [1] VerificationLoopController (non-repetition, completion gate, bounded repair)");

    // 2. TaskUsageBudgetTracker: reported vs estimated, USD math, child merging, hard stops
    const tracker = new TaskUsageBudgetTracker(parseBudgetHeaderOrBody({ maxTokens: 1000, maxCostUsd: 0.5, maxSteps: 10 }));
    tracker.recordModelStep({ model: "claude-3-7-sonnet", provider: "anthropic", promptTokens: 400, completionTokens: 200 });
    assert.equal(tracker.snapshot().source, "reported");
    assert.equal(tracker.snapshot().totalTokens, 600);
    assert.equal(tracker.checkBudget().exceeded, false);
    assert.equal(estimateUsdForTokens("gpt-6-luna:free", "gyra-ai", 100_000, 50_000), 0);
    tracker.mergeChildUsage({ model: "gpt-4o", provider: "openai", promptTokens: 350, completionTokens: 150, source: "reported", toolCalls: 2 });
    assert.equal(tracker.snapshot().totalTokens, 1100);
    assert.equal(tracker.checkBudget().exceeded, true, "Should enforce hard maxTokens limit");
    console.log("PASS [2] TaskUsageBudgetTracker (real usage, child merge, hard budget stop)");

    // 3. Repository Instructions: merges root GYRA.md + AGENTS.md + nested apps/api/AGENTS.md
    writeWorkspaceFileOnDisk(slug, "GYRA.md", "# GYRA rules\nAlways run tsc.");
    writeWorkspaceFileOnDisk(slug, "AGENTS.md", "# Root AGENTS\nKeep components modular.");
    writeWorkspaceFileOnDisk(slug, "apps/api/AGENTS.md", "# API AGENTS\nValidate all request payloads.");
    const inst = loadRepositoryInstructions(slug, { targetFiles: ["apps/api/server.ts"] });
    assert.equal(inst.files.length, 3, "Must merge GYRA.md, root AGENTS.md, and nested apps/api/AGENTS.md without breaking on first");
    assert.match(inst.mergedPromptBlock, /Validate all request payloads/);
    console.log("PASS [3] Hierarchical AGENTS.md + GYRA.md merging");

    // 4. Incremental Repo Index + Dependency Graph + Relevant File Retrieval
    writeWorkspaceFileOnDisk(slug, "src/auth.ts", "export function verifyJwtToken(token: string) { return token.length > 0; }\n");
    writeWorkspaceFileOnDisk(slug, "src/server.ts", "import { verifyJwtToken } from './auth';\nexport function handleLogin(t: string) { return verifyJwtToken(t); }\n");
    const idx = getWorkspaceRepoIndex(slug);
    assert.ok(idx.files["src/auth.ts"], "auth.ts should be indexed");
    assert.ok(idx.files["src/auth.ts"].importers.includes("src/server.ts"), "Importers dependency graph should link server.ts -> auth.ts");
    const relevant = selectRelevantContextFiles(slug, "fix verifyJwtToken login auth", { maxFiles: 4 });
    assert.ok(relevant.some((r) => r.path === "src/auth.ts"), "Relevant file selector should rank src/auth.ts");
    invalidateIndexedFile(slug, "src/auth.ts");
    console.log("PASS [4] Persistent mtime Repo Index + Dependency Graph");

    // 5. Secret Scanner + Protected .env Guard + Redaction
    const fakeKey = "sk-proj-" + "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789";
    const scanHit = scanTextForSecrets(`const apiKey = "${fakeKey}";`, "src/config.ts");
    assert.equal(scanHit.clean, false, "Must detect hardcoded OpenAI key");
    assert.equal(scanTextForSecrets('const apiKey = process.env.OPENAI_API_KEY;', "src/config.ts").clean, true);
    assert.equal(scanTextForSecrets('const apiKey = "sk-proj-your_example_placeholder_key_12345";', "src/config.ts").clean, true);
    assert.match(redactSecretsInText(`Leak: ${fakeKey}`), /\[REDACTED_OPENAI_KEY\]/);
    assert.equal(isProtectedSecretFilePath(".env.local"), true);
    assert.equal(isProtectedSecretFilePath(".env.example"), false);
    const wsScan = scanWorkspaceFilesForSecrets({ "src/bad.ts": { content: `const k = "${fakeKey}";` } });
    assert.equal(wsScan.clean, false);
    fs.writeFileSync(path.join(root, ".env"), "SECRET=123\n");
    assert.throws(() => deleteWorkspaceFileOnDisk(slug, ".env"), /blocked/i);
    console.log("PASS [5] Proactive Secret Scanner, Redaction & .env Protection");

    // 6. Selective Safe Git Checkpoints (preserves unrelated user edits!)
    writeWorkspaceFileOnDisk(slug, "src/agent-file.ts", "export const v = 1;\n");
    writeWorkspaceFileOnDisk(slug, "src/user-file.ts", "export const u = 1;\n");
    const cp = await createTurnCheckpoint(slug, { taskId: "t-1", label: "Before agent edit" });
    writeWorkspaceFileOnDisk(slug, "src/agent-file.ts", "export const v = 2;\n");
    recordCheckpointTouchedFile(slug, cp.id, "src/agent-file.ts");
    // Simulate concurrent user edit to unrelated file
    writeWorkspaceFileOnDisk(slug, "src/user-file.ts", "export const u = 999;\n");
    const diffPrev = await previewCheckpointDiff(slug, cp.id);
    assert.equal(diffPrev.unrelatedUserEditCount, 1, "Must flag user-file.ts as unrelated user edit");
    const restoreRes = await restoreCheckpointSafe(slug, cp.id, { preserveUnrelatedUserEdits: true });
    assert.ok(restoreRes.restoredFiles.includes("src/agent-file.ts"));
    assert.ok(restoreRes.preservedUserFiles.includes("src/user-file.ts"));
    assert.equal(fs.readFileSync(path.join(root, "src/agent-file.ts"), "utf8"), "export const v = 1;\n");
    assert.equal(fs.readFileSync(path.join(root, "src/user-file.ts"), "utf8"), "export const u = 999;\n", "Must preserve unrelated user edit!");
    console.log("PASS [6] Selective Safe Git Checkpoints & User-Edit Preservation");

    // 7. Real Encrypted GitHub Token Vault + Unified Header Resolution
    const fakeGh = "ghp_TestTokenValue1234567890ABCDEF123456";
    saveEncryptedGitHubToken("test-user-stage6", fakeGh);
    assert.equal(readEncryptedGitHubToken("test-user-stage6"), fakeGh);
    const hdrReq = new Request("http://127.0.0.1/test", { headers: { "x-github-token": "ghp_HeaderOverride" } });
    assert.equal(resolveGitHubToken(hdrReq, "test-user-stage6").token, "ghp_HeaderOverride");
    const hdrReq2 = new Request("http://127.0.0.1/test", { headers: { "x-gyra-github-token": "ghp_GyraHeader" } });
    assert.equal(resolveGitHubToken(hdrReq2, "test-user-stage6").token, "ghp_GyraHeader");
    clearEncryptedGitHubToken("test-user-stage6");
    console.log("PASS [7] Encrypted GitHub Vault & Unified Header Resolution");

    // 8. Slash Commands (Built-in + Custom .gyra/commands/*.md) & Lifecycle Hooks (.gyra/hooks.json)
    writeWorkspaceFileOnDisk(slug, ".gyra/commands/release.md", "---\ndescription: Prepare release notes\n---\nDraft release notes for $ARGUMENTS");
    const allCmds = listAvailableSlashCommands(slug);
    assert.ok(allCmds.some((c) => c.trigger === "/review"));
    assert.ok(allCmds.some((c) => c.trigger === "/release" && c.source === "workspace"));
    const dispCustom = dispatchSlashCommand(slug, "/release v2.4.0");
    assert.equal(dispCustom.matched, true);
    assert.match(dispCustom.expandedPrompt, /Draft release notes for v2\.4\.0/);
    const dispReview = dispatchSlashCommand(slug, "/review src/auth.ts");
    assert.equal(dispReview.modeOverride, "review");

    writeWorkspaceFileOnDisk(
      slug,
      ".gyra/hooks.json",
      JSON.stringify({
        preToolUse: [{ matcher: "write_file", command: "echo HOOK_PRE_OK", blocking: true }],
      }),
    );
    const hookRes = await runWorkspaceHooks({
      slug,
      event: "preToolUse",
      toolName: "write_file",
      autonomy: "balanced",
      taskId: "t-hook",
    });
    assert.equal(hookRes.ran, 1);
    assert.equal(hookRes.blocked, false);
    assert.match(hookRes.outputs[0].output, /HOOK_PRE_OK/);
    console.log("PASS [8] Slash Command Dispatcher & Workspace Hooks Engine");

    // 9. Unified SQLite Audit Log, Real Usage Persistence & Honest Test Runner Status
    appendAuditEvent({
      taskId: "t-audit-verify",
      projectSlug: slug,
      category: "security",
      action: "unit_check",
      status: "ok",
      summary: "Verified unified SQLite audit table",
    });
    const auditRes = queryAuditEvents({ projectSlug: slug, category: "security" });
    assert.ok(auditRes.total >= 1);
    upsertTaskUsageRecord({
      taskId: "t-audit-verify",
      conversationId: "conv-verify",
      projectSlug: slug,
      promptTokens: 500,
      completionTokens: 250,
      totalTokens: 750,
      source: "reported",
      estimatedCostUsd: 0.0021,
      toolCalls: 3,
      stepsUsed: 2,
      budgetExhausted: false,
      budgetReason: null,
      byModel: [],
    });
    const usageList = listTaskUsageRecords({ projectSlug: slug });
    assert.equal(usageList[0]?.totalTokens, 750);

    const noRunnerTests = await runWorkspaceTests(slug);
    assert.equal(noRunnerTests.skipped, true, "Must honestly mark skipped=true when no test runner exists");
    console.log("PASS [9] Unified SQLite Audit Log, Usage Ledger & Honest Test Runner Status");

    console.log("\nALL 9 STAGE 1-5 INTEGRATION VERIFICATION SUITES PASSED!");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

void main().catch((err) => {
  console.error("VERIFICATION FAILED:", err);
  process.exit(1);
});
