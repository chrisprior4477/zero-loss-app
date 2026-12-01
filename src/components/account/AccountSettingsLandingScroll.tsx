"use client";

import { useEffect } from "react";
import { ACCOUNT_DETAIL_REVEALED, accountLandingTop } from "@/lib/account/landing-position";
import { hasAccountHistoryReturn } from "./AccountHistoryReturn";

/** Destination-owned mobile landing, regardless of which link opened settings. */
export function AccountSettingsLandingScroll({ target, initialTarget, landingAlias, compactTarget, focusTarget, visitKey = target, settleAfterNavigation = false, allScreens = false, restrictToTargetHash = false, skipForHash, skipForHistoryKey }: { target: string; initialTarget?: string; landingAlias?: string; compactTarget?: string; focusTarget?: string; visitKey?: string; settleAfterNavigation?: boolean; allScreens?: boolean; restrictToTargetHash?: boolean; skipForHash?: string; skipForHistoryKey?: string | readonly string[] }) {
  useEffect(() => {
    let first = 0;
    let second = 0;
    let disposed = false;
    let focused = false;
    let interrupted = false;
    let settlingUntil = 0;
    let requestedId = "";
    const settlingTimers: number[] = [];
    let header: HTMLElement | null = null;
    const scope = restrictToTargetHash ? null : document.getElementById(target)?.closest<HTMLElement>("[data-settings-scroll-scope], main");
    const cancel = () => { cancelAnimationFrame(first); cancelAnimationFrame(second); };
    const measure = () => {
      const currentHeader = document.querySelector<HTMLElement>("header.sticky");
      if (currentHeader !== header) {
        observer?.disconnect();
        header = currentHeader;
        if (header) observer?.observe(header);
      }
      const bottom = Math.max(0, header?.getBoundingClientRect().bottom ?? 0);
      scope?.style.setProperty("--settings-header-bottom", `${bottom}px`);
      return bottom;
    };
    const historyKeys = typeof skipForHistoryKey === "string" ? [skipForHistoryKey] : skipForHistoryKey;
    const restoringControl = () => historyKeys?.some(key => window.history.state?.[key] === window.location.href);
    const align = () => {
      if (disposed || interrupted || hasAccountHistoryReturn() || restoringControl()
        || (!allScreens && !window.matchMedia?.("(max-width: 767px)").matches)) return;
      cancel();
      first = requestAnimationFrame(() => {
        second = requestAnimationFrame(() => {
          if (disposed || interrupted || hasAccountHistoryReturn() || restoringControl()) return;
          // Older profile shortcuts should retain the four section buttons too.
          const id = requestedId === landingAlias ? target : requestedId === "profile-intro" ? "account-settings-sections" : requestedId;
          const useCompactTarget = compactTarget && (!id || id === target) && window.matchMedia?.("(max-width: 700px)").matches;
          const destination = (useCompactTarget ? document.getElementById(compactTarget) : null)
            || (id && document.getElementById(id)) || document.getElementById(target);
          if (!destination) return;
          const bounds = destination.getBoundingClientRect();
          const delta = bounds.top - accountLandingTop(measure(), window.visualViewport?.height ?? window.innerHeight, bounds.height, destination.dataset.landingAlign === "center");
          if (Math.abs(delta) > 1) window.scrollTo({ top: Math.max(0, window.scrollY + delta), behavior: "instant" });
          if (focusTarget && (!focused || settleAfterNavigation && (document.activeElement === document.body || document.activeElement?.id === "main-content"))) {
            const element = document.getElementById(focusTarget);
            element?.focus({ preventScroll: true });
            focused = Boolean(element);
          }
        });
      });
    };
    const reveal = (id = window.location.hash.slice(1)) => {
      if (disposed) return;
      if (restrictToTargetHash && id.startsWith(target + "#") && id.split("#").every(part => part === target) &&
          window.location.hash === "#" + id && document.getElementById(target)) {
        window.history.replaceState(window.history.state, "", "#" + target);
        id = target;
        window.dispatchEvent(new HashChangeEvent("hashchange"));
      }
      if (skipForHash && window.location.hash === `#${skipForHash}` || restrictToTargetHash && id !== target && id !== landingAlias) {
        interrupted = true;
        cancel();
        return;
      }
      requestedId = id;
      focused = false;
      interrupted = false;
      settlingUntil = Date.now() + (settleAfterNavigation ? 1500 : 1000);
      align();
    };
    const interrupt = () => { interrupted = true; cancel(); };
    const onHash = () => reveal();
    const onAnchor = (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(anchor instanceof HTMLAnchorElement) || anchor.target === "_blank") return;
      const url = new URL(anchor.href);
      if (url.origin === window.location.origin && url.pathname === window.location.pathname && url.search === window.location.search) reveal(url.hash.slice(1));
    };
    const onResize = () => { measure(); };
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
      measure();
      // The mobile header can collapse after the initial scroll. Correct once
      // it settles, but never pull the user back after they start interacting.
      if (Date.now() < settlingUntil) align();
    });
    measure();
    // Streaming navigation may replace the header after this effect mounted.
    // Follow that live node instead of measuring a detached loading header.
    const headerReplacement = new MutationObserver(() => {
      if (document.querySelector("header.sticky") === header) return;
      measure();
      if (!interrupted) align();
    });
    headerReplacement.observe(document.body, { childList: true, subtree: true });
    const onScroll = () => { if (settleAfterNavigation && Date.now() < settlingUntil) align(); };
    const ready = () => {
      if (disposed || interrupted) return;
      reveal(initialTarget ?? window.location.hash.slice(1));
      // Router/browser restoration can run after hydration and font readiness.
      // Settle this visit briefly, and stop immediately on any user interaction.
      if (settleAfterNavigation) for (const delay of [150, 400, 900]) settlingTimers.push(window.setTimeout(align, delay));
    };
    if (document.fonts) void document.fonts.ready.then(ready);
    else ready();
    window.addEventListener("hashchange", onHash);
    window.addEventListener("resize", onResize);
    if (settleAfterNavigation) window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pointerdown", interrupt, { passive: true });
    window.addEventListener("touchstart", interrupt, { passive: true });
    window.addEventListener("wheel", interrupt, { passive: true });
    window.addEventListener("keydown", interrupt);
    window.addEventListener(ACCOUNT_DETAIL_REVEALED, interrupt);
    document.addEventListener("click", onAnchor, true);
    return () => {
      disposed = true; cancel(); observer?.disconnect(); headerReplacement.disconnect();
      settlingTimers.forEach(timer => window.clearTimeout(timer));
      window.removeEventListener("hashchange", onHash);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pointerdown", interrupt);
      window.removeEventListener("touchstart", interrupt);
      window.removeEventListener("wheel", interrupt);
      window.removeEventListener("keydown", interrupt);
      window.removeEventListener(ACCOUNT_DETAIL_REVEALED, interrupt);
      document.removeEventListener("click", onAnchor, true);
      scope?.style.removeProperty("--settings-header-bottom");
    };
  }, [target, initialTarget, landingAlias, compactTarget, focusTarget, visitKey, settleAfterNavigation, allScreens, restrictToTargetHash, skipForHash, skipForHistoryKey]);
  return null;
}
