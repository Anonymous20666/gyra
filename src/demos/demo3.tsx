import type { DemoMeta, SchemaTable } from "@/src/lib/demoTypes";
import { useCodingStore } from "@/src/lib/workspaceStore";
import { streamThought } from "./streamThought";

export const DEMO_3_META: DemoMeta = {
  id: "demo3",
  number: 3,
  title: "Generative UI: Tables, Charts & DB Schema Studio",
  shortTitle: "Gen-UI Tables & ERD",
  subtitle: "Sortable CSV table, interactive Recharts metrics & Postgres FK schema viewer",
  prompt: "Analyze Q4 enterprise signups & generate Postgres schema",
  badge: "Flagship",
  styleReference: "Generative UI + Schema Studio",
  iconName: "Database",
  defaultTab: "schema",
};

const SCHEMA_TABLES: SchemaTable[] = [
  {
    id: "organizations",
    name: "organizations",
    rowCount: "1,482 rows",
    x: 20,
    y: 40,
    columns: [
      { name: "id", type: "uuid", pk: true },
      { name: "name", type: "text" },
      { name: "plan_tier", type: "plan_enum", indexed: true },
      { name: "region", type: "varchar(12)" },
      { name: "created_at", type: "timestamptz" },
    ],
    ddl: `CREATE TABLE organizations (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT NOT NULL,
  plan_tier   TEXT NOT NULL CHECK (plan_tier IN ('Enterprise', 'Scale', 'Growth')),
  region      VARCHAR(12) NOT NULL DEFAULT 'us-east',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_organizations_tier ON organizations(plan_tier);`,
  },
  {
    id: "subscriptions",
    name: "subscriptions",
    rowCount: "1,482 rows",
    x: 225,
    y: 40,
    columns: [
      { name: "id", type: "uuid", pk: true },
      { name: "org_id", type: "uuid", fk: { table: "organizations", column: "id" } },
      { name: "mrr_cents", type: "integer" },
      { name: "seats", type: "integer" },
      { name: "status", type: "text" },
    ],
    ddl: `CREATE TABLE subscriptions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  mrr_cents   INTEGER NOT NULL CHECK (mrr_cents >= 0),
  seats       INTEGER NOT NULL DEFAULT 1,
  status      TEXT NOT NULL CHECK (status IN ('Active', 'Trial', 'At Risk', 'Expanded'))
);
CREATE INDEX idx_subscriptions_org ON subscriptions(org_id);`,
  },
  {
    id: "usage_events",
    name: "usage_events",
    rowCount: "4.2M rows",
    x: 430,
    y: 40,
    columns: [
      { name: "id", type: "bigint", pk: true },
      { name: "org_id", type: "uuid", fk: { table: "organizations", column: "id" } },
      { name: "subscription_id", type: "uuid", fk: { table: "subscriptions", column: "id" } },
      { name: "tokens_used", type: "bigint" },
      { name: "recorded_at", type: "timestamptz" },
    ],
    ddl: `CREATE TABLE usage_events (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  org_id          UUID NOT NULL REFERENCES organizations(id),
  subscription_id UUID NOT NULL REFERENCES subscriptions(id),
  tokens_used     BIGINT NOT NULL DEFAULT 0,
  recorded_at     TIMESTAMPTZ NOT NULL DEFAULT now()
) PARTITION BY RANGE (recorded_at);`,
  },
];

function clock(): string {
  return new Date().toTimeString().slice(0, 8);
}

