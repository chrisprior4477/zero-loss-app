"use client";

import { createContext, useContext, useEffect, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";

const Context = createContext(false);
const GuestContext = createContext<{ guest: boolean | null; setGuest: Dispatch<SetStateAction<boolean | null>> }>({
  guest: null,
  setGuest: () => {},
});
export const blockingDemoModal = 'dialog[open], [role="dialog"][aria-modal="true"]:not(#personal-demo-panel, [data-yields-to-demo-tools])';
export const OPEN_PRIVATE_DEMO = "zl-open-private-demo";
export const OPEN_TRY_TOGETHER = "zl-open-try-together";

const informationPaths = new Set([
  "/about", "/support", "/contact", "/contact/product-request", "/faq", "/legal", "/terms", "/privacy", "/responsible-participation", "/free-entry",
]);

export function PersonalDemoSession({ active, children }: { active: boolean; children: ReactNode }) {
  const [guest, setGuest] = useState<boolean | null>(null);
  useEffect(() => {
    function keepDemoOpen(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey ||
          !(event.target instanceof Element) || !isDemoOffline(active)) return;

      const link = event.target.closest<HTMLAnchorElement>("a[href]");
      if (!link || link.origin !== location.origin || (link.target && link.target.toLowerCase() !== "_self") ||
          link.hasAttribute("download") || (link.pathname === location.pathname && link.search === location.search)) return;

      const path = link.pathname;
      const home = path === "/" && !link.search && !link.hash;
      const popularRewards = path.startsWith("/rewards/") || (path === "/" && link.hash === "#popular-rewards");
      const storefront = home || popularRewards || path === "/browse" || path.startsWith("/items/");
      const auth = path === "/login" || path === "/signup" || path === "/forgot-password";
      const account = path === "/account" || path.startsWith("/account/");
      if (storefront || auth || account || informationPaths.has(path)) {
        // Leave the current demo open until its destination can load.
        event.preventDefault();
        event.stopPropagation();
      }
    }

    window.addEventListener("click", keepDemoOpen, true);
    return () => window.removeEventListener("click", keepDemoOpen, true);
  }, [active]);
  return <Context.Provider value={active}>
    <GuestContext.Provider value={{ guest, setGuest }}>{children}</GuestContext.Provider>
  </Context.Provider>;
}
export function usePersonalDemoSession() {
  return useContext(Context);
}
export function usePersonalDemoGuest() {
  return useContext(GuestContext);
}

export function isDemoOffline(personalDemo: boolean) {
  return !navigator.onLine && (personalDemo || document.querySelector("[data-shared-demo]") !== null);
}

export function keepSharedSearchFocusOffline(field: HTMLInputElement | null) {
  if (navigator.onLine || !document.querySelector("[data-shared-demo]")) return false;
  // The shared page waits for a focused editor. A failed submit is still an edit.
  field?.focus({ preventScroll: true });
  return true;
}
