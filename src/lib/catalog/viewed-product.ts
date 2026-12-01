import { receiptShoppingOrigin, sharedDestination } from "@/lib/personal-demo/shared-view";
import { productBrowseReturnPath } from "./product-return";

const storageKey = "zero-loss-viewed-product-v1";
export const SHOPPING_REMINDER_EVENT = "zero-loss-shopping-reminder-changed";
export type ViewedProduct = { slug: string; browseReturn?: string; savedAt: number };

/** Keep the open homepage Crew pick in this tab's Back entry, including when following a friend. */
export function rememberHomeCrewPick(product: URL) {
  if (location.pathname !== "/" || product.origin !== location.origin || !product.pathname.startsWith("/items/")) return;
  const origin = productBrowseReturnPath(product.searchParams.get("from"));
  if (!origin?.startsWith("/?crew-person=")) return;
  const source = new URL(origin, location.origin);
  const slug = source.searchParams.get("crew-prize");
  if (product.pathname !== "/items/" + slug) return;
  const links = document.querySelectorAll<HTMLAnchorElement>("a[data-crew-home-prize]");
  for (const link of links) {
    if (link.dataset.crewHomePrize !== slug) continue;
    const local = productBrowseReturnPath(new URL(link.href).searchParams.get("from"));
    if (local && sharedDestination(local) === sharedDestination(origin)) {
      history.replaceState(history.state, "", local);
      return;
    }
  }
}

function valid(value: unknown): value is ViewedProduct {
  if (!value || typeof value !== "object") return false;
  const hint = value as Partial<ViewedProduct>;
  return typeof hint.slug === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(hint.slug)
    && (hint.browseReturn === undefined || productBrowseReturnPath(hint.browseReturn) !== null)
    && typeof hint.savedAt === "number" && Number.isFinite(hint.savedAt)
    && hint.savedAt <= Date.now() && Date.now() - hint.savedAt < 24 * 60 * 60 * 1000;
}

/** A tab-local navigation hint only; never an entry, payment, or account record. */
export function rememberViewedProduct(slug: string, browseReturn?: string): void {
  if (typeof window === "undefined") return;
  const hint: ViewedProduct = { slug, savedAt: Date.now() };
  const browse = productBrowseReturnPath(browseReturn);
  if (browse) hint.browseReturn = browse;
  if (!valid(hint)) return;
  try {
    window.sessionStorage.setItem(storageKey, JSON.stringify(hint));
    window.dispatchEvent(new Event(SHOPPING_REMINDER_EVENT));
  } catch { /* Browsing still works when storage is unavailable. */ }
}

export function readViewedProduct(): ViewedProduct | null {
  if (typeof window === "undefined") return null;
  try {
    const stored = window.sessionStorage.getItem(storageKey);
    const hint: unknown = stored ? JSON.parse(stored) : null;
    if (valid(hint)) return hint;
    if (stored) window.sessionStorage.removeItem(storageKey);
  } catch { /* Optional navigation hint. */ }
  return null;
}

// This navigation hint survives the separate unfinished-entry reminder being cleared.
const resultOriginKey = "zl-result-shopping-origin";
export function rememberResultOrigin(slug: string, origin?: string | null) {
  try {
    const browseReturn = productBrowseReturnPath(origin);
    if (browseReturn && /^(?:\/\?|\/#|\/browse(?:[?#]|$)|\/rewards\/|\/account\/favorites(?:[?#]|$))/.test(browseReturn))
      sessionStorage.setItem(resultOriginKey, JSON.stringify({ slug, browseReturn, savedAt: Date.now() }));
    else sessionStorage.removeItem(resultOriginKey);
  } catch { /* Navigation still works without tab storage. */ }
}
export function resultShoppingHref(slug: string) {
  try {
    const hint: unknown = JSON.parse(sessionStorage.getItem(resultOriginKey) ?? "null");
    if (valid(hint) && hint.slug === slug && hint.browseReturn) return hint.browseReturn;
  } catch {}
  return "/";
}

export function entryResultWithShoppingOrigin(href: string, browseReturn?: string | null) {
  const origin = receiptShoppingOrigin(browseReturn);
  if (!origin || origin === "/") return href;
  if (href.startsWith("/account/wallet?reward=")) return href + "&rewardBrowse=" + encodeURIComponent(origin);
  if (!href.startsWith("/account/entries?")) return href;
  const query = new URLSearchParams(href.slice("/account/entries?".length));
  const entry = query.get("entry");
  if (!entry || !/^ent_[a-f0-9]{32}$/.test(entry)) return href;
  const slug = query.get("item");
  if (query.get("filter") === "completion" && slug && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    return `/account/purchase-options/${slug}?${new URLSearchParams({ option: entry, browse: origin })}`;
  }
  if (query.get("filter") !== "active") return href;
  // The saved ticket checks ownership and resolves a later outcome when it opens.
  return `/account/entries/${entry}?${new URLSearchParams({ filter: "active", browse: origin })}`;
}

export function clearViewedProduct(slug?: string): void {
  if (typeof window === "undefined") return;
  try {
    if (!slug || readViewedProduct()?.slug === slug) window.sessionStorage.removeItem(storageKey);
  } catch { /* Optional navigation hint. */ }
}
