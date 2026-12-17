#!/usr/bin/env node
/**
 * End-to-end verification for Gyra Prompt Queueing & Reversible Live Steering:
 * 1. Enqueue live steer on a running task -> verify `gyra:steer_queued`
 * 2. Withdraw unconsumed steer -> verify `withdrawn: true`, original text returned, `gyra:steer_withdrawn`
 * 3. Re-enqueue steer -> consume at step boundary -> verify `gyra:steer_applied` emitted
 * 4. Attempt withdraw after consumption -> verify `withdrawn: false, alreadyConsumed: true`
 * 5. Verify `applyAgUiEventToRun` renders chronological `kind: "steer"` item cleanly & deduplicates
 * 6. Verify steering an idle/unknown task returns `status: "not_running"` cleanly
 */
import assert from "node:assert/strict";
import {
  consumePendingTaskSteers,
  enqueueTaskSteer,
  withdrawTaskSteer,
} from "../app/lib/coding/durableTaskManager";
import {
  applyAgUiEventToRun,
  createPendingLiveAgentRun,
} from "../app/design-lab/data/liveWorkspaceAdapter";

function run() {
  const emitted: Array<Record<string, unknown>> = [];
  const taskId = `test-steer-task-${Date.now()}`;
  const ac = new AbortController();

  // Register a controlled active task handle in the global active map
  const g = globalThis as unknown as {
    __gyraActiveTasks?: Map<string, unknown>;
  };
  if (!g.__gyraActiveTasks) {
    g.__gyraActiveTasks = new Map();
  }
  const initialRun = createPendingLiveAgentRun({
    id: taskId,
    prompt: "Build the landing page",
    mode: "build",
    modelLabel: "Gyra Max",
  });
  g.__gyraActiveTasks.set(taskId, {
    taskId,
    abortController: ac,
    snapshot: initialRun,
    projectSlug: "gyra-starter",
    heartbeatTimer: setInterval(() => {}, 60_000),
    steers: [],
    emitAndPersist: (ev: Record<string, unknown>) => emitted.push(ev),
  });

  try {
    // 1. Enqueue steer #1
    const enq1 = enqueueTaskSteer(taskId, {
      id: "q-steer-1",
      text: "Use dark matte slate for the hero instead of white",
    });
    assert.equal(enq1.ok, true);
    assert.equal(enq1.status, "pending");
    assert.equal(enq1.steerId, "q-steer-1");
    assert.equal(emitted.at(-1)?.name, "gyra:steer_queued");

    // 2. Withdraw steer #1 before agent consumes it (reversible back to prompt box!)
    const wd1 = withdrawTaskSteer(taskId, "q-steer-1");
    assert.equal(wd1.ok, true);
    assert.equal(wd1.withdrawn, true);
    assert.equal(wd1.alreadyConsumed, false);
    assert.equal(wd1.text, "Use dark matte slate for the hero instead of white");
    assert.equal(emitted.at(-1)?.name, "gyra:steer_withdrawn");

    // Consuming now should return nothing (withdrawn steer must NEVER leak to LLM!)
    const afterWithdraw = consumePendingTaskSteers(taskId);
    assert.equal(afterWithdraw.length, 0);

    // 3. Enqueue steer #2 -> consume at next step boundary
    const enq2 = enqueueTaskSteer(taskId, {
      id: "q-steer-2",
      text: "Also add a compact pricing table below features",
    });
    assert.equal(enq2.ok, true);
    assert.equal(enq2.status, "pending");

    const consumed = consumePendingTaskSteers(taskId);
    assert.equal(consumed.length, 1);
    assert.equal(consumed[0].id, "q-steer-2");
    assert.equal(consumed[0].text, "Also add a compact pricing table below features");
    const appliedEv = emitted.at(-1);
    assert.equal(appliedEv?.name, "gyra:steer_applied");

    // 4. Attempting to withdraw AFTER consumption must report alreadyConsumed: true
    const wdAfter = withdrawTaskSteer(taskId, "q-steer-2");
    assert.equal(wdAfter.ok, true);
    assert.equal(wdAfter.withdrawn, false);
    assert.equal(wdAfter.alreadyConsumed, true);

    // 5. Frontend reducer applies `gyra:steer_applied` cleanly and deduplicates
    let runState = createPendingLiveAgentRun({
      id: taskId,
      prompt: "Build the landing page",
      mode: "build",
      modelLabel: "Gyra Max",
    });
    runState = applyAgUiEventToRun(
      runState,
      {
        type: "CUSTOM",
        name: "gyra:steer_applied",
        value: {
          steerIds: ["q-steer-2"],
          text: "Also add a compact pricing table below features",
        },
      },
      "gyra-starter",
    );
    const steerItems = (runState.timelineItems ?? []).filter((it) => it.kind === "steer");
    assert.equal(steerItems.length, 1);
    assert.equal(steerItems[0].kind, "steer");
    if (steerItems[0].kind === "steer") {
      assert.equal(steerItems[0].text, "Also add a compact pricing table below features");
    }

    // Re-applying same steerId must deduplicate
    runState = applyAgUiEventToRun(
      runState,
      {
        type: "CUSTOM",
        name: "gyra:steer_applied",
        value: {
          steerIds: ["q-steer-2"],
          text: "Also add a compact pricing table below features",
        },
      },
      "gyra-starter",
    );
    assert.equal((runState.timelineItems ?? []).filter((it) => it.kind === "steer").length, 1);

    // 6. Steering a non-running task fails cleanly with status: "not_running"
    const missing = enqueueTaskSteer("non-existent-task-id", { text: "Hello" });
    assert.equal(missing.ok, false);
    assert.equal(missing.status, "not_running");

    console.log("PASS 6/6 verify-queue-and-live-steering assertions");
  } finally {
    const h = g.__gyraActiveTasks?.get(taskId) as { heartbeatTimer?: NodeJS.Timeout } | undefined;
    if (h?.heartbeatTimer) clearInterval(h.heartbeatTimer);
    g.__gyraActiveTasks?.delete(taskId);
  }
}

run();
