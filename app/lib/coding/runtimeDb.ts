import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { AgentRun } from "@/app/design-lab/data/prototypeEngine";
import { VPS_WORKSPACES_ROOT, sanitizeConversationId, sanitizeProjectSlug } from "./vpsFs";

export type DurableTaskStatus =
  | "queued"
  | "running"
  | "waiting_approval"
  | "completed"
  | "failed"
  | "cancelled";

export type PreviewLifecycleState =
  | "stopped"
  | "starting"
  | "ready"
  | "active"
  | "idle"
  | "suspending"
  | "suspended"
  | "restarting"
  | "failed";

export type SandboxLifecycleState =
  | "active"
  | "idle"
  | "suspending"
  | "suspended"
  | "restoring";

export interface DurableAgentTaskRecord {
  id: string;
  clientRequestId: string;
  userId: string;
  conversationId: string;
  projectSlug: string;
  prompt: string;
  mode: string;
  autonomy: string;
  modelId: string;
  modelLabel: string;
  status: DurableTaskStatus;
  executionPhase: string;
  lastSeq: number;
  snapshot: AgentRun | null;
  checkpoint: Record<string, unknown> | null;
  workerPid: number | null;
  heartbeatAt: number;
  errorMessage: string | null;
  createdAt: number;
  updatedAt: number;
  completedAt: number | null;
}

export interface DurableTaskEventRecord {
  taskId: string;
  seq: number;
  eventType: string;
  payload: Record<string, unknown>;
  createdAt: number;
}

export interface DurableToolOpRecord {
  id: string;
  taskId: string;
  toolName: string;
  projectSlug: string;
  argsHash: string;
  idempotent: boolean;
  status: "started" | "completed" | "failed" | "interrupted_unknown";
  resultSummary: string | null;
  startedAt: number;
  finishedAt: number | null;
}

export interface DurableTerminalJobRecord {
  id: string;
  clientRequestId: string;
  projectSlug: string;
  conversationId: string;
  cwd: string;
  userId: string;
  command: string;
  status: "running" | "completed" | "failed" | "cancelled";
  pid: number | null;
  exitCode: number | null;
  outputText: string;
  lastSeq: number;
  startedAt: number;
  endedAt: number | null;
}

export interface DurableTerminalEventRecord {
  jobId: string;
  seq: number;
  stream: "stdout" | "stderr" | "system" | "exit";
  text: string;
  createdAt: number;
}

export interface DurableSandboxLeaseRecord {
  projectSlug: string;
  sandboxState: SandboxLifecycleState;
  previewState: PreviewLifecycleState;
  previewCommand: string | null;
  previewPort: number | null;
  previewPid: number | null;
  previewHttpStatus: number | null;
  previewStartedAt: number | null;
  previewLastActivityAt: number | null;
  previewLeaseMs: number;
  previewExpiresAt: number | null;
  previewLogs: string[];
  previewError: string | null;
  lastWorkspaceActivityAt: number;
  suspendedAt: number | null;
  updatedAt: number;
}

export const DEFAULT_PREVIEW_LEASE_MS = Math.max(
  1_000,
  Number(process.env.GYRA_PREVIEW_LEASE_MS || 20 * 60 * 1000),
);

interface SqliteStatement {
  run: (...params: unknown[]) => { changes?: number; lastInsertRowid?: number };
  get: (...params: unknown[]) => Record<string, unknown> | undefined;
  all: (...params: unknown[]) => Array<Record<string, unknown>>;
}

interface SqliteDatabaseLike {
  exec: (sql: string) => void;
  prepare: (sql: string) => SqliteStatement;
  close?: () => void;
}

declare global {
  // eslint-disable-next-line no-var
  var __gyraRuntimeDb: SqliteDatabaseLike | undefined;
}

const RUNTIME_DIR = path.join(VPS_WORKSPACES_ROOT, ".gyra-runtime");
const RUNTIME_DB_PATH = path.join(RUNTIME_DIR, "runtime.db");

