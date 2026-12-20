import path from "node:path";

export interface SecretFinding {
  kind: string;
  severity: "high" | "medium";
  file?: string;
  line: number;
  preview: string;
  message: string;
}

export interface SecretScanResult {
  clean: boolean;
  findings: SecretFinding[];
}

interface SecretPatternRule {
  kind: string;
  severity: "high" | "medium";
  regex: RegExp;
  message: string;
}

const SECRET_RULES: SecretPatternRule[] = [
  {
    kind: "private_key",
    severity: "high",
    regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/g,
    message: "Hardcoded private key block detected.",
  },
  {
    kind: "aws_access_key",
    severity: "high",
    regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
    message: "AWS access key ID detected.",
  },
  {
    kind: "github_token",
    severity: "high",
    regex: /\b(?:ghp_[A-Za-z0-9]{24,}|github_pat_[A-Za-z0-9_]{30,}|gho_[A-Za-z0-9]{24,}|ghu_[A-Za-z0-9]{24,}|ghs_[A-Za-z0-9]{24,})\b/g,
    message: "GitHub personal/OAuth access token detected.",
  },
  {
    kind: "anthropic_key",
    severity: "high",
    regex: /\bsk-ant-[A-Za-z0-9_-]{24,}\b/g,
    message: "Anthropic API key detected.",
  },
  {
    kind: "openai_key",
    severity: "high",
    regex: /\bsk-(?:proj-|live-|svcacct-)?[A-Za-z0-9_-]{28,}\b/g,
    message: "OpenAI-format API key detected.",
  },
  {
    kind: "stripe_live_key",
    severity: "high",
    regex: /\b(?:sk|rk)_live_[A-Za-z0-9]{18,}\b/g,
    message: "Stripe live secret key detected.",
  },
  {
    kind: "google_api_key",
    severity: "high",
    regex: /\bAIza[0-9A-Za-z_-]{35}\b/g,
    message: "Google API key detected.",
  },
  {
    kind: "slack_token",
    severity: "high",
    regex: /\bxox[baprs]-[A-Za-z0-9-]{18,}\b/g,
    message: "Slack workspace token detected.",
  },
  {
    kind: "groq_or_gyra_or_vercel_key",
    severity: "high",
    regex: /\b(?:gsk_[A-Za-z0-9]{20,}|gyra_[A-Za-z0-9]{18,}|xpl_[A-Za-z0-9]{20,}|vcp_[A-Za-z0-9]{20,})\b/g,
    message: "Provider API token detected.",
  },
  {
    kind: "telegram_bot_token",
    severity: "high",
    regex: /\b\d{8,11}:[A-Za-z0-9_-]{30,45}\b/g,
    message: "Telegram bot token detected.",
  },
  {
    kind: "database_credentials_url",
    severity: "high",
    regex: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^/\s:@]+:[^/\s@]{8,}@[A-Za-z0-9.-]+/gi,
    message: "Database URL with embedded password detected.",
  },
];

const SAFE_PLACEHOLDER_RE =
  /(?:example|sample|dummy|placeholder|your[_-]?|replace[_-]?me|changeme|xxxx+|00000000|test[_-]?key|mock[_-]?token|fake[_-]?|localhost|127\.0\.0\.1)/i;

const EXEMPT_FILE_BASENAMES = new Set([
  ".env.example",
  ".env.sample",
  ".env.template",
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
]);

function maskPreview(raw: string): string {
  if (raw.length <= 10) return "[REDACTED]";
  return `${raw.slice(0, 5)}…${raw.slice(-4)}`;
}

/**
 * Returns true if the relative path points to a protected workspace secret/env file
 * that should not be blindly deleted, renamed, copied, or committed.
 */
export function isProtectedSecretFilePath(relPath: string): boolean {
  const clean = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  const base = path.posix.basename(clean).toLowerCase();
  if (EXEMPT_FILE_BASENAMES.has(base)) return false;
  if (base === ".env" || (base.startsWith(".env.") && !base.endsWith(".example") && !base.endsWith(".sample"))) {
    return true;
  }
  if (base === "vault.enc.json" || clean.includes(".gyra/vault")) {
    return true;
  }
  return false;
}

/**
 * Scans arbitrary text (source file, unified diff, prompt, or sub-agent input)
 * for hardcoded credentials and API keys.
 */
export function scanTextForSecrets(text: string, filePath?: string): SecretScanResult {
  if (!text) return { clean: true, findings: [] };
  if (filePath) {
    const base = path.posix.basename(filePath.replace(/\\/g, "/")).toLowerCase();
    if (EXEMPT_FILE_BASENAMES.has(base) || base.endsWith(".test.ts") || base.endsWith(".spec.ts")) {
      // Still catch real private keys even in tests, but skip generic fixtures
    }
  }

  const findings: SecretFinding[] = [];
  const seen = new Set<string>();
  const lines = text.split("\n");

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line || line.length > 4_000) continue;
    // Skip lines explicitly reading from environment variables without literal secret
    if (/process\.env\.[A-Z0-9_]+|os\.environ|import\.meta\.env/.test(line) && !/-----BEGIN/.test(line)) {
      continue;
    }

    for (const rule of SECRET_RULES) {
      rule.regex.lastIndex = 0;
      let match = rule.regex.exec(line);
      while (match) {
        const hit = match[0];
        if (!SAFE_PLACEHOLDER_RE.test(hit) && !SAFE_PLACEHOLDER_RE.test(line.slice(Math.max(0, match.index - 24), match.index + hit.length + 24))) {
          const dedupKey = `${rule.kind}:${i + 1}:${hit.slice(0, 12)}`;
          if (!seen.has(dedupKey)) {
            seen.add(dedupKey);
            findings.push({
              kind: rule.kind,
              severity: rule.severity,
              file: filePath,
              line: i + 1,
              preview: maskPreview(hit),
              message: rule.message,
            });
          }
        }
        match = rule.regex.exec(line);
      }
    }
  }

  return {
    clean: findings.length === 0,
    findings: findings.slice(0, 30),
  };
}

/**
 * Scans a map of workspace files (excluding `.env` vault files and lockfiles)
 * before committing or pushing to Git/GitHub.
 */
export function scanWorkspaceFilesForSecrets(
  files: Record<string, { content: string; isBinary?: boolean }>,
): SecretScanResult {
  const allFindings: SecretFinding[] = [];
  for (const [relPath, file] of Object.entries(files)) {
    if (file.isBinary) continue;
    const base = path.posix.basename(relPath).toLowerCase();
    if (EXEMPT_FILE_BASENAMES.has(base)) continue;
    if (isProtectedSecretFilePath(relPath)) {
      allFindings.push({
        kind: "protected_env_file",
        severity: "high",
        file: relPath,
        line: 1,
        preview: relPath,
        message: `Protected environment/vault file "${relPath}" must not be committed to Git.`,
      });
      continue;
    }
    const res = scanTextForSecrets(file.content, relPath);
    if (!res.clean) {
      allFindings.push(...res.findings);
    }
  }
  return {
    clean: allFindings.length === 0,
    findings: allFindings.slice(0, 40),
  };
}

/**
 * Redacts detected hardcoded secrets from logs, terminal output, or sub-agent payloads.
 */
export function redactSecretsInText(text: string): string {
  if (!text) return "";
  let out = text;
  for (const rule of SECRET_RULES) {
    rule.regex.lastIndex = 0;
    out = out.replace(rule.regex, (hit) => {
      if (SAFE_PLACEHOLDER_RE.test(hit)) return hit;
      return `[REDACTED_${rule.kind.toUpperCase()}]`;
    });
  }
  return out;
}
