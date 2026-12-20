import { NextRequest, NextResponse } from "next/server";
import { Resend } from "resend";
import { guardCodingRoute } from "@/app/lib/coding/authGuard";
import {
  listVpsProjectsOnDisk,
  readWorkspaceFilesOnDisk,
  sanitizeProjectSlug,
} from "@/app/lib/coding/vpsFs";
import {
  buildWorkspaceHandoffEmailHtml,
  buildWorkspaceMailtoUrl,
  buildWorkspaceShareUrl,
  cloneSharedWorkspaceOnDisk,
  createShareId,
  isShareExpired,
  isValidShareId,
  listWorkspaceSharesForProject,
  parseAndValidateRecipientEmails,
  readWorkspaceShareRecord,
  revokeWorkspaceShareRecord,
  saveWorkspaceShareRecord,
  type WorkspaceShareAccessMode,
  type WorkspaceShareRecord,
} from "@/app/lib/coding/workspaceShares";

export const dynamic = "force-dynamic";

function resolvePublicOrigin(req: NextRequest): string {
  const forwardedHost = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || req.headers.get("host")?.trim();
  const forwardedProto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();

  if (host) {
    const isLocal = host.startsWith("localhost") || host.startsWith("127.0.0.1");
    const proto = forwardedProto || (isLocal ? "http" : "https");
    return `${proto}://${host}`;
  }

  return (process.env.NEXT_PUBLIC_SITE_URL || "https://gyra-gay.duckdns.org").replace(/\/+$/, "");
}

function isMailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

