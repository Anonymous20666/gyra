import type { ApprovalGateBlock, DemoMeta, PrStatusBlock } from "@/src/lib/demoTypes";
import { useCodingStore } from "@/src/lib/workspaceStore";

export const DEMO_6_META: DemoMeta = {
  id: "demo6",
  number: 6,
  title: "GitHub PR, Multi-File Diff & Safety Approval Gate",
  shortTitle: "PR Diff & Safety Gate",
  subtitle: "Last Turn vs Full Branch diffs, AI review comments & destructive SQL confirmation gate",
  prompt: "Migrate users table to multi-tenant orgs & open PR",
  badge: "Pro",
  styleReference: "Arena Agent / Devin PR",
  iconName: "GitPullRequest",
  defaultTab: "diff",
};

function clock(): string {
  return new Date().toTimeString().slice(0, 8);
}

export async function runDemo6(runId: number): Promise<void> {
  const store = useCodingStore.getState();
  const orch = store.orchestrator;

  store.resetWorkspace("diff", ["diff", "code", "terminal", "preview"]);

  store.pushMessage({
    id: "d6-user",
    role: "user",
    timestamp: clock(),
    tags: [{ id: "d6-tag-diff", kind: "slash", label: "/diff" }],
    text: DEMO_6_META.prompt,
  });

  const msgId = "d6-assistant";
  store.pushMessage({
    id: msgId,
    role: "assistant",
    timestamp: clock(),
    text: "",
    isStreaming: true,
    worked: {
      id: "d6-wk",
      durationSec: 11,
      isRunning: false,
      stepsCompleted: 2,
      stepsTotal: 3,
      subGroups: [
        {
          id: "d6-sg1",
          summary: "Created migration, edited auth & schema files",
          items: [
            { id: "d6-f1", kind: "file_create", label: "20261203_multi_tenant_orgs.sql", filePath: "db/migrations/20261203_multi_tenant_orgs.sql", additions: 14, deletions: 2 },
            { id: "d6-f2", kind: "file_edit", label: "tenantGuard.ts", filePath: "src/middleware/tenantGuard.ts", additions: 11, deletions: 3 },
            { id: "d6-f3", kind: "file_edit", label: "schema.ts", filePath: "src/db/schema.ts", additions: 9, deletions: 1 },
          ],
        },
      ],
    },
    blocks: [],
  });

  await orch.streamText(
    runId,
    "Prepared the multi-tenant organization migration across 3 files (SQL migration, Prisma/Drizzle schema, and tenant-scoped auth middleware). Because this modifies the live users table with a NOT NULL foreign key, execution is paused at the Safety Approval Gate.",
    (acc) => {
      useCodingStore.getState().updateMessage(msgId, (m) => ({ ...m, text: acc }));
    },
    { baseTokPerSec: 120 },
  );
  if (orch.isCancelled(runId)) return;

  useCodingStore.getState().updateMessage(msgId, (m) => ({ ...m, isStreaming: false }));

  // Populate multi-file diff workspace (Last Turn + Full Branch + inline AI review comments)
  useCodingStore.getState().setDiffs([
    {
      path: "db/migrations/20261203_multi_tenant_orgs.sql",
      language: "sql",
      status: "added",
      additions: 14,
      deletions: 2,
      scope: "last-turn",
      lines: [
        { type: "context", oldLine: 1, newLine: 1, content: "BEGIN;" },
        { type: "add", newLine: 2, content: "CREATE TABLE IF NOT EXISTS orgs (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), slug TEXT UNIQUE NOT NULL);" },
        { type: "del", oldLine: 2, content: "ALTER TABLE users DROP COLUMN workspace_name;" },
        {
          type: "add",
          newLine: 3,
          content: "ALTER TABLE users ADD COLUMN org_id UUID REFERENCES orgs(id) ON DELETE RESTRICT;",
          reviewComment: {
            author: "Vinsin Security Reviewer",
            severity: "warn",
            body: "Backfill org_id in batches of 5,000 rows before setting NOT NULL to avoid blocking concurrent writes.",
          },
        },
        { type: "add", newLine: 4, content: "UPDATE users SET org_id = (SELECT id FROM orgs WHERE slug = 'default-org') WHERE org_id IS NULL;" },
        { type: "add", newLine: 5, content: "ALTER TABLE users ALTER COLUMN org_id SET NOT NULL;" },
        { type: "add", newLine: 6, content: "CREATE INDEX CONCURRENTLY idx_users_org_id ON users(org_id);" },
        { type: "context", oldLine: 3, newLine: 7, content: "COMMIT;" },
      ],
    },
    {
      path: "src/middleware/tenantGuard.ts",
      language: "ts",
      status: "modified",
      additions: 11,
      deletions: 3,
      scope: "last-turn",
      lines: [
        { type: "context", oldLine: 1, newLine: 1, content: "export async function requireTenant(req: Request) {" },
        { type: "del", oldLine: 2, newLine: undefined, content: "  const userId = req.headers.get('x-user-id');" },
        { type: "add", newLine: 2, content: "  const session = await verifySignedSession(req);" },
        {
          type: "add",
          newLine: 3,
          content: "  if (!session?.orgId) throw new HttpError(403, 'Tenant scope required');",
          reviewComment: {
            author: "Vinsin Security Reviewer",
            severity: "pass",
            body: "Good: derives orgId strictly from verified JWT claims rather than untrusted request headers.",
          },
        },
        { type: "add", newLine: 4, content: "  return { userId: session.userId, orgId: session.orgId };" },
        { type: "context", oldLine: 5, newLine: 5, content: "}" },
      ],
    },
    {
      path: "src/db/schema.ts",
      language: "ts",
      status: "modified",
      additions: 9,
      deletions: 1,
      scope: "branch",
      lines: [
        { type: "context", oldLine: 12, newLine: 12, content: "export const users = pgTable('users', {" },
        { type: "context", oldLine: 13, newLine: 13, content: "  id: uuid('id').primaryKey().defaultRandom()," },
        { type: "del", oldLine: 14, content: "  workspaceName: text('workspace_name')," },
        { type: "add", newLine: 14, content: "  orgId: uuid('org_id').notNull().references(() => orgs.id)," },
        { type: "context", oldLine: 15, newLine: 15, content: "  email: text('email').notNull().unique()," },
        { type: "context", oldLine: 16, newLine: 16, content: "});" },
      ],
    },
  ]);

  useCodingStore.getState().upsertFile({
    path: "db/migrations/20261203_multi_tenant_orgs.sql",
    language: "sql",
    content: `BEGIN;
CREATE TABLE IF NOT EXISTS orgs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL
);
ALTER TABLE users ADD COLUMN org_id UUID REFERENCES orgs(id) ON DELETE RESTRICT;
UPDATE users SET org_id = (SELECT id FROM orgs WHERE slug = 'default-org') WHERE org_id IS NULL;
ALTER TABLE users ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX CONCURRENTLY idx_users_org_id ON users(org_id);
COMMIT;`,
    modified: true,
    additions: 14,
  });

  const gateBlock: ApprovalGateBlock = {
    id: "d6-approval-gate",
    type: "approval_gate",
    gateId: "demo6-sql-gate",
    title: "Destructive Schema Migration & Remote Push Gate",
    severity: "destructive",
    description:
      "Altering public.users with a NOT NULL foreign key and opening PR on gyra-platform/core.",
    impactSummary: [
      "Locks public.users metadata briefly during SET NOT NULL validation",
      "Removes legacy column users.workspace_name after backfill",
      "Pushes branch feat/multi-tenant-orgs to origin and triggers CI",
    ],
    sqlPreview: [
      { type: "del", content: "ALTER TABLE users DROP COLUMN workspace_name;" },
      { type: "add", content: "ALTER TABLE users ADD COLUMN org_id UUID REFERENCES orgs(id);" },
      { type: "add", content: "ALTER TABLE users ALTER COLUMN org_id SET NOT NULL;" },
      { type: "add", content: "CREATE INDEX CONCURRENTLY idx_users_org_id ON users(org_id);" },
    ],
    decision: "pending",
  };

  useCodingStore.getState().upsertBlock(msgId, gateBlock);
  orch.captureFrame("Paused at SQL Safety Approval Gate");

  // WAIT FOR OPERATOR APPROVAL OR REVISION
  const decision = await orch.waitForGate<{ decision: "approved" | "revision"; note?: string }>(
    runId,
    "demo6-sql-gate",
  );
  if (orch.isCancelled(runId)) return;

  const prMsgId = "d6-pr-result";
  if (decision?.decision === "revision") {
    useCodingStore.getState().pushMessage({
      id: prMsgId,
      role: "assistant",
      timestamp: clock(),
      modelLabel: "Vinsin Max · Revision Applied",
      blocks: [
        {
          id: "d6-rev-note",
          type: "status_note",
          tone: "accent",
          text: `Applied your revision ("${decision.note}") using NOT VALID constraint validation to eliminate write locks, then pushed PR.`,
        },
      ],
    });
    await orch.sleep(runId, 450);
    if (orch.isCancelled(runId)) return;
  } else {
    useCodingStore.getState().pushMessage({
      id: prMsgId,
      role: "assistant",
      timestamp: clock(),
      modelLabel: "Vinsin Max · GitHub PR",
      blocks: [],
    });
  }

  useCodingStore.getState().appendTerminalLine({
    id: "d6-t1",
    text: "$ git push -u origin feat/multi-tenant-orgs && gh pr create --fill",
    kind: "cmd",
    timestamp: clock(),
  });

  const prCard: PrStatusBlock = {
    id: "d6-pr-card",
    type: "pr_status",
    prNumber: 418,
    repo: "gyra-platform/core",
    title: "feat(db): migrate users table to multi-tenant orgs with tenantGuard",
    branch: "feat/multi-tenant-orgs",
    baseBranch: "main",
    filesChanged: 3,
    additions: 34,
    deletions: 6,
    checks: [
      { name: "Lint", status: "running", duration: "..." },
      { name: "Typecheck", status: "running", duration: "..." },
      { name: "Build", status: "running", duration: "..." },
    ],
  };

  useCodingStore.getState().upsertBlock(prMsgId, prCard);
  await orch.sleep(runId, 520);
  if (orch.isCancelled(runId)) return;

  useCodingStore.getState().updateBlock<PrStatusBlock>(prMsgId, "d6-pr-card", (b) => ({
    ...b,
    checks: [
      { name: "Lint", status: "passed", duration: "11s" },
      { name: "Typecheck", status: "passed", duration: "18s" },
      { name: "Build", status: "passed", duration: "34s" },
    ],
  }));

  useCodingStore.getState().appendTerminalLine({
    id: "d6-t2",
    text: "✓ PR #418 opened: Lint ✓ · Typecheck ✓ · Build ✓ (ready to merge)",
    kind: "success",
    timestamp: clock(),
  });

  useCodingStore.getState().setLiveSteps([
    { id: "p1", title: "Generate multi-tenant SQL & tenantGuard diff", status: "done" },
    { id: "p2", title: "Verify destructive safety gate with operator", status: "done" },
    { id: "p3", title: "Push PR #418 & verify CI checks", status: "done" },
  ]);

  orch.captureFrame("PR #418 Opened — All CI Checks Passed");
  orch.complete(runId);
}
