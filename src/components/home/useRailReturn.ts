"use client";

import { useLayoutEffect, type RefObject } from "react";
import { revealBelowHeader } from "@/lib/account/landing-position";
import { clearPageChoice } from "@/lib/personal-demo/page-choice";

const stateKey = "zeroLossShoppingRows";
type Position = { left: number; anchor: string | null; inset: number; focusHref?: string };
type Bookmark = { path: string; rows: Record<string, Position> };
const choiceReturns: Record<string, { hash: string; param: string }> = {
  "dollar-choice": { hash: "#dollar-choice-title", param: "choice-prize" },
  "everyday-upgrade": { hash: "#dollar-choice-light-title", param: "upgrade-prize" },
};

function bookmark(): Bookmark | null {
  const value = window.history.state?.[stateKey];
  return value && value.path === window.location.pathname + window.location.search && value.rows && typeof value.rows === "object" ? value : null;
}

/** Keep each row in this history entry, including touch scrolling and browser Back. */
export function useRailReturn(ref: RefObject<HTMLDivElement | null>, id: string) {
  useLayoutEffect(() => {
    const track = ref.current;
    if (!track) return;
    let path = window.location.pathname + window.location.search;
    let saving: ReturnType<typeof setTimeout> | undefined;
    let frame = 0;
    let restoring = false;
    // Marketplace has its own multi-card column handling. The other shopping
    // rows each show one category, product or reward brand per card.
    const sharesCards = ["categories", "ending-soon", "popular-rewards", "dollar-choice", "everyday-upgrade", "grocery-easy", "grocery-occasion"].includes(id);
    let choosingCard = false;
    let tabbing = false;
    let focusHref: string | undefined;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const children = () => Array.from(track.children).filter((child): child is HTMLElement => child instanceof HTMLElement);
    const links = (child: HTMLElement) => child.matches("a[href]") ? [child] : Array.from(child.querySelectorAll("a[href]"));
    const cardKey = (child: HTMLElement) => {
      if (child.dataset.groceryIdea) return child.dataset.groceryIdea;
      const link = links(child)[0] as HTMLAnchorElement | undefined;
      if (!link) return null;
      if (id === "categories" && link.pathname === "/browse") {
        const params = new URLSearchParams(link.search);
        return params.get("category") ?? params.get("sort") ?? "all";
      }
      return /^\/(?:items|rewards)\/([a-z0-9-]+)$/.exec(link.pathname)?.[1] ?? null;
    };
    const insetLeft = () => parseFloat(getComputedStyle(track).paddingLeft) || 0;
    function mostlyVisible(card: HTMLElement, bounds: DOMRect) {
      const rect = card.getBoundingClientRect();
      const visible = Math.min(rect.right, bounds.right) - Math.max(rect.left, bounds.left);
      return visible > 0 && visible >= Math.min(rect.width, bounds.width) / 2;
    }
    function presentCard(card?: HTMLElement) {
      const key = card && cardKey(card);
      if (!track || !key) return;
      clearPageChoice();
      track.dataset.demoChosenDetail = "rail:" + id + ":" + key;
      window.dispatchEvent(new Event("zl-demo-page-detail-edited"));
    }
    function onFocus(event: FocusEvent) {
      if (!tabbing || !(event.target instanceof HTMLElement)) return;
      const target = event.target;
      const card = children().find(child => child.contains(target));
      if (card && (card === target || links(card).includes(target))) presentCard(card);
    }
    function endTab() { tabbing = false; }
    function followCard(event: Event) {
      const detail = (event as CustomEvent<string>).detail;
      if (!track || !detail?.startsWith("rail:" + id + ":")) return;
      const key = detail.split(":")[2];
      const card = children().find(child => cardKey(child) === key);
      if (!card) return;
      stopRestoring();
      choosingCard = false;
      endTab();
      clearPageChoice();
      track.dataset.demoChosenDetail = detail;
      track.scrollLeft += card.getBoundingClientRect().left - track.getBoundingClientRect().left - insetLeft();
      if (track.contains(document.activeElement) && !card.contains(document.activeElement)) {
        const target = card.matches("a[href],button") ? card : links(card)[0];
        if (target instanceof HTMLElement) target.focus({ preventScroll: true });
      }
      revealBelowHeader(card);
    }
    function save() {
      clearTimeout(saving);
      if (restoring || !track || !track.clientWidth || path !== window.location.pathname + window.location.search) return;
      const bounds = track.getBoundingClientRect();
      if (choosingCard) {
        choosingCard = false;
        presentCard(children().find(child => mostlyVisible(child, bounds)));
      }
      const first = children().find(child => child.getBoundingClientRect().right > bounds.left);
      const position: Position = { left: track.scrollLeft, anchor: first ? links(first)[0]?.getAttribute("href") ?? null : null, inset: first ? first.getBoundingClientRect().left - bounds.left : 0, focusHref };
      try {
        window.history.replaceState({ ...window.history.state, [stateKey]: { path, rows: { ...bookmark()?.rows, [id]: position } } }, "");
      } catch { /* A restricted history API must never block product navigation. */ }
    }
    function stopRestoring() {
      restoring = false;
      cancelAnimationFrame(frame);
      timers.splice(0).forEach(clearTimeout);
    }
    function gesture(event: Event) {
      stopRestoring();
      tabbing = sharesCards && event instanceof KeyboardEvent && event.key === "Tab";
      choosingCard = sharesCards && !tabbing && event.target instanceof Node && Boolean(track?.parentElement?.contains(event.target));
    }
    function restore() {
      stopRestoring();
      const brand = id === "popular-rewards" && window.location.hash === "#popular-rewards"
        ? new URLSearchParams(window.location.search).get("reward-brand") : null;
      const retailer = brand && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(brand) ? `/rewards/${brand}` : null;
      if (brand !== null && track?.clientWidth && !children().some(child => links(child).some(link => link.getAttribute("href") === retailer))) {
        const url = new URL(window.location.href);
        url.searchParams.delete("reward-brand");
        window.history.replaceState(window.history.state, "", url);
        path = url.pathname + url.search;
        const heading = document.getElementById("popular-rewards-heading");
        if (heading) {
          heading.focus({ preventScroll: true });
          revealBelowHeader(heading);
        }
        return;
      }
      const prize = id === "ending-soon" && window.location.hash === "#ending-soon"
        ? new URLSearchParams(window.location.search).get("ending-prize") : null;
      const prizeAnchor = prize && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(prize)
        ? `/items/${prize}?from=${encodeURIComponent(`/?ending-prize=${prize}#ending-soon`)}` : null;
      const marketplacePrize = id === "marketplace" && window.location.hash === "#marketplace-mosaic-title"
        ? new URLSearchParams(window.location.search).get("marketplace-prize") : null;
      const marketplaceAnchor = marketplacePrize && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(marketplacePrize)
        ? `/items/${marketplacePrize}?from=${encodeURIComponent(`/?marketplace-prize=${marketplacePrize}#marketplace-mosaic-title`)}` : null;
      const choice = choiceReturns[id];
      const chosen = choice && window.location.hash === choice.hash ? new URLSearchParams(window.location.search).get(choice.param) : null;
      const item = chosen && /^[a-z0-9-]+$/.test(chosen) ? `/items/${chosen}` : null;
      const anchorHref = retailer ?? prizeAnchor ?? marketplaceAnchor ?? item;
      const saved = bookmark()?.rows[id] ?? (anchorHref ? { left: 0, anchor: anchorHref, inset: 4 } : null);
      if (!saved || !Number.isFinite(saved.left) || saved.left < 0 || !Number.isFinite(saved.inset)) return;
      restoring = true;
      let focused = false;
      const align = () => {
        if (!restoring || !track?.clientWidth) return;
        const anchor = typeof saved.anchor === "string" ? children().find(child => links(child).some(link => {
          const href = link.getAttribute("href");
          return href === saved.anchor || Boolean(item && saved.anchor === item && href?.split("?")[0] === item);
        })) : null;
        const left = anchor ? track.scrollLeft + anchor.getBoundingClientRect().left - track.getBoundingClientRect().left - saved.inset : saved.left;
        track.scrollLeft = Math.max(0, Math.min(left, track.scrollWidth - track.clientWidth));
        if (retailer && !focused) {
          const bounds = track.getBoundingClientRect();
          const cards = children();
          const original = cards.find(child => child.getAttribute("href") === retailer);
          const link = original && mostlyVisible(original, bounds) ? original : cards.find(child => mostlyVisible(child, bounds));
          if (link?.getClientRects().length) { link.focus({ preventScroll: true }); focused = true; }
        }
        const active = document.activeElement;
        if (!retailer && (!focused || saved.focusHref) && (active === document.body || active?.id === "main-content")) {
          const link = saved.focusHref
            ? Array.from(track.querySelectorAll<HTMLAnchorElement>("a[href]")).find(candidate => candidate.getAttribute("href") === saved.focusHref && candidate.getClientRects().length)
            : anchorHref && anchor && links(anchor).find(candidate => {
              const href = candidate.getAttribute("href");
              return candidate.getClientRects().length && (marketplaceAnchor ? href === marketplaceAnchor : href?.startsWith("/items/"));
            });
          if (link instanceof HTMLElement) { link.focus({ preventScroll: true }); focused = true; }
        }
      };
      align();
      frame = requestAnimationFrame(align);
      // Let the restored layout and availability data settle, but never fight
      // a customer's next gesture or change the page's vertical position.
      for (const delay of [150, 400]) timers.push(setTimeout(align, delay));
      timers.push(setTimeout(() => { align(); restoring = false; }, 900));
    }
    function onScroll() {
      if (restoring) return;
      clearTimeout(saving);
      saving = setTimeout(save, 150);
    }
    function onClick(event: MouseEvent) {
      choosingCard = false;
      if ((id === "ending-soon" || id === "marketplace") && event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
        const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
        const href = link?.getAttribute("href");
        focusHref = link?.target !== "_blank" && href?.startsWith("/items/") ? href : undefined;
      }
      stopRestoring();
      save();
    }
    restore();
    track.addEventListener("scroll", onScroll, { passive: true });
    track.addEventListener("click", onClick, true);
    window.addEventListener("popstate", restore);
    window.addEventListener("pageshow", restore);
    window.addEventListener("pagehide", save);
    if (sharesCards) {
      window.addEventListener("zl-demo-follow-page-detail", followCard);
      window.addEventListener("keyup", endTab);
      track.addEventListener("focusin", onFocus);
    }
    for (const event of ["pointerdown", "touchstart", "wheel", "keydown"]) window.addEventListener(event, gesture, { passive: true });
    return () => {
      clearTimeout(saving);
      stopRestoring();
      track.removeEventListener("scroll", onScroll);
      track.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", restore);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("pagehide", save);
      if (sharesCards) {
        window.removeEventListener("zl-demo-follow-page-detail", followCard);
        window.removeEventListener("keyup", endTab);
        track.removeEventListener("focusin", onFocus);
      }
      for (const event of ["pointerdown", "touchstart", "wheel", "keydown"]) window.removeEventListener(event, gesture);
    };
  }, [ref, id]);
}
