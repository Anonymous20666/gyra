"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  GitFork,
  Link2,
  Loader2,
  Mail,
  Send,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { workspaceClientHeaders } from "../data/liveWorkspaceAdapter";
import type { PrototypeProject, WorkspaceFile } from "../data/prototypeEngine";

export interface LiveWorkspaceShareItem {
  id: string;
  projectSlug: string;
  projectName: string;
  recipients: string[];
  senderName: string;
  note: string;
  accessMode: "collaborate" | "fork";
  fileCount: number;
  filePaths: string[];
  createdAt: string;
  expiresAt: string;
  revoked: boolean;
  emailDelivery: "sent" | "not_configured" | "failed";
  shareUrl: string;
}

interface ShareWorkspaceModalProps {
  open: boolean;
  dark: boolean;
  project: PrototypeProject;
  files: Record<string, WorkspaceFile>;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

export function ShareWorkspaceModal({
  open,
  dark,
  project,
  files,
  onNotify,
  onClose,
}: ShareWorkspaceModalProps) {
  const [recipients, setRecipients] = useState("");
  const [senderName, setSenderName] = useState("");
  const [accessMode, setAccessMode] = useState<"collaborate" | "fork">("collaborate");
  const [expiresInDays, setExpiresInDays] = useState<1 | 7 | 30>(7);
  const [note, setNote] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mailConfigured, setMailConfigured] = useState<boolean | null>(null);
  const [shares, setShares] = useState<LiveWorkspaceShareItem[]>([]);
  const [loadingShares, setLoadingShares] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const [latestResult, setLatestResult] = useState<{
    share: LiveWorkspaceShareItem;
    shareUrl: string;
    mailtoUrl: string;
    emailDelivery: "sent" | "not_configured" | "failed";
    emailError: string | null;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void (async () => {
      setLoadingShares(true);
      try {
        const res = await fetch(
          `/api/coding/live/share?project=${encodeURIComponent(project.slug)}`,
          {
            headers: workspaceClientHeaders(),
            cache: "no-store",
          },
        );
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          ok?: boolean;
          mailConfigured?: boolean;
          shares?: LiveWorkspaceShareItem[];
        };
        if (cancelled) return;
        if (typeof data.mailConfigured === "boolean") {
          setMailConfigured(data.mailConfigured);
        }
        if (Array.isArray(data.shares)) {
          setShares(data.shares);
        }
      } catch {
        // Keep clean empty state if offline
      } finally {
        if (!cancelled) setLoadingShares(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, project.slug]);

  if (!open) return null;

  const fileCount = Object.keys(files).length;

  const panelBg = dark
    ? "bg-[#12141A] text-[#F4F4F6] border-white/[0.11]"
    : "bg-white text-[#141517] border-zinc-200";
  const cardBg = dark
    ? "bg-[#181B22] border-white/[0.08]"
    : "bg-[#F7F6F3] border-zinc-200/90";
  const inputBg = dark
    ? "bg-[#0C0E13] border-white/[0.1] text-white placeholder:text-zinc-500"
    : "bg-white border-zinc-200 text-zinc-900 placeholder:text-zinc-400";
  const subtleBorder = dark ? "border-white/[0.08]" : "border-zinc-200";
  const muted = dark ? "text-zinc-400" : "text-zinc-500";

  const copyLink = (id: string, url: string) => {
    void navigator.clipboard?.writeText(url);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    onNotify("Copied workspace handoff link");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!recipients.trim()) {
      setErrorMsg("Enter at least one developer email address.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/coding/live/share", {
        method: "POST",
        headers: workspaceClientHeaders(),
        body: JSON.stringify({
          action: "create_and_send",
          project: project.slug,
          projectName: project.name,
          recipients: recipients.trim(),
          senderName: senderName.trim(),
          note: note.trim(),
          accessMode,
          expiresInDays,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        mailConfigured?: boolean;
        share?: LiveWorkspaceShareItem;
        shareUrl?: string;
        mailtoUrl?: string;
        emailDelivery?: "sent" | "not_configured" | "failed";
        emailError?: string | null;
      };

      if (!res.ok || !data.ok || !data.share || !data.shareUrl) {
        setErrorMsg(data.error || "Could not create workspace share.");
        return;
      }

      setMailConfigured(Boolean(data.mailConfigured));
      setLatestResult({
        share: data.share,
        shareUrl: data.shareUrl,
        mailtoUrl: data.mailtoUrl || "",
        emailDelivery: data.emailDelivery || "not_configured",
        emailError: data.emailError || null,
      });
      setShares((prev) => [data.share!, ...prev.filter((s) => s.id !== data.share!.id)]);
      setRecipients("");
      setNote("");

      if (data.emailDelivery === "sent") {
        onNotify(`Workspace invite emailed to ${data.share.recipients.join(", ")}`);
      } else {
        onNotify("Handoff link created — send via your mail app or copy link");
      }
    } catch {
      setErrorMsg("Network error while creating workspace share.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevoke = async (shareId: string) => {
    setRevokingId(shareId);
    try {
      const res = await fetch(`/api/coding/live/share?id=${encodeURIComponent(shareId)}`, {
        method: "DELETE",
        headers: workspaceClientHeaders(),
      });
      if (res.ok) {
        setShares((prev) => prev.filter((s) => s.id !== shareId));
        setLatestResult((prev) => (prev?.share.id === shareId ? null : prev));
        onNotify("Revoked workspace share link");
      }
    } catch {
      onNotify("Could not revoke link right now");
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Share workspace by email"
        onClick={(e) => e.stopPropagation()}
        className={`flex max-h-[90dvh] w-full sm:max-w-[580px] flex-col overflow-hidden rounded-t-[24px] sm:rounded-[22px] border shadow-2xl ${panelBg}`}
      >
        <div className="flex justify-center pt-2.5 pb-1 sm:hidden">
          <div className={`h-1 w-10 rounded-full ${dark ? "bg-white/20" : "bg-black/15"}`} />
        </div>

        {/* Header */}
        <div className={`flex items-center justify-between border-b px-5 py-3.5 ${subtleBorder}`}>
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight">
              <Mail className="h-4 w-4 text-sky-400 shrink-0" />
              <span>Share Workspace by Email</span>
            </h2>
            <p className={`mt-0.5 truncate text-[11.5px] ${muted}`}>
              Pass <span className="font-mono">{project.slug}</span> ({fileCount}{" "}
              {fileCount === 1 ? "file" : "files"}) to another developer
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share workspace modal"
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg cursor-pointer transition-colors ${
              dark ? "hover:bg-white/[0.08] text-zinc-400" : "hover:bg-black/[0.05] text-zinc-500"
            }`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
            {/* Recipient Emails + Sender Name */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label className="sm:col-span-2 block space-y-1 text-xs">
                <span className={`font-medium ${muted}`}>Developer Email(s)</span>
                <input
                  type="text"
                  value={recipients}
                  onChange={(e) => setRecipients(e.target.value)}
                  placeholder="teammate@company.com, dev2@company.com"
                  aria-label="Developer email addresses"
                  autoComplete="email"
                  className={`w-full rounded-xl border px-3 py-2 text-[12.5px] outline-none transition-colors focus:border-sky-500/60 ${inputBg}`}
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className={`font-medium ${muted}`}>Your Name</span>
                <input
                  type="text"
                  value={senderName}
                  onChange={(e) => setSenderName(e.target.value)}
                  placeholder="Optional"
                  aria-label="Your name"
                  className={`w-full rounded-xl border px-3 py-2 text-[12.5px] outline-none transition-colors focus:border-sky-500/60 ${inputBg}`}
                />
              </label>
            </div>

            {/* Access Mode */}
            <div className="space-y-1.5">
              <div className={`text-xs font-medium ${muted}`}>Handoff Mode</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setAccessMode("collaborate")}
                  className={`flex items-start gap-2.5 rounded-xl border p-3 text-left cursor-pointer transition-colors ${
                    accessMode === "collaborate"
                      ? dark
                        ? "border-sky-400/55 bg-sky-500/10"
                        : "border-[#2563EB] bg-[#2563EB]/8"
                      : cardBg
                  }`}
                >
                  <Users
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      accessMode === "collaborate" ? "text-sky-400" : muted
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-semibold">Live Workspace Access</div>
                    <p className={`mt-0.5 text-[11px] leading-snug ${muted}`}>
                      Open & edit directly inside <span className="font-mono">{project.slug}</span>.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setAccessMode("fork")}
                  className={`flex items-start gap-2.5 rounded-xl border p-3 text-left cursor-pointer transition-colors ${
                    accessMode === "fork"
                      ? dark
                        ? "border-sky-400/55 bg-sky-500/10"
                        : "border-[#2563EB] bg-[#2563EB]/8"
                      : cardBg
                  }`}
                >
                  <GitFork
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      accessMode === "fork" ? "text-sky-400" : muted
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-semibold">Clone / Handoff Copy</div>
                    <p className={`mt-0.5 text-[11px] leading-snug ${muted}`}>
                      Other dev forks all files into their own isolated sandbox.
                    </p>
                  </div>
                </button>
              </div>
            </div>

            {/* Handoff Note */}
            <label className="block space-y-1 text-xs">
              <span className={`font-medium ${muted}`}>Handoff Note (optional)</span>
              <textarea
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Where you left off, branch context, or next steps for the developer..."
                className={`w-full resize-none rounded-xl border px-3 py-2 text-[12.5px] leading-relaxed outline-none transition-colors focus:border-sky-500/60 ${inputBg}`}
              />
            </label>

            {/* Expiry + Submit Row */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-0.5">
              <div className="flex items-center gap-1.5 text-[11.5px]">
                <Clock className={`h-3.5 w-3.5 ${muted}`} />
                <span className={muted}>Expires:</span>
                <div
                  className={`inline-flex rounded-lg p-0.5 ${
                    dark ? "bg-white/[0.06]" : "bg-black/[0.05]"
                  }`}
                >
                  {([1, 7, 30] as const).map((days) => (
                    <button
                      key={days}
                      type="button"
                      onClick={() => setExpiresInDays(days)}
                      className={`rounded-md px-2 py-0.5 text-[11px] font-medium cursor-pointer transition-colors ${
                        expiresInDays === days
                          ? dark
                            ? "bg-white/[0.14] text-white"
                            : "bg-white text-zinc-950 shadow-xs"
                          : muted
                      }`}
                    >
                      {days === 1 ? "24h" : `${days}d`}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting || !recipients.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-45 cursor-pointer transition-all active:scale-[0.99]"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Sending…</span>
                  </>
                ) : (
                  <>
                    <Send className="h-3.5 w-3.5" />
                    <span>Send Workspace Invite</span>
                  </>
                )}
              </button>
            </div>

            {errorMsg && (
              <div className="flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-400">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}
          </form>

          {/* Latest Share Result */}
          {latestResult && (
            <div
              className={`rounded-2xl border p-3.5 space-y-2.5 ${
                latestResult.emailDelivery === "sent"
                  ? "border-emerald-500/35 bg-emerald-500/10"
                  : dark
                    ? "border-sky-400/30 bg-sky-500/[0.08]"
                    : "border-sky-300 bg-sky-50"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2 text-xs">
                  <CheckCircle2
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      latestResult.emailDelivery === "sent" ? "text-emerald-400" : "text-sky-400"
                    }`}
                  />
                  <div>
                    <div className="font-semibold">
                      {latestResult.emailDelivery === "sent"
                        ? `Email sent to ${latestResult.share.recipients.join(", ")}`
                        : "Live handoff link ready"}
                    </div>
                    <p className={`mt-0.5 text-[11px] leading-relaxed ${muted}`}>
                      {latestResult.emailDelivery === "sent"
                        ? "The developer can click the button in their email to open this workspace right away."
                        : latestResult.emailError
                          ? `Server mailer returned: ${latestResult.emailError}. You can send via your mail app or copy the live link below.`
                          : "Direct server email requires RESEND_API_KEY in .env.local. Send immediately with your mail app or copy the live link below."}
                    </p>
                  </div>
                </div>
              </div>

              <div className={`flex items-center gap-2 rounded-xl border px-3 py-2 ${inputBg}`}>
                <Link2 className={`h-3.5 w-3.5 shrink-0 ${muted}`} />
                <input
                  type="text"
                  readOnly
                  value={latestResult.shareUrl}
                  aria-label="Generated workspace handoff link"
                  className="min-w-0 flex-1 bg-transparent font-mono text-[11.5px] outline-none"
                />
                <button
                  type="button"
                  onClick={() => copyLink("latest", latestResult.shareUrl)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#2563EB] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#1D4ED8] cursor-pointer"
                >
                  {copiedId === "latest" ? (
                    <Check className="h-3 w-3" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  <span>{copiedId === "latest" ? "Copied" : "Copy"}</span>
                </button>
              </div>

              {latestResult.emailDelivery !== "sent" && latestResult.mailtoUrl && (
                <div className="flex items-center justify-end">
                  <a
                    href={latestResult.mailtoUrl}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11.5px] font-medium transition-colors ${subtleBorder} ${
                      dark ? "bg-white/[0.06] hover:bg-white/[0.1] text-white" : "bg-white hover:bg-zinc-50 text-zinc-900"
                    }`}
                  >
                    <Mail className="h-3.5 w-3.5 text-sky-400" />
                    <span>Open Pre-Filled Email in Mail App</span>
                  </a>
                </div>
              )}
            </div>
          )}

          {/* Active Shared Links for this Workspace */}
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between">
              <span className={`text-[11.5px] font-medium ${muted}`}>
                Active Developer Shares ({shares.length})
              </span>
              {mailConfigured !== null && (
                <span className={`font-mono text-[10.5px] ${muted}`}>
                  {mailConfigured ? "Auto-email active (Resend)" : "Link + Mail App mode"}
                </span>
              )}
            </div>

            {loadingShares ? (
              <div className={`rounded-xl border p-4 text-center text-xs ${cardBg} ${muted}`}>
                Loading shared invites…
              </div>
            ) : shares.length === 0 ? (
              <div className={`rounded-xl border px-4 py-3.5 text-xs ${cardBg} ${muted}`}>
                No active email shares for <span className="font-mono">{project.slug}</span> yet.
              </div>
            ) : (
              <div className="space-y-2">
                {shares.map((item) => (
                  <div
                    key={item.id}
                    className={`flex flex-wrap items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 ${cardBg}`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-[12.5px] font-medium">
                          {item.recipients.join(", ")}
                        </span>
                        <span
                          className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] ${
                            item.accessMode === "fork"
                              ? dark
                                ? "bg-violet-500/15 text-violet-300"
                                : "bg-violet-100 text-violet-700"
                              : dark
                                ? "bg-emerald-500/15 text-emerald-300"
                                : "bg-emerald-100 text-emerald-700"
                          }`}
                        >
                          {item.accessMode === "fork" ? "Clone Copy" : "Live Access"}
                        </span>
                      </div>
                      {item.note && (
                        <p className={`mt-0.5 truncate text-[11px] ${muted}`}>{item.note}</p>
                      )}
                      <div className={`mt-0.5 font-mono text-[10px] ${muted}`}>
                        Expires {new Date(item.expiresAt).toLocaleDateString()} ·{" "}
                        {item.emailDelivery === "sent" ? "Emailed" : "Link ready"}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => copyLink(item.id, item.shareUrl)}
                        title="Copy handoff link"
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium cursor-pointer transition-colors ${subtleBorder} ${
                          dark ? "hover:bg-white/[0.06]" : "hover:bg-white"
                        }`}
                      >
                        {copiedId === item.id ? (
                          <Check className="h-3 w-3 text-emerald-400" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        <span>{copiedId === item.id ? "Copied" : "Copy"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRevoke(item.id)}
                        disabled={revokingId === item.id}
                        title="Revoke share link"
                        aria-label={`Revoke share for ${item.recipients.join(", ")}`}
                        className={`flex h-7 w-7 items-center justify-center rounded-lg border cursor-pointer transition-colors ${subtleBorder} text-rose-400 hover:bg-rose-500/10 disabled:opacity-45`}
                      >
                        {revokingId === item.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Trash2 className="h-3 w-3" />
                        )}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
