import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  VPS_WORKSPACES_ROOT,
  createVpsProjectOnDisk,
  readWorkspaceFilesOnDisk,
  sanitizeProjectSlug,
  writeWorkspaceFileOnDisk,
} from "./vpsFs";

export type WorkspaceShareAccessMode = "collaborate" | "fork";

export interface WorkspaceShareRecord {
  id: string;
  projectSlug: string;
  projectName: string;
  recipients: string[];
  senderName: string;
  note: string;
  accessMode: WorkspaceShareAccessMode;
  fileCount: number;
  filePaths: string[];
  createdAt: string;
  expiresAt: string;
  revoked: boolean;
  emailDelivery: "sent" | "not_configured" | "failed";
  emailProviderId?: string;
}

const SHARES_DIR = path.join(VPS_WORKSPACES_ROOT, ".gyra-shares");
const SHARE_ID_RE = /^[A-Za-z0-9_-]{8,32}$/;
const EMAIL_RE = /^[^\s@<>(),;:"[\]\\]+@[^\s@<>(),;:"[\]\\]+\.[^\s@<>(),;:"[\]\\]{2,}$/;

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function parseAndValidateRecipientEmails(
  input: string | string[],
  maxRecipients = 5,
): { emails: string[]; invalid: string[] } {
  const parts = Array.isArray(input)
    ? input.flatMap((entry) => String(entry).split(/[,;\n]+/))
    : String(input).split(/[,;\n]+/);

  const seen = new Set<string>();
  const emails: string[] = [];
  const invalid: string[] = [];

  for (const raw of parts) {
    const cleaned = raw.trim().toLowerCase();
    if (!cleaned) continue;
    // Reject CR/LF header injection or overly long addresses
    if (/[\r\n]/.test(cleaned) || cleaned.length > 254 || !EMAIL_RE.test(cleaned)) {
      invalid.push(cleaned);
      continue;
    }
    if (!seen.has(cleaned)) {
      seen.add(cleaned);
      emails.push(cleaned);
    }
  }

  return {
    emails: emails.slice(0, maxRecipients),
    invalid,
  };
}

export function isValidShareId(id: string): boolean {
  return SHARE_ID_RE.test(id);
}

export function isShareExpired(record: WorkspaceShareRecord, nowMs = Date.now()): boolean {
  const exp = Date.parse(record.expiresAt);
  if (Number.isNaN(exp)) return false;
  return exp <= nowMs;
}

export function buildWorkspaceShareUrl(origin: string, projectSlug: string, shareId: string): string {
  const safeOrigin = origin.replace(/\/+$/, "");
  const params = new URLSearchParams({
    project: sanitizeProjectSlug(projectSlug),
    share: shareId,
  });
  return `${safeOrigin}/coding?${params.toString()}`;
}

export function buildWorkspaceMailtoUrl(params: {
  recipients: string[];
  projectName: string;
  projectSlug: string;
  senderName: string;
  note: string;
  accessMode: WorkspaceShareAccessMode;
  shareUrl: string;
  fileCount: number;
}): string {
  const subject = `${params.senderName ? `${params.senderName} shared` : "Shared"} Vinsin workspace: ${params.projectName}`;
  const modeLabel =
    params.accessMode === "fork"
      ? "Clone / Fork Handoff (creates your own isolated copy)"
      : "Live Workspace Access";

  const lines = [
    `Hi,`,
    ``,
    `${params.senderName || "A teammate"} shared the Vinsin coding workspace "${params.projectName}" (${params.projectSlug}, ${params.fileCount} ${params.fileCount === 1 ? "file" : "files"}) with you.`,
    `Access mode: ${modeLabel}`,
    ...(params.note.trim() ? [``, `Handoff note:`, params.note.trim()] : []),
    ``,
    `Open workspace:`,
    params.shareUrl,
  ];

  const query = new URLSearchParams({
    subject,
    body: lines.join("\n"),
  });
  return `mailto:${params.recipients.join(",")}?${query.toString().replace(/\+/g, "%20")}`;
}

export function buildWorkspaceHandoffEmailHtml(params: {
  projectName: string;
  projectSlug: string;
  senderName: string;
  note: string;
  accessMode: WorkspaceShareAccessMode;
  shareUrl: string;
  fileCount: number;
  filePaths: string[];
  expiresAt: string;
}): string {
  const safeProjectName = escapeHtml(params.projectName);
  const safeSlug = escapeHtml(params.projectSlug);
  const safeSender = escapeHtml(params.senderName || "A teammate");
  const safeNote = escapeHtml(params.note.trim());
  const safeUrl = escapeHtml(params.shareUrl);
  const modeTitle =
    params.accessMode === "fork" ? "Clone / Handoff Copy" : "Live Workspace Access";
  const modeDesc =
    params.accessMode === "fork"
      ? "Open this handoff link and clone all files into your own isolated Vinsin sandbox."
      : "Open this link to jump straight into the live workspace, inspect files, and run sandbox commands.";
  const expiryLabel = escapeHtml(
    new Date(params.expiresAt).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }),
  );

  const previewFiles = params.filePaths
    .slice(0, 6)
    .map(
      (fp) =>
        `<div style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:#d4d4d8;padding:4px 0;border-bottom:1px solid #23252d;">${escapeHtml(fp)}</div>`,
    )
    .join("");

  const extraCount = Math.max(0, params.fileCount - 6);

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Workspace Handoff: ${safeProjectName}</title>
</head>
<body style="margin:0;padding:0;background:#0a0b0e;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#0a0b0e;padding:32px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#111318;border:1px solid #242731;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="padding:24px 32px;border-bottom:1px solid #242731;">
              <table role="presentation" width="100%">
                <tr>
                  <td style="font-size:18px;font-weight:700;color:#ffffff;letter-spacing:-0.3px;">Vinsin</td>
                  <td align="right" style="font-size:11px;font-weight:600;letter-spacing:1.2px;text-transform:uppercase;color:#38bdf8;">Developer Handoff</td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;">
              <div style="font-size:12px;font-weight:600;color:#38bdf8;margin-bottom:10px;">
                ${safeSender} passed you a workspace
              </div>
              <h1 style="margin:0 0 14px 0;font-size:26px;line-height:1.2;color:#ffffff;font-weight:700;">
                ${safeProjectName}
              </h1>
              <p style="margin:0 0 22px 0;font-size:14px;line-height:22px;color:#a1a1aa;">
                ${modeDesc}
              </p>

              <div style="background:#171a22;border:1px solid #272b36;border-radius:12px;padding:18px 20px;margin-bottom:20px;">
                <div style="font-size:11px;font-weight:600;letter-spacing:0.8px;text-transform:uppercase;color:#71717a;margin-bottom:6px;">
                  Workspace Details
                </div>
                <div style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;color:#f4f4f6;margin-bottom:6px;">
                  /workspace/${safeSlug} &middot; ${params.fileCount} ${params.fileCount === 1 ? "file" : "files"}
                </div>
                <div style="font-size:12px;color:#34d399;font-weight:600;">
                  ${modeTitle} &middot; Expires ${expiryLabel}
                </div>
              </div>

              ${
                safeNote
                  ? `<div style="background:#121722;border-left:3px solid #38bdf8;border-radius:8px;padding:14px 16px;margin-bottom:22px;">
                      <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.6px;color:#7dd3fc;margin-bottom:6px;">Handoff Note</div>
                      <div style="font-size:13.5px;line-height:21px;color:#e4e4e7;white-space:pre-wrap;">${safeNote}</div>
                    </div>`
                  : ""
              }

              ${
                previewFiles
                  ? `<div style="background:#0d0f14;border:1px solid #23252d;border-radius:10px;padding:12px 16px;margin-bottom:26px;">
                      <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.6px;color:#71717a;margin-bottom:6px;">Included Files</div>
                      ${previewFiles}
                      ${
                        extraCount > 0
                          ? `<div style="font-size:11.5px;color:#71717a;padding-top:6px;">+ ${extraCount} more ${extraCount === 1 ? "file" : "files"}</div>`
                          : ""
                      }
                    </div>`
                  : ""
              }

              <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:24px;">
                <tr>
                  <td align="center" bgcolor="#2563eb" style="border-radius:10px;">
                    <a href="${safeUrl}" style="display:inline-block;padding:13px 26px;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;">
                      Open Workspace in Vinsin &rarr;
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin:0;font-size:12px;line-height:19px;color:#71717a;word-break:break-all;">
                Direct link: <a href="${safeUrl}" style="color:#60a5fa;text-decoration:underline;">${safeUrl}</a>
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 32px;background:#0d0f14;border-top:1px solid #1e212b;font-size:11.5px;color:#71717a;">
              Sent from Vinsin Autonomous Coding Workspace. If you weren't expecting this handoff, you can safely ignore this email.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function ensureSharesDir(baseDir = SHARES_DIR): string {
  fs.mkdirSync(baseDir, { recursive: true });
  return baseDir;
}

