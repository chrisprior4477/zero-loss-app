import type { RefObject } from "react";
import { revealBelowHeader } from "@/lib/account/landing-position";

type Gallery = "activity" | "reward-history";

/** Follow the selected record even when the other screen fits a different number of cards. */
export function followSharedAccountCarousel(rail: HTMLDivElement, gallery: Gallery, choosingCard: RefObject<boolean>) {
  let timer: ReturnType<typeof setTimeout>;
  const selector = gallery === "activity" ? "[data-activity-return-key]" : "[data-reward-history-link][id]";
  const cards = () => Array.from(rail.querySelectorAll<HTMLElement>(selector));
  const keyOf = (card: HTMLElement) => gallery === "activity" ? card.dataset.activityReturnKey : card.id.slice("wallet-reward-".length);
  const prefix = gallery + ":";

  function present() {
    if (!choosingCard.current) return;
    choosingCard.current = false;
    const edge = rail.getBoundingClientRect().left;
    let nearest: HTMLElement | undefined;
    let shortest = Infinity;
    for (const card of cards()) {
      const distance = Math.abs(card.getBoundingClientRect().left - edge);
      if (distance < shortest) { nearest = card; shortest = distance; }
    }
    const key = nearest && keyOf(nearest);
    if (!key || rail.dataset.demoPageDetail === prefix + key) return;
    const detail = prefix + key;
    rail.dataset.demoPageDetail = detail;
    rail.dataset.demoPickedGallery = detail;
    window.dispatchEvent(new Event("zl-demo-page-detail-edited"));
  }
  function scrolled() {
    clearTimeout(timer);
    if (choosingCard.current) timer = setTimeout(present, 150);
  }
  function follow(event: Event) {
    const detail = (event as CustomEvent<string>).detail;
    if (!detail?.startsWith(prefix)) return;
    const card = cards().find(el => keyOf(el) === detail.slice(prefix.length));
    if (!card) return;
    choosingCard.current = false;
    clearTimeout(timer);
    delete rail.dataset.demoPickedGallery;
    rail.dataset.demoPageDetail = detail;
    rail.scrollLeft += card.getBoundingClientRect().left - rail.getBoundingClientRect().left;
    revealBelowHeader(card);
  }
  const begin = () => { choosingCard.current = true; };
  rail.addEventListener("pointerdown", begin);
  rail.addEventListener("wheel", begin, { passive: true });
  rail.addEventListener("keydown", begin);
  rail.addEventListener("scroll", scrolled, { passive: true });
  window.addEventListener("zl-demo-follow-page-detail", follow);
  return () => {
    clearTimeout(timer);
    rail.removeEventListener("pointerdown", begin);
    rail.removeEventListener("wheel", begin);
    rail.removeEventListener("keydown", begin);
    rail.removeEventListener("scroll", scrolled);
    window.removeEventListener("zl-demo-follow-page-detail", follow);
  };
}
