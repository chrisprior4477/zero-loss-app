import { receiptShoppingOrigin } from "@/lib/personal-demo/shared-view";
import { isEntryQuantity, parseEntryQuantity } from "@/lib/entries/quantity";
import { maxNestedBrowseReturnLength, productBrowseReturnPath } from "@/lib/catalog/product-return";
import { depositRequestKeyPattern } from "@/lib/payments/provider";
import { purchaseChoicePattern } from "./purchase-selection-handoff";
import { shareUuid } from "@/lib/sharing/saved-shares";
import { entryReviewContext, type EntryReviewContext } from "@/lib/entries/review-context";
import { notificationFilter, validNotice } from "@/lib/account/notification-return";
import { isTicketAlertCategory } from "@/lib/account/header-notifications";
export { entryReviewContext };

const productSlugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const entryPattern = /^ent_[a-f0-9]{32}$/;
const transactionPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const purchaseDepositKeyPattern = /^purchase_fund_[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

export type FundingContinuation = { title: string; shoppingHref?: string; rewardSource?: "winner" | "purchase" | null; entryDepositReturn?: string; href: string; label?: "Back to purchase option" | "Back to entry review" | "Open gift card"; entryQuantity?: number; shortfallCents?: number; depositCents?: number; invalidQuantity?: boolean; selectionUnavailable?: boolean };

/** Only an exact option selector is accepted; the purchase page rechecks ownership. */
export function purchaseOptionReturnPath(value: unknown): string | null {
  if (typeof value !== "string" || !value.startsWith("/account/purchase-options/") || /[\\\s]/.test(value)) return null;
  const url = new URL(value, "https://zeroloss.local");
  if (url.pathname !== value.split(/[?#]/, 1)[0]) return null;
  const context = Object.fromEntries(url.searchParams);
  if (url.searchParams.has("browse")) {
    if (url.searchParams.getAll("browse").length !== 1 || receiptShoppingOrigin(context.browse) !== context.browse) return null;
    url.searchParams.delete("browse");
  }
  if (url.searchParams.has("fromUpdates") || url.searchParams.has("updateCategory")) {
    if (url.searchParams.getAll("fromUpdates").length !== 1 || context.fromUpdates !== "1" ||
      url.searchParams.getAll("updateCategory").length !== 1 || !isTicketAlertCategory(context.updateCategory)) return null;
    url.searchParams.delete("fromUpdates");
    url.searchParams.delete("updateCategory");
  }
  const validated = entryReviewContext(context);
  for (const key of ["transaction", "walletView", "fromOrders", "orderFilter", "alerts", "notice"] as const) {
    if (url.searchParams.has(key) && (url.searchParams.getAll(key).length !== 1 || validated[key] !== context[key])) return null;
    url.searchParams.delete(key);
  }
  if (url.searchParams.has("activityEntry") && (url.searchParams.getAll("activityEntry").length !== 1 || !entryPattern.test(context.activityEntry))) return null;
  if (url.searchParams.has("activityFilter") && (url.searchParams.getAll("activityFilter").length !== 1 || !context.activityEntry || context.activityFilter !== "completion")) return null;
  url.searchParams.delete("activityEntry");
  url.searchParams.delete("activityFilter");
  if (url.searchParams.has("choice") && !purchaseChoicePattern.test(context.choice)) return null;
  return !url.hash && /^\/account\/purchase-options\/[a-z0-9]+(?:-[a-z0-9]+)*\?option=ent_[a-f0-9]{32}(?:&resume=wallet)?(?:&choice=[0-9a-f.-]+)?$/.test(url.pathname + url.search) ? value : null;
}

export function purchaseOptionHref(slug: string, entryId: string, choice?: unknown): string | null {
  return purchaseOptionReturnPath(`/account/purchase-options/${slug}?option=${entryId}&resume=wallet${typeof choice === "string" && purchaseChoicePattern.test(choice) ? `&choice=${choice}` : ""}`);
}

type TicketReviewOrigin = EntryReviewContext & { browse?: unknown };
export function ticketReviewContext(context?: TicketReviewOrigin) {
  const browse = receiptShoppingOrigin(context?.browse);
  return { ...entryReviewContext(context), ...(browse && browse !== "/" ? { browse } : {}) };
}

export function entryReviewHref(entryId: string, quantity = 1, filter?: unknown, context?: TicketReviewOrigin): string {
  if (!entryPattern.test(entryId)) return "/account/entries";
  const params = new URLSearchParams({ quantity: String(isEntryQuantity(quantity) ? quantity : 1), review: "entry", ...(filter === "active" ? { filter: "active" } : {}), ...ticketReviewContext(context) });
  return `/account/entries/${entryId}?${params}#additional-entry-checkout`;
}

/** An existing entry review is distinct from a purchase-option return. */
export function entryReviewFundingHref(slug: string, entryId: string | undefined, quantity: number, filter?: unknown, context?: TicketReviewOrigin): string {
  if (!entryId || !entryPattern.test(entryId) || !productSlugPattern.test(slug)) return fundingHref(slug, undefined, quantity);
  const params = new URLSearchParams({ view: "history", from: slug, entry: entryId, quantity: String(isEntryQuantity(quantity) ? quantity : 1), review: "entry" });
  if (filter === "active") params.set("filter", "active");
  const origin = ticketReviewContext(context);
  if (origin.browse) params.set("browse", origin.browse);
  if (origin.transaction) params.set("entryTransaction", origin.transaction);
  if (origin.walletView) params.set("entryWalletView", origin.walletView);
  if (origin.fromOrders && origin.orderFilter) { params.set("entryFromOrders", origin.fromOrders); params.set("entryOrderFilter", origin.orderFilter); }
  if (origin.notice) { params.set("alerts", origin.alerts ?? "all"); params.set("notice", origin.notice); }
  return `/account/wallet?${params}#add-funds`;
}

/** Compute from the current server price and balance; never accept a URL amount. */
export function entryFundingAmounts(priceCents: number | null, quantity: number, balanceCents: number | null): { shortfallCents: number; depositCents: number } | undefined {
  if (!isEntryQuantity(quantity) || priceCents === null || balanceCents === null || !Number.isSafeInteger(priceCents) || priceCents <= 0 || !Number.isSafeInteger(balanceCents) || balanceCents < 0) return;
  const total = priceCents * quantity;
  if (!Number.isSafeInteger(total)) return;
  const shortfallCents = Math.max(0, total - balanceCents);
  const depositCents = Math.ceil(shortfallCents / 100) * 100;
  return Number.isSafeInteger(depositCents) ? { shortfallCents, depositCents } : undefined;
}

/** Carry catalog identifiers and an allowlisted marketplace address, never an arbitrary redirect. */
export function fundingHref(productSlug?: string, entryId?: string, quantity?: number, browseReturn?: unknown, choice?: unknown, share?: unknown, alertCategory?: unknown): string {
  const params = new URLSearchParams({ view: "history" });
  if (productSlug && productSlugPattern.test(productSlug)) params.set("from", productSlug);
  if (params.has("from") && entryId && entryPattern.test(entryId)) params.set("entry", entryId);
  else if (params.has("from") && isEntryQuantity(quantity) && quantity > 1) params.set("quantity", String(quantity));
  const optionDraft = typeof choice === "string" && purchaseChoicePattern.test(choice);
  const browse = params.has("entry") ? optionDraft && receiptShoppingOrigin(browseReturn) : productBrowseReturnPath(browseReturn);
  if (params.has("from") && browse) params.set("browse", browse);
  if (params.has("from") && !params.has("entry") && typeof share === "string" && shareUuid.test(share)) params.set("share", share);
  if (params.has("entry") && optionDraft) params.set("choice", choice);
  if (params.has("entry") && isTicketAlertCategory(alertCategory)) params.set("updateCategory", alertCategory);
  // Fragments never reach the server. Mark generic funding links explicitly so
  // sign-in can distinguish Add funds from an ordinary Wallet History visit.
  if (!params.has("from")) params.set("panel", "funding");
  return `/account/wallet?${params}#add-funds`;
}

/** The key selects an owner-authorized receipt; it never supplies a payment amount. */
export function purchaseDepositRecoveryHref(slug: string, entryId: string | undefined, choice: unknown, requestKey: string, browseReturn?: string | null): string {
  const href = fundingHref(slug, entryId, undefined, browseReturn, choice);
  if (!depositRequestKeyPattern.test(requestKey)) return href;
  return href.replace("#add-funds", `&deposit=${requestKey}#purchase-deposit`);
}

/** Preserve the visitor's week and public shopping page independently of any checkout. */
export function withDepositContext(href: string, week?: string | null, shoppingHref?: string): string {
  const validWeek = week && /^\d{4}-\d{2}-\d{2}$/.test(week) && new Date(week + "T00:00:00Z").getUTCDay() === 1;
  const browse = shoppingHref && shoppingHref !== "/" ? receiptShoppingOrigin(shoppingHref) : null;
  if (!validWeek && !browse) return href;
  const url = new URL(href, "https://navigation.invalid");
  if (validWeek) url.searchParams.set("depositWeek", week);
  if (browse && browse !== "/") url.searchParams.set("browse", browse);
  return url.pathname + url.search + url.hash;
}

export function depositRecoveryHref(requestKey: string, fromDeposits = false, fromLedger = false, checkoutReturn?: unknown, entryReturn?: unknown): string {
  const entryFunding = entryFundingReturnPath(entryReturn);
  if (entryFunding && depositRequestKeyPattern.test(requestKey)) return entryFunding.replace("#add-funds", `&deposit=${encodeURIComponent(requestKey)}#purchase-deposit`);
  const checkout = purchaseOptionReturnPath(checkoutReturn);
  if (checkout && depositRequestKeyPattern.test(requestKey)) {
    const url = new URL(checkout, "https://navigation.invalid");
    return purchaseDepositRecoveryHref(url.pathname.split("/").at(-1)!, url.searchParams.get("option") ?? undefined, url.searchParams.get("choice"), requestKey, url.searchParams.get("browse"));
  }
  return `/account/wallet?view=history&deposit=${encodeURIComponent(requestKey)}${fromDeposits ? "&panel=deposits" : ""}${fromLedger ? "&walletView=1" : ""}#purchase-deposit`;
}

export function entryFundingReturnPath(value: unknown): string | null {
  const path = fundingReturnPath(value);
  return path && new URL(path, "https://navigation.invalid").searchParams.get("review") === "entry" ? path : null;
}

/** Exact allowlist for the funding destination used after sign-in. */
export function fundingReturnPath(value: unknown): string | null {
  if (typeof value !== "string" || value.length > maxNestedBrowseReturnLength || /[\\\s\u0000-\u001f]/.test(value)) return null;
  if (/^\/account\/wallet\?view=history&from=[a-z0-9]+(?:-[a-z0-9]+)*&entry=ent_[a-f0-9]{32}&quantity=[1-9]\d*&review=entry(?:&filter=active)?(?:&browse=[^&#]+)?(?:&entryTransaction=[^&#]+(?:&entryWalletView=1)?(?:&entryFromOrders=1&entryOrderFilter=(?:all|processing|fulfilled|exceptions|payment))?)?(?:&alerts=[^&#]+&notice=[^&#]+)?#add-funds$/.test(value)) {
    const params = new URL(value, "https://navigation.invalid").searchParams;
    if (params.has("browse") && receiptShoppingOrigin(params.get("browse")) !== params.get("browse")) return null;
    if (params.has("entryTransaction") && !transactionPattern.test(params.get("entryTransaction")!)) return null;
    if (params.has("notice") && (!validNotice(params.get("notice")) || params.get("alerts") !== notificationFilter(params.get("alerts")))) return null;
    return parseEntryQuantity(params.get("quantity")) !== null ? value : null;
  }
  let candidate = value;
  if (value.startsWith("/account/wallet?") && value.includes("browse=") && value.includes("choice=")) {
    const draft = new URL(value, "https://navigation.invalid");
    const browse = draft.searchParams.get("browse");
    if (!draft.searchParams.has("entry") || draft.searchParams.getAll("browse").length !== 1 || !browse || receiptShoppingOrigin(browse) !== browse) return null;
    draft.searchParams.delete("browse");
    candidate = draft.pathname + draft.search + draft.hash;
  }
  if (!/^\/account\/wallet\?view=history(?:&panel=funding|&from=[a-z0-9]+(?:-[a-z0-9]+)*(?:&entry=ent_[a-f0-9]{32}|&quantity=[1-9]\d*)?(?:&browse=[^&#]+)?(?:&share=[^&#]+)?(?:&choice=[0-9a-f.-]+)?(?:&entryTransaction=[^&#]+(?:&entryWalletView=1)?(?:&entryFromOrders=1&entryOrderFilter=(?:all|processing|fulfilled|exceptions|payment))?)?(?:&alerts=[^&#]+&notice=[^&#]+)?(?:&updateCategory=(?:entries|wins|options))?)?#add-funds$/.test(candidate)) return null;
  const params = new URL(candidate, "https://navigation.invalid").searchParams;
  if (params.has("entryTransaction") && !transactionPattern.test(params.get("entryTransaction")!)) return null;
  if (params.has("notice") && (!validNotice(params.get("notice")) || params.get("alerts") !== notificationFilter(params.get("alerts")))) return null;
  if (params.has("browse") && (params.has("entry") || !productBrowseReturnPath(params.get("browse")))) return null;
  if (params.has("share") && (params.has("entry") || !shareUuid.test(params.get("share")!))) return null;
  if (params.has("choice") && (!params.has("entry") || !purchaseChoicePattern.test(params.get("choice")!))) return null;
  if (params.has("updateCategory") && !params.has("entry")) return null;
  const selected = params.get("quantity");
  return selected === null || parseEntryQuantity(selected) !== null ? value : null;
}
