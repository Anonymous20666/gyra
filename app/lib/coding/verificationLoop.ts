import crypto from "node:crypto";

export type VerificationStatus = "unrun" | "passed" | "failed" | "no_runner";
export type DetailedCheckStatus = "not_run" | "passed" | "failed" | "skipped";

export interface DetailedCheckRecord {
  status: DetailedCheckStatus;
  summary: string;
  errorCount: number;
  updatedAt: number | null;
}

export interface FailedToolSignature {
  toolName: string;
  argsHash: string;
  errorFingerprint: string;
  count: number;
  lastError: string;
  lastAt: number;
}

export interface VerificationLoopSnapshot {
  dirtyFiles: string[];
  diagnosticsStatus: VerificationStatus;
  diagnosticsErrorCount: number;
  testStatus: VerificationStatus;
  testFailedCount: number;
  repairCyclesUsed: number;
  maxRepairCycles: number;
  repeatedFailureBlocks: number;
  needsVerification: boolean;
  lastVerifiedAt: number | null;
  checks: {
    build: DetailedCheckRecord;
    typecheck: DetailedCheckRecord;
    lint: DetailedCheckRecord;
    tests: DetailedCheckRecord;
    preview: DetailedCheckRecord;
  };
}

function emptyCheck(): DetailedCheckRecord {
  return { status: "not_run", summary: "", errorCount: 0, updatedAt: null };
}

/**
 * Runtime-enforced Verification, Bounded Repair & Non-Repetition Controller.
 * Prevents the agent from:
 *   1. Repeating the exact same failing command/edit unchanged in an infinite loop.
 *   2. Declaring completion after code edits without verifying diagnostics/tests.
 *   3. Burning infinite repair cycles (hard cap via `maxRepairCycles`).
 * Also maintains structured per-check statuses (Build, Typecheck, Lint, Tests, Preview).
 */
export class VerificationLoopController {
  private readonly dirtyFiles = new Set<string>();
  private diagnosticsStatus: VerificationStatus = "unrun";
  private diagnosticsErrorCount = 0;
  private lastDiagnosticsSummary = "";
  private testStatus: VerificationStatus = "unrun";
  private testFailedCount = 0;
  private lastTestSummary = "";
  private repairCyclesUsed = 0;
  private readonly maxRepairCycles: number;
  private repeatedFailureBlocks = 0;
  private lastVerifiedAt: number | null = null;
  private readonly failureHistory = new Map<string, FailedToolSignature>();
  private readonly mutatingVersion = new Map<string, number>();
  private globalMutationSeq = 0;

  private readonly checks: VerificationLoopSnapshot["checks"] = {
    build: emptyCheck(),
    typecheck: emptyCheck(),
    lint: emptyCheck(),
    tests: emptyCheck(),
    preview: emptyCheck(),
  };

  constructor(opts?: { maxRepairCycles?: number }) {
    this.maxRepairCycles = Math.max(1, Math.min(6, opts?.maxRepairCycles ?? 3));
  }

  private hashArgs(toolName: string, args: Record<string, unknown>): string {
    const normalized = JSON.stringify(args ?? {}, Object.keys(args ?? {}).sort());
    return crypto.createHash("sha256").update(`${toolName}:${normalized}`).digest("hex").slice(0, 16);
  }

  /**
   * Call before executing any tool. Returns `{ blocked: true, reason }` if the agent
   * is attempting the exact same failing call unchanged without modifying code in between.
   */
  checkBeforeTool(
    toolName: string,
    args: Record<string, unknown>,
  ): { blocked: boolean; reason?: string } {
    if (
      toolName !== "run_command" &&
      toolName !== "run_tests" &&
      toolName !== "edit_file" &&
      toolName !== "multi_edit_file" &&
      toolName !== "manage_packages"
    ) {
      return { blocked: false };
    }
    const argsHash = this.hashArgs(toolName, args);
    const key = `${toolName}:${argsHash}`;
    const prior = this.failureHistory.get(key);
    const lastMutAtFailure = this.mutatingVersion.get(key) ?? -1;

    if (prior && prior.count >= 2 && lastMutAtFailure === this.globalMutationSeq) {
      this.repeatedFailureBlocks += 1;
      return {
        blocked: true,
        reason:
          `Non-repetition guard: "${toolName}" with identical arguments already failed ${prior.count} times without any intervening code or config change. ` +
          `Last error: ${prior.lastError.slice(0, 260)}. ` +
          `Inspect the relevant files/logs, diagnose the root cause, and change your approach before retrying.`,
      };
    }
    return { blocked: false };
  }