function openRuntimeDb(): SqliteDatabaseLike {
  if (globalThis.__gyraRuntimeDb) {
    return globalThis.__gyraRuntimeDb;
  }

  fs.mkdirSync(/*turbopackIgnore: true*/ RUNTIME_DIR, { recursive: true });
  // Load Node 22 built-in SQLite via process.getBuiltinModule so Next.js webpack never rewrites `node:sqlite`
  const getBuiltin = (process as unknown as {
    getBuiltinModule?: (id: string) => unknown;
  }).getBuiltinModule;
  const sqliteMod = (getBuiltin ? getBuiltin("node:sqlite") : null) as {
    DatabaseSync: new (filename: string) => SqliteDatabaseLike;
  } | null;
  if (!sqliteMod?.DatabaseSync) {
    throw new Error("Node 22 built-in node:sqlite module is unavailable in this runtime.");
  }
  const db = new sqliteMod.DatabaseSync(RUNTIME_DB_PATH);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS agent_tasks (
      id TEXT PRIMARY KEY,
      client_request_id TEXT UNIQUE NOT NULL,
      user_id TEXT NOT NULL DEFAULT '',
      conversation_id TEXT NOT NULL DEFAULT '',
      project_slug TEXT NOT NULL,
      prompt TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'build',
      autonomy TEXT NOT NULL DEFAULT 'balanced',
      model_id TEXT NOT NULL DEFAULT '',
      model_label TEXT NOT NULL DEFAULT 'Vinsin Max',
      status TEXT NOT NULL DEFAULT 'running',
      execution_phase TEXT NOT NULL DEFAULT 'active',
      last_seq INTEGER NOT NULL DEFAULT 0,
      snapshot_json TEXT,
      checkpoint_json TEXT,
      worker_pid INTEGER,
      heartbeat_at INTEGER NOT NULL,
      error_message TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      completed_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_agent_tasks_conv ON agent_tasks(conversation_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_agent_tasks_proj ON agent_tasks(project_slug, status, updated_at DESC);

    CREATE TABLE IF NOT EXISTS task_events (
      task_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      event_type TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (task_id, seq)
    );
    CREATE INDEX IF NOT EXISTS idx_task_events_tail ON task_events(task_id, seq ASC);

    CREATE TABLE IF NOT EXISTS tool_operations (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      project_slug TEXT NOT NULL,
      args_hash TEXT NOT NULL,
      idempotent INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'started',
      result_summary TEXT,
      started_at INTEGER NOT NULL,
      finished_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_tool_ops_task ON tool_operations(task_id, started_at ASC);

    CREATE TABLE IF NOT EXISTS terminal_jobs (
      id TEXT PRIMARY KEY,
      client_request_id TEXT UNIQUE NOT NULL,
      project_slug TEXT NOT NULL,
      user_id TEXT NOT NULL DEFAULT '',
      command TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'running',
      pid INTEGER,
      exit_code INTEGER,
      output_text TEXT NOT NULL DEFAULT '',
      last_seq INTEGER NOT NULL DEFAULT 0,
      started_at INTEGER NOT NULL,
      ended_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_terminal_jobs_proj ON terminal_jobs(project_slug, started_at DESC);

    CREATE TABLE IF NOT EXISTS terminal_events (
      job_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      stream TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (job_id, seq)
    );

    CREATE TABLE IF NOT EXISTS sandbox_leases (
      project_slug TEXT PRIMARY KEY,
      sandbox_state TEXT NOT NULL DEFAULT 'active',
      preview_state TEXT NOT NULL DEFAULT 'stopped',
      preview_command TEXT,
      preview_port INTEGER,
      preview_pid INTEGER,
      preview_http_status INTEGER,
      preview_started_at INTEGER,
      preview_last_activity_at INTEGER,
      preview_lease_ms INTEGER NOT NULL DEFAULT 1200000,
      preview_expires_at INTEGER,
      preview_logs_json TEXT NOT NULL DEFAULT '[]',
      preview_error TEXT,
      last_workspace_activity_at INTEGER NOT NULL,
      suspended_at INTEGER,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS conversation_digests (
      conversation_id TEXT PRIMARY KEY,
      entries_json TEXT NOT NULL DEFAULT '[]',
      turn_count INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_events (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL DEFAULT '',
      conversation_id TEXT NOT NULL DEFAULT '',
      project_slug TEXT NOT NULL DEFAULT '',
      user_id TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL,
      action TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ok',
      summary TEXT NOT NULL DEFAULT '',
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_audit_events_proj_time ON audit_events(project_slug, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_events_task_time ON audit_events(task_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_events_cat_time ON audit_events(category, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_events_user_time ON audit_events(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS task_usage (
      task_id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL DEFAULT '',
      project_slug TEXT NOT NULL DEFAULT '',
      prompt_tokens INTEGER NOT NULL DEFAULT 0,
      completion_tokens INTEGER NOT NULL DEFAULT 0,
      total_tokens INTEGER NOT NULL DEFAULT 0,
      source TEXT NOT NULL DEFAULT 'estimated',
      estimated_cost_usd REAL NOT NULL DEFAULT 0,
      tool_calls INTEGER NOT NULL DEFAULT 0,
      steps_used INTEGER NOT NULL DEFAULT 0,
      budget_exhausted INTEGER NOT NULL DEFAULT 0,
      budget_reason TEXT,
      by_model_json TEXT NOT NULL DEFAULT '[]',
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_task_usage_conv ON task_usage(conversation_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_task_usage_proj ON task_usage(project_slug, updated_at DESC);
  `);

  // Safe idempotent schema migrations preserving all existing workspace/task history
  ensureColumn(db, "terminal_jobs", "conversation_id", "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, "terminal_jobs", "cwd", "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, "conversation_digests", "user_id", "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, "task_usage", "user_id", "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, "sandbox_leases", "owner_user_id", "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, "sandbox_leases", "conversation_id", "TEXT NOT NULL DEFAULT ''");
  try {
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_terminal_jobs_conv ON terminal_jobs(conversation_id, started_at DESC);
      CREATE INDEX IF NOT EXISTS idx_tool_ops_dedup ON tool_operations(task_id, tool_name, args_hash);
      CREATE INDEX IF NOT EXISTS idx_task_usage_user ON task_usage(user_id, updated_at DESC);
    `);
  } catch {
    // non-fatal
  }

  globalThis.__gyraRuntimeDb = db;
  return db;
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string" || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapTaskRow(row: Record<string, unknown>): DurableAgentTaskRecord {
  return {
    id: String(row.id),
    clientRequestId: String(row.client_request_id),
    userId: String(row.user_id ?? ""),
    conversationId: String(row.conversation_id ?? ""),
    projectSlug: String(row.project_slug),
    prompt: String(row.prompt),
    mode: String(row.mode ?? "build"),
    autonomy: String(row.autonomy ?? "balanced"),
    modelId: String(row.model_id ?? ""),
    modelLabel: String(row.model_label ?? "Vinsin Max"),
    status: String(row.status) as DurableTaskStatus,
    executionPhase: String(row.execution_phase ?? "active"),
    lastSeq: Number(row.last_seq ?? 0),
    snapshot: safeJsonParse<AgentRun | null>(row.snapshot_json, null),
    checkpoint: safeJsonParse<Record<string, unknown> | null>(row.checkpoint_json, null),
    workerPid: typeof row.worker_pid === "number" ? row.worker_pid : null,
    heartbeatAt: Number(row.heartbeat_at ?? 0),
    errorMessage: typeof row.error_message === "string" ? row.error_message : null,
    createdAt: Number(row.created_at ?? 0),
    updatedAt: Number(row.updated_at ?? 0),
    completedAt: typeof row.completed_at === "number" ? row.completed_at : null,
  };
}

function ensureColumn(db: SqliteDatabaseLike, table: string, column: string, definition: string): void {
  try {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all();
    if (!cols.some((c: Record<string, unknown>) => String(c.name) === column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  } catch {
    // non-fatal on read-only/existing migration
  }
}

function mapTerminalJobRow(row: Record<string, unknown>): DurableTerminalJobRecord {
  return {
    id: String(row.id),
    clientRequestId: String(row.client_request_id),
    projectSlug: String(row.project_slug),
    conversationId: String(row.conversation_id ?? ""),
    cwd: String(row.cwd ?? ""),
    userId: String(row.user_id ?? ""),
    command: String(row.command),
    status: String(row.status) as DurableTerminalJobRecord["status"],
    pid: typeof row.pid === "number" ? row.pid : null,
    exitCode: typeof row.exit_code === "number" ? row.exit_code : null,
    outputText: String(row.output_text ?? ""),
    lastSeq: Number(row.last_seq ?? 0),
    startedAt: Number(row.started_at ?? 0),
    endedAt: typeof row.ended_at === "number" ? row.ended_at : null,
  };
}

function mapSandboxLeaseRow(row: Record<string, unknown>): DurableSandboxLeaseRecord {
  return {
    projectSlug: String(row.project_slug),
    sandboxState: String(row.sandbox_state) as SandboxLifecycleState,
    previewState: String(row.preview_state) as PreviewLifecycleState,
    previewCommand: typeof row.preview_command === "string" ? row.preview_command : null,
    previewPort: typeof row.preview_port === "number" ? row.preview_port : null,
    previewPid: typeof row.preview_pid === "number" ? row.preview_pid : null,
    previewHttpStatus: typeof row.preview_http_status === "number" ? row.preview_http_status : null,
    previewStartedAt: typeof row.preview_started_at === "number" ? row.preview_started_at : null,
    previewLastActivityAt:
      typeof row.preview_last_activity_at === "number" ? row.preview_last_activity_at : null,
    previewLeaseMs: Number(row.preview_lease_ms ?? DEFAULT_PREVIEW_LEASE_MS),
    previewExpiresAt: typeof row.preview_expires_at === "number" ? row.preview_expires_at : null,
    previewLogs: safeJsonParse<string[]>(row.preview_logs_json, []),
    previewError: typeof row.preview_error === "string" ? row.preview_error : null,
    lastWorkspaceActivityAt: Number(row.last_workspace_activity_at ?? Date.now()),
    suspendedAt: typeof row.suspended_at === "number" ? row.suspended_at : null,
    updatedAt: Number(row.updated_at ?? Date.now()),
  };
}

export function createOrGetDurableAgentTask(input: {
  taskId?: string;
  clientRequestId?: string;
  userId?: string;
  conversationId?: string;
  projectSlug: string;
  prompt: string;
  mode: string;
  autonomy: string;
  modelId: string;
  modelLabel: string;
  initialSnapshot: AgentRun;
}): { task: DurableAgentTaskRecord; deduplicated: boolean } {
  const db = openRuntimeDb();
  const slug = sanitizeProjectSlug(input.projectSlug);
  const convId = sanitizeConversationId(input.conversationId) || `conv-${slug}`;
  const reqId = (input.clientRequestId || "").trim() || `req-${crypto.randomUUID()}`;

  const existing = db
    .prepare("SELECT * FROM agent_tasks WHERE client_request_id = ?")
    .get(reqId);
  if (existing) {
    return { task: mapTaskRow(existing), deduplicated: true };
  }

  const now = Date.now();
  const id = (input.taskId || "").trim() || `task-${now}-${crypto.randomBytes(4).toString("hex")}`;
  const snapshotWithIds: AgentRun = {
    ...input.initialSnapshot,
    id,
  };

  try {
    db.prepare(
      `INSERT INTO agent_tasks (
        id, client_request_id, user_id, conversation_id, project_slug, prompt,
        mode, autonomy, model_id, model_label, status, execution_phase,
        last_seq, snapshot_json, checkpoint_json, worker_pid, heartbeat_at,
        error_message, created_at, updated_at, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      reqId,
      input.userId || "",
      convId,
      slug,
      input.prompt,
      input.mode,
      input.autonomy,
      input.modelId,
      input.modelLabel,
      "running",
      "active",
      0,
      JSON.stringify(snapshotWithIds),
      JSON.stringify({ stepCount: 0, completedToolIds: [] }),
      process.pid,
      now,
      null,
      now,
      now,
      null,
    );
  } catch {
    // Concurrent duplicate client_request_id race — return authoritative row
    const race = db
      .prepare("SELECT * FROM agent_tasks WHERE client_request_id = ?")
      .get(reqId);
    if (race) {
      return { task: mapTaskRow(race), deduplicated: true };
    }
    throw new Error("Failed to insert durable agent task.");
  }

  touchSandboxWorkspaceActivity(slug);
  const row = db.prepare("SELECT * FROM agent_tasks WHERE id = ?").get(id);
  return { task: mapTaskRow(row!), deduplicated: false };
}

export function getDurableAgentTask(taskId: string): DurableAgentTaskRecord | null {
  const db = openRuntimeDb();
  const row = db.prepare("SELECT * FROM agent_tasks WHERE id = ?").get(taskId);
  return row ? mapTaskRow(row) : null;
}

export function getDurableAgentTaskByRequestId(
  clientRequestId: string,
): DurableAgentTaskRecord | null {
  if (!clientRequestId.trim()) return null;
  const db = openRuntimeDb();
  const row = db
    .prepare("SELECT * FROM agent_tasks WHERE client_request_id = ?")
    .get(clientRequestId.trim());
  return row ? mapTaskRow(row) : null;
}

export function appendDurableTaskEvent(
  taskId: string,
  event: Record<string, unknown>,
  snapshot?: AgentRun | null,
  statusPatch?: {
    status?: DurableTaskStatus;
    executionPhase?: string;
    errorMessage?: string | null;
    completed?: boolean;
    checkpoint?: Record<string, unknown>;
  },
): { seq: number; event: Record<string, unknown> } {
  const db = openRuntimeDb();
  const now = Date.now();
  const cur = db
    .prepare("SELECT last_seq, status, execution_phase, error_message, completed_at FROM agent_tasks WHERE id = ?")
    .get(taskId);
  const nextSeq = Number(cur?.last_seq ?? 0) + 1;
  const enrichedEvent: Record<string, unknown> = {
    timestamp: now,
    ...event,
    taskId,
    seq: nextSeq,
  };

  db.prepare(
    `INSERT INTO task_events (task_id, seq, event_type, payload_json, created_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(
    taskId,
    nextSeq,
    String(event.type ?? "CUSTOM"),
    JSON.stringify(enrichedEvent),
    now,
  );

  const nextStatus = statusPatch?.status ?? String(cur?.status ?? "running");
  const nextPhase = statusPatch?.executionPhase ?? String(cur?.execution_phase ?? "active");
  const nextErr =
    statusPatch?.errorMessage !== undefined
      ? statusPatch.errorMessage
      : (cur?.error_message as string | null) ?? null;
  const nextCompletedAt = statusPatch?.completed
    ? now
    : (cur?.completed_at as number | null) ?? null;

  if (snapshot && statusPatch?.checkpoint) {
    db.prepare(
      `UPDATE agent_tasks
       SET last_seq = ?, snapshot_json = ?, checkpoint_json = ?, status = ?, execution_phase = ?,
           error_message = ?, heartbeat_at = ?, updated_at = ?, completed_at = ?
       WHERE id = ?`,
    ).run(
      nextSeq,
      JSON.stringify(snapshot),
      JSON.stringify(statusPatch.checkpoint),
      nextStatus,
      nextPhase,
      nextErr,
      now,
      now,
      nextCompletedAt,
      taskId,
    );
  } else if (snapshot) {
    db.prepare(
      `UPDATE agent_tasks
       SET last_seq = ?, snapshot_json = ?, status = ?, execution_phase = ?,
           error_message = ?, heartbeat_at = ?, updated_at = ?, completed_at = ?
       WHERE id = ?`,
    ).run(
      nextSeq,
      JSON.stringify(snapshot),
      nextStatus,
      nextPhase,
      nextErr,
      now,
      now,
      nextCompletedAt,
      taskId,
    );
  } else {
    db.prepare(
      `UPDATE agent_tasks
       SET last_seq = ?, status = ?, execution_phase = ?,
           error_message = ?, heartbeat_at = ?, updated_at = ?, completed_at = ?
       WHERE id = ?`,
    ).run(
      nextSeq,
      nextStatus,
      nextPhase,
      nextErr,
      now,
      now,
      nextCompletedAt,
      taskId,
    );
  }

  return { seq: nextSeq, event: enrichedEvent };
}

export function updateTaskHeartbeat(taskId: string): void {
  const db = openRuntimeDb();
  const now = Date.now();
  db.prepare("UPDATE agent_tasks SET heartbeat_at = ?, updated_at = ? WHERE id = ?").run(
    now,
    now,
    taskId,
  );
}

export function getDurableTaskEventsAfter(
  taskId: string,
  afterSeq = 0,
  limit = 600,
): DurableTaskEventRecord[] {
  const db = openRuntimeDb();
  const rows = db
    .prepare(
      `SELECT task_id, seq, event_type, payload_json, created_at
       FROM task_events
       WHERE task_id = ? AND seq > ?
       ORDER BY seq ASC
       LIMIT ?`,
    )
    .all(taskId, Math.max(0, afterSeq), Math.max(1, Math.min(2000, limit)));

  return rows.map((r) => ({
    taskId: String(r.task_id),
    seq: Number(r.seq),
    eventType: String(r.event_type),
    payload: safeJsonParse<Record<string, unknown>>(r.payload_json, {}),
    createdAt: Number(r.created_at),
  }));
}

export function listConversationTasks(params: {
  conversationId?: string;
  projectSlug?: string;
  userId?: string;
  limit?: number;
  offset?: number;
}): { tasks: DurableAgentTaskRecord[]; total: number } {
  const db = openRuntimeDb();
  const limit = Math.max(1, Math.min(50, params.limit ?? 12));
  const offset = Math.max(0, params.offset ?? 0);
  const convId = sanitizeConversationId(params.conversationId);
  const slug = params.projectSlug ? sanitizeProjectSlug(params.projectSlug) : "";
  const uid = params.userId || "";

  let where = "1 = 1";
  const args: unknown[] = [];
  if (convId) {
    where += " AND conversation_id = ?";
    args.push(convId);
  }
  if (slug) {
    where += " AND project_slug = ?";
    args.push(slug);
  }
  if (uid) {
    where += " AND user_id = ?";
    args.push(uid);
  }

  const totalRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM agent_tasks WHERE ${where}`)
    .get(...args);
  const rows = db
    .prepare(
      `SELECT * FROM agent_tasks WHERE ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    )
    .all(...args, limit, offset);

  return {
    tasks: rows.map(mapTaskRow),
    total: Number(totalRow?.cnt ?? 0),
  };
}

export function hasActiveAgentTaskForProject(rawSlug: string): boolean {
  const db = openRuntimeDb();
  const slug = sanitizeProjectSlug(rawSlug);
  const row = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM agent_tasks
       WHERE project_slug = ? AND status IN ('queued', 'running', 'waiting_approval')`,
    )
    .get(slug);
  return Number(row?.cnt ?? 0) > 0;
}

export function recordDurableToolOpStart(input: {
  id: string;
  taskId: string;
  toolName: string;
  projectSlug: string;
  args: Record<string, unknown>;
  idempotent: boolean;
}): void {
  const db = openRuntimeDb();
  const hash = crypto
    .createHash("sha256")
    .update(JSON.stringify(input.args ?? {}))
    .digest("hex")
    .slice(0, 16);
  db.prepare(
    `INSERT OR REPLACE INTO tool_operations (
      id, task_id, tool_name, project_slug, args_hash, idempotent, status, result_summary, started_at, finished_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'started', NULL, ?, NULL)`,
  ).run(
    input.id,
    input.taskId,
    input.toolName,
    sanitizeProjectSlug(input.projectSlug),
    hash,
    input.idempotent ? 1 : 0,
    Date.now(),
  );
}

export function recordDurableToolOpFinish(input: {
  id: string;
  ok: boolean;
  resultSummary: string;
}): void {
  const db = openRuntimeDb();
  db.prepare(
    `UPDATE tool_operations SET status = ?, result_summary = ?, finished_at = ? WHERE id = ?`,
  ).run(
    input.ok ? "completed" : "failed",
    input.resultSummary.slice(0, 500),
    Date.now(),
    input.id,
  );
}

export function hashToolArgs(args: unknown): string {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(args ?? {}))
    .digest("hex")
    .slice(0, 16);
}

/**
 * Checks whether an identical non-idempotent tool operation already completed
 * inside this durable task (prevents duplicate execution across fallback/retry).
 */
export function findCompletedToolOp(
  taskId: string,
  toolName: string,
  args: unknown,
): DurableToolOpRecord | null {
  if (!taskId || !toolName) return null;
  const db = openRuntimeDb();
  const hash = hashToolArgs(args);
  const r = db
    .prepare(
      `SELECT * FROM tool_operations
       WHERE task_id = ? AND tool_name = ? AND args_hash = ? AND status = 'completed'
       ORDER BY finished_at DESC LIMIT 1`,
    )
    .get(taskId, toolName, hash);
  if (!r) return null;
  return {
    id: String(r.id),
    taskId: String(r.task_id),
    toolName: String(r.tool_name),
    projectSlug: String(r.project_slug),
    argsHash: String(r.args_hash),
    idempotent: Boolean(r.idempotent),
    status: String(r.status) as DurableToolOpRecord["status"],
    resultSummary: typeof r.result_summary === "string" ? r.result_summary : null,
    startedAt: Number(r.started_at),
    finishedAt: typeof r.finished_at === "number" ? r.finished_at : null,
  };
}

/**
 * Prunes raw high-frequency token events from older completed tasks while keeping
 * their persisted final snapshot_json intact so runtime.db stays fast and bounded.
 */
export function pruneCompletedTaskEvents(keepRecentTasks = 40): number {
  const db = openRuntimeDb();
  try {
    const oldTasks = db
      .prepare(
        `SELECT id FROM agent_tasks
         WHERE status IN ('completed', 'failed', 'cancelled')
         ORDER BY completed_at DESC
         LIMIT -1 OFFSET ?`,
      )
      .all(Math.max(10, keepRecentTasks));
    let removed = 0;
    const delStmt = db.prepare("DELETE FROM task_events WHERE task_id = ?");
    for (const row of oldTasks) {
      const res = delStmt.run(String(row.id));
      removed += Number(res.changes ?? 0);
    }
    return removed;
  } catch {
    return 0;
  }
}

export function listTaskToolOperations(taskId: string): DurableToolOpRecord[] {
  const db = openRuntimeDb();
  const rows = db
    .prepare("SELECT * FROM tool_operations WHERE task_id = ? ORDER BY started_at ASC")
    .all(taskId);
  return rows.map((r) => ({
    id: String(r.id),
    taskId: String(r.task_id),
    toolName: String(r.tool_name),
    projectSlug: String(r.project_slug),
    argsHash: String(r.args_hash),
    idempotent: Boolean(r.idempotent),
    status: String(r.status) as DurableToolOpRecord["status"],
    resultSummary: typeof r.result_summary === "string" ? r.result_summary : null,
    startedAt: Number(r.started_at),
    finishedAt: typeof r.finished_at === "number" ? r.finished_at : null,
  }));
}

function isPidAlive(pid: number | null): boolean {
  if (!pid || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Runs on worker daemon boot to safely recover any orphaned tasks/terminal jobs
 * whose worker process exited unexpectedly. Records `interrupted_unknown` on any
 * in-flight non-idempotent tool operations so nothing is silently lost or duplicated.
 */
export function recoverOrphanedTasksOnBoot(currentPid: number): {
  recoveredTasks: number;
  recoveredTerminals: number;
} {
  const db = openRuntimeDb();
  const runningTasks = db
    .prepare("SELECT * FROM agent_tasks WHERE status IN ('queued', 'running')")
    .all()
    .map(mapTaskRow);

  let recoveredTasks = 0;
  for (const task of runningTasks) {
    if (task.workerPid && task.workerPid !== currentPid && isPidAlive(task.workerPid)) {
      continue;
    }
    const inFlightOps = listTaskToolOperations(task.id).filter((op) => op.status === "started");
    const nonIdempotentInFlight = inFlightOps.filter((op) => !op.idempotent);
    for (const op of inFlightOps) {
      db.prepare(
        "UPDATE tool_operations SET status = 'interrupted_unknown', result_summary = ?, finished_at = ? WHERE id = ?",
      ).run("Worker restarted while tool operation was in progress.", Date.now(), op.id);
    }

    const reason =
      nonIdempotentInFlight.length > 0
        ? `Worker restarted during non-idempotent tool operation (${nonIdempotentInFlight.map((o) => o.toolName).join(", ")}). Previous completed steps are preserved; click Retry to safely inspect state and continue.`
        : "Agent worker restarted while this task was active. Completed steps and file changes are preserved; click Retry to continue cleanly.";

    const nextSnap: AgentRun | null = task.snapshot
      ? {
          ...task.snapshot,
          status: "error",
          errorMessage: reason,
        }
      : null;

    appendDurableTaskEvent(
      task.id,
      {
        type: "RUN_ERROR",
        recoverable: true,
        workerRestarted: true,
        message: reason,
      },
      nextSnap,
      {
        status: "failed",
        executionPhase: "failed",
        errorMessage: reason,
        completed: true,
      },
    );
    recoveredTasks += 1;
  }

  const runningTerms = db
    .prepare("SELECT * FROM terminal_jobs WHERE status = 'running'")
    .all()
    .map(mapTerminalJobRow);
  let recoveredTerminals = 0;
  for (const job of runningTerms) {
    if (isPidAlive(job.pid)) continue;
    finishDurableTerminalJob(job.id, -1, "\n[Vinsin Runtime] Command process exited during worker restart.");
    recoveredTerminals += 1;
  }

  return { recoveredTasks, recoveredTerminals };
}

/* ==================== DURABLE TERMINAL JOBS ==================== */

export function createOrGetDurableTerminalJob(input: {
  clientRequestId?: string;
  projectSlug: string;
  conversationId?: string;
  cwd?: string;
  userId?: string;
  command: string;
}): { job: DurableTerminalJobRecord; deduplicated: boolean } {
  const db = openRuntimeDb();
  const slug = sanitizeProjectSlug(input.projectSlug);
  const convId = sanitizeConversationId(input.conversationId);
  const cwd = (input.cwd || "").trim().replace(/^\/+/, "").slice(0, 200);
  const reqId = (input.clientRequestId || "").trim() || `term-${crypto.randomUUID()}`;

  const existing = db
    .prepare("SELECT * FROM terminal_jobs WHERE client_request_id = ?")
    .get(reqId);
  if (existing) {
    return { job: mapTerminalJobRow(existing), deduplicated: true };
  }

  const now = Date.now();
  const id = `tjob-${now}-${crypto.randomBytes(3).toString("hex")}`;
  db.prepare(
    `INSERT INTO terminal_jobs (
      id, client_request_id, project_slug, conversation_id, cwd, user_id, command, status, pid, exit_code, output_text, last_seq, started_at, ended_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'running', NULL, NULL, '', 0, ?, NULL)`,
  ).run(id, reqId, slug, convId, cwd, input.userId || "", input.command, now);

  touchSandboxWorkspaceActivity(slug);
  const row = db.prepare("SELECT * FROM terminal_jobs WHERE id = ?").get(id);
  return { job: mapTerminalJobRow(row!), deduplicated: false };
}

export function cancelDurableTerminalJob(jobId: string, note = "\n[Stopped by user]\n"): DurableTerminalJobRecord | null {
  const db = openRuntimeDb();
  const row = db.prepare("SELECT * FROM terminal_jobs WHERE id = ?").get(jobId);
  if (!row) return null;
  const job = mapTerminalJobRow(row);
  if (job.pid) {
    try {
      process.kill(-job.pid, "SIGTERM");
    } catch {
      try {
        process.kill(job.pid, "SIGTERM");
      } catch {
        // already exited
      }
    }
  }
  const now = Date.now();
  const nextSeq = job.lastSeq + 1;
  const nextOut = `${job.outputText}${note}`.slice(-64_000);
  db.prepare(
    "INSERT INTO terminal_events (job_id, seq, stream, text, created_at) VALUES (?, ?, 'exit', ?, ?)",
  ).run(jobId, nextSeq, JSON.stringify({ exitCode: 130, cancelled: true }), now);
  db.prepare(
    "UPDATE terminal_jobs SET status = 'cancelled', exit_code = 130, output_text = ?, last_seq = ?, ended_at = ? WHERE id = ?",
  ).run(nextOut, nextSeq, now, jobId);
  const updated = db.prepare("SELECT * FROM terminal_jobs WHERE id = ?").get(jobId);
  return updated ? mapTerminalJobRow(updated) : null;
}

export function setDurableTerminalJobPid(jobId: string, pid: number | null): void {
  const db = openRuntimeDb();
  db.prepare("UPDATE terminal_jobs SET pid = ? WHERE id = ?").run(pid, jobId);
}

export function appendDurableTerminalChunk(
  jobId: string,
  stream: "stdout" | "stderr" | "system",
  text: string,
): number {
  const db = openRuntimeDb();
  const now = Date.now();
  const cur = db
    .prepare("SELECT last_seq, output_text FROM terminal_jobs WHERE id = ?")
    .get(jobId);
  const nextSeq = Number(cur?.last_seq ?? 0) + 1;
  const nextOutput = `${String(cur?.output_text ?? "")}${text}`.slice(-64_000);

  db.prepare(
    "INSERT INTO terminal_events (job_id, seq, stream, text, created_at) VALUES (?, ?, ?, ?, ?)",
  ).run(jobId, nextSeq, stream, text, now);

  db.prepare("UPDATE terminal_jobs SET last_seq = ?, output_text = ? WHERE id = ?").run(
    nextSeq,
    nextOutput,
    jobId,
  );
  return nextSeq;
}

export function finishDurableTerminalJob(
  jobId: string,
  exitCode: number,
  extraSystemNote?: string,
): number {
  const db = openRuntimeDb();
  const now = Date.now();
  const cur = db
    .prepare("SELECT last_seq, output_text FROM terminal_jobs WHERE id = ?")
    .get(jobId);
  const nextSeq = Number(cur?.last_seq ?? 0) + 1;
  const nextOut = extraSystemNote
    ? `${String(cur?.output_text ?? "")}${extraSystemNote}`.slice(-64_000)
    : String(cur?.output_text ?? "");
  const status = exitCode === 0 ? "completed" : "failed";

  db.prepare(
    "INSERT INTO terminal_events (job_id, seq, stream, text, created_at) VALUES (?, ?, 'exit', ?, ?)",
  ).run(jobId, nextSeq, JSON.stringify({ exitCode }), now);

  db.prepare(
    "UPDATE terminal_jobs SET status = ?, exit_code = ?, output_text = ?, last_seq = ?, ended_at = ? WHERE id = ?",
  ).run(status, exitCode, nextOut, nextSeq, now, jobId);

  return nextSeq;
}

export function getDurableTerminalJob(jobId: string): DurableTerminalJobRecord | null {
  const db = openRuntimeDb();
  const row = db.prepare("SELECT * FROM terminal_jobs WHERE id = ?").get(jobId);
  return row ? mapTerminalJobRow(row) : null;
}

export function getDurableTerminalEventsAfter(
  jobId: string,
  afterSeq = 0,
): DurableTerminalEventRecord[] {
  const db = openRuntimeDb();
  const rows = db
    .prepare(
      "SELECT job_id, seq, stream, text, created_at FROM terminal_events WHERE job_id = ? AND seq > ? ORDER BY seq ASC LIMIT 1000",
    )
    .all(jobId, Math.max(0, afterSeq));
  return rows.map((r) => ({
    jobId: String(r.job_id),
    seq: Number(r.seq),
    stream: String(r.stream) as DurableTerminalEventRecord["stream"],
    text: String(r.text),
    createdAt: Number(r.created_at),
  }));
}

export function listProjectTerminalJobs(
  rawSlug: string,
  limit = 15,
  opts?: { conversationId?: string; userId?: string },
): DurableTerminalJobRecord[] {
  const db = openRuntimeDb();
  const slug = sanitizeProjectSlug(rawSlug);
  const clauses = ["project_slug = ?"];
  const args: unknown[] = [slug];
  const convId = sanitizeConversationId(opts?.conversationId);
  if (convId && convId !== "all") {
    clauses.push("conversation_id = ?");
    args.push(convId);
  }
  if (opts?.userId) {
    clauses.push("user_id = ?");
    args.push(opts.userId);
  }
  const rows = db
    .prepare(
      `SELECT * FROM terminal_jobs WHERE ${clauses.join(" AND ")} ORDER BY started_at DESC LIMIT ?`,
    )
    .all(...args, Math.max(1, Math.min(50, limit)));
  return rows.map(mapTerminalJobRow);
}

export function hasRunningTerminalJobForProject(rawSlug: string): boolean {
  const db = openRuntimeDb();
  const slug = sanitizeProjectSlug(rawSlug);
  const row = db
    .prepare("SELECT COUNT(*) AS cnt FROM terminal_jobs WHERE project_slug = ? AND status = 'running'")
    .get(slug);
  return Number(row?.cnt ?? 0) > 0;
}

/* ==================== SANDBOX & 20-MIN PREVIEW LEASES ==================== */

export function getSandboxLease(rawSlug: string): DurableSandboxLeaseRecord | null {
  const db = openRuntimeDb();
  const slug = sanitizeProjectSlug(rawSlug);
  const row = db.prepare("SELECT * FROM sandbox_leases WHERE project_slug = ?").get(slug);
  return row ? mapSandboxLeaseRow(row) : null;
}

export function listSandboxLeases(): DurableSandboxLeaseRecord[] {
  const db = openRuntimeDb();
  const rows = db
    .prepare("SELECT * FROM sandbox_leases ORDER BY updated_at DESC")
    .all();
  return rows.map(mapSandboxLeaseRow);
}

export function upsertSandboxLease(
  rawSlug: string,
  patch: Partial<Omit<DurableSandboxLeaseRecord, "projectSlug">>,
): DurableSandboxLeaseRecord {
  const db = openRuntimeDb();
  const slug = sanitizeProjectSlug(rawSlug);
  const now = Date.now();
  const existing = getSandboxLease(slug);

  const merged: DurableSandboxLeaseRecord = {
    projectSlug: slug,
    sandboxState: patch.sandboxState ?? existing?.sandboxState ?? "active",
    previewState: patch.previewState ?? existing?.previewState ?? "stopped",
    previewCommand:
      patch.previewCommand !== undefined
        ? patch.previewCommand
        : (existing?.previewCommand ?? null),
    previewPort:
      patch.previewPort !== undefined ? patch.previewPort : (existing?.previewPort ?? null),
    previewPid:
      patch.previewPid !== undefined ? patch.previewPid : (existing?.previewPid ?? null),
    previewHttpStatus:
      patch.previewHttpStatus !== undefined
        ? patch.previewHttpStatus
        : (existing?.previewHttpStatus ?? null),
    previewStartedAt:
      patch.previewStartedAt !== undefined
        ? patch.previewStartedAt
        : (existing?.previewStartedAt ?? null),
    previewLastActivityAt:
      patch.previewLastActivityAt !== undefined
        ? patch.previewLastActivityAt
        : (existing?.previewLastActivityAt ?? null),
    previewLeaseMs:
      patch.previewLeaseMs ?? existing?.previewLeaseMs ?? DEFAULT_PREVIEW_LEASE_MS,
    previewExpiresAt:
      patch.previewExpiresAt !== undefined
        ? patch.previewExpiresAt
        : (existing?.previewExpiresAt ?? null),
    previewLogs: patch.previewLogs ?? existing?.previewLogs ?? [],
    previewError:
      patch.previewError !== undefined ? patch.previewError : (existing?.previewError ?? null),
    lastWorkspaceActivityAt:
      patch.lastWorkspaceActivityAt ?? existing?.lastWorkspaceActivityAt ?? now,
    suspendedAt:
      patch.suspendedAt !== undefined ? patch.suspendedAt : (existing?.suspendedAt ?? null),
    updatedAt: now,
  };

  db.prepare(
    `INSERT OR REPLACE INTO sandbox_leases (
      project_slug, sandbox_state, preview_state, preview_command, preview_port,
      preview_pid, preview_http_status, preview_started_at, preview_last_activity_at,
      preview_lease_ms, preview_expires_at, preview_logs_json, preview_error,
      last_workspace_activity_at, suspended_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    merged.projectSlug,
    merged.sandboxState,
    merged.previewState,
    merged.previewCommand,
    merged.previewPort,
    merged.previewPid,
    merged.previewHttpStatus,
    merged.previewStartedAt,
    merged.previewLastActivityAt,
    merged.previewLeaseMs,
    merged.previewExpiresAt,
    JSON.stringify(merged.previewLogs.slice(-120)),
    merged.previewError,
    merged.lastWorkspaceActivityAt,
    merged.suspendedAt,
    merged.updatedAt,
  );

  return merged;
}

export function touchSandboxWorkspaceActivity(rawSlug: string): DurableSandboxLeaseRecord {
  const existing = getSandboxLease(rawSlug);
  const now = Date.now();
  return upsertSandboxLease(rawSlug, {
    sandboxState:
      existing?.sandboxState === "suspended" || existing?.sandboxState === "idle"
        ? "active"
        : (existing?.sandboxState ?? "active"),
    lastWorkspaceActivityAt: now,
    suspendedAt: null,
  });
}

export function touchDurablePreviewActivity(
  rawSlug: string,
  leaseMsOverride?: number,
): DurableSandboxLeaseRecord | null {
  const existing = getSandboxLease(rawSlug);
  if (!existing) return null;
  const now = Date.now();
  const leaseMs = leaseMsOverride ?? existing.previewLeaseMs ?? DEFAULT_PREVIEW_LEASE_MS;
  const isLive =
    existing.previewState === "ready" ||
    existing.previewState === "active" ||
    existing.previewState === "idle" ||
    existing.previewState === "starting" ||
    existing.previewState === "restarting";
  if (!isLive) return existing;

  return upsertSandboxLease(rawSlug, {
    sandboxState: "active",
    previewState:
      existing.previewState === "starting" || existing.previewState === "restarting"
        ? existing.previewState
        : "active",
    previewLastActivityAt: now,
    previewLeaseMs: leaseMs,
    previewExpiresAt: now + leaseMs,
    lastWorkspaceActivityAt: now,
    suspendedAt: null,
  });
}

/* ==================== PERSISTENT CONVERSATION DIGESTS ==================== */

export interface ConversationDigestEntry {
  taskId: string;
  timestamp: string;
  projectSlug: string;
  projectsTouched: string[];
  modelLabel: string;
  status: "completed" | "failed" | "cancelled" | "waiting_approval";
  userGoal: string;
  filesChanged: string[];
  commandsVerified: string[];
  outcomeSummary: string;
}

export interface ConversationDigestRecord {
  conversationId: string;
  entries: ConversationDigestEntry[];
  turnCount: number;
  updatedAt: number;
}

export function getConversationDigest(rawConversationId?: string | null): ConversationDigestRecord | null {
  const convId = sanitizeConversationId(rawConversationId);
  if (!convId) return null;
  const db = openRuntimeDb();
  const row = db
    .prepare(`SELECT * FROM conversation_digests WHERE conversation_id = ?`)
    .get(convId) as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    conversationId: String(row.conversation_id),
    entries: safeJsonParse<ConversationDigestEntry[]>(row.entries_json, []),
    turnCount: Number(row.turn_count ?? 0),
    updatedAt: Number(row.updated_at ?? 0),
  };
}

export function deleteConversationDigest(rawConversationId?: string | null): void {
  const convId = sanitizeConversationId(rawConversationId);
  if (!convId) return;
  const db = openRuntimeDb();
  db.prepare(`DELETE FROM conversation_digests WHERE conversation_id = ?`).run(convId);
}

export function appendConversationDigestEntry(
  rawConversationId: string | null | undefined,
  entry: ConversationDigestEntry,
): ConversationDigestRecord | null {
  const convId = sanitizeConversationId(rawConversationId);
  if (!convId) return null;
  const db = openRuntimeDb();
  const existing = getConversationDigest(convId);
  const prior = (existing?.entries ?? []).filter((e) => e.taskId !== entry.taskId);
  const nextEntries = [...prior, entry].slice(-40);
  const nextTurnCount = Math.max((existing?.turnCount ?? 0) + 1, nextEntries.length);
  const now = Date.now();

  db.prepare(
    `INSERT OR REPLACE INTO conversation_digests (conversation_id, entries_json, turn_count, updated_at)
     VALUES (?, ?, ?, ?)`,
  ).run(convId, JSON.stringify(nextEntries), nextTurnCount, now);

  return {
    conversationId: convId,
    entries: nextEntries,
    turnCount: nextTurnCount,
    updatedAt: now,
  };
}

/* ==================== UNIFIED AUDIT LOG & REAL TASK USAGE ==================== */

export type AuditEventCategory =
  | "command"
  | "file"
  | "tool"
  | "checkpoint"
  | "test"
  | "subagent"
  | "approval"
  | "recovery"
  | "security"
  | "hook"
  | "feedback"
  | "budget";

export interface AuditEventRecord {
  id: string;
  taskId: string;
  conversationId: string;
  projectSlug: string;
  userId: string;
  category: AuditEventCategory;
  action: string;
  status: "ok" | "error" | "warn" | "blocked";
  summary: string;
  details: Record<string, unknown>;
  createdAt: number;
}

export function appendAuditEvent(input: {
  taskId?: string;
  conversationId?: string;
  projectSlug?: string;
  userId?: string;
  category: AuditEventCategory;
  action: string;
  status?: "ok" | "error" | "warn" | "blocked";
  summary: string;
  details?: Record<string, unknown>;
}): AuditEventRecord {
  const db = openRuntimeDb();
  const id = `aud-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;
  const createdAt = Date.now();
  const record: AuditEventRecord = {
    id,
    taskId: input.taskId || "",
    conversationId: sanitizeConversationId(input.conversationId) || "",
    projectSlug: input.projectSlug ? sanitizeProjectSlug(input.projectSlug) : "",
    userId: input.userId || "",
    category: input.category,
    action: input.action.slice(0, 120),
    status: input.status ?? "ok",
    summary: input.summary.slice(0, 600),
    details: input.details ?? {},
    createdAt,
  };
  try {
    db.prepare(
      `INSERT INTO audit_events (id, task_id, conversation_id, project_slug, user_id, category, action, status, summary, details_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      record.id,
      record.taskId,
      record.conversationId,
      record.projectSlug,
      record.userId,
      record.category,
      record.action,
      record.status,
      record.summary,
      JSON.stringify(record.details).slice(0, 16_000),
      record.createdAt,
    );
  } catch {
    // Non-fatal: audit log write must never break agent execution
  }
  return record;
}

export function queryAuditEvents(params?: {
  q?: string;
  projectSlug?: string;
  taskId?: string;
  conversationId?: string;
  userId?: string;
  category?: string;
  status?: string;
  limit?: number;
  offset?: number;
}): { events: AuditEventRecord[]; total: number } {
  const db = openRuntimeDb();
  const clauses: string[] = [];
  const args: unknown[] = [];

  if (params?.userId) {
    clauses.push("user_id = ?");
    args.push(params.userId.trim());
  }
  if (params?.projectSlug) {
    clauses.push("project_slug = ?");
    args.push(sanitizeProjectSlug(params.projectSlug));
  }
  if (params?.taskId) {
    clauses.push("task_id = ?");
    args.push(params.taskId.trim());
  }
  if (params?.conversationId) {
    clauses.push("conversation_id = ?");
    args.push(sanitizeConversationId(params.conversationId));
  }
  if (params?.category) {
    clauses.push("category = ?");
    args.push(params.category.trim());
  }
  if (params?.status) {
    clauses.push("status = ?");
    args.push(params.status.trim());
  }
  if (params?.q && params.q.trim()) {
    const like = `%${params.q.trim()}%`;
    clauses.push("(summary LIKE ? OR action LIKE ? OR details_json LIKE ?)");
    args.push(like, like, like);
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const limit = Math.min(200, Math.max(1, params?.limit ?? 80));
  const offset = Math.max(0, params?.offset ?? 0);

  const countRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM audit_events ${whereSql}`)
    .get(...args) as Record<string, unknown> | undefined;
  const total = Number(countRow?.cnt ?? 0);

  const rows = db
    .prepare(
      `SELECT * FROM audit_events ${whereSql} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    )
    .all(...args, limit, offset);

  const events: AuditEventRecord[] = rows.map((row) => ({
    id: String(row.id),
    taskId: String(row.task_id ?? ""),
    conversationId: String(row.conversation_id ?? ""),
    projectSlug: String(row.project_slug ?? ""),
    userId: String(row.user_id ?? ""),
    category: String(row.category) as AuditEventCategory,
    action: String(row.action ?? ""),
    status: String(row.status ?? "ok") as AuditEventRecord["status"],
    summary: String(row.summary ?? ""),
    details: safeJsonParse<Record<string, unknown>>(row.details_json, {}),
    createdAt: Number(row.created_at ?? 0),
  }));

  return { events, total };
}

export interface PersistedTaskUsageRecord {
  taskId: string;
  conversationId: string;
  projectSlug: string;
  userId?: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  source: "reported" | "mixed" | "estimated";
  estimatedCostUsd: number;
  toolCalls: number;
  stepsUsed: number;
  budgetExhausted: boolean;
  budgetReason: string | null;
  byModel: Array<{
    model: string;
    provider: string;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    source: "reported" | "estimated";
    estimatedCostUsd: number;
    calls: number;
  }>;
  updatedAt: number;
}

export function upsertTaskUsageRecord(record: Omit<PersistedTaskUsageRecord, "updatedAt">): void {
  const db = openRuntimeDb();
  const now = Date.now();
  try {
    db.prepare(
      `INSERT OR REPLACE INTO task_usage
       (task_id, conversation_id, project_slug, user_id, prompt_tokens, completion_tokens, total_tokens, source, estimated_cost_usd, tool_calls, steps_used, budget_exhausted, budget_reason, by_model_json, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      record.taskId,
      sanitizeConversationId(record.conversationId) || "",
      record.projectSlug ? sanitizeProjectSlug(record.projectSlug) : "",
      (record.userId || "").trim(),
      Math.round(record.promptTokens),
      Math.round(record.completionTokens),
      Math.round(record.totalTokens),
      record.source,
      record.estimatedCostUsd,
      record.toolCalls,
      record.stepsUsed,
      record.budgetExhausted ? 1 : 0,
      record.budgetReason,
      JSON.stringify(record.byModel ?? []),
      now,
    );
  } catch {
    // non-fatal
  }
}

export function listTaskUsageRecords(params?: {
  conversationId?: string;
  projectSlug?: string;
  userId?: string;
  limit?: number;
}): PersistedTaskUsageRecord[] {
  const db = openRuntimeDb();
  const clauses: string[] = [];
  const args: unknown[] = [];
  if (params?.userId) {
    clauses.push("user_id = ?");
    args.push(params.userId.trim());
  }
  if (params?.conversationId) {
    clauses.push("conversation_id = ?");
    args.push(sanitizeConversationId(params.conversationId));
  }
  if (params?.projectSlug) {
    clauses.push("project_slug = ?");
    args.push(sanitizeProjectSlug(params.projectSlug));
  }
  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const limit = Math.min(100, Math.max(1, params?.limit ?? 40));
  const rows = db
    .prepare(`SELECT * FROM task_usage ${whereSql} ORDER BY updated_at DESC LIMIT ?`)
    .all(...args, limit);
  return rows.map((row) => ({
    taskId: String(row.task_id),
    conversationId: String(row.conversation_id ?? ""),
    projectSlug: String(row.project_slug ?? ""),
    promptTokens: Number(row.prompt_tokens ?? 0),
    completionTokens: Number(row.completion_tokens ?? 0),
    totalTokens: Number(row.total_tokens ?? 0),
    source: String(row.source ?? "estimated") as PersistedTaskUsageRecord["source"],
    estimatedCostUsd: Number(row.estimated_cost_usd ?? 0),
    toolCalls: Number(row.tool_calls ?? 0),
    stepsUsed: Number(row.steps_used ?? 0),
    budgetExhausted: Number(row.budget_exhausted ?? 0) === 1,
    budgetReason: typeof row.budget_reason === "string" ? row.budget_reason : null,
    byModel: safeJsonParse(row.by_model_json, []),
    updatedAt: Number(row.updated_at ?? 0),
  }));
}
