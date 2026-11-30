"use client";

import Image from "next/image";
import Link from "next/link";
import { type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { activityHref, isPurchasedReward, purchasedRewardHref, type ActivityFilter, type ActivityItem } from "@/lib/account/activity";
import { formatUsdFromCents } from "@/lib/wallet/money";
import { AccountIcon } from "./AccountIcon";
import styles from "./my-activity.module.css";
import type { ActivityOfferMetrics } from "@/lib/account/activity-progress";
import { availabilityStatus } from "@/lib/catalog/availability";
import { ClearAllEntriesButton } from "./ClearAllEntriesButton";
import { RECENT_ENTRY_STORAGE_KEY } from "@/lib/entries/request";
import { PurchaseOptionSummary } from "./PurchaseOptionSummary";
import { RepeatPurchaseStamp } from "./RepeatPurchaseStamp";
import type { PurchaseStamp } from "@/lib/account/repeat-purchase";
import { activityViewReturnKey, readActivityViewReturn, type ActivityViewReturn } from "@/lib/account/activity-view-return";
import { revealBelowHeader } from "@/lib/account/landing-position";
import { usePersonalDemoSession } from "@/components/layout/PersonalDemoSession";

const labels = { active: "Still open", prize: "You won", completion: "Purchase option", completed: "Completed" };
type GalleryGroup = { key: string; entries: ActivityItem[] };

function returnKey(item: ActivityItem) {
  return item.status === "active" || item.status === "completion" ? `${item.status}:${item.slug}` : item.rewardId ?? item.entryId ?? `${item.status}:${item.slug}`;
}

function groupGalleryEntries(items: ActivityItem[]): GalleryGroup[] {
  const groups: GalleryGroup[] = [];
  const groupedOptions = new Map<string, GalleryGroup>();
  for (const item of items) {
    // The gallery combines like products, but every underlying entry and
    // purchase option keeps its own record and next step on the detail page.
    const canGroup = (item.status === "active" || item.status === "completion") && Boolean(item.entryId);
    const key = canGroup ? `${item.status}:${item.slug}` : `entry:${item.entryId ?? item.rewardId ?? item.slug}:${groups.length}`;
    const existing = canGroup ? groupedOptions.get(key) : undefined;
    if (existing) existing.entries.push(item);
    else {
      const group = { key, entries: [item] };
      groups.push(group);
      if (canGroup) groupedOptions.set(key, group);
    }
  }
  return groups;
}

function action(item: ActivityItem) {
  if (item.status === "prize") {
    if (item.rewardKind !== "digital") return "Claim prize";
    return item.rewardStatus && item.rewardStatus !== "ready" ? "View reward status" : "Open reward";
  }
  if (isPurchasedReward(item)) return "Open reward";
  if (item.completionOptionStatus === "declined") return "Review declined";
  return { active: "See My Entry", completion: "Continue with Purchase", completed: "View details" }[item.status];
}

export function MyZeroLossGallery({ ownerId, items, purchaseStamps, filter, metricsBySlug, canClearDemoEntries = false, viewedEntryId, viewedRewardId, checkout }: { ownerId?: string; items: ActivityItem[]; purchaseStamps?: Record<string, PurchaseStamp>; filter: ActivityFilter; metricsBySlug: Record<string, ActivityOfferMetrics>; canClearDemoEntries?: boolean; viewedEntryId?: string; viewedRewardId?: string; checkout?: { receipt: string; rewardIds: string[] } }) {
  const groups = groupGalleryEntries(items);
  const track = useRef<HTMLDivElement>(null);
  const personalDemo = usePersonalDemoSession();
  const choosingCard = useRef(false);
  const drag = useRef({ active: false, moved: false, pointerId: -1, startScrollLeft: 0, startX: 0 });
  const [dragging, setDragging] = useState(false);
  const [view, setView] = useState({ start: 0, end: groups.length - 1, previous: false, next: false });
  const [recentEntry, setRecentEntry] = useState<{ slug: string; entryId: string | null } | null>(null);
  const [viewedEntry, setViewedEntry] = useState<string | null>(null);
  const galleryId = useId();
  const groupKeys = groups.map(group => returnKey(group.entries[0])).join(",");

  function move(direction: number) {
    const element = track.current;
    const card = element?.firstElementChild as HTMLElement | null;
    if (element && card) {
      choosingCard.current = true;
      const gap = parseFloat(getComputedStyle(element).columnGap) || 0;
      element.scrollBy({ left: direction * (card.getBoundingClientRect().width + gap), behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    }
  }

  const syncSwipe = useCallback(() => {
    const element = track.current;
    if (!element) return;
    const cards = Array.from(element.children) as HTMLElement[];
    const bounds = element.getBoundingClientRect();
    const visible = cards.map((card, index) => ({ bounds: card.getBoundingClientRect(), index })).filter(({ bounds: card }) => Math.min(card.right, bounds.right) - Math.max(card.left, bounds.left) >= card.width * .5);
    setView({ start: visible[0]?.index ?? 0, end: visible.at(-1)?.index ?? groups.length - 1, previous: element.scrollLeft > 2, next: element.scrollWidth - element.clientWidth - element.scrollLeft > 2 });
  }, [groups.length, setView]);

  useEffect(() => {
    const rail = track.current;
    if (!rail || !personalDemo) return;
    let timer: ReturnType<typeof setTimeout>;
    const cards = () => Array.from(rail.querySelectorAll<HTMLElement>("[data-activity-return-key]"));
    const present = () => {
      if (!choosingCard.current) return;
      choosingCard.current = false;
      const left = rail.getBoundingClientRect().left;
      // A phone and desktop may put different numbers of tickets in a column.
      const closest = cards().reduce<HTMLElement | null>((best, card) =>
        !best || Math.abs(card.getBoundingClientRect().left - left) < Math.abs(best.getBoundingClientRect().left - left) ? card : best, null);
      const key = closest?.dataset.activityReturnKey;
      if (!key || rail.dataset.demoPageDetail === "activity:" + key) return;
      rail.dataset.demoPageDetail = "activity:" + key;
      window.dispatchEvent(new Event("zl-demo-page-detail-edited"));
    };
    const scrolled = () => {
      clearTimeout(timer);
      if (choosingCard.current) timer = setTimeout(present, 150);
    };
    const follow = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      if (!detail.startsWith("activity:")) return;
      const card = cards().find(el => el.dataset.activityReturnKey === detail.slice(9));
      if (!card) return;
      choosingCard.current = false;
      clearTimeout(timer);
      rail.dataset.demoPageDetail = detail;
      rail.scrollLeft += card.getBoundingClientRect().left - rail.getBoundingClientRect().left;
      revealBelowHeader(card);
    };
    const begin = () => { choosingCard.current = true; };
    rail.addEventListener("pointerdown", begin);
    rail.addEventListener("wheel", begin, { passive: true });
    rail.addEventListener("keydown", begin);
    rail.addEventListener("scroll", scrolled, { passive: true });
    window.addEventListener("zl-demo-follow-page-detail", follow);
    return () => {
      clearTimeout(timer);
      rail.removeEventListener("pointerdown", begin);
      rail.removeEventListener("wheel", begin);
      rail.removeEventListener("keydown", begin);
      rail.removeEventListener("scroll", scrolled);
      window.removeEventListener("zl-demo-follow-page-detail", follow);
    };
  }, [personalDemo]);

  useLayoutEffect(() => {
    if (!ownerId) return;
    let first = 0, second = 0, interrupted = false;
    const timers: number[] = [];
    function cancel() { cancelAnimationFrame(first); cancelAnimationFrame(second); timers.splice(0).forEach(clearTimeout); }
    function interrupt() { interrupted = true; cancel(); }
    function restore() {
      const saved = readActivityViewReturn(window.history.state, ownerId!, window.location.href, filter);
      if (!saved || !groupKeys.split(",").includes(saved.key)) return;
      cancel(); interrupted = false;
      const align = () => {
        if (interrupted) return;
        cancelAnimationFrame(first); cancelAnimationFrame(second);
        first = requestAnimationFrame(() => { second = requestAnimationFrame(() => {
          const rail = track.current;
          if (interrupted || !rail || window.location.href !== saved.href) return;
          const card = Array.from(rail.querySelectorAll<HTMLElement>("[data-activity-return-key]")).find(card => card.dataset.activityReturnKey === saved.key);
          if (!card) return;
          choosingCard.current = false;
          rail.dataset.demoPageDetail = "activity:" + saved.key;
          rail.scrollLeft = saved.left;
          const bounds = rail.getBoundingClientRect(), box = card.getBoundingClientRect();
          // Keep the same ticket visible if the viewport changed while away.
          if (box.left < bounds.left || box.right > bounds.right) rail.scrollLeft += box.left - bounds.left;
          const header = Math.max(0, document.querySelector("header.sticky")?.getBoundingClientRect().bottom ?? 0);
          const top = window.innerWidth === saved.width ? saved.cardTop : Math.max(header + 12, saved.cardTop);
          window.scrollTo({ top: Math.max(0, window.scrollY + card.getBoundingClientRect().top - top), behavior: "instant" });
          card.focus({ preventScroll: true });
          syncSwipe();
        }); });
      };
      align();
      for (const delay of [150, 400, 900]) timers.push(window.setTimeout(align, delay));
    }
    restore(); window.addEventListener("popstate", restore); window.addEventListener("pageshow", restore);
    for (const name of ["pointerdown", "touchstart", "wheel", "keydown"]) window.addEventListener(name, interrupt, { passive: true });
    return () => {
      cancel(); window.removeEventListener("popstate", restore); window.removeEventListener("pageshow", restore);
      for (const name of ["pointerdown", "touchstart", "wheel", "keydown"]) window.removeEventListener(name, interrupt);
    };
  }, [ownerId, filter, groupKeys, syncSwipe]);

  useEffect(() => {
    if (!items.some(item => (viewedEntryId && item.entryId === viewedEntryId) || (viewedRewardId && item.rewardId === viewedRewardId))) return;
    const frame = requestAnimationFrame(() => {
      const card = Array.from(track.current?.querySelectorAll<HTMLElement>("[data-activity-entry-ids]") ?? [])
        .find(element => (viewedEntryId && element.dataset.activityEntryIds?.split(" ").includes(viewedEntryId))
          || (viewedRewardId && element.dataset.activityRewardId === viewedRewardId));
      const completedPurchase = filter === "completed" && card?.dataset.purchaseCompleted === "true";
      const returningToTicket = completedPurchase || card?.dataset.status === "active" || card?.dataset.status === "prize" || card?.dataset.status === "completion";
      if (card?.dataset.activityReturnKey && track.current) {
        choosingCard.current = false;
        track.current.dataset.demoPageDetail = "activity:" + card.dataset.activityReturnKey;
      }
      card?.scrollIntoView?.({ block: returningToTicket ? "center" : "nearest", inline: "center", behavior: returningToTicket ? "instant" : "smooth" });
      if (returningToTicket) card?.focus({ preventScroll: true });
      setViewedEntry(viewedEntryId ?? null);
    });
    const timer = window.setTimeout(() => setViewedEntry(null), 15000);
    return () => { cancelAnimationFrame(frame); window.clearTimeout(timer); };
  }, [filter, items, viewedEntryId, viewedRewardId]);

  useEffect(() => {
    const frame = requestAnimationFrame(syncSwipe);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(syncSwipe);
    if (track.current) observer?.observe(track.current);
    return () => { cancelAnimationFrame(frame); observer?.disconnect(); };
  }, [syncSwipe]);

  useEffect(() => {
    try {
      const value = JSON.parse(sessionStorage.getItem(RECENT_ENTRY_STORAGE_KEY) ?? "null");
      if (!value || typeof value.slug !== "string" || !Number.isFinite(value.at)
        || Date.now() - value.at > 30_000) {
        sessionStorage.removeItem(RECENT_ENTRY_STORAGE_KEY);
        return;
      }
      const match = items.find(item => item.slug === value.slug && (!value.entryId || item.entryId === value.entryId));
      if (!match) return;
      sessionStorage.removeItem(RECENT_ENTRY_STORAGE_KEY);
      const frame = requestAnimationFrame(() => {
        const card = Array.from(track.current?.querySelectorAll<HTMLElement>("[data-activity-slug]") ?? [])
          .find(element => element.dataset.activitySlug === match.slug);
        card?.scrollIntoView?.({ block: "nearest", inline: "center", behavior: "smooth" });
        setRecentEntry({ slug: match.slug, entryId: match.entryId ?? null });
      });
      const timer = window.setTimeout(() => setRecentEntry(null), 15_000);
      return () => { cancelAnimationFrame(frame); window.clearTimeout(timer); };
    } catch { /* Recent-entry emphasis is transient presentation only. */ }
  }, [items]);

  function beginDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    drag.current.moved = false;
    if (event.target instanceof Element && event.target.closest("[data-activity-click]")) return;
    const element = track.current;
    if (!element) return;
    drag.current = { active: true, moved: false, pointerId: event.pointerId, startScrollLeft: element.scrollLeft, startX: event.clientX };
  }

  function continueDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const element = track.current;
    const gesture = drag.current;
    if (!element || !gesture.active || gesture.pointerId !== event.pointerId) return;
    const distance = event.clientX - gesture.startX;
    if (Math.abs(distance) > 4 && !gesture.moved) {
      gesture.moved = true;
      // Disable snapping before the first scrollLeft write, not after React rerenders.
      element.style.scrollSnapType = "none";
      element.setPointerCapture?.(event.pointerId);
      setDragging(true);
    }
    if (!gesture.moved) return;
    event.preventDefault();
    element.scrollLeft = gesture.startScrollLeft - distance;
  }

  function endDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const element = track.current;
    const gesture = drag.current;
    if (!gesture.active || gesture.pointerId !== event.pointerId) return;
    gesture.active = false;
    if (element?.hasPointerCapture?.(event.pointerId)) element.releasePointerCapture(event.pointerId);
    if (element) element.style.scrollSnapType = "";
    const distance = event.clientX - gesture.startX;
    if (element && event.type === "pointerup" && gesture.moved && Math.abs(distance) > 48) {
      const card = element.firstElementChild as HTMLElement | null;
      const step = card ? card.getBoundingClientRect().width + (parseFloat(getComputedStyle(element).columnGap) || 0) : 0;
      if (step > 0) {
        const columns = Math.max(1, Math.round(Math.abs(distance) / step));
        const target = (Math.round(gesture.startScrollLeft / step) - Math.sign(distance) * columns) * step;
        element.scrollTo({ left: target, behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
      }
    }
    setDragging(false);
    syncSwipe();
  }

  function preventDraggedLink(event: ReactMouseEvent<HTMLDivElement>) {
    if (!drag.current.moved) return;
    drag.current.moved = false;
    if (event.detail === 0) return;
    event.preventDefault();
    event.stopPropagation();
  }

  return <div className={styles.galleryShell}>
    <div
      id={galleryId}
      ref={track}
      data-activity-gallery
      data-dragging={dragging}
      className={styles.gallery}
      onClickCapture={event => {
        if (drag.current.moved) { preventDraggedLink(event); if (event.defaultPrevented) return; }
        if (!ownerId || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
        if (!(anchor instanceof HTMLAnchorElement) || anchor.target && anchor.target !== "_self") return;
        choosingCard.current = false;
        const key = anchor.dataset.activityReturnKey;
        if (!key) return;
        const saved: ActivityViewReturn = { ownerId, href: window.location.href, filter, key, left: track.current?.scrollLeft ?? 0,
          scrollY: window.scrollY, cardTop: anchor.getBoundingClientRect().top, width: window.innerWidth };
        window.history.replaceState({ ...window.history.state, [activityViewReturnKey]: saved }, "");
      }}
      onDragStart={event => event.preventDefault()}
      onPointerCancel={endDrag}
      onPointerDown={beginDrag}
      onPointerMove={continueDrag}
      onPointerUp={endDrag}
      onScroll={syncSwipe}
      role="region"
      aria-label="Your products"
      data-has-options={groups.some(group => group.entries[0]?.status === "completion") ? "true" : undefined}
      data-desktop-rows={Math.min(3, Math.ceil(groups.length / 2))}
      data-stacked-rows={Math.min(2, groups.length)}
      data-multiple={groups.length > 1 ? "true" : undefined}
      data-overflowing={groups.length > 6 ? "true" : undefined}
      data-stacked-overflowing={groups.length > 2 ? "true" : undefined}
    >
      {groups.map((group, index) => {
        const selectedId = (group.entries.some(entry => entry.entryId === viewedEntryId) ? viewedEntryId : undefined)
          ?? (group.entries.some(entry => entry.entryId === recentEntry?.entryId) ? recentEntry?.entryId : undefined);
        const selectedIndex = Math.max(0, group.entries.findIndex(entry => (selectedId && entry.entryId === selectedId) || (viewedRewardId && entry.rewardId === viewedRewardId)));
        const item = group.entries[selectedIndex];
        const purchasedReward = isPurchasedReward(item);
        const rewardStatusNote = ({
          ready: purchasedReward ? "Your purchased reward is ready." : "Your digital reward is ready.",
          redeemed: "Your gift card has been used.",
          issuance_pending: "Your gift card is being issued.",
          issuance_failed: "Your gift card needs attention.",
          expired: "Your gift card has expired.",
          cancelled: "Your gift card was cancelled.",
        } as Record<string, string>)[item.rewardStatus ?? ""] ?? "Gift-card status is unavailable.";
        const purchaseStamp = purchasedReward && (item.rewardStatus === "ready" || item.rewardStatus === undefined) && item.rewardId ? purchaseStamps?.[item.rewardId] : undefined;
        const multipleEntries = group.entries.length > 1;
        const enteredCents = item.status === "active"
          ? group.entries.reduce((total, entry) => total + entry.paidCents, 0)
          : item.paidCents;
        const purchaseOption = item.status === "completion" && group.entries.every(entry => entry.entryId);
        const activityCardHref = activityHref(item, "/account/entries", filter);
        const completedPurchase = filter === "completed" && purchasedReward && item.rewardId;
        const checkoutCardHref = completedPurchase && item.rewardId && checkout?.rewardIds.includes(item.rewardId)
          ? purchasedRewardHref(item.rewardId, item.slug, checkout.receipt) : undefined;
        const offerOrigin = purchaseOption && item.entryId && /^ent_[a-f0-9]{32}$/.test(item.entryId) && (filter === "all" || filter === "completion")
          ? `?activityEntry=${encodeURIComponent(item.entryId)}${filter === "completion" ? "&activityFilter=completion" : ""}` : "";
        const cardHref = purchaseOption ? `/account/purchase-options/${encodeURIComponent(item.slug)}${offerOrigin}`
          : completedPurchase ? checkoutCardHref ?? `${activityCardHref}&via=completed`
          : filter === "all" && purchasedReward && item.rewardId ? `${activityCardHref}&via=activity-purchase`
          : item.status === "prize" && !purchasedReward && item.rewardId && item.entryId && (filter === "prize" || filter === "completed" || filter === "all")
            ? `${activityCardHref}&via=${filter === "all" ? "activity-win" : filter === "completed" ? "completed-win" : "won"}` : activityCardHref;
        const featured = item.status === "prize" && index === 0;
        const offerMetrics = item.status === "active" ? metricsBySlug[item.slug] : undefined;
        const isRecent = recentEntry?.slug === item.slug && (!recentEntry.entryId || recentEntry.entryId === item.entryId);
        const offerStatus = offerMetrics ? availabilityStatus(offerMetrics.capacity, offerMetrics.sold) : undefined;
        const desktopColumn = Math.floor(index / 6) * 2 + (index % 2) + 1;
        const desktopRow = Math.floor((index % 6) / 2) + 1;
        const stackedColumn = Math.floor(index / 2) + 1;
        const stackedRow = index % 2 + 1;
        const placement = {
          "--desktop-column": desktopColumn,
          "--desktop-row": desktopRow,
          "--stacked-column": stackedColumn,
          "--stacked-row": stackedRow,
        } as CSSProperties;
        return <div key={group.key} className={styles.galleryItem} style={placement}>
          <Link href={cardHref.startsWith("/account/entries/") ? cardHref + "#entry-details-intro" : cardHref} data-history-return={item.status === "active" ? "focus" : undefined} data-activity-return-key={returnKey(item)} aria-label={item.status === "active" ? `See My ${group.entries.length} ${group.entries.length === 1 ? "Entry" : "Entries"} for ${item.title}` : purchaseOption ? `See My ${group.entries.length} Purchase ${group.entries.length === 1 ? "Option" : "Options"} for ${item.title}` : undefined} draggable={false} data-activity-slug={item.slug} data-activity-reward-id={item.rewardId ?? undefined} data-activity-entry-id={item.entryId ?? undefined} data-activity-entry-ids={group.entries.map(entry => entry.entryId).filter(Boolean).join(" ")} data-status={item.status} data-purchase-completed={purchasedReward ? "true" : undefined} data-featured={featured ? "true" : undefined} data-has-progress={offerMetrics !== undefined ? "true" : undefined} data-entry-group={multipleEntries ? "true" : undefined} className={styles.productCard}>
            <div className={styles.cardInner}>
              <p className={styles.retailer}>{item.retailer}</p>
              <h2 className={styles.productTitle}>{item.title}</h2>
              <span className={styles.status}><AccountIcon name={item.completionOptionStatus === "declined" ? "completion" : item.status} />{item.completionOptionStatus === "declined" ? "Declined" : purchasedReward ? "Purchase completed" : item.status === "active" && offerStatus?.remaining === 0 ? "Awaiting result" : labels[item.status]}</span>
              <div className={styles.productStage} data-activity-click>
                <Image src={item.image} alt="" fill draggable={false} sizes="(max-width: 639px) 44vw, (max-width: 1099px) 40vw, 310px" className={styles.productImage} />
                {viewedEntry === item.entryId || isRecent ? <span className={styles.newEntryLabel} aria-label={viewedEntry === item.entryId ? "This is the entry you were viewing" : "Your new entry"}><span className={styles.newEntryLong}>{viewedEntry === item.entryId ? "This is the entry you were viewing" : "Your new entry"}</span><span className={styles.newEntryShort}>{viewedEntry === item.entryId ? "Viewing" : "New"}</span></span> : null}
              </div>
              <div className={styles.cardFoot}>
                <div className={styles.noteStack}>{purchaseStamp ? <><RepeatPurchaseStamp {...purchaseStamp} /><span className={styles.srOnly}>Your purchased reward is ready.</span></> : purchaseOption ? <PurchaseOptionSummary options={group.entries} /> : <p className={styles.productNote}>{item.status === "completion" ? `${formatUsdFromCents(item.remainingCents)} remaining · ${formatUsdFromCents(item.paidCents)} applied`
                  : item.status === "active" ? <><span><strong>{formatUsdFromCents(enteredCents)}</strong> entered</span><span>{offerStatus ? (offerStatus.remaining === 0 ? "Pool full" : <><strong>{offerStatus.remaining.toLocaleString("en-US")}</strong> tickets left<span className={styles.forPrize}> for prize</span></>) : "Still in play"}</span></>
                  : item.status === "prize" ? (item.rewardKind === "digital" ? item.rewardStatus ? rewardStatusNote : "Your digital reward is ready." : "Your prize is ready to claim.") : purchasedReward ? rewardStatusNote : item.completionOptionStatus === "declined" ? "Revive before the original deadline." : "Your completed activity."}</p>}</div>
                <span className={styles.cardAction} data-activity-click>{item.status === "active"
                  ? <><span>See My</span><span className={styles.entryActionTicket} aria-hidden="true">{group.entries.length}</span><span className={styles.srOnly}>{group.entries.length}</span><span>{group.entries.length === 1 ? "Entry" : "Entries"}</span></>
                  : purchaseOption ? <><span>See My</span><span className={styles.optionActionCount} aria-hidden="true">{group.entries.length}</span><span>{group.entries.length === 1 ? "Purchase Option" : "Purchase Options"}</span><AccountIcon name="arrow" /></>
                  : <>{action(item)}<AccountIcon name="arrow" /></>}</span>
              </div>
            </div>
            {item.status !== "active" ? <span className={styles.cardChevron} data-activity-click aria-hidden="true" /> : null}
            {offerMetrics ? <span className={styles.offerProgress} role="progressbar" aria-label={`${item.title} offer filled`} aria-valuenow={offerMetrics.percentFilled} aria-valuemin={0} aria-valuemax={100} style={{ "--offer-progress": `${offerMetrics.percentFilled}%`, "--offer-progress-color": offerStatus?.color } as CSSProperties}><span>{offerMetrics.percentFilled}%</span></span> : null}
          </Link>
          {featured && groups.length > 1 ? <p className={styles.mobileRestLabel}>Everything else</p> : null}
        </div>;
      })}
    </div>
    <div className={styles.galleryControls}>
      <div className={styles.galleryActions}>
      <Link href="/" className={styles.continueShopping}>Continue shopping</Link>
      {canClearDemoEntries ? <ClearAllEntriesButton ownerId={ownerId} /> : null}
      {groups.length > 1 ? <div className={styles.carouselButtons}>
        <button type="button" onClick={() => { if (view.previous) move(-1); }} aria-disabled={!view.previous} aria-controls={galleryId} aria-label="Previous product" className={styles.arrowButton}><AccountIcon name="chevron" className={styles.previousIcon} /></button>
        <span className={styles.position} aria-live="polite" aria-atomic="true">{view.start === view.end ? view.start + 1 : `${view.start + 1}–${view.end + 1}`} / {groups.length}</span>
        <button type="button" onClick={() => { if (view.next) move(1); }} aria-disabled={!view.next} aria-controls={galleryId} aria-label="Next product" className={styles.arrowButton}><AccountIcon name="chevron" /></button>
      </div> : null}
      </div>
    </div>
  </div>;
}
