import type { DemoMeta, KanbanAgentTask } from "@/src/lib/demoTypes";
import { useCodingStore } from "@/src/lib/workspaceStore";

export const DEMO_5_META: DemoMeta = {
  id: "demo5",
  number: 5,
  title: "Parallel Multi-Agent Task Board",
  shortTitle: "Parallel Agent Board",
  subtitle: "3 isolated sub-agents shipping OAuth, Stripe Webhooks & Playwright in parallel",
  prompt: "Ship OAuth, Stripe Webhooks, and Playwright Tests in parallel",
  badge: "Flagship",
  styleReference: "Replit Agent 4 / Devin Bots",
  iconName: "Kanban",
  defaultTab: "board",
};

const INITIAL_TASKS: KanbanAgentTask[] = [
  {
    id: "agent-oauth",
    title: "GitHub & Google OAuth PKCE Flow",
    agentName: "Agent-01 · Auth",
    branch: "feat/oauth",
    column: "queued",
    progress: 0,
    filesChanged: 3,
    additions: 142,
    deletions: 12,
    logs: ["Queued isolated worktree on feat/oauth"],
    diffSummary: [
      { file: "src/auth/pkce.ts", add: 68, del: 0, snippet: "+ export async function generateCodeChallenge()" },
      { file: "src/app/api/auth/callback/route.ts", add: 54, del: 8, snippet: "+ verifyOAuthState(cookieState, queryState)" },
      { file: "src/auth/session.ts", add: 20, del: 4, snippet: "+ setHttpOnlySessionCookie(res, token)" },
    ],
  },
  {
    id: "agent-stripe",
    title: "Stripe Webhook Signature & Idempotency",
    agentName: "Agent-02 · Billing",
    branch: "feat/stripe",
    column: "queued",
    progress: 0,
    filesChanged: 2,
    additions: 118,
    deletions: 6,
    logs: ["Queued isolated worktree on feat/stripe"],
    diffSummary: [
      { file: "src/app/api/webhooks/stripe/route.ts", add: 82, del: 6, snippet: "+ stripe.webhooks.constructEvent(rawBody, sig, secret)" },
      { file: "src/lib/idempotency.ts", add: 36, del: 0, snippet: "+ INSERT INTO processed_events ON CONFLICT DO NOTHING" },
    ],
  },
  {
    id: "agent-e2e",
    title: "Playwright Auth + Billing E2E Suite",
    agentName: "Agent-03 · QA",
    branch: "test/e2e",
    column: "queued",
    progress: 0,
    filesChanged: 2,
    additions: 94,
    deletions: 0,
    logs: ["Queued isolated worktree on test/e2e"],
    diffSummary: [
      { file: "tests/e2e/oauth-login.spec.ts", add: 52, del: 0, snippet: "+ test('completes PKCE OAuth redirect cleanly')" },
      { file: "tests/e2e/stripe-webhook.spec.ts", add: 42, del: 0, snippet: "+ test('rejects invalid Stripe-Signature header with 400')" },
    ],
  },
];

function clock(): string {
  return new Date().toTimeString().slice(0, 8);
}

