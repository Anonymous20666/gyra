import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { VPS_WORKSPACES_ROOT, resolveProjectRoot, sanitizeProjectSlug } from "./vpsFs";

const ENV_KEY_REGEX = /^[A-Z][A-Z0-9_]{0,63}$/;

function getFallbackKeyFile(): string {
  const rootDir = VPS_WORKSPACES_ROOT || process.env.GYRA_WORKSPACES_ROOT || "/srv/workspaces";
  return path.join(rootDir, ".gyra-devpack", "local-vault-master.key");
}

interface EncryptedSecretEntry {
  iv: string;
  authTag: string;
  ciphertext: string;
  description?: string;
  updatedAt: string;
}

interface WorkspaceVaultFile {
  version: 1;
  algorithm: "aes-256-gcm";
  secrets: Record<string, EncryptedSecretEntry>;
}

export interface MaskedSecretSummary {
  name: string;
  masked: string;
  length: number;
  description?: string;
  updatedAt?: string;
  storage: "aes256_gcm_vault" | "dotenv";
}

let cachedFallbackWarningLogged = false;

export function resolveVaultMasterKey(): { key: Buffer; usingFallbackDevKey: boolean; warning?: string } {
  const rawEnvKey = (process.env.GYRA_VAULT_MASTER_KEY || "").trim();
  if (rawEnvKey) {
    if (/^[0-9a-fA-F]{64}$/.test(rawEnvKey)) {
      return { key: Buffer.from(rawEnvKey, "hex"), usingFallbackDevKey: false };
    }
    const derived = crypto.createHash("sha256").update(rawEnvKey, "utf8").digest();
    return { key: derived, usingFallbackDevKey: false };
  }

  // Fallback generated local dev master key with explicit warning
  const fallbackKeyFile = getFallbackKeyFile();
  fs.mkdirSync(path.dirname(fallbackKeyFile), { recursive: true });
  let hexKey = "";
  if (fs.existsSync(fallbackKeyFile)) {
    hexKey = fs.readFileSync(fallbackKeyFile, "utf8").trim();
  }
  if (!/^[0-9a-fA-F]{64}$/.test(hexKey)) {
    hexKey = crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(fallbackKeyFile, `${hexKey}\n`, { mode: 0o600 });
  }
  const warning =
    "GYRA_VAULT_MASTER_KEY is unset in server environment; using auto-generated local dev key. Set GYRA_VAULT_MASTER_KEY (openssl rand -hex 32) for production deployments.";
  if (!cachedFallbackWarningLogged) {
    cachedFallbackWarningLogged = true;
    console.warn(`[Gyra Vault] ${warning}`);
  }
  return {
    key: Buffer.from(hexKey, "hex"),
    usingFallbackDevKey: true,
    warning,
  };
}

function vaultFilePath(rawSlug: string): string {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  return path.join(root, ".gyra", "vault.enc.json");
}

function readRawVault(rawSlug: string): WorkspaceVaultFile {
  const fp = vaultFilePath(rawSlug);
  if (!fs.existsSync(fp)) {
    return { version: 1, algorithm: "aes-256-gcm", secrets: {} };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(fp, "utf8")) as WorkspaceVaultFile;
    if (parsed && typeof parsed.secrets === "object") {
      return parsed;
    }
  } catch {
    // corrupted vault file
  }
  return { version: 1, algorithm: "aes-256-gcm", secrets: {} };
}

function writeRawVault(rawSlug: string, vault: WorkspaceVaultFile): void {
  const fp = vaultFilePath(rawSlug);
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  fs.writeFileSync(fp, JSON.stringify(vault, null, 2), { mode: 0o600 });
}

function encryptSecretValue(plaintext: string, masterKey: Buffer): { iv: string; authTag: string; ciphertext: string } {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", masterKey, iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    iv: iv.toString("hex"),
    authTag: authTag.toString("hex"),
    ciphertext: enc.toString("hex"),
  };
}

function decryptSecretValue(entry: EncryptedSecretEntry, masterKey: Buffer): string | null {
  try {
    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      masterKey,
      Buffer.from(entry.iv, "hex"),
    );
    decipher.setAuthTag(Buffer.from(entry.authTag, "hex"));
    const dec = Buffer.concat([
      decipher.update(Buffer.from(entry.ciphertext, "hex")),
      decipher.final(),
    ]);
    return dec.toString("utf8");
  } catch {
    return null;
  }
}

function maskValue(val: string): string {
  if (val.length <= 4) return "••••";
  return `${val.slice(0, 2)}${"•".repeat(Math.min(10, val.length - 4))}${val.slice(-2)}`;
}

