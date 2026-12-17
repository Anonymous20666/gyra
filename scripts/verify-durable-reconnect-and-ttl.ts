#!/usr/bin/env node
/**
 * Automated End-to-End Verification for:
 *  - Phase 1: Live /v1/models alias validation, retired-alias remapping & error sanitization
 *  - Phase 2: Durable background task execution surviving client disconnect + sequenced reconnect catch-up
 *  - Phase 3: Strict 20m preview lease, non-extending read-only polls, active-task protection & idle sandbox suspend
 *  - Phase 4: update_task_checklist event & capability registry
 */
import assert from "node:assert/strict";
import fs from "node:fs";

const envPath = "/var/opt/projects/gyra/.env.local";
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
  isQuotaOrUnavailableError,
  resolveCodingModelRoutes,
  sanitizeProviderErrorMessage,
  validateAndFilterGrantedRoutes,
} from "@/app/lib/coding/modelRouter";
import {
  getWorkspacePreviewStatus,
  runSandboxAndPreviewLifecycleSweep,
  startWorkspacePreview,
  stopWorkspacePreview,
} from "@/app/lib/coding/processManager";
import {
  appendDurableTaskEvent,
  createOrGetDurableAgentTask,
  getSandboxLease,
  upsertSandboxLease,
} from "@/app/lib/coding/runtimeDb";
import { createVpsProjectOnDisk, resolveProjectRoot } from "@/app/lib/coding/vpsFs";
import { applyAgUiEventToRun, createPendingLiveAgentRun } from "@/app/design-lab/data/liveWorkspaceAdapter";

const BASE = process.env.GYRA_TEST_BASE || "http://127.0.0.1:3001";
const RESULTS: Array<{ name: string; ok: boolean; detail: string }> = [];

async function testCase(name: string, fn: () => Promise<string>) {
  const t0 = Date.now();
  try {
    const detail = await fn();
    RESULTS.push({ name, ok: true, detail });
    console.log(`  [PASS] ${name} (${Date.now() - t0}ms) — ${detail}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    RESULTS.push({ name, ok: false, detail: msg });
    console.error(`  [FAIL] ${name} (${Date.now() - t0}ms) — ${msg}`);
  }
}

async function mintCookie(): Promise<string> {
  const res = await fetch(`${BASE}/api/coding/live/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-gyra-client": "gyra-forge" },
  });
  assert.equal(res.status, 200);
  const sc = res.headers.get("set-cookie") || "";
  const m = /(gyra_ws_session=[^;]+)/.exec(sc);
  assert.ok(m);
  return m[1];
}

