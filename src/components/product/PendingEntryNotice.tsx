"use client";

import { remainingEntryUndoMilliseconds } from "@/lib/entries/request";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { acknowledgeEntryReceipt, listPendingEntryRequests, resolvePendingEntryRequest } from "@/lib/entries/actions";
import { ENTRY_REQUEST_CREATED_EVENT, ENTRY_REQUEST_EVENT, ENTRY_REQUEST_ROUTED_EVENT, RECENT_ENTRY_STORAGE_KEY, type EntryRequest } from "@/lib/entries/request";
import { useDialogBack } from "@/components/account/useDialogBack";
import { PostEntryCrewToast } from "./PostEntryCrewToast";
import { resultShoppingHref, rewardResultWithShoppingOrigin } from "@/lib/catalog/viewed-product";
import { clearEntryIntent } from "@/lib/entries/return-intent";
import { PRODUCT_SHARE_EVENT, isProductShareItem, shareDismissalKey, type ProductShareItem } from "@/lib/sharing/product-share";

type TimedRequest = EntryRequest & { receivedAt: number };

// Undo stays inline. Optional sharing appears only after a newly created entry
// is confirmed by the server, never while money is reserved or on old receipts.
export function PendingEntryNotice({ accountId }: { accountId: string }) {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const router = useRouter();
  const [requests, setRequests] = useState<TimedRequest[]>([]);
  const [shareRequest, setShareRequest] = useState<EntryRequest | null>(null);
  const [manualProduct, setManualProduct] = useState<ProductShareItem | null>(null);
  const shareDestination = useRef<string | null>(null);
  const lastManualShare = useRef<{ href: string; product: ProductShareItem; trigger: HTMLElement | null } | null>(null);
  const manualShareLocation = useRef<string | null>(null);
  const dismissed = useRef(new Set<string>());
  const shareTrigger = useRef<HTMLElement | null>(null);
  const [now, setNow] = useState(0);
  const createdHere = useRef(new Set<string>());
  const inFlight = useRef(new Set<string>());
  const acknowledged = useRef(new Set<string>());
  const routed = useRef(new Set<string>());
  const routedInActivity = useRef(new Set<string>());
  const refreshing = useRef(false);
  const mounted = useRef(false);
  const readRetry = useRef<number | undefined>(undefined);
  const generation = useRef(0);
  const revision = useRef(0);
  const knownPending = useRef(new Map<string, TimedRequest>());
  const nextResolveAt = useRef(new Map<string, number>());

  useLayoutEffect(() => () => {
    // Keep resolving saved holds after navigation, but stop owning the next
    // page. Refs also protect against a resolver already awaiting its response.
    // Returning later must not restore an abandoned automatic redirect.
    createdHere.current.clear();
    routedInActivity.current.clear();
  }, [pathname, search]);

  const storeReceipt = useCallback((request: EntryRequest) => {
    if (request.status === "pending") knownPending.current.set(request.requestId, { ...request, receivedAt: performance.now() });
    else knownPending.current.delete(request.requestId);
    if (request.status === "pending" || request.status === "accepted") clearEntryIntent(request.slug);
    revision.current += 1;
    setRequests(previous => [...previous.filter(r => r.requestId !== request.requestId), { ...request, receivedAt: performance.now() }]);
    setNow(performance.now());
  }, []);

  const routeAccepted = useCallback((request: EntryRequest) => {
    if (request.status !== "accepted") return false;
    if (routed.current.has(request.requestId) || !createdHere.current.delete(request.requestId))
      return routedInActivity.current.has(request.requestId) || routed.current.has(request.requestId);
    routed.current.add(request.requestId);
    let muted = dismissed.current.has(request.requestId);
    try { muted ||= sessionStorage.getItem(shareDismissalKey(accountId, request.requestId)) === "1"; } catch { /* In-memory dismissal still works. */ }
    const destination = new URL(request.href ?? "/account/entries", window.location.origin);
    const openEntry = destination.pathname === "/account/entries" && (destination.searchParams.get("filter") ?? "active") === "active"
      || destination.pathname.startsWith("/account/entries/");
    // A resolved win or purchase option should open its next step without an entry-share interruption.
    if (!muted && openEntry) {
      shareDestination.current = `${destination.pathname}${destination.search}`;
      setManualProduct(null); setShareRequest(request);
    }
    else setShareRequest(null);
    if (routedInActivity.current.has(request.requestId)) return true;
    try {
      const entryId = request.href ? new URL(request.href, window.location.origin).searchParams.get("entry") : null;
      sessionStorage.setItem(RECENT_ENTRY_STORAGE_KEY, JSON.stringify({ slug: request.slug, entryId, at: Date.now() }));
    } catch { /* The confirmed entry remains in the account database. */ }
    const browseReturn = location.pathname === "/items/" + request.slug
      ? new URLSearchParams(location.search).get("from") ?? resultShoppingHref(request.slug)
      : resultShoppingHref(request.slug);
    router.replace(rewardResultWithShoppingOrigin(request.href ?? "/account/entries", browseReturn));
    return true;
  }, [router, accountId]);

  const closeSharing = useCallback(() => {
    // "Not now" dismisses this receipt, not every future entry for the prize.
    if (shareRequest) {
      dismissed.current.add(shareRequest.requestId);
      try { sessionStorage.setItem(shareDismissalKey(accountId, shareRequest.requestId), "1"); } catch { /* Storage is optional, not an entry record. */ }
    }
    setShareRequest(null); setManualProduct(null);
    manualShareLocation.current = null;
    if (shareTrigger.current?.isConnected) shareTrigger.current.focus({ preventScroll: true });
    shareTrigger.current = null;
  }, [accountId, shareRequest]);

  useEffect(() => {
    // A manually opened share belongs to the page where it was opened.
    const current = `${pathname}${search ? `?${search}` : ""}`;
    if (manualShareLocation.current === current) return;
    setManualProduct(null);
    shareTrigger.current = null;
  }, [pathname, search]);

  useEffect(() => {
    const current = `${pathname}${search ? `?${search}` : ""}`;
    if (shareDestination.current === current) return;
    // Preserve the intended post-entry handoff, then dismiss if they navigate away.
    setShareRequest(null);
  }, [pathname, search]);

  useDialogBack(false, () => {}, false, false, false, "manual-product-sharing", () => {
    const previous = lastManualShare.current;
    if (manualProduct || shareRequest || previous?.href !== window.location.href) return;
    manualShareLocation.current = pathname + (search ? "?" + search : "");
    shareTrigger.current = previous.trigger;
    setManualProduct(previous.product);
  });

  useEffect(() => {
    const openSharing = (event: Event) => {
      const product: unknown = (event as CustomEvent).detail;
      if (!isProductShareItem(product)) return;
      const query = new URLSearchParams(window.location.search).toString();
      manualShareLocation.current = `${window.location.pathname}${query ? `?${query}` : ""}`;
      shareTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      lastManualShare.current = { href: window.location.href, product, trigger: shareTrigger.current };
      setShareRequest(null); setManualProduct(product);
    };
    window.addEventListener(PRODUCT_SHARE_EVENT, openSharing);
    return () => window.removeEventListener(PRODUCT_SHARE_EVENT, openSharing);
  }, []);

  const refresh = useCallback(async function refreshEntries(retry = 0) {
    if (!mounted.current || refreshing.current) return;
    window.clearTimeout(readRetry.current);
    const epoch = generation.current;
    const readRevision = revision.current;
    refreshing.current = true;
    try {
      const result = await listPendingEntryRequests();
      if (!mounted.current || epoch !== generation.current || readRevision !== revision.current) return;
      if (result.error) throw new Error("Pending entries unavailable");
      // Another tab can acknowledge a terminal receipt before this list is read.
      // Absence is not proof of cancellation or success: check the known hold by
      // ID through the existing authenticated, idempotent database resolver.
      const returnedIds = new Set(result.requests.map(request => request.requestId));
      const missing = [...knownPending.current.values()].filter(request => !returnedIds.has(request.requestId));
      const recovered = await Promise.all(missing.map(async request => {
        try { return (await resolvePendingEntryRequest(request.requestId, false)).request; }
        catch { return undefined; }
      }));
      if (!mounted.current || epoch !== generation.current || readRevision !== revision.current) return;
      const receipts = [...result.requests, ...recovered.filter((request): request is EntryRequest => Boolean(request))];
      for (const request of receipts) window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: request }));
      const unresolved = missing.filter((_, index) => !recovered[index]);
      setRequests([...receipts.map(r => ({ ...r, receivedAt: performance.now() })), ...unresolved]);
      setNow(performance.now());
    } catch {
      if (mounted.current && epoch === generation.current && retry < 2 && knownPending.current.size === 0) {
        readRetry.current = window.setTimeout(() => void refreshEntries(retry + 1), 1500 * (retry + 1));
      }
    } finally {
      refreshing.current = false;
      if (mounted.current && epoch !== generation.current) void refreshEntries();
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    const onCreated = (event: Event) => createdHere.current.add((event as CustomEvent<string>).detail);
    const onRoutedInActivity = (event: Event) => routedInActivity.current.add((event as CustomEvent<string>).detail);
    const onReceipt = (event: Event) => storeReceipt((event as CustomEvent<EntryRequest>).detail);
    const onVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    window.addEventListener(ENTRY_REQUEST_CREATED_EVENT, onCreated);
    window.addEventListener(ENTRY_REQUEST_ROUTED_EVENT, onRoutedInActivity);
    window.addEventListener(ENTRY_REQUEST_EVENT, onReceipt);
    window.addEventListener("focus", onVisible);
    window.addEventListener("online", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      mounted.current = false;
      window.clearTimeout(readRetry.current);
      window.removeEventListener(ENTRY_REQUEST_CREATED_EVENT, onCreated);
      window.removeEventListener(ENTRY_REQUEST_ROUTED_EVENT, onRoutedInActivity);
      window.removeEventListener(ENTRY_REQUEST_EVENT, onReceipt);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("online", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh, storeReceipt]);

  useEffect(() => {
    generation.current += 1;
    const timer = window.setTimeout(() => {
      setRequests([...knownPending.current.values()]);
      void refresh();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [pathname, refresh]);

  const pending = requests.some(r => r.status === "pending");
  useEffect(() => {
    if (!pending) return;
    const tick = window.setInterval(() => setNow(performance.now()), 250);
    const poll = window.setInterval(() => void refresh(), 5000);
    return () => { window.clearInterval(tick); window.clearInterval(poll); };
  }, [pending, refresh]);

  useEffect(() => {
    for (const request of requests) {
      if (request.status !== "pending" || inFlight.current.has(request.requestId)) continue;
      const remaining = remainingEntryUndoMilliseconds(request.serverNow, request.undoUntil, performance.timeOrigin + request.receivedAt) - (now - request.receivedAt);
      if (remaining > 0 || performance.now() < (nextResolveAt.current.get(request.requestId) ?? 0)) continue;
      inFlight.current.add(request.requestId);
      void resolvePendingEntryRequest(request.requestId, false).then(result => {
        if (result.request) {
          window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: result.request }));
          if (!routeAccepted(result.request)) router.refresh();
        } else void refresh();
      }).catch(() => { void refresh(); }).finally(() => {
        nextResolveAt.current.set(request.requestId, performance.now() + 5000);
        inFlight.current.delete(request.requestId);
      });
    }
  }, [requests, now, refresh, routeAccepted, router]);

  useEffect(() => {
    for (const request of requests) {
      if (request.status === "pending" || acknowledged.current.has(request.requestId)) continue;
      acknowledged.current.add(request.requestId);
      routeAccepted(request);
      void acknowledgeEntryReceipt(request.requestId).then(result => {
        if (result.error) acknowledged.current.delete(request.requestId);
      }).catch(() => { acknowledged.current.delete(request.requestId); });
    }
  }, [requests, routeAccepted]);

  const entryScreen = pathname?.startsWith("/items/") || pathname?.startsWith("/account/entries");
  return shareRequest && entryScreen ? <PostEntryCrewToast key={shareRequest.requestId} request={shareRequest} onClose={closeSharing} />
    : manualProduct ? <PostEntryCrewToast key={manualProduct.win ? `manual-win-${manualProduct.win.rewardId}` : `manual-${manualProduct.slug}`} product={manualProduct} onClose={closeSharing} focusOnOpen restoreManualHistory /> : null;
}
