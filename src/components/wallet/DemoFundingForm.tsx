"use client";

import popupStyles from "@/components/layout/responsive-popup.module.css";
import { useActionState, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTicketBatches } from "@/components/account/useTicketBatches";
import { revealBelowHeader } from "@/lib/account/landing-position";
import { AccountSettingsLandingScroll } from "@/components/account/AccountSettingsLandingScroll";
import { useMenuViewport } from "@/components/layout/useMenuViewport";
import { useAccountLocale } from "@/components/account/TimeZoneProvider";
import { DepositCreditLink, DepositReceiptDate, depositReceiptLabel } from "./WeeklyDeposits";
import { WalletColumnHeadings } from "./WalletColumnHeadings";
import { TicketBatchControls } from "@/components/account/TicketBatchControls";
import batchStyles from "@/components/account/ticket-batches.module.css";
import Link from "next/link";
import { AccountReadRetryButton } from "@/components/account/AccountReadRetryButton";
import { unstable_rethrow, useRouter } from "next/navigation";
import { completeDemoFunding, deleteDemoPaymentMethod, readDemoPaymentMethod, saveDemoPaymentMethod } from "@/lib/payments/actions";
import { cardSaveMatches } from "@/lib/payments/card-save-review";
import type { DemoFundingRequest } from "@/lib/payments/demo-provider";
import { isFundingAmount } from "@/lib/payments/provider";
import { parseFundingDollars } from "@/lib/payments/funding-amount";
import { formatUsdFromCents } from "@/lib/wallet/money";
import { depositSupportHref } from "@/lib/support/references";
import { usePersonalDemoSession } from "@/components/layout/PersonalDemoSession";
import { DEMO_CARD_FIXTURES, DEMO_CARD_TOKEN, demoCardFixture, type DemoCard, type DemoCardToken, type DemoCardArtwork } from "@/lib/payments/demo-card";
import { DepositRecovery } from "./DepositRecovery";
import { DepositReceipt, ContinueAfterDeposit } from "./DepositReceipt";
import { DemoFundingCard } from "./DemoFundingCard";
import { rememberDemoReview } from "@/lib/personal-demo/review-history";
import { useDialogBack } from "@/components/account/useDialogBack";
import { DeleteCardToast } from "./DeleteCardToast";
import { FundingCardPicker } from "./FundingCardPicker";
import { WalletRollerPicker } from "./WalletRollerPicker";
import { getDepositWeeks } from "@/lib/payments/deposit-weeks";
import { DEMO_FUNDING_CONTINUATION, readFundingSelection } from "@/lib/personal-demo/shared-view";
import { showPageChoice } from "@/lib/personal-demo/page-choice";
import { WholeDollarToast } from "./WholeDollarToast";
import { MobileCardCamera } from "./MobileCardCamera";
import styles from "./wallet-overview.module.css";
import { DemoHistoryClearButton } from "./DemoHistoryClearButton";
import { WalletCardEditor, walletBalanceHref, revealWalletSection, fundingCardEditorId, fundingLandingHistoryKeys, openWalletPanel } from "./WalletCardEditor";
import paymentStyles from "./wallet-payments.module.css";
import { formatOfferDeadline } from "@/lib/account/timezone";
import { fundedProductEntryHref } from "@/lib/entries/return-intent";
import { depositRecoveryHref, withDepositContext, type FundingContinuation } from "@/lib/wallet/funding-navigation";
import { DepositCreditedToast } from "./DepositCreditedToast";

type ContinueDestination = FundingContinuation;
type FundingReviewDraft = { amountCents: number; custom: boolean; token: DemoCardToken | null; saved: boolean; url: string };
const noRequests: DemoFundingRequest[] = [];
const presetAmounts = ["1000", "2500", "5000", "7500", "10000", "20000", "30000", "40000", "50000", "70000", "100000"];
const presetChoices = presetAmounts.map(value => ({ value, label: `$${(Number(value) / 100).toLocaleString("en-US")}` }));
const preferredDepositCard = (cards: DemoCard[]) => cards.find(card => card.isDepositDefault)?.token
  ?? (cards.every(card => card.isDepositDefault === undefined) ? cards.find(card => card.isDefault)?.token : undefined);

function entryFundingReviewMessage(destination?: FundingContinuation) {
  if (destination?.selectionUnavailable) return "The selected entries are no longer available. This deposit would add funds to your wallet.";
  if (!destination?.entryQuantity || destination.shortfallCents === undefined) return undefined;
  const entries = destination.entryQuantity === 1 ? "1 entry" : `${destination.entryQuantity} entries`;
  if (destination.shortfallCents === 0) return "Your wallet already covers this selection. This deposit would add extra funds.";
  return `Your wallet needs ${formatUsdFromCents(destination.shortfallCents)} more for ${entries}.`;
}

type DepositAttempt = {
  key: string; amount: string; recovered: boolean; canRetry: boolean; ready: boolean;
  createdAt?: string; destination?: string; initialDefault?: boolean; initialToken?: DemoCardToken; recoveryOnly?: boolean; awaitingReceipt?: boolean; reviewOnMount?: boolean;
};