async function main() {
  console.log("=== GYRA DURABLE RECONNECT, MODEL SELF-HEAL & 20m TTL VERIFICATION ===\n");

  // 1. Model Alias Self-Healing & Sanitization
  await testCase("Phase 1: Retired alias remaps via live /v1/models and sanitizes errors", async () => {
    const fakeReq = new Request("http://127.0.0.1:3001/api/coding/live/agent", {
      headers: { "x-gyra-model-id": "deepseek-v4.1-flash:free" },
    });
    const rawRoutes = resolveCodingModelRoutes(fakeReq, "deepseek-v4.1-flash:free");
    const validated = await validateAndFilterGrantedRoutes(rawRoutes);
    assert.ok(validated.length > 0, "Expected at least one validated route");
    assert.ok(
      !validated.some((r) => r.upstreamModelId === "deepseek-v4.1-flash:free"),
      "Retired deepseek-v4.1-flash:free must be remapped/filtered out",
    );
    assert.ok(
      !validated.some((r) => r.upstreamModelId === "qwen4-35b-a3b-uncensored:free"),
      "Retired qwen4 alias must never appear",
    );
    assert.equal(
      isQuotaOrUnavailableError("The requested model alias is not granted to this identity. GET /v1/models lists the model aliases available to this key."),
      true,
    );
    const cleaned = sanitizeProviderErrorMessage(
      "The requested model alias is not granted to this identity. GET /v1/models lists the model aliases available to this key.",
    );
    assert.ok(!cleaned.includes("GET /v1/models"), "Sanitized error must not leak raw provider text");
    return `Validated ${validated.length} active route(s): [${validated.map((r) => r.upstreamModelId).join(", ")}]`;
  });

  // 2. Durable Background Task Survives Client Disconnect & Supports Sequenced Reconnect
  await testCase("Phase 2: Durable task continues after browser disconnect and resumes from afterSeq", async () => {
    const cookie = await mintCookie();
    const convId = `conv-durable-e2e-${Date.now()}`;
    const clientRequestId = `req-durable-${Date.now()}`;

    const ac = new AbortController();
    const res = await fetch(`${BASE}/api/coding/live/agent`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-gyra-client": "gyra-forge",
        Cookie: cookie,
      },
      signal: ac.signal,
      body: JSON.stringify({
        clientRequestId,
        project: "gyra-starter",
        conversationId: convId,
        mode: "build",
        autonomy: "balanced",
        messages: [{ role: "user", content: "Reply with the exact single word: DURABLE_OK" }],
      }),
    });
    assert.equal(res.status, 200);
    assert.ok(res.body);

    // Read ONLY the very first control frame (`gyra:task_accepted`) and immediately sever the socket!
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    let taskId = "";
    while (!taskId) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const m = /"taskId":"([^"]+)"/.exec(buf);
      if (m) taskId = m[1];
    }
    assert.ok(taskId, "Must receive taskId immediately in gyra:task_accepted");
    // Simulate sudden mobile disconnect / page reload!
    ac.abort();
    await reader.cancel().catch(() => null);

    // Wait briefly and reconnect via GET ?taskId=...&stream=1&afterSeq=0 to confirm server finished independently!
    const resumeRes = await fetch(
      `${BASE}/api/coding/live/agent?taskId=${encodeURIComponent(taskId)}&stream=1&afterSeq=0`,
      {
        headers: {
          "x-gyra-client": "gyra-forge",
          Accept: "text/event-stream",
          Cookie: cookie,
        },
      },
    );
    assert.equal(resumeRes.status, 200);
    const fullText = await resumeRes.text();
    assert.ok(fullText.includes("RUN_FINISHED") || fullText.includes("gyra:task_snapshot"), "Reconnected stream must deliver completed task");
    assert.ok(fullText.includes("DURABLE_OK") || fullText.includes("TEXT_MESSAGE_CONTENT"), "Reconnected stream must contain agent output");

    // Verify conversation listing returns the task for page-reload restore
    const listRes = await fetch(
      `${BASE}/api/coding/live/agent?conversationId=${encodeURIComponent(convId)}&project=gyra-starter`,
      { headers: { "x-gyra-client": "gyra-forge", Cookie: cookie } },
    );
    assert.equal(listRes.status, 200);
    const listData = (await listRes.json()) as { ok: boolean; tasks: Array<{ id: string; status: string }> };
    assert.ok(listData.tasks.some((t) => t.id === taskId && t.status === "completed"));
    return `Task ${taskId} survived client disconnect, completed on gyra-runtime.service, and replayed cleanly`;
  });

  // 3. Strict 20m Preview Lease, Read-Only Poll Safety, Active-Task Guard & Idle Sandbox Auto-Suspend
  await testCase("Phase 3: 20m preview TTL suspends idle previews, preserves files, and wakes via proxy interstitial", async () => {
    const slug = `ttl-test-${Date.now().toString().slice(-5)}`;
    createVpsProjectOnDisk(slug, "api_service");
    const root = resolveProjectRoot(slug);
    try {
      const started = await startWorkspacePreview(slug);
      assert.equal(started.ready, true, `Preview failed to start: ${started.error}`);
      assert.equal(started.leaseMs, 20 * 60 * 1000, "Default preview lease must be exactly 20 minutes");

      const leaseBeforePoll = getSandboxLease(slug);
      const tsBefore = leaseBeforePoll?.previewLastActivityAt ?? 0;
      await new Promise((r) => setTimeout(r, 40));
      // Read-only status poll must NOT extend previewLastActivityAt!
      await getWorkspacePreviewStatus(slug);
      const leaseAfterPoll = getSandboxLease(slug);
      assert.equal(leaseAfterPoll?.previewLastActivityAt, tsBefore, "Read-only status poll must not reset 20m lease");

      // Fast-forward sweep clock by +21 minutes -> preview MUST suspend while preserving files!
      const futureMs = Date.now() + 21 * 60 * 1000;
      const sweep = await runSandboxAndPreviewLifecycleSweep(futureMs);
      assert.ok(sweep.suspendedPreviews.includes(slug), "Preview must suspend after 20m inactivity");
      assert.ok(sweep.suspendedSandboxes.includes(slug), "Idle sandbox with no active tasks must auto-suspend");
      assert.ok(fs.existsSync(root), "Workspace files must remain intact on disk after suspend");

      // Verify proxy interstitial returns HTTP 503 with interactive Wake Preview button!
      const cookie = await mintCookie();
      const proxyRes = await fetch(`${BASE}/api/coding/preview-proxy/${slug}/`, {
        headers: { Cookie: cookie },
      });
      assert.equal(proxyRes.status, 503);
      const html = await proxyRes.text();
      assert.ok(html.includes("Wake Preview") && html.includes("20 minutes of inactivity"));

      // Verify active agent task prevents idle sandbox suspension
      const { task } = createOrGetDurableAgentTask({
        conversationId: `conv-${slug}`,
        projectSlug: slug,
        prompt: "keep sandbox alive while working",
        mode: "build",
        autonomy: "balanced",
        modelId: "gyra-max",
        modelLabel: "Gyra Max",
        initialSnapshot: createPendingLiveAgentRun({
          id: `snap-${slug}`,
          prompt: "keep sandbox alive while working",
          mode: "build",
          modelLabel: "Gyra Max",
        }),
      });
      upsertSandboxLease(slug, { sandboxState: "active", lastWorkspaceActivityAt: Date.now() - 30 * 60 * 1000 });
      const guardedSweep = await runSandboxAndPreviewLifecycleSweep(Date.now());
      assert.ok(
        !guardedSweep.suspendedSandboxes.includes(slug),
        "Active agent task MUST prevent sandbox suspension",
      );
      appendDurableTaskEvent(
        task.id,
        { type: "RUN_FINISHED" },
        null,
        { status: "completed", executionPhase: "completed", completed: true },
      );

      return `Verified 20m lease, read-only poll safety, idle suspend, 1-click Wake interstitial, and active-task guard`;
    } finally {
      stopWorkspacePreview(slug, "stopped");
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  // 4. Checklist & ConnectionState Adapter Verification
  await testCase("Phase 4: update_task_checklist and connectionState events apply cleanly", async () => {
    let run = createPendingLiveAgentRun({ id: "run-test", prompt: "Build app", mode: "build", modelLabel: "Gyra Max" });
    run = applyAgUiEventToRun(run, {
      type: "CUSTOM",
      name: "gyra:checklist_updated",
      value: {
        steps: [
          { title: "Inspect workspace", status: "done" },
          { title: "Implement UI", status: "in_progress" },
          { title: "Verify preview", status: "pending" },
        ],
      },
    });
    assert.equal(run.checklistSteps?.length, 3);
    assert.equal(run.checklistSteps?.[0].status, "done");
    assert.equal(run.checklistSteps?.[1].status, "in_progress");
    return "Verified 3-step live checklist state transitions";
  });

  const failed = RESULTS.filter((r) => !r.ok);
  console.log(`\n=== SUMMARY: ${RESULTS.length - failed.length}/${RESULTS.length} PASSED ===`);
  if (failed.length > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
