"use client";

import { createContext, useContext, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";

const Context = createContext(false);
const GuestContext = createContext<{ guest: boolean | null; setGuest: Dispatch<SetStateAction<boolean | null>> }>({
  guest: null,
  setGuest: () => {},
});
export const blockingDemoModal = 'dialog[open], [role="dialog"][aria-modal="true"]:not(#personal-demo-panel, [data-yields-to-demo-tools])';
export const OPEN_PRIVATE_DEMO = "zl-open-private-demo";
export const OPEN_TRY_TOGETHER = "zl-open-try-together";

export function PersonalDemoSession({ active, children }: { active: boolean; children: ReactNode }) {
  const [guest, setGuest] = useState<boolean | null>(null);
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

export function isSharedDemoOffline() {
  return !navigator.onLine && document.querySelector("[data-shared-demo]") !== null;
}
