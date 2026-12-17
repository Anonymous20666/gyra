import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { NextRequest, NextResponse } from "next/server";
import { guardCodingRoute } from "@/app/lib/coding/authGuard";
import {
  canUserAccessProject,
  getUserDefaultProjectSlug,
  resolveProjectRoot,
  sanitizeProjectSlug,
} from "@/app/lib/coding/vpsFs";

export const dynamic = "force-dynamic";

const ZIP_IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  ".next",
  ".npm",
  "dist",
  "build",
  "__pycache__",
  ".venv",
  ".cache",
]);

const MAX_ZIP_FILES = 600;
const MAX_ZIP_TOTAL_BYTES = 60 * 1024 * 1024; // 60 MB ceiling

// Standard IEEE 802.3 CRC-32 table for RFC 1951 / PKWARE ZIP archives
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

interface ZipEntryInput {
  relPath: string;
  data: Buffer;
  mtime: Date;
}

function toDosTimeDate(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()));
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);
  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

function buildZipArchiveBuffer(entries: ZipEntryInput[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.relPath.replace(/\\/g, "/"), "utf8");
    const raw = entry.data;
    const compressed = zlib.deflateRawSync(raw, { level: 6 });
    const useDeflate = compressed.length < raw.length;
    const payload = useDeflate ? compressed : raw;
    const method = useDeflate ? 8 : 0;
    const checksum = crc32(raw);
    const { dosTime, dosDate } = toDosTimeDate(entry.mtime);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // Local file header signature
    localHeader.writeUInt16LE(20, 4); // Version needed (2.0)
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // Extra field length

    localParts.push(localHeader, nameBuf, payload);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // Central directory signature
    centralHeader.writeUInt16LE(20, 4); // Version made by
    centralHeader.writeUInt16LE(20, 6); // Version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // Extra length
    centralHeader.writeUInt16LE(0, 32); // Comment length
    centralHeader.writeUInt16LE(0, 34); // Disk start
    centralHeader.writeUInt16LE(0, 36); // Internal attrs
    centralHeader.writeUInt32LE(0, 38); // External attrs
    centralHeader.writeUInt32LE(offset, 42); // Local header offset

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDirBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // End of central directory signature
  eocd.writeUInt16LE(0, 4); // Disk number
  eocd.writeUInt16LE(0, 6); // Central dir start disk
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20); // Comment length

  return Buffer.concat([...localParts, centralDirBuf, eocd]);
}

function collectFolderEntries(baseDir: string, archivePrefix: string): ZipEntryInput[] {
  const entries: ZipEntryInput[] = [];
  let totalBytes = 0;

  const walk = (dir: string) => {
    if (entries.length >= MAX_ZIP_FILES) return;
    const dirents = fs.readdirSync(dir, { withFileTypes: true });
    for (const d of dirents) {
      if (entries.length >= MAX_ZIP_FILES) break;
      if (d.isDirectory()) {
        if (ZIP_IGNORED_DIRS.has(d.name)) continue;
        walk(path.join(dir, d.name));
      } else if (d.isFile()) {
        if (d.name.startsWith(".env") || d.name === "vault.enc.json") continue;
        const abs = path.join(dir, d.name);
        const stat = fs.statSync(abs);
        if (totalBytes + stat.size > MAX_ZIP_TOTAL_BYTES) continue;
        const relInside = path.relative(baseDir, abs).replace(/\\/g, "/");
        const zipRel = archivePrefix ? `${archivePrefix}/${relInside}` : relInside;
        entries.push({
          relPath: zipRel,
          data: fs.readFileSync(abs),
          mtime: stat.mtime,
        });
        totalBytes += stat.size;
      }
    }
  };

  walk(baseDir);
  return entries;
}

function safeDownloadFilename(raw: string, fallback: string): string {
  const base = path.basename(raw || fallback).replace(/[^a-zA-Z0-9._-]/g, "_");
  return base || fallback;
}

export async function GET(req: NextRequest): Promise<Response> {
  const guard = await guardCodingRoute(req, {
    bucket: "workspace-download",
    limitPerMin: 60,
  });
  if (!guard.ok) return guard.response;

  try {
    const rawProject = req.nextUrl.searchParams.get("project") || "";
    const rawRel = (req.nextUrl.searchParams.get("path") || "").replace(/^\/+/, "");
    const format = (req.nextUrl.searchParams.get("format") || "").toLowerCase();

    const scopedUserId = guard.ctx.userId;
    const fallbackSlug = scopedUserId ? getUserDefaultProjectSlug(scopedUserId) : "gyra-starter";
    const slug = sanitizeProjectSlug(
      rawProject && (!scopedUserId || rawProject !== "gyra-starter") ? rawProject : fallbackSlug,
    );

    if (scopedUserId && !canUserAccessProject(scopedUserId, slug)) {
      return NextResponse.json(
        { ok: false, error: "You do not have permission to download from this workspace." },
        { status: 403 },
      );
    }

    const root = resolveProjectRoot(slug);
    if (!fs.existsSync(root)) {
      return NextResponse.json({ ok: false, error: "Workspace not found." }, { status: 404 });
    }

    const targetAbs = rawRel ? path.resolve(root, rawRel) : root;
    if (targetAbs !== root && !targetAbs.startsWith(root + path.sep)) {
      return NextResponse.json({ ok: false, error: "Invalid workspace path." }, { status: 400 });
    }
    if (!fs.existsSync(targetAbs)) {
      return NextResponse.json({ ok: false, error: "File or folder not found." }, { status: 404 });
    }

    const baseName = path.basename(targetAbs);
    if (baseName.startsWith(".env") || baseName === "vault.enc.json") {
      return NextResponse.json(
        { ok: false, error: "Secret environment files cannot be downloaded directly." },
        { status: 403 },
      );
    }

    const stat = fs.statSync(targetAbs);

    // 1. Single file download
    if (stat.isFile() && format !== "zip") {
      const data = fs.readFileSync(targetAbs);
      const safeName = safeDownloadFilename(baseName, "file.txt");
      return new Response(data, {
        status: 200,
        headers: {
          "Content-Type": "application/octet-stream",
          "Content-Disposition": `attachment; filename="${safeName}"`,
          "Content-Length": String(data.length),
          "Cache-Control": "no-store",
        },
      });
    }

    // 2. Folder or entire project ZIP download
    const folderLabel = rawRel ? safeDownloadFilename(baseName, slug) : slug;
    const entries = stat.isDirectory()
      ? collectFolderEntries(targetAbs, folderLabel)
      : [{ relPath: safeDownloadFilename(baseName, "file.txt"), data: fs.readFileSync(targetAbs), mtime: stat.mtime }];

    const zipBuf = buildZipArchiveBuffer(entries);
    return new Response(new Uint8Array(zipBuf), {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${folderLabel}.zip"`,
        "Content-Length": String(zipBuf.length),
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Download failed.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
