import { notificationFilter, validNotice } from "@/lib/account/notification-return";
import { fulfillmentFilter, type FulfillmentFilter } from "@/lib/account/fulfillment";
import { shareUuid } from "@/lib/sharing/saved-shares";

export type LedgerFilter = "all" | "funding" | "entries" | "purchases" | "refunds";

export const ledgerReturnKey = "zeroLossWalletLedgerReturn";
export const followLedgerLink = "zl-demo-leaving-transaction-list";

export function walletSupportReturnHref(transactionId: string, restoreView: boolean, depositList: boolean | "receipt" = false, ordersFilter?: FulfillmentFilter) {
  const id = encodeURIComponent(transactionId);
  const orders = ordersFilter ? `&panel=transactions&fromOrders=1&orderFilter=${ordersFilter}` : "";
  return `/account/wallet?view=history&transaction=${id}${restoreView ? "&walletView=1" : ""}${depositList ? "&depositList=" + (depositList === "receipt" ? "receipt" : "1") : ""}${orders}#transaction-${id}`;
}

type TransactionOrigin = { transaction?: unknown; walletView?: unknown; fromOrders?: unknown; orderFilter?: unknown; alerts?: unknown; notice?: unknown };

/** Preserve the list that led to a receipt and its corresponding wallet credit. */
export function withDepositLedgerOrigin(href: string, ledgerId: string, notificationReturnHref?: string, ordersFilter?: FulfillmentFilter) {
  if (!notificationReturnHref && !ordersFilter) return href;
  const destination = new URL(href, "https://navigation.invalid");
  if (notificationReturnHref) {
    const source = new URL(notificationReturnHref, destination.origin);
    const notice = source.searchParams.get("notice");
    if (notice === `wallet-${ledgerId}`) {
      destination.searchParams.set("alerts", notificationFilter(source.searchParams.get("filter")));
      destination.searchParams.set("notice", notice);
    }
  }
  if (ordersFilter) {
    destination.searchParams.set("fromOrders", "1");
    destination.searchParams.set("orderFilter", ordersFilter);
  }
  return destination.pathname + destination.search + destination.hash;
}

export function transactionOriginParams(origin: TransactionOrigin): Record<string, string> | null {
  if (typeof origin.transaction !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(origin.transaction)) return null;
  return {
    transaction: origin.transaction,
    ...(validNotice(origin.notice) ? { notice: origin.notice, alerts: notificationFilter(origin.alerts) } : {}),
    ...(origin.walletView === "1" ? { walletView: "1" } : {}),
    ...(origin.fromOrders === "1" ? { fromOrders: "1", orderFilter: fulfillmentFilter(origin.orderFilter) } : {}),
  };
}

export function transactionOriginHref(origin: TransactionOrigin): string | undefined {
  const params = transactionOriginParams(origin);
  if (!params) return undefined;
  const href = walletSupportReturnHref(params.transaction, params.walletView === "1", false, params.fromOrders ? fulfillmentFilter(params.orderFilter) : undefined);
  if (!params.notice) return href;
  const [path, hash] = href.split("#");
  return `${path}&${new URLSearchParams({ notice: params.notice, alerts: params.alerts })}#${hash}`;
}

function supportReturnKey(walletId: string, transactionId: string) {
  return `zero-loss-wallet-support:${walletId}:${transactionId}`;
}

export function rememberLedgerSupportReturn(saved: LedgerReturn, transactionId: string, ordersFilter?: FulfillmentFilter) {
  const href = new URL(walletSupportReturnHref(transactionId, true, false, ordersFilter), window.location.origin).href;
  const state = { [ledgerReturnKey]: { ...saved, href, selectedId: transactionId } };
  try { sessionStorage.setItem(supportReturnKey(saved.walletId, transactionId), JSON.stringify(state)); }
  catch { /* The exact transaction link still works. */ }
}

export function readLedgerSupportReturn(walletId: string, href: string, selectedId?: string) {
  const url = new URL(href);
  if (!selectedId || url.searchParams.get("walletView") !== "1") return null;
  // The notification origin affects the return link, not the saved ledger filters.
  if (validNotice(url.searchParams.get("notice"))) {
    url.searchParams.delete("notice");
    url.searchParams.delete("alerts");
  }
  try {
    const orders = url.searchParams.get("fromOrders") === "1" ? fulfillmentFilter(url.searchParams.get("orderFilter")) : undefined;
    const expected = new URL(walletSupportReturnHref(selectedId, true, false, orders), url.origin);
    const state = JSON.parse(sessionStorage.getItem(supportReturnKey(walletId, selectedId)) ?? "null");
    const saved = readLedgerReturn(state, walletId, expected.href, selectedId);
    // The shared route sorts query parameters. Restore against the actual
    // address so the scroll and focus checks also work on the following device.
    url.searchParams.sort();
    expected.searchParams.sort();
    return saved && url.href === expected.href ? { ...saved, href } : null;
  } catch { return null; }
}

export type LedgerReturn = {
  walletId: string;
  href: string;
  selectedId?: string;
  filter: LedgerFilter;
  query?: string;
  sharedMatches?: string[];
  draftQuery?: string;
  from: string;
  through: string;
  draftFrom?: string;
  draftThrough?: string;
  showArchived: boolean;
  offset: number;
  scrollY: number;
  rowId: string;
  rowTop: number;
  entryLink?: string;
  methodsLink?: number;
  expandedRows: string[];
  filterFocus?: boolean;
};

/** A per-history-entry bookmark, never account data or a global wallet preference. */
export function readLedgerReturn(state: unknown, walletId: string, href: string, selectedId?: string): LedgerReturn | null {
  if (!state || typeof state !== "object") return null;
  const saved = (state as Record<string, unknown>)[ledgerReturnKey] as Partial<LedgerReturn> | undefined;
  const date = (value: unknown) => typeof value === "string" && (value === "" || /^\d{4}-\d{2}-\d{2}$/.test(value));
  if (!saved || saved.walletId !== walletId || saved.href !== href || saved.selectedId !== selectedId
    || !["all", "funding", "entries", "purchases", "refunds"].includes(saved.filter ?? "")
    || (saved.query !== undefined && typeof saved.query !== "string")
    || (saved.sharedMatches !== undefined && (!Array.isArray(saved.sharedMatches) || !saved.sharedMatches.every(id => typeof id === "string" && shareUuid.test(id))))
    || (saved.draftQuery !== undefined && (typeof saved.draftQuery !== "string" || saved.draftQuery.length > 240))
    || !date(saved.from) || !date(saved.through)
    || (saved.draftFrom !== undefined && !date(saved.draftFrom)) || (saved.draftThrough !== undefined && !date(saved.draftThrough)) || typeof saved.showArchived !== "boolean"
    || !Number.isSafeInteger(saved.offset) || saved.offset! < 0
    || !Number.isFinite(saved.scrollY) || saved.scrollY! < 0
    || !Number.isFinite(saved.rowTop) || typeof saved.rowId !== "string"
    || (saved.methodsLink !== undefined && (!Number.isSafeInteger(saved.methodsLink) || saved.methodsLink < 0))
    || (saved.entryLink !== undefined && (typeof saved.entryLink !== "string" || !/^\/account\/(?:entries\/|purchase-options\/|wallet\?|declined-offers\?)/.test(saved.entryLink)))
    || !Array.isArray(saved.expandedRows) || !saved.expandedRows.every(id => typeof id === "string")) return null;
  return saved as LedgerReturn;
}
