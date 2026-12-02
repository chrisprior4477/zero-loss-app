"use client";

import { useAccountLocale } from "@/components/account/TimeZoneProvider";

import { useCallback, useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import type { LedgerEntryRow } from "@/lib/wallet/snapshot";
import { formatUsdFromCents } from "@/lib/wallet/money";
import { AccountIcon, type AccountIconName } from "@/components/account/AccountIcon";
import styles from "./wallet-overview.module.css";
import { DemoHistoryClearButton } from "./DemoHistoryClearButton";
import type { ActivityItem } from "@/lib/account/activity";
import { ledgerDescription, transactionLinks } from "@/lib/wallet/transaction-links";
import { useTicketBatches } from "@/components/account/useTicketBatches";
import { TicketBatchControls } from "@/components/account/TicketBatchControls";
import { useMenuViewport } from "@/components/layout/useMenuViewport";
import { usePersonalDemoSession } from "@/components/layout/PersonalDemoSession";
import { WalletColumnHeadings } from "./WalletColumnHeadings";
import { followLedgerLink, ledgerReturnKey, readLedgerReturn, readLedgerSupportReturn, rememberLedgerSupportReturn, withDepositLedgerOrigin, type LedgerFilter, type LedgerReturn } from "@/lib/wallet/ledger-return";
import { ledgerSearchMonth, ledgerShowsOrderReference, postedAmountQuery, searchLedger } from "@/lib/wallet/ledger-search";
import { ACCOUNT_DETAIL_REVEALED, revealBelowHeader } from "@/lib/account/landing-position";
import { VoiceSearchControl } from "@/components/home/VoiceSearchButton";
import { useVoiceSearch } from "@/components/search/useVoiceSearch";
import { transactionDateRange } from "@/lib/wallet/date-presets";
import { depositRecoveryHref, withDepositContext } from "@/lib/wallet/funding-navigation";
import { readLedgerView } from "@/lib/personal-demo/ledger-view";
import { sharedDestination } from "@/lib/personal-demo/shared-view";
import { ledgerGroups } from "@/lib/wallet/ledger-groups";

const filters: readonly [LedgerFilter, string][] = [["all", "All"], ["funding", "Funding"], ["entries", "Entries"], ["purchases", "Purchases"], ["refunds", "Refunds"]];
const noHiddenIds: string[] = [];
const paymentMethodsLinks = 'a[href="#payment-methods"]';
const stackId = (entry: LedgerEntryRow) => `transaction-stack-${entry.id}`;

function category(entry: LedgerEntryRow): LedgerFilter {
  if (entry.entry_type === "DEPOSIT") return "funding";
  if (["ENTRY_DEBIT", "ENTRY_HOLD", "ENTRY_HOLD_RELEASE"].includes(entry.entry_type)) return "entries";
  if (entry.entry_type === "PURCHASE_DEBIT") return "purchases";
  if (entry.entry_type === "REFUND" || entry.entry_type === "UNCLAIMED_WINNER_CREDIT") return "refunds";
  return "all";
}

function description(entry: LedgerEntryRow) {
  return [...ledgerDescription(entry.entry_type, entry.product?.title), "Posted"];
}

function dateLabel(value: string, timeZone: string, locale: string) {
  return new Intl.DateTimeFormat(locale, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone, timeZoneName: "short" }).format(new Date(value));
}

function inDateRange(entries: LedgerEntryRow[], from: string, through: string, timeZone: string) {
  if ((!from && !through) || (from && through && from > through)) return entries;
  const formatter = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  return entries.filter(entry => {
    const parts = formatter.formatToParts(new Date(entry.created_at));
    const part = (type: string) => parts.find(value => value.type === type)?.value ?? "";
    const day = `${part("year")}-${part("month")}-${part("day")}`;
    return (!from || day >= from) && (!through || day <= through);
  });
}

function reversedDates(from: string, through: string) {
  return Boolean(from && through && from > through);
}

function icon(entry: LedgerEntryRow): { name: AccountIconName; tone: string } {
  if (entry.entry_type === "DEPOSIT") return { name: "wallet", tone: "funding" };
  if (entry.entry_type === "ENTRY_HOLD_RELEASE" || (entry.entry_type === "REFUND" && entry.amount > 0)) return { name: "arrow", tone: "credit" };
  if (entry.entry_type === "ENTRY_DEBIT" || entry.entry_type === "ENTRY_HOLD") return { name: "completion", tone: "entry" };
  return { name: "layers", tone: "adjustment" };
}