function readDotEnvMap(rawSlug: string): Record<string, string> {
  const slug = sanitizeProjectSlug(rawSlug);
  const root = resolveProjectRoot(slug);
  const envPath = path.join(root, ".env");
  const out: Record<string, string> = {};
  if (!fs.existsSync(envPath)) return out;
  try {
    for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith("#")) continue;
      const eq = t.indexOf("=");
      if (eq > 0) {
        const k = t.slice(0, eq).trim();
        const v = t.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
        if (ENV_KEY_REGEX.test(k)) out[k] = v;
      }
    }
  } catch {
    // ignore malformed .env
  }
  return out;
}

export function setVaultSecret(
  rawSlug: string,
  rawName: string,
  rawValue: string,
  description?: string,
): { secrets: MaskedSecretSummary[]; warning?: string } {
  const slug = sanitizeProjectSlug(rawSlug);
  const name = rawName.trim().toUpperCase();
  if (!ENV_KEY_REGEX.test(name)) {
    throw new Error(
      `Invalid secret name "${rawName}". Use uppercase letters, digits, and underscores (e.g. STRIPE_SECRET_KEY).`,
    );
  }
  const cleanValue = String(rawValue ?? "").replace(/\r?\n/g, "");
  if (!cleanValue) {
    throw new Error(`Secret "${name}" value cannot be empty.`);
  }

  const { key, warning } = resolveVaultMasterKey();
  const vault = readRawVault(slug);
  const encrypted = encryptSecretValue(cleanValue, key);
  vault.secrets[name] = {
    ...encrypted,
    description: description?.trim().slice(0, 180) || vault.secrets[name]?.description,
    updatedAt: new Date().toISOString(),
  };
  writeRawVault(slug, vault);

  return {
    secrets: listMaskedVaultSecrets(slug),
    ...(warning ? { warning } : {}),
  };
}

export function deleteVaultSecret(
  rawSlug: string,
  rawName: string,
): { deleted: boolean; secrets: MaskedSecretSummary[] } {
  const slug = sanitizeProjectSlug(rawSlug);
  const name = rawName.trim().toUpperCase();
  const vault = readRawVault(slug);
  const existed = Boolean(vault.secrets[name]);
  delete vault.secrets[name];
  writeRawVault(slug, vault);

  // Also remove from legacy .env if present so deleted secrets never linger
  const root = resolveProjectRoot(slug);
  const envPath = path.join(root, ".env");
  if (fs.existsSync(envPath)) {
    const dotMap = readDotEnvMap(slug);
    if (name in dotMap) {
      delete dotMap[name];
      const nextText = Object.entries(dotMap)
        .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
        .join("\n");
      fs.writeFileSync(envPath, nextText ? `${nextText}\n` : "", { mode: 0o600 });
    }
  }

  return { deleted: existed, secrets: listMaskedVaultSecrets(slug) };
}

export function decryptWorkspaceSecretsMap(rawSlug: string): Record<string, string> {
  const slug = sanitizeProjectSlug(rawSlug);
  const merged: Record<string, string> = { ...readDotEnvMap(slug) };
  const vault = readRawVault(slug);
  const { key } = resolveVaultMasterKey();
  for (const [name, entry] of Object.entries(vault.secrets)) {
    const plain = decryptSecretValue(entry, key);
    if (plain !== null) {
      merged[name] = plain;
    }
  }
  return merged;
}

export function listMaskedVaultSecrets(rawSlug: string): MaskedSecretSummary[] {
  const slug = sanitizeProjectSlug(rawSlug);
  const dotMap = readDotEnvMap(slug);
  const vault = readRawVault(slug);
  const { key } = resolveVaultMasterKey();
  const out = new Map<string, MaskedSecretSummary>();

  for (const [name, val] of Object.entries(dotMap)) {
    out.set(name, {
      name,
      masked: maskValue(val),
      length: val.length,
      storage: "dotenv",
    });
  }

  for (const [name, entry] of Object.entries(vault.secrets)) {
    const plain = decryptSecretValue(entry, key);
    if (plain !== null) {
      out.set(name, {
        name,
        masked: maskValue(plain),
        length: plain.length,
        description: entry.description,
        updatedAt: entry.updatedAt,
        storage: "aes256_gcm_vault",
      });
    }
  }

  return Array.from(out.values()).sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Redacts any stored workspace secret value (>= 5 chars) from terminal stdout/stderr,
 * daemon ring buffers, and tool observations so secrets never leak into logs or LLM context.
 */
export function scrubWorkspaceSecretValues(text: string, rawSlug: string): string {
  if (!text) return "";
  try {
    const secrets = decryptWorkspaceSecretsMap(rawSlug);
    let scrubbed = text;
    // Replace longest secret values first to prevent partial prefix leaks
    const entries = Object.entries(secrets)
      .filter(([, val]) => typeof val === "string" && val.length >= 5)
      .sort((a, b) => b[1].length - a[1].length);
    for (const [key, val] of entries) {
      if (scrubbed.includes(val)) {
        scrubbed = scrubbed.split(val).join(`[REDACTED:${key}]`);
      }
    }
    return scrubbed;
  } catch {
    return text;
  }
}
