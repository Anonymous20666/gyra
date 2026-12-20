import type { CheckpointItem, DemoMeta } from "@/src/lib/demoTypes";
import { useCodingStore } from "@/src/lib/workspaceStore";
import { streamThought } from "./streamThought";

export const DEMO_8_META: DemoMeta = {
  id: "demo8",
  number: 8,
  title: "Time-Travel Checkpoints & Snapshot Rollback",
  shortTitle: "Time-Travel Checkpoints",
  subtitle: "5-step build timeline (CP-1..CP-5), broken refactor recovery & DB state rollback",
  prompt: "Inspect 5-step feature build history & roll back broken refactor",
  badge: "Pro",
  styleReference: "Replit / Manus Checkpoints",
  iconName: "History",
  defaultTab: "preview",
};

function clock(): string {
  return new Date().toTimeString().slice(0, 8);
}

export async function runDemo8(runId: number): Promise<void> {
  const store = useCodingStore.getState();
  const orch = store.orchestrator;

  store.resetWorkspace("preview", ["preview", "code", "diff", "terminal"]);

  store.pushMessage({
    id: "d8-user",
    role: "user",
    timestamp: clock(),
    tags: [{ id: "d8-tag", kind: "slash", label: "/checkpoint" }],
    text: DEMO_8_META.prompt,
  });

  const msgId = "d8-assistant";
  const checkpoints: CheckpointItem[] = [
    {
      id: "cp-1",
      code: "CP-1",
      label: "Init",
      frameIndex: 0,
      status: "healthy",
      timestamp: "04:12:08",
      summary: "Bootstrapped Next.js workspace and base Postgres schema.",
      dbStateVersion: "pg_mig_001",
    },
    {
      id: "cp-2",
      code: "CP-2",
      label: "Auth",
      frameIndex: 1,
      status: "healthy",
      timestamp: "04:18:42",
      summary: "Added JWT session middleware and refresh token rotation.",
      dbStateVersion: "pg_mig_002",
    },
    {
      id: "cp-3",
      code: "CP-3",
      label: "Broken Refactor",
      frameIndex: 2,
      status: "broken",
      timestamp: "04:24:15",
      summary: "Dropped verifySessionToken export during barrel refactor — runtime crash!",
      dbStateVersion: "pg_mig_003",
    },
    {
      id: "cp-4",
      code: "CP-4",
      label: "Hotfix",
      frameIndex: 3,
      status: "healthy",
      timestamp: "04:27:09",
      summary: "Restored verifySessionToken export and added regression unit test.",
      dbStateVersion: "pg_mig_004",
    },
    {
      id: "cp-5",
      code: "CP-5",
      label: "Polish",
      frameIndex: 4,
      status: "healthy",
      timestamp: "04:33:51",
      summary: "Finalized audit log stream and verified all 14 integration specs.",
      dbStateVersion: "pg_mig_005",
    },
  ];

  store.pushMessage({
    id: msgId,
    role: "assistant",
    timestamp: clock(),
    modelLabel: "Vinsin Snapshot Engine",
    text: "Loaded 5 immutable workspace + database checkpoints. Click any checkpoint pill below (try CP-3: Broken Refactor) or scrub the bottom timeline to time-travel across files, diffs, and live UI.",
    blocks: [
      {
        id: "d8-cp-pills",
        type: "checkpoint_pills",
        title: "Immutable Build Checkpoints",
        activeCheckpointId: "cp-5",
        includeDbState: true,
        checkpoints,
      },
    ],
  });
  await streamThought(
    runId,
    msgId,
    "Hydrating 5 deterministic code + Postgres migration snapshots (pg_mig_001 → pg_mig_005). CP-3 introduced a missing verifySessionToken export during refactor; users can inspect and roll back instantaneously.",
    "Loading Snapshots",
  );
  if (orch.isCancelled(runId)) return;

  const stageFiles: Array<{
    stage: number;
    cp: CheckpointItem;
    code: string;
    log: string;
    logKind: "info" | "success" | "error";
  }> = [
    {
      stage: 1,
      cp: checkpoints[0],
      code: `// CP-1: Initial scaffold\nexport function bootApp() {\n  return { status: "ready", auth: false };\n}\n`,
      log: "[CP-1] Initialized project tree & pg_mig_001",
      logKind: "info",
    },
    {
      stage: 2,
      cp: checkpoints[1],
      code: `// CP-2: Auth middleware\nexport function verifySessionToken(token: string) {\n  return token.startsWith("gyra_live_");\n}\n\nexport function authGuard(token: string) {\n  if (!verifySessionToken(token)) throw new Error("Unauthorized");\n  return { ok: true };\n}\n`,
      log: "[CP-2] Added JWT + refresh rotation (10/10 tests passing)",
      logKind: "success",
    },
    {
      stage: 3,
      cp: checkpoints[2],
      code: `// CP-3: BROKEN REFACTOR — missing verifySessionToken import!\nexport function authGuard(token: string) {\n  // @ts-expect-error broken barrel export\n  if (!verifySessionToken(token)) throw new Error("Unauthorized");\n  return { ok: true };\n}\n`,
      log: "[CP-3] ERROR ReferenceError: verifySessionToken is not defined at src/auth/guard.ts:4",
      logKind: "error",
    },
    {
      stage: 4,
      cp: checkpoints[3],
      code: `// CP-4: Hotfix applied\nimport { verifySessionToken } from "./verify";\n\nexport function authGuard(token: string) {\n  if (!verifySessionToken(token)) throw new Error("Unauthorized");\n  return { ok: true, recovered: true };\n}\n`,
      log: "[CP-4] Hotfix restored verifySessionToken export — suite green",
      logKind: "success",
    },
    {
      stage: 5,
      cp: checkpoints[4],
      code: `// CP-5: Production polish + audit logging\nimport { verifySessionToken } from "./verify";\nimport { emitAuditEvent } from "./audit";\n\nexport function authGuard(token: string, actorId: string) {\n  if (!verifySessionToken(token)) throw new Error("Unauthorized");\n  emitAuditEvent("auth.verified", { actorId });\n  return { ok: true, audit: true };\n}\n`,
      log: "[CP-5] Production polish complete — 14/14 integration checks passed",
      logKind: "success",
    },
  ];

  // Record 5 authentic snapshots in the Replay Scrubber so time-travel is 100% deterministic!
  for (const item of stageFiles) {
    if (orch.isCancelled(runId)) return;
    useCodingStore.getState().upsertFile({
      path: "src/auth/guard.ts",
      language: "ts",
      content: item.code,
      modified: item.stage > 1,
    });
    useCodingStore.getState().setActiveFilePath("src/auth/guard.ts");
    useCodingStore.getState().setPreview("checkpoint_app", item.stage);
    useCodingStore.getState().appendTerminalLine({
      id: `d8-log-${item.stage}`,
      text: item.log,
      kind: item.logKind,
      timestamp: item.cp.timestamp,
    });
    useCodingStore.getState().setCheckpoints(checkpoints, item.cp.id);
    orch.captureFrame(`${item.cp.code}: ${item.cp.label}`, item.cp.id);
    await orch.sleep(runId, 240);
  }

  orch.complete(runId);
}
