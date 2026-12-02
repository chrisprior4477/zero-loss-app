"use client";

import { AccountReadRetryButton } from "@/components/account/AccountReadRetryButton";
import { remainingEntryUndoMilliseconds } from "@/lib/entries/request";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useCallback, useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState } from "react";
import { rememberDemoReview } from "@/lib/personal-demo/review-history";
import { useDialogBack } from "@/components/account/useDialogBack";
import { ExtraEntryExplanation } from "./ExtraEntryExplanation";
import { EntryQuantityInput } from "./EntryQuantityInput";
import { useEntrySelection } from "./ProductEntrySelection";
import { PoolProgress } from "@/components/product/PoolProgress";
import { availabilityStatus } from "@/lib/catalog/availability";
import { InsufficientBalanceToast } from "@/components/product/InsufficientBalanceToast";
import { EntryUndoCountdown } from "@/components/product/EntryUndoCountdown";
import { fundingHref } from "@/lib/wallet/funding-navigation";
import { useEntryWalletFunding } from "@/lib/wallet/wallet-funding-context";
import { acknowledgeExtraEntryExplainer, checkSavedPreviewEntry, confirmPendingEntryRequest, createPreviewEntry, listPendingEntryRequests, resetExtraEntryExplainer, resolvePendingEntryRequest } from "@/lib/entries/actions";
import { ENTRY_REQUEST_CREATED_EVENT, ENTRY_REQUEST_EVENT, RECENT_ENTRY_STORAGE_KEY, undoEntryLabel, type EntryRequest } from "@/lib/entries/request";
import type { EntryRequestHead } from "@/lib/entries/request-head";
import { entryCountdownMessage } from "@/lib/entries/request";
import { rememberResultOrigin, entryResultWithShoppingOrigin } from "@/lib/catalog/viewed-product";
import { clearEntryIntent, productEntryHref, readEntryIntent, saveEntryIntent } from "@/lib/entries/return-intent";
import { restoreDialogTrigger } from "@/components/account/dialog-keyboard";
import quantityTicketStyles from "./entry-quantity-ticket.module.css";
import { usePersonalDemoSession } from "@/components/layout/PersonalDemoSession";
import { rememberFirstProductChoice, takeFirstProductChoice } from "@/lib/personal-demo/first-product-view";
import { entrySelectionMark, FOLLOW_ENTRY_SELECTION, readEntrySelectionMark, SHARED_ENTRY_SELECTION, SHARED_FUNDING_SHORTFALL } from "@/lib/personal-demo/shared-view";
import entryActionStyles from "./entry-action.module.css";
import compactStyles from "./product-entry-layout.module.css";

const explanationStep = "zeroLossDialog-extra-entry-explanation";

type Props = {
  productSlug: string;
  ownerId?: string;
  browseReturnHref?: string;
  requestKey: string;
  requestHead: EntryRequestHead;
  productTitle: string;
  retailer: string;
  productValue: number;
  entryPrice: number;
  sold: number;
  capacity: number;
  initialQuantity?: number;
  bookmarkedQuantityMessage?: string;
  shareToken?: unknown;
  availabilityConfirmed?: boolean;
  balanceLabel?: string;
  balanceCents?: number | null;
  transactionCount?: number;
  isDemoWallet?: boolean;
  isPreviewExperience?: boolean;
  isSignedIn?: boolean;
  accountUnavailable?: boolean;
  highlightAfterFunding?: boolean;
  extraEntryExplainerAcknowledged?: boolean;
  signedOutCompact?: boolean;
  compact?: boolean;
};

