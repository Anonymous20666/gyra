import { supabase } from "../supabase";

export interface DeletionScopeItem {
  id: string;
  label: string;
  detail: string;
  timing: "Immediate" | "Legal retention";
}

export const ERASED_ITEMS: DeletionScopeItem[] = [
  {
    id: "profile",
    label: "Account & Sign-in Credentials",
    detail: "Your email identity, linked OAuth sessions, and profile record.",
    timing: "Immediate",
  },
  {
    id: "chats",
    label: "Conversations & Media",
    detail: "All chat threads, shared links, uploaded files, and generated media.",
    timing: "Immediate",
  },
  {
    id: "projects",
    label: "Projects & Coding Workspaces",
    detail: "All saved repositories, workspace snapshots, and project files.",
    timing: "Immediate",
  },
  {
    id: "keys",
    label: "API Keys & Active Credits",
    detail: "Developer API tokens are revoked immediately; remaining balance is forfeited.",
    timing: "Immediate",
  },
];

export const RETAINED_ITEM: DeletionScopeItem = {
  id: "billing",
  label: "Payment & Tax Receipts",
  detail:
    "Anonymized transaction records required by financial and fraud-prevention law (not linked to an active account).",
  timing: "Legal retention",
};

export const EXIT_REASONS = [
  { id: "not-using", label: "I no longer use Vinsin" },
  { id: "privacy", label: "Privacy or data control concerns" },
  { id: "alternative", label: "Switched to another platform" },
  { id: "duplicate", label: "Created a duplicate account" },
] as const;

export type ExitReasonId = (typeof EXIT_REASONS)[number]["id"];

/**
 * Shared real account-deletion request helper (Single Source of Truth).
 * Uses the exact same production `deletion_requests` + `/api/delete-account/request` contract.
 */
export async function submitAccountDeletionRequest(
  email: string,
): Promise<{ ok: boolean; error?: string }> {
  const cleaned = email.trim().toLowerCase();
  if (!cleaned || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
    return { ok: false, error: "Enter a valid email address linked to your Vinsin account." };
  }

  try {
    const { data, error } = await supabase
      .from("deletion_requests")
      .insert([{ email: cleaned }])
      .select()
      .single();

    if (error || !data?.token) {
      return {
        ok: false,
        error: "Unable to create a deletion request right now. Please try again or contact hello@gyra.ng.",
      };
    }

    const res = await fetch("/api/delete-account/request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: cleaned, token: data.token }),
    });

    if (!res.ok) {
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      return {
        ok: false,
        error:
          payload.error ||
          "We could not deliver the verification email right now. Please try again shortly.",
      };
    }

    return { ok: true };
  } catch {
    return {
      ok: false,
      error: "Network error while submitting your request. Check your connection and try again.",
    };
  }
}
