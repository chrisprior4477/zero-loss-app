import type { FulfillmentFilter } from "./fulfillment";

export type ActivityStatus = "active" | "prize" | "completion" | "completed";
export type CompletionOptionStatus = "available" | "declined" | "purchased" | "expired" | "cancelled";
export type RewardStatus = "ready" | "redeemed" | "expired" | "cancelled" | "issuance_pending" | "issuance_failed";
export type RewardSource = "winner" | "purchase";
export type ActivityItem = {
  entryId?: string | null;
  enteredAt?: string | null;
  slug: string;
  title: string;
  retailer: string;
  image: string;
  status: ActivityStatus;
  rewardKind: "physical" | "digital";
  priceCents: number;
  paidCents: number;
  remainingCents: number;
  availability: string;
  completionOptionId?: string | null;
  completionOptionStatus?: CompletionOptionStatus | null;
  completionExpiresAt?: string | null;
  rewardStatus?: RewardStatus | null;
  rewardSource?: RewardSource | null;
  rewardId?: string | null;
  rewardClaimExpiresAt?: string | null;
  rewardClaimedAt?: string | null;
};
export type AccountActivity = {
  isPreview: boolean;
  activity: ActivityItem[];
  activeCount: number | null;
  incomplete?: boolean;
  source: "stored" | "customer-empty" | "unavailable";
};

export const activityFilters = [
  ["all", "All"], ["active", "See Open Entries"], ["prize", "You Won"],
  ["completion", "Purchase Options"], ["completed", "Completed"],
] as const;
export type ActivityFilter = typeof activityFilters[number][0];
export function activityFilter(value: unknown): ActivityFilter {
  return activityFilters.find(([key]) => key === value)?.[0] ?? "all";
}
export function filterActivity(items: ActivityItem[], filter: ActivityFilter): ActivityItem[] {
  const visible = items.filter(item => item.completionOptionStatus !== "declined");
  if (filter === "all") return visible;
  if (filter === "completed") return visible.filter(item => item.status === "completed" || item.status === "prize");
  return visible.filter(item => item.status === filter);
}
export type ActivityDestination = "/account" | "/account/entries";
export const walletHistoryHref = "/account/wallet?view=history";
export const walletTransactionsHref = `${walletHistoryHref}&panel=transactions#transactions`;
export const walletDepositsHref = `${walletHistoryHref}&panel=deposits#payment-deposits`;

export function walletTransactionListHref(ordersFilter?: FulfillmentFilter) {
  if (!ordersFilter) return walletTransactionsHref;
  const filter = ordersFilter === "all" ? "" : `&orderFilter=${ordersFilter}`;
  return walletTransactionsHref.replace("#transactions", `&fromOrders=1${filter}#transactions`);
}

export function declinedOfferHref(optionId?: string | null, filter: ActivityFilter = "all", transaction?: { id: string; restoreView: boolean; orderFilter?: FulfillmentFilter }) {
  const params = new URLSearchParams();
  if (optionId) params.set("offer", optionId);
  if (filter !== "all") params.set("filter", filter);
  if (optionId && transaction) {
    params.set("transaction", transaction.id);
    if (transaction.restoreView) params.set("walletView", "1");
    if (transaction.orderFilter) {
      params.set("fromOrders", "1");
      params.set("orderFilter", transaction.orderFilter);
    }
  }
  return `/account/declined-offers${params.size ? `?${params}` : ""}${optionId ? `#declined-offer-${encodeURIComponent(optionId)}` : ""}`;
}
export function revivableDeclinedOfferCount(activity: readonly ActivityItem[], now = Date.now()) {
  const eligible = activity.filter(item => item.completionOptionStatus === "declined" && item.completionOptionId
    && Date.parse(item.completionExpiresAt ?? "") > now);
  return new Set(eligible.map(item => item.completionOptionId)).size;
}
export function isWalletReward(item: ActivityItem): boolean {
  return item.rewardKind === "digital" && (item.status === "prize" || Boolean(item.rewardStatus) || Boolean(item.rewardId));
}
export function isPurchasedReward(item: ActivityItem): boolean {
  return item.status === "completed" && (item.rewardSource === "purchase" || item.completionOptionStatus === "purchased");
}
export function walletRewardHref(item: Pick<ActivityItem, "slug" | "rewardId">): string {
  const params = new URLSearchParams({ reward: item.slug });
  if (item.rewardId) params.set("rewardId", item.rewardId);
  return `/account/wallet?${params}`;
}
/** Only a purchase arrival carries the shortcut back to other offers for this prize. */
export function purchasedRewardHref(rewardId: string, slug?: string, receipt?: string, shoppingOrigin?: string): string {
  const params = new URLSearchParams();
  if (slug) params.set("reward", slug);
  params.set("rewardId", rewardId);
  params.set("via", "purchase");
  if (receipt && slug) params.set("receipt", receipt);
  if (shoppingOrigin) params.set("rewardBrowse", shoppingOrigin);
  return `/account/wallet?${params}#reward-pass`;
}

