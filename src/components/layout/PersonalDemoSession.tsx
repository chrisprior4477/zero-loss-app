"use client";

import { createContext, useContext, type ReactNode } from "react";

const Context = createContext(false);
export function PersonalDemoSession({ active, children }: { active: boolean; children: ReactNode }) {
  return <Context.Provider value={active}>{children}</Context.Provider>;
}
export function usePersonalDemoSession() {
  return useContext(Context);
}
