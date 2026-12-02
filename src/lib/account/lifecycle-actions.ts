"use server";

import { withOfferShoppingOrigin } from "./offer-shopping-origin";
import { purchasedRewardHref } from "./activity";
import { ticketAlertDestination } from "./header-notifications";
import { revalidatePath } from "next/cache";
import { redirect, RedirectType } from "next/navigation";
import { createClient } from "@/lib/personal-demo/shopper";
import { getDemoProduct } from "@/lib/catalog/demo-products";
import { isPreviewDataEnvironment } from "@/lib/preview/environment";

export type PurchaseOptionActionState =
  | { status: "idle" }
  | { status: "succeeded"; message: string; href?: string }
  | { status: "error"; message: string; recovery?: "balance" | "check" | "sign_in" };

export type RewardClaimActionState = PurchaseOptionActionState | { status: "verification_required"; message: string };

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function restartPreviewReward(
  _previous: PurchaseOptionActionState,
  formData: FormData,
): Promise<PurchaseOptionActionState> {
  const rewardId = String(formData.get("rewardId") ?? "");
  if (!uuidPattern.test(rewardId) || !isPreviewDataEnvironment()) {
    return { status: "error", message: "Demo restart is unavailable for this reward." };
  }
  try {
    const db = await createClient();
    const { data: { user }, error: authError } = await db.auth.getUser();
    if (authError || !user) return { status: "error", message: "Sign in again before restarting this demo." };
    const { data, error } = await db.rpc("restart_preview_reward", {
      p_reward_id: rewardId,
      p_idempotency_key: `restart_${rewardId.replaceAll("-", "")}`,
    });
    if (error) return { status: "error", recovery: "check", message: "We couldn’t confirm the restart. Check this reward before trying again." };
    if (data?.status !== "restarted" || typeof data.slug !== "string" || !getDemoProduct(data.slug)) {
      return { status: "error", message: "We couldn’t restart this demo. Your reward is still saved; refresh and try again." };
    }
    revalidatePath("/", "layout");
    revalidatePath("/account/entries");
    revalidatePath("/account/wallet");
    return { status: "succeeded", message: "Sample reward removed from your demo view. The original entry and wallet history are preserved.", href: `/items/${data.slug}#enter-entry` };
  } catch {
    return { status: "error", recovery: "check", message: "We couldn’t confirm the restart. Check this reward before trying again." };
  }
}

export async function declinePurchaseOption(
  _previous: PurchaseOptionActionState,
  formData: FormData,
): Promise<PurchaseOptionActionState> {
  const optionId = String(formData.get("completionOptionId") ?? "");
  if (!uuidPattern.test(optionId)) return { status: "error", message: "This purchase option is invalid." };

  const db = await createClient();
  const { data: { user }, error: authError } = await db.auth.getUser();
  if (authError || !user) return { status: "error", message: "Your session expired. Sign in again before changing this option." };

  const { error } = await db.rpc("decline_purchase_option", {
    p_completion_option_id: optionId,
    p_idempotency_key: `decline_${optionId.replaceAll("-", "")}`,
  });
  if (error) {
    return {
      status: "error",
      message: error.code === "P0001" ? error.message : "This purchase option could not be declined. Refresh and try again.",
    };
  }

  revalidatePath("/", "layout");
  revalidatePath("/account/entries");
  revalidatePath("/account/declined-offers");
  revalidatePath("/account/notifications");
  return { status: "succeeded", message: "Purchase option declined. Its reminders have been stopped and the original entry was not refunded.", href: "/account/entries" };
}

export async function readDeclineForRevival(optionId: string): Promise<string | null> {
  if (!uuidPattern.test(optionId) || !isPreviewDataEnvironment()) return null;
  const db = await createClient();
  const { data, error } = await db.from("completion_option_events").select("id")
    .eq("completion_option_id", optionId).eq("event_type", "declined")
    .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(1).maybeSingle();
  return !error && typeof data?.id === "string" && uuidPattern.test(data.id) ? data.id : null;
}