function resolveShareFilePath(shareId: string, baseDir = SHARES_DIR): string {
  if (!isValidShareId(shareId)) {
    throw new Error("Invalid share ID.");
  }
  const root = path.resolve(ensureSharesDir(baseDir));
  const abs = path.resolve(root, `${shareId}.json`);
  if (!abs.startsWith(root + path.sep)) {
    throw new Error("Invalid share path.");
  }
  return abs;
}

export function createShareId(): string {
  return randomBytes(12).toString("base64url");
}

export function saveWorkspaceShareRecord(
  record: WorkspaceShareRecord,
  baseDir = SHARES_DIR,
): WorkspaceShareRecord {
  const abs = resolveShareFilePath(record.id, baseDir);
  fs.writeFileSync(abs, JSON.stringify(record, null, 2) + "\n", "utf8");
  return record;
}

export function readWorkspaceShareRecord(
  shareId: string,
  baseDir = SHARES_DIR,
): WorkspaceShareRecord | null {
  if (!isValidShareId(shareId)) return null;
  try {
    const abs = resolveShareFilePath(shareId, baseDir);
    if (!fs.existsSync(abs)) return null;
    const parsed = JSON.parse(fs.readFileSync(abs, "utf8")) as WorkspaceShareRecord;
    return parsed;
  } catch {
    return null;
  }
}

