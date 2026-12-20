"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  Clock,
  FileWarning,
  HelpCircle,
  Loader2,
  Mail,
  Trash2,
  UserCheck,
} from "lucide-react";
import GyraMark from "../components/GyraMark";
import { supabase } from "../supabase";
import {
  ERASED_ITEMS,
  EXIT_REASONS,
  RETAINED_ITEM,
  submitAccountDeletionRequest,
  type ExitReasonId,
} from "./deleteAccountData";

type WizardStep = 1 | 2 | 3;

const TIMELINE_STEPS = [
  {
    num: "01",
    title: "Review impact",
    desc: "Check what data is permanently erased vs legally retained.",
  },
  {
    num: "02",
    title: "Verify ownership",
    desc: "Confirm your account email and pass the deletion safeguard.",
  },
  {
    num: "03",
    title: "Confirm via email",
    desc: "Open the 30-minute secure link and confirm erasure manually.",
  },
];

export default function DeleteAccountPage() {
  const [step, setStep] = useState<WizardStep>(1);
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [confirmPhrase, setConfirmPhrase] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const [reason, setReason] = useState<ExitReasonId | "">("");
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const emailRef = useRef<HTMLInputElement | null>(null);
  const phraseRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void supabase.auth.getUser().then(({ data }) => {
      const userEmail = data.user?.email ?? null;
      if (userEmail) {
        setSignedInEmail(userEmail);
        setEmail(userEmail);
      }
    });
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setTimeout(() => setResendCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [resendCooldown]);

  const handleStep1Next = () => {
    setErrorMsg(null);
    if (!acknowledged) {
      setErrorMsg("Please check the acknowledgment box before continuing.");
      return;
    }
    setStep(2);
  };

  const handleStep2Submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const cleaned = email.trim();
    if (!cleaned || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      setErrorMsg("Enter a valid email address linked to your Vinsin account.");
      emailRef.current?.focus();
      return;
    }
    if (confirmPhrase.trim().toUpperCase() !== "DELETE") {
      setErrorMsg('Type "DELETE" exactly to unlock account deletion.');
      phraseRef.current?.focus();
      return;
    }

    setSubmitting(true);
    const res = await submitAccountDeletionRequest(cleaned);
    setSubmitting(false);

    if (!res.ok) {
      setErrorMsg(res.error ?? "Unable to process your request right now.");
      return;
    }

    setResendCooldown(30);
    setStep(3);
  };

  const handleResend = async () => {
    if (resendCooldown > 0 || resending) return;
    setErrorMsg(null);
    setResending(true);
    const res = await submitAccountDeletionRequest(email.trim());
    setResending(false);
    if (!res.ok) {
      setErrorMsg(res.error ?? "Unable to resend verification email.");
      return;
    }
    setResendCooldown(30);
  };

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100 antialiased selection:bg-white/15">
      {/* Vinsin Standard Trust & Privacy Header */}
      <header className="border-b border-white/[0.06] bg-[#09090B]">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-5">
          <Link
            href="/"
            className="inline-flex items-center gap-2.5 text-zinc-200 hover:text-white transition-colors"
          >
            <GyraMark size={24} glow={false} animated={false} />
            <span className="text-[14px] font-semibold tracking-tight">Vinsin</span>
            <span className="text-zinc-700">/</span>
            <span className="font-mono text-[12px] text-zinc-400">Trust &amp; Privacy</span>
          </Link>

          <div className="flex items-center gap-4">
            <Link
              href="/privacy"
              className="hidden sm:inline text-[12.5px] text-zinc-400 hover:text-zinc-100 transition-colors"
            >
              Privacy Policy
            </Link>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#121215] px-2.5 py-1.5 text-[12px] text-zinc-200 hover:border-white/15 hover:bg-[#18181D] transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Vinsin
            </Link>
          </div>
        </div>
      </header>

      {/* Enterprise Two-Column Split Layout (Stacks cleanly on mobile) */}
      <main className="mx-auto max-w-5xl px-5 py-10 sm:py-14">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* LEFT COLUMN: Policy Transparency, Process Timeline & Lighter Alternatives */}
          <aside className="space-y-6 lg:col-span-5">
            <div className="space-y-2.5">
              <div className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-[#121215] px-2 py-0.5 font-mono text-[10.5px] text-zinc-400">
                <FileWarning className="h-3 w-3 text-rose-400" />
                Permanent Account Erasure
              </div>
              <h1 className="text-[26px] sm:text-[28px] font-semibold tracking-tight text-zinc-50">
                Delete your Vinsin account
              </h1>
              <p className="text-[13.5px] leading-relaxed text-zinc-400">
                Follow the guided 3-step verification on the right. Your account and data remain
                completely untouched until you manually approve the secure link sent to your email.
              </p>
            </div>

            {/* Clean Vertical Process Timeline */}
            <div className="space-y-3 border-t border-white/[0.07] pt-5">
              <div className="font-mono text-[10.5px] uppercase tracking-wider text-zinc-500">
                How deletion works
              </div>
              <ol className="space-y-3">
                {TIMELINE_STEPS.map((t, idx) => {
                  const num = idx + 1;
                  const done = step > num;
                  const current = step === num;
                  return (
                    <li key={t.num} className="flex items-start gap-3">
                      <span
                        className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-md border font-mono text-[10.5px] tabular-nums ${
                          done
                            ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                            : current
                              ? "border-white/25 bg-white/10 text-white"
                              : "border-white/[0.08] bg-[#111114] text-zinc-500"
                        }`}
                      >
                        {done ? <Check className="h-3.5 w-3.5" /> : t.num}
                      </span>
                      <div>
                        <div className="text-[13px] font-medium text-zinc-200">{t.title}</div>
                        <p className="text-[12px] leading-snug text-zinc-500">{t.desc}</p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>

            {/* Alternatives Box */}
            <div className="rounded-xl border border-white/[0.07] bg-[#101013] p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-[12.5px] font-medium text-zinc-200">
                <HelpCircle className="h-4 w-4 text-zinc-400" />
                Looking for something less permanent?
              </div>
              <ul className="space-y-1.5 text-[12px] text-zinc-400">
                <li>
                  •{" "}
                  <Link
                    href="/dashboard"
                    className="text-zinc-200 underline decoration-white/20 underline-offset-4 hover:text-white"
                  >
                    Clear conversation history
                  </Link>{" "}
                  while keeping your account and credits.
                </li>
                <li>
                  •{" "}
                  <a
                    href="mailto:hello@gyra.ng"
                    className="text-zinc-200 underline decoration-white/20 underline-offset-4 hover:text-white"
                  >
                    Contact Vinsin Support
                  </a>{" "}
                  for billing or data export assistance.
                </li>
              </ul>
            </div>
          </aside>

          {/* RIGHT COLUMN: Guided 3-Step Verification Console */}
          <section className="lg:col-span-7">
            <div className="overflow-hidden rounded-xl border border-white/[0.09] bg-[#101013]">
              {/* Stepper Header */}
              <div className="flex items-center justify-between border-b border-white/[0.07] bg-[#0D0D10] px-5 py-3">
                <div className="flex items-center gap-2 font-mono text-[11px] text-zinc-400 tabular-nums">
                  <span className={step === 1 ? "text-white font-semibold" : ""}>1. Review</span>
                  <span className="text-zinc-700">/</span>
                  <span className={step === 2 ? "text-white font-semibold" : ""}>2. Verify</span>
                  <span className="text-zinc-700">/</span>
                  <span className={step === 3 ? "text-white font-semibold" : ""}>3. Confirm</span>
                </div>
                <span className="font-mono text-[10.5px] text-zinc-500">TLS Encrypted</span>
              </div>

              <div className="p-5 sm:p-6">
                {step === 1 && (
                  <div className="space-y-5">
                    <div>
                      <h2 className="text-[16px] font-semibold text-zinc-100">
                        Step 1 — Review data scheduled for erasure
                      </h2>
                      <p className="mt-1 text-[13px] text-zinc-400">
                        Confirm what will be permanently deleted from Vinsin servers once approved.
                      </p>
                    </div>

                    <div className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.07] bg-[#0B0B0D]">
                      {ERASED_ITEMS.map((item) => (
                        <div
                          key={item.id}
                          className="flex items-start justify-between gap-3 px-3.5 py-2.5"
                        >
                          <div>
                            <div className="text-[12.5px] font-medium text-zinc-200">
                              {item.label}
                            </div>
                            <div className="text-[11.5px] text-zinc-500">{item.detail}</div>
                          </div>
                          <span className="shrink-0 font-mono text-[10px] text-rose-400">
                            Deleted
                          </span>
                        </div>
                      ))}
                      <div className="flex items-start justify-between gap-3 px-3.5 py-2.5">
                        <div>
                          <div className="text-[12.5px] font-medium text-zinc-300">
                            {RETAINED_ITEM.label}
                          </div>
                          <div className="text-[11.5px] text-zinc-500">{RETAINED_ITEM.detail}</div>
                        </div>
                        <span className="shrink-0 font-mono text-[10px] text-zinc-400">
                          Retained
                        </span>
                      </div>
                    </div>

                    <fieldset className="space-y-2">
                      <legend className="text-[12px] font-medium text-zinc-300">
                        Primary reason{" "}
                        <span className="font-normal text-zinc-500">(optional)</span>
                      </legend>
                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        {EXIT_REASONS.map((opt) => (
                          <label
                            key={opt.id}
                            className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-[12px] cursor-pointer transition-colors ${
                              reason === opt.id
                                ? "border-white/25 bg-[#18181D] text-zinc-100"
                                : "border-white/[0.07] bg-[#0B0B0D] text-zinc-400 hover:text-zinc-200"
                            }`}
                          >
                            <input
                              type="radio"
                              name="exit_reason"
                              value={opt.id}
                              checked={reason === opt.id}
                              onChange={() => setReason(opt.id)}
                              className="accent-zinc-100"
                            />
                            <span>{opt.label}</span>
                          </label>
                        ))}
                      </div>
                    </fieldset>

                    <label className="flex items-start gap-2.5 rounded-lg border border-white/[0.08] bg-[#0C0C0F] p-3 text-[12.5px] text-zinc-300 cursor-pointer">
                      <input
                        id="delete-ack"
                        name="acknowledged"
                        type="checkbox"
                        checked={acknowledged}
                        onChange={(e) => {
                          setAcknowledged(e.target.checked);
                          if (errorMsg) setErrorMsg(null);
                        }}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-rose-500"
                      />
                      <span>
                        I have backed up anything I need and understand this deletion cannot be
                        undone.
                      </span>
                    </label>

                    <div aria-live="polite" aria-atomic="true">
                      {errorMsg && (
                        <div
                          role="alert"
                          className="flex items-center gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-[12px] text-rose-200"
                        >
                          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                          <span>{errorMsg}</span>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <Link
                        href="/"
                        className="rounded-lg border border-white/10 bg-[#151519] px-4 py-2.5 text-[13px] font-medium text-zinc-300 hover:text-white transition-colors"
                      >
                        Cancel
                      </Link>
                      <button
                        type="button"
                        onClick={handleStep1Next}
                        className="inline-flex items-center gap-2 rounded-lg bg-zinc-100 px-4 py-2.5 text-[13px] font-semibold text-zinc-950 hover:bg-white transition-colors cursor-pointer"
                      >
                        Continue to verification
                        <ArrowRight className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                )}

                {step === 2 && (
                  <form
                    onSubmit={(e) => void handleStep2Submit(e)}
                    noValidate
                    className="space-y-5"
                  >
                    <div>
                      <h2 className="text-[16px] font-semibold text-zinc-100">
                        Step 2 — Verify account ownership
                      </h2>
                      <p className="mt-1 text-[13px] text-zinc-400">
                        Confirm your account email and type{" "}
                        <span className="font-mono text-rose-300">DELETE</span> to dispatch a
                        single-use verification link.
                      </p>
                    </div>

                    {signedInEmail && (
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.07] px-3 py-2 text-[12px] text-emerald-200">
                        <span className="inline-flex items-center gap-2">
                          <UserCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                          Active session: <strong className="font-mono">{signedInEmail}</strong>
                        </span>
                        <span className="font-mono text-[10px] text-emerald-400">Verified</span>
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <label
                        htmlFor="delete-email"
                        className="block text-[12.5px] font-medium text-zinc-300"
                      >
                        Account email <span aria-hidden="true" className="text-rose-400">*</span>
                      </label>
                      <input
                        ref={emailRef}
                        id="delete-email"
                        name="email"
                        type="email"
                        required
                        autoComplete="email"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        enterKeyHint="next"
                        aria-describedby="delete-email-hint"
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          if (errorMsg) setErrorMsg(null);
                        }}
                        placeholder="name@company.com"
                        className="w-full rounded-lg border border-white/12 bg-[#0B0B0D] px-3.5 py-2.5 text-[14px] text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-white/35 focus-visible:ring-2 focus-visible:ring-white/20"
                      />
                      <p id="delete-email-hint" className="text-[11.5px] text-zinc-500">
                        Must match the email address registered on your Vinsin account.
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="delete-phrase"
                        className="block text-[12.5px] font-medium text-zinc-300"
                      >
                        Confirmation phrase (<span className="font-mono text-rose-300">DELETE</span>
                        ) <span aria-hidden="true" className="text-rose-400">*</span>
                      </label>
                      <input
                        ref={phraseRef}
                        id="delete-phrase"
                        name="confirm_phrase"
                        type="text"
                        required
                        autoComplete="off"
                        autoCapitalize="characters"
                        spellCheck={false}
                        enterKeyHint="done"
                        value={confirmPhrase}
                        onChange={(e) => {
                          setConfirmPhrase(e.target.value);
                          if (errorMsg) setErrorMsg(null);
                        }}
                        placeholder="Type DELETE"
                        className="w-full rounded-lg border border-white/12 bg-[#0B0B0D] px-3.5 py-2.5 font-mono text-[13px] tracking-wider text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-rose-400/60"
                      />
                    </div>

                    <div aria-live="polite" aria-atomic="true">
                      {errorMsg && (
                        <div
                          role="alert"
                          className="flex items-center gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-[12px] text-rose-200"
                        >
                          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                          <span>{errorMsg}</span>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setErrorMsg(null);
                          setStep(1);
                        }}
                        className="rounded-lg border border-white/10 bg-[#151519] px-4 py-2.5 text-[13px] font-medium text-zinc-300 hover:text-white cursor-pointer"
                      >
                        Back
                      </button>

                      <button
                        type="submit"
                        disabled={submitting}
                        className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-5 py-2.5 text-[13px] font-semibold text-white hover:bg-rose-500 disabled:opacity-50 cursor-pointer"
                      >
                        {submitting ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Trash2 className="h-4 w-4" />
                        )}
                        {submitting ? "Sending verification…" : "Send verification link"}
                      </button>
                    </div>
                  </form>
                )}

                {step === 3 && (
                  <div className="space-y-5">
                    <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
                      <Mail className="h-5 w-5" />
                    </div>
                    <div className="space-y-1.5">
                      <h2 className="text-[18px] font-semibold text-zinc-50">
                        Verification link dispatched
                      </h2>
                      <p className="text-[13.5px] leading-relaxed text-zinc-400">
                        Open the security email sent to{" "}
                        <span className="font-mono text-zinc-100">{email.trim()}</span> and click{" "}
                        <strong className="text-zinc-200">Review &amp; Confirm Deletion</strong>. No
                        data is erased until you confirm manually on that page.
                      </p>
                    </div>

                    <div className="flex items-center gap-2 rounded-lg border border-white/[0.07] bg-[#0B0B0D] px-3.5 py-2.5 text-[12px] text-zinc-400">
                      <Clock className="h-4 w-4 shrink-0 text-zinc-400" />
                      <span>Single-use security link · Ignore if you changed your mind</span>
                    </div>

                    <div aria-live="polite" aria-atomic="true">
                      {errorMsg && (
                        <div
                          role="alert"
                          className="flex items-center gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-[12px] text-rose-200"
                        >
                          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                          <span>{errorMsg}</span>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        disabled={resendCooldown > 0 || resending}
                        onClick={() => void handleResend()}
                        className="rounded-lg border border-white/10 bg-[#151519] px-3.5 py-2 text-[12.5px] font-medium text-zinc-200 hover:bg-[#1C1C22] disabled:opacity-45 cursor-pointer tabular-nums"
                      >
                        {resending
                          ? "Resending…"
                          : resendCooldown > 0
                            ? `Resend link in ${resendCooldown}s`
                            : "Resend verification link"}
                      </button>

                      <Link
                        href="/"
                        className="rounded-lg border border-white/10 bg-zinc-100 px-4 py-2 text-[12.5px] font-semibold text-zinc-950 hover:bg-white"
                      >
                        Return to Vinsin
                      </Link>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>

        <footer className="mt-12 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-6 text-[11.5px] text-zinc-500">
          <span>© 2026 Vinsin · Vinsin</span>
          <div className="flex items-center gap-4">
            <a href="mailto:hello@gyra.ng" className="hover:text-zinc-300 transition-colors">
              hello@gyra.ng
            </a>
            <Link href="/terms" className="hover:text-zinc-300 transition-colors">
              Terms
            </Link>
            <Link href="/privacy" className="hover:text-zinc-300 transition-colors">
              Privacy
            </Link>
          </div>
        </footer>
      </main>
    </div>
  );
}