export async function revivePurchaseOption(
  _previous: PurchaseOptionActionState,
  formData: FormData,
): Promise<PurchaseOptionActionState> {
  const optionId = String(formData.get("completionOptionId") ?? "");
  const declineEventId = String(formData.get("declineEventId") ?? "");
  if (!uuidPattern.test(optionId) || !uuidPattern.test(declineEventId) || !isPreviewDataEnvironment()) {
    return { status: "error", message: "Revival is available only for a declined demo option." };
  }
  let href: string;
  try {
    const db = await createClient();
    const { data: { user }, error: authError } = await db.auth.getUser();
    if (authError || !user) return { status: "error", message: "Sign in again before reviving this option." };
    const { data: activity, error: readError } = await db.rpc("get_account_activity");
    const saved = !readError && Array.isArray(activity) ? activity.find(row => row.completion_option_id === optionId) : null;
    if (!saved || typeof saved.slug !== "string" || !/^[a-z0-9-]{1,120}$/.test(saved.slug)
      || typeof saved.entry_id !== "string" || !/^ent_[0-9a-f]{32}$/.test(saved.entry_id)) {
      return { status: "error", message: "We couldn’t find this saved option. Refresh Declined Offers before trying again." };
    }
    const { data, error } = await db.rpc("undo_preview_purchase_option_decline", {
      p_completion_option_id: optionId,
      p_decline_event_id: declineEventId,
    });
    if (error?.code === "PT409") return { status: "error", recovery: "check", message: "This offer changed after you opened the confirmation. Check the current offer before reviving it." };
    if (error || data?.status !== "available") {
      return error?.code === "P0001"
        ? { status: "error", message: error.message }
        : { status: "error", recovery: "check", message: "We couldn’t verify the revived option. Check its saved status before trying again." };
    }
    revalidatePath("/account/entries");
    revalidatePath("/account/declined-offers");
    revalidatePath("/account/notifications");
    const purchasePath = `/account/purchase-options/${encodeURIComponent(saved.slug)}`;
    revalidatePath(purchasePath);
    href = ticketAlertDestination(withOfferShoppingOrigin(`${purchasePath}?option=${encodeURIComponent(saved.entry_id)}`, formData.get("browse")), formData.get("fromUpdates"), formData.get("updateCategory"));
  } catch {
    return { status: "error", recovery: "check", message: "The connection was interrupted. Check Purchase Options before trying again." };
  }
  // Revalidation removes the revived card from the list. Navigate in the action
  // so the redirect does not depend on that card's client effect staying mounted.
  redirect(href, RedirectType.replace);
}

export async function setDeclinedOfferEmailReminder(optionId: string, enabled: boolean): Promise<{
  status: "pending" | "cancelled" | "sent" | "error";
  message: string;
  needsCheck?: boolean;
}> {
  if (!uuidPattern.test(optionId) || typeof enabled !== "boolean" || !isPreviewDataEnvironment()) {
    return { status: "error", message: "This reminder is available only for a declined demo offer." };
  }
  try {
    const db = await createClient();
    const { data: { user }, error: authError } = await db.auth.getUser();
    if (authError || !user) return { status: "error", message: "Sign in again to change this reminder." };
    if (enabled && !user.email_confirmed_at) return { status: "error", message: "Confirm your account email before requesting a reminder." };
    const { data, error } = await db.rpc("set_declined_offer_email_reminder", {
      p_completion_option_id: optionId, p_enabled: enabled,
    });
    if (error?.code === "P0001") return { status: "error", message: "This reminder is unavailable or too close to the offer deadline." };
    if (error || !["pending", "cancelled", "sent"].includes(data?.status)) throw new Error("Reminder status could not be verified");
    revalidatePath("/account/declined-offers");
    return { status: data.status, message: data.status === "pending"
      ? "Two-day email reminder saved."
      : data.status === "sent" ? "Your two-day reminder was already sent." : "Email reminder turned off." };
  } catch {
    return { status: "error", needsCheck: true, message: "We couldn’t confirm your reminder choice. Reload its saved status before trying again." };
  }
}

