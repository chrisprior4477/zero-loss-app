"use server";

import { refresh, revalidatePath } from "next/cache";
import { accountSession } from "@/lib/account/session";
import { ensurePreviewCustomer } from "@/lib/preview/provisioning";
import { isPreviewDataEnvironment } from "@/lib/preview/environment";
import { parseWalletSnapshot } from "@/lib/wallet/snapshot";
import { getWalletSnapshot } from "@/lib/wallet/balance";
import { entryReceiptHref, parseEntryRequest, type EntryRequest } from "./request";
import { isEntryQuantity } from "./quantity";

export type PreviewEntryActionState =
  | { status: "idle" }
  | { status: "error"; message: string; code?: "insufficient_balance" | "outcome_unknown" | "price_changed" | "sign_in"; checkedTransactions?: number }
  | { status: "request"; message: string; request: EntryRequest }
  | { status: "succeeded"; message: string; href: string; outcome: "active" | "winner" | "not_selected" };

export type EntryExplainerPreferenceState =
  | { status: "succeeded" }
  | { status: "error"; message: string };

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const keyPattern = /^[A-Za-z0-9_-]{16,128}$/;

function entryError(error: unknown): PreviewEntryActionState {
  const candidate = error as { code?: string; message?: string };
  if (candidate.code === "P0001" && candidate.message === "Add demo funds before entering this quantity.") {
    return { status: "error", code: "insufficient_balance", message: "Add funds to cover these entries, then return to this prize." };
  }
  if (candidate.code === "P0001" && candidate.message === "Review the updated entry price.") {
    return { status: "error", code: "price_changed", message: "The price changed. Review the updated total before confirming." };
  }
  if (candidate.code === "P0001") return { status: "error", message: candidate.message ?? "This preview entry is not available." };
  if (candidate.code === "22023") return { status: "error", message: "This product is not currently available for a preview entry." };
  if (candidate.code === "42501") return { status: "error", message: "Sign in with a confirmed preview account to enter." };
  return { status: "error", code: "outcome_unknown", message: "The connection was interrupted. Check the saved submission before starting another entry." };
}

export async function acknowledgeExtraEntryExplainer(): Promise<EntryExplainerPreferenceState> {
  try {
    const session = await accountSession();
    if (session.status === "unavailable") return { status: "error", message: "We couldn’t check your account. Try saving this preference again." };
    if (session.status !== "signed_in") return { status: "error", message: "Sign in again to save this preference." };
    const { db } = session;
    const { error } = await db.rpc("acknowledge_extra_entry_explainer");
    if (error) return { status: "error", message: "We could not save this preference. Please try again." };
    revalidatePath("/", "layout");
    return { status: "succeeded" };
  } catch {
    return { status: "error", message: "We could not save this preference. Please try again." };
  }
}

export async function resetExtraEntryExplainer(): Promise<EntryExplainerPreferenceState> {
  if (!isPreviewDataEnvironment()) {
    return { status: "error", message: "This demo reset is unavailable here." };
  }
  try {
    const session = await accountSession();
    if (session.status === "unavailable") return { status: "error", message: "We couldn’t check your account. Try resetting the explanation again." };
    if (session.status !== "signed_in" || !session.user.email_confirmed_at) return { status: "error", message: "Sign in to your confirmed demo account." };
    const { db } = session;
    const { data: walletData, error: walletError } = await db.rpc("get_wallet_snapshot");
    if (walletError || parseWalletSnapshot(walletData).scope !== "demo") {
      return { status: "error", message: "This reset is available only to demo accounts." };
    }
    const { error } = await db.rpc("reset_extra_entry_explainer");
    if (error) return { status: "error", message: "We could not reset the explanation. Please try again." };
    revalidatePath("/", "layout");
    return { status: "succeeded" };
  } catch {
    return { status: "error", message: "We could not reset the explanation. Please try again." };
  }
}

