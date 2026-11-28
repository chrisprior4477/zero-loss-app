"use client";

import { useEffect, useRef } from "react";
import { useNotifications } from "./NotificationProvider";

/** Only acknowledge this record after its heading is actually on screen. */
export function VisibleOutcomeRead({ id, heading }: { id?: string; heading: string }) {
  const notifications = useNotifications();
  const unread = notifications?.unread.some(item => item.id === id);
  const markRead = notifications?.markRead;
  const inFlight = useRef<string | null>(null);
  useEffect(() => {
    const element = document.getElementById(heading);
    if (!id || !unread || !element || !markRead || typeof IntersectionObserver === "undefined") return;
    const check = () => {
      if (document.hidden || !element.isConnected || inFlight.current === id) return;
      const rect = element.getBoundingClientRect();
      const header = document.querySelector("header.sticky")?.getBoundingClientRect().bottom ?? 0;
      const top = Math.max(header, rect.top, 0);
      const bottom = Math.min(innerHeight, rect.bottom);
      if (!rect.width || bottom <= top || rect.right <= 0 || rect.left >= innerWidth) return;
      const visible = document.elementFromPoint?.(
        (Math.max(0, rect.left) + Math.min(innerWidth, rect.right)) / 2, (top + bottom) / 2,
      );
      if (visible && !element.contains(visible)) return;
      inFlight.current = id;
      void markRead([id]).catch(() => {}).finally(() => { if (inFlight.current === id) inFlight.current = null; });
    };
    const observer = new IntersectionObserver(check);
    observer.observe(element);
    document.addEventListener("scroll", check, { capture: true, passive: true });
    document.addEventListener("close", check, true);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      observer.disconnect();
      document.removeEventListener("scroll", check, true);
      document.removeEventListener("close", check, true);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [heading, id, markRead, unread]);
  return null;
}
