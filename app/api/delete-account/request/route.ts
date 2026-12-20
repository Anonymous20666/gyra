import { NextResponse } from "next/server";
import { Resend } from "resend";

function getResend() {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error("Missing email provider configuration");
  return new Resend(key);
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { email?: string; token?: string };
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const token = typeof body.token === "string" ? body.token.trim() : "";

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: "A valid email address is required." }, { status: 400 });
    }
    if (!token) {
      return NextResponse.json({ error: "A valid verification token is required." }, { status: 400 });
    }

    const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://gyra.ng";
    const confirmLink = `${baseUrl}/delete-account/confirm?token=${encodeURIComponent(token)}`;
    const safeEmail = escapeHtml(email);

    const { error } = await getResend().emails.send({
      from: "Vinsin Security <security@updates.gyra.ng>",
      to: [email],
      subject: "Confirm permanent deletion of your Vinsin account",
      html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; background-color: #09090B; color: #F4F4F5; padding: 36px 28px; border-radius: 12px; border: 1px solid #27272A;">
          <div style="margin-bottom: 24px; padding-bottom: 16px; border-bottom: 1px solid #27272A;">
            <span style="font-size: 15px; font-weight: 600; letter-spacing: -0.01em; color: #FAFAFA;">Vinsin</span>
            <span style="color: #52525B; margin: 0 8px;">/</span>
            <span style="font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; color: #A1A1AA;">Trust &amp; Privacy</span>
          </div>

          <h1 style="font-size: 20px; font-weight: 600; color: #FAFAFA; margin: 0 0 12px 0;">
            Confirm account deletion
          </h1>

          <p style="font-size: 14px; line-height: 1.6; color: #A1A1AA; margin: 0 0 20px 0;">
            We received a request to permanently delete the Vinsin account registered to
            <strong style="color: #FAFAFA;">${safeEmail}</strong>.
          </p>

          <div style="background-color: #101013; border: 1px solid #27272A; padding: 16px 18px; border-radius: 10px; margin: 0 0 24px 0;">
            <p style="margin: 0 0 8px 0; font-size: 13px; font-weight: 600; color: #FDA4AF;">
              Permanent erasure once confirmed
            </p>
            <ul style="color: #A1A1AA; font-size: 13px; line-height: 1.6; margin: 0; padding-left: 18px;">
              <li>Profile credentials and active sessions</li>
              <li>All conversations, uploads, and generated media</li>
              <li>Saved projects, coding workspaces, and API keys</li>
              <li>Any remaining credits or active subscriptions</li>
            </ul>
          </div>

          <div style="margin: 24px 0;">
            <a href="${confirmLink}" style="display: inline-block; background-color: #E11D48; color: #FFFFFF; text-decoration: none; padding: 12px 22px; border-radius: 8px; font-weight: 600; font-size: 13.5px;">
              Review &amp; Confirm Deletion
            </a>
          </div>

          <p style="font-size: 12.5px; line-height: 1.55; color: #71717A; margin: 24px 0 0 0; padding-top: 16px; border-top: 1px solid #27272A;">
            Nothing is deleted until you click confirm on the verification page. If you did not request this, ignore this email — your account remains safe.
          </p>
        </div>
      `,
    });

    if (error) {
      return NextResponse.json(
        { error: "Unable to send the verification email right now. Please try again shortly." },
        { status: 400 },
      );
    }

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json(
      { error: "Unable to process your request right now. Please try again later." },
      { status: 500 },
    );
  }
}
