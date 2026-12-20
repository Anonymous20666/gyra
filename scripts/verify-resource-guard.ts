import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  applyChildMemoryCapEnv,
  assertWorkspaceDiskQuota,
  checkProcessGroupExceeded,
  getHostMemorySnapshot,
  measureProcessGroupUsage,
  RESOURCE_LIMITS,
  wrapCommandWithResourceLimits,
} from "../app/lib/coding/resourceGuard";
import {
  startWorkspaceDaemon,
  stopAllWorkspaceDaemons,
  sweepWorkspaceDaemons,
} from "../app/lib/coding/daemonManager";
import {
  ResourceQuotaError,
  submitDurableTerminalJob,
  sweepActiveWorkloads,
} from "../app/lib/coding/durableTaskManager";
import { cancelDurableTerminalJob } from "../app/lib/coding/runtimeDb";
import { resolveProjectRoot } from "../app/lib/coding/vpsFs";

async function main() {
  const testSlug = `rg-verify-${Date.now()}`;
  const root = resolveProjectRoot(testSlug);
  fs.mkdirSync(root, { recursive: true });

  try {
    // 1. OS resource limit wrapper & child Node heap cap
    const wrapped = wrapCommandWithResourceLimits("echo ok");
    assert.ok(wrapped.includes("ulimit -f"), "Expected ulimit -f in shell wrapper");
    assert.ok(wrapped.includes("ulimit -n"), "Expected ulimit -n in shell wrapper");
    assert.ok(!wrapped.includes("ulimit -u"), "Must not use per-UID ulimit -u");
    const cappedEnv = applyChildMemoryCapEnv({});
    assert.ok(
      String(cappedEnv.NODE_OPTIONS || "").includes(`--max-old-space-size=${RESOURCE_LIMITS.childNodeHeapMb}`),
      "Expected child NODE_OPTIONS heap cap",
    );
    console.log("PASS [1] Per-process ulimit wrapper & Node V8 heap cap");

    // 2. Host memory & /proc process group measurement
    const hostMem = getHostMemorySnapshot();
    assert.ok(hostMem.totalMb > 0 && hostMem.availableMb > 0, "Expected live /proc/meminfo values");
    const selfUsage = measureProcessGroupUsage(process.pid);
    assert.ok(selfUsage.procCount >= 1 && selfUsage.rssMb > 0, "Expected live /proc RSS measurement");
    const tinyCapCheck = checkProcessGroupExceeded(process.pid, 0.1, 100);
    assert.equal(tinyCapCheck.exceeded, true, "Expected RAM watchdog to trip when cap exceeded");
    console.log("PASS [2] Live /proc RSS watchdog & host memory snapshot");

    // 3. Workspace disk quota enforcement
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vinsin-quota-"));
    try {
      fs.writeFileSync(path.join(tmpDir, "data.bin"), Buffer.alloc(2 * 1024 * 1024)); // 2 MB
      const okCheck = assertWorkspaceDiskQuota(tmpDir, 0, 5);
      assert.equal(okCheck.ok, true);
      const blockedCheck = assertWorkspaceDiskQuota(tmpDir, 4 * 1024 * 1024, 5);
      assert.equal(blockedCheck.ok, false, "Expected disk quota rejection when projected > maxMb");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
    console.log("PASS [3] Per-workspace disk quota enforcement");

    // 4. Daemon workspace cap (max 2) + post-job idle auto-shutoff
    const d1 = await startWorkspaceDaemon({
      slug: testSlug,
      name: "worker-a",
      command: "sleep 60",
      startupWaitMs: 80,
    });
    const d2 = await startWorkspaceDaemon({
      slug: testSlug,
      name: "worker-b",
      command: "sleep 60",
      startupWaitMs: 80,
    });
    assert.equal(d1.daemon.status, "running");
    assert.equal(d2.daemon.status, "running");

    await assert.rejects(
      () =>
        startWorkspaceDaemon({
          slug: testSlug,
          name: "worker-c",
          command: "sleep 60",
          startupWaitMs: 80,
        }),
      /reached the limit/i,
      "Expected 3rd daemon in same workspace to be blocked",
    );

    // Simulate 6 minutes passing with workspace idle (past 5m post-job idle cap)
    const futureNow = Date.now() + RESOURCE_LIMITS.daemonIdleAfterJobMs + 60_000;
    const swept = await sweepWorkspaceDaemons({
      now: futureNow,
      isWorkspaceBusy: () => false,
    });
    assert.ok(swept.stoppedIds.includes(d1.daemon.id), "Expected daemon 1 auto-stopped after post-job idle");
    assert.ok(swept.stoppedIds.includes(d2.daemon.id), "Expected daemon 2 auto-stopped after post-job idle");
    console.log("PASS [4] Per-workspace daemon cap (2) & post-job 5m idle auto-shutoff");

    // 5. Per-user concurrent terminal job cap (max 2 -> 3rd throws 429 ResourceQuotaError)
    const userId = `quota-user-${Date.now()}`;
    const t1 = submitDurableTerminalJob({
      projectSlug: testSlug,
      userId,
      command: "sleep 25",
      timeoutMs: 30_000,
    });
    const t2 = submitDurableTerminalJob({
      projectSlug: testSlug,
      userId,
      command: "sleep 25",
      timeoutMs: 30_000,
    });

    let caught429 = false;
    try {
      submitDurableTerminalJob({
        projectSlug: testSlug,
        userId,
        command: "sleep 25",
        timeoutMs: 30_000,
      });
    } catch (err) {
      if (err instanceof ResourceQuotaError && err.statusCode === 429) {
        caught429 = true;
      } else {
        throw err;
      }
    }
    assert.equal(caught429, true, "Expected 3rd concurrent terminal job for same user to fail with 429");

    // Verify wall-clock watchdog kills overdue terminal jobs cleanly
    const sweepFuture = sweepActiveWorkloads(Date.now() + RESOURCE_LIMITS.terminalHardMaxTimeoutMs + 10_000);
    assert.ok(
      sweepFuture.killedTerminals.includes(t1.job.id) && sweepFuture.killedTerminals.includes(t2.job.id),
      "Expected active workload watchdog to kill overdue terminal jobs",
    );
    cancelDurableTerminalJob(t1.job.id);
    cancelDurableTerminalJob(t2.job.id);
    console.log("PASS [5] Per-user terminal concurrency cap (429) & active workload watchdog");

    console.log("\nALL 5 RESOURCE GUARD & AUTO-SHUTOFF SUITES PASSED!");
  } finally {
    await stopAllWorkspaceDaemons(testSlug).catch(() => {});
    fs.rmSync(root, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error("RESOURCE GUARD VERIFICATION FAILED:", err);
  process.exit(1);
});
