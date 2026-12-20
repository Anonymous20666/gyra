"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { GyraOrbitalLoader } from "../../components/GyraOrbitalLoader";
import GyraMark from "../../components/GyraMark";
import { supabase } from "../../supabase";

type ConfirmStatus = "ready" | "deleting" | "success" | "error";

function ConfirmDeletionContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const token = searchParams.get("token")?.trim() ?? "";

  const [status, setStatus] = useState<ConfirmStatus>(token ? "ready" : "error");
  const [errorMsg, setErrorMsg] = useState(
    token ? "" : "This deletion link is missing a valid security token.",
  );

  /**
   * Explicit user-triggered confirmation prevents automated email link-prefetchers
   * or corporate security scanners from accidentally deleting an account on GET load.
   */
  const handleConfirmDeletion = async () => {
    if (!token || status === "deleting") return;
    setStatus("deleting");
    setErrorMsg("");

    try {
      const res = await fetch("/api/delete-account/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });

      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "This confirmation link is invalid or has expired.");
      }

      await supabase.auth.signOut().catch(() => {});
      setStatus("success");
    } catch (err) {
      setStatus("error");
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Unable to complete account deletion. Please try again or contact hello@gyra.ng.",
      );
    }
  };

  return (
    <div className="w-full max-w-[480px] overflow-hidden rounded-xl border border-white/[0.09] bg-[#101013]">
      <div className="flex items-center justify-between border-b border-white/[0.07] bg-[#0D0D10] px-5 py-3">
        <span className="font-mono text-[11px] uppercase tracking-wider text-zinc-400">
          Final Security Confirmation
        </span>
        <span className="font-mono text-[10.5px] text-zinc-500">Single-use token</span>
      </div>

      <div className="p-6 sm:p-7">
        {status === "ready" && (
          <div className="space-y-5">
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-400">
              <ShieldAlert className="h-5 w-5" />
            </div>

            <div className="space-y-1.5">
              <h1 className="text-[20px] font-semibold tracking-tight text-zinc-50">
                Confirm permanent account deletion
              </h1>
              <p className="text-[13.5px] leading-relaxed text-zinc-400">
                Opening this link does not delete your account automatically. Click below to
                permanently erase your Vinsin profile, chat history, coding projects, and API keys.
              </p>
            </div>

            <div className="rounded-lg border border-rose-500/20 bg-rose-950/[0.15] px-3.5 py-2.5 text-[12px] text-rose-200/90">
              This action is immediate and cannot be undone once confirmed.
            </div>

            <div className="flex flex-col-reverse gap-2.5 pt-1 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                onClick={() => router.push("/")}
                className="rounded-lg border border-white/10 bg-[#151519] px-4 py-2.5 text-[13px] font-medium text-zinc-300 hover:bg-[#1D1D23] hover:text-white transition-colors cursor-pointer"
              >
                Cancel, keep account
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDeletion()}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-rose-600 px-5 py-2.5 text-[13px] font-semibold text-white hover:bg-rose-500 transition-colors cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
                Permanently delete account
              </button>
            </div>
          </div>
        )}

        {status === "deleting" && (
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <GyraOrbitalLoader scale={0.55} label="Erasing account and workspace data" />
            <h1 className="text-[18px] font-semibold text-zinc-100">
              Erasing account and workspace data…
            </h1>
            <p className="text-[13px] text-zinc-400">
              Revoking API tokens, clearing conversations, and removing your profile.
            </p>
          </div>
        )}

        {status === "success" && (
          <div className="space-y-5">
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-[20px] font-semibold tracking-tight text-zinc-50">
                Account permanently deleted
              </h1>
              <p className="text-[13.5px] leading-relaxed text-zinc-400">
                Your Vinsin account and associated data have been permanently removed and your session
                has been signed out.
              </p>
            </div>
            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-lg bg-zinc-100 px-4 py-2.5 text-[13px] font-semibold text-zinc-950 hover:bg-white transition-colors"
            >
              Return to Vinsin
            </Link>
          </div>
        )}

        {status === "error" && (
          <div className="space-y-5">
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-400">
              <AlertCircle className="h-5 w-5" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-[20px] font-semibold tracking-tight text-zinc-50">
                Unable to confirm deletion
              </h1>
              <p className="text-[13.5px] leading-relaxed text-rose-300/90">{errorMsg}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <Link
                href="/delete-account"
                className="rounded-lg bg-zinc-100 px-4 py-2.5 text-[13px] font-semibold text-zinc-950 hover:bg-white transition-colors"
              >
                Request a new link
              </Link>
              <Link
                href="/"
                className="rounded-lg border border-white/10 bg-[#151519] px-4 py-2.5 text-[13px] font-medium text-zinc-300 hover:text-white transition-colors"
              >
                Return Home
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function ConfirmDeletionPage() {
  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100 antialiased flex flex-col">
      <header className="border-b border-white/[0.06] bg-[#09090B]">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-5">
          <Link
            href="/"
            className="inline-flex items-center gap-2.5 text-zinc-200 hover:text-white"
          >
            <GyraMark size={24} glow={false} animated={false} />
            <span className="text-[14px] font-semibold tracking-tight">Vinsin</span>
            <span className="text-zinc-700">/</span>
            <span className="font-mono text-[12px] text-zinc-400">Trust &amp; Privacy</span>
          </Link>

          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#121215] px-2.5 py-1.5 text-[12px] text-zinc-200 hover:border-white/15 hover:bg-[#18181D] transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Vinsin
          </Link>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-5 py-12">
        <Suspense
          fallback={
            <div className="flex flex-col items-center gap-3 text-sm text-zinc-400">
              <GyraOrbitalLoader scale={0.55} label="Loading verification" />
              <span>Loading verification…</span>
            </div>
          }
        >
          <ConfirmDeletionContent />
        </Suspense>
      </main>
    </div>
  );
}
