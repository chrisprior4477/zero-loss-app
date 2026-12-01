"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { usePersonalDemoSession } from "@/components/layout/PersonalDemoSession";
import type { ActivityItem } from "@/lib/account/activity";
import { FOLLOW_PURCHASE_CHOICE, matchingPurchaseChoice, purchaseDetail, purchaseReviewDetail, PURCHASE_CHOICE_EDITED, READ_PURCHASE_CHOICE } from "@/lib/personal-demo/purchase-view";
import { purchaseSelectionKey } from "@/lib/wallet/wallet-funding-context";
import { demoPurchaseChoiceId, purchaseChoicePattern, readPurchaseHandoff, savePurchaseHandoff } from "@/lib/wallet/purchase-selection-handoff";

type Choice = { selected: string[]; decline: boolean; needsReview: boolean };
type Draft = Choice & { available: string[]; slug: string; ownerId: string; publicChoice?: string };
type Offer = Pick<ActivityItem, "completionOptionId" | "remainingCents">;

function sameTabWalletDraft(handoffId: string, ownerId: string, slug: string) {
  if (!purchaseChoicePattern.test(handoffId)) return null;
  try {
    const raw = sessionStorage.getItem(purchaseSelectionKey);
    const draft = JSON.parse(raw ?? "null");
    if (draft?.ownerId !== ownerId || draft.slug !== slug || typeof draft.href !== "string") return null;
    const href = new URL(draft.href, window.location.origin);
    return href.origin === window.location.origin && href.pathname === "/account/wallet" && href.searchParams.get("choice")?.toLowerCase() === handoffId.toLowerCase() ? raw : null;
  } catch { return null; }
}

function readTabDraft(key: string) {
  try { return sessionStorage.getItem(key); }
  catch { return null; }
}

function restore(raw: string | null, ownerId: string, slug: string, available: string[], offers: Offer[]): Choice | null {
  if (!raw) return null;
  let draft: Partial<Draft> | null;
  try { draft = JSON.parse(raw); } catch { return null; }
  if (!draft || draft.slug !== slug || (draft.ownerId !== undefined && draft.ownerId !== ownerId)
    || typeof draft.decline !== "boolean" || !Array.isArray(draft.selected) || (!draft.selected.length && draft.needsReview !== true)
    || !draft.selected.every(id => typeof id === "string") || new Set(draft.selected).size !== draft.selected.length) return null;

  const current = new Set(available);
  const selected = draft.selected.filter(id => current.has(id));
  // Older wallet handoffs had no owner or roster. Only trust IDs that still belong to this checkout.
  if (draft.ownerId === undefined && selected.length !== draft.selected.length) return null;
  const sameOffers = Array.isArray(draft.available)
    ? new Set(draft.available).size === current.size && draft.available.every(id => current.has(id))
    : !draft.decline || selected.length === current.size;
  const changed = !sameOffers || selected.length !== draft.selected.length ||
    (draft.publicChoice !== undefined && purchaseDetail(offers, selected, draft.decline, false) !== draft.publicChoice);
  return {
    selected,
    decline: changed ? false : draft.decline,
    needsReview: changed || draft.needsReview === true,
  };
}

function subscribeToCheckoutHistory(update: () => void) {
  window.addEventListener("popstate", update);
  window.addEventListener("pageshow", update);
  return () => {
    window.removeEventListener("popstate", update);
    window.removeEventListener("pageshow", update);
  };
}

