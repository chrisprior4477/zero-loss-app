import { sharedDestination, type DemoView } from "./shared-view";

const siteHeader = "header[data-menu-layout]:not([data-menu-preview])";
export const headerShoppingLinks = `${siteHeader} :is(a[href="/"], a[href="/browse"], a[href^="/browse?"])`;
const headerHandoffLinks = `${headerShoppingLinks}, ${siteHeader} a[data-demo-journey-link]:is([href^="/account/wallet"], [href^="/account/entries"])`;

type ShoppingHandoff = {
  code: string;
  from: string;
  view: Pick<DemoView, "seq" | "source"> | null;
  expires: number;
  destination?: string;
};

// Keep the first shared destination in this tab while the new wallet shell mounts.
let pending: ShoppingHandoff | null = null;
const privateExitKey = "zl-private-demo-shopping-exit";
type PrivateShoppingExit = { walletId: string; destination: string; expires: number };
let privateExit: PrivateShoppingExit | null = null;
let checkedPrivateArrival: PerformanceNavigationTiming | undefined;

export function isDemoAuthPage(path: string) {
  return /^\/(login|signup|auth|reset-password|forgot-password)(\/|$)/.test(path);
}

export function isPrivateShoppingPage(path: string) {
  return isDemoAuthPage(path) || path === "/contact/product-request" || path === "/support" || path === "/account/crew";
}

function activeHandoff() {
  if (pending && pending.expires < Date.now()) clearShoppingHandoff();
  return pending;
}

function chosenShoppingDestination(event: MouseEvent, selector: string) {
  if (!navigator.onLine || event.defaultPrevented || !event.isTrusted || event.button !== 0 ||
      event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !(event.target instanceof Element)) return null;
  const link = event.target.closest<HTMLAnchorElement>("a[href]");
  if (!link?.matches(selector) || link.origin !== location.origin || link.hasAttribute("download") ||
      (link.target && link.target.toLowerCase() !== "_self")) return null;
  return sharedDestination(link.pathname + link.search + link.hash);
}

export function chosenPrivateShoppingDestination(event: MouseEvent) {
  let links = headerHandoffLinks;
  if (location.pathname === "/contact/product-request") links += ", #product-request > a[href]";
  if (location.pathname === "/support") links += ', #report-problem a[href], nav[aria-label="Support navigation"] a[href]';
  if (location.pathname === "/account/crew") links += ', main a:is([href^="/items/"], [href^="/account/entries"], [href^="/account/wallet"], [href^="/account/favorites"])';
  return chosenShoppingDestination(event, links);
}

function recordHeaderChoice(event: MouseEvent) {
  const handoff = activeHandoff();
  if (!handoff) return;
  const destination = chosenShoppingDestination(event, headerHandoffLinks);
  if (destination) handoff.destination = destination;
}

export function rememberPrivateShoppingExit(walletId: string, href: string | null) {
  if (!href || !navigator.onLine || !isPrivateShoppingPage(location.pathname)) return;
  const destination = sharedDestination(href);
  if (!destination) return;
  privateExit = { walletId, destination, expires: Date.now() + 15_000 };
  // A native search submission can load a new document. Only its public destination travels.
  try { sessionStorage.setItem(privateExitKey, JSON.stringify(privateExit)); } catch {}
}

export function clearPrivateShoppingExit() {
  privateExit = null;
  try { sessionStorage.removeItem(privateExitKey); } catch {}
}

export function takePrivateShoppingExit(walletId: string, url: string) {
  const nativeExit = takeNativePrivateShoppingExit();
  let saved = privateExit;
  if (!saved) try { saved = JSON.parse(sessionStorage.getItem(privateExitKey) ?? "null"); } catch {}
  if (!saved) return nativeExit;
  clearPrivateShoppingExit();
  if (saved.walletId !== walletId || typeof saved.destination !== "string" ||
      !Number.isFinite(saved.expires) || saved.expires < Date.now()) return false;
  return saved.destination === url ||
    (saved.destination.startsWith("/browse?q=") && url === saved.destination + "#search-results");
}

function takeNativePrivateShoppingExit() {
  if (!document.referrer) return false;
  const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
  if (navigation?.type !== "navigate" || navigation.redirectCount > 0 || navigation === checkedPrivateArrival) return false;
  // Browser Back can remount the shared view in this same document.
  checkedPrivateArrival = navigation;
  const arrival = new URL(navigation.name);
  if (arrival.pathname !== location.pathname || arrival.search !== location.search) return false;
  const referrer = new URL(document.referrer);
  if (referrer.origin !== location.origin || !isPrivateShoppingPage(referrer.pathname)) return false;
  if (/^\/(?:|browse|account\/(?:wallet|entries))$/.test(arrival.pathname)) return true;
  if (referrer.pathname === "/support") return arrival.pathname === "/faq" || arrival.pathname === "/account/orders";
  if (referrer.pathname === "/account/crew") return arrival.pathname.startsWith("/items/") ||
    arrival.pathname.startsWith("/account/entries/") || arrival.pathname === "/account/favorites";
  return referrer.pathname === "/contact/product-request" &&
    (arrival.pathname === "/faq" || arrival.pathname.startsWith("/rewards/"));
}

export function startShoppingHandoff(code: string, view: DemoView | null) {
  clearShoppingHandoff();
  const from = sharedDestination(location.pathname + location.search + location.hash);
  if (!from) return;
  pending = { code, from, view: view && { seq: view.seq, source: view.source }, expires: Date.now() + 15_000 };
  window.addEventListener("click", recordHeaderChoice, true);
}

export function clearShoppingHandoff() {
  if (pending) window.removeEventListener("click", recordHeaderChoice, true);
  pending = null;
}

export function isShoppingHandoffPending(code: string) {
  return activeHandoff()?.code === code;
}

export function deferShoppingSearch(href: string) {
  const handoff = activeHandoff();
  if (!handoff) return false;
  const from = sharedDestination(location.pathname + location.search + location.hash);
  const destination = sharedDestination(href);
  if ((handoff.from !== from && handoff.destination !== from) || !destination?.startsWith("/browse?") ||
      !new URL(destination, location.origin).searchParams.has("q")) return false;
  handoff.destination = destination;
  return true;
}

export function takeShoppingHandoff(code: string, url: string, view: DemoView | null) {
  const handoff = activeHandoff();
  if (!handoff || handoff.code !== code) return null;
  clearShoppingHandoff();
  const sameView = handoff.view?.seq === view?.seq && handoff.view?.source === view?.source;
  const destination = handoff.destination && sameView && (url === handoff.from || url === handoff.destination) ? handoff.destination : null;
  return { destination };
}