export function DemoParticipationPanel({
  productSlug,
  ownerId,
  browseReturnHref,
  requestKey,
  requestHead,
  productTitle,
  retailer,
  productValue,
  entryPrice,
  sold,
  capacity,
  initialQuantity = 1,
  bookmarkedQuantityMessage,
  shareToken,
  availabilityConfirmed = true,
  balanceLabel = "Unavailable",
  balanceCents = null,
  transactionCount,
  isDemoWallet = false,
  isPreviewExperience = false,
  isSignedIn = false,
  accountUnavailable = false,
  highlightAfterFunding = false,
  extraEntryExplainerAcknowledged,
  signedOutCompact = false,
  compact = false,
}: Props) {
  const router = useRouter();
  const availability = availabilityStatus(capacity, sold);
  const remaining = availability.remaining;
  const maxQuantity = remaining;
  // A lost response must check the original request key and wallet.
  const attemptedForm = useRef<FormData | null>(null);
  const [state, action, pending] = useActionState(async (previous: Parameters<typeof createPreviewEntry>[0], data: FormData) => {
    const checking = previous.status === "error" && previous.code === "outcome_unknown";
    const payload = checking ? attemptedForm.current ?? data : data;
    attemptedForm.current = payload;
    try {
      if (!checking) return await createPreviewEntry(previous, payload);
      const owner = payload.get("ownerId");
      return await checkSavedPreviewEntry(String(payload.get("offeringSlug") ?? ""), String(payload.get("idempotencyKey") ?? ""),
        typeof owner === "string" ? owner : undefined);
    }
    catch { return { status: "error" as const, code: "outcome_unknown" as const, message: "The connection was interrupted. Check the saved submission before starting another entry." }; }
  }, { status: "idle" });
  const entryQuantityRef = useRef<HTMLInputElement>(null);
  const quantityErrorId = useId();
  const [selectedQuantity, setQuantity, invalidQuantity, setInvalidQuantity] = useEntrySelection(Math.max(1, initialQuantity));
  const correctingBookmark = Boolean(bookmarkedQuantityMessage && invalidQuantity !== null);
  const [selectedTicketsToast, setSelectedTicketsToast] = useState<number | null>(null);
  const [submissionKey, setSubmissionKey] = useState(requestKey);
  const [requestReceipt, setRequestReceipt] = useState<EntryRequest | null>(null);
  const [undoNow, setUndoNow] = useState(0);
  const [receiptReceivedAt, setReceiptReceivedAt] = useState(0);
  const [undoBusy, setUndoBusy] = useState(false);
  const [undoError, setUndoError] = useState("");
  const receivedRequests = useRef(new Map<string, EntryRequest["status"]>());
  const latestReceipt = useRef<EntryRequest | null>(null);
  const uncertain = state.status === "error" && state.code === "outcome_unknown";
  const awaitingReceipt = state.status === "request" && state.request.status === "pending" && requestReceipt?.requestId !== state.request.requestId;
  const entryBusy = pending || awaitingReceipt || state.status === "succeeded" || requestReceipt?.status === "pending";
  const personalDemo = usePersonalDemoSession();
  // A prefetched product can still contain the guest form after the shell restores its demo.
  const retryAccount = accountUnavailable || (personalDemo && !isSignedIn);
  const canAdjustQuantity = availabilityConfirmed && !retryAccount && !entryBusy && !uncertain;
  const quantity = canAdjustQuantity ? Math.min(selectedQuantity, Math.max(1, remaining)) : selectedQuantity;
  const quantityReduced = quantity < selectedQuantity;
  const [typedLimit, setTypedLimit] = useState<number | null>(null);
  const [adjustedQuantity, setAdjustedQuantity] = useState<{ requested: number; available: number } | null>(null);
  const [additionalEntryNoticeOpen, setAdditionalEntryNoticeOpen] = useState(false);
  const explanationVisit = useRef(0);
  const requestedQuantity = useRef<number | null>(null);
  const quantityTyped = useRef(false);
  const [rememberExplanation, setRememberExplanation] = useState(false);
  const [skipFutureExplainer, setSkipFutureExplainer] = useState(extraEntryExplainerAcknowledged === true);
  const [lastSavedExplainer, setLastSavedExplainer] = useState(extraEntryExplainerAcknowledged);
  if (personalDemo && extraEntryExplainerAcknowledged !== undefined && extraEntryExplainerAcknowledged !== lastSavedExplainer) {
    setLastSavedExplainer(extraEntryExplainerAcknowledged);
    setSkipFutureExplainer(extraEntryExplainerAcknowledged);
  }
  const [preferenceSaving, setPreferenceSaving] = useState(false);
  const [preferenceError, setPreferenceError] = useState<string | null>(null);
  const [preferenceResetting, setPreferenceResetting] = useState(false);
  const [preferenceResetMessage, setPreferenceResetMessage] = useState<string | null>(null);
  const [balanceNoticeOpen, setBalanceNoticeOpen] = useState(false);
  const [entryActionTouched, setEntryActionTouched] = useState(false);
  const [dismissedBalanceError, setDismissedBalanceError] = useState<typeof state | null>(null);
  const entryFormRef = useRef<HTMLFormElement>(null);
  const pendingReceiptRef = useRef<HTMLDivElement>(null);
  const recoveryAction = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!pending && uncertain && (document.activeElement === document.body || entryFormRef.current?.contains(document.activeElement))) {
      recoveryAction.current?.focus();
    }
  }, [pending, uncertain]);
  const totalCents = quantity * Math.round(entryPrice * 100);
  const total = totalCents / 100;
  const knownBalance = typeof balanceCents === "number" && Number.isSafeInteger(balanceCents) ? balanceCents : null;
  const showFundingSweep = highlightAfterFunding && !entryActionTouched && !entryBusy && isDemoWallet && isSignedIn && requestHead.ready
    && availabilityConfirmed && remaining > 0 && knownBalance !== null && knownBalance >= totalCents;
  useEffect(() => {
    if (state.status === "error" && state.code === "price_changed") router.refresh();
  }, [router, state]);

  const serverBalanceError = state.status === "error" && state.code === "insufficient_balance";
  const pendingServerNotice = serverBalanceError && dismissedBalanceError !== state;
  const staleBalance = serverBalanceError && (!personalDemo || state.checkedTransactions === undefined ||
    transactionCount === undefined || transactionCount < state.checkedTransactions || knownBalance === null);
  // Only replace a server rejection with figures from the same or a later ledger read.
  if (pendingServerNotice && !staleBalance && knownBalance !== null) {
    setDismissedBalanceError(state);
    setBalanceNoticeOpen(knownBalance < totalCents);
  }
  // Another shopper can fund the shared wallet while this local notice is open.
  if (personalDemo && balanceNoticeOpen && !staleBalance && knownBalance !== null && knownBalance >= totalCents) {
    setBalanceNoticeOpen(false);
  }
  const showBalanceNotice = canAdjustQuantity && remaining > 0 && !quantityReduced
    && (balanceNoticeOpen || pendingServerNotice);
  useEffect(() => {
    if (!isDemoWallet || !showBalanceNotice || staleBalance || knownBalance === null || totalCents <= knownBalance) return;
    window.dispatchEvent(new CustomEvent(SHARED_FUNDING_SHORTFALL, { detail: { kind: "entry", cents: totalCents - knownBalance } }));
  }, [isDemoWallet, showBalanceNotice, staleBalance, knownBalance, totalCents]);
  function closeBalanceNotice() {
    setBalanceNoticeOpen(false);
    setDismissedBalanceError(state);
  }
  useDialogBack(showBalanceNotice, closeBalanceNotice, false, true, false, "entry-balance-notice", () => {
    if (canAdjustQuantity && remaining > 0 && (staleBalance || knownBalance !== null && totalCents > knownBalance)) setBalanceNoticeOpen(true);
  });
  const explanationQuantity = useRef<number | null>(null);
  const addEntryButton = useRef<HTMLButtonElement>(null);
  const [expandedOnReturn, setExpandedOnReturn] = useState<boolean>();
  function restorePrivateExplanation() {
    const step = history.state;
    const review = step?.demoExtraEntryReview;
    if (!personalDemo || !isSignedIn || !ownerId || !canAdjustQuantity || !requestHead.ready || skipFutureExplainer ||
        !review || !step[explanationStep] || review.step !== step[explanationStep] || review.href !== location.href ||
        review.owner !== ownerId || review.slug !== productSlug || review.priceCents !== Math.round(entryPrice * 100) ||
        !Number.isSafeInteger(review.selected) || review.selected < 1 || !Number.isSafeInteger(review.requested) ||
        review.requested < 2 || review.requested > remaining ||
        (review.requested !== review.selected && review.requested !== review.selected + 1)) return;
    requestedQuantity.current = review.requested;
    quantityTyped.current = review.typed === true || review.selected === review.requested;
    setQuantity(review.selected);
    setRememberExplanation(false);
    setExpandedOnReturn(typeof review.expanded === "boolean" ? review.expanded : undefined);
    setAdditionalEntryNoticeOpen(true);
  }
  useDialogBack(additionalEntryNoticeOpen, () => {
    explanationQuantity.current = requestedQuantity.current;
    closeExplanation();
  }, preferenceSaving || preferenceResetting, true, false, "extra-entry-explanation", () => {
    if (personalDemo) {
      restorePrivateExplanation();
      return;
    }
    if (!canAdjustQuantity || explanationQuantity.current === null) return;
    requestedQuantity.current = Math.min(explanationQuantity.current, remaining);
    setAdditionalEntryNoticeOpen(true);
  });
  const resumePrivateExplanation = useEffectEvent(() => {
    if (!additionalEntryNoticeOpen) restorePrivateExplanation();
  });
  useLayoutEffect(() => {
    // Restore before sharing can follow a different screen during hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    resumePrivateExplanation();
  }, [personalDemo, ownerId, productSlug, isSignedIn, requestHead.ready, canAdjustQuantity]);
  useLayoutEffect(() => {
    if (!personalDemo || !ownerId || !additionalEntryNoticeOpen || !requestedQuantity.current) return;
    const step = history.state;
    if (!step?.[explanationStep]) return;
    return rememberDemoReview(explanationStep, "demoExtraEntryReview", {
      step: step[explanationStep], href: location.href, owner: ownerId, slug: productSlug,
      priceCents: Math.round(entryPrice * 100), selected: quantity, requested: requestedQuantity.current,
      typed: quantityTyped.current, expanded: expandedOnReturn,
    });
  }, [additionalEntryNoticeOpen, personalDemo, ownerId, entryPrice, productSlug, quantity, expandedOnReturn]);
  const entryLoginHref = `/login?next=${encodeURIComponent(productEntryHref(productSlug, quantity, browseReturnHref, shareToken))}`;
  const fundingForEntry = canAdjustQuantity && remaining > 0 && invalidQuantity === null;
  const addFundsHref = fundingForEntry ? fundingHref(productSlug, undefined, quantity, browseReturnHref, undefined, shareToken) : fundingHref();
  const rememberEntry = (selected = quantity, resumeAfter?: "funding" | "sign-in") => saveEntryIntent(productSlug, productTitle, selected, browseReturnHref, resumeAfter, shareToken);
  function chooseQuantity(next: number) {
    rememberFirstProductChoice("entry-quantity", next);
    setQuantity(next);
    rememberEntry(next);
    if (next !== quantity) window.dispatchEvent(new CustomEvent(SHARED_ENTRY_SELECTION, {
      detail: { quantity: next, totalCents: next * Math.round(entryPrice * 100) },
    }));
  }
  const followQuantity = useEffectEvent((event: Event) => {
    const next = readEntrySelectionMark((event as CustomEvent<string>).detail);
    if (!next || !canAdjustQuantity || showBalanceNotice || additionalEntryNoticeOpen ||
        invalidQuantity !== null || next.quantity > remaining || next.totalCents !== next.quantity * Math.round(entryPrice * 100)) return;
    quantityTyped.current = true;
    setQuantity(next.quantity);
    setTypedLimit(null);
    setSelectedTicketsToast(null);
    setAdjustedQuantity(null);
    rememberEntry(next.quantity);
    event.preventDefault();
  });
  useEffect(() => {
    const follow = (event: Event) => followQuantity(event);
    window.addEventListener(FOLLOW_ENTRY_SELECTION, follow);
    return () => window.removeEventListener(FOLLOW_ENTRY_SELECTION, follow);
  }, []);
  const reopenExtraEntry = useEffectEvent((count: number) => {
    const trigger = addEntryButton.current;
    trigger?.scrollIntoView?.({ block: "center" });
    trigger?.focus({ preventScroll: true });
    requestedQuantity.current = count;
    setQuantity(count);
    setAdditionalEntryNoticeOpen(true);
  });
  const resumeFirstSelection = useEffectEvent(() => {
    const typed = takeFirstProductChoice("entry-quantity");
    const editing = takeFirstProductChoice("editing-quantity");
    const extra = takeFirstProductChoice("extra-entries", "extra-entry-explanation");
    if (extra !== undefined && extra >= 2 && remaining >= 2) {
      reopenExtraEntry(Math.min(extra, remaining));
      return;
    }
    if (typed !== undefined) {
      quantityTyped.current = true;
      if (typed === 0) setInvalidQuantity("");
      else setQuantity(Math.min(typed, Math.max(remaining, 1)));
    }
    if (editing && document.activeElement === document.body) entryQuantityRef.current?.focus({ preventScroll: true });
  });
  useEffect(() => {
    if (!personalDemo || !canAdjustQuantity) return;
    const frame = requestAnimationFrame(() => resumeFirstSelection());
    return () => cancelAnimationFrame(frame);
  }, [personalDemo, canAdjustQuantity]);
  useEffect(() => {
    if (isSignedIn || !canAdjustQuantity || remaining < 2) return;
    let frame = 0;
    function restore(event?: Event) {
      const bookmark = (event?.type === "popstate" ? (event as PopStateEvent).state : history.state)?.zeroLossExtraEntrySignIn;
      if (bookmark?.href !== location.href || bookmark.slug !== productSlug || !Number.isSafeInteger(bookmark.quantity) || bookmark.quantity < 2) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (location.href !== bookmark.href) return;
        reopenExtraEntry(Math.min(bookmark.quantity, remaining));
      });
    }
    restore();
    window.addEventListener("popstate", restore);
    window.addEventListener("pageshow", restore);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("popstate", restore);
      window.removeEventListener("pageshow", restore);
    };
  }, [isSignedIn, canAdjustQuantity, remaining, productSlug]);
  const rememberFundingEntry = useCallback(() => saveEntryIntent(productSlug, productTitle, quantity, browseReturnHref, "funding", shareToken),
    [productSlug, productTitle, quantity, browseReturnHref, shareToken]);
  useEntryWalletFunding(isSignedIn && fundingForEntry ? addFundsHref : null, rememberFundingEntry);

  useLayoutEffect(() => {
    if (!quantityReduced) return;
    // The form uses the capped value immediately. Persist it so the selection
    // and the free-entry links cannot jump back when capacity increases.
    setQuantity(quantity);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAdjustedQuantity({ requested: selectedQuantity, available: quantity });
    setSelectedTicketsToast(null);
    setBalanceNoticeOpen(false);
    setDismissedBalanceError(state);
    if (readEntryIntent()?.slug === productSlug) saveEntryIntent(productSlug, productTitle, quantity, browseReturnHref, undefined, shareToken);
  }, [quantityReduced, quantity, selectedQuantity, state, setQuantity, productSlug, productTitle, browseReturnHref, shareToken]);

  const addNextEntry = () => {
    const next = Math.min(maxQuantity, requestedQuantity.current ?? quantity + 1);
    requestedQuantity.current = null;
    if (next < 1 || next === quantity) return;
    setInvalidQuantity(null);
    setAdjustedQuantity(null);
    setTypedLimit(null);
    chooseQuantity(next);
    setSelectedTicketsToast(next);
  };

  const requestAdditionalEntry = () => {
    if (entryBusy || uncertain || quantity >= maxQuantity) return;
    if (!skipFutureExplainer) {
      requestedQuantity.current = quantity + 1;
      rememberFirstProductChoice("extra-entries", quantity + 1);
      if (!isSignedIn) {
        setQuantity(quantity + 1);
        rememberEntry(quantity + 1);
      }
      setAdditionalEntryNoticeOpen(true);
      return;
    }
    addNextEntry();
  };

  function closeExplanation() {
    rememberFirstProductChoice("extra-entries", null);
    if (history.state?.zeroLossExtraEntrySignIn?.href === location.href) {
      const state = { ...history.state };
      delete state.zeroLossExtraEntrySignIn;
      history.replaceState(state, "");
    }
    explanationVisit.current += 1;
    setRememberExplanation(false);
    setExpandedOnReturn(undefined);
    requestedQuantity.current = null;
    setAdditionalEntryNoticeOpen(false);
    setPreferenceError(null);
  }

  const acknowledgeAndAddEntry = async () => {
    if (preferenceSaving || preferenceResetting) return;
    setPreferenceError(null);
    if (!rememberExplanation) {
      setPreferenceError("Check the acknowledgment before saving your choice.");
      return;
    }
    setPreferenceSaving(true);
    const visit = explanationVisit.current;
    try {
      const preference = await acknowledgeExtraEntryExplainer();
      if (preference.status === "error") {
        if (visit === explanationVisit.current) setPreferenceError(preference.message);
        return;
      }
      setSkipFutureExplainer(true);
      if (visit === explanationVisit.current) {
        const savedReview = history.state?.demoExtraEntryReview;
        if (personalDemo && savedReview && savedReview.step === history.state[explanationStep]) {
          const step = { ...history.state };
          delete step.demoExtraEntryReview;
          history.replaceState(step, "");
        }
        addNextEntry();
        closeExplanation();
      }
    } catch {
      if (visit === explanationVisit.current) setPreferenceError("We couldn’t confirm your saved choice. Try saving it again.");
    } finally {
      setPreferenceSaving(false);
    }
  };

  const resetExplanation = async () => {
    if (preferenceSaving || preferenceResetting) return;
    setPreferenceResetting(true);
    setPreferenceResetMessage(null);
    try {
      const result = await resetExtraEntryExplainer();
      if (result.status === "error") {
        setPreferenceResetMessage(result.message);
        return;
      }
      setSkipFutureExplainer(false);
      setRememberExplanation(false);
      closeExplanation();
      setPreferenceResetMessage("Extra-entry explanation reset. Tap + to see it again.");
      router.refresh();
    } catch {
      setPreferenceResetMessage("We couldn’t confirm the explanation reset. Try Reset Entry Toast again.");
    } finally {
      setPreferenceResetting(false);
    }
  };

  useEffect(() => {
    if (selectedTicketsToast === null) return;
    const timer = window.setTimeout(() => setSelectedTicketsToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [selectedTicketsToast]);

  useEffect(() => {
    if (state.status !== "succeeded") return;
    const timer = window.setTimeout(() => router.push(entryResultWithShoppingOrigin(state.href, browseReturnHref)), 350);
    return () => window.clearTimeout(timer);
  }, [router, state, browseReturnHref]);

  useEffect(() => {
    if (state.status === "request" || state.status === "succeeded") {
      rememberResultOrigin(productSlug, browseReturnHref);
      clearEntryIntent(productSlug);
    }
  }, [productSlug, browseReturnHref, state.status]);

  useEffect(() => {
    const receive = (event: Event) => {
      const request = (event as CustomEvent<EntryRequest>).detail;
      if (request.slug !== productSlug) return;
      if (latestReceipt.current && (Date.parse(request.undoUntil) < Date.parse(latestReceipt.current.undoUntil) ||
        (request.requestId === latestReceipt.current.requestId && latestReceipt.current.status !== "pending" && request.status === "pending"))) return;
      if (receivedRequests.current.get(request.requestId) === request.status) return;
      latestReceipt.current = request;
      setReceiptReceivedAt(performance.now());
      receivedRequests.current.set(request.requestId, request.status);
      setRequestReceipt(request);
      setUndoNow(performance.now());
      setUndoError("");
      if (request.status === "pending") { setQuantity(request.quantity); clearEntryIntent(productSlug); }
      if (request.status !== "pending") {
        setSubmissionKey(crypto.randomUUID());
      }
    };
    window.addEventListener(ENTRY_REQUEST_EVENT, receive);
    let active = true;
    // On a refresh or a return from another tab, the header may already have
    // broadcast this receipt before the product panel mounted.
    if (requestHead.ready && requestHead.validating) {
      void listPendingEntryRequests().then(({ requests }) => {
        const receipt = requests.find(request => request.requestId === requestHead.requestId);
        if (active && receipt) window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: receipt }));
      }).catch(() => { /* The shared pending-entry listener also retries on focus and reconnect. */ });
    }
    return () => { active = false; window.removeEventListener(ENTRY_REQUEST_EVENT, receive); };
  }, [productSlug, requestHead, setQuantity]);

  useEffect(() => {
    if (state.status === "request") {
      if (!state.request.duplicate) window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_CREATED_EVENT, { detail: state.request.requestId }));
      window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: state.request }));
    }
  }, [state]);

  useEffect(() => {
    if (requestReceipt?.status !== "pending") return;
    const timer = window.setInterval(() => setUndoNow(performance.now()), 250);
    return () => window.clearInterval(timer);
  }, [requestReceipt?.status]);

  useEffect(() => {
    if (requestReceipt?.status !== "pending") return;
    const frame = window.requestAnimationFrame(() => pendingReceiptRef.current?.scrollIntoView({ block: "center", behavior: "auto" }));
    return () => window.cancelAnimationFrame(frame);
  }, [requestReceipt?.requestId, requestReceipt?.status]);

  const undoSeconds = requestReceipt?.status === "pending"
    ? Math.max(0, Math.ceil((remainingEntryUndoMilliseconds(requestReceipt.serverNow, requestReceipt.undoUntil,
      performance.timeOrigin + receiptReceivedAt) - Math.max(0, undoNow - receiptReceivedAt)) / 1000)) : 0;
  async function undoEntry() {
    if (requestReceipt?.status !== "pending" || undoBusy || undoSeconds === 0) return;
    setUndoBusy(true);
    setUndoError("");
    try {
      const result = await resolvePendingEntryRequest(requestReceipt.requestId, true);
      if (result.request) {
        window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: result.request }));
        router.refresh();
      } else setUndoError(result.error ?? "Could not check the saved submission. Try again.");
    } catch { setUndoError("Connection interrupted. Try again to check the saved submission."); }
    finally { setUndoBusy(false); }
  }

  async function confirmEntry() {
    if (requestReceipt?.status !== "pending" || undoBusy) return;
    setUndoBusy(true);
    setUndoError("");
    try {
      const result = await confirmPendingEntryRequest(requestReceipt.requestId);
      if (!result.request) {
        setUndoError(result.error ?? "Could not check the saved entry. Try again.");
        return;
      }
      window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: result.request }));
      if (result.request.status === "accepted") {
        try {
          const entryId = result.request.href ? new URL(result.request.href, window.location.origin).searchParams.get("entry") : null;
          sessionStorage.setItem(RECENT_ENTRY_STORAGE_KEY, JSON.stringify({ slug: result.request.slug, entryId, at: Date.now() }));
        } catch { /* The accepted entry is still saved in the database. */ }
        rememberResultOrigin(productSlug, browseReturnHref);
        router.replace(entryResultWithShoppingOrigin(result.request.href ?? "/account/entries", browseReturnHref));
      } else if (result.request.status === "pending") {
        setUndoError("Still checking this saved request. Confirm again or wait for the automatic result.");
      } else {
        setUndoError("This submission could not be confirmed. Its reserved funds were returned to your Playable Wallet.");
        router.refresh();
      }
    } catch { setUndoError("Connection interrupted. Check the saved entry before retrying."); }
    finally { setUndoBusy(false); }
  }


  const resetButton = isPreviewExperience && isDemoWallet && isSignedIn && (skipFutureExplainer || compact) ? <button type="button" onClick={() => void resetExplanation()} disabled={preferenceSaving || preferenceResetting} className={`${compact ? compactStyles.reset : "mt-1"} inline-block text-xs font-semibold text-cyan-300 underline underline-offset-2 hover:text-cyan-100 disabled:opacity-60`}>{preferenceResetting ? "Resetting…" : "Reset Entry Toast"}</button> : null;

  return (
    <aside id="enter-entry" data-account-session-retry={retryAccount || undefined} tabIndex={-1} className={compact ? compactStyles.panel : `scroll-mt-[calc(var(--site-header-height,163px)+17px)] rounded-2xl border border-cyan-300/30 bg-[#001b3d] p-4 shadow-[0_24px_70px_rgba(0,0,0,.24)] sm:p-5 md:scroll-mt-32 ${signedOutCompact && !isSignedIn ? "mt-0" : "mt-3"}`}>
      {compact ? <>
        <div className={compactStyles.price}><strong>${entryPrice.toFixed(2)}</strong><span>per entry</span></div>
        <div className={compactStyles.progress}>
          {availabilityConfirmed ? <>
            <div className={compactStyles.progressLabels}><strong style={{ color: availability.percentFilled >= 75 ? availability.percentFilled >= 90 ? "#ff7a8d" : "#ffa06a" : availability.color === "#0787e8" ? "#65cbff" : availability.color }}>{remaining ? `${remaining.toLocaleString()} left` : "No entries left"}</strong><span>{availability.label}</span></div>
            <PoolProgress ticketsSold={sold} ticketCapacity={capacity} showRemainingLabel={false} />
            <small>{sold.toLocaleString()} entries · Proposed model: one selected when the pool fills.</small>
          </> : <small>Availability unverified</small>}
        </div>
      </> : <><div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-3xl font-extrabold leading-none">${entryPrice.toFixed(2)} <span className="text-sm font-bold text-white/80">per entry</span></p>
        </div>
        <span className="flex min-h-12 min-w-24 shrink-0 flex-col items-center justify-center rounded-xl px-3 py-1.5 text-center text-xs font-extrabold leading-4 sm:min-w-28" style={{ backgroundColor: availabilityConfirmed ? availability.color : "#8ba5bd", color: availabilityConfirmed && availability.almostFull ? "#fff" : "#00132e" }}>
          {availabilityConfirmed ? <><span>{availability.label}</span><span>{remaining === 0 ? "No entries left" : `${remaining.toLocaleString()} left`}</span></> : "Availability unverified"}
        </span>
      </div>

      {availabilityConfirmed ? <div className="mt-3">
        <PoolProgress ticketsSold={sold} ticketCapacity={capacity} showRemainingLabel={false} />
        <div className="mt-1 flex justify-between text-xs text-white/60">
          <span>{sold.toLocaleString()} entries</span>
          <span>{remaining.toLocaleString()} remaining</span>
        </div>
        <p className="mt-1 text-xs leading-4 text-white/60">Under the proposed model, when all available entries for an offer are filled, one entry is selected.</p>
      </div> : null}</>}


      <div className="relative mt-3">
        {selectedTicketsToast !== null && !quantityReduced ? <div role="status" aria-live="polite" className="pointer-events-none absolute bottom-[calc(100%+8px)] right-0 z-20 w-full max-w-80 rounded-xl border border-[#67ff42]/60 bg-[#083a43] px-4 py-3 text-sm text-white shadow-[0_12px_30px_rgba(0,0,0,.4),0_0_18px_rgba(81,255,59,.22)]">
          <strong className="block text-[#8aff6f]">{selectedTicketsToast} tickets selected</strong>
          <span>Separate chances. Nothing is entered until you press Enter for ${(selectedTicketsToast * entryPrice).toFixed(2)}.</span>
        </div> : null}
        <fieldset disabled={retryAccount || uncertain || !availabilityConfirmed} data-demo-page-detail={canAdjustQuantity && invalidQuantity === null ? entrySelectionMark(quantity, totalCents) ?? undefined : undefined} data-testid="entry-quantity-ticket" className={`${quantityTicketStyles.ticket} ${compact ? compactStyles.quantity : ""}`}>
          <p className={quantityTicketStyles.label}>Add extra entries</p>
          <div className="flex shrink-0 items-center gap-2">
            <button type="button" onClick={() => { const next = Math.max(1, quantity - 1); setInvalidQuantity(null); chooseQuantity(next); setSelectedTicketsToast(null); setAdjustedQuantity(null); setTypedLimit(null); }} disabled={quantity === 1 || entryBusy} className="grid h-10 w-10 place-items-center rounded-full border border-[#91b2cf] text-xl transition hover:border-[#0b1940] hover:bg-white disabled:cursor-not-allowed disabled:opacity-35" aria-label="Remove one entry">−</button>
            <EntryQuantityInput inputRef={entryQuantityRef} errorId={quantityErrorId} value={quantity} maximum={maxQuantity} label="Number of entries" id="entry-quantity" testId="entry-quantity" disabled={entryBusy || uncertain || !availabilityConfirmed || maxQuantity < 1} invalidDraft={invalidQuantity} requireValidQuantity={correctingBookmark}
              onFocusChange={focused => rememberFirstProductChoice("editing-quantity", focused ? 1 : null)}
              onInvalidDraft={draft => {
                rememberFirstProductChoice("entry-quantity", draft === null ? quantity : 0);
                setInvalidQuantity(draft);
              }} onChange={(next, clamped) => { setTypedLimit(clamped ? next : null); quantityTyped.current = true; chooseQuantity(next); setSelectedTicketsToast(null); setAdjustedQuantity(null); }} />
            <button type="button" ref={addEntryButton} onClick={requestAdditionalEntry} disabled={quantity >= maxQuantity || entryBusy} className="grid h-10 w-10 place-items-center rounded-full border border-[#29ed14] bg-[#43f027] text-xl font-black text-[#002719] shadow-[0_0_15px_rgba(67,240,39,.72)] transition hover:bg-[#6aff50] hover:shadow-[0_0_22px_rgba(81,255,59,.95)] disabled:cursor-not-allowed disabled:border-[#91b2cf] disabled:bg-[#d9e9f5] disabled:text-[#7794ac] disabled:shadow-none" aria-label="Add one entry" aria-haspopup={!skipFutureExplainer ? "dialog" : undefined}>+</button>
          </div>
        </fieldset>
      </div>
      {canAdjustQuantity && typedLimit === quantity && typedLimit === maxQuantity ? <p role="status" className="mt-2 text-sm text-cyan-200">Only {typedLimit} {typedLimit === 1 ? "entry is" : "entries are"} available in this pool. Your quantity was adjusted.</p> : null}
      {remaining > 0 && (canAdjustQuantity || !isSignedIn && initialQuantity > remaining) && (quantityReduced || adjustedQuantity?.available === quantity) ? <p role="status" className="mt-2 text-sm text-cyan-200">Availability changed. Your selection is now {quantity} {quantity === 1 ? "entry" : "entries"}. You requested {quantityReduced ? selectedQuantity : adjustedQuantity?.requested} entries.</p> : null}
      {signedOutCompact && !isSignedIn && !compact ? null : <p className={compact ? compactStyles.terms : "mt-2 text-xs leading-4 text-white/70"}>Each ${entryPrice.toFixed(2)} entry stands alone. If not selected, its payment stays with this {retailer} offering as its own completion option. Entries and completion options {compact && resetButton ? <span className={compactStyles.termsEnding}>never combine. {resetButton}</span> : <>never combine.{isPreviewExperience ? "" : " Terms apply."}</>}</p>}
      {!compact ? resetButton : null}
      {preferenceResetMessage ? <p role="status" className="mt-1 text-xs text-cyan-200">{preferenceResetMessage}</p> : null}
      {requestReceipt?.status === "pending" ? <div data-demo-review ref={pendingReceiptRef} className="mt-3 rounded-xl border border-[#ff9a45] bg-[#ff6a00] p-3 text-sm text-[#00132e]" role="status">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="font-extrabold">{undoSeconds > 0 ? entryCountdownMessage(requestReceipt) : "Checking your saved entry…"}</p>
            <p className="mt-1 text-xs text-[#00132e]/80">{requestReceipt.quantity} {requestReceipt.quantity === 1 ? "ticket" : "tickets"} · ${(requestReceipt.amountCents / 100).toFixed(2)} reserved from your Playable Wallet.</p>
            <p className="mt-1 text-xs text-[#00132e]/80">The header counts active entries after confirmation. Undo releases this hold.</p>
          </div>
          <EntryUndoCountdown seconds={undoSeconds} />
        </div>
        {undoError ? <p role="alert" className="mt-2 text-xs font-bold text-[#00132e]">{undoError}</p> : null}
        <div className={`mt-2 grid gap-2 ${undoSeconds > 0 ? "grid-cols-2" : "grid-cols-1"}`}>
          {undoSeconds > 0 ? <button type="button" disabled={undoBusy} onClick={() => void undoEntry()} className="min-h-11 rounded-lg bg-[#bcecff] px-2 font-bold text-[#00132e] transition hover:bg-[#def6ff] disabled:opacity-60">{undoEntryLabel(requestReceipt.quantity)}</button> : null}
          <button type="button" disabled={undoBusy} onClick={() => void confirmEntry()} className="min-h-11 rounded-lg bg-[#31e800] px-2 font-extrabold text-[#002719] transition hover:bg-[#66f34c] disabled:opacity-60">{undoBusy ? "Checking…" : "Confirm now"}</button>
        </div>
      </div> : null}
      {requestReceipt && requestReceipt.status !== "pending" ? <div className="mt-2 flex flex-wrap items-baseline gap-x-2 rounded-lg bg-[#062b4d] px-3 py-2 text-xs leading-4" role="status">
        <p>{state.status === "request" && state.request.duplicate && state.request.requestId === requestReceipt.requestId
          ? "This earlier submission was already saved. This attempt did not add entries or charge your balance."
          : requestReceipt.status === "accepted" ? `Previous ${requestReceipt.quantity}-ticket submission saved. A new entry is separate.` : "Your previous submission was not entered. You can start a new submission below."}</p>
        {requestReceipt.href ? <Link href={requestReceipt.href} className="font-bold text-cyan-300 underline">View previous submission →</Link> : null}
      </div> : null}

      {invalidQuantity !== null ? <p id={quantityErrorId} role="status" className="mt-3 text-sm">{bookmarkedQuantityMessage ?? "Enter a whole number of tickets."}</p> : null}
      {isSignedIn && !requestHead.ready ? <div role="status" className="mt-3 rounded-xl border border-cyan-300/40 bg-[#062b4d] p-3 text-sm"><p>We couldn’t verify your latest saved submission. Refresh to check its status before entering again.</p><button type="button" onClick={() => router.refresh()} className="mt-3 min-h-11 rounded-lg bg-[#00b9ff] px-4 py-2 font-bold text-[#00132e]">Refresh entry status</button></div> : null}
      {!availabilityConfirmed && !uncertain ? (
        <div role="status" className="mt-3 rounded-xl border border-cyan-300/40 bg-[#062b4d] p-3 text-sm">
          <p>We couldn’t refresh availability. Your balance has not been charged.</p>
          <button type="button" onClick={() => router.refresh()} className="mt-3 min-h-11 rounded-lg bg-[#00b9ff] px-4 py-2 font-bold text-[#00132e]">Refresh availability</button>
        </div>
      ) : remaining === 0 && !uncertain && requestReceipt?.status === "pending" ? null : remaining === 0 && !uncertain && requestHead.ready && requestHead.validating && !requestReceipt ? (
        <p role="status" className="mt-3 text-sm">Checking your reserved entry… <button type="button" onClick={() => router.refresh()} className="font-bold text-cyan-300 underline">Refresh status</button></p>
      ) : remaining === 0 && !uncertain ? (
        <button type="button" disabled className="mt-3 w-full rounded-xl bg-[#0b668b] px-5 py-3 text-base font-extrabold text-white/60">No entries remaining</button>
      ) : retryAccount ? (
        <AccountReadRetryButton id="entry-action" label="Retry wallet connection" className={`${compact ? compactStyles.enter : "mt-3"} min-h-12 w-full rounded-xl bg-[#00b9ff] px-5 py-3 text-base font-extrabold text-[#00132e]`} />
      ) : isSignedIn ? (
        <form ref={entryFormRef} action={action} onSubmit={(event) => {
          setSelectedTicketsToast(null);
          if (entryBusy || !requestHead.ready || (!uncertain && invalidQuantity !== null)) { event.preventDefault(); return; }
          setEntryActionTouched(true);
          // Recovery checks the earlier request before another entry can be submitted.
          if (uncertain) return;
          if (quantity > 1 && quantityTyped.current && !skipFutureExplainer) {
            event.preventDefault();
            requestedQuantity.current = quantity;
            setAdditionalEntryNoticeOpen(true);
            return;
          }
          if (knownBalance !== null && knownBalance < totalCents) {
            event.preventDefault();
            rememberEntry();
            setBalanceNoticeOpen(true);
            return;
          }
          // Once a request is sent, recovery belongs to its server receipt.
          // Never describe an in-flight or uncertain submission as "Not submitted".
          clearEntryIntent(productSlug);
        }}>
          {ownerId && <input type="hidden" name="ownerId" value={ownerId} />}
          <input type="hidden" name="offeringSlug" value={productSlug} />
          <input type="hidden" name="idempotencyKey" value={submissionKey} />
          <input type="hidden" name="previousRequestId" value={requestReceipt?.status !== "pending" ? requestReceipt?.requestId ?? requestHead.requestId ?? "" : requestHead.requestId ?? ""} />
          <input type="hidden" name="quantity" value={quantity} />
          <input type="hidden" name="reviewedEntryPrice" value={Math.round(entryPrice * 100)} />
          <input type="hidden" name="shareWithCrew" value="no" />
          <button ref={recoveryAction} id="entry-action" type="submit" disabled={entryBusy || !requestHead.ready || (!uncertain && invalidQuantity !== null)} data-funding-cue={showFundingSweep ? "light-sweep" : undefined} className={`${compact ? compactStyles.enter : "mt-3"} min-h-12 w-full rounded-xl bg-[#31e800] px-5 py-3 text-base font-extrabold text-[#00132e] transition hover:bg-[#66f34c] disabled:cursor-wait disabled:opacity-60 ${showFundingSweep ? entryActionStyles.fundingSweep : ""}`}>
            <span className={showFundingSweep ? entryActionStyles.buttonLabel : undefined}>{pending ? uncertain ? "Checking saved submission…" : `Confirming ${quantity === 1 ? "entry" : "entries"}…` : uncertain ? "Check saved submission" : requestReceipt?.status === "pending" ? "Countdown in progress…" : state.status === "succeeded" ? `${quantity === 1 ? "Entry" : "Entries"} confirmed` : `Enter for $${total.toFixed(2)}`}</span>
          </button>
        </form>
      ) : invalidQuantity !== null ? (
        <button id="entry-action" type="button" className={`${compact ? compactStyles.enter : "mt-3"} min-h-12 w-full rounded-xl bg-[#00b9ff] px-5 font-extrabold text-[#00132e]`} onClick={() => restoreDialogTrigger(entryQuantityRef.current, true)}>Correct entry quantity</button>
      ) : (
        <Link id="entry-action" href={entryLoginHref} onClick={() => rememberEntry(quantity, "sign-in")} className={`${compact ? compactStyles.enter : "mt-3"} grid min-h-12 w-full place-items-center rounded-xl bg-[#00b9ff] px-5 py-3 text-base font-extrabold text-[#00132e] transition hover:bg-cyan-200`}>
          Sign in to enter
        </Link>
      )}

      <div className={`${compact ? compactStyles.wallet : signedOutCompact && !isSignedIn ? "mt-2" : "mt-3"} flex items-center justify-between gap-3 rounded-xl border border-white/10 px-3 py-2 text-xs sm:text-sm`}>
        <span><span className="text-white/60">{isDemoWallet ? "Demo Playable Balance" : "Playable Balance"}</span> <strong className="ml-2" data-testid="product-wallet-balance">{retryAccount ? "Unavailable" : balanceLabel}</strong></span>
        {retryAccount ? <span aria-disabled="true" className="font-bold text-white/60">Add funds</span> : <Link href={isSignedIn ? addFundsHref : `/login?next=${encodeURIComponent(addFundsHref)}&focus=email#login-form`} onClick={event => {
          if (invalidQuantity !== null) { event.preventDefault(); restoreDialogTrigger(entryQuantityRef.current, true); return; }
          if (fundingForEntry) rememberFundingEntry();
        }} className="font-bold text-cyan-300 hover:text-cyan-100">Add funds</Link>}
      </div>

      {state.status !== "idle" && state.status !== "request" && !serverBalanceError ? (
        <div role="status" className={`mt-4 rounded-xl border p-4 text-sm leading-6 ${state.status === "error" ? "border-[#ff796c]/50 bg-[#4b1c25]" : "border-[#31e800]/40 bg-[#0b412b]"}`}>
          <strong>{state.message}</strong>
          {state.status === "error" && state.code === "sign_in" ? <Link className="block underline" href={entryLoginHref} onClick={() => rememberEntry(quantity, "sign-in")}>Sign in to review your entry</Link> : null}
          {state.status === "succeeded" ? <span className="block text-white/65">Opening the stored result for {productTitle}…</span> : null}
        </div>
      ) : null}

      {showBalanceNotice ? <InsufficientBalanceToast quantity={quantity} totalCents={totalCents} balanceCents={staleBalance ? null : knownBalance} fundingHref={addFundsHref} onAddFunds={rememberFundingEntry} onClose={closeBalanceNotice} /> : null}

      {additionalEntryNoticeOpen && !retryAccount ? <ExtraEntryExplanation
        productTitle={productTitle} productValue={productValue} retailer={retailer} entryPrice={entryPrice}
        isSignedIn={isSignedIn} remember={rememberExplanation} saving={preferenceSaving || preferenceResetting} error={preferenceError}
        initialExpanded={expandedOnReturn} onExpandedChange={personalDemo ? setExpandedOnReturn : undefined}
        loginHref={entryLoginHref} onRemember={setRememberExplanation} onSave={() => void acknowledgeAndAddEntry()}
        onClose={closeExplanation} onSignIn={() => {
          rememberEntry(quantity, "sign-in");
          history.replaceState({ ...history.state, zeroLossExtraEntrySignIn: { href: location.href, slug: productSlug, quantity } }, "");
        }}
      /> : null}


      <p className={compact ? compactStyles.simulation : "mt-4 text-center text-[11px] leading-5 text-white/45"}>{compact ? "Demo activity. No real payment or reward is issued." : "Preview-only activity. The debit, entry and result are written atomically to the development/test database. No real reward is issued."}</p>
    </aside>
  );
}