export async function createPreviewEntry(
  previous: PreviewEntryActionState,
  formData: FormData,
): Promise<PreviewEntryActionState> {
  const offeringSlug = String(formData.get("offeringSlug") ?? "");
  const idempotencyKey = String(formData.get("idempotencyKey") ?? "");
  const quantity = Number(formData.get("quantity") ?? "1");
  const reviewedPrice = Number(formData.get("reviewedEntryPrice"));
  const shareWithCrew = formData.get("shareWithCrew") === "yes";
  const previousRequestId = String(formData.get("previousRequestId") ?? "");
  if (!slugPattern.test(offeringSlug) || !keyPattern.test(idempotencyKey) || !isEntryQuantity(quantity) ||
    !Number.isInteger(reviewedPrice) || reviewedPrice < 1 || reviewedPrice > 2_147_483_647 ||
    (previousRequestId !== "" && !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(previousRequestId))) {
    return { status: "error", message: "This entry request is invalid. Refresh the page and try again." };
  }
  if (!isPreviewDataEnvironment()) {
    return { status: "error", message: "Preview entries are unavailable in this environment." };
  }

  try {
    const session = await accountSession();
    if (session.status === "unavailable") {
      if (previous.status === "error" && previous.code === "outcome_unknown") {
        return { status: "error", code: "outcome_unknown", message: "We couldn’t check your saved entry. Try checking it again in a moment." };
      }
      return { status: "error", message: "We couldn’t check your wallet. Try the entry again in a moment." };
    }
    if (session.status !== "signed_in" || !session.user.email_confirmed_at) {
      return { status: "error", code: "sign_in", message: "Sign in with a confirmed preview account to enter." };
    }
    const { db, user } = session;
    const owner = formData.get("ownerId");
    if (owner !== null && owner !== user.id) return { status: "error", message: "Your signed-in account changed. Reload and review your entry again." };
    await ensurePreviewCustomer(db, user);
    const { data, error } = await db.rpc("submit_reviewed_preview_entries", {
      p_entry_price_cents: reviewedPrice,
      p_offering_slug: offeringSlug,
      p_quantity: quantity,
      p_idempotency_key: idempotencyKey,
      p_share_with_crew: shareWithCrew,
      p_previous_request_id: previousRequestId || null,
    });
    if (error) {
      const rejection = entryError(error);
      if (rejection.status === "error" && rejection.code === "insufficient_balance" && user.app_metadata?.personal_demo === true) {
        const wallet = await getWalletSnapshot(user.id).catch(() => null);
        if (wallet?.scope === "demo") {
          refresh();
          return { ...rejection, checkedTransactions: wallet.transactionCount };
        }
      }
      return rejection;
    }
    if (data?.requestId) {
      const request = parseEntryRequest(data);
      revalidatePath("/", "layout");
      return { status: "request", request, message: request.duplicate
        ? request.status === "pending"
          ? "An earlier submission for this prize is still pending. No second reservation was made."
          : "This is an earlier submission. No new entries were added or charged by this attempt."
        : request.status === "pending"
          ? "Reserved for 30 seconds. You can undo this submission before it is confirmed."
          : request.status === "accepted" ? "Your entries are confirmed."
          : "This submission was not entered. Its reserved funds were returned to Playable Balance." };
    }
    const outcome = data?.status;
    if (outcome !== "active" && outcome !== "winner" && outcome !== "not_selected") {
      throw new Error("Invalid entry response");
    }
    if (data?.duplicate === true) {
      return { status: "error", message: "This is an earlier saved submission. No new entries were added or charged by this attempt." };
    }

    revalidatePath("/", "layout");
    // A slug does not identify a ticket/reward after multiple purchases.
    // Older database responses safely land on the list, never an ambiguous detail.
    const href = entryReceiptHref(data, offeringSlug);
    const entryLabel = quantity === 1 ? "Entry" : `${quantity} entries`;
    const message = outcome === "winner"
      ? `${entryLabel} confirmed—opening your wallet reward${quantity === 1 ? "" : "s"}.`
      : outcome === "not_selected"
        ? `${entryLabel} confirmed. Your separate product completion option${quantity === 1 ? " is" : "s are"} ready.`
        : `${entryLabel} confirmed. ${quantity === 1 ? "It is" : "They are"} now in My Activity.`;
    return { status: "succeeded", message, href, outcome };
  } catch (error) {
    return entryError(error);
  }
}

export async function acknowledgeEntryReceipt(requestId: string): Promise<{ error?: string }> {
  if (!isPreviewDataEnvironment() || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(requestId)) return { error: "Invalid receipt." };
  try {
    const session = await accountSession();
    if (session.status === "unavailable") return { error: "We couldn’t check your receipt. Try again in a moment." };
    if (session.status !== "signed_in") return { error: "Sign in again to check this receipt." };
    const { db } = session;
    const result = await db.rpc("acknowledge_entry_receipt", { p_request_id: requestId });
    if (result.error) throw result.error;
    return {};
  } catch {
    return { error: "We couldn’t save that acknowledgment. Your entry is unchanged; please retry." };
  }
}

