import { walletTransactionListHref } from "@/lib/account/activity";
import { exactOrderHref, fulfillmentFilter, fulfillmentHref, orderRewardPassHref, withFulfillmentShoppingOrigin } from "@/lib/account/fulfillment";
import { shareUuid } from "@/lib/sharing/saved-shares";
import { receiptShoppingOrigin, sharedDestination } from "./shared-view";

function sharedPath(url: URL) {
  return sharedDestination(url.pathname + url.search + url.hash);
}

function issuedCardOrigin(url: URL) {
  const via = url.searchParams.get("via");
  if (url.pathname !== "/account/wallet" || (via !== "orders" && via !== "order-selection")) return null;
  const slug = url.searchParams.get("reward");
  const rewardId = url.searchParams.get("rewardId");
  if (!slug || !rewardId || !shareUuid.test(rewardId)) return null;
  const filter = fulfillmentFilter(url.searchParams.get("orderFilter"));
  const orderNumber = url.searchParams.get("order");
  const shoppingOrigin = receiptShoppingOrigin(url.searchParams.get("rewardBrowse"));
  const pass = orderRewardPassHref(slug, rewardId, { via, filter, orderNumber, shoppingOrigin });
  const source = sharedPath(url);
  if (!source || sharedDestination(pass) !== source) return null;
  const back = via === "orders" ? fulfillmentHref(undefined, filter, false, rewardId)
    : orderNumber ? exactOrderHref(orderNumber, filter) : fulfillmentHref(rewardId, filter);
  return { via, rewardId, orderNumber, filter, shoppingOrigin, back: sharedDestination(withFulfillmentShoppingOrigin(back, shoppingOrigin)) };
}

/** Match public destinations the current order list, selected order, or gift card actually offers. */
export function isOrdersHandoff(opened: URL, destination?: string): boolean {
  const card = issuedCardOrigin(opened);
  if (card) return !destination || destination === card.back;
  const orders = opened.pathname === "/account/orders";
  if (!orders && (opened.pathname !== "/account/wallet" || opened.searchParams.get("fromOrders") !== "1")) return false;
  const filter = fulfillmentFilter(opened.searchParams.get(orders ? "filter" : "orderFilter"));
  const source = sharedPath(opened);
  if (!source) return false;
  const history = sharedDestination(walletTransactionListHref(filter));
  if (!orders) return source === history && (!destination || destination === sharedDestination(fulfillmentHref(undefined, filter)));

  const targetCard = destination ? issuedCardOrigin(new URL(destination, opened.origin)) : null;
  const orderNumber = opened.searchParams.get("order");
  const rewardId = opened.searchParams.get("rewardId");
  if (orderNumber || rewardId) {
    const details = opened.searchParams.get("details") === "1";
    const selected = orderNumber ? exactOrderHref(orderNumber, filter, details) : fulfillmentHref(rewardId ?? undefined, filter, details);
    const shoppingOrigin = receiptShoppingOrigin(opened.searchParams.get("rewardBrowse"));
    if (source !== sharedDestination(withFulfillmentShoppingOrigin(selected, shoppingOrigin))) return false;
    return !destination || (targetCard?.via === "order-selection" && targetCard.filter === filter && targetCard.shoppingOrigin === shoppingOrigin &&
      (orderNumber ? targetCard.orderNumber === orderNumber : targetCard.rewardId === rewardId));
  }
  const focus = opened.searchParams.get("focusReward");
  const list = sharedDestination(fulfillmentHref(undefined, filter, false, focus && shareUuid.test(focus) ? focus : undefined));
  if (source !== "/account/orders" && source !== list) return false;
  return !destination || destination === history || (targetCard?.via === "orders" && targetCard.filter === filter);
}
