import { validNotice, type NotificationFilter } from "./notification-return";
import type { AccountOrder, AccountOrders } from "./orders";
import type { AccountActivity, RewardSource, RewardStatus } from "./activity";
import { walletRewardHref } from "./activity";
import { receiptShoppingOrigin } from "../personal-demo/shared-view";

export type FulfillmentFilter = "all" | "processing" | "fulfilled" | "exceptions" | "payment";
export type FulfillmentRecord = Omit<AccountOrder, "orderNumber" | "amountPaidCents" | "status"> & {
  orderNumber: string | null;
  amountPaidCents: number | null;
  entryId: string | null;
  source: RewardSource | null;
  rewardStatus: RewardStatus | null;
  claimedAt: string | null;
  status: AccountOrder["status"] | "expired" | "unverified";
};

export function fulfillmentFilter(value: unknown): FulfillmentFilter {
  return value === "processing" || value === "fulfilled" || value === "exceptions" || value === "payment" ? value : "all";
}

/** A shopping return follows the selected record, including when a new guest joins there. */
export function withFulfillmentShoppingOrigin(href: string, shoppingOrigin?: string | null) {
  if (!shoppingOrigin || !href.startsWith("/account/orders?")) return href;
  const url = new URL(href, "https://navigation.invalid");
  if (!url.searchParams.has("rewardId") && !url.searchParams.has("order")) return href;
  const origin = receiptShoppingOrigin(shoppingOrigin);
  if (!origin) return href;
  url.searchParams.set("rewardBrowse", origin);
  return url.pathname + url.search + url.hash;
}

/** Carry an order's public shopping return through its private Support page. */
export function withOrderSupportShoppingOrigin(href: string, shoppingOrigin?: string | null) {
  if (!shoppingOrigin || !href.startsWith("/support?")) return href;
  const url = new URL(href, "https://navigation.invalid");
  if (!url.searchParams.has("rewardId") && !url.searchParams.has("transaction")) return href;
  const origin = receiptShoppingOrigin(shoppingOrigin);
  if (!origin) return href;
  url.searchParams.set("from", "order");
  url.searchParams.set("rewardBrowse", origin);
  return url.pathname + url.search + url.hash;
}

export function fulfillmentHref(rewardId?: string, filter: FulfillmentFilter = "all", details = false, focusReward?: string, notification?: { filter: NotificationFilter; notice?: string }) {
  const query = new URLSearchParams();
  if (filter !== "all") query.set("filter", filter);
  if (rewardId) query.set("rewardId", rewardId);
  if (details && rewardId) query.set("details", "1");
  if (focusReward && !rewardId) query.set("focusReward", focusReward);
  if (notification) {
    query.set("from", "notifications");
    query.set("alerts", notification.filter);
    if (validNotice(notification.notice)) query.set("notice", notification.notice);
  }
  return `/account/orders${query.size ? `?${query}` : ""}#fulfillment-records`;
}

export const fulfillmentFilterLabel: Record<FulfillmentFilter, string> = { all: "all orders", processing: "In progress orders", fulfilled: "Issued orders", exceptions: "Exceptions", payment: "Confirmed payments" };

export function exactOrderHref(orderNumber: string, filter: FulfillmentFilter = "all", details = false, fromNotification = false, alerts?: NotificationFilter, notice?: string) {
  const id = encodeURIComponent(orderNumber);
  return `/account/orders?order=${id}${filter === "all" ? "" : `&filter=${filter}`}${details ? "&details=1" : ""}${fromNotification ? "&from=notifications" : ""}${alerts ? `&alerts=${alerts}` : ""}${validNotice(notice) ? `&notice=${encodeURIComponent(notice)}` : ""}#order-${id}`;
}

export function orderRewardPassHref(slug: string, rewardId: string, origin: {
  via: "orders" | "order-selection" | "order-notification"; filter: FulfillmentFilter;
  orderNumber?: string | null; alerts?: NotificationFilter; notice?: string; shoppingOrigin?: string | null;
}) {
  const params = new URLSearchParams({ via: origin.via });
  if (origin.via === "order-notification") {
    if (origin.alerts) params.set("alerts", origin.alerts);
    if (validNotice(origin.notice)) params.set("notice", origin.notice);
  }
  if (origin.filter !== "all") params.set("orderFilter", origin.filter);
  if (origin.via !== "orders" && origin.orderNumber) params.set("order", origin.orderNumber);
  const shopping = origin.via !== "orders" && receiptShoppingOrigin(origin.shoppingOrigin);
  if (shopping) params.set("rewardBrowse", shopping);
  return walletRewardHref({ slug, rewardId }) + "&" + params;
}