function FundingAttempt({ requestKey, walletId, ready, reviewOnMount, blocked, blockingRequests, onRecover, onNew, onSuccess, onStart, onInterrupted, storageKey, initialAmount = "2500", recovered = false, savedCard = null, savedCards, initialDefault, initialToken, recoveryOnly = false, cardUnavailable = false, continueTo, displayName, timeZone }: { requestKey: string; walletId: string; ready: boolean; reviewOnMount?: boolean; blocked: boolean; blockingRequests: DemoFundingRequest[] | null; onRecover: (request: DemoFundingRequest) => void; onNew: () => void; onSuccess: (message: string) => void; onStart: () => void; onInterrupted: (attempt: DepositAttempt) => void; storageKey: string; initialAmount?: string; recovered?: boolean; savedCard?: DemoCard | null; savedCards?: DemoCard[]; initialDefault?: boolean; initialToken?: DemoCardToken; recoveryOnly?: boolean; cardUnavailable?: boolean; continueTo?: ContinueDestination; displayName?: string; timeZone?: string }) {
  const personalDemo = usePersonalDemoSession();
  const router = useRouter();
  const [state, action, pending] = useActionState(async (previous: Awaited<ReturnType<typeof completeDemoFunding>>, form: FormData) => {
    let result: Awaited<ReturnType<typeof completeDemoFunding>>;
    const returning = personalDemo && continueTo?.href;
    if (returning) window.dispatchEvent(new CustomEvent(DEMO_FUNDING_CONTINUATION, { detail: returning }));
    try {
      result = await completeDemoFunding(previous, form);
    } catch (error) {
      unstable_rethrow(error);
      result = { status: "pending", message: "Check whether this deposit reached your wallet." };
    }
    if (returning && result.status !== "succeeded" && result.status !== "already_credited") {
      window.dispatchEvent(new CustomEvent(DEMO_FUNDING_CONTINUATION, { detail: null }));
    }
    if (result.status === "pending") {
      confirmation.current?.close();
      onInterrupted({ key: requestKey, amount: String(form.get("amountCents")), recovered: true, ready: true,
        canRetry: false, awaitingReceipt: true, destination: continueTo?.href, initialToken: demoCardFixture(form.get("paymentMethod"))?.token,
        initialDefault: form.get("makeDefault") === "true", recoveryOnly: form.get("recoveryOnly") === "true" });
      return result;
    }
    // Navigate before revalidation can replace this funding form with fresh wallet data.
    if (result.status === "succeeded" && continueTo?.href) router.replace(fundedProductEntryHref(continueTo.href));
    return result;
  }, { status: "idle" });
  const [amount, setAmount] = useState(initialAmount);
  const [customAmount, setCustomAmount] = useState(() => presetAmounts.includes(initialAmount) ? "" : String(Number(initialAmount) / 100));
  const customAmountEdited = useRef(false);
  const [showWholeDollarNotice, setShowWholeDollarNotice] = useState(false);
  const wholeDollarAcknowledged = useRef(false);
  const wholeDollarReviewAmount = useRef("");
  const noticeKey = `${storageKey}:whole-dollar-notice-v1`;
  function closeWholeDollarNotice(save = false) {
    if (save) {
      wholeDollarAcknowledged.current = true;
      try { localStorage.setItem(noticeKey, "understood"); } catch { /* Keep the acknowledgement for this visit. */ }
    }
    setShowWholeDollarNotice(false);
  }
  useDialogBack(showWholeDollarNotice, () => { wholeDollarReviewAmount.current = customAmount; closeWholeDollarNotice(); }, false, true, false, "whole-dollar-funding", () => {
    if (!wholeDollarAcknowledged.current && customAmount.includes(".") && customAmount === wholeDollarReviewAmount.current) setShowWholeDollarNotice(true);
  });
  const wholeDollars = /^\s*(?:\d+|\d{1,3}(?:,\d{3})+)\s*$/.test(customAmount) ? Number(customAmount.replaceAll(",", "")) : 0;
  const amountOutsideRange = wholeDollars > 0 && !isFundingAmount(wholeDollars * 100);
  const selectedPreset = customAmount ? "" : presetAmounts.includes(amount) ? amount : "";
  const amountIsValid = isFundingAmount(Number(amount)) && (recoveryOnly || Number(amount) % 100 === 0);
  const [cards, setCards] = useState<DemoCard[]>(savedCards ?? (savedCard ? [savedCard] : []));
  const [visibleTokens, setVisibleTokens] = useState<DemoCardToken[]>(() => cards.length ? cards.map(card => card.token) : [DEMO_CARD_TOKEN]);
  const [selectedToken, setSelectedToken] = useState<DemoCardToken | null>(initialToken ?? preferredDepositCard(cards) ?? cards[0]?.token ?? DEMO_CARD_TOKEN);
  const cardChoiceKey = `zero-loss-funding-card:${walletId}:${continueTo?.href ?? "wallet"}`;
  useEffect(() => {
    if (recovered || initialToken) return;
    try {
      const token = sessionStorage.getItem(cardChoiceKey);
      const saved = savedCards?.find(item => item.token === token) ?? (savedCard?.token === token ? savedCard : null);
      // Read tab state only after the server render has hydrated.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (saved) setSelectedToken(saved.token);
    } catch { /* The saved default remains available. */ }
  }, [cardChoiceKey, initialToken, recovered, savedCard, savedCards]);
  function chooseDepositCard(token: DemoCardToken) {
    setSelectedToken(token);
    try { sessionStorage.setItem(cardChoiceKey, token); } catch { /* The current selection still works. */ }
  }
  const [defaultToken, setDefaultToken] = useState<DemoCardToken | null>(() => initialDefault === false ? null : initialDefault === true ? (initialToken ?? cards.find(card => card.isDefault)?.token ?? DEMO_CARD_TOKEN) : cards.find(card => card.isDefault)?.token ?? null);
  const [savingCard, setSavingCard] = useState<DemoCardToken | null>(null);
  const [cardNotice, setCardMessage] = useState<string | { missingCard: string }>("");
  const cardMessage = typeof cardNotice === "string" ? cardNotice : selectedToken ? ""
    : `${cardNotice.missingCard} ${visibleTokens.length ? "Choose another card before adding funds." : "Use Add Card to continue."}`;
  const [deleteToken, setDeleteToken] = useState<DemoCardToken | null>(null);
  const [deleteDeadline, setDeleteDeadline] = useState(0);
  const pendingCardRemoval = useRef<{ token: DemoCardToken; deadline: number; revision?: string } | null>(null);
  const deleteRevision = useRef<string | undefined>(undefined);
  const deleteOpener = useRef<{ control: HTMLButtonElement; href: string; top: number } | null>(null);
  const [deletingCard, setDeletingCard] = useState(false);
  const [artwork, setArtwork] = useState<Partial<Record<DemoCardToken, DemoCardArtwork>>>(() => Object.fromEntries(cards.filter(card => card.artwork).map(card => [card.token, card.artwork])));
  const [editingCard, setEditingCard] = useState<DemoCardToken | null>(null);
  const viewport = useMenuViewport();
  const desktop = viewport === "desktop";
  const mobile = viewport === "mobile";
  const amountSection = "funding-amount";
  const [manageCards, setManageCards] = useState(false);
  const cardEditorOpener = useRef<string | null>(null);
  const manageCardsOpener = useRef<HTMLElement | null>(null);
  const returnToAmount = useRef(false);
  const savedCardsReturn = useRef<string | null>(null);
  const fundingEditorHash = `#${fundingCardEditorId}`;
  const returnHref = continueTo?.href ?? null;
  const editorDraftKey = `${storageKey}:card-editor:${returnHref ?? "wallet"}`;
  function rememberFundingReturn(id: string) {
    const href = window.location.href;
    window.history.replaceState({
      ...window.history.state,
      fundingControlReturn: href,
      fundingControlBookmark: { id, top: window.scrollY },
      fundingBalanceDraft: { href, walletId, returnHref, amount, customAmount, selectedToken },
    }, "");
  }
  const restoredBalanceDraft = useRef(false);
  useLayoutEffect(() => {
    if (!ready || recovered || restoredBalanceDraft.current) return;
    const draft = window.history.state?.fundingBalanceDraft;
    if (draft?.href !== window.location.href || draft.walletId !== walletId || draft.returnHref !== returnHref) return;
    restoredBalanceDraft.current = true;
    if (typeof draft.customAmount === "string" && typeof draft.amount === "string"
      && (draft.amount === "" || (isFundingAmount(Number(draft.amount)) && Number(draft.amount) % 100 === 0))) {
      // Restore only the funding draft. The customer still reviews and approves the deposit.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setAmount(draft.amount);
      setCustomAmount(draft.customAmount);
    }
    if (draft.selectedToken === null || visibleTokens.includes(draft.selectedToken)) setSelectedToken(draft.selectedToken);
  }, [ready, recovered, returnHref, visibleTokens, walletId]);
  useLayoutEffect(() => {
    let timers: number[] = [];
    const stop = () => { timers.forEach(window.clearTimeout); timers = []; };
    function restore() {
      stop();
      const { fundingControlReturn: href, fundingControlBookmark: saved, fundingAmountReturnFocus } = window.history.state ?? {};
      if (href !== location.href || fundingAmountReturnFocus === href || returnToAmount.current || typeof saved?.id !== "string" || !Number.isFinite(saved.top)) return;
      function align() {
        if (location.href !== href || window.history.state?.fundingAmountReturnFocus === href || document.querySelector("dialog[open]")) return;
        const control = document.getElementById(saved.id);
        if (!control || control.closest("[hidden]")) return;
        window.scrollTo({ top: saved.top, behavior: "instant" });
        control.focus({ preventScroll: true });
        const bounds = control.getBoundingClientRect();
        if (bounds.top < (document.querySelector("header.sticky")?.getBoundingClientRect().bottom ?? 0) || bounds.bottom > innerHeight) revealBelowHeader(control);
      }
      timers = [0, 120, 400, 900].map(delay => window.setTimeout(align, delay));
    }
    restore();
    window.addEventListener("popstate", restore);
    window.addEventListener("pointerdown", stop);
    window.addEventListener("keydown", stop);
    window.addEventListener("wheel", stop, { passive: true });
    return () => {
      stop();
      window.removeEventListener("popstate", restore);
      window.removeEventListener("pointerdown", stop);
      window.removeEventListener("keydown", stop);
      window.removeEventListener("wheel", stop);
    };
  }, []);
  const nextCard = DEMO_CARD_FIXTURES.find(card => !visibleTokens.includes(card.token));
  const allSamplesSaved = DEMO_CARD_FIXTURES.every(fixture => cards.some(card => card.token === fixture.token));
  const cameraToken = nextCard?.token ?? selectedToken ?? DEMO_CARD_TOKEN;
  const cameraCard = cards.find(card => card.token === cameraToken);
  function openSavedCards(trigger?: HTMLElement) {
    if (manageCards && trigger?.closest("#add-card")) {
      const choices = document.querySelectorAll<HTMLInputElement>('#add-card input[name="cardChoice"]:enabled');
      focusFundingControl(Array.from(choices).find(choice => choice.checked) ?? choices[0] ?? null);
      return;
    }
    manageCardsOpener.current = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setManageCards(true);
    if (location.pathname === "/account/wallet") {
      const id = manageCardsOpener.current?.id;
      if (id && location.hash !== "#add-card") rememberFundingReturn(id);
      openWalletPanel("#add-card", { fundingSavedCardsReturn: window.location.href, fundingSavedCardsOpener: id || undefined });
    }
    else revealWalletSection("add-card", "add-card");
  }
  function closeSavedCards() {
    setManageCards(false);
    const origin = window.history.state?.fundingSavedCardsReturn;
    if (origin) {
      if (returnToAmount.current) {
        window.addEventListener("popstate", () => {
          if (window.location.href !== origin) return;
          window.history.replaceState({ ...window.history.state, fundingAmountReturnFocus: origin }, "");
          requestAnimationFrame(() => {
            if (window.location.href === origin) focusFundingControl(document.getElementById("demo-funding-custom-amount"));
          });
        }, { capture: true, once: true });
      }
      window.history.back();
      return;
    }
    if (window.location.hash === "#add-card" || window.location.hash.startsWith("#sample-payment-")) {
      const hash = `#${amountSection}`;
      openWalletPanel(hash, returnToAmount.current ? {
        ...window.history.state, fundingAmountReturnFocus: new URL(hash, window.location.href).href,
      } : null, true);
    }
    revealWalletSection(amountSection, amountSection);
    if (returnToAmount.current) return;
    const trigger = manageCardsOpener.current;
    if (trigger?.isConnected) focusFundingControl(trigger);
    else document.getElementById("funding-manage-cards")?.focus({ preventScroll: true });
  }
  function focusFundingControl(control: HTMLElement | null) {
    if (!control?.isConnected || document.querySelector("dialog[open]")) return;
    control.focus({ preventScroll: true });
    revealBelowHeader(control);
  }
  useLayoutEffect(() => {
    if (mobile && manageCards) {
      const heading = document.getElementById("funding-saved-cards-title");
      heading?.focus({ preventScroll: true });
      if (heading) revealBelowHeader(heading);
    } else if (mobile && (returnToAmount.current || window.history.state?.fundingAmountReturnFocus === window.location.href)) {
      const frame = requestAnimationFrame(() => {
        const amountField = document.getElementById("demo-funding-custom-amount");
        if (!amountField) return;
        returnToAmount.current = false;
        focusFundingControl(amountField);
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [mobile, manageCards]);
  function addCard(token?: DemoCardToken, trigger?: HTMLButtonElement) {
    if (!ready || locked || cardUnavailable) return;
    if (!token && allSamplesSaved) { openSavedCards(trigger); return; }
    cardEditorOpener.current = token && trigger?.id ? trigger.id : null;
    const editorToken = token ?? nextCard?.token ?? selectedToken ?? DEMO_CARD_TOKEN;
    // Only store the funding choice and fixture reference in this tab's editor history entry.
    const draft = {
      walletId, returnHref, editorToken, editingSavedCard: cards.some(card => card.token === editorToken),
      selectedToken, amountCents: amountIsValid ? Number(amount) : null, custom: Boolean(customAmount), customAmount,
    };
    try { sessionStorage.setItem(editorDraftKey, JSON.stringify(draft)); } catch { /* History still preserves the draft. */ }
    openWalletPanel(fundingEditorHash, { fundingCardDraft: draft });
  }
  const makeDefault = initialDefault ?? (selectedToken !== null && selectedToken === defaultToken);
  const confirmation = useRef<HTMLDialogElement>(null);
  const policyInput = useRef<HTMLInputElement>(null);
  const confirmationTrigger = useRef<HTMLButtonElement>(null);
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const settled = state.status === "succeeded" || state.status === "already_credited";
  useDialogBack(confirmationOpen && !settled, dismissConfirmation, pending, true, false, "funding-review", () => {
    if (settled || state.status !== "idle") return;
    if (!personalDemo) { openConfirmation(); return; }
    const snapshot = window.history.state?.fundingReview;
    if (!locked && !blocked && !cardUnavailable && snapshot?.scope === reviewStorageKey && snapshot.request === requestKey) {
      clearConfirmation();
      restoreDraft(snapshot.draft);
    }
  });
  const showConfirmation = useCallback(() => {
    if (!confirmation.current || confirmation.current.open) return;
    confirmation.current.showModal();
    setConfirmationOpen(true);
    policyInput.current?.focus();
  }, []);
  const [approved, setApproved] = useState(false);
  const [reviewNotice, setReviewNotice] = useState("");
  const reviewStorageKey = `${storageKey}:unsubmitted-review:${returnHref ?? "wallet"}`;
  useLayoutEffect(() => {
    if (!personalDemo || !confirmationOpen || recovered || settled || !window.history.state?.["zeroLossDialog-funding-review"]) return;
    const draft: FundingReviewDraft = { amountCents: Number(amount), custom: Boolean(customAmount), token: selectedToken,
      saved: cards.some(card => card.token === selectedToken), url: location.href };
    // Forward belongs to this browser's review even if a friend has since
    // changed the shared amount. The checkbox always needs fresh approval.
    return rememberDemoReview("zeroLossDialog-funding-review", "fundingReview", { scope: reviewStorageKey, request: requestKey, draft });
  }, [personalDemo, confirmationOpen, recovered, settled, amount, customAmount, selectedToken, cards, reviewStorageKey, requestKey]);
  const entryReviewMessage = personalDemo && !recovered ? entryFundingReviewMessage(continueTo) : undefined;
  const reviewDetails = JSON.stringify([amount, selectedToken, makeDefault, cardUnavailable, entryReviewMessage]);
  const [lastReviewDetails, setLastReviewDetails] = useState(reviewDetails);
  // Pending starts only after React has captured the approved FormData.
  if (lastReviewDetails !== reviewDetails || (pending && approved)) {
    setLastReviewDetails(reviewDetails);
    setApproved(false);
    if (approved && !pending) setReviewNotice("Your deposit details changed. Review them and confirm again.");
  }
  const openedReview = useRef(false);
  useEffect(() => {
    if (reviewOnMount && !blocked && !openedReview.current && confirmation.current) {
      openedReview.current = true;
      showConfirmation();
    }
  }, [reviewOnMount, blocked, showConfirmation]);
  function clearConfirmation() {
    setApproved(false);
    setReviewNotice("");
  }
  function openConfirmation() {
    if (!amountIsValid || (!recoveryOnly && selectedToken === null) || pending || (locked && !recovered) || (cardUnavailable && !recovered) || blocked) return;
    if (!personalDemo && !recovered && state.status === "idle") try {
      sessionStorage.setItem(reviewStorageKey, JSON.stringify({ amountCents: Number(amount), custom: Boolean(customAmount), token: selectedToken, saved: cards.some(card => card.token === selectedToken), url: window.location.href }));
    } catch { /* The review still works without tab storage. */ }
    clearConfirmation();
    showConfirmation();
    commitSharedAmount(amount, "funding-draft");
    if (personalDemo) window.dispatchEvent(new CustomEvent("zl-demo-funding-review", { detail: Number(amount) }));
  }
  const beforePaymentError = state.status === "error" && state.beforePayment === true;
  const locked = !ready || pending || (!beforePaymentError && (recovered || state.status !== "idle"));
  function commitSharedAmount(value: string, edit?: "funding-draft") {
    const detail = value === "" ? "funding:cleared" : "funding:" + value;
    if (personalDemo && !locked && readFundingSelection(detail) !== null)
      showPageChoice(amountSection, detail, true, edit);
  }
  useEffect(() => {
    if (!personalDemo || locked || confirmationOpen || recoveryOnly || manageCards || editingCard || showWholeDollarNotice) return;
    function follow(event: Event) {
      const detail = (event as CustomEvent<string>).detail;
      const cents = readFundingSelection(detail);
      if (cents === null || (customAmountEdited.current && document.activeElement?.id === "demo-funding-custom-amount")) return;
      customAmountEdited.current = false;
      const value = String(cents);
      setAmount(value);
      setCustomAmount(typeof cents === "number" && !presetAmounts.includes(value) ? String(cents / 100) : "");
      showPageChoice(amountSection, detail, false);
    }
    window.addEventListener("zl-demo-follow-page-detail", follow);
    return () => window.removeEventListener("zl-demo-follow-page-detail", follow);
  }, [personalDemo, locked, confirmationOpen, recoveryOnly, manageCards, editingCard, showWholeDollarNotice, amountSection]);
  const restoredReview = useRef(false);
  const restoreDraft = useCallback((draft: FundingReviewDraft | null) => {
    if (!draft || draft.url !== location.href || !isFundingAmount(draft.amountCents) || draft.amountCents % 100 !== 0) return;
    const token = demoCardFixture(draft.token)?.token;
    setAmount(String(draft.amountCents));
    setCustomAmount(draft.custom === true ? String(draft.amountCents / 100) : "");
    if (!token || !visibleTokens.includes(token) || (draft.saved && !cards.some(card => card.token === token))) {
      try { sessionStorage.removeItem(reviewStorageKey); } catch {}
      setSelectedToken(null);
      setCardMessage({ missingCard: "Your previous card is no longer available." });
      return;
    }
    setSelectedToken(token);
    showConfirmation();
  }, [cards, reviewStorageKey, showConfirmation, visibleTokens]);
  useEffect(() => {
    if (restoredReview.current || locked || blocked || cardUnavailable || !confirmation.current) return;
    restoredReview.current = true;
    if (window.location.hash === fundingEditorHash) return;
    if (personalDemo) {
      // Rejoining a shared wallet can land on this same URL. Only the browser
      // entry that opened the private confirmation may restore it on refresh.
      const entry = window.history.state;
      if (entry?.["zeroLossDialog-funding-review"] && entry.fundingReview?.scope === reviewStorageKey) {
        restoreDraft(entry.fundingReview.draft);
      }
      return;
    }
    try {
      restoreDraft(JSON.parse(sessionStorage.getItem(reviewStorageKey) ?? "null"));
    } catch { /* The deposit can still be reviewed normally. */ }
  }, [blocked, cardUnavailable, fundingEditorHash, locked, personalDemo, reviewStorageKey, restoreDraft]);
  useEffect(() => {
    const leaveFunding = () => {
      if (!confirmation.current?.open || pending || window.location.hash === "#add-funds") return;
      confirmation.current.close();
    };
    window.addEventListener("popstate", leaveFunding);
    window.addEventListener("hashchange", leaveFunding);
    return () => {
      window.removeEventListener("popstate", leaveFunding);
      window.removeEventListener("hashchange", leaveFunding);
    };
  }, [pending]);
  function discardReview() {
    setConfirmationOpen(false);
    if (!pending) requestAnimationFrame(() => focusFundingControl(confirmationTrigger.current));
    try { sessionStorage.removeItem(reviewStorageKey); } catch { /* The dialog still closes. */ }
    clearConfirmation();
  }
  function dismissConfirmation() {
    confirmation.current?.close();
    discardReview();
  }
  const [lastSavedCards, setLastSavedCards] = useState(savedCards);
  if (!locked && savedCards && savedCards !== lastSavedCards) {
    setLastSavedCards(savedCards);
    setCards(savedCards);
    if (deleteToken && !cardUnavailable && !savedCards.some(card => card.token === deleteToken)) setDeleteToken(null);
    const selectedCardRemoved = cards.some(card => card.token === selectedToken) && !savedCards.some(card => card.token === selectedToken);
    setVisibleTokens(savedCards.length ? savedCards.map(card => card.token) : cards.length ? [] : visibleTokens);
    const preferenceChanged = preferredDepositCard(savedCards) !== preferredDepositCard(lastSavedCards ?? []);
    setSelectedToken(current => {
      if (selectedCardRemoved) return null;
      const preferred = preferredDepositCard(savedCards);
      if (preferenceChanged && preferred) return preferred;
      // Keep an explicit empty choice or a new, unsaved sample card.
      if (current === null || savedCards.some(card => card.token === current)
        || (visibleTokens.includes(current) && !cards.some(card => card.token === current))) return current;
      return preferred ?? savedCards[0]?.token ?? null;
    });
    if (selectedCardRemoved) setCardMessage({ missingCard: "Your selected card was removed." });
    setDefaultToken(savedCards.find(card => card.isDefault)?.token ?? null);
    setArtwork(Object.fromEntries(savedCards.filter(card => card.artwork).map(card => [card.token, card.artwork])));
  }
  useEffect(() => {
    let currentHref = window.location.href;
    function syncEditor(event?: Event) {
      const href = window.location.href;
      const sameLocation = currentHref === href;
      currentHref = href;
      // A confirmation's history step leaves the open card list in place.
      if (event?.type === "popstate" && sameLocation) return;
      if (window.location.hash === "#add-card" || window.location.hash.startsWith("#sample-payment-")) {
        savedCardsReturn.current = window.history.state?.fundingSavedCardsReturn ?? null;
        const opener = window.history.state?.fundingSavedCardsOpener;
        if (typeof opener === "string") manageCardsOpener.current = document.getElementById(opener);
        setManageCards(true);
        revealWalletSection(window.location.hash.slice(1));
      } else if (savedCardsReturn.current && window.location.hash !== fundingEditorHash) {
        const returningToFunding = event?.type === "popstate" && window.location.href === savedCardsReturn.current;
        savedCardsReturn.current = null;
        setManageCards(false);
        if (returningToFunding) {
          const trigger = manageCardsOpener.current;
          if (returnToAmount.current) { revealWalletSection(amountSection, amountSection); return; }
          if (window.history.state?.fundingControlReturn === href) return;
          requestAnimationFrame(() => requestAnimationFrame(() => {
            if (window.location.href !== href || document.activeElement !== document.body && document.activeElement !== trigger && !document.activeElement?.closest("#add-card")) return;
            focusFundingControl(trigger?.isConnected ? trigger : document.getElementById("funding-add-card-trigger"));
          }));
        }
      } else if (event?.type === "hashchange" && (window.location.hash === "#add-funds" || window.location.hash === "#" + amountSection)) {
        // A linked visitor can leave the list without having opened it locally.
        setManageCards(false);
      }
      if (window.location.hash !== fundingEditorHash) {
        setEditingCard(null);
        return;
      }
      if (!ready || recovered || locked) return;
      let draft = window.history.state?.fundingCardDraft;
      if (!draft) try { draft = JSON.parse(sessionStorage.getItem(editorDraftKey) ?? "null"); } catch { /* Require a new amount if both stores failed. */ }
      const editorToken = demoCardFixture(draft?.editorToken)?.token;
      if (!editorToken || draft.walletId !== walletId || draft.returnHref !== returnHref) {
        if (!draft) {
          setAmount("");
          setCustomAmount("");
        }
        openWalletPanel("#add-funds", null, true);
        return;
      }
      const cents = draft.amountCents;
      const valid = isFundingAmount(cents) && cents % 100 === 0;
      setAmount(valid ? String(cents) : "");
      setCustomAmount(typeof draft.customAmount === "string" ? draft.customAmount : valid && draft.custom ? String(cents / 100) : "");
      if (draft.selectedToken === null || visibleTokens.includes(draft.selectedToken)) setSelectedToken(draft.selectedToken);
      if (cardUnavailable || draft.editingSavedCard !== cards.some(card => card.token === editorToken)) {
        openWalletPanel("#add-funds", null, true);
        return;
      }
      setEditingCard(editorToken);
      revealWalletSection(fundingCardEditorId);
    }
    if (window.location.hash === fundingEditorHash || window.location.hash === "#add-card" || window.location.hash.startsWith("#sample-payment-")) syncEditor();
    window.addEventListener("hashchange", syncEditor);
    window.addEventListener("popstate", syncEditor);
    return () => { window.removeEventListener("hashchange", syncEditor); window.removeEventListener("popstate", syncEditor); };
  }, [amountSection, fundingEditorHash, ready, recovered, locked, walletId, returnHref, editorDraftKey, cardUnavailable, cards, visibleTokens]);
  function reviewCardRemoval(token: DemoCardToken, deadline = Date.now() + 30_000) {
    setDeleteDeadline(deadline);
    setCardMessage("");
    deleteRevision.current = cards.find(card => card.token === token)?.revision;
    setDeleteToken(token);
  }
  useDialogBack(mobile && Boolean(deleteToken), () => {
    if (deleteToken) pendingCardRemoval.current = { token: deleteToken, deadline: deleteDeadline, revision: deleteRevision.current };
    dismissDeleteDialog();
  }, deletingCard, true, false, "funding-card-delete", () => {
    const review = pendingCardRemoval.current;
    if (mobile && !locked && !cardUnavailable && review && Date.now() < review.deadline && cards.some(card => card.token === review.token && card.revision === review.revision)) {
      reviewCardRemoval(review.token, review.deadline);
    }
  });
  function closeDeleteDialog() {
    setDeleteToken(null);
  }
  function dismissDeleteDialog() {
    closeDeleteDialog();
    const origin = deleteOpener.current;
    if (!mobile || !origin) return;
    const restore = () => {
      if (deleteOpener.current !== origin || !origin.control.isConnected || window.location.href !== origin.href || document.querySelector("dialog[open]")) return;
      const active = document.activeElement;
      if (active !== document.body && active !== origin.control && active?.id !== "add-card") return;
      origin.control.focus({ preventScroll: true });
      window.scrollTo({ top: origin.top, behavior: "instant" });
    };
    requestAnimationFrame(restore);
    window.setTimeout(restore, 100);
  }
  async function confirmDeleteCard() {
    if (!deleteToken || deletingCard) return;
    setDeletingCard(true);
    try {
      const result = await (deleteRevision.current ? deleteDemoPaymentMethod(deleteToken, deleteRevision.current, walletId) : deleteDemoPaymentMethod(deleteToken, undefined, walletId));
      setCardMessage(result.message);
      if (result.status === "succeeded") {
        const remainingVisible = visibleTokens.filter(token => token !== deleteToken);
        const remainingCards = cards.filter(card => card.token !== deleteToken);
        setCards(remainingCards);
        setVisibleTokens(remainingVisible);
        setSelectedToken(current => current === deleteToken ? preferredDepositCard(remainingCards) ?? remainingVisible[0] ?? null : current);
        setDefaultToken(current => current === deleteToken ? null : current);
        closeDeleteDialog();
        const position = visibleTokens.indexOf(deleteToken);
        const next = remainingVisible[Math.min(position, remainingVisible.length - 1)];
        requestAnimationFrame(() => {
          const target = (next ? document.getElementById(`sample-payment-${next}`) : null)
            ?? document.getElementById("funding-saved-cards-title");
          target?.focus({ preventScroll: true });
          if (target?.id) revealWalletSection(target.id);
        });
        router.refresh();
      }
    } catch {
      setCardMessage("Could not confirm the card was removed. Refresh your saved cards before trying again.");
    } finally { setDeletingCard(false); }
  }
  async function refreshDeletion(token: DemoCardToken) {
    setDeletingCard(true);
    try {
      const latest = await readDemoPaymentMethod(token, walletId);
      if (latest.status === "loaded" && latest.card === null) {
        const remainingCards = cards.filter(card => card.token !== token);
        setCards(remainingCards);
        setVisibleTokens(previous => previous.filter(card => card !== token));
        setSelectedToken(current => current === token ? preferredDepositCard(remainingCards) ?? remainingCards[0]?.token ?? null : current);
        setDefaultToken(current => current === token ? null : current);
        closeDeleteDialog();
        setCardMessage("The card was removed.");
        router.refresh();
        return false;
      }
      if (latest.status !== "loaded" || !latest.card?.revision) {
        setCardMessage("We couldn’t verify this card. Close this review and refresh your saved cards.");
        return false;
      }
      deleteRevision.current = latest.card.revision;
      setCardMessage("");
      return true;
    } catch {
      setCardMessage("We couldn’t verify this card. Try again when your connection returns.");
      return false;
    } finally { setDeletingCard(false); }
  }
  async function persistCard(token: DemoCardToken, asDefault: boolean) {
    setSavingCard(token);
    setCardMessage("");
    const data = new FormData();
    data.set("walletId", walletId);
    data.set("paymentMethod", token);
    data.set("makeDefault", String(asDefault));
    const existing = cards.find(card => card.token === token);
    if (artwork[token] && JSON.stringify(existing?.artwork) !== JSON.stringify(artwork[token])) {
      data.set("artwork", JSON.stringify(artwork[token]));
    }
    if (existing && !existing.revision) {
      setCardMessage("Refresh your saved cards before making changes.");
      setSavingCard(null);
      router.refresh();
      return;
    }
    if (existing?.revision) data.set("cardRevision", existing.revision);
    try {
      const result = await saveDemoPaymentMethod({ status: "idle" }, data).catch(() => null);
      if (result?.status === "error") {
        setCardMessage(result.message);
        if (result.stale) router.refresh();
        return;
      }
      let saved = result?.status === "succeeded" ? result.card : undefined;
      if (result?.status === "succeeded") setCardMessage(result.message);
      else {
        const latest = await readDemoPaymentMethod(token, walletId).catch(() => null);
        if (latest?.status !== "loaded" || !latest.card || !cardSaveMatches(latest.card, data)) {
          setCardMessage("We couldn’t confirm your card changes. Check your saved cards before trying again.");
          router.refresh();
          return;
        }
        saved = latest.card;
        setCardMessage(existing && !data.has("artwork") ? "Your default card preference was saved." : "Card saved.");
      }
      const fixture = demoCardFixture(token)!;
      setCards(previous => [...previous.filter(card => card.token !== token).map(card => ({ ...card, isDefault: asDefault ? false : card.isDefault })),
        saved ?? { ...previous.find(card => card.token === token), token, lastFour: fixture.lastFour, isDefault: asDefault, ...(artwork[token] ? { artwork: artwork[token] } : {}) }]);
      setDefaultToken(current => asDefault ? token : current === token ? null : current);
      router.refresh();
    }
    finally { setSavingCard(null); }
  }
  useEffect(() => {
    if (state.status === "succeeded" || state.status === "already_credited" || (state.status === "error" && state.beforePayment)) {
      try {
        if (state.status !== "error") sessionStorage.removeItem(cardChoiceKey);
        sessionStorage.removeItem(storageKey);
      } catch { /* DB recovery remains available. */ }
    }
  }, [state, storageKey, cardChoiceKey]);
  useEffect(() => {
    if ((state.status === "already_credited" || state.status === "succeeded") && !continueTo?.href) onSuccess(state.message);
  }, [state, continueTo?.href, onSuccess]);
  function acceptSavedCard(card: DemoCard, fromCamera = false) {
    setCards(previous => [...previous.filter(item => item.token !== card.token).map(item => ({ ...item, isDefault: card.isDefault ? false : item.isDefault, isDepositDefault: card.isDepositDefault ? false : item.isDepositDefault })), card]);
    setVisibleTokens(current => current.includes(card.token) ? current : [...current, card.token]);
    if (card.isDepositDefault) {
      if (mobile) chooseDepositCard(card.token);
      else setSelectedToken(card.token);
    }
    if (card.isDefault) setDefaultToken(card.token);
    else if (defaultToken === card.token) setDefaultToken(null);
    if (card.artwork) setArtwork(current => ({ ...current, [card.token]: card.artwork }));
    setCardMessage(`${demoCardFixture(card.token)?.issuer} •••• ${card.lastFour} saved${card.isDepositDefault ? " and selected for deposits" : ""}. No funds added.`);
    if (mobile || window.location.hash === fundingEditorHash) {
      openWalletPanel(mobile ? `#${amountSection}` : "#add-funds", null, true);
    }
    if (mobile) setManageCards(false);
    else if (fromCamera) setManageCards(true);
    revealWalletSection(mobile ? amountSection : fromCamera ? `sample-payment-${card.token}` : "add-funds");
    router.refresh();
  }
  const cameraSaved = (card: DemoCard) => acceptSavedCard(card, true);
  const cardPanel = <section id="add-card" aria-label="Add Credit Card" onKeyDown={event => {
    if (mobile && manageCards && event.key === "Escape" && !event.defaultPrevented && !document.querySelector("dialog[open]")) {
      event.preventDefault();
      closeSavedCards();
    }
  }} className={styles.demoCardsPanel} data-collapsed={!manageCards} hidden={mobile && !manageCards}>
      <div className={styles.demoCardsHeading}><div><h3 id="funding-saved-cards-title" tabIndex={-1}>{mobile || allSamplesSaved ? "Your saved cards" : "Add a card"}</h3><p>{allSamplesSaved ? "All five sample cards are saved. Choose a saved card to edit." : "Choose a supplied sample card. No real card details are accepted."}</p></div>
        <div className={styles.addCardActions}><button type="button" disabled={locked || cardUnavailable} onClick={event => addCard(undefined, event.currentTarget)}>{allSamplesSaved ? "Choose saved card" : "+ Add another card"}</button><MobileCardCamera walletId={walletId} token={cameraToken} savedCard={cameraCard} displayName={displayName} disabled={locked || cardUnavailable} onSaved={cameraSaved} /></div></div>
      <div className={styles.demoCardsGrid}>{visibleTokens.map(token => {
        const saved = cards.some(card => card.token === token);
        const artChanged = saved && JSON.stringify(artwork[token]) !== JSON.stringify(cards.find(card => card.token === token)?.artwork);
        const fixture = demoCardFixture(token);
        const cardName = fixture ? fixture.issuer + " ending " + fixture.lastFour : "sample card";
        return <DemoFundingCard key={token} token={token} selected={selectedToken === token} saved={saved} artwork={artwork[token]} confirmation={deleteToken === token ? <DeleteCardToast key={token} busy={deletingCard} message={cardMessage} parentHistory initialDeadline={deleteDeadline || undefined}
          mobileCard={mobile && fixture ? `${fixture.issuer} •••• ${fixture.lastFour}` : undefined}
          onUndo={dismissDeleteDialog} onReview={() => refreshDeletion(token)} onDelete={() => void confirmDeleteCard()} /> : null} actions={<>
          {!saved || artChanged ? <button type="button" className={styles.saveSampleCard} disabled={locked || cardUnavailable || savingCard !== null} onClick={() => void persistCard(token, defaultToken === token)}>{savingCard === token ? "Saving…" : artChanged ? "Save artwork" : "Save this card"}</button> : null}
          {allSamplesSaved ? <button type="button" id={"funding-edit-saved-" + token} aria-label={"Edit " + cardName} className={styles.seeCard} disabled={locked || cardUnavailable || savingCard !== null} onClick={event => addCard(token, event.currentTarget)}>Edit</button> : null}
          {saved ? <button type="button" aria-label={"Delete Card " + cardName} className={styles.deleteSampleCard} disabled={locked || cardUnavailable || deletingCard} onClick={event => {
            deleteOpener.current = mobile ? { control: event.currentTarget, href: window.location.href, top: window.scrollY } : null;
            reviewCardRemoval(token);
          }}>Delete Card</button> : null}
        </>}>
          <label className={styles.cardChoice}><input type="radio" name="cardChoice" aria-label={"Use " + cardName + " for this deposit"} checked={selectedToken === token} onChange={() => chooseDepositCard(token)} disabled={locked || cardUnavailable} />Use for this deposit</label>
          <label className={styles.cardChoice}><input type="checkbox" checked={defaultToken === token} onChange={() => {
            if (defaultToken === token) { if (saved) void persistCard(token, false); else setDefaultToken(null); }
            else { if (saved) void persistCard(token, true); else setDefaultToken(token); }
          }} disabled={locked || cardUnavailable || savingCard !== null} />Use as my default payment method</label>
        </DemoFundingCard>;
      })}</div>
      {visibleTokens.length === 0 ? <p className={styles.cardMessage}>No card selected. Add a sample card above to continue.</p> : null}
      {!mobile && cardUnavailable ? <p role="alert" className={styles.cardMessage}>Your saved payment methods couldn’t be loaded. Refresh before adding funds.</p> : null}
      {mobile && <button type="button" className={`${paymentStyles.secondary} ${styles.backToAmount}`} onClick={() => { returnToAmount.current = true; closeSavedCards(); }}>Back to amount</button>}
    </section>;
  if (editingCard) return <WalletCardEditor walletId={walletId} key={editingCard} token={editingCard} savedCard={cards.find(card => card.token === editingCard)} displayName={displayName} depositLabel={amountIsValid ? formatUsdFromCents(Number(amount)) : "unfinished"} disabled={locked || cardUnavailable} onAddCard={nextCard && cards.some(card => card.token === editingCard) ? () => addCard() : undefined} onCancel={() => {
    openWalletPanel("#add-funds", null, true);
    requestAnimationFrame(() => {
      focusFundingControl(document.getElementById(cardEditorOpener.current ?? "funding-add-card-trigger"));
    });
  }} onSaved={card => acceptSavedCard(card)} />;
  if (settled) return <div className="mt-5 space-y-3"><p role="status" className="text-sm leading-6 text-[#72ff9f]">{state.message}</p><div className="flex flex-wrap gap-3">{continueTo ? <Link data-demo-journey-link={continueTo.href.startsWith("/items/") || undefined} href={fundedProductEntryHref(continueTo.href)} className="flex min-h-11 items-center justify-center rounded-xl bg-[#31e800] px-4 text-sm font-extrabold text-[#002719]">{continueTo.label ?? "Continue your entry"} <span aria-hidden="true" className="ml-2">→</span></Link> : null}<button onClick={onNew} className="min-h-11 rounded-xl border border-cyan-300/40 px-4 text-sm font-bold text-cyan-300">Add more funds</button></div></div>;
  return <form id="funding-payment" action={action} onSubmit={event => {
    if (blocked || (!recoveryOnly && (!approved || !selectedToken || !amountIsValid || pending || (cardUnavailable && !recovered)))) {
      event.preventDefault();
      return;
    }
    // Save BEFORE sending. A reload/lost reply must reuse this logical payment.
    onStart();
    try { sessionStorage.setItem(storageKey, JSON.stringify({ key: requestKey, amount, awaitingReceipt: true, createdAt: new Date().toISOString(), destination: continueTo?.href,
      ...(recoveryOnly ? {} : { paymentMethod: selectedToken, makeDefault }) }));
      sessionStorage.removeItem(reviewStorageKey);
    } catch { /* Owner-scoped pending requests remain in the database. */ }
  }} className={styles.fundingForm} aria-label="Add funds">
    <input type="hidden" name="walletId" value={walletId} />
    <input type="hidden" name="idempotencyKey" value={requestKey} />
    <input type="hidden" name="amountCents" value={amount} />
    <input type="hidden" name="currency" value="USD" />
    <input type="hidden" name="paymentMethod" value={recoveryOnly ? "" : selectedToken ?? ""} />
    <input type="hidden" name="makeDefault" value={String(makeDefault)} />
    <input type="hidden" name="recoveryOnly" value={String(recoveryOnly)} />
    {continueTo ? <input type="hidden" name="returnTo" value={continueTo.href} /> : null}
    {!recoveryOnly && !desktop && cardPanel}
    {cardMessage ? <p role="status" className={styles.cardMessage}>{cardMessage}</p> : null}
    {!recoveryOnly && (mobile || (viewport && continueTo)) && <AccountSettingsLandingScroll target={amountSection}
      landingAlias={!mobile && continueTo ? "add-funds" : undefined} allScreens={!mobile}
      settleAfterNavigation restrictToTargetHash skipForHistoryKey={fundingLandingHistoryKeys} />}
    <div id={amountSection} className={styles.fundingAmountSection}>
      {mobile && !recoveryOnly && cardUnavailable ? <p role="alert" className={styles.cardMessage}>Your saved payment methods couldn’t be loaded. Refresh before adding funds.</p> : null}
      {continueTo?.entryQuantity ? <p className="mb-3 text-sm font-bold text-[#153354]">{continueTo.shortfallCents === 0 ? "Your wallet now covers this entry selection." : continueTo.depositCents ? `Add ${formatUsdFromCents(continueTo.depositCents)} to cover ${continueTo.entryQuantity} ${continueTo.entryQuantity === 1 ? "entry" : "entries"}. You can choose a larger deposit.` : `Add funds for your ${continueTo.entryQuantity} selected ${continueTo.entryQuantity === 1 ? "entry" : "entries"}.`} <Link data-demo-journey-link={continueTo.href.startsWith("/items/") || undefined} href={continueTo.href} className="inline-flex min-h-6 max-w-full items-center underline">{continueTo.label ?? "Back to this prize"}</Link>. Confirm your entries separately.</p> : null}
      {continueTo?.label === "Back to purchase option" ? <p className="mb-3 text-sm font-bold text-[#153354]">Add funds to complete your purchase. You’ll return to the same purchase option to confirm it.</p> : null}
      {!recoveryOnly ? <div className={styles.addCardActions}><button type="button" id="funding-add-card-trigger" className={styles.addCardShortcut} disabled={locked || cardUnavailable} onClick={event => addCard(undefined, event.currentTarget)}>{allSamplesSaved ? "Choose saved card" : "Add Card"}</button><MobileCardCamera walletId={walletId} token={cameraToken} savedCard={cameraCard} displayName={displayName} disabled={locked || cardUnavailable} onSaved={cameraSaved} /></div> : null}
      {!recoveryOnly ? <FundingCardPicker tokens={visibleTokens} value={selectedToken} disabled={locked || cardUnavailable} onChange={chooseDepositCard} /> : null}
      <div className={styles.fundingAmounts}>
      <WalletRollerPicker id="demo-funding-amount" label="Amount (USD)" placeholder="Choose an amount" options={presetChoices}
        value={selectedPreset} onChange={value => { setAmount(value); setCustomAmount(""); commitSharedAmount(value); }} disabled={locked} />
      <label className={styles.fundingAmountLabel} htmlFor="demo-funding-custom-amount">Add specific amount (USD)
        <input id="demo-funding-custom-amount" type="text" inputMode="numeric" autoComplete="off" placeholder="Enter a whole-dollar amount" aria-invalid={!amountIsValid} aria-describedby={!amountIsValid ? "funding-amount-error" : undefined} value={customAmount ? `$${customAmount}` : ""} onBlur={() => {
          // Clearing the field is a finished choice. Invalid or partial text stays local.
          if (customAmountEdited.current && (customAmount === "" || amount !== "")) commitSharedAmount(amount, "funding-draft");
          customAmountEdited.current = false;
        }} onKeyDown={event => { if (event.key === "Enter" && !recoveryOnly) { event.preventDefault(); openConfirmation(); } }} onChange={event => {
          customAmountEdited.current = true;
          const dollars = event.target.value.replace(/^\$/, "");
          if (dollars.includes(".") && !customAmount.includes(".")) {
            let acknowledged = wholeDollarAcknowledged.current;
            try { acknowledged ||= localStorage.getItem(noticeKey) === "understood"; } catch { /* The notice still works without browser storage. */ }
            if (!acknowledged) setShowWholeDollarNotice(true);
          }
          if (!dollars.includes(".")) setShowWholeDollarNotice(false);
          setCustomAmount(dollars);
          const cents = parseFundingDollars(dollars);
          setAmount(cents === null ? "" : String(cents));
        }} disabled={locked} className={styles.fundingAmountControl} />
      </label>
      </div>
    </div>
    {!locked && !amountIsValid ? <p id="funding-amount-error" role="alert" className={styles.fundingAmountError}>{amountOutsideRange ? "This amount is too large to record. Enter a smaller whole-dollar amount." : "Use whole dollars only, such as $50. Enter at least $1; decimal amounts are not accepted."}</p> : null}
    {showWholeDollarNotice ? <WholeDollarToast onClose={() => closeWholeDollarNotice()} onSave={() => closeWholeDollarNotice(true)} /> : null}
    <button ref={confirmationTrigger} type={recoveryOnly ? "submit" : "button"} data-demo-funding-review-trigger={!recoveryOnly || undefined} onClick={recoveryOnly ? undefined : openConfirmation} disabled={pending || !amountIsValid || (!recoveryOnly && selectedToken === null) || (cardUnavailable && !recovered) || blocked} className={`${styles.fundingSubmit} ${!recovered && state.status === "idle" ? styles.fundingSubmitAdd : ""}`}>{pending ? "Checking payment…" : beforePaymentError ? "Confirm deposit again" : recovered || state.status !== "idle" ? "Retry same request" : personalDemo && amountIsValid ? `Add ${formatUsdFromCents(Number(amount))} in demo funds` : "Add funds"}</button>
    {!recoveryOnly ? <dialog ref={confirmation} aria-labelledby="confirm-funding-title" onClose={() => { if (confirmationOpen) discardReview(); }} onCancel={event => { event.preventDefault(); if (!pending) dismissConfirmation(); }} className={`${styles.confirmationTicket} ${popupStyles.dialog} m-auto max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-lg p-4 text-white sm:p-6 shadow-2xl backdrop:bg-[#001027]/80`}>
      <div className={styles.confirmationContent}>
        <p className="text-xs font-black uppercase tracking-widest text-cyan-300">Secure deposit confirmation</p>
      <h2 id="confirm-funding-title" className="mt-3 text-2xl font-extrabold">Add {formatUsdFromCents(Number(amount))} to your balance?</h2>
      <p className="mt-2 text-sm text-[#b5cce4]">{selectedToken ? `${demoCardFixture(selectedToken)?.issuer} •••• ${demoCardFixture(selectedToken)?.lastFour} · USD · Simulation only` : visibleTokens.length ? "Your selected card was removed. Cancel and choose another card." : "Your selected card was removed. Cancel and use Add Card to continue."}</p>
      {reviewNotice && selectedToken ? <p role="status" className="mt-3 text-sm leading-6 text-amber-100">{reviewNotice}</p> : null}
      <p className="mt-4 text-sm leading-6">{personalDemo ? entryReviewMessage ?? "These demo funds stay in your playable wallet for entries and purchases." : "Deposits stay in your Zero Loss balance and cannot normally be withdrawn. Exceptional refund requests are reviewed separately. This does not limit your rights for unauthorized charges or payment errors."}</p>
      <label className="mt-4 flex items-start gap-3 text-sm leading-6"><input ref={policyInput} name="fundingPolicy" type="checkbox" value="funding-confirmation-v1" checked={approved} onChange={event => setApproved(event.target.checked)} required disabled={pending || !selectedToken || (cardUnavailable && !recovered)} className="mt-1 h-5 w-5 shrink-0 accent-[#31e800]" />I confirm this amount and understand how deposited funds can be used.</label>
      {state.status !== "idle" ? <p role="alert" className="mt-3 text-sm leading-6 text-amber-100">{state.message}</p> : null}
      <p className="mt-3 text-xs leading-5 text-[#b5cce4]">{personalDemo ? "Your sample card won’t be charged." : "No real money is charged. This simulated deposit requires your signed-in account and the confirmation above."}</p>
      </div>
      <div className="mt-4 flex shrink-0 gap-2"><button type="button" disabled={pending} onClick={dismissConfirmation} className="min-h-12 flex-1 rounded-xl border border-cyan-300/40 px-4 font-bold disabled:opacity-60">Cancel</button><button disabled={pending || blocked || !approved || !selectedToken || (cardUnavailable && !recovered)} className="min-h-12 min-w-0 flex-[2] rounded-xl bg-[#31e800] px-2 font-extrabold text-[#002719] disabled:opacity-60">{pending ? "Verifying deposit…" : `Confirm ${formatUsdFromCents(Number(amount))} deposit`}</button></div>
    </dialog> : null}
    {recovered && !beforePaymentError ? <p className="text-xs leading-5 text-amber-100">An earlier request was saved on this device. Retrying checks that payment; it does not create another one.</p> : null}
    {state.status !== "idle" ? <p role="status" className="text-sm leading-6 text-amber-100">{state.message}</p> : null}
    {blocked && ready && (
      blockingRequests?.length ? blockingRequests.map(request => <div key={request.id} className={styles.blockingDeposit}>
        <div><strong>{formatUsdFromCents(request.amount)} deposit needs attention</strong>
          <DepositReceiptDate request={request} timeZone={timeZone} />
          <p>{request.reconciliation === "discrepancy" ? "Payment and wallet records need review" : request.reconciliation === "credit_pending" ? "Payment received · credit pending" : "Request saved · not processed"}</p>
        </div>
        {request.reconciliation === "discrepancy" ? <Link href={depositSupportHref(request.idempotencyKey, continueTo?.href, false, continueTo?.entryDepositReturn)} className={paymentStyles.primary}>Contact Support</Link>
          : <button type="button" className={paymentStyles.primary} onClick={() => onRecover(request)} aria-label={`Check this deposit · ${formatUsdFromCents(request.amount)}`}>Check this deposit</button>}
      </div>) : <p role="status" className={styles.blockingDeposit}>We couldn’t verify your deposits. <AccountReadRetryButton label="Check deposits again" className={paymentStyles.secondary} /></p>
    )}
    <p className="text-xs font-bold leading-5 text-[#b5cce4]">Simulation only — no payment will be processed.</p>
    {!recoveryOnly && desktop && <div className={styles.desktopCards}>
      <div className={styles.savedHeading}><strong>Saved cards</strong><button id="funding-manage-cards" type="button" className={styles.manageCards} aria-expanded={manageCards} aria-controls="add-card" onClick={event => manageCards ? closeSavedCards() : openSavedCards(event.currentTarget)}>{manageCards ? "Close saved cards" : "Manage saved cards"}</button></div>
      {cards.length > 0 && <div className={styles.savedChoices}>{cards.map(card => <button key={card.token} type="button" disabled={locked || cardUnavailable} aria-pressed={card.token === selectedToken} onClick={() => chooseDepositCard(card.token)}>{demoCardFixture(card.token)?.issuer} · {card.lastFour}</button>)}</div>}
      <div hidden={!manageCards}>{cardPanel}</div>
    </div>}
    <div className={mobile && !recoveryOnly ? styles.mobileFundingActions : undefined}>
      {!recoveryOnly && mobile && <button id="funding-manage-cards" type="button" className={paymentStyles.secondary} aria-expanded={manageCards} aria-controls="add-card" onClick={event => manageCards ? closeSavedCards() : openSavedCards(event.currentTarget)}>Manage saved cards</button>}
      <div className={`${paymentStyles.actions} ${paymentStyles.pairedActions}`}><Link id="funding-back-to-wallet" href={walletBalanceHref} onNavigate={() => rememberFundingReturn("funding-back-to-wallet")} scroll={false} className={paymentStyles.secondary}>Back to wallet</Link><Link data-demo-journey-link data-demo-shopping-return={continueTo?.shoppingHref ? true : undefined} id="funding-continue-shopping" href={continueTo?.shoppingHref ?? "/"} onNavigate={() => rememberFundingReturn("funding-continue-shopping")} className={paymentStyles.confirm}>Continue Shopping</Link></div>
    </div>
  </form>;
}

export function DemoFundingForm({ requestKey, blocked = false, requests = noRequests, walletId = "test", savedCard = null, savedCards, cardUnavailable = false, continueTo, displayName, balanceLabel, timeZone }: { requestKey: string; blocked?: boolean; requests?: DemoFundingRequest[] | null; walletId?: string; savedCard?: DemoCard | null; savedCards?: DemoCard[]; cardUnavailable?: boolean; continueTo?: ContinueDestination; displayName?: string; balanceLabel?: string; timeZone?: string }) {
  const router = useRouter();
  const personalDemo = usePersonalDemoSession();
  const storageKey = `zero-loss-demo-request:${walletId}`;
  const [successMessage, setSuccessMessage] = useState("");
  const [receiptBalance, setReceiptBalance] = useState<string>();
  const [recoveredCredit, setRecoveredCredit] = useState<{ key: string; amount: number; date?: string; destination?: string }>();
  const [selectedDeposit, setSelectedDeposit] = useState<DemoFundingRequest>();
  const activeWallet = useRef("");
  const startingAmount = continueTo?.depositCents && isFundingAmount(continueTo.depositCents) && continueTo.depositCents % 100 === 0 ? String(continueTo.depositCents) : "2500";
  const [attempt, setAttempt] = useState<DepositAttempt>({ key: requestKey, amount: startingAmount, recovered: false, canRetry: false, ready: false });
  const newAttempt = useCallback(() => setAttempt({ key: crypto.randomUUID(), amount: startingAmount, recovered: false, canRetry: false, ready: true }), [startingAmount]);
  const onSuccess = useCallback((message: string, balance?: string, credit?: { key: string; amount: number; date?: string; destination?: string }) => {
    activeWallet.current = "";
    setReceiptBalance(balance);
    setRecoveredCredit(credit);
    setSelectedDeposit(undefined);
    try { sessionStorage.removeItem(storageKey); } catch { /* Server history still identifies completed requests. */ }
    setSuccessMessage(message);
    newAttempt();
    revealWalletSection("funding-success");
    // Re-read the ledger-backed wallet snapshot for the header, summary and history.
    router.refresh();
  }, [newAttempt, router, storageKey]);
  function interruptDeposit(original: DepositAttempt) {
    const createdAt = new Date().toISOString();
    try {
      sessionStorage.setItem(storageKey, JSON.stringify({ key: original.key, amount: original.amount, awaitingReceipt: true, createdAt, destination: original.destination,
        paymentMethod: original.initialToken, makeDefault: original.initialDefault }));
    } catch { /* The same request can still be checked on this page. */ }
    setAttempt({ ...original, createdAt });
  }
  useEffect(() => {
    // A background refresh must not replace the attempt the customer is confirming or checking.
    if (activeWallet.current === storageKey) return;
    let saved: { key: string; amount: string; createdAt?: string; destination?: string; initialDefault?: boolean; initialToken?: DemoCardToken; recoveryOnly: boolean; awaitingReceipt: boolean } | null = null;
    try {
      const value = JSON.parse(sessionStorage.getItem(storageKey) ?? "null");
      if (value && typeof value.key === "string" && /^[A-Za-z0-9_-]{16,128}$/.test(value.key)
        && isFundingAmount(Number(value.amount))) saved = {
          key: value.key, amount: value.amount, awaitingReceipt: value.awaitingReceipt === true,
          createdAt: typeof value.createdAt === "string" && Number.isFinite(Date.parse(value.createdAt)) ? value.createdAt : undefined,
          destination: typeof value.destination === "string" ? value.destination : undefined,
          initialDefault: typeof value.makeDefault === "boolean" ? value.makeDefault : undefined,
          initialToken: demoCardFixture(value.paymentMethod)?.token,
          recoveryOnly: !demoCardFixture(value.paymentMethod) || typeof value.makeDefault !== "boolean",
        };
    } catch { /* Storage unavailable: database request recovery is still supported. */ }
    // A completed request is historical, not a new deposit. Never reuse its key
    // after a redirect or after the customer has cleared their playable balance.
    const savedKey = saved?.key;
    const matching = savedKey ? requests?.find(request => request.idempotencyKey === savedKey) : undefined;
    // The owner-scoped request list is authoritative. A browser marker with no
    // matching request was never accepted; a reconciled one is already done.
    const returnedToAnotherPage = saved?.destination !== undefined && saved.destination !== continueTo?.href;
    const staleMarker = Boolean(saved && requests !== null && ((!saved.awaitingReceipt && !matching)
      || (matching?.reconciliation === "reconciled" && (!saved.awaitingReceipt || returnedToAnotherPage))));
    if (staleMarker) {
      try { sessionStorage.removeItem(storageKey); } catch { /* A later visit will check again. */ }
      saved = null;
    }
    if (saved?.awaitingReceipt) activeWallet.current = storageKey;
    setAttempt(current => saved ? { ...saved, recovered: true, canRetry: matching !== undefined && matching.reconciliation !== "discrepancy", ready: true }
      : staleMarker ? { key: requestKey, amount: startingAmount, recovered: false, canRetry: false, ready: true } : { ...current, ready: true });
  }, [storageKey, requests, requestKey, startingAmount, continueTo?.href]);
  useEffect(() => {
    const resumeFunding = () => { if (window.location.hash === "#add-funds") setSuccessMessage(""); };
    window.addEventListener("hashchange", resumeFunding);
    return () => window.removeEventListener("hashchange", resumeFunding);
  }, []);
  const recoveryRequest = requests?.find(request => request.idempotencyKey === (recoveredCredit?.key ?? attempt.key));
  const attemptedAt = recoveredCredit?.date ?? attempt.createdAt;
  const recoveryDate = recoveryRequest ? <DepositReceiptDate request={recoveryRequest} timeZone={timeZone} />
    : attemptedAt ? <time dateTime={attemptedAt}>{formatOfferDeadline(attemptedAt, timeZone)}</time> : undefined;
  const recoveryDestination = continueTo?.href === (recoveredCredit?.destination ?? attempt.destination) ? continueTo : undefined;
  function addMoreFunds() {
    setSuccessMessage("");
    // Start a fresh form entry so an in-flight balance refresh retains this fragment.
    if (personalDemo) openWalletPanel("#add-funds", null, true);
    revealWalletSection("add-funds");
  }
  if (successMessage && recoveredCredit && recoveryRequest?.reconciliation === "discrepancy") return <section className={paymentStyles.editor}>
    <p role="alert">The deposit needs review. The payment and Wallet records do not match.</p>
    <Link href={depositSupportHref(recoveredCredit.key, recoveryDestination?.href, false, recoveryDestination?.entryDepositReturn)}>Contact Support</Link>
  </section>;
  if (successMessage && recoveredCredit) return <section id="funding-success" aria-label="Deposit complete" className={paymentStyles.editor}>
    <DepositCreditedToast amount={recoveredCredit.amount} />
    <DepositReceipt amount={recoveredCredit.amount} date={recoveryDate} tone="ready" status={successMessage}>
      {receiptBalance && <p><strong>Balance after this deposit: {receiptBalance}</strong></p>}
      {recoveryDestination ? <ContinueAfterDeposit destination={recoveryDestination} /> : <Link href={walletBalanceHref} scroll={false} className={paymentStyles.confirm}>Back to wallet</Link>}
    </DepositReceipt>
    <div className={paymentStyles.actions}>
      {recoveryDestination && <Link href={walletBalanceHref} scroll={false} className={paymentStyles.secondary}>Back to wallet</Link>}
      <Link data-demo-journey-link href={recoveryDestination?.shoppingHref ?? "/"} className={paymentStyles.secondary}>Continue Shopping</Link>
      <a href="#payment-methods" className={paymentStyles.secondary}>View payment methods</a>
      <button type="button" data-demo-add-more-funds className={paymentStyles.secondary} onClick={addMoreFunds}>Add more funds</button>
    </div>
  </section>;
  if (successMessage) return <section id="funding-success" aria-label="Deposit complete" className={paymentStyles.editor}>
    <p role="status" className={paymentStyles.notice}>{successMessage}</p>
    {(receiptBalance ?? balanceLabel) ? <p><strong>{receiptBalance ? "Balance after this deposit" : "Current balance"}: {receiptBalance ?? balanceLabel}</strong></p> : null}
    <div className={`${paymentStyles.actions} ${paymentStyles.pairedActions}`}>
      <Link href={walletBalanceHref} scroll={false} className={paymentStyles.secondary}>Back to wallet</Link>
      <Link data-demo-journey-link href={continueTo?.shoppingHref ?? "/"} className={paymentStyles.confirm}>Continue Shopping</Link>
    </div>
    <div className={paymentStyles.actions}>
      {continueTo ? <Link data-demo-journey-link={continueTo.href.startsWith("/items/") || undefined} href={continueTo.href} className={paymentStyles.confirm}>{continueTo.label ?? "Continue your entry"}</Link> : null}
      <a href="#payment-methods" className={paymentStyles.secondary}>View payment methods</a>
      <button type="button" data-demo-add-more-funds className={paymentStyles.secondary} onClick={addMoreFunds}>Add more funds</button>
    </div>
  </section>;
  if (selectedDeposit) {
    const request = requests?.find(item => item.idempotencyKey === selectedDeposit.idempotencyKey) ?? selectedDeposit;
    return <DepositRecovery key={request.id} requestKey={request.idempotencyKey} walletId={walletId} amount={request.amount}
      date={<DepositReceiptDate request={request} timeZone={timeZone} />} initialStatus={request.reconciliation === "reconciled" ? undefined : request.reconciliation}
      onBack={() => { setSelectedDeposit(undefined); revealWalletSection("funding-payment"); }}
      onCredit={(amount, balance) => onSuccess("Deposit credited to your wallet.", formatUsdFromCents(balance), { key: request.idempotencyKey, amount, destination: continueTo?.href })} />;
  }
  if (attempt.awaitingReceipt) return <DepositRecovery focusRecoveryAction requestKey={attempt.key} walletId={walletId} amount={Number(attempt.amount)}
    date={recoveryDate} initialStatus={recoveryRequest?.reconciliation === "credit_pending" || recoveryRequest?.reconciliation === "not_processed" ? recoveryRequest.reconciliation : undefined}
    onCredit={(credited, balance) => onSuccess(`Your ${formatUsdFromCents(credited)} demo deposit was credited to your wallet.`, formatUsdFromCents(balance), { key: attempt.key, amount: credited, date: attempt.createdAt, destination: attempt.destination })}
    onReview={() => setAttempt(current => ({ ...current, awaitingReceipt: false, reviewOnMount: true }))} />;
  const blockingRequests = requests?.filter(request => request.reconciliation !== "reconciled") ?? null;
  return <>
    <FundingAttempt key={`${attempt.key}:${attempt.ready}`} requestKey={attempt.key} walletId={walletId} ready={attempt.ready} reviewOnMount={attempt.reviewOnMount} initialAmount={attempt.amount} recovered={attempt.recovered} storageKey={storageKey}
    displayName={displayName} savedCard={savedCard} savedCards={savedCards} initialDefault={attempt.initialDefault} initialToken={attempt.initialToken} recoveryOnly={attempt.recoveryOnly || (attempt.recovered && Number(attempt.amount) % 100 !== 0)} cardUnavailable={cardUnavailable}
    blocked={!attempt.ready || ((blocked || blockingRequests === null || blockingRequests.length > 0) && !attempt.canRetry)}
    blockingRequests={blockingRequests} onRecover={setSelectedDeposit} timeZone={timeZone}
    continueTo={attempt.recovered && attempt.destination && attempt.destination !== continueTo?.href ? undefined : continueTo}
    onInterrupted={interruptDeposit} onNew={newAttempt} onSuccess={onSuccess} onStart={() => { activeWallet.current = storageKey; setSuccessMessage(""); }} />
  </>;
}

export function DemoFundingRequests({ walletId, requests, shoppingHref = "/", sharedWeek, focusRequest, focusAction, hiddenIds = [], hideArchived = false, canResetDemoHistory = false, timeZone }: { walletId?: string; requests: DemoFundingRequest[] | null; shoppingHref?: string; sharedWeek?: string; focusRequest?: string; focusAction?: "receipt"; hiddenIds?: string[]; hideArchived?: boolean; canResetDemoHistory?: boolean; timeZone?: string }) {
  const locale = useAccountLocale();
  const personalDemo = usePersonalDemoSession();
  const [showArchived, setShowArchived] = useState(false);
  const desktop = useMenuViewport() === "desktop";
  const [allDeposits, setAllDeposits] = useState(false);
  const [receipt, setReceipt] = useState<string | null>(null);
  const [retainedEnd, setRetainedEnd] = useState(0);
  const viewKey = walletId ? `zero-loss-deposit-view:${walletId}` : null;
  function remember(start: number, size: number, all: boolean, opened: string | null, loadedEnd = 0) {
    if (viewKey) try { sessionStorage.setItem(viewKey, JSON.stringify({ start, size, all, receipt: opened, loadedEnd })); } catch { /* The list remains usable. */ }
  }
  function clearReceiptLink() {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("depositRow")) return;
    url.searchParams.delete("depositRow");
    url.searchParams.delete("depositAction");
    url.hash = "payment-deposits";
    window.history.replaceState(window.history.state, "", url);
  }
  function close(fromVisitor: boolean) {
    clearReceiptLink();
    batches.reset();
    setAllDeposits(false);
    setReceipt(null);
    setRetainedEnd(0);
    remember(0, 5, false, null);
    document.getElementById("payment-deposits-heading")?.focus({ preventScroll: true });
    document.getElementById("payment-deposits")?.scrollIntoView?.({ block: "start", behavior: "auto" });
    if (personalDemo) showPageChoice("payment-deposits", "deposit-list:closed", fromVisitor);
  }
  const hidden = new Set(hiddenIds);
  const returningToArchived = !hideArchived && requests?.some(request => request.idempotencyKey === focusRequest && hidden.has(request.id));
  const [dismissedArchiveReturn, setDismissedArchiveReturn] = useState<string>();
  const includeArchived = (showArchived || Boolean(returningToArchived && dismissedArchiveReturn !== focusRequest)) && !hideArchived;
  function toggleArchive() {
    if (includeArchived && returningToArchived) {
      const url = new URL(window.location.href);
      if (url.searchParams.get("depositRow") === focusRequest) {
        url.searchParams.delete("depositRow");
        url.searchParams.delete("depositAction");
        url.hash = "payment-deposits";
        window.history.replaceState(window.history.state, "", url);
      }
    }
    setDismissedArchiveReturn(focusRequest);
    setShowArchived(!includeArchived);
    setAllDeposits(false);
    setReceipt(null);
    setRetainedEnd(0);
    batches.reset();
    remember(0, 5, false, null);
  }
  const visibleRequests = includeArchived ? requests : requests?.filter(request => !hidden.has(request.id));
  const needsCheck = (request: DemoFundingRequest) => request.reconciliation !== "reconciled" && !hidden.has(request.id);
  const depositsToCheck = visibleRequests?.filter(needsCheck) ?? [];
  const week = sharedWeek && visibleRequests ? getDepositWeeks(visibleRequests, new Date().toISOString(), timeZone)?.weeks.find(row =>
    new Date(row.start).toISOString().slice(0, 10) === sharedWeek &&
    (!focusRequest || row.receipts.some(request => request.idempotencyKey === focusRequest))) : undefined;
  const displayRequests = week ? week.receipts : visibleRequests?.filter(request => !needsCheck(request));
  if (desktop) displayRequests?.sort((a, b) =>
    Date.parse(b.postedAt ?? b.created_at) - Date.parse(a.postedAt ?? a.created_at) || b.id.localeCompare(a.id));
  const count = displayRequests?.length ?? 0;
  const focusIndex = focusRequest ? (displayRequests?.findIndex(request => request.idempotencyKey === focusRequest) ?? -1) : -1;
  const focusId = focusRequest
    ? depositsToCheck.find(request => request.idempotencyKey === focusRequest)?.id ?? displayRequests?.[focusIndex]?.id ?? null
    : null;
  const previousFocus = useRef(focusRequest);
  const { list: listRef, ...batches } = useTicketBatches<HTMLUListElement>(count, 5, 0, desktop ? "pages" : "fit");
  const restoreRange = batches.restoreRange;
  useEffect(() => {
    try {
      const saved = viewKey ? JSON.parse(sessionStorage.getItem(viewKey) ?? "null") : null;
      const closedRow = Boolean(previousFocus.current && !focusRequest && window.location.hash === "#payment-deposits");
      previousFocus.current = focusRequest;
      const start = Number.isSafeInteger(saved?.start) && saved.start >= 0 ? saved.start : 0;
      const size = Number.isSafeInteger(saved?.size) && saved.size > 0 ? saved.size : 5;
      const loadedEnd = Number.isSafeInteger(saved?.loadedEnd) && saved.loadedEnd > 0 ? saved.loadedEnd : 0;
      if (saved || focusId) restoreRange(focusIndex >= Math.max(loadedEnd, start + size) ? focusIndex : start, size);
      if (!saved && !focusRequest && !closedRow) return;
      // The requested row takes precedence over a previous disclosure in this tab.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setAllDeposits(saved?.all === true || (desktop && focusIndex >= 6));
      setReceipt(focusRequest ? focusId : (!closedRow && typeof saved?.receipt === "string" ? saved.receipt : null));
      // Opening the receipt makes a row taller. The viewport measurement may
      // shrink the batch, but the customer's already-loaded rows stay in it.
      setRetainedEnd(loadedEnd);
    } catch { /* Use the first batch. */ }
  }, [viewKey, restoreRange, focusId, focusIndex, focusRequest, desktop]);
  const end = desktop ? Math.min(count, allDeposits ? count : 6) : Math.min(count, Math.max(batches.end, retainedEnd));
  const focusedRow = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!focusId) { focusedRow.current = null; return; }
    if (focusIndex >= end || receipt !== focusId) return;
    const frame = requestAnimationFrame(() => {
      const row = document.getElementById(`deposit-row-${focusId}`);
      if (!row || focusedRow.current === row) return;
      focusedRow.current = row;
      const action = row.querySelector<HTMLElement>(focusAction === "receipt" ? "[data-deposit-receipt]" : "[data-deposit-credit]") ?? row;
      action.focus({ preventScroll: true });
      row.scrollIntoView?.({ block: "nearest", behavior: "instant" });
      revealBelowHeader(action);
    });
    return () => cancelAnimationFrame(frame);
  }, [end, focusAction, focusId, focusIndex, receipt]);
  const nextRow = useRef<string | null>(null);
  function revealDepositRow(row: HTMLElement) {
    if (!desktop && listRef.current) listRef.current.scrollTop += row.getBoundingClientRect().top - listRef.current.getBoundingClientRect().top;
    row.focus({ preventScroll: true });
    const header = Math.max(0, document.querySelector("header.sticky")?.getBoundingClientRect().bottom ?? 0);
    window.scrollTo({ top: Math.max(0, window.scrollY + row.getBoundingClientRect().top - header - 12), behavior: "instant" });
  }
  useLayoutEffect(() => {
    if (!nextRow.current) return;
    const row = document.getElementById(nextRow.current);
    if (row) {
      nextRow.current = null;
      revealDepositRow(row);
    }
  });
  function showDepositBatch(index: number, fromVisitor: boolean) {
    const first = displayRequests?.[index];
    if (!first) return;
    const rowId = `deposit-row-${first.id}`;
    const existing = document.getElementById(rowId);
    if (existing) revealDepositRow(existing);
    else nextRow.current = rowId;
    if (desktop) setAllDeposits(true);
    else restoreRange(index, batches.size);
    remember(desktop ? batches.start : index, batches.size, desktop || allDeposits, receipt, Math.max(end, index + 1));
    if (personalDemo) showPageChoice("payment-deposits", "deposit-list:" + first.idempotencyKey, fromVisitor);
  }
  useEffect(() => {
    if (!personalDemo) return;
    function follow(event: Event) {
      const detail = (event as CustomEvent<string>).detail;
      if (!detail?.startsWith("deposit-list:")) return;
      const row = detail.slice("deposit-list:".length);
      if (row === "closed") close(false);
      else {
        const index = displayRequests?.findIndex(request => request.idempotencyKey === row) ?? -1;
        if (index >= 0) showDepositBatch(index, false);
      }
    }
    window.addEventListener("zl-demo-follow-page-detail", follow);
    return () => window.removeEventListener("zl-demo-follow-page-detail", follow);
  });
  const twoColumns = desktop && end > 3;
  const controls = { ...batches, remaining: count - end, expanded: desktop ? allDeposits && count > 6 : batches.expanded,
    close: () => close(true), listId: "wallet-deposit-list", noun: "deposits", more: () => showDepositBatch(end, true) };
  function renderDeposit(request: DemoFundingRequest) {
    return <li key={request.id} id={`deposit-row-${request.id}`} tabIndex={-1} className="p-4">
        <details className={styles.depositMeta} data-demo-deposit-row={request.idempotencyKey} open={receipt === request.id} onToggle={event => {
          const isOpen = event.currentTarget.open;
          if (!isOpen && receipt !== request.id) return;
          const next = isOpen ? request.id : null;
          if (next === receipt) return;
          if (!isOpen && request.id === focusId) clearReceiptLink();
          setReceipt(next);
          if (isOpen) setRetainedEnd(current => Math.max(current, end));
          remember(batches.start, batches.size, allDeposits, next, end);
          if (isOpen && !desktop && event.currentTarget.matches(":focus-within")) {
            const details = event.currentTarget;
            requestAnimationFrame(() => {
              if (!details.isConnected || !details.open) return;
              const action = Array.from(details.querySelectorAll("a")).at(-1);
              if (action && action.getBoundingClientRect().bottom > (window.visualViewport?.height ?? window.innerHeight) - 12) {
                action.scrollIntoView?.({ block: "nearest", behavior: "instant" });
              }
            });
          }
        }}>
          <summary><DepositReceiptDate request={request} timeZone={timeZone} /><span className="sr-only"> · Request number</span></summary>
          <p>Request {request.id}</p><div className="flex flex-wrap items-center gap-x-3 gap-y-1 [&_a]:inline-flex [&_a]:min-h-6 [&_a]:items-center"><DepositCreditLink request={request} shoppingHref={shoppingHref} week={week ? sharedWeek : undefined} fromDeposits timeZone={timeZone} />
          {request.reconciliation === "reconciled" && <p><Link href={withDepositContext(depositRecoveryHref(request.idempotencyKey, true), week ? sharedWeek : undefined, shoppingHref)} data-deposit-receipt data-history-return onNavigate={() => {
            remember(batches.start, batches.size, allDeposits, request.id, end);
          }} aria-label={"View deposit receipt for " + depositReceiptLabel(request, timeZone, locale)} className="font-bold underline">View deposit receipt</Link></p>}</div>
        </details>
        <p className={`${styles.depositAmounts} flex flex-wrap justify-between gap-2 text-sm font-bold text-white`}><span>{formatUsdFromCents(request.amount)} USD</span><span data-reconciliation={request.reconciliation}>{({ reconciled: "Payment & credit matched", credit_pending: "Payment received · credit pending", not_processed: "Request saved · not processed", discrepancy: "Needs review" })[request.reconciliation]}</span></p>
        {request.reconciliation === "discrepancy" ? <p role="alert" className="mt-2 text-xs text-amber-100">This payment needs operator review. Do not make another payment to correct it. <Link href={depositSupportHref(request.idempotencyKey, undefined, true)} className="font-bold text-[#075b8c] underline">Contact Support</Link></p> : request.reconciliation !== "reconciled" ? <Link href={withDepositContext(depositRecoveryHref(request.idempotencyKey, true), week ? sharedWeek : undefined, shoppingHref)} className={paymentStyles.secondary}>Check this deposit</Link> : null}
      </li>;
  }
  return <section id="payment-deposits" className={styles.fundingRequests} aria-labelledby="payment-deposits-heading">
    {!focusRequest || !focusId ? <AccountSettingsLandingScroll target="payment-deposits" focusTarget={focusRequest && requests && dismissedArchiveReturn !== focusRequest ? "unavailable-deposit-receipt" : "payment-deposits-heading"} allScreens restrictToTargetHash /> : null}
    <div className={styles.depositHeading}><h2 id="payment-deposits-heading" tabIndex={-1}>Payment deposits{week ? " · " + week.label : ""}</h2><Link data-demo-journey-link href={shoppingHref} className={styles.depositShoppingButton}>Continue shopping</Link></div>
    <p className="mt-2 text-sm text-[#b5cce4]">Deposits are separate from posted ledger credits. Check an interrupted deposit here.</p>
    {focusRequest && requests && !focusId && dismissedArchiveReturn !== focusRequest ? <p id="unavailable-deposit-receipt" role="status" tabIndex={-1} className="mt-3 text-sm text-amber-100">This deposit receipt is unavailable. You can still browse your payment deposits below.</p> : null}
    {depositsToCheck.length > 0 && <section className={styles.depositsToCheck} aria-labelledby="deposits-to-check-heading">
      <h3 id="deposits-to-check-heading">Deposits to check</h3>
      <ul>{depositsToCheck.map(renderDeposit)}</ul>
    </section>}
    {requests === null ? <p role="alert" className="mt-3 text-sm text-amber-100">Payment status unavailable. Don’t start another payment until this can be checked.</p>
      : count > 0 ? <><TicketBatchControls {...controls} top />{twoColumns && <WalletColumnHeadings />}<ul id={controls.listId} tabIndex={-1} ref={listRef} data-columns={twoColumns ? 2 : 1} style={twoColumns ? { gridTemplateRows: `repeat(${Math.ceil(end / 2)}, auto)` } : undefined} className={`${batchStyles.rows} mt-4 divide-y divide-white/10 rounded-2xl border border-white/10 bg-[#06223d]`}>{displayRequests?.slice(0, end).map(renderDeposit)}</ul></>
      : depositsToCheck.length === 0 && <p className="mt-3 text-sm text-[#b5cce4]">{hiddenIds.length ? hideArchived ? "Your demo payment-deposit history has been reset." : "No payment deposits in this demo view. Archived deposits can be viewed below." : "No payment deposits yet."}</p>}
    <TicketBatchControls {...controls} />
    {requests && canResetDemoHistory && requests.some(request => !hidden.has(request.id)) ? <DemoHistoryClearButton kind="deposits" walletId={walletId} /> : null}
    {!hideArchived && hiddenIds.length > 0 ? <button type="button" className={styles.archiveToggle} onClick={toggleArchive} aria-expanded={includeArchived}>{includeArchived ? "Hide archived demo deposits" : `View archived demo deposits (${hiddenIds.length})`}</button> : null}
  </section>;
}
