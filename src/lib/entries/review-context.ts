import { receiptShoppingOrigin } from "../personal-demo/shared-view";
import { fulfillmentFilter } from "../account/fulfillment";
import { notificationFilter, validNotice } from "../account/notification-return";
import { shareUuid } from "../sharing/saved-shares";
import { activityHref, openPrizeOptions, type ActivityItem } from "../account/activity";
import { ticketAlertDestination } from "../account/header-notifications";

export type EntryReviewContext = { transaction?: unknown; walletView?: unknown; fromOrders?: unknown; orderFilter?: unknown; alerts?: unknown; notice?: unknown };

export function entryReviewContext(query: EntryReviewContext = {}) {
  const transaction = typeof query.transaction === "string" && shareUuid.test(query.transaction) ? query.transaction : undefined;
  const notice = validNotice(query.notice) ? query.notice : undefined;
  return {
    ...(transaction ? { transaction, ...(query.walletView === "1" ? { walletView: "1" } : {}),
      ...(query.fromOrders === "1" ? { fromOrders: "1", orderFilter: fulfillmentFilter(query.orderFilter) } : {}) } : {}),
    ...(notice ? { alerts: notificationFilter(query.alerts), notice } : {}),
  };
}

/** Follow an owned ticket after it closes, keeping the route back to the update or transaction. */
export function resolvedEntryHref(item: ActivityItem, query: EntryReviewContext & { browse?: unknown; fromUpdates?: unknown; updateCategory?: unknown } = {}) {
  const context = entryReviewContext(query);
  const fromUpdates = query.fromUpdates === "1";
  const shoppingOrigin = receiptShoppingOrigin(query.browse);
  if (!fromUpdates && !context.notice && !context.transaction && !shoppingOrigin) return activityHref(item);
  const target = new URL(activityHref(item), "https://navigation.invalid");
  if (item.rewardId) {
    target.pathname = "/account/wallet";
    target.search = new URLSearchParams({ reward: item.slug, rewardId: item.rewardId }).toString();
    if (shoppingOrigin) target.searchParams.set("rewardBrowse", shoppingOrigin);
    target.hash = "reward-pass";
  } else if (item.entryId && openPrizeOptions([item], item.slug).length) {
    target.pathname = "/account/purchase-options/" + item.slug;
    target.search = new URLSearchParams({ option: item.entryId }).toString();
    if (shoppingOrigin) target.searchParams.set("browse", shoppingOrigin);
    target.hash = "";
  }
  for (const [key, value] of Object.entries(context)) if (value) target.searchParams.set(key, value);
  const href = target.pathname + target.search + target.hash;
  return ticketAlertDestination(href, query.fromUpdates, query.updateCategory);
}
