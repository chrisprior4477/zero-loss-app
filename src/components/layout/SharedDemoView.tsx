"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FOLLOW_PURCHASE_CHOICE, PURCHASE_CHOICE_EDITED, READ_PURCHASE_CHOICE } from "@/lib/personal-demo/purchase-view";
import { useRouter } from "next/navigation";
import { replaceHistoryUrl } from "@/lib/navigation/replace-history-url";
import { blockingDemoModal, isOfflineSharedSearchEditor, usePersonalDemoWalletId } from "./PersonalDemoSession";
import { isDialogHistoryReturn, releaseDialogStepsForNavigation } from "@/components/account/useDialogBack";
import { rememberAccountHistoryReturn } from "@/components/account/AccountHistoryReturn";
import { isAccountRefreshHeld } from "@/lib/account/account-state-events";
import { NOTIFICATIONS_CHANGED_EVENT } from "@/lib/account/notification-events";
import {
  entrySelectionMark,
  isPostcardView,
  DEMO_FUNDING_CONTINUATION,
  DEMO_REVIVE_CONTINUATION,
  mobileWeeklyReceiptPath,
  walletDepositSelection,
  SHARED_FUNDING_SHORTFALL,
  SHARED_PURCHASE_RESULT,
  SHARED_SHOPPING_DESTINATION,
  readEntrySelectionMark,
  readFundingSelection,
  receiptShoppingOrigin,
  retryExplicitView,
  SHARED_ENTRY_SELECTION,
  FOLLOW_ENTRY_SELECTION,
  sharedDestination,
  type DemoView,
  type Surface,
  type ViewMessage,
} from "@/lib/personal-demo/shared-view";
import { rememberHomeCrewPick, rememberResultOrigin } from "@/lib/catalog/viewed-product";
import { popularRewardsReturnHref } from "@/lib/catalog/popular-rewards";
import { homeRailReturns } from "@/lib/home/shopping-rail-return";
import { productBrowseReturnHref } from "@/lib/catalog/product-return";
import { PRODUCT_SHARE_EVENT } from "@/lib/sharing/product-share";
import { savedShareHref } from "@/lib/sharing/saved-shares";
import { clearPageChoice } from "@/lib/personal-demo/page-choice";
import { CARD_SAVE_CONFIRMED } from "@/lib/payments/card-save-review";
import { revealBelowHeader } from "@/lib/account/landing-position";
import { followLedgerLink, transactionOriginHref } from "@/lib/wallet/ledger-return";
import { isOrdersHandoff } from "@/lib/personal-demo/order-handoff";
import { clearShoppingHandoff, headerShoppingLinks, isShoppingHandoffPending, takePrivateShoppingExit, takeShoppingHandoff } from "@/lib/personal-demo/shopping-handoff";
import styles from "./personal-demo.module.css";

// Only these read-only disclosures can open on the other screen. Every
// other tap is a visual marker, including all wallet and checkout actions.
const disclosures = {
  menu: ['button[aria-label="Open account menu"]', 'button[aria-label="Close account menu"]'],
  categories: ["button[data-browse-categories]", 'dialog[open] button[aria-label="Close browse options"]'],
  retailers: ["button[data-browse-categories]", 'dialog[open] button[aria-label="Close browse options"]'],
  filters: ["button[data-browse-filter]", 'dialog[open] button:is([aria-label="Close browse options"],[aria-label="Back to category preview"])'],
  info: ["button[data-demo-product-info]", "dialog[open] button[data-demo-close-info]"],
} as const;
const targets = 'a[href],button,summary,[role="button"],[role="tab"]';
let tabId: string;
function visible(selector: string) {
  return Array.from(document.querySelectorAll<HTMLElement>(selector)).find(
    (el) => el.getClientRects().length > 0,
  );
}
function closeSurface(panel: Surface) {
  if (panel === "updates") visible('dialog[open] button[aria-label="Close updates"]')?.click();
  else if (panel !== "page" && panel !== "cards") visible(disclosures[panel][1])?.click();
}
function surface(): Surface {
  if (visible("dialog[open][data-demo-notice]")) return "updates";
  for (const [name, [opener]] of Object.entries(disclosures)) {
    if (!document.querySelector(opener + '[aria-expanded="true"]')) continue;
    if (name === "categories" && visible('dialog[open] button[data-demo-picker-mode="retailers"][aria-pressed="true"]'))
      return "retailers";
    return name as Surface;
  }
  return visible('[data-demo-cards="true"]') ? "cards" : "page";
}
function surfaceDetail(panel: Surface) {
  if (panel === "page" && location.pathname.startsWith("/account/purchase-options/")) {
    let value: string | undefined;
    window.dispatchEvent(new CustomEvent(READ_PURCHASE_CHOICE, { detail: (detail: string) => { value = detail; } }));
    return value && visible('button[data-demo-offer-details][aria-expanded="true"]') ? value + ":info" : value;
  }
  if (panel === "page") {
    const chosen = visible("[data-demo-chosen-detail]")?.dataset.demoChosenDetail;
    if (chosen) return chosen;
    if (location.pathname.startsWith("/account/entries/")) {
      const rail = visible("[data-demo-ticket-list]");
      const quantity = visible("[data-demo-additional-quantity]")?.dataset.demoAdditionalQuantity;
      const next = visible("[data-demo-entry-next]")?.dataset.demoEntryNext;
      if (rail || quantity || next) return [rail?.dataset.demoTicketList ?? "tickets:0", quantity, next && "next:" + next].filter(Boolean).join("~");
    }
    const detail = visible("[data-demo-page-detail]")?.dataset.demoPageDetail;
    const photo = visible("[data-demo-gallery-index]")?.dataset.demoGalleryIndex;
    return photo !== undefined ? [detail, "photo:" + photo].filter(Boolean).join("~") : detail;
  }
  if (panel === "filters") {
    const draft = visible("dialog[open] form[data-demo-filter-draft]")?.dataset.demoFilterDraft;
    const scope = visible("dialog[open][data-demo-refine]")?.dataset.demoRefine;
    return draft && scope ? draft + "~" + scope : draft;
  }
  if (panel === "info") {
    const kind = visible("dialog[open] button[data-demo-close-info]")?.dataset.demoCloseInfo;
    return kind === "product" ? undefined : kind;
  }
  if (panel === "updates") return visible("dialog[open][data-demo-notice]")?.dataset.demoNotice;
  if (panel === "retailers") return visible("dialog[open] [data-demo-retailer-results]")?.dataset.demoRetailerResults;
  if (panel === "categories") return visible("dialog[open] [data-demo-category-preview]")?.dataset.demoCategoryPreview;
}

function takeSavedEntrySectionChoice(roomDetail: string | null | undefined) {
  if (!location.pathname.startsWith("/account/entries/")) return;
  const list = visible("[data-demo-ticket-list][data-demo-picked-entry-section]");
  const instructions = visible("[data-demo-entry-next][data-demo-picked-entry-section]");
  const pickedList = list?.dataset.demoPickedEntrySection;
  const pickedInstructions = instructions?.dataset.demoPickedEntrySection;
  if (list) delete list.dataset.demoPickedEntrySection;
  if (instructions) delete instructions.dataset.demoPickedEntrySection;
  const tickets = pickedList === list?.dataset.demoTicketList ? pickedList : undefined;
  const next = pickedInstructions === "next:" + instructions?.dataset.demoEntryNext ? pickedInstructions : undefined;
  if (!tickets && !next) return;
  // A disclosure changes only its own part of the saved ticket view.
  const parts = roomDetail?.split("~") ?? [];
  return [tickets ?? parts.find(part => part.startsWith("tickets:")) ?? "tickets:0",
    parts.find(part => readEntrySelectionMark(part)), next ?? parts.find(part => part.startsWith("next:"))].filter(Boolean).join("~");
}

const savedTicketPath = /^\/account\/entries\/(ent_[a-f0-9]{32})$/;

function ticketOnSameRail(from: string, destination: URL) {
  const ticket = savedTicketPath.exec(destination.pathname)?.[1];
  if (!ticket) return;
  const origin = new URL(from, location.origin);
  if (!savedTicketPath.test(origin.pathname)) return;
  // The rail keeps the current return path and only changes the selected ticket.
  origin.pathname = destination.pathname;
  if (origin.searchParams.get("entries") === "first") {
    origin.searchParams.set("entries", "open");
    origin.searchParams.sort();
  }
  if (origin.href === destination.href) return ticket;
}

function followPageSelection(url: string, detail: string) {
  const parts = url.startsWith("/items/") || url.startsWith("/account/entries/") ? detail.split("~") : [detail];
  for (const part of parts) {
    const event = readEntrySelectionMark(part) ? FOLLOW_ENTRY_SELECTION : "zl-demo-follow-page-detail";
    window.dispatchEvent(new CustomEvent(event, { detail: part, cancelable: true }));
  }
}
const privateDialog = "dialog[open]:is([data-demo-private-share],[data-demo-private-identity],[data-demo-private-review])";
const walletPicker = '[data-demo-wallet-picker="choices"]';
const fundingReviewTrigger = "[data-demo-funding-review-trigger]";
const entryReviewTrigger = "[data-demo-entry-review-trigger]";
const ledgerSearch = 'form[aria-label="Search wallet transactions"]';
const ledgerSearchClose = 'button[aria-label="Close transaction search"]';
function localReview() {
  return Boolean(document.querySelector(privateDialog + ',dialog[open][aria-labelledby="confirm-funding-title"],[data-demo-review],[data-demo-card-draft="true"],[data-demo-postcard-draft="true"]'));
}
function here() {
  if (location.pathname.startsWith("/account/purchase-options/") && location.search.includes("receipt=")) {
    const url = new URL(location.href);
    const request = document.querySelector<HTMLElement>("[data-demo-unverified-purchase]")?.dataset.demoUnverifiedPurchase;
    // Keep the buyer's recovery URL available on refresh. A friend can open the
    // receipt once the purchase has been verified.
    if (request && url.searchParams.get("receipt") === request) url.searchParams.delete("receipt");
    return sharedDestination(url.pathname + url.search + url.hash);
  }
  return sharedDestination(location.pathname + location.search + location.hash);
}
function roomShowsSelectionOrigin(room: DemoView) {
  if (room.surface !== "page") return false;
  if (location.pathname === "/account/notifications") {
    const previous = history.state?.zeroLossPreviousNotificationFilter;
    return typeof previous === "string" && sharedDestination(previous) === room.url && room.url !== here();
  }
  if (location.pathname !== "/account/favorites") return false;
  // A visitor can change a list, filter, or prize before the first room read.
  // Keep that choice only when the room is still at its exact starting point.
  const list = history.state?.zeroLossPreviousFavorites;
  const previous = typeof list === "string" && list.split("?")[0] === "/account/favorites" && sharedDestination(list);
  return Boolean(previous && previous !== here() && previous === room.url.split("#")[0]);
}
function markerId(el: HTMLElement) {
  if (el.hasAttribute("data-demo-add-more-funds")) return "addfunds";
  if (el.dataset.demoTicketSection) return el.dataset.demoTicketSection;
  const key =
    el instanceof HTMLAnchorElement
      ? el.pathname + el.search
      : el.dataset.demoNotificationList || el.getAttribute("aria-label") || el.id || el.textContent;
  if (!key) return "tap";
  let hash = 2166136261;
  for (const char of key.trim().toLowerCase().slice(0, 160))
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 0).toString(36);
}
function paint(view: DemoView) {
  let target =
    view.mark === "tap"
      ? null
      : Array.from(document.querySelectorAll<HTMLElement>(targets)).find(
          (el) => el.getClientRects().length && markerId(el) === view.mark,
        );
  const notificationList = location.pathname === "/account/notifications" ? target?.dataset.demoNotificationList : undefined;
  if (target && (notificationList || (target.dataset.demoTicketSection && location.pathname.startsWith("/account/entries/")))) {
    let section = target;
    if (view.mark === "entryrail") section = document.getElementById("saved-entry-rail") ?? target;
    else if (target.getAttribute("aria-expanded") === "true") {
      if (notificationList || view.mark === "entrylist") section = document.getElementById(target.getAttribute("aria-controls") ?? "") ?? target;
      if (view.mark === "entrynext" && target.nextElementSibling instanceof HTMLElement) section = target.nextElementSibling;
    }
    revealBelowHeader(section);
    target = section.querySelector<HTMLElement>("li,h2,p") ?? section;
  }
  if (target?.matches("[data-demo-photo-choice]")) {
    const gallery = target.closest<HTMLElement>("[data-demo-gallery-index]");
    if (gallery && gallery.dataset.demoGalleryIndex === target.dataset.demoPhotoChoice) revealBelowHeader(gallery);
  }
  const rect = target?.getBoundingClientRect();
  const onScreen =
    rect && rect.bottom > 0 && rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth;
  const ring = document.createElement("span");
  ring.className = styles.peerTap;
  ring.setAttribute("aria-hidden", "true");
  ring.style.left = (onScreen ? rect.left + rect.width / 2 : (innerWidth * view.x) / 1000) + "px";
  ring.style.top = (onScreen ? rect.top + rect.height / 2 : (innerHeight * view.y) / 1000) + "px";
  (document.querySelector("dialog[open]") ?? document.body).append(ring);
  window.setTimeout(() => ring.remove(), 1050);
}