export async function runDemo5(runId: number): Promise<void> {
  const store = useCodingStore.getState();
  const orch = store.orchestrator;

  store.resetWorkspace("board", ["board", "code", "terminal", "diff"]);

  store.setKanbanState(() => ({
    tasks: INITIAL_TASKS.map((t) => ({ ...t, logs: [...t.logs] })),
    selectedTaskId: null,
  }));

  store.pushMessage({
    id: "d5-user",
    role: "user",
    timestamp: clock(),
    text: DEMO_5_META.prompt,
  });

  const msgId = "d5-assistant";
  store.pushMessage({
    id: msgId,
    role: "assistant",
    timestamp: clock(),
    text: "Allocated 3 isolated worktrees (`feat/oauth`, `feat/stripe`, `test/e2e`) and started all sub-agents in parallel.",
    worked: {
      id: "d5-wk",
      durationSec: 2,
      isRunning: true,
      stepsCompleted: 0,
      stepsTotal: 3,
      subGroups: [
        {
          id: "d5-sg1",
          summary: "Provisioned parallel git worktrees",
          items: [
            { id: "w1", kind: "command", label: "Created worktree feat/oauth", command: "git worktree add .worktrees/oauth -b feat/oauth", output: "HEAD is now ready", exitCode: 0, status: "done" },
            { id: "w2", kind: "command", label: "Created worktree feat/stripe", command: "git worktree add .worktrees/stripe -b feat/stripe", output: "HEAD is now ready", exitCode: 0, status: "done" },
            { id: "w3", kind: "command", label: "Created worktree test/e2e", command: "git worktree add .worktrees/e2e -b test/e2e", output: "HEAD is now ready", exitCode: 0, status: "done" },
          ],
        },
      ],
    },
  });
  orch.captureFrame("3 Isolated Sub-Agents Queued");

  const runAgent = async (
    taskId: string,
    steps: Array<{ progress: number; log: string; delay: number }>,
  ) => {
    await orch.sleep(runId, 260);
    if (orch.isCancelled(runId)) return;

    useCodingStore.getState().setKanbanState((prev) =>
      prev
        ? {
            ...prev,
            tasks: prev.tasks.map((t) =>
              t.id === taskId ? { ...t, column: "running", progress: 12 } : t,
            ),
          }
        : prev,
    );

    for (const step of steps) {
      await orch.sleep(runId, step.delay);
      if (orch.isCancelled(runId)) return;
      orch.recordTokens(14, step.delay, 120);
      useCodingStore.getState().setKanbanState((prev) =>
        prev
          ? {
              ...prev,
              tasks: prev.tasks.map((t) =>
                t.id === taskId
                  ? {
                      ...t,
                      progress: step.progress,
                      column: step.progress >= 100 ? "review" : "running",
                      logs: [...t.logs, step.log],
                    }
                  : t,
              ),
            }
          : prev,
      );
      useCodingStore.getState().appendTerminalLine({
        id: `d5-${taskId}-${step.progress}`,
        text: `[${taskId}] ${step.log}`,
        kind: step.progress >= 100 ? "success" : "info",
        timestamp: clock(),
      });
    }
  };

  // Run all 3 sub-agents concurrently!
  await Promise.all([
    runAgent("agent-oauth", [
      { progress: 35, log: "Implemented PKCE verifier + state cookie validation", delay: 620 },
      { progress: 72, log: "Wired /api/auth/callback route with strict token exchange", delay: 740 },
      { progress: 100, log: "Unit tests passed (8/8) — ready for review", delay: 560 },
    ]),
    runAgent("agent-stripe", [
      { progress: 40, log: "Added raw body reader + HMAC signature verification", delay: 520 },
      { progress: 78, log: "Added Postgres idempotency key table guard", delay: 680 },
      { progress: 100, log: "Replay attack & duplicate event tests passed (6/6)", delay: 620 },
    ]),
    runAgent("agent-e2e", [
      { progress: 30, log: "Generated Playwright fixtures & mock OAuth provider", delay: 780 },
      { progress: 68, log: "Executed headless Chromium matrix (desktop + mobile)", delay: 840 },
      { progress: 100, log: "Playwright suite green: 12/12 specs passed", delay: 680 },
    ]),
  ]);
  if (orch.isCancelled(runId)) return;

  useCodingStore.getState().setKanbanState((prev) =>
    prev ? { ...prev, selectedTaskId: "agent-oauth" } : prev,
  );

  useCodingStore.getState().updateMessage(msgId, (m) => ({
    ...m,
    text: "All 3 parallel sub-agent branches passed verification and are ready in the Board panel. Select any card to review diffs or click `Merge to Main`.",
    worked: {
      id: "d5-wk",
      durationSec: 26,
      isRunning: false,
      stepsCompleted: 3,
      stepsTotal: 3,
      subGroups: [
        {
          id: "d5-sg-done",
          summary: "Shipped 3 parallel branches, ran tests",
          items: [
            { id: "d5-f1", kind: "file_create", label: "pkce.ts", filePath: "src/auth/pkce.ts", additions: 68, deletions: 0 },
            { id: "d5-f2", kind: "file_edit", label: "route.ts", filePath: "src/app/api/webhooks/stripe/route.ts", additions: 82, deletions: 6 },
            { id: "d5-f3", kind: "file_create", label: "oauth-login.spec.ts", filePath: "tests/e2e/oauth-login.spec.ts", additions: 52, deletions: 0 },
            { id: "d5-c1", kind: "command", label: "Verified unit + Playwright suites", command: "pnpm test && pnpm playwright test", output: "✓ Auth unit (8/8) · Stripe webhooks (6/6) · Playwright E2E (12/12)", exitCode: 0, status: "done" },
          ],
        },
      ],
    },
  }));

  orch.captureFrame("All 3 Parallel Sub-Agents Ready for Review");
  orch.complete(runId);
}
