import { fulfillmentFilter } from "../account/fulfillment";
import { notificationFilter, validNotice } from "../account/notification-return";
import { shareUuid } from "../sharing/saved-shares";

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
