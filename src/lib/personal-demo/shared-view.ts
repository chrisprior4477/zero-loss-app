import { depositRequestKeyPattern, isFundingAmount } from "../payments/provider";
import { productBrowseReturnPath } from "../catalog/product-return";
import { homeCrewReturnHash } from "../crew/view-return";
import { homeShoppingReturnHash } from "../home/shopping-rail-return";
import { shareUuid } from "../sharing/saved-shares";
import { readLedgerView } from "./ledger-view";
import { bundleViewPattern } from "./bundle-view";
import { getPopularRewardBrand } from "../catalog/popular-rewards";
import { giftCardPartnerGroups } from "../catalog/gift-card-partners";
import { groceryThemes } from "../catalog/grocery-themes";
import { validPurchaseDetail } from "./purchase-view";
import { catalogSearchTooLong, invalidCatalogSearch } from "../catalog/search-text";
import { validRetailerView } from "./retailer-view";
import { readCategoryView } from "./category-view";
import { parseEntryQuantity } from "../entries/quantity";
import { policyHref } from "../auth/registration-policy";

// Only visitor-facing shopping destinations can follow someone to another screen.
// In particular, a return URL, invite token or value from an account form must
// never become part of the shared view.
const pages =
  /^\/(?:|browse|rewards\/[a-z0-9-]+|items\/[a-z0-9-]+|faq|about|how-it-works|account(?:\/(?:entries(?:\/ent_[a-f0-9]+)?|favorites|orders|declined-offers|purchase-options\/[a-z0-9-]+|wallet|notifications))?)$/;
const option = /^[a-zA-Z0-9_.,-]{1,90}$/;
const directoryRetailers = new Set(giftCardPartnerGroups.flatMap(group => group.brands));
const keys = new Set([
  "ending-prize",
  "filter",
  "view",
  "panel",
  "tab",
  "sort",
  "category",
  "collection",
  "partnerCategory",
  "ticketsLeft",
  "groceryIdea",
  "batch",
  "retailer",
  "brand",
  "min",
  "max",
  "type",
  "available",
  "quantity",
  "reward",
  "rewardId",
  "rewards",
  "option",
  "optionId",
  "entry",
  "entries",
  "order",
  "transaction",
  "group",
  "page",
  "status",
  "prize",
  "from",
  "orderFilter",
  "fromOrders",
  "via",
  "tile",
  "rewardHistory",
  "review",
  "walletView",
  "landing",
  "alerts",
  "notice",
  "receipt",
  "checkout",
  "choice",
  "deposit",
  "depositRow",
  "maxValue",
  "minValue",
  "value",
  "kind",
  "onlyAvailable",
]);
const origin = "https://demo.invalid";

function sharedShoppingReturn(value: string) {
  // Keep the receipt's canonical parameter order. The product page validates
  // the transaction and its matching anchor together when rebuilding Back.
  if (value.startsWith("/account/wallet?") || value.startsWith("/account/entries/")) return productBrowseReturnPath(value);
  if (value.split("?")[0] === "/account/favorites") {
    const favorite = productBrowseReturnPath(value);
    if (!favorite) return null;
    const params = new URL(favorite, origin).searchParams;
    if (!params.has("item") && !params.has("share")) return null;
    return sharedDestination(favorite);
  }
  return isPublicShoppingOrigin(value) ? sharedDestination(value) : null;
}

export function mobileWeeklyReceiptPath(key: string, week?: string | null, walletHref = "/account/wallet") {
  const source = new URL(walletHref, origin);
  const url = walletDepositSelection(source.pathname === "/account/wallet" ? source.href : "/account/wallet", "deposits", key);
  if (week && /^\d{4}-\d{2}-\d{2}$/.test(week)) url.searchParams.set("depositWeek", week);
  else url.searchParams.delete("depositWeek");
  return url.pathname + url.search + url.hash;
}

/** Choosing a receipt or week leaves the previously selected credit, while
 * preserving the checkout or shopping journey that brought the visitor here. */
