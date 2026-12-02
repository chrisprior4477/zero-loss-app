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

function activeHandoff() {
  if (pending && pending.expires < Date.now()) clearShoppingHandoff();
  return pending;
}

function recordHeaderChoice(event: MouseEvent) {
  const handoff = activeHandoff();
  if (!handoff || !navigator.onLine || event.defaultPrevented || !event.isTrusted || event.button !== 0 ||
      event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !(event.target instanceof Element)) return;
  const link = event.target.closest<HTMLAnchorElement>("a[href]");
  if (!link?.matches(headerHandoffLinks) || link.origin !== location.origin || link.hasAttribute("download") ||
      (link.target && link.target.toLowerCase() !== "_self")) return;
  const destination = sharedDestination(link.pathname + link.search + link.hash);
  if (destination) handoff.destination = destination;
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
