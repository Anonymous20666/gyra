import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { publicWorkspacePath, resolveSafeFile, sanitizeProjectSlug } from "./vpsFs";

const execFileAsync = promisify(execFile);

export interface SqliteQueryResult {
  ok: boolean;
  project: string;
  dbPath: string;
  publicDbPath: string;
  statementType: "select" | "mutation" | "script";
  columns: string[];
  rows: Array<Record<string, unknown>>;
  rowCount: number;
  changes: number;
  tables: Array<{ name: string; sql: string }>;
  durationMs: number;
  error?: string;
}

const PYTHON_SQLITE_DRIVER = `
import json, os, sqlite3, sys

payload = json.loads(sys.stdin.read())
db_path = payload["dbPath"]
sql = payload["sql"].strip()
params = payload.get("params") or []

os.makedirs(os.path.dirname(db_path), exist_ok=True)
conn = sqlite3.connect(db_path, timeout=10.0)
conn.row_factory = sqlite3.Row
conn.execute("PRAGMA foreign_keys = ON;")

out = {
    "ok": True,
    "statementType": "mutation",
    "columns": [],
    "rows": [],
    "rowCount": 0,
    "changes": 0,
    "tables": [],
}

try:
    before_changes = conn.total_changes
    upper = sql.lstrip().upper()
    is_query = upper.startswith("SELECT") or upper.startswith("PRAGMA") or upper.startswith("EXPLAIN") or (" RETURNING " in upper)
    # Count non-empty semicolon statements when no bound params are used
    parts = [p.strip() for p in sql.split(";") if p.strip()]
    if not is_query and len(parts) > 1 and not params:
        conn.executescript(sql)
        conn.commit()
        out["statementType"] = "script"
        out["changes"] = conn.total_changes - before_changes
    else:
        cur = conn.execute(sql, params) if params else conn.execute(sql)
        if cur.description:
            cols = [d[0] for d in cur.description]
            fetched = cur.fetchmany(200)
            out["statementType"] = "select"
            out["columns"] = cols
            out["rows"] = [{cols[i]: row[i] for i in range(len(cols))} for row in fetched]
            out["rowCount"] = len(out["rows"])
        conn.commit()
        out["changes"] = conn.total_changes - before_changes

    tcur = conn.execute("SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name;")
    out["tables"] = [{"name": r[0], "sql": r[1] or ""} for r in tcur.fetchall()]
except Exception as e:
    out["ok"] = False
    out["error"] = str(e)
finally:
    conn.close()

print(json.dumps(out, default=str))
`;

export async function executeWorkspaceSqlite(params: {
  projectSlug: string;
  dbPath?: string;
  sql: string;
  queryParams?: Array<string | number | boolean | null>;
}): Promise<SqliteQueryResult> {
  const started = Date.now();
  const slug = sanitizeProjectSlug(params.projectSlug);
  const relDb = (params.dbPath || "data/app.db").trim().replace(/^\/+/, "");
  const { abs, rel } = resolveSafeFile(slug, relDb);
  fs.mkdirSync(path.dirname(abs), { recursive: true });

  const sql = (params.sql || "").trim();
  if (!sql) {
    return {
      ok: false,
      project: slug,
      dbPath: rel,
      publicDbPath: publicWorkspacePath(slug, rel),
      statementType: "select",
      columns: [],
      rows: [],
      rowCount: 0,
      changes: 0,
      tables: [],
      durationMs: 0,
      error: "SQL statement is required.",
    };
  }

  return new Promise((resolve) => {
    const child = execFile(
      "python3",
      ["-c", PYTHON_SQLITE_DRIVER],
      { timeout: 15_000, maxBuffer: 1_024_000 },
      (err, stdout, stderr) => {
        const durationMs = Date.now() - started;
        if (err && !stdout.trim()) {
          resolve({
            ok: false,
            project: slug,
            dbPath: rel,
            publicDbPath: publicWorkspacePath(slug, rel),
            statementType: "mutation",
            columns: [],
            rows: [],
            rowCount: 0,
            changes: 0,
            tables: [],
            durationMs,
            error: (stderr || err.message || "SQLite execution failed").slice(0, 400),
          });
          return;
        }
        try {
          const parsed = JSON.parse(stdout.trim()) as Omit<
            SqliteQueryResult,
            "project" | "dbPath" | "publicDbPath" | "durationMs"
          >;
          resolve({
            ...parsed,
            project: slug,
            dbPath: rel,
            publicDbPath: publicWorkspacePath(slug, rel),
            durationMs,
          });
        } catch {
          resolve({
            ok: false,
            project: slug,
            dbPath: rel,
            publicDbPath: publicWorkspacePath(slug, rel),
            statementType: "mutation",
            columns: [],
            rows: [],
            rowCount: 0,
            changes: 0,
            tables: [],
            durationMs,
            error: `Failed to parse SQLite output: ${(stderr || stdout).slice(0, 300)}`,
          });
        }
      },
    );
    child.stdin?.write(
      JSON.stringify({
        dbPath: abs,
        sql,
        params: params.queryParams ?? [],
      }),
    );
    child.stdin?.end();
  });
}

// Unused helper guard to keep promisified import intentional if extended later
void execFileAsync;