export function purchaseReceiptHref(slug: string, receipt: string) {
  return `/account/purchase-options/${encodeURIComponent(slug)}?${new URLSearchParams({ receipt })}`;
}

export function checkoutRewardsHref(slug: string, receipt: string, rewardId?: string, shoppingOrigin?: string) {
  const params = new URLSearchParams({ checkout: slug, receipt });
  if (rewardId) params.set("card", rewardId);
  if (shoppingOrigin) params.set("browse", shoppingOrigin);
  return `/account/wallet?${params}#checkout-gift-cards`;
}

export function completedActivityHref(entryId?: string | null, checkout?: { slug: string; receipt: string; shoppingOrigin?: string }) {
  const params = new URLSearchParams({ filter: "completed" });
  if (entryId) params.set("viewed", entryId);
  if (checkout) {
    params.set("checkout", checkout.slug);
    params.set("receipt", checkout.receipt);
    if (entryId && checkout.shoppingOrigin) params.set("browse", checkout.shoppingOrigin);
  }
  return `/account/entries?${params}#${openEntriesAnchorId}`;
}
export function openPrizeOptions(items: ActivityItem[], slug: string): ActivityItem[] {
  return items.filter(item => item.slug === slug && item.status === "completion" && item.entryId
    && (item.completionOptionStatus == null || item.completionOptionStatus === "available"));
}
/** This filters only the caller's server-authorized data; it never loads fixtures. */
export function walletRewards(state: AccountActivity): ActivityItem[] {
  return state.source === "unavailable" ? [] : state.activity.filter(isWalletReward);
}
export function readyWalletRewards(state: AccountActivity): ActivityItem[] {
  return walletRewards(state).filter(item => item.rewardStatus === "ready" || item.rewardStatus === undefined || (state.isPreview && !item.rewardId && item.rewardStatus === null));
}
export function activityHref(item: ActivityItem, destination: ActivityDestination = "/account/entries", filter: ActivityFilter = "all"): string {
  if (isWalletReward(item)) return walletRewardHref(item);
  if (item.completionOptionStatus === "declined") return declinedOfferHref(item.completionOptionId);
  if (item.status === "active" && item.entryId) {
    if (!/^ent_[a-f0-9]{32}$/i.test(item.entryId)) return "/account/entries?filter=active&legacyEntry=1#my-activity-filters";
    return `/account/entries/${encodeURIComponent(item.entryId)}${filter === "active" ? "?filter=active" : ""}`;
  }
  const params = new URLSearchParams({ item: item.slug });
  if (item.entryId) params.set("entry", item.entryId);
  if (destination === "/account/entries" && filter !== "all") params.set("filter", filter);
  return `${destination}?${params.toString()}`;
}
/** A legacy product-only URL is usable only when it identifies one authorized record. */
export function findActivityItem(items: ActivityItem[], selectedSlug?: string, selectedEntryId?: string, filter: ActivityFilter = "all"): ActivityItem | undefined {
  if (selectedEntryId) return items.find(item => item.entryId === selectedEntryId && (!selectedSlug || item.slug === selectedSlug));
  if (!selectedSlug) return undefined;
  const matches = items.filter(item => item.slug === selectedSlug && filterActivity([item], filter).length > 0);
  return matches.length === 1 ? matches[0] : undefined;
}
export const openEntriesAnchorId = "my-activity-filters";
export const openEntriesHref = `/account/entries?filter=active#${openEntriesAnchorId}`;
export function activityPresentation(item: ActivityItem) {
  switch (item.status) {
    case "active": return { label: "Still Open", action: "See My Entry", color: "text-cyan-300", background: "bg-[#154b74]" };
    case "prize": return { label: "Prize Ready", action: item.rewardKind === "digital" ? "View Gift Card" : "Claim Prize", color: "text-[#31ff83]", background: "bg-[#16703f]" };
    case "completion": return { label: "Purchase Option", action: "Continue with Purchase", color: "text-[#ff8a45]", background: "bg-[#8c3d15]" };
    case "completed": return isPurchasedReward(item)
      ? { label: "Purchase completed", action: "Open reward", color: "text-[#ff8a45]", background: "bg-[#8c3d15]" }
      : item.completionOptionStatus === "declined"
      ? { label: "Declined", action: "Review declined offer", color: "text-[#ff8a45]", background: "bg-[#8c3d15]" }
      : { label: "Completed", action: "View Details", color: "text-[#b5cce4]", background: "bg-[#154b74]" };
  }
}