export function fulfillmentActivityHref(record: Pick<FulfillmentRecord, "entryId">) {
  // `viewed` reveals the exact card without redirecting a winning entry back to
  // its wallet pass (the legacy `entry`/`item` detail URL does redirect there).
  return record.entryId ? `/account/entries?viewed=${encodeURIComponent(record.entryId)}` : "/account/entries";
}

export function matchesFulfillmentFilter(record: FulfillmentRecord, filter: FulfillmentFilter) {
  switch (filter) {
    case "processing": return record.status === "payment_confirmed" || record.status === "issuance_pending";
    case "fulfilled": return record.status === "fulfilled";
    case "exceptions": return ["exception", "expired", "cancelled", "corrected"].includes(record.status);
    case "payment": return Boolean(record.orderNumber && record.amountPaidCents !== null && record.amountPaidCents > 0);
    default: return true;
  }
}

/** A read-only projection of the SAME owner-authorized records used by Activity
 * and the wallet. Never creates orders, issues rewards, or infers payments. */
export function accountFulfillment(orders: AccountOrders, activity: AccountActivity) {
  const records = new Map<string, FulfillmentRecord>();
  const ambiguousRewards = new Set<string>();
  const ordersByReward = new Map<string, Map<string, AccountOrder>>();
  if (orders.source !== "unavailable") for (const order of orders.orders) {
    const group = ordersByReward.get(order.rewardId) ?? new Map<string, AccountOrder>();
    group.set(order.orderNumber, order);
    ordersByReward.set(order.rewardId, group);
  }
  for (const [rewardId, group] of ordersByReward) {
    if (group.size > 1) ambiguousRewards.add(rewardId);
    for (const order of group.values()) records.set(group.size > 1 ? `order:${order.orderNumber}` : rewardId,
      { ...order, entryId: null, source: "purchase", rewardStatus: null, claimedAt: null });
  }
  if (activity.source !== "unavailable") for (const item of activity.activity) {
    if (item.rewardKind !== "digital" || !item.rewardId?.trim() || ambiguousRewards.has(item.rewardId)) continue;
    const order = records.get(item.rewardId);
    const rewardStatus = item.rewardStatus ?? null;
    const orderException = order?.status === "cancelled" || order?.status === "corrected" || order?.status === "exception";
    const status = orderException ? order.status
      : rewardStatus === "expired" ? "expired"
      : rewardStatus === "cancelled" ? "cancelled"
      : rewardStatus === "issuance_failed" ? "exception"
      : rewardStatus === "issuance_pending" ? "issuance_pending"
      // Checkout can emit payment_confirmed and fulfilled with the same DB
      // timestamp. Its historical event ordering must not regress a reward
      // which the authoritative wallet reader already verifies as ready/used.
      : (rewardStatus === "ready" || rewardStatus === "redeemed") && (!order || order.status === "payment_confirmed" || order.status === "issuance_pending") ? "fulfilled"
      : order?.status ?? (rewardStatus === "ready" || rewardStatus === "redeemed" ? "fulfilled" : activity.incomplete && rewardStatus === null ? "unverified" : "issuance_pending");
    records.set(item.rewardId, {
      orderNumber: order?.orderNumber ?? null,
      rewardSlug: item.slug, rewardId: item.rewardId, title: item.title,
      retailer: item.retailer, image: item.image,
      faceValueCents: order?.faceValueCents ?? item.priceCents,
      // Entry spending is NOT checkout spending. Missing checkout data stays unknown.
      amountPaidCents: order?.amountPaidCents ?? null,
      createdAt: order?.createdAt ?? item.enteredAt ?? "",
      entryId: item.entryId ?? null, source: item.rewardSource ?? order?.source ?? null,
      rewardStatus, claimedAt: item.rewardClaimedAt ?? null, status,
    });
  }
  return {
    complete: !orders.incomplete && !activity.incomplete && orders.source !== "unavailable" && activity.source !== "unavailable",
    available: orders.source !== "unavailable" || activity.source !== "unavailable",
    records: [...records.values()].sort((a, b) => orderTime(b.createdAt) - orderTime(a.createdAt) || a.rewardId.localeCompare(b.rewardId) || (a.orderNumber ?? "").localeCompare(b.orderNumber ?? "")),
  };
}

function orderTime(value: string) {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : Number.NEGATIVE_INFINITY;
}
