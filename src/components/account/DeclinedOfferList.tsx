"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { usePersonalDemoSession } from "@/components/layout/PersonalDemoSession";
import { revealBelowHeader } from "@/lib/account/landing-position";
import styles from "./my-activity.module.css";

export function DeclinedOfferList({ children, offerId, ownerId }: { children: ReactNode; offerId?: string; ownerId?: string }) {
  const list = useRef<HTMLDivElement>(null);
  const personalDemo = usePersonalDemoSession();
  useEffect(() => {
    const root = list.current;
    if (!personalDemo || !root) return;
    let selected: HTMLDetailsElement | null = null;
    function choose(event: MouseEvent) {
      const summary = event.target instanceof Element && event.target.closest("summary");
      selected = summary ? summary.closest("details[data-declined-product]") : null;
    }
    const changed = (event: Event) => {
      const stack = selected;
      if (!stack || stack !== event.target) return;
      selected = null;
      root.dataset.demoPageDetail = `declined:${stack.open ? "1" : "0"}:${stack.dataset.declinedProduct}`;
      window.dispatchEvent(new Event("zl-demo-page-detail-edited"));
    };
    const follow = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      const match = /^declined:([01]):([a-z0-9-]{1,120})$/.exec(detail);
      if (!match) return;
      const stack = root.querySelector<HTMLDetailsElement>(`details[data-declined-product="${match[2]}"]`);
      if (!stack) return;
      selected = null;
      stack.open = match[1] === "1";
      root.dataset.demoPageDetail = detail;
      const summary = stack.querySelector("summary");
      if (summary) revealBelowHeader(summary);
    };
    root.addEventListener("click", choose);
    root.addEventListener("toggle", changed, true);
    window.addEventListener("zl-demo-follow-page-detail", follow);
    return () => {
      root.removeEventListener("click", choose);
      root.removeEventListener("toggle", changed, true);
      window.removeEventListener("zl-demo-follow-page-detail", follow);
    };
  }, [personalDemo]);
  useEffect(() => {
    let frame = 0;
    function revealLinkedOffer() {
      const id = offerId ? `declined-offer-${offerId}` : window.location.hash.slice(1).split("#", 1)[0];
      if (!id.startsWith("declined-offer-")) return;
      const offer = document.getElementById(id);
      if (!offer || !list.current?.contains(offer)) return;
      const details = offer.closest("details");
      if (!details) return;
      details.open = true;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        offer.focus({ preventScroll: true });
        offer.scrollIntoView?.({ block: "start" });
      });
    }
    const root = list.current;
    const storageKey = ownerId ? `zero-loss-declined-stacks:${ownerId}` : null;
    const stacks = [...(root?.querySelectorAll<HTMLDetailsElement>("details[data-declined-product]") ?? [])];
    try {
      const saved: unknown = storageKey && JSON.parse(sessionStorage.getItem(storageKey) ?? "[]");
      if (Array.isArray(saved)) for (const stack of stacks) stack.open = saved.includes(stack.dataset.declinedProduct);
    } catch { /* The exact link still opens its ticket. */ }
    function remember() {
      if (!storageKey) return;
      const opened = Array.from(root?.querySelectorAll<HTMLDetailsElement>("details[data-declined-product][open]") ?? []);
      try { sessionStorage.setItem(storageKey, JSON.stringify(opened.map(stack => stack.dataset.declinedProduct))); }
      catch { /* Disclosure still works without storage. */ }
    }
    revealLinkedOffer();
    root?.addEventListener("toggle", remember, true);
    window.addEventListener("hashchange", revealLinkedOffer);
    return () => {
      root?.removeEventListener("toggle", remember, true);
      window.removeEventListener("hashchange", revealLinkedOffer);
      cancelAnimationFrame(frame);
    };
  }, [offerId, ownerId]);
  return <div ref={list} className={styles.declinedList}>{children}</div>;
}
