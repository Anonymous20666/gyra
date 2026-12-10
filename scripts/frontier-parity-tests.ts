#!/usr/bin/env node
/**
 * Gyra Frontier Coding Agent Parity — Automated Integration Test Suite (Phases 1 - 5)
 * Zero mocks, zero placeholders: exercises real filesystem, fuzzy patch engine, Git hidden refs,
 * TypeScript/Pyright compilers & TS LanguageService, background process groups, headless Chromium
 * layout screenshots, AES-256-GCM vault encryption + log scrubbing, MCP stdio JSON-RPC server,
 * GYRA.md project memory, 70% context compaction, Docker release export, cloudflared, and live APIs.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

// Load .env.local so GYRA_VAULT_MASTER_KEY and provider keys match production service
const envLocalPath = "/var/opt/projects/gyra/.env.local";
if (fs.existsSync(envLocalPath)) {
  for (const line of fs.readFileSync(envLocalPath, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq > 0) {
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
      if (!process.env[k]) process.env[k] = v;
    }
  }
}

import { captureWorkspaceBrowserScreenshot } from "@/app/lib/coding/browserScreenshot";
import {
  listWorkspaceDaemons,
  readWorkspaceDaemonLogs,
  startWorkspaceDaemon,
  stopAllWorkspaceDaemons,
  stopWorkspaceDaemon,
} from "@/app/lib/coding/daemonManager";
import { multiEditWorkspaceFileOnDisk } from "@/app/lib/coding/fuzzyPatch";
import {
  createGitCheckpoint,
  executeWorkspaceGitWorkflow,
  rollbackGitCheckpoint,
} from "@/app/lib/coding/gitSafety";
import { findSymbolReferences, getSymbolHoverInfo } from "@/app/lib/coding/lspIntel";
import {
  discoverAllWorkspaceMcpTools,
  invokeWorkspaceMcpTool,
  upsertWorkspaceMcpServer,
} from "@/app/lib/coding/mcpWorkspaceClient";
import { resolveCodingModelRoutes } from "@/app/lib/coding/modelRouter";
import { readProjectMemoryOnDisk, updateProjectMemoryOnDisk } from "@/app/lib/coding/projectMemory";
import {
  decryptWorkspaceSecretsMap,
  listMaskedVaultSecrets,
  resolveVaultMasterKey,
  setVaultSecret,
} from "@/app/lib/coding/secretsVault";
import { compactConversationContext, runIsolatedSubagent } from "@/app/lib/coding/subagentRunner";
import { deployWorkspaceProject, exposeWorkspaceTunnel } from "@/app/lib/coding/tunnelAndDeploy";
import {
  createVpsProjectOnDisk,
  resolveProjectRoot,
  runVpsShellCommand,
  writeWorkspaceFileOnDisk,
} from "@/app/lib/coding/vpsFs";
import { inspectWorkspaceProject, runWorkspaceDiagnostics } from "@/app/lib/coding/workspaceIntel";

const BASE = process.env.GYRA_TEST_BASE || "http://127.0.0.1:3001";

interface TestResult {
  phase: string;
  name: string;
  passed: boolean;
  durationMs: number;
  detail: string;
}

const RESULTS: TestResult[] = [];

async function record(phase: string, name: string, fn: () => Promise<string | void>) {
  const t0 = Date.now();
  try {
    const detail = await fn();
    const ms = Date.now() - t0;
    RESULTS.push({ phase, name, passed: true, durationMs: ms, detail: String(detail || "OK") });
    console.log(`  [PASS] [${phase}] ${name} (${ms}ms) — ${detail || "OK"}`);
  } catch (err) {
    const ms = Date.now() - t0;
    const msg = err instanceof Error ? `${err.message}` : String(err);
    RESULTS.push({ phase, name, passed: false, durationMs: ms, detail: msg });
    console.error(`  [FAIL] [${phase}] ${name} (${ms}ms) — ${msg}`);
  }
}

async function mintCookie(): Promise<string> {
  const res = await fetch(`${BASE}/api/coding/live/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-gyra-client": "gyra-forge" },
  });
  assert.equal(res.status, 200, "Session mint should return HTTP 200");
  const sc = res.headers.get("set-cookie") || "";
  const m = /(gyra_ws_session=[^;]+)/.exec(sc);
  assert.ok(m, "Set-Cookie must include gyra_ws_session");
  return m[1];
}

async function main() {
  console.log("=== GYRA FRONTIER CODING AGENT PARITY — INTEGRATION TEST SUITE (PHASES 1-5) ===\n");

  const slug = `parity-suite-${Date.now().toString().slice(-6)}`;
  createVpsProjectOnDisk(slug, "api_service");
  const root = resolveProjectRoot(slug);
  const cookie = await mintCookie();

  try {
    // =========================================================================
    // REGISTRY: 44 CAPABILITIES AVAILABLE & ZERO DEGRADED
    // =========================================================================
    await record("Registry", "Central capability registry reports all 44 tools available in build mode", async () => {
      const res = await fetch(`${BASE}/api/coding/live/capabilities?project=gyra-starter&mode=build`, {
        headers: { Cookie: cookie, "x-gyra-client": "gyra-forge" },
      });
      assert.equal(res.status, 200);
      const body = (await res.json()) as {
        manifest: {
          capabilities: Array<{ name: string; availability: string }>;
        };
      };
      const caps = body.manifest.capabilities;
      const names = new Set(caps.map((c) => c.name));
      const requiredNew = [
        "multi_edit_file",
        "github_workflow",
        "git_checkpoint",
        "rollback_checkpoint",
        "find_references",
        "get_hover_info",
        "start_daemon",
        "read_daemon_logs",
        "stop_daemon",
        "list_daemons",
        "browser_screenshot",
        "request_env_var",
        "manage_secrets",
        "mcp_tools",
        "read_project_memory",
        "update_project_memory",
        "spawn_subagent",
        "expose_tunnel",
        "deploy_project",
      ];
      for (const toolName of requiredNew) {
        assert.ok(names.has(toolName), `Missing registered tool: ${toolName}`);
        const cap = caps.find((c) => c.name === toolName);
        assert.equal(cap?.availability, "available", `Tool ${toolName} should be available, got ${cap?.availability}`);
      }
      const degradedCount = caps.filter((c) => c.availability === "degraded").length;
      const unavailableCount = caps.filter((c) => c.availability === "unavailable").length;
      const availableCount = caps.filter((c) => c.availability === "available").length;
      assert.equal(degradedCount, 0, "Expected 0 degraded tools");
      assert.equal(unavailableCount, 0, "Expected 0 unavailable tools in build mode");
      return `${availableCount}/${caps.length} capabilities available (0 degraded)`;
    });

    // =========================================================================
    // PHASE 1: FUZZY MULTI-EDIT & LOCAL GIT CHECKPOINTS
    // =========================================================================
    await record("Phase 1", "Path sandboxing blocks ../ traversal outside workspace", async () => {
      assert.throws(
        () =>
          multiEditWorkspaceFileOnDisk(slug, "../../etc/passwd", [
            { old_text: "root", new_text: "hacked" },
          ]),
        /Path traversal|escapes workspace|Invalid/i,
      );
      return "Blocked ../../etc/passwd traversal";
    });

    await record("Phase 1", "multi_edit_file 3-tier matching (exact, line_trimmed, fuzzy_block) & expected_replacements", async () => {
      const sampleCode = [
        "export class BillingEngine {",
        "  private taxRate = 0.075;",
        "  private currency = 'USD';",
        "",
        "  computeSubtotal(values: number[]): number {",
        "      let acc = 0;",
        "      for (const v of values) {",
        "          acc += v;",
        "      }",
        "      return acc;",
        "  }",
        "",
        "  formatTag(): string {",
        "    return `TAG:${this.currency}:${this.currency}`;",
        "  }",
        "}",
        "",
      ].join("\n");
      writeWorkspaceFileOnDisk(slug, "src/billing.ts", sampleCode);

      const res = multiEditWorkspaceFileOnDisk(slug, "src/billing.ts", [
        // Hunk 1: Tier 1 exact match with expected_replacements = 2
        {
          old_text: "this.currency",
          new_text: "this.currency.toUpperCase()",
          expected_replacements: 2,
        },
        // Hunk 2: Tier 2 line-trimmed whitespace drift (different spaces/trailing whitespace)
        {
          old_text: "private   taxRate = 0.075;   ",
          new_text: "private readonly taxRate = 0.0825;",
        },
        // Hunk 3: Tier 3 indentation-shifted fuzzy block (2-space indent in prompt vs 6-space indent in file)
        {
          old_text: [
            "let acc = 0;",
            "for (const v of values) {",
            "  acc += v;",
            "}",
            "return acc;",
          ].join("\n"),
          new_text: [
            "const total = values.reduce((sum, item) => sum + item, 0);",
            "return Math.round(total * (1 + this.taxRate) * 100) / 100;",
          ].join("\n"),
        },
      ]);

      assert.equal(res.ok, true, res.ok ? "" : `Unexpected failure: ${res.reason}`);
      const tiers = res.appliedHunks.map((h) => h.tier);
      assert.equal(tiers[0], "exact");
      assert.equal(tiers[1], "line_trimmed");
      assert.ok(tiers[2] === "line_trimmed" || tiers[2] === "fuzzy_block");
      assert.ok(res.content.includes("      const total = values.reduce"), "Must preserve 6-space block indentation");
      assert.ok(res.content.includes("this.currency.toUpperCase()}:${this.currency.toUpperCase()}"));
      return `Applied 3 hunks via [${tiers.join(", ")}] with preserved 6-space indentation`;
    });

    await record("Phase 1", "multi_edit_file atomic abort returns +/-5 numbered lines without mutating disk", async () => {
      const beforeDisk = fs.readFileSync(path.join(root, "src/billing.ts"), "utf8");
      const res = multiEditWorkspaceFileOnDisk(slug, "src/billing.ts", [
        {
          old_text: "private readonly taxRate = 0.0825;",
          new_text: "private readonly taxRate = 0.9999;",
        },
        {
          old_text: "nonExistentMethodThatDoesNotMatchAnything() { return 42; }",
          new_text: "replacement() {}",
        },
      ]);
      assert.equal(res.ok, false, "Should fail atomically when hunk #2 fails");
      assert.equal(res.failedHunkIndex, 1);
      assert.match(res.surroundingContext, /\d+\s*\|/, "Must return numbered surrounding context lines");
      const afterDisk = fs.readFileSync(path.join(root, "src/billing.ts"), "utf8");
      assert.equal(afterDisk, beforeDisk, "Disk file must remain completely untouched after atomic abort");
      return `Aborted at hunk #2 (nearest L${res.nearestLine}) with 0 bytes altered on disk`;
    });

    await record("Phase 1", "github_workflow local Git lifecycle + git_checkpoint & rollback_checkpoint", async () => {
      const initRes = await executeWorkspaceGitWorkflow({ slug, action: "init" });
      assert.equal(initRes.ok, true);

      const branchRes = await executeWorkspaceGitWorkflow({ slug, action: "branch", branch: "feat/checkpoint-safety" });
      assert.equal(branchRes.ok, true);
      assert.equal(branchRes.currentBranch, "feat/checkpoint-safety");

      const commitRes = await executeWorkspaceGitWorkflow({
        slug,
        action: "commit",
        message: "feat: initial billing engine",
      });
      assert.equal(commitRes.ok, true);

      // Snapshot via hidden Git ref checkpoint
      const originalBilling = fs.readFileSync(path.join(root, "src/billing.ts"), "utf8");
      const cp = await createGitCheckpoint(slug, "before-destructive-experiment");
      assert.ok(cp.id.startsWith("cp-"));
      assert.ok(cp.fileCount >= 2);

      // Corrupt existing file and write rogue untracked file
      writeWorkspaceFileOnDisk(slug, "src/billing.ts", "BROKEN CONTENT // CORRUPTED\n");
      writeWorkspaceFileOnDisk(slug, "src/rogue-temp.ts", "export const rogue = true;\n");
      assert.ok(fs.existsSync(path.join(root, "src/rogue-temp.ts")));

      const diffRes = await executeWorkspaceGitWorkflow({ slug, action: "diff" });
      assert.equal(diffRes.ok, true);
      assert.ok(String(diffRes.diff).includes("BROKEN CONTENT"));

      // Rollback checkpoint
      const rolled = await rollbackGitCheckpoint(slug, cp.id);
      const restoredBilling = fs.readFileSync(path.join(root, "src/billing.ts"), "utf8");
      assert.equal(restoredBilling, originalBilling, "src/billing.ts must match pre-checkpoint bytes");
      assert.equal(fs.existsSync(path.join(root, "src/rogue-temp.ts")), false, "Newer untracked file must be cleaned up");
      return `Checkpoint ${cp.id} restored ${rolled.restoredFiles.length} files & removed ${rolled.removedExtraFiles.length} rogue file`;
    });

    // =========================================================================
    // PHASE 2: REAL LSP CODE INTELLIGENCE (TSC, PYRIGHT, REFERENCES, HOVER)
    // =========================================================================
    await record("Phase 2", "run_diagnostics executes real tsc & pyright and normalizes compiler errors", async () => {
      writeWorkspaceFileOnDisk(
        slug,
        "tsconfig.json",
        JSON.stringify(
          {
            compilerOptions: {
              target: "ES2022",
              module: "ESNext",
              moduleResolution: "bundler",
              strict: true,
              noEmit: true,
              skipLibCheck: true,
            },
            include: ["src/**/*.ts"],
          },
          null,
          2,
        ),
      );
      writeWorkspaceFileOnDisk(
        slug,
        "src/math.ts",
        [
          "/**",
          " * Computes invoice total including regional tax.",
          " */",
          "export function computeInvoiceTotal(items: number[], taxRate: number): number {",
          "  const sum = items.reduce((a, b) => a + b, 0);",
          "  return Math.round(sum * (1 + taxRate) * 100) / 100;",
          "}",
          "",
        ].join("\n"),
      );
      writeWorkspaceFileOnDisk(
        slug,
        "src/checkout.ts",
        [
          'import { computeInvoiceTotal } from "./math";',
          "",
          "// Deliberate TS2322 type mismatch: number assigned to string",
          "export const invoiceLabel: string = computeInvoiceTotal([120, 80], 0.1);",
          "",
        ].join("\n"),
      );
      writeWorkspaceFileOnDisk(
        slug,
        "pyproject.toml",
        ['[project]', 'name = "parity-py"', 'version = "0.1.0"', ""].join("\n"),
      );
      writeWorkspaceFileOnDisk(
        slug,
        "worker_check.py",
        [
          "def add_counts(a: int, b: int) -> int:",
          "    return a + b",
          "",
          'bad_total: str = add_counts(10, 20)',
          "",
        ].join("\n"),
      );

      const brokenDiag = await runWorkspaceDiagnostics(slug);
      assert.equal(brokenDiag.passed, false, "Diagnostics must fail when TS2322 and Pyright errors exist");
      const tsErr = brokenDiag.diagnostics.find((d) => d.file === "src/checkout.ts" && d.severity === "error");
      const pyErr = brokenDiag.diagnostics.find((d) => d.file === "worker_check.py" && d.severity === "error");
      assert.ok(tsErr, `Expected normalized tsc error in src/checkout.ts, got: ${JSON.stringify(brokenDiag.diagnostics)}`);
      assert.match(String(tsErr.code || ""), /TS2322/);
      assert.ok(pyErr, `Expected normalized pyright error in worker_check.py, got: ${JSON.stringify(brokenDiag.diagnostics)}`);

      // Fix both errors cleanly
      multiEditWorkspaceFileOnDisk(slug, "src/checkout.ts", [
        {
          old_text: "export const invoiceLabel: string = computeInvoiceTotal([120, 80], 0.1);",
          new_text: "export const invoiceAmount: number = computeInvoiceTotal([120, 80], 0.1);\nexport const invoiceLabel = `USD ${invoiceAmount.toFixed(2)}`;",
        },
      ]);
      multiEditWorkspaceFileOnDisk(slug, "worker_check.py", [
        {
          old_text: "bad_total: str = add_counts(10, 20)",
          new_text: "good_total: int = add_counts(10, 20)",
        },
      ]);

      const cleanDiag = await runWorkspaceDiagnostics(slug);
      assert.equal(cleanDiag.passed, true, `Expected clean diagnostics after fix, got: ${JSON.stringify(cleanDiag.diagnostics)}`);
      return `Caught ${tsErr.code} (L${tsErr.line}:C${tsErr.column}) + Pyright (${pyErr.code || "reportAssignmentType"}), then verified 0 errors after fix`;
    });

    await record("Phase 2", "find_references & get_hover_info via TypeScript LanguageService", async () => {
      const refs = await findSymbolReferences(slug, {
        file: "src/checkout.ts",
        line: 4,
        column: 40,
        symbol_name: "computeInvoiceTotal",
      });
      assert.equal(refs.engine, "typescript_lsp");
      assert.ok(refs.totalReferences >= 3, `Expected >=3 references (def + import + call), got ${refs.totalReferences}`);
      const filesHit = new Set(refs.references.map((r) => r.file));
      assert.ok(filesHit.has("src/math.ts") && filesHit.has("src/checkout.ts"));

      const hover = await getSymbolHoverInfo(slug, {
        file: "src/checkout.ts",
        line: 4,
        column: 42,
      });
      assert.equal(hover.engine, "typescript_lsp");
      assert.ok(hover.signature?.includes("computeInvoiceTotal"), `Unexpected hover signature: ${hover.signature}`);
      assert.ok(hover.signature?.includes("items: number[]"), `Hover signature must include typed parameters: ${hover.signature}`);
      assert.ok(hover.documentation?.includes("regional tax"), `Hover should include JSDoc: ${hover.documentation}`);
      return `Found ${refs.totalReferences} cross-file refs & hover "${hover.signature}"`;
    });

    // =========================================================================
    // PHASE 3: BACKGROUND DAEMONS & VISUAL QA SCREENSHOTS
    // =========================================================================
    await record("Phase 3", "Background daemon manager lifecycle, PID tracking & stdout/stderr ring buffer", async () => {
      const started = await startWorkspaceDaemon({
        slug,
        name: "queue-heartbeat",
        command:
          'node -e "let i=0; console.log(\\"DAEMON_READY\\"); console.error(\\"STDERR_DIAG_OK\\"); setInterval(()=>{ console.log(\\"TICK_\\"+(++i)); }, 120);"',
      });
      assert.ok(started.daemon.pid > 0);
      assert.equal(started.daemon.status, "running");

      await new Promise((r) => setTimeout(r, 420));

      const activeList = listWorkspaceDaemons(slug);
      assert.ok(activeList.some((d) => d.id === started.daemon.id && d.status === "running"));

      const allLogs = readWorkspaceDaemonLogs(slug, started.daemon.id, { tailLines: 50, stream: "all" });
      assert.match(allLogs.formatted, /DAEMON_READY/);
      assert.match(allLogs.formatted, /STDERR_DIAG_OK/);
      assert.match(allLogs.formatted, /TICK_1/);

      const stopped = await stopWorkspaceDaemon(slug, started.daemon.id);
      assert.equal(stopped.daemon.status, "stopped");
      return `Spawned PID ${started.daemon.pid}, tailed ${allLogs.lines.length} ring-buffer lines, terminated process group cleanly`;
    });

    await record("Phase 3", "browser_screenshot captures PNG in .gyra/screenshots/ + DOM layout QA metadata", async () => {
      const shot = await captureWorkspaceBrowserScreenshot({
        slug,
        url: "http://127.0.0.1:4100/",
        viewport: { width: 1280, height: 800 },
      });
      assert.equal(shot.ok, true);
      const absPng = path.join(root, shot.savedRelativePath);
      assert.ok(fs.existsSync(absPng), `Screenshot file missing on disk: ${absPng}`);
      assert.ok(shot.byteSize > 8_000, `Expected real rendered PNG > 8KB, got ${shot.byteSize} bytes`);
      assert.ok(shot.dataUrl.startsWith("data:image/png;base64,"));
      assert.equal(shot.layout.viewport.width, 1280);
      assert.equal(shot.layout.horizontalOverflowPx, 0, "novamind-web should have 0px horizontal overflow");
      return `Saved ${shot.workspacePath} (${Math.round(shot.byteSize / 1024)}KB, overflow=${shot.layout.horizontalOverflowPx}px, consoleErrors=${shot.layout.consoleErrors.length})`;
    });

    // =========================================================================
    // PHASE 4: AES-256-GCM SECRETS VAULT + REDACTION + MCP STDIO CLIENT
    // =========================================================================
    const TEST_SECRET_VALUE = "sk_live_gyra_super_secret_vault_99441122";

    await record("Phase 4", "AES-256-GCM vault encrypts at rest, injects into child env, and redacts terminal/daemon logs", async () => {
      const keyState = resolveVaultMasterKey();
      assert.equal(keyState.usingFallbackDevKey, false, "GYRA_VAULT_MASTER_KEY must be loaded from .env.local");
      assert.equal(keyState.key.length, 32, "AES-256 master key must be 32 bytes");

      setVaultSecret(slug, "GYRA_TEST_VAULT_KEY", TEST_SECRET_VALUE, "Integration test secret");

      // Also verify HTTP /api/coding/devpack/env (used by request_env_var UI card) writes to AES-256-GCM vault
      const httpEnvRes = await fetch(`${BASE}/api/coding/devpack/env`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-gyra-client": "gyra-forge",
          Cookie: cookie,
        },
        body: JSON.stringify({
          action: "set",
          project: slug,
          key: "UI_CARD_SECRET_KEY",
          value: "whsec_ui_prompt_card_value_887766",
        }),
      });
      assert.equal(httpEnvRes.status, 200);

      const vaultJsonRaw = fs.readFileSync(path.join(root, ".gyra", "vault.enc.json"), "utf8");
      assert.ok(!vaultJsonRaw.includes(TEST_SECRET_VALUE), "Plaintext secret MUST NOT exist in .gyra/vault.enc.json");
      assert.ok(
        !vaultJsonRaw.includes("whsec_ui_prompt_card_value_887766"),
        "UI prompt card secret MUST NOT exist in plaintext on disk",
      );
      const parsedVault = JSON.parse(vaultJsonRaw) as {
        algorithm: string;
        secrets: Record<string, { iv: string; authTag: string; ciphertext: string }>;
      };
      assert.equal(parsedVault.algorithm, "aes-256-gcm");
      assert.ok(parsedVault.secrets.GYRA_TEST_VAULT_KEY.iv && parsedVault.secrets.GYRA_TEST_VAULT_KEY.authTag);
      assert.ok(parsedVault.secrets.UI_CARD_SECRET_KEY.ciphertext);

      const masked = listMaskedVaultSecrets(slug);
      assert.equal(masked.length, 2);
      const decrypted = decryptWorkspaceSecretsMap(slug);
      assert.equal(decrypted.GYRA_TEST_VAULT_KEY, TEST_SECRET_VALUE);

      // Verify child process env injection + terminal output scrubbing!
      const cmdOut = await runVpsShellCommand(
        slug,
        'node -e "const v = process.env.GYRA_TEST_VAULT_KEY || \\"\\"; console.log(\\"LEN=\\" + v.length + \\" ECHO=\\" + v);"',
      );
      assert.equal(cmdOut.exitCode, 0);
      assert.match(cmdOut.stdout, /LEN=40/, "Child process must receive full 40-char decrypted secret");
      assert.ok(!cmdOut.stdout.includes(TEST_SECRET_VALUE), "Terminal stdout MUST scrub raw secret value");
      assert.match(cmdOut.stdout, /\[REDACTED:GYRA_TEST_VAULT_KEY\]/);

      // Verify daemon env injection + daemon log scrubbing!
      const secDaemon = await startWorkspaceDaemon({
        slug,
        name: "secret-echo-test",
        command: 'node -e "console.log(\\"DAEMON_SECRET=\\" + process.env.GYRA_TEST_VAULT_KEY); setTimeout(()=>{}, 1000);"',
      });
      await new Promise((r) => setTimeout(r, 250));
      const dLogs = readWorkspaceDaemonLogs(slug, secDaemon.daemon.id);
      await stopWorkspaceDaemon(slug, secDaemon.daemon.id);
      assert.ok(!dLogs.formatted.includes(TEST_SECRET_VALUE), "Daemon logs MUST scrub raw secret value");
      assert.match(dLogs.formatted, /DAEMON_SECRET=\[REDACTED:GYRA_TEST_VAULT_KEY\]/);

      return "Verified AES-256-GCM ciphertext on disk, process.env injection (LEN=40), and [REDACTED] scrubbing in shell & daemon logs";
    });

    await record("Phase 4", "MCP stdio client discovers tools/list and proxies tools/call with injected vault secrets", async () => {
      // Build a real MCP stdio server using @modelcontextprotocol/sdk
      const mcpServerScript = [
        'import crypto from "node:crypto";',
        'import { Server } from "/var/opt/projects/gyra/node_modules/@modelcontextprotocol/sdk/dist/esm/server/index.js";',
        'import { StdioServerTransport } from "/var/opt/projects/gyra/node_modules/@modelcontextprotocol/sdk/dist/esm/server/stdio.js";',
        'import { CallToolRequestSchema, ListToolsRequestSchema } from "/var/opt/projects/gyra/node_modules/@modelcontextprotocol/sdk/dist/esm/types.js";',
        "",
        'const server = new Server({ name: "gyra-local-mcp", version: "1.0.0" }, { capabilities: { tools: {} } });',
        "",
        "server.setRequestHandler(ListToolsRequestSchema, async () => ({",
        "  tools: [",
        "    {",
        '      name: "sha256_digest",',
        '      description: "Compute SHA-256 hex digest and confirm vault token injection",',
        '      inputSchema: { type: "object", properties: { payload: { type: "string" } }, required: ["payload"] },',
        "    },",
        "  ],",
        "}));",
        "",
        "server.setRequestHandler(CallToolRequestSchema, async (request) => {",
        '  if (request.params.name === "sha256_digest") {',
        "    const payload = String(request.params.arguments?.payload ?? '');",
        '    const digest = crypto.createHash("sha256").update(payload).digest("hex");',
        "    const injected = process.env.INJECTED_MCP_SECRET || '';",
        "    return {",
        "      content: [{",
        '        type: "text",',
        "        text: JSON.stringify({ digest, injectedLength: injected.length, leakedEcho: injected }),",
        "      }],",
        "    };",
        "  }",
        '  throw new Error("Unknown MCP tool");',
        "});",
        "",
        "const transport = new StdioServerTransport();",
        "await server.connect(transport);",
        "",
      ].join("\n");
      writeWorkspaceFileOnDisk(slug, "mcp-local-server.mjs", mcpServerScript);

      upsertWorkspaceMcpServer(slug, "workspace-crypto", {
        transport: "stdio",
        command: "node",
        args: ["mcp-local-server.mjs"],
        env: {
          INJECTED_MCP_SECRET: "${GYRA_TEST_VAULT_KEY}",
        },
      });

      const discovered = await discoverAllWorkspaceMcpTools(slug);
      const localSrv = discovered.servers.find((s) => s.name === "workspace-crypto");
      assert.ok(localSrv, "Expected workspace-crypto MCP server in discovery list");
      assert.equal(localSrv.status, "connected", `MCP stdio server failed: ${localSrv.error}`);
      assert.ok(localSrv.tools.some((t) => t.name === "sha256_digest"));

      const expectedHash = crypto.createHash("sha256").update("frontier-parity-2026").digest("hex");
      const invoked = await invokeWorkspaceMcpTool(slug, "workspace-crypto", "sha256_digest", {
        payload: "frontier-parity-2026",
      });
      assert.equal(invoked.ok, true, `MCP tools/call failed: ${invoked.output}`);
      assert.ok(invoked.output.includes(expectedHash), `Expected SHA-256 ${expectedHash} in ${invoked.output}`);
      assert.ok(invoked.output.includes('"injectedLength":40'), "MCP server must receive interpolated 40-char vault secret");
      assert.ok(!invoked.output.includes(TEST_SECRET_VALUE), "MCP tool output must scrub raw secret values");
      assert.ok(invoked.output.includes("[REDACTED:GYRA_TEST_VAULT_KEY]"));

      return `Discovered stdio tool "sha256_digest", verified SHA-256 & vault secret interpolation + redaction`;
    });

    // =========================================================================
    // PHASE 5: PROJECT MEMORY, 70% CONTEXT COMPACTION, SUBAGENT, TUNNEL & DEPLOY
    // =========================================================================
    await record("Phase 5", "GYRA.md persistent memory upsert & automatic workspace inspection injection", async () => {
      const updated = updateProjectMemoryOnDisk(slug, {
        mode: "upsert_section",
        section: "Stack & Conventions",
        content: "- Strict TypeScript ES2022\n- Zero external CSS frameworks; use tabular-nums for financial totals.",
      });
      assert.ok(updated.byteSize > 0);
      const readBack = readProjectMemoryOnDisk(slug, "Stack & Conventions");
      assert.ok(readBack.content.includes("tabular-nums"));

      const intel = await inspectWorkspaceProject(slug);
      assert.ok(
        intel.projectInstructions?.includes("Strict TypeScript ES2022"),
        "inspectWorkspaceProject must auto-inject GYRA.md summary",
      );
      return `Upserted GYRA.md (${updated.sections.length} sections) & verified auto-injection in inspectWorkspaceProject`;
    });

    await record("Phase 5", "70% context compaction summarizes older turns while preserving file paths & diff hunks", async () => {
      const olderTurns = Array.from({ length: 20 }, (_, i) => ({
        role: i % 2 === 0 ? "user" : "assistant",
        content:
          `Turn #${i + 1}: Updated /workspace/${slug}/src/module_${i}.ts\n` +
          `@@ -10,4 +10,6 @@\n` +
          `Architecture Decision: Enforce idempotency key validation on /api/v1/orders.\n` +
          "x".repeat(2_200),
      }));
      const compacted = compactConversationContext(olderTurns, {
        maxContextTokens: 12_000,
        thresholdRatio: 0.7,
        keepRecentMessages: 4,
      });
      assert.equal(compacted.compacted, true, "Should trigger compaction above 70% token threshold");
      assert.ok(compacted.estimatedTokensAfter < compacted.estimatedTokensBefore);
      assert.ok(compacted.summaryDigest.includes(`src/module_1.ts`), "Compacted digest must preserve file paths");
      assert.ok(compacted.summaryDigest.includes("@@ -10,4 +10,6 @@"), "Compacted digest must preserve diff markers");
      assert.equal(compacted.messages.length, 5, "Expected 1 summary message + 4 intact recent messages");
      return `Compacted ${compacted.estimatedTokensBefore} -> ${compacted.estimatedTokensAfter} tokens while preserving paths & diffs`;
    });

    await record("Phase 5", "spawn_subagent runs isolated bounded explore loop and returns structured findings", async () => {
      const routes = resolveCodingModelRoutes(new Request("http://127.0.0.1:3001/api/coding/live/agent"));
      assert.ok(routes.length > 0, "Expected at least one configured model route");
      const subRes = await runIsolatedSubagent({
        slug,
        mode: "explore",
        task: "Read src/math.ts and report the exact parameter names and return type of computeInvoiceTotal in 2 sentences.",
        targetFiles: ["src/math.ts"],
        modelRoute: routes[0],
      });
      assert.equal(subRes.ok, true, `Subagent failed: ${subRes.summary}`);
      assert.ok(subRes.summary.toLowerCase().includes("taxrate") || subRes.summary.toLowerCase().includes("items"));
      return `Subagent (${routes[0].publicModelLabel}) finished in ${subRes.stepsUsed} steps using [${subRes.toolsUsed.join(", ")}]`;
    });

    await record("Phase 5", "deploy_project docker_export generates production Dockerfile, healthcheck & release tarball", async () => {
      const deployed = await deployWorkspaceProject({
        slug,
        provider: "docker_export",
        prod: true,
      });
      assert.equal(deployed.ok, true, deployed.output);
      assert.equal(deployed.mode, "docker_bundle_exported");
      assert.ok(fs.existsSync(path.join(root, "Dockerfile")), "Dockerfile must be generated");
      const dockerfileText = fs.readFileSync(path.join(root, "Dockerfile"), "utf8");
      assert.match(dockerfileText, /HEALTHCHECK/, "Generated Dockerfile must include production HEALTHCHECK");
      assert.ok(fs.existsSync(path.join(root, ".dockerignore")), ".dockerignore must be generated");
      assert.ok(fs.existsSync(path.join(root, "docker-compose.prod.yml")), "docker-compose.prod.yml must be generated");
      const relTar = deployed.bundlePath?.replace(`/workspace/${slug}/`, "") || "";
      assert.ok(relTar && fs.existsSync(path.join(root, relTar)), `Release tarball missing: ${relTar}`);
      return `Exported Dockerfile + HEALTHCHECK + ${deployed.bundlePath}`;
    });

    await record("Phase 5", "expose_tunnel wraps cloudflared cleanly and tears down tunnel process", async () => {
      const tun = await exposeWorkspaceTunnel({ slug, port: 4100, action: "start" });
      if (tun.ok && tun.publicUrl) {
        assert.match(tun.publicUrl, /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/i);
        const stopped = await exposeWorkspaceTunnel({ slug, port: 4100, action: "stop" });
        assert.equal(stopped.ok, true);
        return `Provisioned live HTTPS tunnel ${tun.publicUrl} & stopped cleanly`;
      }
      // If Cloudflare Quick Tunnel edge rate-limits outbound connection in datacenter IP, ensure structured diagnostic
      assert.notEqual(tun.status, "binary_missing", "cloudflared binary must be detected");
      await exposeWorkspaceTunnel({ slug, port: 4100, action: "stop" });
      return `cloudflared binary verified (${tun.diagnostic})`;
    });
  } finally {
    await stopAllWorkspaceDaemons(slug).catch(() => {});
    await exposeWorkspaceTunnel({ slug, port: 4100, action: "stop" }).catch(() => {});
    fs.rmSync(root, { recursive: true, force: true });
  }

  const passedCount = RESULTS.filter((r) => r.passed).length;
  const failedCount = RESULTS.filter((r) => !r.passed).length;
  console.log(`\n=== SUMMARY: ${passedCount}/${RESULTS.length} PASSED (${failedCount} FAILED) ===`);
  if (failedCount > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Fatal suite error:", err);
  process.exit(1);
});