export async function runDemo3(runId: number): Promise<void> {
  const store = useCodingStore.getState();
  const orch = store.orchestrator;

  store.resetWorkspace("schema", ["schema", "code", "terminal", "preview"]);

  store.pushMessage({
    id: "d3-user",
    role: "user",
    timestamp: clock(),
    tags: [{ id: "d3-tag", kind: "slash", label: "/plan" }],
    text: DEMO_3_META.prompt,
  });

  const msgId = "d3-assistant";
  store.pushMessage({
    id: msgId,
    role: "assistant",
    timestamp: clock(),
    modelLabel: "Vinsin Pro · Data & Schema",
    text: "",
    isStreaming: true,
    blocks: [],
  });

  await streamThought(
    runId,
    msgId,
    "Aggregating Q4 enterprise accounts across us-east, eu-central, eu-west, and ap-south. Rendering interactive table + Recharts telemetry instead of static markdown, and normalizing organizations, subscriptions, and range-partitioned usage_events.",
  );
  if (orch.isCancelled(runId)) return;

  await orch.streamText(
    runId,
    "Queried Q4 enterprise cohort telemetry across US, EU, and APAC regions. Below are live interactive controls (zero static markdown tables) alongside the normalized Postgres 16 ERD in the Schema tab.",
    (acc) => {
      useCodingStore.getState().updateMessage(msgId, (m) => ({ ...m, text: acc }));
    },
    { baseTokPerSec: 120 },
  );
  if (orch.isCancelled(runId)) return;

  useCodingStore.getState().updateMessage(msgId, (m) => ({ ...m, isStreaming: false }));

  // 1. Live Sortable/Searchable Data Table Block
  useCodingStore.getState().upsertBlock(msgId, {
    id: "d3-table",
    type: "data_table",
    title: "Q4 Enterprise Signups & Expansion Ledger",
    subtitle: "Click column headers to sort, filter status, or export filtered rows to CSV.",
    rows: [
      { id: "r1", company: "Linear Systems", plan: "Enterprise", mrr: 24500, seats: 180, status: "Expanded", signupDate: "2026-10-04", region: "us-east" },
      { id: "r2", company: "Vanguard Robotics", plan: "Enterprise", mrr: 19200, seats: 140, status: "Active", signupDate: "2026-10-18", region: "eu-central" },
      { id: "r3", company: "Kestrel Security", plan: "Scale", mrr: 11800, seats: 75, status: "Active", signupDate: "2026-11-02", region: "us-west" },
      { id: "r4", company: "Polaris FinTech", plan: "Enterprise", mrr: 31400, seats: 220, status: "Expanded", signupDate: "2026-11-11", region: "eu-west" },
      { id: "r5", company: "Helios Biotech", plan: "Scale", mrr: 8600, seats: 54, status: "At Risk", signupDate: "2026-11-19", region: "us-east" },
      { id: "r6", company: "Meridian Cloud", plan: "Enterprise", mrr: 16900, seats: 115, status: "Active", signupDate: "2026-11-27", region: "ap-south" },
      { id: "r7", company: "Cinder AI", plan: "Growth", mrr: 5400, seats: 36, status: "Trial", signupDate: "2026-12-01", region: "us-west" },
    ],
  });
  orch.captureFrame("Streamed Interactive Q4 Data Table");

  await orch.sleep(runId, 380);
  if (orch.isCancelled(runId)) return;

  // 2. Live Interactive Chart Block (MRR / Churn / NRR)
  useCodingStore.getState().upsertBlock(msgId, {
    id: "d3-chart",
    type: "live_chart",
    title: "Q4 Cohort Revenue & Retention Curve",
    subtitle: "Toggle MRR, Churn, or NRR and switch between Area / Bar geometry.",
    data: [
      { month: "Jul", mrr: 134000, churn: 2.3, nrr: 114 },
      { month: "Aug", mrr: 149500, churn: 2.0, nrr: 116 },
      { month: "Sep", mrr: 168200, churn: 1.8, nrr: 119 },
      { month: "Oct", mrr: 194800, churn: 1.5, nrr: 122 },
      { month: "Nov", mrr: 221400, churn: 1.3, nrr: 125 },
      { month: "Dec", mrr: 254900, churn: 1.1, nrr: 129 },
    ],
  });
  orch.captureFrame("Streamed Interactive Revenue Chart");

  await orch.sleep(runId, 360);
  if (orch.isCancelled(runId)) return;

  // 3. Populate Schema ERD Studio & SQL migration file
  useCodingStore.getState().setSchemaState(() => ({
    tables: SCHEMA_TABLES,
    selectedTableId: "subscriptions",
  }));

  const fullSql = SCHEMA_TABLES.map((t) => t.ddl).join("\n\n");
  useCodingStore.getState().upsertFile({
    path: "db/migrations/20261203_enterprise_billing.sql",
    language: "sql",
    content: fullSql,
    additions: fullSql.split("\n").length,
    modified: true,
  });
  useCodingStore.getState().setActiveFilePath("db/migrations/20261203_enterprise_billing.sql");

  useCodingStore.getState().appendTerminalLine({
    id: "d3-t1",
    text: "$ pg_validate db/migrations/20261203_enterprise_billing.sql",
    kind: "cmd",
    timestamp: clock(),
  });
  useCodingStore.getState().appendTerminalLine({
    id: "d3-t2",
    text: "✓ Validated 3 tables, 3 foreign keys, 2 B-tree indexes, 1 range partition",
    kind: "success",
    timestamp: clock(),
  });

  orch.captureFrame("Postgres 16 ERD & DDL Ready");
  orch.complete(runId);
}
