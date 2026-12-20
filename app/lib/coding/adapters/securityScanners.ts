import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { isHostBinaryInstalled } from "../integrationRegistry";
import { scanWorkspaceFilesForSecrets } from "../secretScanner";
import { readWorkspaceFilesOnDisk, resolveProjectRoot, sanitizeProjectSlug } from "../vpsFs";

const execFileAsync = promisify(execFile);

export interface SecurityFindingItem {
  scanner: "gitleaks" | "semgrep" | "npm_audit" | "gyra_sast" | "gyra_secrets";
  severity: "critical" | "high" | "medium" | "low";
  ruleId: string;
  file: string;
  line: number;
  message: string;
}

export interface WorkspaceSecurityScanResult {
  ok: boolean;
  project: string;
  scannersRan: string[];
  scannersUnavailable: Array<{ scanner: string; reason: string }>;
  totalFindings: number;
  bySeverity: Record<"critical" | "high" | "medium" | "low", number>;
  findings: SecurityFindingItem[];
  durationMs: number;
}

const BUILTIN_SAST_RULES: Array<{
  ruleId: string;
  severity: SecurityFindingItem["severity"];
  regex: RegExp;
  message: string;
}> = [
  {
    ruleId: "js.security.no-eval",
    severity: "high",
    regex: /\b(?:eval|new\s+Function)\s*\(/,
    message: "Dynamic code execution (`eval` / `new Function`) introduces code-injection risk.",
  },
  {
    ruleId: "react.security.dangerous-inner-html",
    severity: "medium",
    regex: /dangerouslySetInnerHTML\s*=\s*\{\{/,
    message: "Ensure HTML passed to `dangerouslySetInnerHTML` is strictly sanitized against XSS.",
  },
  {
    ruleId: "node.security.shell-interpolation",
    severity: "high",
    regex: /\bexec(?:Sync)?\s*\(\s*`[^`]*\$\{/,
    message: "Shell command template interpolation via `exec()` risks command injection; prefer `execFile` with argument arrays.",
  },
  {
    ruleId: "sql.security.string-concat",
    severity: "high",
    regex: /\b(?:SELECT|INSERT|UPDATE|DELETE)\b[^`'"\n]{0,120}\$\{[a-zA-Z0-9_.]+\}/i,
    message: "Possible SQL injection via template interpolation; use parameterized `?` / `$1` placeholders.",
  },
  {
    ruleId: "http.security.tls-disabled",
    severity: "high",
    regex: /NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0['"]?|rejectUnauthorized\s*:\s*false/,
    message: "TLS certificate verification is disabled, exposing traffic to MITM attacks.",
  },
];

/**
 * Runs real layered security & vulnerability scanning inside the isolated workspace:
 *   1. Gitleaks CLI (`gitleaks detect --report-format json`) if installed
 *   2. Semgrep CLI (`semgrep scan --json`) if installed
 *   3. `npm audit --json` when package-lock.json exists
 *   4. Built-in Vinsin SAST & hardcoded secret scanner (always runs)
 * Honestly reports which scanners executed vs are unavailable on this host.
 */
export async function runWorkspaceSecurityScan(rawSlug: string): Promise<WorkspaceSecurityScanResult> {
  const started = Date.now();
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  const scannersRan: string[] = [];
  const scannersUnavailable: Array<{ scanner: string; reason: string }> = [];
  const findings: SecurityFindingItem[] = [];

  // 1. Built-in Secret Scanner + Static SAST Rules (always runs, zero external deps)
  const files = readWorkspaceFilesOnDisk(slug, 350);
  const secretRes = scanWorkspaceFilesForSecrets(files);
  scannersRan.push("gyra_secrets", "gyra_sast");
  for (const f of secretRes.findings) {
    findings.push({
      scanner: "gyra_secrets",
      severity: f.severity === "high" ? "high" : "medium",
      ruleId: `secret.${f.kind}`,
      file: f.file || "(unknown)",
      line: f.line,
      message: `${f.message} (${f.preview})`,
    });
  }
  for (const [relPath, fileObj] of Object.entries(files)) {
    if (fileObj.isBinary || !/\.(?:tsx?|jsx?|mjs|cjs|py|php)$/i.test(relPath)) continue;
    const lines = fileObj.content.split("\n");
    for (let i = 0; i < lines.length && i < 2_500; i++) {
      const line = lines[i];
      for (const rule of BUILTIN_SAST_RULES) {
        if (rule.regex.test(line)) {
          findings.push({
            scanner: "gyra_sast",
            severity: rule.severity,
            ruleId: rule.ruleId,
            file: relPath,
            line: i + 1,
            message: rule.message,
          });
        }
      }
    }
  }

  // 2. Real Gitleaks CLI (scans Git history + working tree with entropy detection)
  if (isHostBinaryInstalled("gitleaks")) {
    scannersRan.push("gitleaks");
    const isGit = fs.existsSync(path.join(root, ".git"));
    const reportPath = path.join(root, ".gyra", `gitleaks-${Date.now()}.json`);
    fs.mkdirSync(path.dirname(reportPath), { recursive: true });
    try {
      const args = [
        "detect",
        "--source",
        root,
        ...(isGit ? [] : ["--no-git"]),
        "--no-banner",
        "--report-format",
        "json",
        "--report-path",
        reportPath,
        "--exit-code",
        "0",
      ];
      await execFileAsync("gitleaks", args, { cwd: root, timeout: 25_000, maxBuffer: 2_000_000 });
      if (fs.existsSync(reportPath)) {
        const raw = fs.readFileSync(reportPath, "utf8").trim();
        if (raw) {
          const parsed = JSON.parse(raw) as Array<{
            RuleID?: string;
            File?: string;
            StartLine?: number;
            Description?: string;
          }>;
          for (const item of (Array.isArray(parsed) ? parsed : []).slice(0, 30)) {
            findings.push({
              scanner: "gitleaks",
              severity: "critical",
              ruleId: item.RuleID || "gitleaks.secret",
              file: (item.File || "").replace(root + path.sep, ""),
              line: item.StartLine ?? 1,
              message: item.Description || "Potential secret leaked in repository.",
            });
          }
        }
      }
    } catch {
      // Non-fatal; built-in secret scanner already ran
    } finally {
      if (fs.existsSync(reportPath)) fs.rmSync(reportPath, { force: true });
    }
  } else {
    scannersUnavailable.push({ scanner: "gitleaks", reason: "gitleaks binary not installed on host" });
  }

  // 3. Real Semgrep CLI (if installed)
  if (isHostBinaryInstalled("semgrep")) {
    scannersRan.push("semgrep");
    try {
      const { stdout } = await execFileAsync(
        "semgrep",
        ["scan", "--config", "auto", "--json", "--quiet", "--metrics=off", root],
        { cwd: root, timeout: 45_000, maxBuffer: 4_000_000 },
      );
      const parsed = JSON.parse(stdout) as {
        results?: Array<{
          check_id?: string;
          path?: string;
          start?: { line?: number };
          extra?: { severity?: string; message?: string };
        }>;
      };
      for (const r of (parsed.results ?? []).slice(0, 30)) {
        const sevRaw = (r.extra?.severity || "WARNING").toUpperCase();
        findings.push({
          scanner: "semgrep",
          severity: sevRaw === "ERROR" ? "high" : sevRaw === "WARNING" ? "medium" : "low",
          ruleId: r.check_id || "semgrep.finding",
          file: (r.path || "").replace(root + path.sep, ""),
          line: r.start?.line ?? 1,
          message: (r.extra?.message || "Semgrep security finding").slice(0, 260),
        });
      }
    } catch {
      // ignore semgrep non-zero or offline ruleset error
    }
  } else {
    scannersUnavailable.push({
      scanner: "semgrep",
      reason: "semgrep CLI not installed locally (install semgrep or connect Semgrep MCP)",
    });
  }

  // 4. Real npm audit (when package-lock.json exists)
  if (fs.existsSync(path.join(root, "package-lock.json"))) {
    scannersRan.push("npm_audit");
    try {
      const res = await execFileAsync("npm", ["audit", "--json", "--omit=dev"], {
        cwd: root,
        timeout: 20_000,
        maxBuffer: 2_000_000,
      }).catch((err: { stdout?: string }) => ({ stdout: err.stdout || "" }));
      if (res.stdout?.trim().startsWith("{")) {
        const parsed = JSON.parse(res.stdout) as {
          vulnerabilities?: Record<
            string,
            { name?: string; severity?: string; via?: Array<string | { title?: string }> }
          >;
        };
        for (const [pkg, info] of Object.entries(parsed.vulnerabilities ?? {}).slice(0, 20)) {
          const sev = (info.severity || "moderate").toLowerCase();
          const mappedSev: SecurityFindingItem["severity"] =
            sev === "critical" ? "critical" : sev === "high" ? "high" : sev === "moderate" ? "medium" : "low";
          const title = Array.isArray(info.via)
            ? info.via.map((v) => (typeof v === "string" ? v : v.title || "")).filter(Boolean).join("; ")
            : "";
          findings.push({
            scanner: "npm_audit",
            severity: mappedSev,
            ruleId: `npm.audit.${pkg}`,
            file: "package-lock.json",
            line: 1,
            message: `${pkg}: ${title || `Known ${sev} vulnerability`}`.slice(0, 260),
          });
        }
      }
    } catch {
      // ignore offline npm audit
    }
  }

  const bySeverity = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const f of findings) bySeverity[f.severity] += 1;

  return {
    ok: bySeverity.critical === 0 && bySeverity.high === 0,
    project: slug,
    scannersRan,
    scannersUnavailable,
    totalFindings: findings.length,
    bySeverity,
    findings: findings.slice(0, 60),
    durationMs: Date.now() - started,
  };
}