export async function checkSavedPreviewEntry(slug: string, key: string, ownerId?: string): Promise<PreviewEntryActionState> {
  const unavailable: PreviewEntryActionState = { status: "error", code: "outcome_unknown", message: "We couldn’t check this saved submission. Try again when your connection returns." };
  if (!isPreviewDataEnvironment() || !slugPattern.test(slug) || !keyPattern.test(key)) return unavailable;
  try {
    const session = await accountSession();
    if (session.status === "unavailable") return unavailable;
    if (session.status !== "signed_in" || !session.user.email_confirmed_at) return { status: "error", code: "sign_in", message: "Sign in again to check this saved submission." };
    const { db, user } = session;
    if (ownerId && ownerId !== user.id) return { status: "error", code: "sign_in", message: "Sign back into the account that started this submission." };
    const { data, error } = await db.from("entry_requests").select("id,status,preview_batch_id")
      .eq("customer_id", user.id).eq("offering_slug", slug).eq("idempotency_key", key).maybeSingle();
    if (error) return unavailable;
    if (!data) return { status: "error", message: "No saved submission was found. Review and approve the entry again to retry the same request." };
    const reservations = await db.rpc("list_preview_entry_requests");
    const request = !reservations.error && Array.isArray(reservations.data)
      ? reservations.data.find((item: { requestId?: string }) => item?.requestId === data.id)
      : null;
    if (request) return { status: "request", request: { ...parseEntryRequest(request), duplicate: true }, message: "Found your saved entry submission." };
    if (data.status === "accepted" && data.preview_batch_id) {
      const { data: entries, error: receiptError } = await db.from("customer_entries")
        .select("entry_id,outcome_status,entry_outcomes(outcome),customer_rewards(id)")
        .eq("customer_id", user.id).eq("preview_batch_id", data.preview_batch_id)
        .order("created_at").order("id");
      if (receiptError || !entries?.length) return unavailable;
      type ReceiptRow = { entry_id: string; outcome_status: string; entry_outcomes: { outcome: string } | { outcome: string }[] | null; customer_rewards: { id: string } | { id: string }[] | null };
      const rows = entries as unknown as ReceiptRow[];
      const outcomes = rows.map(row => (Array.isArray(row.entry_outcomes) ? row.entry_outcomes[0] : row.entry_outcomes)?.outcome ?? row.outcome_status);
      const outcome = outcomes.includes("winner") ? "winner" : outcomes.every(value => value === "not_selected") ? "not_selected" : "active";
      const reward = rows.flatMap(row => row.customer_rewards ?? [])[0];
      if (outcome === "winner" && !reward) return unavailable;
      return { status: "succeeded", outcome, href: entryReceiptHref({ status: outcome, entryId: rows[0].entry_id, rewardId: reward?.id }, slug), message: "Found your saved entry submission." };
    }
    if (data.status === "cancelled" || data.status === "rejected") return { status: "error", message: "The saved submission was not entered. Return to My Activity before starting another entry." };
    return unavailable;
  } catch { return unavailable; }
}

export async function listPendingEntryRequests(): Promise<{ requests: EntryRequest[]; error?: string }> {
  if (!isPreviewDataEnvironment()) return { requests: [] };
  try {
    const session = await accountSession();
    if (session.status === "unavailable") return { requests: [], error: "Could not refresh pending entries." };
    if (session.status !== "signed_in") return { requests: [] };
    const { db } = session;
    const result = await db.rpc("list_preview_entry_requests");
    // Compatible with the app-before-switch rollout; absent schema is not success
    // for a submission, but there cannot yet be any pending requests to display.
    if (result.error) return { requests: [], error: "Could not refresh pending entries." };
    if (!Array.isArray(result.data)) throw new Error("Invalid request list");
    return { requests: result.data.map(parseEntryRequest) };
  } catch {
    return { requests: [], error: "Could not refresh pending entries." };
  }
}

export async function resolvePendingEntryRequest(requestId: string, undo: boolean): Promise<{ request?: EntryRequest; error?: string }> {
  if (!isPreviewDataEnvironment() || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(requestId) || typeof undo !== "boolean") {
    return { error: "Invalid entry request." };
  }
  try {
    const session = await accountSession();
    if (session.status === "unavailable") return { error: "We couldn’t check your account. Try checking the saved entry again." };
    if (session.status !== "signed_in") return { error: "Sign in again to check this entry." };
    const { db } = session;
    const { data, error } = await db.rpc("resolve_preview_entry_request", { p_request_id: requestId, p_undo: undo });
    if (error) throw error;
    const request = parseEntryRequest(data);
    revalidatePath("/", "layout");
    return { request };
  } catch {
    return { error: "We couldn’t confirm that change. Retry to check the saved result; you won’t be charged twice." };
  }
}

/** Finalize the caller's own pending demo request through the database's
 * existing eligibility, ledger, entry, and audit writer. */
export async function confirmPendingEntryRequest(requestId: string): Promise<{ request?: EntryRequest; error?: string }> {
  if (!isPreviewDataEnvironment() || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(requestId)) {
    return { error: "Invalid entry request." };
  }
  try {
    const session = await accountSession();
    if (session.status === "unavailable") return { error: "We couldn’t check your account. Check the saved entry before confirming again." };
    if (session.status !== "signed_in" || !session.user.email_confirmed_at) return { error: "Sign in again to confirm this entry." };
    const { db } = session;
    const { data, error } = await db.rpc("confirm_preview_entry_request", { p_request_id: requestId });
    if (error) throw error;
    const request = parseEntryRequest(data);
    revalidatePath("/", "layout");
    return { request };
  } catch {
    return { error: "We couldn’t confirm the saved entry. Check its status before trying again; you won’t be charged twice." };
  }
}