  recordToolOutcome(
    toolName: string,
    args: Record<string, unknown>,
    ok: boolean,
    errorOrSummary?: string,
  ): void {
    const argsHash = this.hashArgs(toolName, args);
    const key = `${toolName}:${argsHash}`;

    // Automatically track build / lint / typecheck / preview signals from real tool invocations
    const now = Date.now();
    if (toolName === "run_command" && typeof args.command === "string") {
      const cmd = args.command.toLowerCase();
      if (/\b(npm|pnpm|yarn|bun)\s+run\s+build\b|\bnext\s+build\b|\bvite\s+build\b/.test(cmd)) {
        this.checks.build = {
          status: ok ? "passed" : "failed",
          summary: (errorOrSummary || (ok ? "Build succeeded" : "Build failed")).slice(0, 320),
          errorCount: ok ? 0 : 1,
          updatedAt: now,
        };
        this.lastVerifiedAt = now;
      } else if (/\btsc\b.*--noemit|\btypecheck\b|\bpyright\b/.test(cmd)) {
        this.checks.typecheck = {
          status: ok ? "passed" : "failed",
          summary: (errorOrSummary || (ok ? "Typecheck clean" : "Typecheck errors")).slice(0, 320),
          errorCount: ok ? 0 : 1,
          updatedAt: now,
        };
        this.lastVerifiedAt = now;
      } else if (/\beslint\b|\bnpm\s+run\s+lint\b|\bbiome\s+check\b/.test(cmd)) {
        this.checks.lint = {
          status: ok ? "passed" : "failed",
          summary: (errorOrSummary || (ok ? "Lint clean" : "Lint errors")).slice(0, 320),
          errorCount: ok ? 0 : 1,
          updatedAt: now,
        };
        this.lastVerifiedAt = now;
      }
    } else if (toolName === "manage_preview") {
      const act = String(args.action || "status");
      if (act === "start" || act === "restart" || act === "status") {
        this.checks.preview = {
          status: ok ? "passed" : "failed",
          summary: (errorOrSummary || (ok ? "Preview live" : "Preview offline")).slice(0, 320),
          errorCount: ok ? 0 : 1,
          updatedAt: now,
        };
        this.lastVerifiedAt = now;
      }
    }

    if (ok) {
      this.failureHistory.delete(key);
      this.mutatingVersion.delete(key);
      return;
    }
    const errText = (errorOrSummary || "Tool execution failed").trim().slice(0, 400);
    const prev = this.failureHistory.get(key);
    this.failureHistory.set(key, {
      toolName,
      argsHash,
      errorFingerprint: crypto.createHash("sha256").update(errText).digest("hex").slice(0, 12),
      count: (prev?.count ?? 0) + 1,
      lastError: errText,
      lastAt: now,
    });
    this.mutatingVersion.set(key, this.globalMutationSeq);
  }

  recordCodeMutation(relPath: string): void {
    const clean = relPath.replace(/^\/+/, "");
    if (!clean) return;
    this.dirtyFiles.add(clean);
    this.globalMutationSeq += 1;
    // Any new code edit invalidates previous diagnostics/test/build passes
    if (this.diagnosticsStatus === "passed") this.diagnosticsStatus = "unrun";
    if (this.testStatus === "passed") this.testStatus = "unrun";
    if (this.checks.typecheck.status === "passed") this.checks.typecheck.status = "not_run";
    if (this.checks.lint.status === "passed") this.checks.lint.status = "not_run";
    if (this.checks.tests.status === "passed") this.checks.tests.status = "not_run";
    if (this.checks.build.status === "passed") this.checks.build.status = "not_run";
  }

