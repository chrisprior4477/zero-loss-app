"use client";

import { createContext, useContext, useEffect, useMemo, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { clearPrivateShoppingExit, chosenPrivateShoppingDestination, isPrivateShoppingPage, rememberPrivateShoppingExit } from "@/lib/personal-demo/shopping-handoff";
import { SHARED_SHOPPING_DESTINATION } from "@/lib/personal-demo/shared-view";

const Context = createContext<{ active: boolean; walletId?: string }>({ active: false });
const offlineSearchEditors = new WeakSet<Element>();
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

export function PersonalDemoSession({ active, walletId, children }: { active: boolean; walletId?: string; children: ReactNode }) {
  const [guest, setGuest] = useState<boolean | null>(null);
  const session = useMemo(() => ({ active, walletId }), [active, walletId]);
  useEffect(() => {
    function keepDemoOpen(event: MouseEvent) {
      if (!isDemoOffline(active)) {
        if (active && walletId && isPrivateShoppingPage(location.pathname)) rememberPrivateShoppingExit(walletId, chosenPrivateShoppingDestination(event));
        return;
      }
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey ||
          !(event.target instanceof Element)) return;

      const link = event.target.closest<HTMLAnchorElement>("a[href]");
      if (!link || link.origin !== location.origin || (link.target && link.target.toLowerCase() !== "_self") ||
          link.hasAttribute("download") || (link.pathname === location.pathname && link.search === location.search)) return;

      const path = link.pathname;
      const storefront = path === "/" || path === "/browse" || path.startsWith("/items/") || path.startsWith("/rewards/");
      const auth = path === "/login" || path === "/signup" || path === "/forgot-password";
      const account = path === "/account" || path.startsWith("/account/");
      if (storefront || auth || account || informationPaths.has(path)) {
        // Leave the current demo open until its destination can load.
        event.preventDefault();
        event.stopPropagation();
      }
    }

    function rememberShopping(event: Event) {
      const destination = (event as CustomEvent<unknown>).detail;
      if (walletId && typeof destination === "string") rememberPrivateShoppingExit(walletId, destination);
    }
    window.addEventListener("click", keepDemoOpen, true);
    if (active && walletId) {
      window.addEventListener(SHARED_SHOPPING_DESTINATION, rememberShopping);
      window.addEventListener("popstate", clearPrivateShoppingExit);
    }
    return () => {
      window.removeEventListener("click", keepDemoOpen, true);
      window.removeEventListener(SHARED_SHOPPING_DESTINATION, rememberShopping);
      window.removeEventListener("popstate", clearPrivateShoppingExit);
    };
  }, [active, walletId]);
  return <Context.Provider value={session}>
    <GuestContext.Provider value={{ guest, setGuest }}>{children}</GuestContext.Provider>
  </Context.Provider>;
}
export function usePersonalDemoSession() {
  return useContext(Context).active;
}

export function usePersonalDemoWalletId() {
  return useContext(Context).walletId;
}
export function usePersonalDemoGuest() {
  return useContext(GuestContext);
}

export function isDemoOffline(personalDemo: boolean) {
  return !navigator.onLine && (personalDemo || document.querySelector("[data-shared-demo]") !== null);
}

export function keepSharedSearchFocusOffline(field: HTMLInputElement | null) {
  if (navigator.onLine || !document.querySelector("[data-shared-demo]")) return false;
  field?.focus({ preventScroll: true });
  if (field && document.activeElement === field && !offlineSearchEditors.has(field)) {
    // The submit button may have blurred the editor before focus was returned.
    offlineSearchEditors.add(field);
    field.addEventListener("blur", () => offlineSearchEditors.delete(field), { once: true });
  }
  return true;
}

export function isOfflineSharedSearchEditor(field: Element | null) {
  return field !== null && offlineSearchEditors.has(field);
}
