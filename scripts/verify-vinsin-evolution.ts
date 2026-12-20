import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { WorkspaceAuthContext } from "../app/lib/coding/authGuard";
import { discoverPlatformCapabilities } from "../app/lib/coding/capabilityRegistry";
import { createTurnCheckpoint, previewCheckpointDiff, restoreCheckpointSafe } from "../app/lib/coding/checkpointEngine";
import {
  cancelDurableTerminalJob,
  createOrGetDurableAgentTask,
  createOrGetDurableTerminalJob,
  findCompletedToolOp,
  listConversationTasks,
  listProjectTerminalJobs,
  recordDurableToolOpFinish,
  recordDurableToolOpStart,
} from "../app/lib/coding/runtimeDb";
import { VerificationLoopController } from "../app/lib/coding/verificationLoop";
import {
  duplicateVpsPath,
  provisionConversationSandbox,
  readWorkspaceFilesOnDisk,
  resolveProjectRoot,
  resolveVirtualWorkspacePathsInCommand,
  writeWorkspaceFileOnDisk,
} from "../app/lib/coding/vpsFs";
import { assertTaskAccess, assertWorkspaceAccess } from "../app/lib/coding/workspaceAccess";

async function run() {
  const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const userA = `test-user-alpha-${suffix}`;
  const userB = `test-user-beta-${suffix}`;
  const convA = `conv-iso-a-${suffix}`;
  const convB = `conv-iso-b-${suffix}`;

  const authA: WorkspaceAuthContext = {
    authenticated: true,
    actorId: `user:${userA}`,
    userId: userA,
    authMethod: "supabase",
    canMutate: true,
  };
  const authB: WorkspaceAuthContext = {
    authenticated: true,
    actorId: `user:${userB}`,
    userId: userB,
    authMethod: "supabase",
    canMutate: true,
  };

  const cleanupDirs: string[] = [];

  try {
    // ─── TEST A: Strict Conversation Isolation ─────────────────────────────
    const provA = provisionConversationSandbox({
      conversationId: convA,
      userId: userA,
      title: "Conversation A",
    });
    const provB = provisionConversationSandbox({
      conversationId: convB,
      userId: userA,
      title: "Conversation B",
    });
    cleanupDirs.push(resolveProjectRoot(provA.project.slug), resolveProjectRoot(provB.project.slug));

    assert.equal(provA.created, true, "Conv A should provision fresh sandbox");
    assert.equal(provB.created, true, "Conv B should provision fresh sandbox");
    assert.notEqual(provA.project.slug, provB.project.slug, "Conv A and B must have distinct sandbox slugs");

    writeWorkspaceFileOnDisk(provA.project.slug, "secret-a.txt", "TOP_SECRET_A_ONLY");
    const filesA = readWorkspaceFilesOnDisk(provA.project.slug);
    const filesB = readWorkspaceFilesOnDisk(provB.project.slug);
    assert.ok(filesA["secret-a.txt"], "Conv A should contain its created file");
    assert.equal(filesB["secret-a.txt"], undefined, "Conv B sandbox must be completely isolated from Conv A");

    // Cross-conversation access check MUST return 403
    const crossConvCheck = assertWorkspaceAccess(authA, {
      projectSlug: provA.project.slug,
      conversationId: convB,
      requireMutate: false,
    });
    assert.equal(crossConvCheck.ok, false, "Conv B must be blocked from accessing Conv A's sandbox");
    assert.equal(crossConvCheck.status, 403);

    // Virtual path command rewriting must NEVER resolve another sandbox's slug
    const rewrittenCmd = resolveVirtualWorkspacePathsInCommand(
      `cat /workspace/${provA.project.slug}/secret-a.txt`,
      provB.project.slug,
      resolveProjectRoot(provB.project.slug),
    );
    assert.equal(
      rewrittenCmd.includes(resolveProjectRoot(provA.project.slug)),
      false,
      "Shell path rewriter must NEVER resolve another conversation's sandbox directory",
    );

    // Terminal jobs scoped strictly per conversation
    const termA = createOrGetDurableTerminalJob({
      projectSlug: provA.project.slug,
      conversationId: convA,
      userId: userA,
      command: "echo hello-from-A",
    });
    const termB = createOrGetDurableTerminalJob({
      projectSlug: provB.project.slug,
      conversationId: convB,
      userId: userA,
      command: "echo hello-from-B",
    });
    const jobsA = listProjectTerminalJobs(provA.project.slug, 10, { conversationId: convA, userId: userA });
    const jobsB = listProjectTerminalJobs(provB.project.slug, 10, { conversationId: convB, userId: userA });
    assert.equal(jobsA.some((j) => j.id === termA.job.id), true);
    assert.equal(jobsA.some((j) => j.id === termB.job.id), false);
    assert.equal(jobsB.some((j) => j.id === termB.job.id), true);
    assert.equal(jobsB.some((j) => j.id === termA.job.id), false);
    cancelDurableTerminalJob(termA.job.id);
    cancelDurableTerminalJob(termB.job.id);
    console.log("PASS [Test A] Strict Conversation Isolation (Files, Access Boundary, Shell Rewrite, Terminal Scope)");

    // ─── TEST B: Persistence & Resume Without Duplicating Sandbox ──────────
    const resumedA = provisionConversationSandbox({
      conversationId: convA,
      userId: userA,
    });
    assert.equal(resumedA.created, false, "Reopening Conv A must resume existing sandbox, not create a new one");
    assert.equal(resumedA.project.slug, provA.project.slug);
    assert.equal(readWorkspaceFilesOnDisk(resumedA.project.slug)["secret-a.txt"]?.content, "TOP_SECRET_A_ONLY");
    console.log("PASS [Test B] Conversation Persistence & Sandbox Resume");

    // ─── TEST C: Concurrent Execution Isolation ────────────────────────────
    const makeStubRun = (id: string, prompt: string) => ({
      id,
      title: prompt,
      prompt,
      mode: "build" as const,
      modelLabel: "Vinsin Max",
      status: "running" as const,
      startedAt: new Date().toLocaleTimeString(),
      durationSec: 0,
      summary: "",
      thoughtTrace: { durationSec: 0, text: "" },
      exploredReads: [],
      steps: [],
      diffSuggestions: [],
      qaChecks: [],
      assistantResponse: "",
      deliverables: [],
    });

    const taskA = createOrGetDurableAgentTask({
      clientRequestId: `req-a-${suffix}`,
      userId: userA,
      conversationId: convA,
      projectSlug: provA.project.slug,
      prompt: "Build feature A",
      mode: "build",
      autonomy: "balanced",
      modelId: "gyra-max-4",
      modelLabel: "Vinsin Max",
      initialSnapshot: makeStubRun(`run-a-${suffix}`, "Build feature A"),
    });
    const taskB = createOrGetDurableAgentTask({
      clientRequestId: `req-b-${suffix}`,
      userId: userA,
      conversationId: convB,
      projectSlug: provB.project.slug,
      prompt: "Build feature B",
      mode: "build",
      autonomy: "balanced",
      modelId: "gyra-max-4",
      modelLabel: "Vinsin Max",
      initialSnapshot: makeStubRun(`run-b-${suffix}`, "Build feature B"),
    });
    const listA = listConversationTasks({ conversationId: convA, userId: userA });
    const listB = listConversationTasks({ conversationId: convB, userId: userA });
    assert.equal(listA.tasks.some((t) => t.id === taskA.task.id), true);
    assert.equal(listA.tasks.some((t) => t.id === taskB.task.id), false);
    assert.equal(listB.tasks.some((t) => t.id === taskB.task.id), true);
    assert.equal(listB.tasks.some((t) => t.id === taskA.task.id), false);
    console.log("PASS [Test C] Concurrent Task Isolation (Separate Task Streams & Ledgers)");

    // ─── TEST D & E: 5 Execution Modes & Verification/Self-Debug Loop ──────
    const dummyReq = new Request("http://127.0.0.1:3001/api/coding/live/agent");
    const askManifest = await discoverPlatformCapabilities(provA.project.slug, dummyReq, "ask");
    const planManifest = await discoverPlatformCapabilities(provA.project.slug, dummyReq, "plan");
    const reviewManifest = await discoverPlatformCapabilities(provA.project.slug, dummyReq, "review");
    const debugManifest = await discoverPlatformCapabilities(provA.project.slug, dummyReq, "debug");
    const agentManifest = await discoverPlatformCapabilities(provA.project.slug, dummyReq, "build");

    const isAllowed = (m: typeof askManifest, toolName: string, mode: "ask" | "plan" | "review" | "debug" | "build") => {
      const cap = m.capabilities.find((c) => c.name === toolName);
      return Boolean(cap && cap.availability !== "unavailable" && cap.allowedModes.includes(mode));
    };

    assert.equal(isAllowed(askManifest, "write_file", "ask"), false, "Ask mode must block write_file");
    assert.equal(isAllowed(askManifest, "run_command", "ask"), false, "Ask mode must block run_command");
    assert.equal(isAllowed(askManifest, "read_file", "ask"), true, "Ask mode must allow read_file");
    assert.equal(isAllowed(planManifest, "write_file", "plan"), false, "Plan mode must block write_file");
    assert.equal(isAllowed(planManifest, "query_database", "plan"), false, "Plan mode must block query_database");
    assert.equal(isAllowed(reviewManifest, "write_file", "review"), false, "Review mode must block write_file");
    assert.equal(isAllowed(reviewManifest, "query_database", "review"), false, "Review mode must block query_database");
    assert.equal(isAllowed(debugManifest, "write_file", "debug"), true, "Debug mode must allow write_file");
    assert.equal(isAllowed(agentManifest, "write_file", "build"), true, "Agent mode must allow write_file");

    const vLoop = new VerificationLoopController({ maxRepairCycles: 3 });
    vLoop.recordCodeMutation("src/app.ts");
    assert.equal(vLoop.needsCompletionGate(), true);
    vLoop.recordDiagnosticsResult(2, "2 TS errors");
    assert.equal(vLoop.snapshot().checks.typecheck.status, "failed");
    vLoop.recordDiagnosticsResult(0, "0 errors");
    vLoop.recordTestResult({ passed: true, summary: "4 passed" });
    assert.equal(vLoop.needsCompletionGate(), false);
    assert.equal(vLoop.snapshot().checks.typecheck.status, "passed");
    assert.equal(vLoop.snapshot().checks.tests.status, "passed");
    console.log("PASS [Tests D & E] 5 Real Execution Modes (Ask/Plan/Review/Debug/Agent) & Verification Loop");

    // ─── TEST F: Recovery & Tool-Level Idempotency ─────────────────────────
    const dedupTask = createOrGetDurableAgentTask({
      clientRequestId: `req-a-${suffix}`,
      userId: userA,
      conversationId: convA,
      projectSlug: provA.project.slug,
      prompt: "Build feature A",
      mode: "build",
      autonomy: "balanced",
      modelId: "gyra-max-4",
      modelLabel: "Vinsin Max",
      initialSnapshot: makeStubRun(`run-a-dup-${suffix}`, "Build feature A"),
    });
    assert.equal(dedupTask.deduplicated, true, "Duplicate clientRequestId must deduplicate");
    assert.equal(dedupTask.task.id, taskA.task.id);

    recordDurableToolOpStart({
      id: `op-1-${suffix}`,
      taskId: taskA.task.id,
      toolName: "run_command",
      projectSlug: provA.project.slug,
      args: { command: "npm run migrate" },
      idempotent: false,
    });
    recordDurableToolOpFinish({
      id: `op-1-${suffix}`,
      ok: true,
      resultSummary: "Migration applied cleanly",
    });
    const priorOp = findCompletedToolOp(taskA.task.id, "run_command", { command: "npm run migrate" });
    assert.ok(priorOp, "Tool-level idempotency lookup must detect already-completed non-idempotent ops");
    assert.equal(priorOp?.resultSummary, "Migration applied cleanly");
    console.log("PASS [Test F] Reconnect Deduplication & Tool-Level Idempotency Guard");

    // ─── TEST G: User Control (Duplicate, Edit, Diff, Checkpoint Safe Restore) ─
    writeWorkspaceFileOnDisk(provA.project.slug, "src/index.js", "export const v = 1;\n");
    const dup = duplicateVpsPath(provA.project.slug, "src/index.js");
    assert.equal(dup.destPath, "src/index-copy.js");
    assert.equal(readWorkspaceFilesOnDisk(provA.project.slug)["src/index-copy.js"]?.content, "export const v = 1;\n");

    const cp = await createTurnCheckpoint(provA.project.slug, {
      label: "Before risky edit",
      conversationId: convA,
      userId: userA,
    });
    writeWorkspaceFileOnDisk(provA.project.slug, "src/index.js", "export const v = 999;\n");
    const diff = await previewCheckpointDiff(provA.project.slug, cp.id);
    assert.ok(diff.files.some((f) => f.path === "src/index.js"));
    await restoreCheckpointSafe(provA.project.slug, cp.id, {
      selectedFiles: ["src/index.js"],
      preserveUnrelatedUserEdits: true,
      conversationId: convA,
      userId: userA,
    });
    assert.equal(readWorkspaceFilesOnDisk(provA.project.slug)["src/index.js"]?.content, "export const v = 1;\n");
    console.log("PASS [Test G] File Duplicate, Edit, Checkpoint Diff & Safe Selective Restore");

    // ─── TEST I: Multi-User Security Boundaries ────────────────────────────
    const userBReadsA = assertWorkspaceAccess(authB, {
      projectSlug: provA.project.slug,
      requireMutate: false,
    });
    assert.equal(userBReadsA.ok, false, "User B must NOT read User A's sandbox");
    assert.equal(userBReadsA.status, 403);

    const userBMutatesA = assertWorkspaceAccess(authB, {
      projectSlug: provA.project.slug,
      requireMutate: true,
    });
    assert.equal(userBMutatesA.ok, false, "User B must NOT mutate User A's sandbox");
    assert.equal(userBMutatesA.status, 403);

    const userBTaskA = assertTaskAccess(authB, taskA.task, false);
    assert.equal(userBTaskA.ok, false, "User B must NOT read User A's durable agent task");
    assert.equal(userBTaskA.status, 403);

    const shareAuthScopedToB: WorkspaceAuthContext = {
      authenticated: true,
      actorId: "share:test",
      authMethod: "share_token",
      canMutate: false,
      scopedProject: provB.project.slug,
    };
    const shareEscape = assertWorkspaceAccess(shareAuthScopedToB, {
      projectSlug: provA.project.slug,
      requireMutate: false,
    });
    assert.equal(shareEscape.ok, false, "Share token scoped to B must NOT access A");
    assert.equal(shareEscape.status, 403);

    const shareMutate = assertWorkspaceAccess(shareAuthScopedToB, {
      projectSlug: provB.project.slug,
      requireMutate: true,
    });
    assert.equal(shareMutate.ok, false, "Read-only share token must NOT mutate even its own project");
    assert.equal(shareMutate.status, 403);
    console.log("PASS [Test I] Multi-User & Share-Token Authorization Isolation");

    console.log("\nALL VINSIN PRODUCT EVOLUTION ACCEPTANCE SUITES (A, B, C, D, E, F, G, I) PASSED!");
  } finally {
    for (const dir of cleanupDirs) {
      try {
        if (dir && dir.includes("sbx-") && fs.existsSync(dir)) {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      } catch {
        // ignore cleanup errors
      }
    }
  }
}

run().catch((err) => {
  console.error("ACCEPTANCE TEST FAILED:", err);
  process.exit(1);
});