  recordDiagnosticsResult(errorCount: number, summary: string): void {
    const now = Date.now();
    this.diagnosticsErrorCount = errorCount;
    this.lastDiagnosticsSummary = summary.slice(0, 1_500);
    this.diagnosticsStatus = errorCount === 0 ? "passed" : "failed";
    this.lastVerifiedAt = now;
    this.checks.typecheck = {
      status: errorCount === 0 ? "passed" : "failed",
      summary: summary.slice(0, 320),
      errorCount,
      updatedAt: now,
    };
    if (/eslint|lint/i.test(summary)) {
      this.checks.lint = {
        status: errorCount === 0 ? "passed" : "failed",
        summary: summary.slice(0, 320),
        errorCount,
        updatedAt: now,
      };
    }
  }

  recordTestResult(opts: {
    passed: boolean;
    skipped?: boolean;
    failedCount?: number;
    summary: string;
  }): void {
    const now = Date.now();
    this.lastTestSummary = opts.summary.slice(0, 1_500);
    this.lastVerifiedAt = now;
    if (opts.skipped) {
      this.testStatus = "no_runner";
      this.testFailedCount = 0;
      this.checks.tests = {
        status: "skipped",
        summary: opts.summary.slice(0, 320) || "No test runner configured",
        errorCount: 0,
        updatedAt: now,
      };
      return;
    }
    this.testFailedCount = opts.failedCount ?? (opts.passed ? 0 : 1);
    this.testStatus = opts.passed ? "passed" : "failed";
    this.checks.tests = {
      status: opts.passed ? "passed" : "failed",
      summary: opts.summary.slice(0, 320),
      errorCount: this.testFailedCount,
      updatedAt: now,
    };
  }

  hasDirtyCodeFiles(): boolean {
    for (const f of this.dirtyFiles) {
      if (/\.(?:tsx?|jsx?|mjs|cjs|py|go|rs|php|json|html|css|scss|sql)$/i.test(f)) {
        return true;
      }
    }
    return false;
  }

  needsCompletionGate(): boolean {
    if (!this.hasDirtyCodeFiles()) return false;
    return (
      this.diagnosticsStatus === "unrun" ||
      this.diagnosticsStatus === "failed" ||
      this.testStatus === "failed"
    );
  }

  canAttemptRepair(): boolean {
    return this.repairCyclesUsed < this.maxRepairCycles;
  }

  consumeRepairCycle(failureReport: string): string {
    this.repairCyclesUsed += 1;
    return [
      `[AUTOMATIC VERIFICATION GATE — Repair Cycle ${this.repairCyclesUsed}/${this.maxRepairCycles}]`,
      `Before completing, automated verification found issues across your modified files (${Array.from(this.dirtyFiles).slice(0, 12).join(", ")}):`,
      failureReport.slice(0, 3_200),
      `Diagnose the root cause, fix the affected files with edit_file / multi_edit_file, and re-run run_diagnostics / run_tests until clean. Do not repeat an identical failing command without changing code or configuration first.`,
    ].join("\n\n");
  }

  getLastDiagnosticsSummary(): string {
    return this.lastDiagnosticsSummary;
  }

  getLastTestSummary(): string {
    return this.lastTestSummary;
  }

  snapshot(): VerificationLoopSnapshot {
    return {
      dirtyFiles: Array.from(this.dirtyFiles),
      diagnosticsStatus: this.diagnosticsStatus,
      diagnosticsErrorCount: this.diagnosticsErrorCount,
      testStatus: this.testStatus,
      testFailedCount: this.testFailedCount,
      repairCyclesUsed: this.repairCyclesUsed,
      maxRepairCycles: this.maxRepairCycles,
      repeatedFailureBlocks: this.repeatedFailureBlocks,
      needsVerification: this.needsCompletionGate(),
      lastVerifiedAt: this.lastVerifiedAt,
      checks: {
        build: { ...this.checks.build },
        typecheck: { ...this.checks.typecheck },
        lint: { ...this.checks.lint },
        tests: { ...this.checks.tests },
        preview: { ...this.checks.preview },
      },
    };
  }
}
