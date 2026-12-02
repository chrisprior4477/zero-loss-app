"use client";

import { entryCountdownMessage } from "@/lib/entries/request";

import { remainingEntryUndoMilliseconds } from "@/lib/entries/request";
import Image from "next/image";
import Link from "next/link";
import { authNavigationHref } from "@/lib/auth/entry-return";
import { entryResultWithShoppingOrigin } from "@/lib/catalog/viewed-product";
import { productHrefWithBrowseReturn } from "@/lib/catalog/product-return";
import { useRouter } from "next/navigation";
import { revealBelowHeader } from "@/lib/account/landing-position";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { usePersonalDemoSession } from "@/components/layout/PersonalDemoSession";
import { checkSavedPreviewEntry, confirmPendingEntryRequest, createPreviewEntry, resolvePendingEntryRequest, type PreviewEntryActionState } from "@/lib/entries/actions";
import { ENTRY_REQUEST_CREATED_EVENT, ENTRY_REQUEST_EVENT, ENTRY_REQUEST_ROUTED_EVENT, undoEntryLabel, type EntryRequest } from "@/lib/entries/request";
import type { EntryRequestHead } from "@/lib/entries/request-head";
import { isEntryQuantity, parseEntryQuantity } from "@/lib/entries/quantity";
import { initializeSampleCrewPreview, sampleCrewPeople, useSampleCrewPreviews } from "@/lib/crew/sample-preview";
import { formatUsdFromCents } from "@/lib/wallet/money";
import { AccountSettingsLandingScroll } from "./AccountSettingsLandingScroll";
import { EntryOutcomeEmailPreference } from "./EntryOutcomeEmailPreference";
import { EntryUndoCountdown } from "@/components/product/EntryUndoCountdown";
import { entrySelectionMark, readEntrySelectionMark, FOLLOW_ENTRY_SELECTION, SHARED_ENTRY_SELECTION } from "@/lib/personal-demo/shared-view";
import { EntryQuantityInput } from "@/components/product/EntryQuantityInput";
import { EntryActivityReturnLink, useSelectedEntryTicket } from "./EntryTicketRail";
import { sharePrizeWithCrew } from "@/lib/crew/actions";
import { entryReviewFundingHref, entryReviewHref } from "@/lib/wallet/funding-navigation";
import { useEntryWalletFunding } from "@/lib/wallet/wallet-funding-context";
import { InsufficientFundsNotice } from "@/components/wallet/InsufficientFundsNotice";
import { accountLandingTop } from "@/lib/account/landing-position";
import styles from "./entry-page.module.css";

type CrewMember = { id: string; name: string; avatarUrl: string | null };
const crewDraftKey = "zero-loss-entry-crew-return";

function saveCrewDraft(key: string, ownerId: string | undefined, entryId: string | undefined, recipients: string[]) {
  if (!ownerId || !entryId) return;
  try {
    if (!recipients.length) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify({ ownerId, entryId, recipients, expires: Date.now() + 30 * 60_000 }));
  } catch { /* Browsers may disable tab storage. */ }
}

function shortPrizeName(slug: string, title: string) {
  if (slug === "playstation-5-slim") return "PlayStation 5";
  if (slug === "samsung-m70h-tv") return "Samsung TV";
  return title.length <= 26 ? title : "this prize";
}

function resultInActivity(href: string | null, fillsPool: boolean, entryId?: string | null, shoppingOrigin?: string): string | null {
  if (!href) return null;
  if (href.startsWith("/account/entries?filter=completion")) return entryResultWithShoppingOrigin(href, shoppingOrigin);
  if (href.startsWith("/account/wallet?reward=")) {
    const params = new URLSearchParams({ filter: "prize" });
    if (entryId) params.set("viewed", entryId);
    return `/account/entries?${params}`;
  }
  if (!fillsPool || !href.startsWith("/account/entries")) return null;
  const exactEntry = entryId ?? new URL(href, "https://example.invalid").searchParams.get("entry");
  return exactEntry ? `/account/entries?${new URLSearchParams({ viewed: exactEntry })}` : "/account/entries";
}