export function useCheckoutSelection(ownerId: string, options: ActivityItem[], entryId?: string) {
  const demo = usePersonalDemoSession();
  const slug = options[0].slug;
  const roster = JSON.stringify(options.map(({ completionOptionId, remainingCents }) => ({ completionOptionId, remainingCents })));
  const offers = useMemo(() => JSON.parse(roster) as Offer[], [roster]);
  const available = useMemo(() => offers.map(offer => offer.completionOptionId!), [offers]);
  const firstId = options.find(option => option.entryId === entryId)?.completionOptionId ?? available[0];
  const key = `zero-loss-checkout-choice:${ownerId}:${slug}:${entryId ?? "all"}`;
  const [choice, setChoice] = useState<Choice>({ selected: [firstId], decline: true, needsReview: false });
  const [handoffId, setHandoffId] = useState<string>();
  const [sharedHandoff, setSharedHandoff] = useState<{ ownerId: string; slug: string; detail: string; id: string }>();
  const inMemory = useRef<{ key: string; location: string; raw: string; handoffId: string; editable?: false } | null>(null);
  const locationSearch = useSyncExternalStore(subscribeToCheckoutHistory, () => window.location.search, () => "");
  const makeDraft = useCallback((selection: Choice): Draft => ({
    ...selection, available, slug, ownerId,
    publicChoice: demo && !selection.needsReview ? purchaseDetail(offers, selection.selected, selection.decline, false) : undefined,
  }), [available, slug, ownerId, demo, offers]);

  useLayoutEffect(() => {
    const location = window.location.search;
    const current = inMemory.current?.key === key && inMemory.current.location === location ? inMemory.current : null;
    const readChoice = (raw: string | null) => restore(raw, ownerId, slug, available, offers);
    let saved = current ? readChoice(current.raw) : null;
    const query = new URLSearchParams(location);
    if (!saved) {
      const handoffId = query.get("choice")?.toLowerCase() ?? null;
      if (handoffId !== null) {
        const currentDraft = readTabDraft(`${key}:arrival`)?.toLowerCase() === handoffId
          ? readChoice(readTabDraft(key)) : null;
        const handoff = readPurchaseHandoff(handoffId) ?? sameTabWalletDraft(handoffId, ownerId, slug);
        saved = currentDraft ?? readChoice(handoff)
          ?? { selected: [], decline: false, needsReview: true };
        try { sessionStorage.setItem(`${key}:arrival`, handoffId); } catch { /* The shared draft remains readable. */ }
      } else if (query.get("resume") === "wallet") {
        const handoff = readTabDraft(purchaseSelectionKey);
        try { sessionStorage.removeItem(purchaseSelectionKey); } catch { /* The read is still usable. */ }
        saved = readChoice(handoff);
      }
      saved ??= readChoice(readTabDraft(key));
    }
    const returning = query.has("choice") || query.get("resume") === "wallet";
    const initial = saved ?? { selected: returning ? [] : [firstId], decline: !returning, needsReview: returning };
    // Restore the selection together before the customer can review it.
    setChoice(initial);
    const draft = makeDraft(initial);
    const editableId = savePurchaseHandoff(draft, current?.editable === false ? undefined : current?.handoffId);
    setHandoffId(editableId);
    inMemory.current = { key, location, raw: JSON.stringify(draft), handoffId: editableId };
    try { sessionStorage.setItem(key, inMemory.current.raw); }
    catch { /* The cross-tab snapshot remains independent of tab storage. */ }
  }, [available, offers, firstId, key, ownerId, slug, locationSearch, makeDraft]);

  const sharedDraft = useMemo(() => makeDraft(choice), [makeDraft, choice]);
  const publicChoice = sharedDraft.publicChoice;
  useEffect(() => {
    if (!publicChoice || publicChoice === purchaseReviewDetail) return;
    let current = true;
    void demoPurchaseChoiceId(ownerId, slug, publicChoice).then(id => {
      if (!current) return;
      savePurchaseHandoff(sharedDraft, id);
      setSharedHandoff({ ownerId, slug, detail: publicChoice, id });
    }).catch(() => { /* The existing browser-local handoff still works. */ });
    return () => { current = false; };
  }, [ownerId, slug, publicChoice, sharedDraft]);

  function updateChoice(change: Partial<Choice>, local = true) {
    const next = { ...choice, ...change };
    setChoice(next);
    const draft = makeDraft(next);
    const editableId = savePurchaseHandoff(draft, inMemory.current?.editable === false ? undefined : inMemory.current?.handoffId);
    setHandoffId(editableId);
    inMemory.current = { key, location: window.location.search, raw: JSON.stringify(draft), handoffId: editableId };
    try { sessionStorage.setItem(key, inMemory.current.raw); }
    catch { /* The selection remains usable in the current page. */ }
    if (local) window.dispatchEvent(new Event(PURCHASE_CHOICE_EDITED));
  }

  // Only a mounted shared-demo follower asks for this snapshot. Registered
  // checkouts keep using the same browser-local draft and confirmation flow.
  useLayoutEffect(() => {
    const path = "/account/purchase-options/" + slug;
    let snapshot: string | undefined;
    function read(event: Event) {
      if (location.pathname !== path) return;
      snapshot ??= purchaseDetail(options, choice.selected, choice.decline, choice.needsReview);
      (event as CustomEvent<(value: string) => void>).detail(snapshot);
    }
    function follow(event: Event) {
      if (location.pathname !== path) return;
      event.preventDefault(); // A mounted checkout accepted delivery on this route.
      const value = (event as CustomEvent<string>).detail;
      if (value === purchaseDetail(options, choice.selected, choice.decline, choice.needsReview)) return;
      updateChoice(matchingPurchaseChoice(value, options) ?? { selected: [], decline: false, needsReview: true }, false);
    }
    window.addEventListener(READ_PURCHASE_CHOICE, read);
    window.addEventListener(FOLLOW_PURCHASE_CHOICE, follow);
    return () => {
      window.removeEventListener(READ_PURCHASE_CHOICE, read);
      window.removeEventListener(FOLLOW_PURCHASE_CHOICE, follow);
    };
  });
  const freezeHandoff = useCallback(() => {
    if (inMemory.current) inMemory.current.editable = false;
  }, []);

  function clearChoice() {
    inMemory.current = null;
    try {
      sessionStorage.removeItem(key);
      const arrival = sessionStorage.getItem(`${key}:arrival`);
      if (arrival && sameTabWalletDraft(arrival, ownerId, slug)) sessionStorage.removeItem(purchaseSelectionKey);
      sessionStorage.removeItem(`${key}:arrival`);
    } catch { /* Purchase is already recorded. */ }
  }
  const sharedId = sharedHandoff?.ownerId === ownerId && sharedHandoff.slug === slug && sharedHandoff.detail === publicChoice ? sharedHandoff.id : undefined;
  return { ...choice, handoffId: sharedId && handoffId ? handoffId + "." + sharedId : handoffId, available, updateChoice, freezeHandoff, clearChoice };
}