export async function GET(req: NextRequest) {
  try {
    const guard = await guardCodingRoute(req, { bucket: "share-list", limitPerMin: 60 });
    if (!guard.ok) return guard.response;

    const origin = resolvePublicOrigin(req);
    const shareId = req.nextUrl.searchParams.get("id")?.trim();

    if (shareId) {
      if (!isValidShareId(shareId)) {
        return NextResponse.json({ ok: false, error: "Invalid share token." }, { status: 400 });
      }
      const record = readWorkspaceShareRecord(shareId);
      if (!record) {
        return NextResponse.json({ ok: false, error: "Shared workspace link not found." }, { status: 404 });
      }
      if (record.revoked) {
        return NextResponse.json({ ok: false, error: "This workspace share link has been revoked." }, { status: 410 });
      }
      if (isShareExpired(record)) {
        return NextResponse.json({ ok: false, error: "This workspace share link has expired." }, { status: 410 });
      }

      return NextResponse.json({
        ok: true,
        mailConfigured: isMailConfigured(),
        share: {
          ...record,
          shareUrl: buildWorkspaceShareUrl(origin, record.projectSlug, record.id),
        },
      });
    }

    const projectParam = req.nextUrl.searchParams.get("project") || "gyra-starter";
    const slug = sanitizeProjectSlug(projectParam);
    const shares = listWorkspaceSharesForProject(slug).map((record) => ({
      ...record,
      shareUrl: buildWorkspaceShareUrl(origin, record.projectSlug, record.id),
    }));

    return NextResponse.json({
      ok: true,
      projectSlug: slug,
      mailConfigured: isMailConfigured(),
      shares,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to load workspace shares" },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  const guard = await guardCodingRoute(req, {
    bucket: "share-send",
    limitPerMin: 12,
  });
  if (!guard.ok) return guard.response;

  try {
    const body = (await req.json().catch(() => ({}))) as {
      action?: "create_and_send" | "clone";
      shareId?: string;
      targetName?: string;
      project?: string;
      projectName?: string;
      recipients?: string | string[];
      senderName?: string;
      note?: string;
      accessMode?: WorkspaceShareAccessMode;
      expiresInDays?: number;
    };

    if (body.action === "clone") {
      const shareId = String(body.shareId || "").trim();
      if (!isValidShareId(shareId)) {
        return NextResponse.json({ ok: false, error: "Invalid share token." }, { status: 400 });
      }
      const record = readWorkspaceShareRecord(shareId);
      if (!record || record.revoked || isShareExpired(record)) {
        return NextResponse.json(
          { ok: false, error: "This workspace handoff link is no longer active." },
          { status: 410 },
        );
      }

      const cloned = cloneSharedWorkspaceOnDisk(record, body.targetName);
      return NextResponse.json({
        ok: true,
        clonedSlug: cloned.slug,
        fileCount: cloned.fileCount,
        projects: listVpsProjectsOnDisk(),
        files: readWorkspaceFilesOnDisk(cloned.slug),
      });
    }

    const slug = sanitizeProjectSlug(body.project || "gyra-starter");
    const projectName = String(body.projectName || slug).trim().slice(0, 80) || slug;
    const senderName = String(body.senderName || "").trim().slice(0, 80);
    const note = String(body.note || "").trim().slice(0, 1200);
    const accessMode: WorkspaceShareAccessMode =
      body.accessMode === "fork" ? "fork" : "collaborate";
    const allowedDays = body.expiresInDays === 1 || body.expiresInDays === 30 ? body.expiresInDays : 7;

    const parsedEmails = parseAndValidateRecipientEmails(body.recipients ?? "");
    if (parsedEmails.invalid.length > 0) {
      return NextResponse.json(
        {
          ok: false,
          error: `Invalid email address${parsedEmails.invalid.length > 1 ? "es" : ""}: ${parsedEmails.invalid.join(", ")}`,
        },
        { status: 400 },
      );
    }
    if (parsedEmails.emails.length === 0) {
      return NextResponse.json(
        { ok: false, error: "Enter at least one valid developer email address." },
        { status: 400 },
      );
    }

    const diskFiles = readWorkspaceFilesOnDisk(slug);
    const filePaths = Object.keys(diskFiles).sort();
    const shareId = createShareId();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + allowedDays * 86_400_000).toISOString();
    const origin = resolvePublicOrigin(req);
    const shareUrl = buildWorkspaceShareUrl(origin, slug, shareId);
    const mailtoUrl = buildWorkspaceMailtoUrl({
      recipients: parsedEmails.emails,
      projectName,
      projectSlug: slug,
      senderName,
      note,
      accessMode,
      shareUrl,
      fileCount: filePaths.length,
    });

    const record: WorkspaceShareRecord = {
      id: shareId,
      projectSlug: slug,
      projectName,
      recipients: parsedEmails.emails,
      senderName,
      note,
      accessMode,
      fileCount: filePaths.length,
      filePaths: filePaths.slice(0, 40),
      createdAt: now.toISOString(),
      expiresAt,
      revoked: false,
      emailDelivery: "not_configured",
    };

    let emailError: string | null = null;
    const resendKey = process.env.RESEND_API_KEY?.trim();

    if (resendKey) {
      try {
        const resend = new Resend(resendKey);
        const fromAddress =
          process.env.RESEND_FROM_EMAIL?.trim() || "Vinsin Workspaces <projects@updates.gyra.ng>";
        const subjectPrefix = senderName ? `${senderName} shared` : "Workspace handoff:";
        const { data, error } = await resend.emails.send({
          from: fromAddress,
          to: parsedEmails.emails,
          subject: `${subjectPrefix} ${projectName} (Vinsin Workspace)`,
          html: buildWorkspaceHandoffEmailHtml({
            projectName,
            projectSlug: slug,
            senderName,
            note,
            accessMode,
            shareUrl,
            fileCount: filePaths.length,
            filePaths,
            expiresAt,
          }),
        });

        if (error) {
          record.emailDelivery = "failed";
          emailError = error.message || "Email provider rejected the message.";
        } else {
          record.emailDelivery = "sent";
          record.emailProviderId = data?.id;
        }
      } catch (err) {
        record.emailDelivery = "failed";
        emailError = err instanceof Error ? err.message : "Failed to dispatch email.";
      }
    }

    saveWorkspaceShareRecord(record);

    return NextResponse.json({
      ok: true,
      mailConfigured: Boolean(resendKey),
      share: {
        ...record,
        shareUrl,
      },
      shareUrl,
      mailtoUrl,
      emailDelivery: record.emailDelivery,
      emailError,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to share workspace" },
      { status: 500 },
    );
  }
}

export async function DELETE(req: NextRequest) {
  const guard = await guardCodingRoute(req, {
    bucket: "share-revoke",
    limitPerMin: 30,
    requireMutation: true,
  });
  if (!guard.ok) return guard.response;
  try {
    const shareId = req.nextUrl.searchParams.get("id")?.trim() || "";
    if (!isValidShareId(shareId)) {
      return NextResponse.json({ ok: false, error: "Invalid share token." }, { status: 400 });
    }
    const revoked = revokeWorkspaceShareRecord(shareId);
    if (!revoked) {
      return NextResponse.json({ ok: false, error: "Share link not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true, id: shareId, revoked: true });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to revoke share link" },
      { status: 500 },
    );
  }
}