export function listWorkspaceSharesForProject(
  projectSlug: string,
  baseDir = SHARES_DIR,
): WorkspaceShareRecord[] {
  const safeSlug = sanitizeProjectSlug(projectSlug);
  const dir = ensureSharesDir(baseDir);
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const results: WorkspaceShareRecord[] = [];
  const now = Date.now();

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
    try {
      const parsed = JSON.parse(
        fs.readFileSync(path.join(dir, entry.name), "utf8"),
      ) as WorkspaceShareRecord;
      if (parsed.projectSlug === safeSlug && !parsed.revoked && !isShareExpired(parsed, now)) {
        results.push(parsed);
      }
    } catch {
      // skip corrupted share file
    }
  }

  return results.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export function revokeWorkspaceShareRecord(
  shareId: string,
  baseDir = SHARES_DIR,
): boolean {
  const existing = readWorkspaceShareRecord(shareId, baseDir);
  if (!existing) return false;
  existing.revoked = true;
  saveWorkspaceShareRecord(existing, baseDir);
  return true;
}

export function cloneSharedWorkspaceOnDisk(
  record: WorkspaceShareRecord,
  requestedSlug?: string,
): { slug: string; fileCount: number } {
  const sourceFiles = readWorkspaceFilesOnDisk(record.projectSlug);
  const suffix = randomBytes(3).toString("hex");
  const targetSlug = sanitizeProjectSlug(
    requestedSlug?.trim() || `${record.projectSlug}-copy-${suffix}`,
  );
  createVpsProjectOnDisk(targetSlug);

  let copied = 0;
  for (const [relPath, file] of Object.entries(sourceFiles)) {
    writeWorkspaceFileOnDisk(targetSlug, relPath, file.content);
    copied += 1;
  }
  return { slug: targetSlug, fileCount: copied };
}
