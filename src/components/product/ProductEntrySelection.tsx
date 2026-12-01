"use client";

import Link from "next/link";
import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { rememberAccountHistoryReturn } from "@/components/account/AccountHistoryReturn";
import { freeEntryHref } from "@/lib/catalog/product-return";
import { isEntryQuantity } from "@/lib/entries/quantity";
import { usePersonalDemoSession } from "@/components/layout/PersonalDemoSession";

type Selection = [quantity: number, setQuantity: (quantity: number) => void, invalidDraft: string | null, setInvalidDraft: (draft: string | null) => void];
const EntrySelection = createContext<{ selection: Selection; maximum: number } | null>(null);

export function ProductEntrySelection({ slug, initialQuantity, invalidBookmark = null, remaining, children }: {
  slug: string; initialQuantity: number; invalidBookmark?: string | null; remaining: number; children: ReactNode;
}) {
  const maximum = Math.max(1, remaining);
  const [quantity, setQuantity] = useState(initialQuantity);
  const [invalidDraft, setInvalidDraft] = useState<string | null>(invalidBookmark);
  const personalDemo = usePersonalDemoSession();
  useLayoutEffect(() => {
    // Browser Back restores this specific visit, even when the page is remounted.
    const { freeEntryDraft, zeroLossProductInfoReturn } = window.history.state ?? {};
    const current = window.location.pathname + window.location.search;
    // A guest can arrive with the sheet already open and never edit the field personally.
    const draft = personalDemo && zeroLossProductInfoReturn?.page === current && isEntryQuantity(zeroLossProductInfoReturn.quantity)
      ? { slug, quantity: zeroLossProductInfoReturn.quantity, href: current }
      : freeEntryDraft;
    if (invalidBookmark !== null || draft?.slug !== slug || !isEntryQuantity(draft.quantity)) return;
    if (draft.href ? draft.href !== current : new URLSearchParams(window.location.search).has("quantity")) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setQuantity(draft.quantity);
    if (typeof draft.invalidDraft === "string") setInvalidDraft(draft.invalidDraft);
  }, [slug, invalidBookmark, personalDemo]);
  return <EntrySelection.Provider value={{ maximum, selection: [quantity, next => {
    setQuantity(next);
    try { window.history.replaceState({ ...window.history.state, freeEntryDraft: { slug, quantity: next, href: window.location.pathname + window.location.search } }, ""); }
    catch { /* The visible selection still updates. */ }
  }, invalidDraft, draft => {
    setInvalidDraft(draft);
    try { history.replaceState({ ...history.state, freeEntryDraft: { slug, quantity, invalidDraft: draft, href: location.pathname + location.search } }, ""); }
    catch { /* The visible edit remains available. */ }
  }] }}>{children}</EntrySelection.Provider>;
}

export function useEntrySelection(initialQuantity: number): Selection {
  const shared = useContext(EntrySelection);
  const standalone = useState(initialQuantity);
  const [invalidDraft, setInvalidDraft] = useState<string | null>(null);
  return shared?.selection ?? [...standalone, invalidDraft, setInvalidDraft];
}

export function FreeEntryLink({ slug, from, share, className, children }: {
  slug: string; from?: string | string[]; share?: unknown; className: string; children: ReactNode;
}) {
  const context = useContext(EntrySelection);
  const quantity = context && context.selection[2] === null ? Math.min(context.selection[0], context.maximum) : undefined;
  const link = useRef<HTMLAnchorElement>(null);
  return <Link ref={link} scroll={false} data-history-return data-demo-journey-link onNavigate={() => {
    if (link.current) rememberAccountHistoryReturn(link.current);
  }} href={freeEntryHref(slug, from, quantity, share) + (context?.selection[2] != null ? "&recheck=1" : "") + "#free-entry-intro"} className={className}>{children}</Link>;
}