export function EntryPageActions({ itemTitle, itemImage, slug, entryId, ownerId, initialQuantity = 1, resumeReview = false, initialReceipt = null, remaining, entryPriceCents, balanceCents, entryEnabled, requestKey, requestHead, crew, senderName, emailEnabled, returnHref, transactionReturnHref, notificationReturnHref, entryContext }: {
  entryId?: string; ownerId?: string; initialQuantity?: number; resumeReview?: boolean; initialReceipt?: EntryRequest | null;
  itemTitle: string; itemImage: string; slug: string; remaining: number | null; entryPriceCents: number | null; balanceCents: number | null; entryEnabled: boolean; requestKey: string;
  requestHead: EntryRequestHead; crew: CrewMember[]; senderName: string; emailEnabled: boolean | null; returnHref: string; transactionReturnHref?: string; notificationReturnHref?: string;
  entryContext?: { browse?: string; transaction?: string; walletView?: string; fromOrders?: string; orderFilter?: string; alerts?: string; notice?: string };
}) {
  const router = useRouter();
  const crewReturnEntry = useSelectedEntryTicket()?.selected ?? entryId;
  const personalDemo = usePersonalDemoSession();
  const crewSelectionKey = personalDemo && ownerId && crewReturnEntry ? `${crewDraftKey}:${ownerId}:${crewReturnEntry}` : crewDraftKey;
  const [nextOpen, setNextOpen] = useState(false);
  const [localReview, setLocalReview] = useState(false);
  useEffect(() => {
    const follow = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      if (detail === "next:1" || detail === "next:0") setNextOpen(detail === "next:1");
    };
    window.addEventListener("zl-demo-follow-page-detail", follow);
    return () => window.removeEventListener("zl-demo-follow-page-detail", follow);
  }, []);
  const [typedLimit, setTypedLimit] = useState<number | null>(null);
  const [quantity, setQuantity] = useState(() => Math.min(isEntryQuantity(initialQuantity) ? initialQuantity : 1, isEntryQuantity(remaining) ? remaining : 1));
  const [invalidQuantity, setInvalidQuantity] = useState<string | null>(null);
  const [checkoutOpen, setCheckoutOpen] = useState(resumeReview || initialReceipt !== null);
  const [approvedQuote, setApprovedQuote] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [actionError, setActionError] = useState("");
  const [result, setResult] = useState<PreviewEntryActionState>({ status: "idle" });
  const [receipt, setReceipt] = useState<EntryRequest | null>(initialReceipt);
  const [localUndoId, setLocalUndoId] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [submissionKey, setSubmissionKey] = useState(requestKey);
  const [latestRequestId, setLatestRequestId] = useState(initialReceipt?.requestId ?? requestHead.requestId);
  const [createdHereRequestId, setCreatedHereRequestId] = useState<string | null>(null);
  const attemptedForm = useRef<FormData | null>(null);
  const submissionStorageKey = ownerId ? `zero-loss:entry-details:attempt:${ownerId}:${slug}` : null;
  const restoredAttempt = useRef<string | null>(null);
  const activeRequestId = useRef<string | null>(initialReceipt?.requestId ?? null);
  const latestReceipt = useRef<EntryRequest | null>(initialReceipt);
  const lastServerHead = useRef(requestHead.requestId);
  const checkout = useRef<HTMLDivElement>(null);
  const closingRequest = useRef(false);
  const crewRail = useRef<HTMLDivElement>(null);
  const [crewEdges, setCrewEdges] = useState({ start: true, end: true });
  const railDrag = useRef<{ pointerId: number; startX: number; scrollLeft: number } | null>(null);
  const sampleNames = useSampleCrewPreviews();
  const sampleNamesKey = sampleNames.join("|");
  const [crewSelection, setSelectedCrew] = useState<string[]>([]);
  const [demoAlertPrepared, setDemoAlertPrepared] = useState(false);
  const [crewSharePending, setCrewSharePending] = useState(false);
  const [crewShareMessage, setCrewShareMessage] = useState("");
  const [crewShareError, setCrewShareError] = useState(false);
  const [activeCrewKey, setActiveCrewKey] = useState(crewSelectionKey);
  const crewShareRequest = useRef<symbol | null>(null);
  useLayoutEffect(() => () => { crewShareRequest.current = null; }, [crewSelectionKey]);
  if (activeCrewKey !== crewSelectionKey) {
    setActiveCrewKey(crewSelectionKey);
    setSelectedCrew([]);
    setDemoAlertPrepared(false);
    setCrewShareMessage("");
    setCrewShareError(false);
    setCrewSharePending(false);
  }
  const maxQuantity = isEntryQuantity(remaining) ? remaining : 0;
  const quantityAvailable = isEntryQuantity(quantity) && quantity <= maxQuantity;
  const totalCents = quantity * (entryPriceCents ?? 0);
  const quote = JSON.stringify([slug, quantity, entryPriceCents]);
  const approved = approvedQuote === quote;
  const insufficientBalance = balanceCents !== null && totalCents > balanceCents;
  const canEnter = entryEnabled && requestHead.ready && !requestHead.validating && entryPriceCents !== null && balanceCents !== null;
  const busy = working || receipt?.status === "pending";
  const uncertain = result.status === "error" && result.code === "outcome_unknown";
  const reviewing = !receipt && result.status !== "succeeded" && result.status !== "request";
  useEffect(() => {
    function follow(event: Event) {
      const selected = readEntrySelectionMark((event as CustomEvent<string>).detail);
      if (!selected || !reviewing || (checkoutOpen && localReview) || busy || uncertain || selected.quantity > maxQuantity ||
          selected.totalCents !== selected.quantity * (entryPriceCents ?? 0) || selected.quantity === quantity) return;
      setQuantity(selected.quantity);
      setApprovedQuote(null);
      setInvalidQuantity(null);
      setTypedLimit(null);
      setActionError("");
    }
    window.addEventListener(FOLLOW_ENTRY_SELECTION, follow);
    return () => window.removeEventListener(FOLLOW_ENTRY_SELECTION, follow);
  }, [busy, checkoutOpen, entryPriceCents, localReview, maxQuantity, quantity, reviewing, uncertain]);
  const activityFilter = new URLSearchParams(returnHref.split("?")[1]).get("filter");
  const addFundsHref = entryReviewFundingHref(slug, crewReturnEntry, quantity, activityFilter, entryContext);
  const ticketQuery = new URLSearchParams({ ...(activityFilter === "active" ? { filter: "active" } : {}), ...entryContext });
  const ticketPath = crewReturnEntry ? `/account/entries/${crewReturnEntry}${ticketQuery.size ? `?${ticketQuery}` : ""}` : null;
  const ticketHref = ticketPath ? `${ticketPath}#entry-details-intro` : null;

  useLayoutEffect(() => {
    if (!submissionStorageKey || restoredAttempt.current === submissionStorageKey) return;
    restoredAttempt.current = submissionStorageKey;
    if (initialReceipt) return;
    try {
      const saved = JSON.parse(sessionStorage.getItem(submissionStorageKey) ?? "null");
      if (!saved || !isEntryQuantity(saved.quantity) || typeof saved.key !== "string" || !/^[A-Za-z0-9_-]{16,128}$/.test(saved.key)) return;
      const form = new FormData();
      form.set("offeringSlug", slug);
      form.set("quantity", String(saved.quantity));
      form.set("idempotencyKey", saved.key);
      if (typeof saved.previousRequestId === "string") form.set("previousRequestId", saved.previousRequestId);
      attemptedForm.current = form;
      closingRequest.current = saved.fillsPool === true;
      // Recover the attempt from this tab after hydration through the read path.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setQuantity(saved.quantity);
      setSubmissionKey(saved.key);
      setCheckoutOpen(true);
      setResult({ status: "error", code: "outcome_unknown", message: "Check this saved submission before starting another entry." });
    } catch { /* The server can still restore a saved hold without tab storage. */ }
  }, [initialReceipt, slug, submissionStorageKey]);

  const reviewControl = useRef<HTMLButtonElement>(null);
  const reviewOrigin = useRef<string | null>(null);
  useLayoutEffect(() => {
    function restoreReview() {
      if (!reviewOrigin.current || window.location.pathname !== reviewOrigin.current || receipt || uncertain || working) return;
      const query = new URLSearchParams(window.location.search);
      const reviewedQuantity = query.get("review") === "entry" ? parseEntryQuantity(query.get("quantity") ?? "1") : null;
      setLocalReview(reviewedQuantity !== null);
      setCheckoutOpen(reviewedQuantity !== null);
      setApprovedQuote(null);
      if (reviewedQuantity !== null) {
        setQuantity(reviewedQuantity);
        setInvalidQuantity(null);
        setTypedLimit(null);
      } else requestAnimationFrame(() => reviewControl.current?.focus({ preventScroll: true }));
    }
    const saved = window.history.state?.localAdditionalEntryReview;
    if (!reviewOrigin.current && resumeReview && ownerId && saved?.owner === ownerId && saved.path === window.location.pathname) {
      reviewOrigin.current = saved.path;
      restoreReview();
    }
    window.addEventListener("popstate", restoreReview);
    return () => window.removeEventListener("popstate", restoreReview);
  }, [ownerId, receipt, resumeReview, uncertain, working]);
  function openReview() {
    if (invalidQuantity !== null) return;
    setLocalReview(true);
    if (crewReturnEntry) {
      const href = entryReviewHref(crewReturnEntry, quantity, activityFilter, entryContext);
      reviewOrigin.current = href.split("?")[0];
      window.history.pushState({ ...window.history.state, localAdditionalEntryReview: { owner: ownerId, path: reviewOrigin.current } }, "", href);
    }
    setCheckoutOpen(true);
  }
  useEntryWalletFunding(entryId && canEnter && quantityAvailable && invalidQuantity === null && reviewing && !busy && !uncertain ? addFundsHref : null);

  useLayoutEffect(() => {
    if (working || uncertain) return;
    if (requestHead.ready && requestHead.requestId !== lastServerHead.current) {
      lastServerHead.current = requestHead.requestId;
      setLatestRequestId(requestHead.requestId);
      setApprovedQuote(null);
    }
    if (!initialReceipt || initialReceipt.requestId === activeRequestId.current
      || (requestHead.ready && initialReceipt.requestId !== requestHead.requestId)) return;
    activeRequestId.current = initialReceipt.requestId;
    latestReceipt.current = initialReceipt;
    attemptedForm.current = null;
    setReceipt(initialReceipt);
    setResult({ status: "idle" });
    setApprovedQuote(null);
    setCheckoutOpen(true);
  }, [initialReceipt, requestHead, uncertain, working]);

  useEffect(() => {
    if (!initialReceipt) return;
    // Let the shared listener mount before registering a server-restored hold.
    const timer = window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_ROUTED_EVENT, { detail: initialReceipt.requestId }));
      window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: initialReceipt }));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [initialReceipt]);
  useEffect(() => {
    if (!checkoutOpen) return;
    // Compact reviews sit in the middle of the usable screen. The pending
    // receipt retains its direct landing below the header.
    let first = 0;
    let second = 0;
    let width = window.innerWidth;
    const align = (focus: boolean) => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
      first = requestAnimationFrame(() => { second = requestAnimationFrame(() => {
      if (!checkout.current || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const headerBottom = Math.max(0, document.querySelector("header.sticky")?.getBoundingClientRect().bottom ?? 0);
      const bounds = checkout.current.getBoundingClientRect();
      if (focus) checkout.current.focus({ preventScroll: true });
      window.scrollTo({ top: Math.max(0, window.scrollY + bounds.top - accountLandingTop(headerBottom, window.visualViewport?.height ?? window.innerHeight, bounds.height, checkout.current.dataset.landingAlign === "center")), behavior: "instant" });
      }); });
    };
    const onResize = () => {
      if (window.innerWidth === width) return;
      width = window.innerWidth;
      if (reviewing) align(false);
    };
    align(true);
    window.addEventListener("resize", onResize);
    return () => { window.removeEventListener("resize", onResize); cancelAnimationFrame(first); cancelAnimationFrame(second); };
  }, [checkoutOpen, receipt?.requestId, receipt?.status, reviewing]);

  useEffect(() => { initializeSampleCrewPreview(); }, []);
  useEffect(() => {
    const rail = crewRail.current;
    if (!rail) return;
    rail.scrollLeft = 0;
    const update = () => setCrewEdges({ start: rail.scrollLeft < 2, end: rail.scrollLeft + rail.clientWidth >= rail.scrollWidth - 2 });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(rail);
    rail.addEventListener("scroll", update, { passive: true });
    update();
    return () => { observer?.disconnect(); rail.removeEventListener("scroll", update); };
  }, [sampleNamesKey, crew.length]);
  useEffect(() => {
    const onReceipt = (event: Event) => {
      const updated = (event as CustomEvent<EntryRequest>).detail;
      if (updated.requestId !== activeRequestId.current) return;
      // A late polling response must never resurrect a hold after confirmation.
      if (latestReceipt.current?.requestId === updated.requestId && latestReceipt.current.status !== "pending") return;
      latestReceipt.current = updated;
      setReceipt(updated);
      setLatestRequestId(updated.requestId);
      if (updated.status !== "pending") {
        setSubmissionKey(crypto.randomUUID());
        attemptedForm.current = null;
        const destination = updated.status === "accepted"
          ? resultInActivity(updated.href, closingRequest.current, updated.entryId, entryContext?.browse)
            ?? (resumeReview ? ticketHref : null) : null;
        if (destination) {
          window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_ROUTED_EVENT, { detail: updated.requestId }));
          router.replace(destination);
        }
        else router.refresh();
      }
    };
    window.addEventListener(ENTRY_REQUEST_EVENT, onReceipt);
    return () => window.removeEventListener(ENTRY_REQUEST_EVENT, onReceipt);
  }, [router, ticketHref, resumeReview, entryContext?.browse]);
  useEffect(() => {
    if (!receipt || receipt.status !== "pending") return;
    const started = performance.now();
    const remaining = remainingEntryUndoMilliseconds(receipt.serverNow, receipt.undoUntil, Date.now());
    const update = () => setSecondsLeft(Math.max(0, Math.ceil((remaining - (performance.now() - started)) / 1000)));
    update();
    const timer = window.setInterval(update, 250);
    return () => window.clearInterval(timer);
  }, [receipt]);

  const displayCrew = [
    ...crew.map(member => ({ ...member, sample: false })),
    ...sampleCrewPeople.filter(person => sampleNames.includes(person.name)).map(person => ({ id: `sample:${person.name}`, name: person.name, avatarUrl: person.photo as string, sample: true })),
  ];

  const selectedCrew = crewSelection.filter(id => displayCrew.some(member => member.id === id));
  if (selectedCrew.length !== crewSelection.length) setSelectedCrew(selectedCrew);

  useEffect(() => {
    if (!ownerId || !crewReturnEntry) return;
    const frame = requestAnimationFrame(() => {
      try {
        const current = sessionStorage.getItem(crewSelectionKey);
        const stored = current ?? sessionStorage.getItem(crewDraftKey);
        if (!stored) return;
        const saved = JSON.parse(stored);
        if (saved?.ownerId !== ownerId || saved.entryId !== crewReturnEntry) return;
        if (saved.expires > Date.now() && Array.isArray(saved.recipients) && saved.recipients.every((id: unknown) => typeof id === "string")) {
          setSelectedCrew(saved.recipients);
          if (!current) sessionStorage.setItem(crewSelectionKey, stored);
        } else sessionStorage.removeItem(crewSelectionKey);
        if (!current || crewSelectionKey === crewDraftKey) sessionStorage.removeItem(crewDraftKey);
      } catch { /* Crew can still be selected directly. */ }
    });
    return () => cancelAnimationFrame(frame);
  }, [ownerId, crewReturnEntry, crewSelectionKey]);

  function chooseCrew(recipients: string[]) {
    setSelectedCrew(recipients);
    setDemoAlertPrepared(false);
    setCrewShareMessage("");
    if (personalDemo) saveCrewDraft(crewSelectionKey, ownerId, crewReturnEntry, recipients);
  }

  async function sendCrewShare() {
    if (!selectedCrew.length) return;
    const realRecipientIds = selectedCrew.filter(id => !id.startsWith("sample:"));
    if (!realRecipientIds.length) {
      if (personalDemo) saveCrewDraft(crewSelectionKey, ownerId, crewReturnEntry, []);
      setDemoAlertPrepared(true);
      setCrewShareMessage("No emails or messages were actually delivered.");
      return;
    }
    setCrewSharePending(true);
    setCrewShareError(false);
    const request = Symbol();
    crewShareRequest.current = request;
    try {
      const result = await sharePrizeWithCrew(slug, realRecipientIds);
      if (result.ok && personalDemo) saveCrewDraft(crewSelectionKey, ownerId, crewReturnEntry, []);
      if (crewShareRequest.current !== request) return;
      setCrewShareMessage(result.message + (selectedCrew.length > realRecipientIds.length ? " Sample profiles were not emailed." : ""));
      setCrewShareError(!result.ok);
      setDemoAlertPrepared(result.ok);
    } catch {
      if (crewShareRequest.current !== request) return;
      setCrewShareError(true);
      setCrewShareMessage("We couldn’t confirm the Crew share. Refresh and check before trying again.");
    } finally {
      if (crewShareRequest.current === request) setCrewSharePending(false);
    }
  }

  async function submitInlineEntry() {
    if (busy || (result.status === "error" && result.code === "sign_in") || (!uncertain && (!canEnter || !approved || insufficientBalance || !quantityAvailable || invalidQuantity !== null))) return;
    const form = uncertain && attemptedForm.current ? attemptedForm.current : new FormData();
    if (ownerId) form.set("ownerId", ownerId);
    if (!uncertain || !attemptedForm.current) {
      form.set("offeringSlug", slug);
      form.set("quantity", String(quantity));
      form.set("reviewedEntryPrice", String(entryPriceCents));
      form.set("idempotencyKey", submissionKey);
      const previousRequestId = latestRequestId;
      if (previousRequestId) form.set("previousRequestId", previousRequestId);
      attemptedForm.current = form;
    }
    setWorking(true);
    setActionError("");
    if (!uncertain) {
      closingRequest.current = remaining !== null && quantity >= remaining;
      if (submissionStorageKey) try {
        sessionStorage.setItem(submissionStorageKey, JSON.stringify({ key: submissionKey, quantity, previousRequestId: latestRequestId, fillsPool: closingRequest.current }));
      } catch { /* A verified receipt still works without tab storage. */ }
    }
    try {
      const response = uncertain
        ? await checkSavedPreviewEntry(slug, String(form.get("idempotencyKey") ?? ""), ownerId)
        : await createPreviewEntry({ status: "idle" }, form);
      if (submissionStorageKey && !(response.status === "error" && ["outcome_unknown", "sign_in"].includes(response.code ?? ""))) try {
        const saved = JSON.parse(sessionStorage.getItem(submissionStorageKey) ?? "null");
        if (saved?.key === form.get("idempotencyKey")) sessionStorage.removeItem(submissionStorageKey);
      } catch { /* The verified result is still usable. */ }
      if (response.status === "error" && (response.code === "sign_in" || (uncertain && !response.code))) setApprovedQuote(null);
      setResult(response);
      if (response.status === "error" && (response.code === "insufficient_balance" || response.code === "price_changed")) {
        setApprovedQuote(null);
        router.refresh();
      }
      if (response.status === "request") {
        activeRequestId.current = response.request.requestId;
        latestReceipt.current = null;
        setCreatedHereRequestId(response.request.duplicate ? null : response.request.requestId);
        setLatestRequestId(response.request.requestId);
        setReceipt(response.request);
        // The global coordinator auto-finalizes; this page routes its own confirmed result.
        if (!response.request.duplicate) window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_CREATED_EVENT, { detail: response.request.requestId }));
        window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_ROUTED_EVENT, { detail: response.request.requestId }));
        window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: response.request }));
      } else if (response.status === "succeeded") {
        attemptedForm.current = null;
        setSubmissionKey(crypto.randomUUID());
        const destination = (uncertain && response.href ? entryResultWithShoppingOrigin(response.href, entryContext?.browse)
          : resultInActivity(response.href, closingRequest.current, undefined, entryContext?.browse))
          ?? (resumeReview ? ticketHref : null);
        if (destination) router.replace(destination);
        else router.refresh();
      }
    } catch {
      setResult({ status: "error", code: "outcome_unknown", message: "The connection was interrupted. Check this saved submission before starting another entry." });
    } finally { setWorking(false); }
  }

  async function resolveEntry(undo: boolean) {
    if (!receipt || receipt.status !== "pending" || working) return;
    if (undo) setLocalUndoId(receipt.requestId);
    setWorking(true);
    setActionError("");
    try {
      const response = undo ? await resolvePendingEntryRequest(receipt.requestId, true) : await confirmPendingEntryRequest(receipt.requestId);
      if (response.request) window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: response.request }));
      else setActionError(response.error ?? "Please check this entry again.");
    } catch { setActionError("Please check this entry again. You won’t be charged twice."); }
    finally { setWorking(false); }
  }

  function approveQuote(checked: boolean) {
    setLocalReview(true);
    setApprovedQuote(checked ? quote : null);
    if (checked && resumeReview && initialQuantity > maxQuantity && quantityAvailable && crewReturnEntry) {
      window.history.replaceState(window.history.state, "", entryReviewHref(crewReturnEntry, quantity, activityFilter, entryContext));
    }
  }

  function adjustQuantity(next: number, clamped = false) {
    window.dispatchEvent(new Event("zl-demo-page-detail-edited"));
    if (next !== quantity && entryPriceCents !== null) window.dispatchEvent(new CustomEvent(SHARED_ENTRY_SELECTION, {
      detail: { quantity: next, totalCents: next * entryPriceCents },
    }));
    setInvalidQuantity(null);
    setTypedLimit(clamped ? next : null);
    setQuantity(next);
    setApprovedQuote(null);
    setCheckoutOpen(false);
    if (checkoutOpen && ticketHref) {
      if (reviewOrigin.current === window.location.pathname) window.history.back();
      else window.history.replaceState(window.history.state, "", ticketHref);
    }
    setActionError("");
  }

  function startRailDrag(event: React.PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "mouse" || event.button !== 0 || (event.target as HTMLElement).closest("button, a")) return;
    railDrag.current = { pointerId: event.pointerId, startX: event.clientX, scrollLeft: event.currentTarget.scrollLeft };
    event.currentTarget.dataset.dragging = "true";
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function moveRailDrag(event: React.PointerEvent<HTMLDivElement>) {
    if (railDrag.current?.pointerId !== event.pointerId) return;
    event.currentTarget.scrollLeft = railDrag.current.scrollLeft - (event.clientX - railDrag.current.startX);
  }

  function endRailDrag(event: React.PointerEvent<HTMLDivElement>) {
    if (railDrag.current?.pointerId !== event.pointerId) return;
    railDrag.current = null;
    delete event.currentTarget.dataset.dragging;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }

  return <>
    <button type="button" className={styles.nextButton} data-demo-ticket-section="entrynext" data-demo-entry-next={nextOpen ? "1" : "0"} aria-expanded={nextOpen} onClick={event => {
      const trigger = event.currentTarget;
      if (personalDemo) trigger.dataset.demoPickedEntrySection = nextOpen ? "next:0" : "next:1";
      setNextOpen(!nextOpen);
      if (!nextOpen) requestAnimationFrame(() => {
        const panel = trigger.nextElementSibling;
        if (panel instanceof HTMLElement && trigger.getAttribute("aria-expanded") === "true") revealBelowHeader(panel);
      });
    }}>What happens next <span aria-hidden="true">{nextOpen ? "−" : "+"}</span></button>
    {nextOpen ? <div className={styles.nextPanel}><p>The pool stays open until its available tickets are filled. Once the result is posted, your outcome will appear in My Activity and Notifications. If your entry is not selected, any optional purchase offer and its deadline will be shown separately.</p></div> : null}
    <div className={styles.actionGrid}>
      <section data-demo-additional-quantity={reviewing && !uncertain && !busy ? entrySelectionMark(quantity, totalCents) ?? undefined : undefined} className={`${styles.actionPanel} ${styles.entryActionPanel}`} aria-labelledby="add-entries-title">
        <h3 id="add-entries-title" hidden={!reviewing}>Want to help this pool close faster?</h3>
        {reviewing ? <p>Add more separate chances for {itemTitle}, right here on this page.</p> : null}
        {maxQuantity > 0 || receipt || result.status === "succeeded" || uncertain ? <>
          {reviewing ? <div className={styles.quantityControls} aria-label="Choose additional entries">
            <div className={styles.quantityStepper}>
              <button type="button" aria-label="Remove one extra entry" onClick={() => adjustQuantity(Math.max(1, quantity - 1))} disabled={quantity === 1 || busy || uncertain}>−</button>
              {resumeReview && initialQuantity > maxQuantity && maxQuantity > 0 ? <p role="status">Availability changed. You requested {initialQuantity} entries and {maxQuantity} are now available. Review your quantity before confirming.</p> : null}
              <EntryQuantityInput errorId="additional-entry-quantity-error" value={quantity} maximum={maxQuantity} label="Number of additional entries" disabled={busy || uncertain || maxQuantity < 1} onChange={adjustQuantity} invalidDraft={invalidQuantity} onInvalidDraft={draft => { setInvalidQuantity(draft); if (draft !== null) setApprovedQuote(null); }} />
              <button type="button" aria-label="Add one extra entry" onClick={() => adjustQuantity(Math.min(maxQuantity, quantity + 1))} disabled={quantity >= maxQuantity || busy || uncertain}>+</button>
            </div>
            <span>{quantity === 1 ? "extra entry" : "extra entries"}</span>
            {invalidQuantity !== null ? <span id="additional-entry-quantity-error" role="status">Enter a whole number of tickets.</span> : null}
            {typedLimit === quantity && typedLimit === maxQuantity ? <span role="status">Only {typedLimit} more {typedLimit === 1 ? "entry is" : "entries are"} available. Your quantity was adjusted.</span> : null}
          </div> : null}
          {!checkoutOpen && reviewing ? <button ref={reviewControl} type="button" data-demo-entry-review-trigger className={styles.primaryLink} onClick={openReview} disabled={invalidQuantity !== null}>Add {quantity === 1 ? "more entries" : `${quantity} more entries`} to {shortPrizeName(slug, itemTitle)}</button> : null}
          {checkoutOpen ? <div data-demo-review={(reviewing && localReview) || busy || uncertain || undefined}
            data-demo-private-entry-quote={reviewing && localReview && !busy && !uncertain || undefined}
            data-demo-local-undo={receipt?.status === "cancelled" && receipt.requestId === localUndoId || undefined}
            id="additional-entry-checkout" ref={checkout} tabIndex={-1} className={styles.inlineCheckout} data-phase={receipt?.status ?? result.status} data-landing-align={reviewing ? "center" : "start"} aria-label="Additional entry checkout">
            {reviewing ? <>
            <div className={styles.reviewPrize}>
              <Image src={itemImage} alt={itemTitle} width={64} height={64} />
              <strong>{itemTitle}</strong>
            </div>
            <h4>Review additional entries</h4>
            <p>{quantity} separate {quantity === 1 ? "entry" : "entries"} × {formatUsdFromCents(entryPriceCents ?? 0)} = <strong>{formatUsdFromCents(totalCents)}</strong></p>
            <p>Demo Playable Balance: <strong>{balanceCents === null ? "Unavailable" : formatUsdFromCents(balanceCents)}</strong></p>
            {!quantityAvailable && !uncertain ? <p className={styles.checkoutError}>Only {maxQuantity} additional {maxQuantity === 1 ? "ticket is" : "tickets are"} available now. Reduce the quantity before confirming.</p> : null}
            {!working && !uncertain && invalidQuantity === null && requestHead.ready && (insufficientBalance || (result.status === "error" && result.code === "insufficient_balance")) ? <InsufficientFundsNotice href={addFundsHref}>
              {insufficientBalance ? <>Not enough demo funds for this quantity. Add {formatUsdFromCents(totalCents - (balanceCents ?? 0))} more for these entries.</> : <>Your available balance changed. Check the latest balance in Add funds, then return to this entry review.</>}
            </InsufficientFundsNotice> : null}
            {!requestHead.ready ? <p className={styles.checkoutError}>We couldn’t check your latest saved submission. Refresh to check it before entering again.</p> : !canEnter ? <p className={styles.checkoutError}>This demo checkout is unavailable for this account right now.</p> : null}
            </> : null}
            {receipt?.status === "pending" ? <div className={styles.receiptBox} role="status"><div className={styles.receiptHeader}><div className={styles.receiptCopy}><strong>{secondsLeft > 0 ? entryCountdownMessage(receipt) : "Checking your saved entry…"}</strong><span>{receipt.quantity} {receipt.quantity === 1 ? "entry" : "entries"} · {formatUsdFromCents(receipt.amountCents)} reserved.</span></div><EntryUndoCountdown seconds={secondsLeft} compact /></div><small>These funds are already reserved. The header counts active entries after confirmation. Undo releases this hold.</small><div className={styles.receiptActions}><button type="button" onClick={() => void resolveEntry(true)} disabled={working || secondsLeft === 0}>{undoEntryLabel(receipt.quantity)}</button><button type="button" onClick={() => void resolveEntry(false)} disabled={working}>Confirm now</button></div></div> : null}
            {receipt?.status === "accepted" ? <p role="status" className={styles.checkoutSuccess}>{createdHereRequestId === receipt.requestId ? `Your ${receipt.quantity === 1 ? "new entry is" : `${receipt.quantity} new entries are`} confirmed and saved in My Activity. You can stay on this page.` : "That earlier submission was already saved. No additional entries were added or charged by this attempt. Refresh to review your entries."}</p> : null}
            {receipt?.status === "cancelled" || receipt?.status === "rejected" ? <p role="status" className={styles.checkoutError}>This submission was not entered. Any reservation was released.</p> : null}
            {result.status === "succeeded" ? <p role="status" className={styles.checkoutSuccess}>{result.message} You can stay on this page.</p> : null}
            {result.status === "error" && result.code !== "insufficient_balance" ? <p role="alert" className={styles.checkoutError}>{result.message}</p> : null}
            {result.status === "error" && result.code === "sign_in" && crewReturnEntry ? <Link className={styles.addAgain} href={authNavigationHref("/login", entryReviewHref(crewReturnEntry, quantity, activityFilter, entryContext))}>Sign in to check this entry</Link> : null}
            {actionError ? <p role="alert" className={styles.checkoutError}>{actionError}</p> : null}
            {reviewing ? <>
              <label className={styles.approval}><input type="checkbox" checked={approved} onChange={event => approveQuote(event.target.checked)} disabled={working || invalidQuantity !== null} />I approve this demo entry transaction.</label>
              <button type="button" className={styles.checkoutConfirm} disabled={working || (result.status === "error" && result.code === "sign_in") || (!uncertain && (!approved || !canEnter || insufficientBalance || !quantityAvailable || invalidQuantity !== null))} onClick={() => void submitInlineEntry()}>{working ? "Saving…" : uncertain ? "Check saved submission" : `Confirm ${quantity === 1 ? "entry" : `${quantity} entries`} for ${formatUsdFromCents(totalCents)}`}</button>
            </> : null}
            {(receipt && receipt.status !== "pending") || result.status === "succeeded" ? <button type="button" className={styles.addAgain} onClick={() => { setReceipt(null); latestReceipt.current = null; activeRequestId.current = null; setResult({ status: "idle" }); setApprovedQuote(null); setQuantity(Math.max(1, Math.min(quantity, maxQuantity))); setCheckoutOpen(false); requestAnimationFrame(() => reviewControl.current?.focus({ preventScroll: true })); if (ticketHref) window.history.replaceState(window.history.state, "", ticketHref); }}>{receipt?.status === "cancelled" || receipt?.status === "rejected" ? "Review entries again" : "Add another entry"}</button> : null}
          </div> : null}
        </> : <p className={styles.unavailable}>No additional tickets are available right now.</p>}
        <div className={styles.preference}><EntryOutcomeEmailPreference initialEnabled={emailEnabled} placement="entry-page" /></div>
      </section>
      <section className={`${styles.actionPanel} ${styles.crewPanel}`} id="entry-crew-share" aria-labelledby="crew-title">
        <AccountSettingsLandingScroll target="entry-crew-share" focusTarget="crew-title" allScreens restrictToTargetHash settleAfterNavigation />
        <h3 id="crew-title" tabIndex={-1}>Invite your Crew to this prize</h3>
        <p>Choose who to notify about {itemTitle}. Only the connected Crew members you select can receive email. Sample profiles are for the demo.</p>
        <div className={styles.crewRailWrap}>
          <button type="button" className={styles.railArrow} aria-label="Scroll Crew left" disabled={crewEdges.start} hidden={crewEdges.start && crewEdges.end} onClick={() => crewRail.current?.scrollBy({ left: -220, behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" })}>‹</button>
          <div className={styles.crewRail} ref={crewRail} aria-label="Crew members" onPointerDown={startRailDrag} onPointerMove={moveRailDrag} onPointerUp={endRailDrag} onPointerCancel={endRailDrag}>
            {displayCrew.map(member => {
              const selected = selectedCrew.includes(member.id);
              return <div className={styles.crewCard} key={member.id}>
                <div className={styles.crewAvatar}>{member.avatarUrl ? <Image src={member.avatarUrl} alt="" fill sizes="72px" unoptimized={member.avatarUrl.startsWith("http")} /> : <span aria-hidden="true">{member.name.charAt(0).toUpperCase()}</span>}</div>
                <strong>{member.name}</strong>
                <button type="button" className={`${styles.notifyButton} ${selected ? styles.notifySelected : ""}`} disabled={crewSharePending} aria-pressed={selected} aria-label={`${selected ? "Remove" : "Notify"} ${member.name}`} onClick={() => chooseCrew(selected ? selectedCrew.filter(id => id !== member.id) : [...selectedCrew, member.id])}>{selected ? "Selected ✓" : "Notify"}</button>
                <small>{member.sample ? "Sample preview" : "Connected Crew"}</small>
              </div>;
            })}
            <Link href={`/account/crew?${new URLSearchParams({ tab: "add", ...(crewReturnEntry ? { entry: crewReturnEntry, ...Object.fromEntries(ticketQuery) } : {}) })}#crew-intro`} onNavigate={() => {
              if (selectedCrew.length && !demoAlertPrepared && !crewSharePending) saveCrewDraft(crewSelectionKey, ownerId, crewReturnEntry, selectedCrew);
            }} data-history-return className={styles.addCrewCard}><span aria-hidden="true">＋</span><strong>Add to your Crew</strong></Link>
          </div>
          <button type="button" className={styles.railArrow} aria-label="Scroll Crew right" disabled={crewEdges.end} hidden={crewEdges.start && crewEdges.end} onClick={() => crewRail.current?.scrollBy({ left: 220, behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" })}>›</button>
        </div>
        <button type="button" className={styles.crewSend} disabled={!selectedCrew.length || demoAlertPrepared || crewSharePending} onClick={() => void sendCrewShare()}>{crewSharePending ? "Saving…" : demoAlertPrepared ? selectedCrew.every(id => id.startsWith("sample:")) ? "Crew preview prepared" : "Share request saved" : "Send to My Crew"}</button>
        {crewShareMessage ? <div role={crewShareError ? "alert" : "status"} className={styles.demoNotice}><p>Preview from {senderName} for {selectedCrew.length} selected {selectedCrew.length === 1 ? "person" : "people"}: <Link href={ticketPath && crewReturnEntry && /^ent_[a-f0-9]{32}$/i.test(crewReturnEntry) ? productHrefWithBrowseReturn(slug, `${ticketPath}#entry-crew-share`) : `/items/${slug}`}>View the {itemTitle} prize page</Link>.</p><p>{crewShareMessage}</p></div> : null}
      </section>
    </div>
    <nav aria-label="Entry detail exits" className={styles.bottomActions}>
      <Link data-demo-journey-link href={entryContext?.browse ?? "/"} className={styles.shoppingButton}>Continue shopping</Link>
      <EntryActivityReturnLink href={transactionReturnHref ?? notificationReturnHref ?? returnHref} className={styles.returnButton}>{transactionReturnHref ? "Back to this transaction" : notificationReturnHref ? "Back to this notification" : "Return to My Activity"} →</EntryActivityReturnLink>
    </nav>
    {transactionReturnHref ? <EntryActivityReturnLink href={returnHref} className="mt-2 inline-flex min-h-10 items-center text-sm font-bold text-cyan-200 underline">Go to My Activity</EntryActivityReturnLink> : null}
  </>;
}
