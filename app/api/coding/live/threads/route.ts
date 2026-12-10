import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { guardCodingRoute } from "@/app/lib/coding/authGuard";
import { VPS_WORKSPACES_ROOT, sanitizeProjectSlug } from "@/app/lib/coding/vpsFs";

export const dynamic = "force-dynamic";

const THREADS_DIR = path.join(VPS_WORKSPACES_ROOT, ".gyra-threads");

function threadFilePath(slug: string, userId?: string): string {
  const safe = sanitizeProjectSlug(slug);
  fs.mkdirSync(THREADS_DIR, { recursive: true });
  if (userId) {
    const safeUser = userId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 36);
    if (safeUser) {
      return path.join(THREADS_DIR, `u_${safeUser}__${safe}.json`);
    }
  }
  return path.join(THREADS_DIR, `${safe}.json`);
}

export async function GET(req: Request) {
  const guard = await guardCodingRoute(req, { bucket: "threads-read", limitPerMin: 120 });
  if (!guard.ok) return guard.response;

  const url = new URL(req.url);
  const slug = sanitizeProjectSlug(url.searchParams.get("project") || "gyra-starter");
  const scopedUser = guard.ctx.userId;
  const fp = threadFilePath(slug, scopedUser);

  if (!fs.existsSync(fp)) {
    return NextResponse.json({ ok: true, project: slug, conversations: null, settings: null });
  }

  try {
    const data = JSON.parse(fs.readFileSync(fp, "utf8")) as {
      conversations?: unknown[];
      settings?: Record<string, unknown>;
    };
    return NextResponse.json({
      ok: true,
      project: slug,
      conversations: Array.isArray(data.conversations) ? data.conversations : null,
      settings: data.settings ?? null,
    });
  } catch {
    return NextResponse.json({ ok: true, project: slug, conversations: null, settings: null });
  }
}

export async function POST(req: Request) {
  const guard = await guardCodingRoute(req, {
    bucket: "threads-write",
    limitPerMin: 90,
    requireMutation: true,
  });
  if (!guard.ok) return guard.response;

  try {
    const body = (await req.json()) as {
      project?: string;
      conversations?: unknown[];
      settings?: Record<string, unknown>;
    };
    const slug = sanitizeProjectSlug(body.project || "gyra-starter");
    const fp = threadFilePath(slug, guard.ctx.userId);

    let existing: { conversations?: unknown[]; settings?: Record<string, unknown> } = {};
    if (fs.existsSync(fp)) {
      try {
        existing = JSON.parse(fs.readFileSync(fp, "utf8")) as typeof existing;
      } catch {
        existing = {};
      }
    }

    const next = {
      updatedAt: new Date().toISOString(),
      conversations: Array.isArray(body.conversations)
        ? body.conversations.slice(0, 40)
        : existing.conversations ?? [],
      settings: body.settings ?? existing.settings ?? null,
    };

    fs.writeFileSync(fp, JSON.stringify(next), { mode: 0o600 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to persist threads" },
      { status: 500 },
    );
  }
}
