"use client";

import { useEffect } from "react";
import { revealBelowHeader } from "@/lib/account/landing-position";
import { readNotificationReturn } from "@/lib/account/notification-return";
import { hasAccountHistoryReturn } from "./AccountHistoryReturn";

/** Mobile menu visits begin at Notifications, not the account overview above it. */
export function NotificationsLandingScroll({ userId }: { userId?: string }) {
  useEffect(() => {
    let firstFrame = 0;
    let secondFrame = 0;
    let disposed = false;
    let interrupted = false;
    const heading = document.getElementById("notifications-intro");
    const container = heading?.parentElement;
    const cancel = () => {
      window.cancelAnimationFrame(firstFrame);
      window.cancelAnimationFrame(secondFrame);
    };
    const stop = () => { interrupted = true; cancel(); };
    const measure = () => {
      const bottom = Math.max(0, document.querySelector("header.sticky")?.getBoundingClientRect().bottom ?? 0);
      container?.style.setProperty("--notifications-header-height", `${bottom}px`);
      return bottom;
    };
    const reveal = () => {
      if (disposed || interrupted) return;
      cancel();
      firstFrame = window.requestAnimationFrame(() => {
        secondFrame = window.requestAnimationFrame(() => {
          if (disposed || interrupted || hasAccountHistoryReturn()) return;
          const headerBottom = measure();
          const url = new URL(window.location.href);
          if (url.searchParams.has("filter") && !url.searchParams.has("notice")
            && (!url.hash || url.hash === "#notification-tickets-filters")) {
            if (userId && readNotificationReturn(window.history.state, userId, url.href)) return;
            const filter = document.querySelector<HTMLElement>('#notification-tickets-filters [aria-pressed="true"]');
            const filters = filter?.closest("nav");
            if (!filter || !filters) return;
            window.scrollTo({ top: Math.max(0, window.scrollY + filters.getBoundingClientRect().top - headerBottom - 12), behavior: "instant" });
            if (document.activeElement === document.body) filter.focus({ preventScroll: true });
            return;
          }
          // Do not override Alert settings or another explicit destination.
          if ((userId && readNotificationReturn(window.history.state, userId, window.location.href))
            || url.searchParams.has("notice") || !heading || !window.matchMedia?.("(max-width: 767px)").matches
            || (window.location.hash && window.location.hash !== "#notifications-intro")) return;
          window.scrollTo({
            top: Math.max(0, window.scrollY + heading.getBoundingClientRect().top - headerBottom - 12),
            behavior: "instant",
          });
        });
      });
    };
    // Wait for font metrics and the router's own scroll restoration to settle.
    if (document.fonts) void document.fonts.ready.then(reveal);
    else reveal();
    const navigate = (event: HashChangeEvent) => {
      // A follower has no local Back bookmark when its friend opened the settings.
      if (!event.isTrusted && event.oldURL?.endsWith("#alert-settings") && event.newURL === window.location.href &&
          event.oldURL.split("#")[0] === event.newURL.split("#")[0] &&
          (!location.hash || location.hash === "#notification-tickets-filters")) {
        const launcher = heading?.querySelector<HTMLAnchorElement>('a[href="#alert-settings"]');
        if (launcher) {
          stop();
          launcher.focus({ preventScroll: true });
          revealBelowHeader(launcher);
          return;
        }
      }
      interrupted = false;
      reveal();
    };
    window.addEventListener("hashchange", navigate);
    window.addEventListener("resize", measure);
    window.addEventListener("pointerdown", stop, { passive: true });
    window.addEventListener("wheel", stop, { passive: true });
    window.addEventListener("touchstart", stop, { passive: true });
    window.addEventListener("keydown", stop);
    return () => {
      disposed = true;
      cancel();
      window.removeEventListener("hashchange", navigate);
      window.removeEventListener("resize", measure);
      window.removeEventListener("pointerdown", stop);
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchstart", stop);
      window.removeEventListener("keydown", stop);
      container?.style.removeProperty("--notifications-header-height");
    };
  }, [userId]);
  return null;
}