function samePublishedView(message: ViewMessage | null, view: DemoView) {
  return message !== null && view.source === message.source && view.url === message.url &&
    view.surface === message.surface && (view.detail ?? "") === (message.detail ?? "") &&
    view.productSelection === message.productSelection &&
    view.mark === message.mark && view.x === message.x && view.y === message.y;
}

function returnedFromDetail(opened: URL, current: string, room: string) {
  if (opened.origin !== location.origin || sharedDestination(opened.pathname + opened.search + opened.hash) !== room) return false;
  if (isOrdersHandoff(opened, current)) return true;
  if (opened.pathname === "/account/favorites") {
    if (opened.searchParams.get("tab") === "shared" && opened.searchParams.has("share")) {
      return current === savedShareHref(undefined, opened.searchParams.get("view") === "declined" ? "declined" : "available");
    }
    return opened.searchParams.has("item") && current === (opened.searchParams.get("watch") === "1" ? "/account/favorites?watch=1" : "/account/favorites");
  }
  if (opened.pathname.startsWith("/items/")) {
    const back = transactionOriginHref(Object.fromEntries(opened.searchParams)) ?? productBrowseReturnHref(opened.searchParams.get("from"));
    return sharedDestination(back) === current;
  }
  if (opened.pathname !== "/account/wallet") return false;
  const landed = new URL(current, location.origin);
  const transaction = landed.searchParams.get("transaction");
  if (!transaction || landed.pathname !== "/account/wallet" || landed.searchParams.get("view") !== "history" ||
      landed.searchParams.get("walletView") !== "1" || landed.hash !== "#transaction-" + transaction) return false;
  if (opened.searchParams.has("rewardId")) {
    const back = transactionOriginHref(Object.fromEntries(opened.searchParams));
    return Boolean(back && sharedDestination(back) === current);
  }
  // A deposit receipt has a request key instead of a transaction id. The
  // selected credit must link back to that exact receipt in this wallet.
  const receipt = document.getElementById("transaction-" + transaction)?.querySelector<HTMLAnchorElement>("a[data-wallet-deposit]");
  return opened.searchParams.has("deposit") && !!receipt && sharedDestination(receipt.pathname + receipt.search + receipt.hash) === room;
}

function missingPrizeOrigin(current: string | null, requested: unknown) {
  if (!current?.startsWith("/browse") || !current.endsWith("#search-results") || typeof requested !== "string") return null;
  const original = receiptShoppingOrigin(requested);
  if (!original || !/#prize-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(original)) return null;
  return original.split("#")[0] === current.split("#")[0] ? original : null;
}

function currentMissingPrize(current: string | null) {
  if (!current?.endsWith("#search-results")) return null;
  return missingPrizeOrigin(current, history.state?.missingPrizeHref) ??
    missingPrizeOrigin(current, document.getElementById("search-results")?.dataset.missingPrizeHref);
}

function reachedShoppingLink(links: string[] | undefined, current: string) {
  if (!links) return false;
  if (links.includes(current)) return true;
  const missing = currentMissingPrize(current);
  return missing !== null && links.includes(missing);
}

function receiptReturnOrigin(page: URL) {
  const key = page.pathname === "/account/wallet" && page.searchParams.has("rewardId") ? "rewardBrowse" : "browse";
  return receiptShoppingOrigin(page.searchParams.get(key));
}

function rememberFollowedHomeCard(product: URL) {
  const brand = /^\/rewards\/([a-z0-9-]+)$/.exec(product.pathname)?.[1];
  if (brand) {
    const link = document.querySelector<HTMLAnchorElement>(`#popular-rewards a[href="/rewards/${brand}"]`);
    if (link && (!location.hash || location.hash === "#popular-rewards")) {
      replaceHistoryUrl(popularRewardsReturnHref(brand));
      rememberAccountHistoryReturn(link);
    }
    return;
  }
  if (!product.pathname.startsWith("/items/")) return;
  const from = productBrowseReturnHref(product.searchParams.get("from"));
  if (!from.startsWith("/?") || !Object.values(homeRailReturns).some(rail => rail && from.endsWith(rail.hash))) {
    rememberHomeCrewPick(product);
    return;
  }
  // The same prize can appear on several rails, with separate links to the
  // product and its entry controls. Restore the one the presenter opened.
  const links = document.querySelectorAll<HTMLAnchorElement>('main a[href^="/items/"]');
  const link = Array.from(links).find(card => card.pathname === product.pathname && card.hash === product.hash &&
    new URL(card.href).searchParams.get("from") === from);
  if (link) {
    replaceHistoryUrl(from);
    rememberAccountHistoryReturn(link);
  }
}

function rememberFollowedProduct(product: URL) {
  if (location.pathname === "/") return rememberFollowedHomeCard(product);
  if (location.pathname !== "/browse" && !location.pathname.startsWith("/rewards/")) return;
  if (!product.pathname.startsWith("/items/")) return;
  const from = product.searchParams.get("from");
  const id = "prize-" + product.pathname.slice("/items/".length);
  if (!from?.endsWith("#" + id) || location.hash === "#" + id) return;
  const card = document.getElementById(id);
  const link = card instanceof HTMLAnchorElement ? card : card?.querySelector<HTMLAnchorElement>('a[href^="/items/"]');
  // After reconnecting, a companion can receive the product without seeing the
  // preceding card tap. Bookmark only a matching link in their current list.
  const source = sharedDestination(from);
  if (source && link?.origin === location.origin && link.pathname === product.pathname &&
      sharedDestination(new URL(link.href).searchParams.get("from") ?? "") === source) {
    replaceHistoryUrl("#" + id);
  }
}

function restoreMissingPrize(handoff: NavigationHandoff, url: string) {
  const list = document.getElementById("search-results");
  if (!list || !handoff.view || !handoff.previous || currentMissingPrize(url)) return;
  const reloaded = handoff.previous === url;
  if (!reloaded && !handoff.previous.startsWith("/account/")) return;
  const requested = reloaded ? handoff.missingPrize : receiptReturnOrigin(new URL(handoff.previous, location.origin));
  const original = missingPrizeOrigin(url, requested);
  // Forward can restore the normalized list in a fresh document. Only restore
  // the missing anchor for the actual return link on the preceding receipt.
  if (original && (reloaded || handoff.displayedLinks?.includes(original)) && !document.getElementById(original.split("#")[1])) {
    list.dataset.missingPrizeHref = original;
  }
}

function traversedShoppingLink(handoff: NavigationHandoff, previous: string, current: string) {
  if (reachedShoppingLink(handoff.displayedLinks, current)) return true;
  const from = new URL(previous, location.origin);
  if (returnedFromDetail(from, current, previous)) return true;
  const to = new URL(current, location.origin);
  if (previous === "/browse" && to.pathname === "/account/favorites") {
    // An empty collection can open Browse even after another shopper removes its last item.
    const browse = document.querySelector<HTMLAnchorElement>('a[data-demo-favorites-origin][href="/browse"]');
    return browse?.origin === location.origin && browse.dataset.demoFavoritesOrigin === current;
  }
  // When history restores a funding form, ticket or offer, the catalog we
  // just left cannot link to that personal record. Verify its return link
  // on the restored page against the shopping origin carried by the record.
  const origin = receiptReturnOrigin(to);
  if (origin && (origin === previous || origin === handoff.missingPrize)) {
    const returns = document.querySelectorAll<HTMLAnchorElement>("a[data-demo-shopping-return][href]");
    if (Array.from(returns).some(link =>
      link.origin === location.origin && sharedDestination(link.pathname + link.search + link.hash) === origin)) return true;
  }
  if (from.pathname !== "/account/wallet" || to.pathname !== from.pathname) return false;
  const section = from.searchParams.get("panel") === "methods" && from.hash === "#payment-methods" ||
    from.searchParams.get("panel") === "transactions" && from.hash === "#transactions";
  const record = to.searchParams.get("transaction") || to.searchParams.get("deposit");
  const summary = document.querySelector<HTMLElement>("[data-demo-wallet-record]");
  if (!section || !record || !summary || summary.dataset.demoWalletRecord !== record) return false;
  return Array.from(summary.querySelectorAll<HTMLAnchorElement>("a[data-demo-journey-link][href]")).some(link =>
    link.origin === location.origin && sharedDestination(link.pathname + link.search + link.hash) === previous);
}

function submittedShoppingPage(event: Event) {
  const submitted = (event as CustomEvent<string>).detail;
  const url = typeof submitted === "string" ? sharedDestination(submitted) : null;
  if (!url) return null;
  const { pathname, searchParams } = new URL(url, location.origin);
  return (pathname === "/browse" && searchParams.has("q")) ||
    (pathname === "/account/favorites" && searchParams.has("share")) ? url : null;
}

type SoloPage = {
  start: string | null;
  view: Pick<DemoView, "seq" | "source"> | null;
  submitted?: { from: string | null; url: string };
};

function displayedCheckoutLinks() {
  const receipt = new URLSearchParams(location.search).get("receipt");
  if (!receipt) return;
  const checkout = document.querySelector<HTMLElement>("[data-demo-checkout-receipt]");
  if (checkout?.dataset.demoCheckoutReceipt !== receipt) return;
  const links = new Set<string>();
  for (const link of checkout.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    const url = new URL(link.href);
    if (url.origin !== location.origin || url.searchParams.get("receipt") !== receipt) continue;
    const destination = sharedDestination(url.pathname + url.search + url.hash);
    if (destination) links.add(destination);
  }
  return links.size ? [...links] : undefined;
}

function displayedHandoffLinks() {
  const links = new Set(displayedCheckoutLinks());
  // A visible catalog link can open a new document before the shared click listener is ready.
  if (location.pathname === "/" || location.pathname === "/browse") {
    for (const link of document.querySelectorAll<HTMLAnchorElement>('main a[href^="/items/"], main a[href^="/browse"]')) {
      if (link.origin !== location.origin || !(link.pathname === "/browse" || /^\/items\/[a-z0-9-]+$/.test(link.pathname))) continue;
      const destination = sharedDestination(link.pathname + link.search + link.hash);
      if (destination) links.add(destination);
    }
  }
  for (const link of document.querySelectorAll<HTMLAnchorElement>(headerShoppingLinks + ", #footer a[href], a[data-demo-journey-link][href], a[data-demo-shopping-return][href]")) {
    const url = new URL(link.href);
    if (url.origin !== location.origin || link.closest("[data-menu-preview]")) continue;
    if (link.closest("#footer") && !link.hasAttribute("data-demo-journey-link") && !["/faq", "/about", "/browse"].includes(url.pathname)) continue;
    const destination = sharedDestination(url.pathname + url.search + url.hash);
    if (destination) links.add(destination);
    // The balance shortcut gains its product return address after the page becomes interactive.
    const initial = link.dataset.demoInitialHref && sharedDestination(link.dataset.demoInitialHref);
    if (initial) links.add(initial);
  }
  return links.size ? [...links] : undefined;
}

type NavigationHandoff = {
  url: string | null;
  previous: string | null;
  missingPrize: string | null;
  view?: Pick<DemoView, "seq" | "source">;
  displayedLinks?: string[];
};

function traversedCopiedPrize(key: string, previous: string, current: string) {
  try {
    const link = JSON.parse(sessionStorage.getItem(key) ?? "null");
    return link && Date.now() - link.at < 20 * 60_000 &&
      ((link.from === previous && link.prize === current) || (link.prize === previous && link.from === current));
  } catch { return false; }
}

function isCleanPrizeVisit(url: string) {
  const prize = document.querySelector<HTMLElement>("main [data-product-share]")?.dataset.productShare;
  return Boolean(prize && url === "/items/" + prize && location.href === location.origin + url);
}

function takeNavigationHandoff(key: string): NavigationHandoff | null {
  try {
    const stored = JSON.parse(sessionStorage.getItem(key) ?? "null");
    sessionStorage.removeItem(key);
    if (!stored || !Number.isFinite(stored.at) || Date.now() - stored.at >= 30000) return null;
    // A tab still running the previous release calls this productView.
    const view = stored.view ?? stored.productView;
    const displayedLinks = stored.displayedLinks ?? stored.checkoutLinks;
    return {
      url: typeof stored.url === "string" ? stored.url : null,
      previous: typeof stored.previous === "string" ? stored.previous : null,
      missingPrize: typeof stored.previous === "string" ? missingPrizeOrigin(stored.previous, stored.missingPrize) : null,
      displayedLinks: Array.isArray(displayedLinks) && displayedLinks.every((url: unknown) => typeof url === "string") ? displayedLinks : undefined,
      view: view && Number.isSafeInteger(view.seq) && typeof view.source === "string" ? view : undefined,
    };
  } catch { return null; }
}

function readSoloReload(key: string): SoloPage | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    sessionStorage.removeItem(key);
    const record = JSON.parse(raw);
    const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    if (navigation?.type !== "reload" || !record.url || record.url !== here() ||
        !Number.isFinite(record.at) || Date.now() - record.at > 20 * 60_000 ||
        (record.view && (!Number.isSafeInteger(record.view.seq) || typeof record.view.source !== "string"))) return null;
    return { start: record.moved ? null : record.url, view: record.view ?? null };
  } catch { return null; }
}