export async function purchaseGiftCard(
  _previous: PurchaseOptionActionState,
  formData: FormData,
): Promise<PurchaseOptionActionState> {
  const optionId = String(formData.get("completionOptionId") ?? "");
  if (!uuidPattern.test(optionId)) return { status: "error", message: "This purchase option is invalid." };

  // A confirmed purchase always returns to Gift Cards & Rewards. If an older
  // receipt cannot identify the exact reward, show the customer's wallet list.
  let href = "/account/wallet";
  try {
    const db = await createClient();
    const { data: { user }, error: authError } = await db.auth.getUser();
    if (authError || !user) return { status: "error", message: "Your session expired. Sign in again before completing this option." };

    const { data, error } = await db.rpc("purchase_preview_gift_card", {
      p_option_id: optionId,
      // One logical purchase for this option, including retries and other tabs.
      p_idempotency_key: `checkout_${optionId.replaceAll("-", "")}`,
    });
    if (error?.code === "P0001" && error.message === "Add demo funds before completing this option.") {
      return { status: "error", recovery: "balance", message: "You do not have enough funds in your wallet. Please add more funds to complete the purchase. No purchase was made." };
    }
    if (error && ["P0001", "42501", "22023"].includes(error.code)) {
      return { status: "error", message: "This purchase option is no longer available. Check its current status before continuing.", recovery: "check" };
    }
    if (error || !data || data.status !== "purchased") {
      return { status: "error", recovery: "check", message: "We couldn’t confirm the purchase result. Check purchase status before trying again; it may already be complete." };
    }
    if (typeof data.rewardId === "string" && uuidPattern.test(data.rewardId)) {
      href = purchasedRewardHref(data.rewardId);
    } else {
      // Older duplicate receipts contain only an order number. Resolve the exact
      // reward from this customer's authorized projection, never from form data.
      try {
        const { data: activity, error: readError } = await db.rpc("get_account_activity");
        const saved = !readError && Array.isArray(activity) ? activity.find(row => row.completion_option_id === optionId) : null;
        if (saved && typeof saved.reward_id === "string" && uuidPattern.test(saved.reward_id)) href = purchasedRewardHref(saved.reward_id);
      } catch { /* Confirmed purchase; the wallet list remains the safe fallback. */ }
    }
  } catch {
    return { status: "error", recovery: "check", message: "The connection was interrupted. Check purchase status before trying again; the purchase may already be complete." };
  }

  revalidatePath("/", "layout");
  revalidatePath("/account/entries");
  revalidatePath("/account/wallet");
  revalidatePath("/account/orders");
  revalidatePath("/account/notifications");
  return { status: "succeeded", message: "Purchase complete. Your retailer gift card is ready in Gift Cards & Rewards.", href };
}

export async function setPurchaseOptionEmailPreference(
  _previous: PurchaseOptionActionState,
  formData: FormData,
): Promise<PurchaseOptionActionState> {
  const enabled = formData.get("enabled") === "true";
  const db = await createClient();
  const { data: { user }, error: authError } = await db.auth.getUser();
  if (authError || !user) return { status: "error", message: "Your session expired. Sign in again before changing reminders." };
  const { error } = await db.rpc("set_purchase_option_email_enabled", { p_enabled: enabled });
  if (error) return { status: "error", message: "Your reminder preference could not be saved." };
  revalidatePath("/account/notifications");
  return { status: "succeeded", message: enabled ? "Purchase-option email reminders are on." : "Purchase-option email reminders are off. Your options remain available until they expire." };
}

export async function claimReward(
  _previous: RewardClaimActionState,
  formData: FormData,
): Promise<RewardClaimActionState> {
  const rewardId = String(formData.get("rewardId") ?? "");
  if (!uuidPattern.test(rewardId)) return { status: "error", message: "This reward is invalid." };
  const db = await createClient();
  const { data: { user }, error: authError } = await db.auth.getUser();
  if (authError || !user) return { status: "error", recovery: "sign_in", message: "Your session expired. Sign in again before claiming this reward." };
  const { error } = await db.rpc("claim_preview_reward", {
    p_reward_id: rewardId,
    p_idempotency_key: `claim_${rewardId.replaceAll("-", "")}`,
  });
  if (error?.code === "P0001" && error.details === "identity_verification_required") return { status: "verification_required", message: "Complete the demo identity check to claim your prize." };
  if (error) return error.code === "P0001" || error.code === "42501" || error.code === "22023"
    ? { status: "error", message: error.code === "P0001" ? error.message : "This reward could not be claimed." }
    : { status: "error", recovery: "check", message: "We couldn’t confirm whether your reward was claimed. Check its saved status before trying again." };
  revalidatePath("/", "layout");
  revalidatePath("/account/wallet");
  return { status: "succeeded", message: "Reward claimed. Its retailer gift card is now ready to open." };
}