export function WalletLedger({ entries, activity = [], selectedId, compact = false, totalCount, hiddenIds = noHiddenIds, canResetDemoHistory = false, hideArchived = false, timeZone = "America/New_York", walletId, depositsByLedgerId, hiddenProducts, depositList, weeklyDeposit, depositWeek, shoppingHref, notificationReturnHref, ordersFilter, initialSearch = "" }: { initialSearch?: string; ordersFilter?: import("@/lib/account/fulfillment").FulfillmentFilter; notificationReturnHref?: string; depositList?: boolean | "receipt"; weeklyDeposit?: string; depositWeek?: string; shoppingHref?: string; entries: LedgerEntryRow[]; activity?: readonly ActivityItem[]; selectedId?: string; compact?: boolean; totalCount?: number; hiddenIds?: string[]; canResetDemoHistory?: boolean; hideArchived?: boolean; timeZone?: string; walletId?: string; hiddenProducts?: ReadonlySet<string>; depositsByLedgerId?: ReadonlyMap<string, { requestKey: string; amount: number; cardLabel?: string; requestId?: string; receiptDate?: string }> }) {
  const locale = useAccountLocale();
  const personalDemo = usePersonalDemoSession();
  const transactionFilters = useRef<HTMLElement>(null);
  const desktop = useMenuViewport() === "desktop";
  const [filter, setFilter] = useState<LedgerFilter>(!compact && !selectedId && ordersFilter === "payment" ? "purchases" : "all");
  const [query, setQuery] = useState(initialSearch);
  const [sharedMatches, setSharedMatches] = useState<Set<string> | null>(null);
  const [draft, setDraft] = useState(initialSearch);
  const [editing, setEditing] = useState(false);
  const [searchSubmissions, setSearchSubmissions] = useState(0);
  const voice = useVoiceSearch(setDraft);
  const invalidSearchDraft = Boolean(draft.trim() && !/[\p{L}\p{N}]/u.test(draft));
  const cancelVoice = voice.cancel;
  const searchInput = useRef<HTMLInputElement>(null);
  const restoringSearchFocus = useRef(false);
  const emptyResults = useRef<HTMLDivElement>(null);
  const [from, setFrom] = useState("");
  const [through, setThrough] = useState("");
  const [appliedDates, setAppliedDates] = useState({ from: "", through: "" });
  const dateErrorId = useId();
  const allTimeButton = useRef<HTMLButtonElement>(null);
  const invalidDateRange = reversedDates(from, through);
  const [showArchived, setShowArchived] = useState(() => !hideArchived && Boolean(selectedId && hiddenIds.includes(selectedId)));
  function close() {
    updateBookmark({ offset: 0 });
    resetLedgerPage();
    document.getElementById("transactions-heading")?.focus({ preventScroll: true });
    document.getElementById("transactions")?.scrollIntoView?.({ block: "start", behavior: "auto" });
  }
  const archived = useMemo(() => new Set(hiddenIds), [hiddenIds]);
  const displayEntries = useMemo(() => compact || (showArchived && !hideArchived) ? entries : entries.filter(entry => !archived.has(entry.id)), [compact, showArchived, hideArchived, entries, archived]);
  const dated = useMemo(() => compact ? displayEntries : inDateRange(displayEntries, appliedDates.from, appliedDates.through, timeZone), [displayEntries, appliedDates, compact, timeZone]);
  const searchDescription = useCallback((entry: LedgerEntryRow) => {
    const deposit = entry.entry_type === "DEPOSIT" ? depositsByLedgerId?.get(entry.id) : undefined;
    return deposit?.cardLabel && deposit.amount === entry.amount ? [...description(entry), deposit.cardLabel] : description(entry);
  }, [depositsByLedgerId]);
  const calendar = useMemo(() => ({
    timeZone, locale,
    hasDepositReceipt: (entry: LedgerEntryRow) => depositsByLedgerId?.get(entry.id)?.amount === entry.amount,
  }), [timeZone, locale, depositsByLedgerId]);
  // Only matching row identities and applied dates are shared. Visitors can
  // search a reference or card nickname without sending the words they typed.
  const searched = useMemo(() => sharedMatches ? dated.filter(entry => sharedMatches.has(entry.id))
    : searchLedger(dated, query, searchDescription, entries, calendar), [dated, sharedMatches, query, searchDescription, entries, calendar]);
  const filterDetail = useMemo(() => {
    if (compact) return undefined;
    if (!sharedMatches && !query && !appliedDates.from && !appliedDates.through) return "ledger:" + filter;
    const matches = sharedMatches ? [...sharedMatches].join(",") : query ? searched.map(row => row.id).join(",") : "*";
    return ["ledger", filter, appliedDates.from, appliedDates.through, matches].join(":");
  }, [compact, filter, appliedDates, sharedMatches, searched, query]);
  const searchMonth = ledgerSearchMonth(query, calendar);
  const searchMonthLabel = searchMonth ? new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(searchMonth + "-01T00:00:00Z")) : null;
  const matching = useMemo(() => filter === "all" ? searched : searched.filter(entry => category(entry) === filter), [searched, filter]);
  const groups = useMemo(() => ledgerGroups(matching, !compact), [matching, compact]);
  const { list: listRef, ...batches } = useTicketBatches<HTMLUListElement>(groups.length, desktop ? 6 : 5, groups.findIndex(group => group.rows.some(row => row.id === selectedId)), "pages");
  const visible = compact ? groups : groups.slice(batches.origin, batches.end);
  const firstRecord = groups[batches.origin]?.offset ?? 0;
  const lastRecord = groups[batches.end]?.offset ?? matching.length;
  type SharedPosition = { filters: string; anchor: string; openRows: string[]; relatedRows: string[] };
  const [position, setPosition] = useState<SharedPosition | null>(null);
  const pendingPosition = useRef<SharedPosition | null>(null);
  const sharedDetail = position && position.filters === filterDetail
    ? filterDetail + "~" + position.anchor + "~" + position.openRows.join(",") + (position.relatedRows.length ? "~" + position.relatedRows.join(",") : "") : filterDetail;
  function resetLedgerPage() {
    setPosition(null);
    pendingPosition.current = null;
    batches.reset();
  }
  function sharePosition(anchor?: string, openRows: string[] = [], relatedRows: string[] = []) {
    if (!filterDetail || !anchor) return;
    pendingPosition.current = null;
    setPosition({ filters: filterDetail, anchor, openRows, relatedRows });
  }
  function expandedGroups(toggling?: HTMLDetailsElement) {
    const openRows: string[] = [], relatedRows: string[] = [];
    // Summary clicks run before the browser toggles the selected disclosure.
    for (const detail of listRef.current?.querySelectorAll<HTMLDetailsElement>("details") ?? []) {
      const open = detail === toggling ? !detail.open : detail.open;
      if (!open) continue;
      if (detail.dataset.transactionStack) openRows.push(detail.dataset.transactionStack);
      if (detail.dataset.transactionResults) relatedRows.push(detail.dataset.transactionResults);
    }
    return { openRows, relatedRows };
  }
  function shareLedgerToggle(event: MouseEvent<HTMLElement>) {
    const current = event.currentTarget.closest("details");
    if (!current || compact) return;
    const { openRows, relatedRows } = expandedGroups(current);
    sharePosition(current.dataset.transactionStack ?? current.dataset.transactionResults, openRows, relatedRows);
  }
  const shareRestoredRows = useEffectEvent((anchor: string) => {
    const { openRows, relatedRows } = expandedGroups();
    sharePosition(anchor, openRows, relatedRows);
  });
  const twoColumns = !compact && desktop && visible.length > 3;
  const controls = { ...batches, remaining: matching.length - lastRecord, close, listId: "wallet-transaction-list", noun: "transactions",
    more: () => { sharePosition(groups[batches.end]?.rows[0].id); updateBookmark({ offset: lastRecord }); batches.more(); },
    previousPage: batches.previousPage ? () => { const index = Math.max(0, batches.start - batches.size); sharePosition(groups[index]?.rows[0].id); updateBookmark({ offset: groups[index]?.offset ?? 0 }); batches.previousPage?.(); } : undefined };
  const restoreBatch = batches.restore;
  const readingRow = useRef<string | null>(null);
  const previousDesktop = useRef(desktop);
  useLayoutEffect(() => {
    if (compact) return;
    function trackRow() {
      const header = document.querySelector("header.sticky")?.getBoundingClientRect().bottom ?? 0;
      const rows = Array.from(listRef.current?.querySelectorAll<HTMLElement>(":scope > li[id]") ?? []);
      const row = rows.find(item => {
        const bounds = item.getBoundingClientRect();
        return bounds.bottom > header && bounds.top < window.innerHeight;
      });
      readingRow.current = row?.id ?? null;
    }
    const layoutChanged = previousDesktop.current !== desktop;
    previousDesktop.current = desktop;
    let frame = 0;
    function restoreReadingRow() {
      const id = readingRow.current;
      if (!id) return;
      const index = groups.findIndex(group => stackId(group.rows[0]) === id || group.rows.some(entry => `transaction-${entry.id}` === id));
      if (index >= 0) {
        restoreBatch(index);
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView?.({ block: "start", behavior: "instant" }));
      }
    }
    if (layoutChanged) restoreReadingRow();
    else trackRow();
    const orientation = window.screen.orientation;
    orientation?.addEventListener("change", restoreReadingRow);
    window.addEventListener("scroll", trackRow, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      orientation?.removeEventListener("change", restoreReadingRow);
      window.removeEventListener("scroll", trackRow);
    };
  }, [compact, desktop, listRef, groups, restoreBatch]);
  const restoredView = useRef<string | null>(null);
  const bookmarkKey = walletId ? `zero-loss-wallet-view:${walletId}` : null;
  useLayoutEffect(() => {
    if (!searchSubmissions) return;
    const target = listRef.current ?? emptyResults.current;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ block: "start", behavior: "instant" });
  }, [searchSubmissions, listRef]);
  useLayoutEffect(() => {
    if (compact || !walletId) return;
    let firstFrame = 0;
    let secondFrame = 0;
    let interrupted = false;
    const settlingTimers: number[] = [];
    function cancelScroll() {
      cancelAnimationFrame(firstFrame);
      cancelAnimationFrame(secondFrame);
      settlingTimers.splice(0).forEach(timer => window.clearTimeout(timer));
    }
    function interrupt() { interrupted = true; cancelScroll(); }
    function restoreView(event?: Event) {
      const viewKey = JSON.stringify([walletId, window.location.href, selectedId]);
      // Server refreshes keep this mounted view. Only navigation may replay its bookmark.
      if (!event && restoredView.current === viewKey) return;
      restoredView.current = viewKey;
      let saved = readLedgerReturn(window.history.state, walletId!, window.location.href, selectedId);
      const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      // A reload of the offer still appears in Navigation Timing after a client-side return to the wallet.
      const reloadedThisPage = navigation?.type === "reload" && navigation.name.split("#")[0] === window.location.href.split("#")[0];
      if (!saved && bookmarkKey && reloadedThisPage) try {
        saved = readLedgerReturn(JSON.parse(sessionStorage.getItem(bookmarkKey) ?? "null"), walletId!, window.location.href, selectedId);
      } catch { /* The list remains available. */ }
      const supportReturn = !saved && readLedgerSupportReturn(walletId!, window.location.href, selectedId);
      if (supportReturn) {
        saved = supportReturn;
        window.history.replaceState({ ...window.history.state, [ledgerReturnKey]: saved }, "");
      }
      if (!saved) return;
      // Restore the whole view before painting the returned wallet, then let
      // Next/browser navigation settle before restoring the transaction's position.
      cancelVoice();
      setEditing(false);
      setFilter(saved.filter);
      const restoredMatches = saved.sharedMatches ? new Set(saved.sharedMatches) : null;
      setSharedMatches(restoredMatches);
      setQuery(saved.query ?? "");
      setDraft(saved.draftQuery ?? saved.query ?? "");
      setFrom(saved.draftFrom ?? saved.from);
      setThrough(saved.draftThrough ?? saved.through);
      setAppliedDates({ from: saved.from, through: saved.through });
      setShowArchived(saved.showArchived);
      const savedEntries = entries.filter(entry => ((!hideArchived && saved.showArchived) || !archived.has(entry.id)) && (saved.filter === "all" || category(entry) === saved.filter));
      const dated = inDateRange(savedEntries, saved.from, saved.through, timeZone);
      const savedMatches = restoredMatches ? dated.filter(entry => restoredMatches.has(entry.id)) : searchLedger(dated, saved.query ?? "", searchDescription, savedEntries, calendar);
      const savedGroups = ledgerGroups(savedMatches);
      const rowIndex = savedGroups.findIndex(group => stackId(group.rows[0]) === saved.rowId || group.rows.some(entry => `transaction-${entry.id}` === saved.rowId));
      const savedOffset = savedGroups.findLastIndex(group => group.offset <= saved.offset);
      restoreBatch(rowIndex === -1 ? savedOffset : rowIndex);
      let sharedPositionRestored = false;
      cancelScroll();
      interrupted = false;
      const align = () => {
        if (interrupted || window.location.href !== saved.href) return;
        cancelAnimationFrame(firstFrame);
        cancelAnimationFrame(secondFrame);
        firstFrame = requestAnimationFrame(() => {
          secondFrame = requestAnimationFrame(() => {
            if (interrupted || window.location.href !== saved.href) return;
            const list = listRef.current;
            const row = document.getElementById(saved.rowId);
            const exactRow = selectedId ? document.getElementById(`transaction-${selectedId}`) : null;
            for (const detail of list?.querySelectorAll("details") ?? []) {
              detail.open = saved.expandedRows.includes(detail.closest("li")?.id ?? "")
                || (detail.hasAttribute("data-transaction-stack") && (detail.contains(row) || detail.contains(exactRow)));
            }
            if (!sharedPositionRestored && list && (rowIndex >= 0 || savedOffset > 0 || saved.expandedRows.length)) {
              const group = savedGroups[rowIndex >= 0 ? rowIndex : Math.max(0, savedOffset)];
              const anchor = group?.rows.find(entry => "transaction-" + entry.id === saved.rowId) ?? group?.rows[0];
              if (anchor) { shareRestoredRows(anchor.id); sharedPositionRestored = true; }
            }
            const headerBottom = document.querySelector("header.sticky")?.getBoundingClientRect().bottom ?? 0;
            let top = saved.scrollY;
            if (row && (list?.contains(row) || supportReturn)) {
              const bounds = row.getBoundingClientRect();
              let rowTop = saved.rowTop;
              // A companion can follow a link while its transaction is offscreen on this device.
              if (supportReturn || (row === exactRow && window.location.hash === "#" + row.id)) {
                const bottom = (window.visualViewport?.height ?? window.innerHeight) - 12;
                if (rowTop < headerBottom + 12 || rowTop + bounds.height > bottom) rowTop = headerBottom + 12;
              }
              top = window.scrollY + bounds.top - rowTop;
            }
            window.scrollTo({ top: Math.max(0, top), behavior: "instant" });
            if (saved.entryLink && !supportReturn && row && list?.contains(row)) {
              const link = Array.from(row.querySelectorAll<HTMLAnchorElement>('a[href]:not([aria-hidden="true"])'))
                .find(anchor => anchor.getAttribute("href") === saved.entryLink);
              if (link) {
                link.focus({ preventScroll: true });
                revealBelowHeader(link);
              }
            } else if (saved.methodsLink !== undefined) {
              const link = document.querySelectorAll<HTMLAnchorElement>(paymentMethodsLinks)[saved.methodsLink];
              if (link?.getClientRects().length) {
                link.focus({ preventScroll: true });
                const { top, bottom } = link.getBoundingClientRect();
                if (top < headerBottom || bottom > window.innerHeight) revealBelowHeader(link);
              }
            } else if (saved.filterFocus && document.activeElement !== searchInput.current) {
              const control = document.querySelector<HTMLElement>(`#wallet-transaction-list-filters [data-ledger-filter="${saved.filter}"]`);
              control?.focus({ preventScroll: true });
              if (control) revealBelowHeader(control);
            }
          });
        });
      };
      align();
      // Browser Back and the collapsing mobile header may settle after the
      // initial render. Stop all corrections as soon as the customer interacts.
      for (const delay of [150, 400, 900]) settlingTimers.push(window.setTimeout(align, delay));
    }
    restoreView();
    window.addEventListener("popstate", restoreView);
    window.addEventListener("pageshow", restoreView);
    window.addEventListener("pointerdown", interrupt, { passive: true });
    window.addEventListener("touchstart", interrupt, { passive: true });
    window.addEventListener("wheel", interrupt, { passive: true });
    window.addEventListener("keydown", interrupt);
    return () => {
      cancelScroll();
      window.removeEventListener("popstate", restoreView);
      window.removeEventListener("pageshow", restoreView);
      window.removeEventListener("pointerdown", interrupt);
      window.removeEventListener("touchstart", interrupt);
      window.removeEventListener("wheel", interrupt);
      window.removeEventListener("keydown", interrupt);
    };
  }, [compact, walletId, selectedId, restoreBatch, listRef, entries, archived, hideArchived, timeZone, locale, cancelVoice, bookmarkKey, searchDescription, calendar]);

  function expandedLedgerRows() {
    return Array.from(listRef.current?.querySelectorAll("details[open]") ?? []).map(detail => detail.closest("li")?.id ?? "");
  }

  function rememberExpandedRows() {
    if (compact || !walletId) return;
    const expandedRows = expandedLedgerRows();
    const saved = readLedgerReturn(window.history.state, walletId, window.location.href, selectedId);
    // Back can reopen details programmatically. Keep the exact clicked row and link for later Back visits.
    if (saved?.expandedRows.length === expandedRows.length && saved.expandedRows.every((id, index) => id === expandedRows[index])) return;
    updateBookmark({ expandedRows });
  }

  function updateBookmark(changes: Partial<LedgerReturn>) {
    if (compact || !walletId) return;
    const bookmark = { [ledgerReturnKey]: {
      walletId, href: window.location.href, selectedId, filter, query, draftQuery: changes.query ?? draft, ...appliedDates, draftFrom: from, draftThrough: through, showArchived, offset: firstRecord,
      sharedMatches: sharedMatches ? [...sharedMatches] : undefined,
      scrollY: window.scrollY, rowId: "", rowTop: 0,
      ...changes,
      expandedRows: changes.expandedRows ?? expandedLedgerRows(),
    } };
    window.history.replaceState({ ...window.history.state, ...bookmark }, "");
    if (bookmarkKey) try { sessionStorage.setItem(bookmarkKey, JSON.stringify(bookmark)); } catch { /* History remains usable. */ }
  }

  const followFilter = useEffectEvent((event: Event) => {
    if (compact) return;
    const view = readLedgerView(String((event as CustomEvent<string>).detail));
    if (!view) return;
    const next = view.anchor ? { filters: view.filters, anchor: view.anchor, openRows: view.openRows, relatedRows: view.relatedRows } : null;
    setPosition(next);
    pendingPosition.current = next;
    const onSelectedRow = selectedId && window.location.hash === "#transaction-" + selectedId;
    if ((next || onSelectedRow) && filterDetail === view.filters) return;
    setFilter(view.filter); setSharedMatches(view.ids ? new Set(view.ids) : null);
    setQuery(""); setDraft(""); setEditing(false);
    setFrom(view.from); setThrough(view.through); setAppliedDates({ from: view.from, through: view.through });
    updateBookmark({ filter: view.filter, from: view.from, through: view.through, query: "", draftQuery: "", sharedMatches: view.ids ?? undefined, draftFrom: view.from, draftThrough: view.through, offset: 0 });
    batches.reset();
  });
  useLayoutEffect(() => {
    const followPosition = pendingPosition.current;
    if (!followPosition || followPosition !== position || followPosition.filters !== filterDetail) return;
    const index = groups.findIndex(group => group.rows.some(row => row.id === followPosition.anchor));
    if (index < 0) return;
    if (index < batches.start || index >= batches.end) {
      restoreBatch(index);
      return;
    }
    const list = listRef.current;
    for (const detail of list?.querySelectorAll<HTMLDetailsElement>("details") ?? []) {
      if (detail.dataset.transactionStack) detail.open = followPosition.openRows.includes(detail.dataset.transactionStack);
      if (detail.dataset.transactionResults) detail.open = followPosition.relatedRows.includes(detail.dataset.transactionResults);
    }
    const row = groups[index].rows[0];
    const groupOpen = followPosition.openRows.includes(row.id);
    const rowId = groups[index].stack && (!groupOpen || !followPosition.relatedRows.includes(followPosition.anchor)) ? stackId(row) : "transaction-" + followPosition.anchor;
    const target = document.getElementById(rowId);
    if (target) {
      const inHistory = ["", "#balance", "#transactions"].includes(window.location.hash);
      if (inHistory) window.dispatchEvent(new Event(ACCOUNT_DETAIL_REVEALED));
      target.scrollIntoView?.({ block: "nearest", behavior: "instant" });
      if (inHistory) revealBelowHeader(target);
    }
    pendingPosition.current = null;
  }, [position, filterDetail, groups, batches.start, batches.end, listRef, restoreBatch]);
  useEffect(() => {
    const follow = (event: Event) => followFilter(event);
    window.addEventListener("zl-demo-follow-page-detail", follow);
    return () => window.removeEventListener("zl-demo-follow-page-detail", follow);
  }, []);
  const rememberMethodsLink = useEffectEvent((event: globalThis.MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>(paymentMethodsLinks) : null;
    if (link && location.hash !== link.hash && (!link.target || link.target === "_self")) {
      updateBookmark({ methodsLink: [...document.querySelectorAll(paymentMethodsLinks)].indexOf(link) });
    }
  });
  useEffect(() => {
    if (compact || !walletId) return;
    // Capture before the payment panel adds its own hash entry to history.
    const remember = (event: globalThis.MouseEvent) => rememberMethodsLink(event);
    window.addEventListener("click", remember, true);
    return () => window.removeEventListener("click", remember, true);
  }, [compact, walletId]);

  function rememberView(event: MouseEvent<HTMLUListElement>) {
    if (compact || !walletId || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
    if (!(anchor instanceof HTMLAnchorElement) || anchor.target && anchor.target !== "_self") return;
    rememberLink(anchor);
  }
  function rememberLink(anchor: HTMLAnchorElement) {
    if (!walletId) return;
    const row = anchor.closest("li");
    const href = anchor.getAttribute("href");
    const saved: LedgerReturn = {
      walletId, href: window.location.href, selectedId, filter, query, draftQuery: draft, ...appliedDates, draftFrom: from, draftThrough: through, showArchived,
      offset: firstRecord, scrollY: window.scrollY, rowId: row?.id ?? "", rowTop: row?.getBoundingClientRect().top ?? 0,
      sharedMatches: sharedMatches ? [...sharedMatches] : undefined,
      entryLink: href && (href.startsWith("/account/entries/") || anchor.closest("[data-transaction-results]")) ? href : undefined,
      expandedRows: expandedLedgerRows(),
    };
    // Merge, rather than replace, Next's own navigation state. Keep the URL and
    // outgoing transaction link unchanged and don't add a Back-button step.
    window.history.replaceState({ ...window.history.state, [ledgerReturnKey]: saved }, "");
    const destination = new URL(anchor.href);
    const transactionId = destination.searchParams.get("transaction");
    const rewardResult = destination.pathname === "/account/wallet" && (destination.searchParams.has("rewardId") || destination.searchParams.has("expiredEntry")) && destination.searchParams.get("walletView") === "1";
    const entryResult = (destination.pathname.startsWith("/account/entries/") || destination.pathname.startsWith("/account/purchase-options/") || destination.pathname === "/account/declined-offers") && destination.searchParams.get("walletView") === "1";
    if (transactionId && (anchor.hasAttribute("data-wallet-support") || rewardResult || entryResult || destination.pathname.startsWith("/items/"))) rememberLedgerSupportReturn(saved, transactionId, anchor.hasAttribute("data-wallet-support") || destination.searchParams.get("fromOrders") === "1" ? ordersFilter : undefined);
    if (anchor.hasAttribute("data-wallet-deposit") && row?.id.startsWith("transaction-")) {
      const depositId = row.id.slice("transaction-".length);
      const { openRows, relatedRows } = expandedGroups();
      // The receipt and list can share a mounted ledger. Keep the chosen
      // deposit as its anchor even if Back beats restoration of the bookmark.
      sharePosition(depositId, openRows, relatedRows);
      rememberLedgerSupportReturn(saved, depositId, ordersFilter);
    }
  }
  const rememberFollowedLink = useEffectEvent((event: Event) => {
    const destination = (event as CustomEvent<string>).detail;
    if (typeof destination !== "string") return;
    // Match an actual link in this visitor's wallet. No click or form action
    // is replayed, and the bookmark keeps this browser's own search text.
    for (const link of listRef.current?.querySelectorAll<HTMLAnchorElement>("a[href]") ?? []) {
      if (link.origin === location.origin && sharedDestination(link.pathname + link.search + link.hash) === destination) {
        rememberLink(link);
        return;
      }
    }
  });
  useEffect(() => {
    if (compact || !walletId) return;
    const remember = (event: Event) => rememberFollowedLink(event);
    window.addEventListener(followLedgerLink, remember);
    return () => window.removeEventListener(followLedgerLink, remember);
  }, [compact, walletId]);
  function markFilterChoice() {
    if (personalDemo && transactionFilters.current) transactionFilters.current.dataset.demoPickedLedger = "true";
  }
  function applySearch(next: string) {
    markFilterChoice();
    window.dispatchEvent(new Event("zl-demo-page-detail-edited"));
    setSharedMatches(null);
    voice.reset();
    updateBookmark({ query: next, sharedMatches: undefined, offset: 0 });
    setQuery(next);
    setDraft(next);
    resetLedgerPage();
  }
  function closeSearch(keepKeyboardFocus: boolean) {
    cancelVoice();
    setDraft(query);
    setEditing(false);
    if (keepKeyboardFocus) {
      restoringSearchFocus.current = true;
      searchInput.current?.focus({ preventScroll: true });
      restoringSearchFocus.current = false;
    } else searchInput.current?.blur();
  }
  function changeFilter(key: LedgerFilter) {
    markFilterChoice();
    const nextQuery = invalidSearchDraft ? query : draft.trim();
    updateBookmark({ filter: key, filterFocus: true, query: nextQuery, sharedMatches: !nextQuery && sharedMatches ? [...sharedMatches] : undefined, offset: 0 });
    if (nextQuery) setSharedMatches(null);
    setQuery(nextQuery);
    setFilter(key);
    resetLedgerPage();
  }
  function resetFilters() {
    markFilterChoice();
    setSharedMatches(null);
    voice.reset();
    updateBookmark({ query: "", sharedMatches: undefined, filter: "all", from: "", through: "", draftFrom: "", draftThrough: "", offset: 0 });
    setQuery("");
    setDraft("");
    setFilter("all");
    setFrom("");
    setThrough("");
    setAppliedDates({ from: "", through: "" });
    resetLedgerPage();
    searchInput.current?.focus({ preventScroll: true });
    searchInput.current?.scrollIntoView?.({ block: "center", behavior: "instant" });
  }
  function changeDates(nextFrom: string, nextThrough: string) {
    setFrom(nextFrom);
    setThrough(nextThrough);
    if (reversedDates(nextFrom, nextThrough)) {
      updateBookmark({ draftFrom: nextFrom, draftThrough: nextThrough });
      return;
    }
    markFilterChoice();
    window.dispatchEvent(new Event("zl-demo-page-detail-edited"));
    const dates = { from: nextFrom, through: nextThrough };
    setAppliedDates(dates);
    updateBookmark({ ...dates, draftFrom: nextFrom, draftThrough: nextThrough, offset: 0 });
    resetLedgerPage();
  }
  const historyIncomplete = typeof totalCount === "number" && totalCount > entries.length;
  const selectedRow = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const row = selectedRow.current;
    if (row && (!window.location.hash || window.location.hash === `#${row.id}`)) row.focus({ preventScroll: true });
  }, [selectedId, batches.origin]);
  function renderRecord(entry: LedgerEntryRow) {
    const [title, detail] = description(entry);
    const artwork = icon(entry);
    const preserveView = !compact && Boolean(walletId);
    const notice = entry.id === selectedId && notificationReturnHref ? new URL(notificationReturnHref, "https://zeroloss.local").searchParams : null;
    const origin = notice?.get("notice") ? { notice: notice.get("notice")!, alerts: notice.get("filter") ?? "all" } : null;
    const links = transactionLinks(entry, activity, preserveView, ordersFilter).map(link => {
      if (!origin) return link;
      const url = new URL(link.href, "https://zeroloss.local");
      for (const [name, value] of Object.entries(origin)) url.searchParams.set(name, value);
      return { ...link, href: url.pathname + url.search + url.hash };
    });
    const productPath = entry.product?.slug && !hiddenProducts?.has(entry.product.slug) ? `/items/${encodeURIComponent(entry.product.slug)}` : undefined;
    const productHref = productPath && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(entry.id)
      ? `${productPath}?${new URLSearchParams({ transaction: entry.id, ...(preserveView ? { walletView: "1" } : {}), ...(ordersFilter ? { fromOrders: "1", orderFilter: ordersFilter } : {}), ...(entry.id === selectedId && notificationReturnHref ? { alerts: new URL(notificationReturnHref, "https://zeroloss.local").searchParams.get("filter") ?? "all", notice: new URL(notificationReturnHref, "https://zeroloss.local").searchParams.get("notice") ?? "" } : {}) })}` : productPath;
    const deposit = entry.entry_type === "DEPOSIT" ? depositsByLedgerId?.get(entry.id) : undefined;
    const supportHref = `/support?transaction=${encodeURIComponent(entry.id)}${entry.entry_type === "PURCHASE_DEBIT" || ordersFilter ? "&from=wallet" : ""}${preserveView ? "&walletView=1" : ""}${ordersFilter ? `&fromOrders=1&orderFilter=${ordersFilter}` : ""}${origin ? `&${new URLSearchParams(origin)}` : ""}`;
    const selected = entry.id === selectedId;
    const receiptHref = deposit && deposit.amount === entry.amount
      ? withDepositLedgerOrigin(
        withDepositContext(depositRecoveryHref(deposit.requestKey, Boolean(depositList && selected), preserveView && !depositList), selected ? depositWeek : undefined, shoppingHref),
        entry.id, selected ? notificationReturnHref : undefined, ordersFilter,
      ) : undefined;
    return <li key={entry.id} id={`transaction-${entry.id}`} data-selected={selected}
      ref={selected ? selectedRow : undefined} tabIndex={selected ? -1 : undefined} aria-current={selected || undefined}>
      <time dateTime={entry.created_at}>{dateLabel(entry.created_at, timeZone, locale)}</time>
      <span className={styles.ledgerVisuals}>
        {entry.product ? <span className={styles.ledgerProduct}><Image src={entry.product.image} alt={entry.product.title} width={43} height={43} sizes="43px" /></span> : null}
        <span className={styles.ledgerIcon} data-tone={artwork.tone}><AccountIcon name={artwork.name} /></span>
      </span>
      <div className={styles.ledgerDescription}><strong>{title}</strong>{productHref && !compact ? <Link data-demo-journey-link data-history-return={preserveView ? "focus" : undefined} className={styles.productTitle} href={productHref} title={detail}>{detail}</Link> : <span>{detail}</span>}{!compact && entry.product?.retailer ? <span>{entry.product.retailer}</span> : null}{!compact && entry.orderNumber && ledgerShowsOrderReference(query, entry.orderNumber) ? <span>Order ending {entry.orderNumber.slice(-8).toUpperCase()}</span> : null}</div>
      <div className={styles.transactionValue}>
        <strong className={entry.amount > 0 ? styles.positive : styles.amount}>{entry.amount > 0 ? "+" : ""}{formatUsdFromCents(entry.amount)}</strong>
        {links.length === 1 && <Link href={links[0].href} className={styles.reportLink} tabIndex={-1} aria-hidden="true" title={links[0].label}><AccountIcon name="chevron" /></Link>}
      </div>
      <span className={styles.posted}>Posted</span>
      <div className={styles.transactionActions}>
        {selected && weeklyDeposit && deposit?.requestKey === weeklyDeposit ? <>
          <Link data-weekly-deposit-back="desktop" href={withDepositContext(`/account/wallet?view=history&weeklyDeposit=${encodeURIComponent(weeklyDeposit)}#weekly-deposit-heading`, depositWeek, shoppingHref)}>← Back to Weekly deposits</Link>
          <Link data-weekly-deposit-back="mobile" href={withDepositContext(`/account/wallet?view=history&panel=deposits&depositRow=${encodeURIComponent(weeklyDeposit)}#payment-deposits`, depositWeek, shoppingHref)}>← Back to Payment deposits</Link>
        </> : null}
        {selected && notificationReturnHref && <Link href={notificationReturnHref}>← Back to this update</Link>}
        {selected && depositList && !weeklyDeposit && deposit && deposit.amount === entry.amount && <Link href={withDepositContext(depositList === "receipt" ? depositRecoveryHref(deposit.requestKey, true) : `/account/wallet?view=history&panel=deposits&depositRow=${encodeURIComponent(deposit.requestKey)}#payment-deposits`, depositWeek, shoppingHref)}>← Back to this deposit</Link>}
        {links.length === 1 ? <Link data-demo-journey-link href={links[0].href} aria-label={links[0].label === "View entry" ? links[0].label + " for " + (entry.product?.title ?? "this prize") + ", reference ending " + links[0].id.slice(-8).toUpperCase() : undefined}>{links[0].label}<AccountIcon name="arrow" /></Link> : null}
        {links.length > 1 ? <details className={styles.relatedEntries} data-transaction-results={entry.id} onToggle={rememberExpandedRows}>
          <summary onClick={shareLedgerToggle} aria-label={`View ${links.length} entries and results`}><span className={styles.relatedFull}>View {links.length} entries and results</span><span className={styles.relatedShort}>Entries &amp; results ({links.length})</span></summary>
          <div>{links.map((link, index) => <Link key={link.id} data-demo-journey-link href={link.href}>Entry {index + 1} · {link.label}<AccountIcon name="arrow" /></Link>)}</div>
        </details> : null}
        {productHref ? <Link data-demo-journey-link={compact || undefined} href={productHref} className={styles.productAction} tabIndex={compact ? undefined : -1} aria-hidden={!compact || undefined}>View product</Link> : null}
        {receiptHref && deposit ? <Link data-demo-journey-link href={receiptHref} data-wallet-deposit={preserveView || undefined} prefetch={false} aria-label={"View deposit receipt for " + formatUsdFromCents(entry.amount) + ", " + dateLabel(deposit.receiptDate ?? entry.created_at, timeZone, locale) + (deposit.requestId ? ", deposit request reference ending " + deposit.requestId.slice(-8).toUpperCase() : "")}>View deposit receipt<AccountIcon name="arrow" /></Link> : null}
        <Link href={supportHref} data-history-return={!compact && preserveView ? "focus" : undefined} data-wallet-support={preserveView || undefined} className={styles.supportAction} aria-label={`Report a problem with ${title}, ${dateLabel(entry.created_at, timeZone, locale)}, reference ending ${entry.id.slice(-8).toUpperCase()}`}>Report a problem</Link>
      </div>
    </li>;
  }

  return <>
    {!compact ? <div className={styles.historyControls}>
      <form role="search" aria-label="Search wallet transactions" className={styles.ledgerSearch} action="/account/wallet#transactions" method="get"
        onSubmit={event => {
          event.preventDefault();
          if (voice.busy || (!draft.trim() && !query)) return;
          if (invalidSearchDraft) { searchInput.current?.focus(); return; }
          searchInput.current?.blur();
          setEditing(false);
          applySearch(draft.trim());
          setSearchSubmissions(count => count + 1);
        }}
        onKeyDown={event => { if (event.key === "Escape" && (editing || event.target === searchInput.current)) { event.preventDefault(); closeSearch(true); } }}>
        <input type="hidden" name="view" value="history" />
        <input type="hidden" name="panel" value="transactions" />
        {ordersFilter ? <><input type="hidden" name="fromOrders" value="1" /><input type="hidden" name="orderFilter" value={ordersFilter} /></> : null}
        <label htmlFor={`${dateErrorId}-search`}>Search transactions</label>
        <div className={styles.ledgerSearchField}>
          <input ref={searchInput} id={`${dateErrorId}-search`} type="search" name="transactionSearch" maxLength={240} autoComplete="off" enterKeyHint="search" placeholder={sharedMatches ? "Showing shared search results" : "Product, retailer, or amount"} value={draft} aria-invalid={invalidSearchDraft || undefined} aria-describedby={invalidSearchDraft ? `${dateErrorId}-search-error` : undefined}
            onFocus={() => { if (!restoringSearchFocus.current) setEditing(true); }} onChange={event => { voice.reset(); setEditing(true); setDraft(event.target.value); }} />
          {draft || query || sharedMatches ? <button className={styles.ledgerSearchClear} type="button" aria-label="Clear transaction search" title="Clear search" onClick={() => { applySearch(""); searchInput.current?.focus({ preventScroll: true }); }}>×</button> : null}
          {draft.trim() && !invalidSearchDraft && !voice.busy ? <button className={styles.ledgerSearchGo} type="submit" aria-label="Go to transaction search results">Go</button> : null}
          <VoiceSearchControl listening={voice.listening} finishing={voice.finishing} error={editing ? voice.error : ""} toggle={() => { searchInput.current?.blur(); setEditing(true); voice.toggle(); }} />
          {editing ? <button className={`${styles.ledgerSearchClear} ${styles.ledgerSearchClose}`} type="button" aria-label="Close transaction search" title="Close search" onClick={event => closeSearch(event.detail === 0)}>×</button> : null}
        </div>
        {invalidSearchDraft ? <p id={`${dateErrorId}-search-error`} role="status">Enter a product, retailer, or amount to search your transactions.</p> : null}
      </form>
      <div className={styles.dateRange} role="group" aria-label="Transaction date range">
        <div className={styles.quickDates} role="group" aria-label="Quick date ranges">
          {([[0, "All time"], [1, "Today"], [7, "Last 7 days"], [30, "Last 30 days"]] as const).map(([days, label]) => {
            const range = days ? transactionDateRange(days, timeZone) : { from: "", through: "" };
            return <button key={days} type="button" ref={days === 0 ? allTimeButton : undefined} aria-pressed={from === range.from && through === range.through}
              onClick={() => { const next = days ? transactionDateRange(days, timeZone) : { from: "", through: "" }; changeDates(next.from, next.through); }}>{label}</button>;
          })}
        </div>
        <label>From date<input aria-label="From date" aria-invalid={invalidDateRange || undefined} aria-describedby={invalidDateRange ? dateErrorId : undefined} type="date" value={from} max={through || undefined} onChange={event => changeDates(event.target.value, through)} /></label>
        <label>To date<input aria-label="To date" aria-invalid={invalidDateRange || undefined} aria-describedby={invalidDateRange ? dateErrorId : undefined} type="date" value={through} min={from || undefined} onChange={event => changeDates(from, event.target.value)} /></label>
        {(from || through) ? <button type="button" onClick={() => { changeDates("", ""); allTimeButton.current?.focus({ preventScroll: true }); }}>Clear dates</button> : null}
        {invalidDateRange ? <p id={dateErrorId} role="alert" className={styles.dateRangeError}>From date must be on or before To date. Showing results from the last valid range.</p> : null}
      </div>
      {displayEntries.some(entry => entry.productDetailsIncomplete) && <p role="status">Some transaction product details could not be loaded. <button type="button" onClick={() => { updateBookmark({}); window.location.reload(); }}>Retry product details</button></p>}
      {historyIncomplete && <p role="status">Only recent transactions loaded. Search and filters apply to the available history. <button type="button" onClick={() => { updateBookmark({}); window.location.reload(); }}>Retry full history</button></p>}
      <div className={styles.historyResultCount}>
        {visible.length > 0 && (query || sharedMatches || from || through || filter !== "all") ? <button type="button" onClick={resetFilters}>Reset filters</button> : null}
        <p aria-live="polite">Showing {firstRecord > 0 || lastRecord < matching.length ? `${firstRecord + 1}–${lastRecord}` : lastRecord} of {matching.length}{totalCount && totalCount > entries.length ? ` available (${totalCount - (showArchived ? 0 : hiddenIds.length)} total)` : ""} transactions{searchMonthLabel ? " · " + searchMonthLabel : ""}</p>
      </div>
    </div> : null}
    {!compact ? <nav ref={transactionFilters} data-demo-page-detail={sharedDetail} id="wallet-transaction-list-filters" aria-label="Transaction filters" className={styles.ledgerFilters}>{filters.map(([key, label]) => <button key={key} type="button" data-ledger-filter={key} aria-label={label} aria-describedby={`${dateErrorId}-count-${key}`} aria-pressed={filter === key} onClick={() => changeFilter(key)}><AccountIcon name={key === "funding" ? "wallet" : key === "entries" ? "completion" : key === "purchases" ? "orders" : key === "refunds" ? "gift" : "all"} /><span>{label}</span><b id={`${dateErrorId}-count-${key}`}>{key === "all" ? searched.length : searched.filter(entry => category(entry) === key).length}</b></button>)}</nav> : null}
    {visible.length === 0 ? <div ref={emptyResults} tabIndex={-1} className={`${styles.empty} ${styles.transactionPage}`}><h3>{historyIncomplete ? "No matches in loaded transactions" : displayEntries.length === 0 ? hiddenIds.length ? "No transactions in this demo view" : "No transactions yet" : query.trim() || sharedMatches || filter === "all" ? "No matching transactions" : ({ funding: "No funding transactions", entries: "No entry transactions", purchases: "No gift-card purchases", refunds: "No refunds" })[filter]}</h3><p>{historyIncomplete ? "Retry full history to search older activity." : displayEntries.length === 0 ? hiddenIds.length ? hideArchived ? "Your demo transaction history has been reset." : "Earlier demo transactions are archived below and can be viewed again." : "Nothing has been added or spent. Your first posted transaction will appear here." : query.trim() ? "Try a different product, retailer, or amount, or reset your filters." : "No posted ledger activity matches this filter."}</p>
      {!compact && (query || sharedMatches || from || through || filter !== "all") ? <button type="button" onClick={resetFilters} className="mt-2 font-bold underline">Reset filters</button> : null}
    </div> : <div className={styles.ledger}>
      {!compact && <TicketBatchControls {...controls} top />}
      {twoColumns && <WalletColumnHeadings />}
      <ul id={compact ? undefined : controls.listId} ref={compact ? undefined : listRef} className={compact ? undefined : styles.transactionPage} data-columns={twoColumns ? 2 : 1} style={twoColumns ? { gridTemplateRows: `repeat(${Math.ceil(visible.length / 2)}, auto)` } : undefined} aria-label={compact ? undefined : "Transaction tickets"} tabIndex={-1} onClickCapture={rememberView}>{visible.map(({ rows, stack }) => {
        const first = rows[0];
        if (!stack) return renderRecord(first);
        const image = rows.find(row => row.product)?.product;
        const hold = stack.kind === "reservation" ? rows.find(row => row.entry_type === "ENTRY_HOLD") : undefined;
        const matchingAmounts = !hold && postedAmountQuery.test(query);
        const sameAmount = matchingAmounts && rows.every(row => row.amount === first.amount);
        const label = hold ? "2 records" : `${rows.length} entries`;
        return <li id={stackId(first)} key={stackId(first)} className={styles.transactionStack}>
          <details data-transaction-stack={first.id} open={rows.some(row => row.id === selectedId) || undefined} onToggle={rememberExpandedRows}>
            <summary className={styles.stackSummary} data-layers={Math.min(3, rows.length - 1)} onClick={shareLedgerToggle}>
              <span className={styles.stackLayer} aria-hidden="true" />
              <span className={styles.stackFace}>
                <time dateTime={first.created_at}>{dateLabel(first.created_at, timeZone, locale)}</time>
                {image && <span className={styles.ledgerVisuals}><span className={styles.ledgerProduct}><Image src={image.image} alt="" width={43} height={43} sizes="43px" /></span></span>}
                <span className={styles.ledgerDescription}>
                  <strong>{hold ? "Entry reservation released" : matchingAmounts ? `${rows.length} matching entry purchases${sameAmount ? ` · ${formatUsdFromCents(first.amount)} each` : ""}` : `${rows.length} entry purchases`}</strong>
                  {image && <span>{image.title}</span>}
                  <span>{hold ? `${formatUsdFromCents(-hold.amount)} held → ${formatUsdFromCents(-hold.amount)} released` : image?.retailer}</span>
                </span>
                <span className={styles.transactionValue}><strong className={hold ? styles.positive : styles.amount}>{formatUsdFromCents(stack.amount)}</strong></span>
                <span className={styles.posted}>{hold ? "Net" : matchingAmounts ? "Total matched" : "Posted"}</span>
                <span className={`${styles.transactionActions} ${styles.stackAction}`}>
                  <span className={styles.stackShow}>Show {label} ↓</span><span className={styles.stackHide}>Hide {label} ↑</span>
                </span>
              </span>
            </summary>
            <ul className={styles.stackRecords} aria-label={hold ? "Hold and release records" : "Individual entry purchases"}>{rows.map(renderRecord)}</ul>
          </details>
        </li>;
      })}</ul>
    </div>}
    {!compact && <TicketBatchControls {...controls} />}
    {!compact && canResetDemoHistory && entries.some(entry => !archived.has(entry.id)) ? <DemoHistoryClearButton kind="transactions" walletId={walletId} /> : null}
    {!compact && !hideArchived && hiddenIds.length > 0 ? <button type="button" className={styles.archiveToggle} onClick={() => { updateBookmark({ showArchived: !showArchived, offset: 0 }); setShowArchived(value => !value); resetLedgerPage(); }} aria-expanded={showArchived}>{showArchived ? "Hide archived demo transactions" : `View archived demo transactions (${hiddenIds.length})`}</button> : null}
  </>;
}