export function walletDepositSelection(href: string, section: "weekly" | "deposits", receipt?: string) {
  const url = new URL(href, origin);
  for (const key of ["transaction", "deposit", "depositList", "depositRow", "depositAction", "weeklyDeposit"]) url.searchParams.delete(key);
  url.searchParams.set("view", "history");
  if (section === "deposits") url.searchParams.set("panel", "deposits");
  else if (url.searchParams.get("panel") === "deposits") url.searchParams.delete("panel");
  if (receipt) url.searchParams.set(section === "weekly" ? "weeklyDeposit" : "depositRow", receipt);
  url.hash = section === "weekly" ? "weekly-deposit-heading" : "payment-deposits";
  return url;
}

/** Detach the public product from the wallet that the visitor just left. */
export function detachedProductPath(href: string) {
  const url = new URL(href, origin);
  const clean = new URL(url.pathname, origin);
  const from = url.searchParams.get("from");
  if (from && isPublicShoppingOrigin(from) && productBrowseReturnPath(from)) clean.searchParams.set("from", from);
  const quantity = parseEntryQuantity(url.searchParams.get("quantity"));
  if (quantity !== null) clean.searchParams.set("quantity", String(quantity));
  if (/^#(?:product-[a-z-]+|enter-entry|entry-(?:checkout|action|quantity))$/.test(url.hash)) clean.hash = url.hash;
  return clean.pathname + clean.search + clean.hash;
}

/** A new wallet can keep reading public instructions, including its own fresh print form. */
export function detachedInstructionsPath(href: string) {
  const address = new URL(href, origin);
  const from = address.searchParams.get("from");
  if (from === "signup" && !address.searchParams.has("offering")) {
    const sheet = address.searchParams.get("origin") === "terms" ? "/free-entry?origin=terms" : "/free-entry";
    return policyHref(sheet + "#free-entry-intro", true);
  }
  if (from && !isPublicShoppingOrigin(from)) address.searchParams.delete("from");
  address.hash = "#free-entry-intro";
  return sharedDestination("/free-entry" + address.search + address.hash) ?? "/free-entry#free-entry-intro";
}

export function sharedDestination(input: string): string | null {
  if (input.length > 4096 || !input.startsWith("/") || /[\\\u0000-\u001f]/.test(input)) return null;
  let url: URL;
  try {
    url = new URL(input, origin);
  } catch {
    return null;
  }
  if (url.origin !== origin) return null;
  if (url.pathname === "/") url.hash = homeShoppingReturnHash(homeCrewReturnHash(url.hash));
  if (url.pathname === "/legal" || url.pathname === "/terms") {
    if (url.searchParams.get("from") === "signup") return null;
    const anchor = url.pathname === "/legal" ? "#free-entry-legal-link" : "#free-entry";
    return url.pathname + (url.hash === anchor ? anchor : "");
  }
  if (url.pathname === "/" && ["#social-activity-title", "#marketplace-activity", "#find-your-crew-heading"].includes(url.hash)) {
    url.searchParams.delete("crew-search");
    const home = productBrowseReturnPath(url.pathname + url.search + url.hash);
    if (home && home.length <= 600) return home;
  }
  if (url.pathname === "/free-entry") {
    if (url.searchParams.get("from") === "signup") return null;
    // Only the public instruction sheet follows. The print preview, form
    // fields, account reference and invitation parameters stay on this device.
    if (url.hash === "#print-entry-insert") return null;
    const sheet = new URL("/free-entry", origin);
    const offering = url.searchParams.get("offering");
    const hasOffering = offering && offering.length <= 150 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(offering);
    if (hasOffering) sheet.searchParams.set("offering", offering);
    const source = url.searchParams.get("origin");
    if (!offering && (source === "faq" || source === "terms")) sheet.searchParams.set("origin", source);
    const quantity = parseEntryQuantity(url.searchParams.get("quantity"));
    if (quantity !== null) sheet.searchParams.set("quantity", String(quantity));
    else if (hasOffering && url.searchParams.has("quantity")) sheet.searchParams.set("quantity", "invalid");
    if (hasOffering && url.searchParams.get("recheck") === "1") sheet.searchParams.set("recheck", "1");
    const from = url.searchParams.get("from");
    const browse = from && sharedShoppingReturn(from);
    if (browse) sheet.searchParams.set("from", browse);
    if (url.hash === "#free-entry-intro") sheet.hash = url.hash;
    if ((sheet.pathname + sheet.search + sheet.hash).length > 600) sheet.searchParams.delete("from");
    return sheet.pathname + sheet.search + sheet.hash;
  }
  if (!pages.test(url.pathname)) return null;
  const result = new URL(url.pathname, origin);
  const wallet = url.pathname === "/account/wallet";
  // This editor needs the funding draft from the tab that opened it.
  if (wallet && url.hash === "#funding-card-editor") return null;
  const entryFunding = wallet && url.searchParams.get("review") === "entry" &&
    /^ent_[a-f0-9]{32}$/.test(url.searchParams.get("entry") ?? "") && shareUuid.test(url.searchParams.get("entryTransaction") ?? "");
  for (const [key, value] of url.searchParams) {
    if (key === "rewardBrowse" && url.pathname === "/account/orders" &&
        (shareUuid.test(url.searchParams.get("rewardId") ?? "") || /^[a-zA-Z0-9_-]{1,80}$/.test(url.searchParams.get("order") ?? ""))) {
      const shopping = receiptShoppingOrigin(value);
      if (shopping) result.searchParams.set(key, shopping);
    }
    if (entryFunding && (key === "entryTransaction" || key === "entryWalletView" && value === "1" ||
        key === "entryFromOrders" && value === "1" || key === "entryOrderFilter" && url.searchParams.get("entryFromOrders") === "1" &&
        /^(all|processing|fulfilled|exceptions|payment)$/.test(value))) result.searchParams.set(key, value);
    if (wallet && key === "depositList" && (value === "1" || value === "receipt") && shareUuid.test(url.searchParams.get("transaction") ?? ""))
      result.searchParams.set(key, value);
    if (wallet && key === "depositAction" && value === "receipt" && depositRequestKeyPattern.test(url.searchParams.get("depositRow") ?? ""))
      result.searchParams.set(key, value);
    if (url.pathname === "/account/orders" && key === "details" && value === "1" &&
        (shareUuid.test(url.searchParams.get("rewardId") ?? "") || /^[a-zA-Z0-9_-]{1,90}$/.test(url.searchParams.get("order") ?? "")))
      result.searchParams.set(key, value);
    if (key === "browse" && (url.pathname === "/account/entries" && hasViewedCheckout(url.searchParams) ||
        /^\/account\/entries\/ent_[a-f0-9]{32}$/.test(url.pathname) || url.pathname.startsWith("/account/purchase-options/") ||
        url.pathname === "/account/declined-offers" && (shareUuid.test(url.searchParams.get("offer") ?? "") || /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(url.searchParams.get("prize") ?? "")))) {
      const browse = receiptShoppingOrigin(value);
      if (browse && browse !== "/") result.searchParams.set(key, browse);
    }
    if ((key === "from" && url.pathname.startsWith("/items/") ||
         (key === "browse" || key === "rewardBrowse") && wallet)) {
      const browse = sharedShoppingReturn(value);
      if (browse) result.searchParams.set(key, browse);
    }
    if (key === "focusReward" && url.pathname === "/account/orders" && shareUuid.test(value))
      result.searchParams.set(key, value);
    if (wallet && key === "depositWeek" && url.searchParams.get("view") === "history" && /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(value + "T00:00:00Z").getUTCDay() === 1)
      result.searchParams.set(key, value);
    if (key === "weeklyDeposit" && url.pathname === "/account/wallet" && depositRequestKeyPattern.test(value))
      result.searchParams.set(key, value);
    if (key === "offer" && url.pathname === "/account/declined-offers" && shareUuid.test(value))
      result.searchParams.set(key, value);
    if (key === "rewardPrize" && url.pathname === "/account/declined-offers" && url.searchParams.get("from") === "expired-rewards" &&
        value.length <= 150 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)) result.searchParams.set(key, value);
    if (wallet && (url.searchParams.get("rewards") === "expired" || url.searchParams.get("rewardHistory") === "1") && (key === "expiredEntry" || key === "expiredFocus") &&
        /^ent_[a-f0-9]{32}$/.test(value)) result.searchParams.set(key, value);
    if (key === "card" && url.pathname === "/account/wallet" && shareUuid.test(value))
      result.searchParams.set(key, value);
    if (key === "share" && url.pathname === "/account/favorites" && url.searchParams.get("tab") === "shared" && shareUuid.test(value))
      result.searchParams.set(key, value);
    if (url.pathname === "/" && url.hash === "#popular-rewards" && key === "reward-brand" && getPopularRewardBrand(value))
      result.searchParams.set(key, value);
    if (url.pathname === "/" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) &&
        ((key === "recent-winner" && url.hash === "#recent-winners") ||
         (key === "choice-prize" && url.hash === "#dollar-choice-title") ||
         (key === "marketplace-prize" && url.hash === "#marketplace-mosaic-title") ||
         (key === "upgrade-prize" && url.hash === "#dollar-choice-light-title")))
      result.searchParams.set(key, value);
    if ((url.pathname.startsWith("/account/purchase-options/") || url.pathname === "/account/wallet") &&
        (key === "activityEntry" && /^ent_[a-f0-9]{32}$/.test(value) ||
         key === "activityFilter" && value === "completion" && /^ent_[a-f0-9]{32}$/.test(url.searchParams.get("activityEntry") ?? "")))
      result.searchParams.set(key, value);
    if (url.pathname === "/account/entries" && key === "viewed" && /^ent_[a-f0-9]{32}$/.test(value))
      result.searchParams.set(key, value);
    if (url.pathname === "/account/entries" && key === "viewedReward" && shareUuid.test(value))
      result.searchParams.set(key, value);
    if (url.pathname === "/account/favorites" && ((key === "item" && /^[a-z0-9-]{1,120}$/.test(value)) || (key === "watch" && value === "1")))
      result.searchParams.set(key, value);
    if ((key === "fromUpdates" && value === "1") || (key === "updateCategory" && /^(wins|options|entries|support|shared|saved)$/.test(value)))
      result.searchParams.set(key, value);
    if (key === "q" && url.pathname === "/browse" && value.trim() && !invalidCatalogSearch(value) &&
        !catalogSearchTooLong(value) && !/[\u0000-\u001f\u007f]/.test(value))
      result.searchParams.set(key, value);
    if (keys.has(key) && option.test(value)) result.searchParams.set(key, value);
    if (key === "retailer" && url.pathname === "/browse" && directoryRetailers.has(value))
      result.searchParams.set(key, value);
    if (
      ["retailer", "subcategory"].includes(key) &&
      url.pathname === "/browse" &&
      /^[\p{L}\p{N} .’'"“”″$&-]{1,80}$/u.test(value)
    )
      result.searchParams.set(key, value);
  }
  result.searchParams.sort();
  if (/^#[a-z][a-z0-9_-]{0,90}$/.test(url.hash)) result.hash = url.hash;
  if (url.pathname.startsWith("/account/purchase-options/") && /^(?:#purchase-option-rail){2,}$/.test(url.hash)) result.hash = "#purchase-option-rail";
  if (wallet && result.searchParams.has("deposit") && /^(?:#purchase-deposit){2,}$/.test(url.hash)) result.hash = "#purchase-deposit";
  // The editor is private. Friends stay at the list the visitor opened it from.
  if (wallet && /^#wallet-edit-card\/demo_card_[0-9]{4}$/.test(url.hash)) result.hash = "#payment-methods";
  if (url.pathname === "/browse" && /^#category-preview~(top|bottom)~[a-z0-9-]{0,50}~[a-z0-9-]{1,110}$/.test(url.hash))
    result.hash = url.hash;
  if ((result.pathname + result.search + result.hash).length > 600 &&
      isPublicShoppingOrigin(result.searchParams.get("from") ?? "")) result.searchParams.delete("from");
  if ((result.pathname + result.search + result.hash).length > 600) {
    result.searchParams.delete("browse");
    result.searchParams.delete("rewardBrowse");
  }
  const path = result.pathname + result.search + result.hash;
  return path.length <= 600 ? path : null;
}

export function hasViewedCheckout(query: URLSearchParams) {
  return query.get("filter") === "completed" && /^ent_[a-f0-9]{32}$/.test(query.get("viewed") ?? "") &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(query.get("checkout") ?? "") && shareUuid.test(query.get("receipt") ?? "");
}

/** Only a public shopping page can travel with a receipt to another device. */
export function receiptShoppingOrigin(value: unknown): string | null {
  return typeof value === "string" && isPublicShoppingOrigin(value)
    ? productBrowseReturnPath(sharedDestination(value))
    : null;
}

export function isPublicShoppingOrigin(value: string) {
  return /^\/(?:browse(?:[?#]|$)|rewards\/[a-z0-9-]+(?:[?#]|$)|[?#]|$)/.test(value);
}

const surfaces = ["page", "menu", "categories", "retailers", "filters", "info", "updates", "cards"] as const;
export type Surface = (typeof surfaces)[number];
export type DemoView = {
  seq: number;
  detail?: string | null;
  productSelection?: string;
  source: string;
  surface: Surface;
  url: string;
  mark: string;
  x: number;
  y: number;
};
export type ViewMessage = Omit<DemoView, "seq"> & { code: string; baseSeq?: number };

// The stored view has one detail column. Keep the sheet name separate on the
// wire so an already-open client can still open and close the right sheet.
export function storeProductSheetSelection(message: ViewMessage) {
  const { productSelection, ...view } = message;
  return productSelection ? { ...view, detail: (view.detail ?? "product") + "|" + productSelection } : view;
}

export function restoreProductSheetSelection(view: DemoView | null | undefined) {
  if (view?.surface !== "info" || !view.detail?.includes("|")) return view;
  const [kind, selection, extra] = view.detail.split("|");
  if (extra !== undefined || !["product", "entry-details", "fulfillment"].includes(kind) ||
      !view.url.startsWith("/items/") || !validPageDetail(view.url, selection)) return view;
  return { ...view, detail: kind === "product" ? undefined : kind, productSelection: selection };
}

export function retryExplicitView(submitted: ViewMessage, queued: ViewMessage | null, currentUrl: string | null, startedAt: string | null, sequence: number): ViewMessage | null {
  if (currentUrl && currentUrl !== submitted.url && currentUrl !== startedAt) return null;
  if (queued && (queued.url !== submitted.url || queued.surface !== submitted.surface)) return null;
  return { ...(queued ?? submitted), baseSeq: sequence };
}
export const SHARED_FUNDING_SHORTFALL = "zl-demo-funding-shortfall";
export const DEMO_FUNDING_CONTINUATION = "zl-demo-funding-continuation";
export const DEMO_REVIVE_CONTINUATION = "zl-demo-revive-continuation";
export const SHARED_ENTRY_SELECTION = "zl-demo-entry-selection";
export const FOLLOW_ENTRY_SELECTION = "zl-demo-follow-entry-selection";

export function entrySelectionMark(quantity: number, totalCents: number) {
  if (!Number.isSafeInteger(quantity) || quantity < 1 || !Number.isSafeInteger(totalCents) || totalCents < 1) return null;
  const count = quantity.toString(36);
  // Padding short messages keeps them distinct from hashed tap markers.
  const mark = "eq" + count.length.toString(36) + count + totalCents.toString(36).padStart(7, "0");
  return mark.length <= 20 ? mark : null;
}

export function readEntrySelectionMark(mark: string) {
  if (!/^eq[1-9a-z][0-9a-z]{8,17}$/.test(mark)) return null;
  const boundary = 3 + parseInt(mark[2], 36);
  const quantity = parseInt(mark.slice(3, boundary), 36);
  const totalCents = parseInt(mark.slice(boundary), 36);
  return entrySelectionMark(quantity, totalCents) === mark ? { quantity, totalCents } : null;
}
// Only the visible shopping controls belong in a filter draft. Typed search
// text is shared through the URL once the visitor submits it.
export const filterSnapshot = /^(all|25|50|75|100|custom):(all|pictured|gift-cards):(0|1):(featured|fewest-left|price-low|value-high):(\d{0,7}):(\d{0,7})$/;
export function validSharedFilter(value: string) {
  const [draft, category, extra] = value.split("~");
  return filterSnapshot.test(draft) && extra === undefined && (category === undefined || /^[a-z0-9-]{1,45}$/.test(category));
}

export type PostcardView = "postcard:address" | "postcard:artwork" | "postcard:note";
export function isPostcardView(detail: unknown): detail is PostcardView {
  return detail === "postcard:address" || detail === "postcard:artwork" || detail === "postcard:note";
}

function validPageDetail(url: string, detail: string) {
  const path = url.split(/[?#]/)[0];
  if (path === "/free-entry") return isPostcardView(detail);
  if (path === "/browse" && detail.startsWith("rail:grocery-")) {
    const params = new URL(url, "https://zeroloss.local").searchParams;
    return params.get("category") === "groceries" && !params.has("groceryIdea") && groceryThemes.some(theme =>
      detail === "rail:grocery-" + (theme.mood === "Easy favorites" ? "easy:" : "occasion:") + theme.id);
  }
  if (path.startsWith("/account/purchase-options/")) return validPurchaseDetail(detail.replace(/:info$/, ""));
  if (path === "/") return /^hero:[1-3]$/.test(detail) || bundleViewPattern.test(detail) || /^marketplace:[a-z0-9-]{1,120}$/.test(detail) ||
    /^rail:(categories|ending-soon|popular-rewards|dollar-choice|everyday-upgrade):[a-z0-9-]{1,120}$/.test(detail) ||
    /^social:(x|instagram|tiktok|facebook)$/.test(detail) || /^crew:(?:discovery:)?(closed|Maya|Daniel|Ari|Leo|Claire|Marcus|Mateo|Nora|Samir|Jules|Tessa|Andre|Sofia|Owen)$/.test(detail);
  if (path.startsWith("/items/")) {
    if (/^photo:\d{1,3}$/.test(detail)) return true;
    const [quantity, photo, extra] = detail.split("~");
    return readEntrySelectionMark(quantity) !== null && extra === undefined && (photo === undefined || /^photo:\d{1,3}$/.test(photo));
  }
  if (/^\/account\/entries\/ent_[a-f0-9]{32}$/.test(path)) {
    const parts = detail.split("~");
    if (/^next:[01]$/.test(parts.at(-1) ?? "")) parts.pop();
    const [list, quantity, ...extra] = parts;
    return /^tickets:[01]$/.test(list) && !extra.length && (quantity === undefined || readEntrySelectionMark(quantity) !== null);
  }
  if (path === "/account/wallet") {
    if (detail.startsWith("deposit-list:")) {
      const row = detail.slice("deposit-list:".length);
      return row === "closed" || depositRequestKeyPattern.test(row);
    }
    if (detail.startsWith("reward-history:")) {
      const card = detail.slice("reward-history:".length);
      return shareUuid.test(card) || /^ent_[a-f0-9]{32}$/.test(card);
    }
    return readLedgerView(detail) !== null || readFundingSelection(detail) !== null;
  }
  if (path === "/account/declined-offers") return /^declined:[01]:[a-z0-9-]{1,120}$/.test(detail);
  if (path === "/account/notifications") return readNotificationGroupsView(detail) !== null ||
    (/^group:[01]:/.test(detail) && validGroupNotice(detail.slice(8)));
  if (path === "/account/orders") return /^order(?:-page)?:[a-zA-Z0-9_-]{1,125}$/.test(detail);
  if (path === "/account/entries" && detail.startsWith("activity:")) {
    const key = detail.slice(9);
    return shareUuid.test(key) || /^ent_[a-f0-9]{32}$/.test(key) ||
      /^(active|completion|prize|completed):[a-z0-9-]{1,120}$/.test(key);
  }
  if (path === "/faq") return /^faq:(all|entries|wallet|rewards|account|support):(?:[01]{1,125}|[sa]:[A-Za-z0-9+/]{0,128}={0,2})$/.test(detail);
  return false;
}
export function validGroupNotice(id: string) {
  return /^active-ent_[a-f0-9]{32}$/.test(id) || (id.startsWith("wallet-") && shareUuid.test(id.slice(7)));
}
export function readNotificationGroupsView(detail: string) {
  if (!detail.startsWith("groups:") || detail.length > 1048576) return null;
  const [value, pages, extra] = detail.slice(7).split("~");
  if (extra !== undefined || (pages !== undefined && !/^[1-9]\d{0,5}$/.test(pages))) return null;
  const ids = value ? value.split(",") : [];
  return ids.every(validGroupNotice) ? { ids, pages: pages === undefined ? null : Number(pages) } : null;
}
export function readFundingSelection(detail: string) {
  if (detail === "funding:cleared") return "";
  if (!/^funding:[1-9]\d*00$/.test(detail)) return null;
  const cents = Number(detail.slice(8));
  return isFundingAmount(cents) ? cents : null;
}
export const SHARED_PURCHASE_RESULT = "zl-demo-purchase-result";
export const SHARED_SHOPPING_DESTINATION = "zl-demo-shopping-destination";

export function readViewMessage(value: string): ViewMessage | null {
  try {
    const { code, url, mark, x, y, source, surface, detail, baseSeq, productSelection } = JSON.parse(value);
    if (
      typeof code !== "string" ||
      !/^\d{4}$/.test(code) ||
      typeof url !== "string" ||
      sharedDestination(url) !== url ||
      typeof mark !== "string" ||
      !/^[a-z0-9]{0,20}$/.test(mark) ||
      typeof source !== "string" ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(source) ||
      (baseSeq !== undefined && (!Number.isSafeInteger(baseSeq) || baseSeq < 0)) ||
      (productSelection !== undefined && (typeof productSelection !== "string" || surface !== "info" ||
        !url.startsWith("/items/") || !validPageDetail(url, productSelection))) ||
      (detail != null && (typeof detail !== "string" ||
        !(surface === "page" && validPageDetail(url, detail)) &&
        !(surface === "info" && url.startsWith("/items/") && (detail === "entry-details" || detail === "fulfillment")) &&
        !(surface === "filters" && /^\/browse(?:[?#]|$)/.test(url) && validSharedFilter(detail)) &&
        !(surface === "retailers" && /^\/browse(?:[?#]|$)/.test(url) && validRetailerView(detail)) &&
        !(surface === "categories" && detail.startsWith("cats:") && /^\/browse(?:[?#]|$)/.test(url) && readCategoryView(detail)) &&
        !(!detail.startsWith("cats:") && /^[a-zA-Z0-9_:-]{1,150}$/.test(detail) && ["updates","categories"].includes(surface)))) ||
      !surfaces.includes(surface) ||
      ![x, y].every((n) => Number.isInteger(n) && n >= 0 && n <= 1000)
    )
      return null;
    return { code, url, mark, x, y, source, surface, ...(detail ? { detail } : {}), ...(productSelection ? { productSelection } : {}), ...(baseSeq !== undefined ? { baseSeq } : {}) };
  } catch {
    return null;
  }
}