export function SharedDemoView({
  code,
  standby = false,
  canLeadInitially,
  followExistingView,
  following,
  onShortfall,
  onFundingReview,
  onEntrySelection,
  view,
  paused,
  blockHistoryHandoff = paused,
  send,
  readRoomView,
}: {
  code: string;
  standby?: boolean;
  canLeadInitially: boolean;
  followExistingView: boolean;
  following: boolean;
  onShortfall: (kind: "entry" | "purchase", cents: number) => void;
  onFundingReview?: (cents: number) => void;
  onEntrySelection?: (quantity: number, totalCents: number) => void;
  view: DemoView | null;
  paused: boolean;
  blockHistoryHandoff?: boolean;
  send: (value: ViewMessage) => Promise<DemoView | null>;
  readRoomView?: (code: string) => Promise<DemoView | null>;
}) {
  const router = useRouter();
  const walletId = usePersonalDemoWalletId();
  const [catchingUp, setCatchingUp] = useState<"busy" | "settled" | null>(null);
  const lastRoomView = useRef<DemoView | null | undefined>(undefined);
  const soloPage = useRef<SoloPage | null>(null);
  const latest = useRef({ canLeadInitially, followExistingView, following, view, paused, blockHistoryHandoff, onFundingReview, onEntrySelection, onShortfall });
  useEffect(() => {
    latest.current = { canLeadInitially, followExistingView, following, view, paused, blockHistoryHandoff, onFundingReview, onEntrySelection, onShortfall };
  }, [canLeadInitially, followExistingView, following, view, paused, blockHistoryHandoff, onFundingReview, onEntrySelection, onShortfall]);
  useEffect(() => {
    const reloadKey = "zl-paired-page-reload-" + code;
    if (lastRoomView.current === undefined && !soloPage.current) soloPage.current = readSoloReload(reloadKey);
    if (standby) {
      const url = here();
      if (walletId && url) takePrivateShoppingExit(walletId, url);
      // Only remember a handoff for a tab that actually participated in this room.
      // While alone, there is no presenter loop and no outgoing activity.
      if (lastRoomView.current === undefined && !soloPage.current) return;
      const solo = soloPage.current ??= { start: here(), view: lastRoomView.current ?? null };
      const choose = (event: Event) => {
        const url = submittedShoppingPage(event);
        if (url && !localReview()) soloPage.current = { ...solo, submitted: { from: here(), url } };
      };
      function rememberReload() {
        const url = here();
        if (!url || localReview()) return;
        // Save only the committed address and the last room version in this tab.
        // Private drafts and taps never enter the reload record.
        const view = solo.view && { seq: solo.view.seq, source: solo.view.source };
        try { sessionStorage.setItem(reloadKey, JSON.stringify({ url, moved: url !== solo.start, view, at: Date.now() })); } catch {}
      }
      window.addEventListener(SHARED_SHOPPING_DESTINATION, choose);
      window.addEventListener("pagehide", rememberReload);
      return () => {
        window.removeEventListener(SHARED_SHOPPING_DESTINATION, choose);
        window.removeEventListener("pagehide", rememberReload);
      };
    }
    const source = (tabId ??= crypto.randomUUID());
    let live = true,
      sending = false,
      queued: ViewMessage | null = null,
      seen = 0;
    let lastSharedAt = Date.now();
    let mirroredClose: { url: string | null; at: number } | null = null;
    function closeFollowedSurface(panel: Surface) {
      if (panel === "page" || panel === "cards") return;
      mirroredClose = { url: here(), at: performance.now() };
      closeSurface(panel);
    }
    let lastUrl = here(),
      lastSurface = surface(),
      lastDetail = surfaceDetail(lastSurface),
      initialized = false,
      localIntent = false;
    let lastRemote: DemoView | null = null;
    let reloadedDetail: { opened: URL; view: DemoView; displayedLinks?: string[] } | null = null;
    let conflict: DemoView | null = null;
    let editedFundingDetail: string | undefined;
    let editedTicketQuantity: string | null = null;
    let privateReviewPath: string | null = null;
    let target: DemoView | null = null,
      navigating = "",
      navigateStarted = 0;
    // A private review or focused browse editor can hold a friend's next
    // page. Closing it should release that page, including on browser Back.
    let reviewPage: string | null = null;
    let pickerOpenStarted = 0;
    let waitingSince = 0;
    let announced = false;
    let dismissTimer: ReturnType<typeof setTimeout> | undefined;
    let previousChoiceAt = 0;
    let packedEdits = false;
    function showWaiting() {
      clearTimeout(dismissTimer);
      announced = true;
      setCatchingUp("busy");
    }
    function stopWaiting() {
      if (announced) {
        announced = false;
        setCatchingUp("settled");
        dismissTimer = setTimeout(() => setCatchingUp(null), 700);
      }
      waitingSince = 0;
    }
    let pendingTap: Pick<DemoView, "mark" | "x" | "y"> | null = null;
    let lastPulse: Pick<DemoView, "mark" | "x" | "y"> | null = null,
      pulseTime = 0;
    let editingField: Element | null = null;
    let cardReceiptUntil = 0;
    const cardSaved = () => { cardReceiptUntil = Date.now() + 6000; };
    let walletPanelSeq = -1;
    let ledgerReturnDestination: string | null = null;
    let leavingFor: string | null = null;
    let accountReturn: { from: string; to: string; fromWalletLink?: boolean } | null = null;
    let recoveringTicket: { url: string; rail: HTMLElement; afterSeq: number; retryUntil?: number } | null = null;
    let explicitDestination: { message: ViewMessage; origin: string | null; retryFrom?: string } | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const handoffKey = "zl-shared-navigation-" + code;
    const copiedPrizeKey = handoffKey + "-copied-prize";
    const confirmedPageKey = handoffKey + "-confirmed-page";
    let handoff: NavigationHandoff | null = null;
    let recordedPage: { seq: number; at: number } | null | undefined;
    let confirmPublishedView: ((view: DemoView) => void) | null = null;

    function recordConfirmedPage(room: DemoView | null, url: string | null, panel: Surface) {
      const rememberedPage = url && (/^\/(?:items\/|browse(?:[?#]|$)|[?#]|$)/.test(url) ||
        location.pathname === "/account/entries" || location.pathname.startsWith("/account/entries/") || location.pathname === "/account/orders" ||
        location.pathname === "/account/wallet" && (room?.detail?.startsWith("ledger:") || visible("[data-reward-history-rail]")));
      try {
        if (!rememberedPage || panel !== "page" || !latest.current.following || latest.current.blockHistoryHandoff || localReview()) {
          if (recordedPage !== null) sessionStorage.removeItem(confirmedPageKey);
          recordedPage = null;
          return;
        }
        if (!room || room.url !== url || room.surface !== "page" || room.seq < (recordedPage?.seq ?? 0)) return;
        const at = Date.now();
        if (recordedPage?.seq === room.seq && at - recordedPage.at < 5000) return;
        sessionStorage.setItem(confirmedPageKey, JSON.stringify({ previous: url, view: { seq: room.seq, source: room.source }, at }));
        recordedPage = { seq: room.seq, at };
      } catch { /* The pagehide handoff works without the optional snapshot. */ }
    }

    async function flush() {
      if (sending || !queued || !live) return;
      sending = true;
      const payload = queued;
      queued = null;
      const before = Math.max(seen, latest.current.view?.seq ?? 0);
      let accept!: (view: DemoView) => void;
      const observed = new Promise<DemoView>(resolve => { accept = resolve; });
      const confirm = (view: DemoView) => {
        if (view.seq > before && samePublishedView(payload, view)) accept(view);
      };
      confirmPublishedView = confirm;
      let saved: DemoView | null;
      try {
        // A room read can confirm this exact tap before its HTTP reply arrives.
        saved = await Promise.race([send(payload), observed]);
      } catch {
        if (!live) return;
        // The server may have saved the tap even though its reply was lost.
        const delay = new Promise<null>(resolve => {
          timer = setTimeout(() => resolve(null), 1400);
        });
        const check = navigator.onLine && readRoomView ? readRoomView(code).then(view => {
          if (view) confirm(view);
        }).catch(() => {}) : undefined;
        saved = await Promise.race([observed, Promise.all([delay, check]).then(() => null)]);
        clearTimeout(timer);
        if (!saved && !queued) queued = payload;
      } finally { confirmPublishedView = null; }
      if (!live) return;
      if (saved) {
        if (saved.source === source) {
          if (saved.seq >= (lastRoomView.current?.seq ?? 0)) lastRoomView.current = saved;
          recordConfirmedPage(saved, here(), surface());
          seen = Math.max(seen, saved.seq);
          // Navigation and the arriving page can queue the same bare address.
          // A fresh tap marker still needs its own turn.
          if (!saved.mark && samePublishedView(queued, saved)) {
            if (explicitDestination?.message === queued) explicitDestination = null;
            queued = null;
          }
        }
        else if (latest.current.following && !latest.current.paused &&
            ((explicitDestination?.message === payload && (!explicitDestination.retryFrom || explicitDestination.retryFrom === saved.url)) ||
             (payload.baseSeq === 0 && payload.mark && payload.surface === "page" && payload.url === here() && roomShowsSelectionOrigin(saved)))) {
          // A route render can already have queued the same destination when the
          // friend's earlier tap is acknowledged. Retry the newest copy just once.
          const retry = retryExplicitView(payload, queued, here(), explicitDestination?.origin ?? null, Math.max(seen, saved.seq));
          if (retry) {
            seen = Math.max(seen, saved.seq);
            queued = retry;
          } else conflict = saved;
        } else conflict = saved;
        lastSharedAt = Date.now();
      }
      if (explicitDestination?.message === payload && queued !== payload) explicitDestination = null;
      sending = false;
      if (queued) void flush();
    }
    function publish(url: string, panel: Surface, pulse: typeof pendingTap, detail = url === here() ? surfaceDetail(panel) : undefined, retryOnConflict: boolean | string = false) {
      // A wallet switch can briefly restore the old address.
      if (isShoppingHandoffPending(code)) return;
      const productSelection = panel === "info" && url === here() && url.startsWith("/items/") ? surfaceDetail("page") : undefined;
      queued = { source, code, url, baseSeq: seen, surface: panel, detail, productSelection, ...(pulse ?? { mark: "", x: 500, y: 500 }) };
      if (retryOnConflict) {
        explicitDestination = { message: queued, origin: here(), retryFrom: typeof retryOnConflict === "string" ? retryOnConflict : undefined };
      }
      if (packedEdits && queued.detail?.startsWith("pc1:") && !queued.mark.startsWith("buy")) queued.mark = "choices";
      packedEdits = false;
      void flush();
    }
    function waitingBehindBrowsePicker() {
      return target && location.pathname === "/browse" && reviewPage === here() && target.url !== reviewPage;
    }
    function waitingForPageOutsideWallet() {
      return target && location.pathname === "/account/wallet" && target.url.split(/[?#]/, 1)[0] !== location.pathname;
    }
    function holdPageForEntryReview() {
      if (!target || !location.pathname.startsWith("/account/entries/")) return false;
      const overview = here();
      if (!overview || target.url === overview) return false;
      // Keep the companion's page queued when Back closes the private quote.
      reviewPage = overview;
      return true;
    }
    function click(event: MouseEvent) {
      if (
        !event.isTrusted || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey ||
        !(event.target instanceof Element) ||
        event.target.closest('[data-personal-demo-tools],[data-demo-wallet-picker],input,textarea,select,[contenteditable="true"]')
      )
        return;
      const el = event.target.closest<HTMLElement>(targets);
      if (!el) return;
      if (el.matches("button[data-product-share]")) {
        const room = latest.current.view;
        // A visitor can open Share on a newly reached prize before the next
        // room tick. Send the public page before the private composer opens.
        if (localIntent && leavingFor && leavingFor === here() && lastUrl && lastUrl !== leavingFor &&
            latest.current.following && !latest.current.paused && !localReview() && room?.url === lastUrl &&
            room.surface === "page" && (conflict?.seq ?? 0) <= room.seq) {
          announceShoppingDestination(leavingFor, lastUrl);
        }
        return;
      }
      if (el.matches(ledgerSearchClose)) {
        // Closing the local editor leaves the companion's destination queued.
        editingField = null;
        return;
      }
      if (el.matches('button[aria-label="Close browse options"]') && waitingBehindBrowsePicker()) return;
      // Reviewing a draft should not pull a companion back from their new page.
      if (el.matches(fundingReviewTrigger) && waitingForPageOutsideWallet()) return;
      if (el.matches(entryReviewTrigger) && holdPageForEntryReview()) return;
      // This opens a phone's private price wheel. Done commits the amount.
      if (el.matches('button[data-bound][aria-haspopup="dialog"]') && el.closest("form[data-demo-filter-draft]")) return;
      // The first + opens a private explanation. Only accepting it changes the count.
      if (location.pathname.startsWith("/items/") && el.matches('fieldset[data-demo-page-detail] button[aria-haspopup="dialog"]')) return;
      cardReceiptUntil = 0;
      if (accountReturn?.fromWalletLink) {
        leavingFor = null;
        accountReturn = null;
      }
      explicitDestination = null;
      if (el.closest('[data-demo-page-detail],#transactions,#payment-deposits,#dollar-wall-title')) clearPageChoice();
      const href = el instanceof HTMLAnchorElement && el.origin === location.origin && (!el.target || el.target === "_self")
        ? sharedDestination(el.pathname + el.search + el.hash) : null;
      // A confirmed exit from a private notice takes precedence over a view
      // held while the visitor was deciding. Dismissal still resumes that view.
      // The wallet can open its local #balance section and unmount the form
      // before this listener runs. The clicked link still identifies that choice.
      const cardReturn = el.hasAttribute("data-demo-card-return");
      if (cardReturn || !here() || localReview()) {
        const reviewExit = cardReturn || el.matches("[data-funding-action], a[data-crew-home-prize]") || el.closest("[data-demo-postcard-draft]");
        if (!href || !latest.current.following || (localReview() && !reviewExit)) return;
        leavingFor = href;
        seen = Math.max(seen, latest.current.view?.seq ?? 0, conflict?.seq ?? 0);
        target = pendingTap = lastPulse = null;
        reviewPage = mirroredClose = null;
        navigating = "";
        localIntent = true;
        stopWaiting();
        const destination = new URL(href, location.origin);
        const reward = destination.pathname === "/account/orders" && destination.searchParams.get("details") === "1"
          ? destination.searchParams.get("rewardId") ?? el.dataset.demoReturnOrderReward : null;
        publish(href, "page", null, reward ? "order:" + reward : undefined, cardReturn || !here());
        return;
      }
      const from = here();
      if (from && href?.startsWith("/items/") && location.pathname === "/account/wallet" &&
          el.hasAttribute("data-demo-journey-link") && latest.current.following && !latest.current.paused) {
        // A companion can review a deposit while the prize route is still loading.
        // The old wallet tap must never stand in for the destination actually reached.
        accountReturn = { from, to: href, fromWalletLink: true };
        leavingFor = href;
        target = pendingTap = lastPulse = null;
        localIntent = false;
        return;
      }
      const receipt = el.closest<HTMLDetailsElement>("details[data-demo-weekly-receipt],details[data-demo-deposit-row]");
      if (el.tagName === "SUMMARY" && receipt && latest.current.following && location.pathname === "/account/wallet") {
        const previous = new URL(location.href);
        const section = receipt.dataset.demoDepositRow ? "deposits" : "weekly";
        const key = receipt.dataset.demoDepositRow ?? receipt.dataset.demoWeeklyReceipt;
        const destination = walletDepositSelection(previous.href, section, receipt.open ? undefined : key);
        const displayedWeek = receipt.dataset.demoDepositWeek;
        if (displayedWeek) destination.searchParams.set("depositWeek", displayedWeek);
        const url = sharedDestination(destination.pathname + destination.search + destination.hash);
        if (url) {
          localIntent = false;
          target = pendingTap = lastPulse = null;
          navigating = "";
          publish(url, "page", null);
          const fromTransaction = previous.searchParams.has("transaction") || previous.searchParams.has("deposit");
          if (navigator.onLine && displayedWeek && displayedWeek !== previous.searchParams.get("depositWeek")) {
            // The chart expands before its navigation commits. Supersede that
            // navigation so it cannot reopen an older row after this tap.
            const path = destination.pathname + destination.search + destination.hash;
            if (fromTransaction) router.push(path, { scroll: false });
            else router.replace(path, { scroll: false });
          } else if (fromTransaction) history.pushState(history.state, "", destination);
          else history.replaceState(history.state, "", destination);
          return;
        }
      }
      mirroredClose = null;
      reviewPage = null;
      stopWaiting();
      navigating = "";
      const pulse = {
        mark: el.closest("form") ? "tap" : markerId(el),
        x: Math.round(Math.max(0, Math.min(1, event.clientX / innerWidth)) * 1000),
        y: Math.round(Math.max(0, Math.min(1, event.clientY / innerHeight)) * 1000),
      };
      if (href && latest.current.following && !latest.current.paused && el.matches(headerShoppingLinks) && !el.hasAttribute("download")) {
        // A room update can arrive before the header link finishes navigating.
        // Publish the site shortcut itself while the visitor is taking their turn.
        announceShoppingDestination(href, true, pulse);
        return;
      }
      leavingFor = href;
      localIntent = true;
      target = null;
      pendingTap = pulse;
    }
    function fundingReview(event: Event) {
      const amount = (event as CustomEvent<number>).detail;
      if (!Number.isSafeInteger(amount) || amount < 100 || location.pathname !== "/account/wallet" || waitingForPageOutsideWallet()) return;
      pendingTap = { mark: "fund" + amount, x: 500, y: 500 };
      localIntent = true;
    }
    function shortfall(event: Event) {
      const { kind, cents } = (event as CustomEvent<{ kind: string; cents: number }>).detail ?? {};
      if ((kind !== "entry" && kind !== "purchase") || !Number.isSafeInteger(cents) || cents < 1) return;
      if (kind === "entry" ? !location.pathname.startsWith("/items/") : !location.pathname.startsWith("/account/purchase-options/")) return;
      pendingTap = { mark: (kind === "entry" ? "need" : "buy") + cents, x: 500, y: 500 };
      localIntent = true;
    }
    function entrySelection(event: Event) {
      const selection = (event as CustomEvent<{ quantity: number; totalCents: number }>).detail;
      if (!selection) return;
      const mark = entrySelectionMark(selection.quantity, selection.totalCents);
      if (!mark) return;
      if (location.pathname.startsWith("/account/entries/")) {
        editedTicketQuantity = mark;
        return;
      }
      if (!location.pathname.startsWith("/items/")) return;
      pendingTap = { mark, x: 500, y: 500 };
      localIntent = true;
    }
    function openedPrivateShare() {
      // The click that opens the composer is captured before its dialog mounts.
      // Publishing that tap could overwrite a friend's simultaneous navigation.
      pendingTap = lastPulse = null;
      localIntent = false;
    }
    function openShoppingDestination(event: Event) {
      const url = submittedShoppingPage(event);
      if (url && latest.current.following) announceShoppingDestination(url);
    }
    function expectAccountReturn(event: Event) {
      const revival = event.type === DEMO_REVIVE_CONTINUATION;
      if (location.pathname !== (revival ? "/account/declined-offers" : "/account/wallet")) return;
      const href = (event as CustomEvent<string | null>).detail;
      if (accountReturn && leavingFor === accountReturn.to) leavingFor = null;
      accountReturn = null;
      if (!latest.current.following || typeof href !== "string") return;
      const from = here();
      const to = sharedDestination(href);
      if (!from || !to || !/^\/(?:items\/|account\/(?:entries(?:[/?]|$)|purchase-options\/))/.test(to)) return;
      if (revival && (!to.startsWith("/account/purchase-options/") || !/^ent_[a-f0-9]{32}$/.test(new URL(to, location.origin).searchParams.get("option") ?? ""))) return;
      // The server may redirect the whole document. Announce only the destination
      // the customer actually reaches, after their own confirmation has finished.
      accountReturn = { from, to };
      leavingFor = to;
    }
    function announceShoppingDestination(url: string, retryOnConflict: boolean | string = true, pulse: typeof pendingTap = null, detail?: string) {
      // Both the form and the notification dialog can unmount before the
      // next poll. Share the chosen destination as soon as navigation starts.
      leavingFor = url;
      // Rendering the selected page must not publish the same choice a second time.
      localIntent = false;
      target = pendingTap = lastPulse = null;
      lastSurface = surface();
      lastDetail = surfaceDetail(lastSurface);
      lastUrl = here();
      seen = Math.max(seen, latest.current.view?.seq ?? 0, conflict?.seq ?? 0);
      publish(url, "page", pulse, detail, retryOnConflict);
    }
    function committedPurchaseResult(event: Event) {
      const destination = (event as CustomEvent<string>).detail;
      if (!latest.current.following || typeof destination !== "string" || !location.pathname.startsWith("/account/purchase-options/")) return;
      const url = sharedDestination(destination);
      if (!url || !(url.startsWith("/account/declined-offers?") || url.split(/[?#]/)[0] === location.pathname)) return;
      // The buyer can finish a private review after a friend took the last turn.
      seen = Math.max(seen, latest.current.view?.seq ?? 0, conflict?.seq ?? 0);
      localIntent = false;
      target = pendingTap = lastPulse = null;
      navigating = "";
      publish(url, "page", null, undefined, true);
    }
    function back(event?: Event) {
      if (event && (isDialogHistoryReturn(event) || (target && reviewPage && reviewPage === here()) || (mirroredClose && mirroredClose.url === here() &&
          performance.now() - mirroredClose.at < 2000))) return;
      if (event?.type === "popstate" && navigating) {
        if (here() === navigating) return;
        // Back can beat the first poll that sees a friend's newly opened item.
        lastUrl = null;
      }
      mirroredClose = null;
      if (event?.type === "popstate" && accountReturn?.fromWalletLink) {
        leavingFor = null;
        accountReturn = null;
      }
      ledgerReturnDestination = null;
      editedFundingDetail = undefined;
      localIntent = true;
      explicitDestination = null;
      target = null;
      navigating = "";
      stopWaiting();
    }
    function pageDetailEdited(event: Event) {
      if (event instanceof CustomEvent && event.detail === "funding-draft" && waitingForPageOutsideWallet()) return;
      if (document.querySelector('[data-demo-review="crew-contact"]') &&
          document.getElementById("find-your-crew-heading")?.dataset.demoChosenDetail === "crew:closed") {
        const remote = latest.current.view;
        // Dismissing contact details releases the page a companion chose while
        // they were being entered. Publishing the close would send them back home.
        if (target || (remote && remote.source !== source && remote.seq > seen)) {
          localIntent = false;
          pendingTap = lastPulse = null;
          return;
        }
      }
      // Picking an amount commits through the existing funding event. Opening
      // the picker and scrolling through its uncommitted choices stay private.
      back(location.pathname === "/account/wallet" && document.querySelector(walletPicker) ? undefined : event);
      if (location.pathname !== "/account/wallet" || !latest.current.following || latest.current.paused || localReview()) return;
      const detail = surfaceDetail("page");
      if (detail && readFundingSelection(detail) !== null) editedFundingDetail = detail;
    }
    function editedChoice() {
      const now = performance.now();
      packedEdits = previousChoiceAt > 0 && now - previousChoiceAt < 1100;
      previousChoiceAt = now;
      back();
    }
    function key(event: KeyboardEvent) {
      if (event.target instanceof Element && event.target.closest("[data-personal-demo-tools],[data-demo-wallet-picker]")) return;
      if (event.isTrusted && event.target instanceof Element &&
          (event.key === "Escape" && event.target.closest(ledgerSearch) ||
           event.key === "Enter" && event.target.closest(ledgerSearchClose))) {
        editingField = null;
        return;
      }
      if (event.isTrusted && event.key === "Enter" && event.target instanceof Element &&
          event.target.closest(entryReviewTrigger) && holdPageForEntryReview()) return;
      if (event.key === "Enter" && event.target instanceof Element &&
          event.target.closest(`${fundingReviewTrigger},#demo-funding-custom-amount`) && waitingForPageOutsideWallet()) return;
      if (event.key === "Escape" && document.getElementById("personal-demo-panel") && !document.querySelector(blockingDemoModal)) return;
      // Closing a native dialog can unmount it during this same key event.
      // The held destination still belongs to the friend after focus returns.
      if (event.target instanceof Element && waitingBehindBrowsePicker() &&
          (event.key === "Escape" ||
           event.key === "Enter" && event.target.closest('button[aria-label="Close browse options"]'))) return;
      if (!localReview() && event.isTrusted && (event.key === "Escape" || event.key === "Enter")) back();
    }
    function edit(event: Event) {
      // The native amount picker commits on change. Keyboard focus can stay
      // on it while a friend takes the next turn choosing a preset.
      if (event.target instanceof HTMLSelectElement && event.target.id === "demo-funding-amount") return;
      // Choosing a checkout quantity commits immediately. The radio can keep
      // keyboard focus while a friend takes over and changes the selection.
      if (event.isTrusted && event.target instanceof HTMLInputElement && event.target.closest("dialog[open] form[data-demo-filter-draft]")) {
        back();
        if (event.target.type === "radio" || event.target.type === "checkbox") return;
      }
      if (event.target instanceof HTMLInputElement && event.target.type === "radio" &&
          location.pathname.startsWith("/account/purchase-options/")) return;
      if (
        event.isTrusted &&
        event.target instanceof Element &&
        event.target.matches('input,textarea,select,[contenteditable="true"]')
      )
        editingField = event.target;
    }
    function blur(event: FocusEvent) {
      if (event.target === editingField) editingField = null;
    }
    // The document can restart during a shared account refresh. Distinguish
    // resuming the current room from deliberately opening another destination.
    function pagehide() {
      const currentUrl = here();
      const polled = latest.current.view;
      const confirmed = lastRoomView.current;
      // Someone can press Forward after Back is saved, before the next poll.
      const room = polled && confirmed && confirmed.seq > polled.seq ? confirmed : polled;
      const displayedLinks = displayedHandoffLinks();
      const tracksReturn = displayedLinks || location.pathname === "/browse" || location.pathname.startsWith("/items/") || isOrdersHandoff(new URL(location.href));
      // WebKit can cancel an in-flight room read before delivering pagehide.
      // Keep the last confirmed snapshot so the next document can validate it.
      const canHandOff = latest.current.following && !latest.current.blockHistoryHandoff;
      const view = tracksReturn && room && room.url === currentUrl && room.surface === "page" &&
        canHandOff && !localReview() ? { seq: room.seq, source: room.source } : undefined;
      try {
        sessionStorage.setItem(handoffKey, JSON.stringify({
          url: leavingFor !== currentUrl ? leavingFor : null,
          previous: canHandOff ? currentUrl : null,
          view,
          displayedLinks: view ? displayedLinks : undefined,
          missingPrize: view ? currentMissingPrize(currentUrl) : null,
          at: Date.now(),
        }));
      } catch {}
    }
    function tick() {
      if (document.hidden) { stopWaiting(); return; }
      const url = here(),
        panel = surface(),
        state = latest.current;
      if (state.view) confirmPublishedView?.(state.view);
      // A tab can revisit its own card editor or checkout while a friend shops
      // elsewhere. Keep the room on its last public screen until this review closes.
      if ((location.pathname === "/account/wallet" && location.hash === "#funding-card-editor") ||
          (location.hash === "#additional-entry-checkout" && document.querySelector("[data-demo-private-entry-quote]"))) {
        recordConfirmedPage(null, null, panel);
        privateReviewPath = location.pathname;
        localIntent = false;
        pendingTap = lastPulse = null;
        stopWaiting();
        return;
      }
      const closedPrivateReview = privateReviewPath === location.pathname;
      privateReviewPath = null;
      if (!url) {
        recordConfirmedPage(null, null, panel);
        soloPage.current = null;
        editedTicketQuantity = null;
        stopWaiting();
        lastUrl = null;
        target = null;
        localIntent = false;
        pendingTap = null;
        return;
      }
      const remote = conflict && conflict.seq > (state.view?.seq ?? 0) ? conflict : state.view;
      if (!initialized && walletId && !state.paused && !localReview() && !isAccountRefreshHeld() &&
          takePrivateShoppingExit(walletId, url) && state.following && remote?.url !== url) {
        // The shopper chose this public page while the shared view was suspended.
        clearShoppingHandoff();
        initialized = true;
        announceShoppingDestination(url);
      }
      if (state.following && !state.paused && isShoppingHandoffPending(code) && !localReview() && !isAccountRefreshHeld()) {
        const handoff = takeShoppingHandoff(code, url, remote);
        if (handoff) {
          initialized = true;
          // The host's current page may already be queued while the wallet loads.
          // Keep it available unless the guest's own choice takes over below.
          if (!remote) target = null;
          pendingTap = lastPulse = null;
          localIntent = false;
        }
        const destination = handoff?.destination;
        // If the room advanced during the switch, its newer navigation wins.
        if (destination && destination !== remote?.url) {
          announceShoppingDestination(destination, false);
          // Refresh can interrupt the local navigation while the new wallet opens.
          if (url !== destination) router.push(destination);
        }
      }
      if (remote && (location.pathname === "/account/favorites" || location.pathname === "/account/notifications")) {
        const list = document.querySelector<HTMLElement>("[data-demo-picked-view]");
        if (list) {
          const picked = list.dataset.demoPickedView;
          delete list.dataset.demoPickedView;
          // A guest can select a prize or notification category before the shared click listener mounts.
          if (!sending && !queued && state.following && !state.paused && !localReview() && remote.seq >= seen &&
              picked && sharedDestination(picked) === url && roomShowsSelectionOrigin(remote)) {
            seen = remote.seq;
            target = null;
            navigating = "";
            lastUrl = remote.url;
            localIntent = true;
          }
        }
      }
      const pickedLedger = visible("#wallet-transaction-list-filters[data-demo-picked-ledger]");
      if (pickedLedger) delete pickedLedger.dataset.demoPickedLedger;
      const pickedGallery = visible(":is([data-activity-gallery],[data-reward-history-rail],[data-order-gallery])[data-demo-picked-gallery]");
      const galleryDetail = pickedGallery?.dataset.demoPickedGallery;
      if (pickedGallery) delete pickedGallery.dataset.demoPickedGallery;
      const entrySectionDetail = takeSavedEntrySectionChoice(remote?.detail);
      const pickedRail = visible("[data-demo-ticket-list][data-demo-picked-entry-ticket]");
      const pickedTicket = pickedRail?.dataset.demoPickedEntryTicket;
      if (pickedRail) delete pickedRail.dataset.demoPickedEntryTicket;
      const navigation = !initialized ? performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined : undefined;
      if (!initialized) {
        handoff = takeNavigationHandoff(handoffKey);
        const confirmed = takeNavigationHandoff(confirmedPageKey);
        const ledgerDetail = remote?.detail?.startsWith("ledger:") ? pickedLedger?.dataset.demoPageDetail : undefined;
        const pickedDetail = entrySectionDetail ?? galleryDetail ?? (ledgerDetail?.startsWith("ledger:") ? ledgerDetail : undefined);
        if ((pickedDetail || pickedTicket) && navigation?.type === "reload" && state.following && !state.paused && !localReview() &&
            panel === "page" && remote?.surface === "page") {
          const reopened = new URL(navigation.name);
          const reopenedUrl = sharedDestination(reopened.pathname + reopened.search + reopened.hash);
          const snapshot = handoff?.view ? handoff : confirmed;
          // A deliberate choice can take the next turn if the room still shows the exact pre-refresh view.
          if (reopenedUrl === remote.url && snapshot?.previous === reopenedUrl &&
              snapshot.view?.seq === remote.seq && snapshot.view.source === remote.source) {
            const changedTicket = Boolean(pickedTicket && reopenedUrl !== url && pickedTicket === ticketOnSameRail(reopenedUrl, new URL(url, location.origin)));
            const changedDetail = url === reopenedUrl && pickedDetail && pickedDetail !== remote.detail &&
              (entrySectionDetail !== undefined || surfaceDetail(panel) === pickedDetail);
            if (changedTicket || changedDetail) {
              initialized = true;
              const detail = changedTicket ? entrySectionDetail ?? remote.detail ?? undefined : pickedDetail;
              if (changedTicket && pickedRail) recoveringTicket = { url, rail: pickedRail, afterSeq: remote.seq };
              if (detail && (changedTicket || entrySectionDetail !== undefined)) followPageSelection(url, detail);
              announceShoppingDestination(url, false, null, detail);
            }
          }
        }
        // WebKit can leave a freshly restored document before its pagehide
        // listener runs. Only reuse a confirmed snapshot for this exact trip.
        if (!handoff && confirmed?.previous && confirmed.view) {
          const copiedPrizeTraversal = navigation?.type === "back_forward" && traversedCopiedPrize(copiedPrizeKey, confirmed.previous, url);
          const copiedPrizeArrival = navigation?.type === "navigate" && navigation.name === location.href &&
            (!document.referrer || new URL(document.referrer).origin !== location.origin) && isCleanPrizeVisit(url);
          if (copiedPrizeTraversal || copiedPrizeArrival) handoff = confirmed;
        }
        if (handoff && url.endsWith("#search-results") && (navigation?.type === "back_forward" || navigation?.type === "reload")) {
          restoreMissingPrize(handoff, url);
        }
      }
      recordConfirmedPage(remote, url, panel);
      if (recoveringTicket) {
        const pickedAgain = !navigation && (pickedTicket || entrySectionDetail);
        if (url !== recoveringTicket.url || !state.following || state.paused || localIntent || editedTicketQuantity ||
            pickedAgain || editingField || localReview()) recoveringTicket = null;
        else if (remote && remote.seq > recoveringTicket.afterSeq) {
          if (remote.source !== source || remote.url !== url || remote.surface !== "page") recoveringTicket = null;
          else {
            const rail = visible("[data-demo-ticket-list]");
            if (rail && rail !== recoveringTicket.rail) {
              // The refreshed rail can appear before its controls are listening.
              // Wait for the read-only preview to reflect the accepted room state.
              recoveringTicket.retryUntil ??= Date.now() + 5000;
              if (!remote.detail || surfaceDetail("page") === remote.detail || Date.now() >= recoveringTicket.retryUntil) {
                recoveringTicket = null;
              } else {
                followPageSelection(url, remote.detail);
              }
            }
          }
        }
      }
      if (closedPrivateReview && !editedTicketQuantity && !leavingFor) {
        localIntent = false;
        pendingTap = lastPulse = null;
        if (state.following && remote?.url === url && remote.surface === panel) target = remote;
      }
      if (!remote || remote.seq >= (lastRoomView.current?.seq ?? 0)) lastRoomView.current = remote;
      if (!remote && lastRemote && state.canLeadInitially && !state.paused) {
        // The last presenter left. Seed the room from this remaining owner's screen.
        publish(url, panel, null);
      }
      if (!seen && !lastRemote && remote?.surface === "page" &&
          state.following && !state.paused && !localReview()) {
        const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
        if (navigation?.type === "reload") {
          const opened = new URL(navigation.name);
          const openedPath = sharedDestination(opened.pathname + opened.search + opened.hash);
          // Restore displayed links only for the same room revision. A verified
          // checkout can also supply its own receipt links before the route changes.
          const savedLinks = handoff?.previous === openedPath && handoff?.view?.seq === remote.seq && handoff.view.source === remote.source
            ? handoff.displayedLinks : undefined;
          const displayedLinks = savedLinks ?? (openedPath === url && !handoff?.view ? displayedCheckoutLinks() : undefined);
          const walletReceipt = opened.pathname === "/account/wallet" && (opened.searchParams.has("rewardId") || opened.searchParams.has("deposit"));
          const savedPrize = opened.pathname === "/account/favorites" && (opened.searchParams.has("share") || opened.searchParams.has("item"));
          const shoppingPanel = opened.pathname.startsWith("/items/") && panel === "info" ||
            opened.pathname === "/browse" && (panel === "filters" || panel === "categories" || panel === "retailers");
          const sameView = !handoff?.view || (handoff.previous === url && handoff.view.seq === remote.seq && handoff.view.source === remote.source);
          if (remote.url === url && opened.pathname === location.pathname && (panel === "updates" || shoppingPanel && sameView)) {
            // These read-only panels can open before the first room snapshot arrives.
            seen = remote.seq;
            lastSurface = "page";
            localIntent = true;
          } else if ((displayedLinks || opened.pathname.startsWith("/items/") || walletReceipt || savedPrize || isOrdersHandoff(opened)) && remote.url === openedPath) {
            reloadedDetail = { opened, view: remote, displayedLinks };
          }
        }
      }
      if (reloadedDetail) {
        const { opened, view: original } = reloadedDetail;
        if (remote?.seq !== original.seq || remote.source !== original.source || !state.following || state.paused || localReview()) {
          reloadedDetail = null;
        } else if (url !== original.url) {
          // The tap can precede the first poll and the route can finish after
          // it. Only the exact return from the still-current detail may lead.
          if (panel === "page" && (reachedShoppingLink(reloadedDetail.displayedLinks, url) || returnedFromDetail(opened, url, original.url))) {
            seen = remote.seq;
            lastUrl = original.url;
            target = null;
            navigating = "";
            localIntent = true;
          }
          reloadedDetail = null;
        }
      }
      lastRemote = remote;
      if (state.view && conflict && state.view.seq >= conflict.seq) conflict = null;
      if (accountReturn && url !== accountReturn.from) {
        const { from, to, fromWalletLink } = accountReturn;
        accountReturn = null;
        if (url === to && state.following && !state.paused && (!fromWalletLink || !remote || remote.url === from)) {
          announceShoppingDestination(url, fromWalletLink ? from : undefined);
        }
      }
      if (!initialized) {
        initialized = true;
        let arrived = false;
        let resumed = false;
        if (handoff) {
          arrived = handoff.url === url;
          resumed = handoff.previous === url;
          // Only follow known links or their recorded return while the room
          // still shows the exact revision this shopper left.
          if (navigation?.type === "back_forward" && handoff.previous && handoff.view &&
              (traversedCopiedPrize(copiedPrizeKey, handoff.previous, url) ||
                traversedShoppingLink(handoff, handoff.previous, url))) {
            resumed = true;
            arrived = remote?.url === handoff.previous && remote.seq === handoff.view.seq &&
              remote.source === handoff.view.source && remote.surface === "page" &&
              state.following && !state.paused && !localReview() && panel === "page";
          }
          if (handoff.view && navigation?.type === "navigate" && handoff.previous) {
            const referring = document.referrer ? new URL(document.referrer) : null;
            let openedShoppingLink = false;
            let copiedPrize = false;
            if (referring?.origin === location.origin) {
              // Browsers omit the fragment from the referrer.
              referring.hash = new URL(handoff.previous, location.origin).hash;
              openedShoppingLink = (reachedShoppingLink(handoff.displayedLinks, url) &&
                sharedDestination(referring.pathname + referring.search + referring.hash) === handoff.previous) ||
                ((referring.pathname.startsWith("/items/") || isOrdersHandoff(referring)) && returnedFromDetail(referring, url, handoff.previous));
            } else if (url !== handoff.previous && navigation.name === location.href) {
              // A public prize link pasted from Messages has no in-app referrer.
              copiedPrize = isCleanPrizeVisit(url);
              openedShoppingLink = copiedPrize;
            }
            if (openedShoppingLink) {
              resumed = true;
              arrived = !!remote && handoff.previous === remote.url && handoff.view.seq === remote.seq &&
                handoff.view.source === remote.source && state.following && !state.paused && !localReview() && panel === "page";
              if (arrived && copiedPrize) {
                // A browser traversal can swap history.state before pagehide.
                try { sessionStorage.setItem(copiedPrizeKey, JSON.stringify({ from: handoff.previous, prize: url, at: Date.now() })); } catch {}
              }
            }
          }
        }
        // A guest joining or a newly paired device can start from the presenter’s current page.
        if ((arrived || (!state.followExistingView && !resumed && navigation?.type !== "reload")) && navigation &&
            new URL(navigation.name).pathname === location.pathname && remote) {
          seen = remote.seq;
        }
        const solo = soloPage.current;
        soloPage.current = null;
        let chosen = solo && solo.start !== url ? url : null;
        if (solo?.submitted?.from === url) chosen = solo.submitted.url;
        // A returning companion can see the remaining tab's new page even if
        // it was chosen just before the room poll. A newer friend's move wins.
        const roomUnchanged = !remote || remote.source === source ||
          (remote.seq === solo?.view?.seq && remote.source === solo.view.source);
        if (chosen && chosen !== remote?.url && roomUnchanged && state.following && state.canLeadInitially &&
            !state.paused && !localReview() && !isAccountRefreshHeld()) {
          seen = Math.max(seen, remote?.seq ?? 0);
          publish(chosen, chosen === url ? panel : "page", null);
        } else if ((arrived || (state.canLeadInitially && (!remote || !state.following))) &&
            (!solo || (!state.paused && !localReview()))) publish(url, panel, null);
      }
      // Re-establish the current page if a visitor joins after the previous
      // view expired during a long idle period.
      if (
        !remote &&
        Date.now() - lastSharedAt > 19 * 60_000 &&
        state.canLeadInitially &&
        !sending &&
        !queued &&
        !state.paused
      ) {
        lastSharedAt = Date.now();
        publish(url, panel, null);
      }
      const detail = surfaceDetail(panel);
      const moved = lastUrl !== url || lastSurface !== panel || lastDetail !== detail;
      lastDetail = detail;
      // Opening a private review doesn't change the shared selection. Sending its
      // old snapshot here could race a friend's edit made at the same moment.
      if (pendingTap && localReview()) {
        const offerReview = !moved && detail?.startsWith("pc1:") && !pendingTap.mark.startsWith("buy");
        const entryReview = url.startsWith("/items/") && document.querySelector("dialog[data-demo-review]") &&
          !readEntrySelectionMark(pendingTap.mark) && !pendingTap.mark.startsWith("need");
        if (offerReview || entryReview) {
          pendingTap = null;
          localIntent = false;
        }
      }
      const committedTicket = editedTicketQuantity !== null && location.pathname.startsWith("/account/entries/") &&
        detail?.split("~").includes(editedTicketQuantity);
      const committedAmount = (editedFundingDetail !== undefined && editedFundingDetail === detail || committedTicket) &&
        panel === "page" && !localReview() && state.following && !state.paused;
      editedFundingDetail = undefined;
      editedTicketQuantity = null;
      // Closing a followed note or order consumes a browser history step. An
      // echo can overwrite the next page the person leading has already opened.
      const historyDetail = isPostcardView(detail) || (location.pathname === "/account/orders" && detail?.startsWith("order-page:"));
      const followedHistoryDetail = historyDetail && remote && remote.detail === detail &&
        remote.source !== source && remote.url === url && remote.surface === panel;
      if (pendingTap || (localIntent && moved && !followedHistoryDetail) || committedAmount) {
        if (committedAmount && pendingTap?.mark.startsWith("fund")) pendingTap = null;
        if (pendingTap) {
          lastPulse = pendingTap;
          pulseTime = Date.now();
        }
        // A committed wallet amount or ticket count can race the other screen's older view.
        // Retry the public choice once. A confirmation and its approval stay local.
        if (committedAmount) seen = Math.max(seen, remote?.seq ?? 0);
        publish(url, panel, pendingTap ?? (!committedAmount && Date.now() - pulseTime < 1200 ? lastPulse : null), detail, committedAmount);
        pendingTap = null;
        lastUrl = url;
        lastSurface = panel;
      }
      if (!sending && !queued && remote && remote.seq > seen) {
        const skipped = seen > 0 && remote.seq > seen + 1;
        seen = remote.seq;
        lastSharedAt = Date.now();
        if (state.following && remote.source !== source && sharedDestination(remote.url) === remote.url) {
          if (mirroredClose && remote.url !== mirroredClose.url) mirroredClose = null;
          if (!state.paused && !localReview() && remote.detail?.startsWith("pc1:") &&
              remote.detail !== detail && (skipped || remote.mark === "choices" || target)) showWaiting();
          target = remote;
          // Mobile has the same deposit in Payment deposits, without the weekly chart.
          let address = new URL(remote.url, location.origin);
          // An already-open tab on the previous release can still send the
          // old credit alongside the new receipt. The explicit section wins.
          if (address.pathname === "/account/wallet" && (address.searchParams.has("transaction") || address.searchParams.has("deposit")) &&
              (address.hash === "#weekly-deposit-heading" || address.hash === "#payment-deposits")) {
            const weekly = address.hash === "#weekly-deposit-heading";
            const receipt = address.searchParams.get(weekly ? "weeklyDeposit" : "depositRow");
            address = walletDepositSelection(address.href, weekly ? "weekly" : "deposits", receipt ?? undefined);
            const cleaned = sharedDestination(address.pathname + address.search + address.hash);
            if (cleaned) target = { ...remote, url: cleaned };
          }
          if (address.pathname === "/account/wallet" && (address.searchParams.has("depositWeek") || address.hash === "#weekly-deposit-heading") &&
              !["weeklyDeposit", "transaction", "depositRow", "deposit"].some(key => address.searchParams.has(key))) {
            const desktop = window.matchMedia("(min-width: 1024px)").matches;
            if (!desktop) address.searchParams.set("panel", "deposits");
            address.hash = desktop ? "weekly-deposit-heading" : "payment-deposits";
            const mapped = sharedDestination(address.pathname + address.search + address.hash);
            if (mapped) target = { ...remote, url: mapped };
          }
          const week = address.searchParams.get("weeklyDeposit");
          if (week && address.pathname === "/account/wallet" && address.hash === "#weekly-deposit-heading" &&
              !window.matchMedia("(min-width: 1024px)").matches && !address.searchParams.has("transaction")) {
            const row = sharedDestination(mobileWeeklyReceiptPath(week, address.searchParams.get("depositWeek"), address.href));
            if (row) target = { ...remote, url: row };
          }
          navigating = "";
          pickerOpenStarted = 0;
          localIntent = false;
          waitingSince ||= Date.now();
        }
      }
      const purchaseSnapshot = target?.surface === "page" && target.url.startsWith("/account/purchase-options/") && target.detail?.startsWith("pc1:");
      const sameCheckout = purchaseSnapshot && target?.url === url;
      const reviewing = localReview();
      const focused = document.activeElement;
      const editing = editingField === focused || isOfflineSharedSearchEditor(focused) ? focused : null;
      // A checked deposit box is a completed choice. Let the checkout receive
      // revised prices so it can immediately clear approval for the old amount.
      const holdingInput = editing && !(sameCheckout && editing.matches('input[type="checkbox"]'));
      const holdingReview = (reviewing || Boolean(document.querySelector(walletPicker))) &&
        (!sameCheckout || holdingInput || Boolean(document.querySelector(privateDialog)));
      const editingPicker = editing && (panel === "filters" || panel === "categories" || panel === "retailers") &&
        editing.closest("dialog[open]:not([data-demo-refine])");
      const holdingOfflineFilters = panel === "filters" && Boolean(visible("dialog[open] form[data-demo-offline-filters]"));
      // Closing demo tools can consume a history step while the friend's route is
      // still loading, including immediately after a new desktop connects.
      const demoToolsOpen = document.getElementById("personal-demo-panel");
      if (target && (holdingReview || (demoToolsOpen && (state.paused || target.url !== url)) ||
          ((editingPicker || holdingOfflineFilters) && target.url !== url))) reviewPage = url;
      if (
        !target ||
        !state.following ||
        state.paused || holdingReview || holdingInput || holdingOfflineFilters ||
        (Date.now() < cardReceiptUntil && location.pathname === "/account/wallet") ||
        (isAccountRefreshHeld() && !sameCheckout)
      ) {
        stopWaiting();
        lastUrl = url;
        lastSurface = panel;
        return;
      }
      const destination = new URL(target.url, location.origin);
      // A presenter can already be on this ticket when a guest undoes a hold.
      // Reopening its ordinary overview would erase the guest's just-confirmed refund.
      if (target.surface === "page" && target.url !== url && destination.pathname === location.pathname &&
          !destination.searchParams.has("review") && destination.hash === "#entry-details-intro" &&
          document.querySelector("[data-demo-local-undo]")) {
        stopWaiting();
        return;
      }
      waitingSince ||= Date.now();
      if (Date.now() - waitingSince >= 850 && !localReview() && !announced) showWaiting();
      const browse = destination.searchParams.get("rewardBrowse");
      const reward = destination.searchParams.get("reward");
      if (destination.pathname === "/account/wallet" && browse && reward) rememberResultOrigin(reward, browse);
      if (target.url !== url) {
        // A cross-page navigation can finish with the previous fragment still attached.
        // Check the landed address even while waiting for that same navigation.
        const alertSettingsVisit = destination.pathname === "/account/notifications" &&
          (destination.hash === "#alert-settings" || location.hash === "#alert-settings" && destination.hash === "#notification-tickets-filters");
        // These wallet panels share one document. Routing through a cached wallet page
        // can append its old fragment to the new one and open the wrong card panel.
        const walletCardPanel = destination.pathname === "/account/wallet" && destination.searchParams.get("view") === "history" &&
          ["#payment-methods", "#wallet-add-card", "#add-card", "#add-funds", "#funding-amount"].includes(destination.hash);
        if (panel === "page" && location.hash !== destination.hash &&
            (!destination.hash || navigating === target.url || alertSettingsVisit || walletCardPanel) &&
            sharedDestination(location.pathname + location.search) === destination.pathname + destination.search) {
          const oldURL = location.href;
          const landed = new URL(oldURL);
          landed.hash = destination.hash;
          replaceHistoryUrl(landed.href);
          window.dispatchEvent(new HashChangeEvent("hashchange", { oldURL, newURL: landed.href }));
          return;
        }
        if (navigating !== target.url) {
          navigating = target.url;
          navigateStarted = Date.now();
          // The same ledger stays mounted below a deposit receipt. On Back its
          // selected row may match even while the guest is looking at the balance.
          ledgerReturnDestination = !target.mark && location.pathname === "/account/wallet" &&
            location.hash === "#purchase-deposit" && destination.pathname === "/account/wallet" &&
            destination.searchParams.get("view") === "history" && ["", "#balance", "#transactions"].includes(destination.hash)
            ? target.url : null;
          if (panel === "page" && location.pathname === "/account/wallet" && document.getElementById("wallet-transaction-list")) {
            window.dispatchEvent(new CustomEvent(followLedgerLink, { detail: target.url }));
          }
          if (panel === "filters" || panel === "categories" || panel === "retailers") {
            const accepted = !window.dispatchEvent(new CustomEvent("zl-demo-leave-browse-panel", { detail: target.url, cancelable: true }));
            if (accepted) return;
          }
          if (panel === "info" && target.surface === "page" && location.pathname.startsWith("/items/") &&
              ["/free-entry", "/terms", "/account/wallet"].includes(destination.pathname)) {
            const dialog = visible("dialog[open] button[data-demo-close-info]")?.closest("dialog");
            const sharedUrl = target.url;
            const link = Array.from(dialog?.querySelectorAll<HTMLAnchorElement>("a[href]") ?? []).find(anchor =>
              anchor.origin === location.origin && (!anchor.target || anchor.target === "_self") && !anchor.hasAttribute("download") &&
              anchor.getClientRects().length && sharedDestination(anchor.pathname + anchor.search + anchor.hash) === sharedUrl);
            if (link) {
              // Following the actual instructions link preserves this guest's dialog,
              // selected prize and return focus in the previous history entry.
              link.click();
              return;
            }
          }
          if (panel !== "page") releaseDialogStepsForNavigation();
          closeFollowedSurface(panel);
          const ticket = panel === "page" ? ticketOnSameRail(url, destination) : undefined;
          if (ticket && !window.dispatchEvent(new CustomEvent("zl-demo-follow-entry-ticket", { detail: ticket, cancelable: true }))) return;
          if (location.pathname === "/account/favorites" && destination.pathname === location.pathname) {
            const handled = !window.dispatchEvent(new CustomEvent("zl-demo-follow-favorite", { detail: target.url, cancelable: true }));
            if (!handled) router.push(target.url);
          } else if (panel !== "page" || destination.pathname + destination.search === location.pathname + location.search) {
            router.replace(target.url);
          } else {
            rememberFollowedProduct(destination);
            router.push(target.url);
          }
        } else if (Date.now() - navigateStarted > 8000) {
          target = null;
          navigating = "";
          stopWaiting();
        }
        return;
      }
      if (navigating === target.url && !target.detail && destination.pathname === "/browse" && destination.hash.startsWith("#grocery-idea-")) {
        const card = document.getElementById(destination.hash.slice(1));
        if (card) {
          card.scrollIntoView?.({ block: "nearest", inline: "nearest", behavior: "instant" });
          revealBelowHeader(card);
          card.focus({ preventScroll: true });
        }
      }
      navigating = "";
      // A same-page router update can set the fragment without notifying the wallet.
      if (destination.pathname === "/account/wallet" && target.surface === "page" &&
          location.hash === destination.hash && target.seq !== walletPanelSeq) {
        const hash = destination.hash;
        const manager = document.getElementById("funding-manage-cards");
        const expanded = manager?.getAttribute("aria-expanded");
        if ((hash === "#payment-methods" && document.querySelector("#payment-methods[hidden]")) ||
            (hash === "#add-card" && expanded === "false") ||
            ((hash === "#add-funds" || hash === "#funding-amount") && expanded === "true")) {
          walletPanelSeq = target.seq;
          window.dispatchEvent(new HashChangeEvent("hashchange"));
          return;
        }
      }
      if (purchaseSnapshot && target.detail) {
        const delivered = !window.dispatchEvent(new CustomEvent(FOLLOW_PURCHASE_CHOICE, { detail: target.detail.replace(/:info$/, ""), cancelable: true }));
        const offerInfo = visible("button[data-demo-offer-details]");
        if (offerInfo && !localReview() && (offerInfo.getAttribute("aria-expanded") === "true") !== target.detail.endsWith(":info")) offerInfo.click();
        if (!delivered && Date.now() - waitingSince < 8000) return;
      }
      const pageSelection = target.surface === "info" ? target.productSelection
        : target.surface === "page" && panel === "page" && !purchaseSnapshot ? target.detail : undefined;
      const revealReturnedRow = ledgerReturnDestination === target.url && pageSelection?.startsWith("ledger:") &&
        pageSelection.includes("~") && visible("#wallet-transaction-list-filters");
      if (pageSelection && (revealReturnedRow || (panel === "page" ? detail : surfaceDetail("page")) !== pageSelection)) {
        if (revealReturnedRow) ledgerReturnDestination = null;
        if (!/^(?:social|crew|funding):/.test(pageSelection)) clearPageChoice();
        followPageSelection(target.url, pageSelection);
        if (Date.now() - waitingSince < 3500) return;
      }
      const targetPanel = target.surface;
      if (targetPanel === "page" && panel !== "page" && target.detail && !purchaseSnapshot && panel !== "cards") {
        closeFollowedSurface(panel);
        return;
      }
      if (targetPanel === "filters" && target.detail && (panel === "categories" || panel === "filters")) {
        const scope = target.detail.split("~")[1] ?? null;
        const currentScope = visible("dialog[open][data-demo-refine]")?.dataset.demoRefine ?? null;
        if (scope !== currentScope) {
          window.dispatchEvent(new CustomEvent("zl-demo-follow-refine", { detail: scope }));
          if (Date.now() - waitingSince < 3500) return;
        }
      }
      if (targetPanel === "cards" && panel !== "cards" && !visible("button[data-demo-reveal-cards]")) {
        if (!pickerOpenStarted) pickerOpenStarted = Date.now();
        if (Date.now() - pickerOpenStarted < 3500) return;
      }
      if (targetPanel === "updates" && target.detail && (panel !== "updates" || target.detail !== detail)) {
        if (!pickerOpenStarted) {
          pickerOpenStarted = Date.now();
          window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT));
        }
        window.dispatchEvent(new CustomEvent("zl-demo-follow-notice", { detail: target.detail }));
        if (Date.now() - pickerOpenStarted < 10000) return;
      }
      if (panel === "info" && targetPanel === "info" && detail !== (target.detail ?? undefined)) {
        closeFollowedSurface(panel);
        return;
      }
      if (panel !== targetPanel) {
        const browsingMode = panel === "categories" || panel === "retailers";
        const targetMode = targetPanel === "categories" || targetPanel === "retailers";
        if (!(browsingMode && targetMode)) {
          closeFollowedSurface(panel);
          if (target.surface !== "page" && target.surface !== "updates" && (target.surface === "cards" || !pickerOpenStarted)) {
            if (target.surface === "cards") visible("button[data-demo-reveal-cards]")?.click();
            else if (target.surface === "info") visible('button[data-demo-product-info="' + (target.detail === "entry-details" || target.detail === "fulfillment" ? target.detail : "product") + '"]')?.click();
            else visible(disclosures[target.surface][0])?.click();
            if (targetMode) pickerOpenStarted = Date.now();
          }
        }
        if (targetMode) {
          const choice = visible('dialog[open] button[data-demo-picker-mode="' + targetPanel + '"]');
          if (choice?.getAttribute("aria-pressed") === "false") choice.click();
          if (!choice && pickerOpenStarted && Date.now() - pickerOpenStarted < 1200) return;
        }
      }
      if (targetPanel === "info" && surface() !== "info" && Date.now() - waitingSince < 3500) return;
      if (targetPanel === "retailers" && target.detail && detail !== target.detail) {
        if (surface() === "retailers") window.dispatchEvent(new CustomEvent("zl-demo-follow-retailers", { detail: target.detail }));
        if (Date.now() - waitingSince < 3500) return;
      }
      if (targetPanel === "filters" && target.detail && target.detail !== detail) {
        const form = visible("dialog[open] form[data-demo-filter-draft]");
        form?.dispatchEvent(new CustomEvent("zl-demo-follow-filters", { detail: target.detail.split("~")[0] }));
        if (Date.now() - waitingSince < 3500) return;
      }
      if (targetPanel === "categories" && (target.detail ?? undefined) !== detail) {
        const category = target.detail === "all-categories" ? "" : target.detail ?? null;
        window.dispatchEvent(new CustomEvent("zl-demo-follow-category", { detail: category }));
        if (!pickerOpenStarted) pickerOpenStarted = Date.now();
        if (Date.now() - pickerOpenStarted < 2000) return;
      }
      const short = /^(need|buy)([1-9]\d{0,15})$/.exec(target.mark);
      if (short) {
        state.onShortfall(short[1] === "need" ? "entry" : "purchase", Number(short[2]));
      } else if (target.mark === "addfunds" && destination.pathname === "/account/wallet" && location.hash === "#add-funds") {
        // The other screen may already have this address while reading its balance.
        window.dispatchEvent(new HashChangeEvent("hashchange"));
      } else if (/^fund[1-9]\d{2,15}$/.test(target.mark) && target.url.startsWith("/account/wallet")) {
        state.onFundingReview?.(Number(target.mark.slice(4)));
      } else if (target.url.startsWith("/items/")) {
        const selection = readEntrySelectionMark(target.mark);
        if (selection && surfaceDetail("page")?.split("~").includes(target.mark)) state.onEntrySelection?.(selection.quantity, selection.totalCents);
        else if (target.mark) paint(target);
      } else if (target.mark && target.mark !== "choices") paint(target);

      target = null;
      reviewPage = null;
      stopWaiting();
      lastUrl = url;
      lastSurface = surface();
    }
    window.addEventListener("zl-demo-page-detail-edited", pageDetailEdited);
    window.addEventListener(SHARED_PURCHASE_RESULT, committedPurchaseResult);
    window.addEventListener(SHARED_SHOPPING_DESTINATION, openShoppingDestination);
    window.addEventListener(DEMO_FUNDING_CONTINUATION, expectAccountReturn);
    window.addEventListener(DEMO_REVIVE_CONTINUATION, expectAccountReturn);
    window.addEventListener(PRODUCT_SHARE_EVENT, openedPrivateShare);
    window.addEventListener("zl-demo-funding-review", fundingReview);
    window.addEventListener(CARD_SAVE_CONFIRMED, cardSaved);
    window.addEventListener(SHARED_ENTRY_SELECTION, entrySelection);
    window.addEventListener(PURCHASE_CHOICE_EDITED, editedChoice);
    window.addEventListener(SHARED_FUNDING_SHORTFALL, shortfall);
    document.addEventListener("click", click, true);
    document.addEventListener("keydown", key, true);
    document.addEventListener("input", edit, true);
    document.addEventListener("focusout", blur, true);
    window.addEventListener("popstate", back);
    window.addEventListener("pagehide", pagehide);
    const interval = setInterval(tick, 150);
    return () => {
      live = false;
      clearInterval(interval);
      clearTimeout(timer);
      clearTimeout(dismissTimer);
      setCatchingUp(null);
      window.removeEventListener("zl-demo-page-detail-edited", pageDetailEdited);
      window.removeEventListener(SHARED_PURCHASE_RESULT, committedPurchaseResult);
      window.removeEventListener(SHARED_SHOPPING_DESTINATION, openShoppingDestination);
      window.removeEventListener(DEMO_FUNDING_CONTINUATION, expectAccountReturn);
      window.removeEventListener(DEMO_REVIVE_CONTINUATION, expectAccountReturn);
      window.removeEventListener(PRODUCT_SHARE_EVENT, openedPrivateShare);
      window.removeEventListener("zl-demo-funding-review", fundingReview);
      window.removeEventListener(CARD_SAVE_CONFIRMED, cardSaved);
      window.removeEventListener(SHARED_ENTRY_SELECTION, entrySelection);
      window.removeEventListener(PURCHASE_CHOICE_EDITED, editedChoice);
      window.removeEventListener(SHARED_FUNDING_SHORTFALL, shortfall);
      document.removeEventListener("click", click, true);
      document.removeEventListener("keydown", key, true);
      document.removeEventListener("input", edit, true);
      document.removeEventListener("focusout", blur, true);
      window.removeEventListener("popstate", back);
      window.removeEventListener("pagehide", pagehide);
    };
  }, [code, router, send, readRoomView, standby, walletId]);
  return catchingUp && following && !paused ? createPortal(
    <div role="status" data-state={catchingUp} className={styles.catchUp}><span aria-hidden="true">↻</span>Catching up to your friend’s screen…</div>,
    document.body,
  ) : null;
}
