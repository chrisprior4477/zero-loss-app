import { AccountReadRetryButton } from "./AccountReadRetryButton";
import Link from "next/link";
import { activityFilters, declinedOfferHref, filterActivity, isPurchasedReward, openEntriesAnchorId, openEntriesHref, revivableDeclinedOfferCount, type AccountActivity, type ActivityFilter } from "@/lib/account/activity";
import { PendingPurchaseReceipts } from "./PendingPurchaseReceipts";
import { MyZeroLossGallery } from "./MyZeroLossGallery";
import { ActivitySelection } from "./ActivitySelection";
import { AccountIcon } from "./AccountIcon";
import { ClearAllEntriesButton } from "./ClearAllEntriesButton";
import { MyActivityLandingScroll } from "./MyActivityLandingScroll";
import { AccountSettingsLandingScroll } from "./AccountSettingsLandingScroll";
import { ActivityNotificationRead } from "@/components/notifications/ActivityNotificationRead";
import { buildAccountNotifications } from "@/lib/account/notifications";
import styles from "./my-activity.module.css";
import type { ActivityOfferMetrics } from "@/lib/account/activity-progress";
import type { EntryRequest } from "@/lib/entries/request";
import type { ActivityCheckout } from "@/lib/account/checkout-cards";
import type { PurchaseStamp } from "@/lib/account/repeat-purchase";

const galleryStatusOrder = { prize: 0, active: 1, completion: 2, completed: 3 } as const;
const activityHeadings: Record<ActivityFilter, string> = {
  all: "This is all of your activity",
  active: "The prizes you've entered",
  prize: "These are the prizes you won",
  completion: "These are your purchase options",
  completed: "Prizes won & completed purchases",
};
const emptyMessages: Record<ActivityFilter, { title: string; detail: string }> = {
  all: { title: "Unfortunately, you don't have any activity yet.", detail: "Your entries, rewards, and purchase options will appear here." },
  active: { title: "Unfortunately, you don't have any open entries yet.", detail: "Your entries will appear here once you enter a reward." },
  prize: { title: "Unfortunately, you haven't won anything yet.", detail: "We will notify you when you do." },
  completion: { title: "No open purchase options", detail: "We will notify you if one becomes available." },
  completed: { title: "Unfortunately, you don't have any completed activity yet.", detail: "Your completed rewards and purchases will appear here." },
};

function winnerFirst(items: AccountActivity["activity"]) {
  return [...items].sort((left, right) => galleryStatusOrder[left.status] - galleryStatusOrder[right.status]);
}

export function MyZeroLossActivity({ ownerId, state, purchaseStamps, filter, metricsBySlug = {}, pendingEntries: pendingEntriesResult = [], outcomeEmailPreference = null, completedPrize, selectedSlug, selectedEntryId, viewedEntryId, missingViewedEntry, viewedRewardId, selectionMessage, filterReset = false, checkout, returnToOptions = false, resumePurchase = false, skipFilterLanding = false, canClearDemoEntries = false }: { ownerId?: string; state: AccountActivity; purchaseStamps?: Record<string, PurchaseStamp>; filter: ActivityFilter; metricsBySlug?: Record<string, ActivityOfferMetrics>; pendingEntries?: EntryRequest[] | null; outcomeEmailPreference?: boolean | null; completedPrize?: string; selectedSlug?: string; selectedEntryId?: string; viewedEntryId?: string; missingViewedEntry?: boolean; viewedRewardId?: string; selectionMessage?: string; filterReset?: boolean; checkout?: ActivityCheckout; returnToOptions?: boolean; resumePurchase?: boolean; skipFilterLanding?: boolean; canClearDemoEntries?: boolean }) {
  const verifiedState = state.source === "unavailable" ? { ...state, activity: [] } : state;
  const allItems = filterActivity(verifiedState.activity, "all");
  const filtered = filterActivity(verifiedState.activity, filter);
  const items = winnerFirst(completedPrize ? filtered.filter(item => item.slug === completedPrize) : filtered);
  const pendingEntries = pendingEntriesResult ?? [];
  const pendingOnly = pendingEntries.length > 0 && allItems.length === 0 && (filter === "all" || filter === "active");
  const emptyPurchaseOptions = filter === "completion" && items.length === 0;
  const declinedCount = emptyPurchaseOptions ? revivableDeclinedOfferCount(verifiedState.activity) : 0;
  const openEntryCount = emptyPurchaseOptions ? filterActivity(verifiedState.activity, "active").length : 0;
  const hasWins = emptyPurchaseOptions && filterActivity(verifiedState.activity, "prize").length > 0;
  return <section data-activity-source={state.source}>
    <ActivityNotificationRead filter={filter} available={state.source !== "unavailable"} detailOpen={Boolean(selectedSlug || selectedEntryId || resumePurchase || viewedRewardId && !viewedEntryId)} viewedEntryId={viewedEntryId} visibleIds={buildAccountNotifications({ ...verifiedState, activity: items }, null, false).filter(notification => !viewedEntryId || notification.entryId === viewedEntryId).map(notification => notification.id)} />
    <MyActivityLandingScroll ownerId={ownerId} filter={filter} revealControls={items.length === 0 && !pendingOnly} enabled={!skipFilterLanding && !filterReset && !selectionMessage && !selectedSlug && !selectedEntryId && !viewedEntryId && !viewedRewardId && !returnToOptions && !resumePurchase} />
    {filterReset || selectionMessage ? <AccountSettingsLandingScroll target={openEntriesAnchorId} initialTarget={openEntriesAnchorId} focusTarget={selectionMessage ? "activity-selection-message" : openEntriesAnchorId} allScreens /> : null}
    <nav id={openEntriesAnchorId} tabIndex={-1} aria-label="Filter My Activity" className={styles.filters}>
      {activityFilters.map(([key, label]) => <Link key={key} data-demo-journey-link href={key === "active" ? openEntriesHref : key === "all" ? "/account/entries" : `/account/entries?filter=${key}`} scroll={key === "active"} aria-current={filter === key ? "page" : undefined} data-filter={key} className={styles.filter}><AccountIcon name={key} /><span>{label}</span><span className={styles.filterCount}>{state.source === "unavailable" || state.incomplete ? "—" : filterActivity(state.activity, key).length}</span></Link>)}
    </nav>
    {filterReset ? <p role="status" className="mb-4 text-sm text-amber-100">That saved activity filter is unavailable. Showing all activity.</p> : null}
    {selectionMessage ? <p id="activity-selection-message" tabIndex={-1} role="status" className="mb-4 text-sm text-amber-100">{selectionMessage}</p> : null}
    {missingViewedEntry ? <p role="status" className="mb-4 text-sm text-amber-100">This saved entry could not be highlighted. Your current activity is shown below.</p> : null}
    {state.incomplete ? <p className="mb-5 text-sm text-amber-100" role="status">Some activity could not be verified. Showing the records that loaded. <AccountReadRetryButton className="underline" label="Check again" /></p> : null}
    {completedPrize && <p className="mb-5 text-sm text-[#b5cce4]"><Link className="underline" href="/account/entries?filter=completed#my-activity-filters">See all completed activity</Link></p>}
    {pendingEntriesResult === null ? <p className="mb-5 text-sm text-amber-100" role="status">
      We couldn’t check pending entries. <AccountReadRetryButton className="underline" label="Check again" /> before submitting another entry.
    </p> : null}
    {pendingEntries.length > 0 && state.source !== "unavailable" ? <div className="mb-5 rounded-2xl border border-cyan-300/50 bg-[#062b4d] px-5 py-4 text-white" role="status">
      <p className="font-extrabold">{pendingEntries.length === 1 ? "Entry request awaiting confirmation" : `${pendingEntries.length} entry requests awaiting confirmation`}</p>
      <p className="mt-1 text-sm text-[#b5cce4]">Pending requests appear in your activity after confirmation.</p>
      <ul className="mt-3 space-y-2">{pendingEntries.map(request => <li key={request.requestId}>
        <Link href={`/items/${request.slug}#enter-entry`} className="inline-flex min-h-10 items-center rounded-lg bg-[#31e800] px-4 text-sm font-extrabold text-[#002719]">
          Review pending entry <span className="ml-1">· {request.title}</span>
        </Link>
      </li>)}</ul>
    </div> : null}
    {ownerId && filter === "completed" ? <PendingPurchaseReceipts ownerId={ownerId} purchases={items.filter(item => isPurchasedReward(item) && item.completionOptionId).map(item => ({ slug: item.slug, title: item.title, optionId: item.completionOptionId! }))} /> : null}
    {items.length > 0 ? <h2 className={styles.activityHeading}>{activityHeadings[filter]}</h2> : null}
    {items.length ? <MyZeroLossGallery ownerId={ownerId} key={`${ownerId ?? "guest"}:${filter}`} items={items} purchaseStamps={purchaseStamps} filter={filter} metricsBySlug={metricsBySlug} viewedEntryId={viewedEntryId} viewedRewardId={viewedRewardId} checkout={checkout} canClearDemoEntries={canClearDemoEntries} /> : <><div className={styles.empty}>
      <h2 className="text-xl font-bold text-white">{state.source === "unavailable" ? "Activity unavailable" : pendingOnly ? "Your entry is being confirmed" : state.incomplete ? "No verified activity in this view" : completedPrize ? "No completed results for this prize" : emptyMessages[filter].title}</h2>
      <p className="mt-2 max-w-xl text-sm leading-6 text-[#b5cce4]">{state.source === "unavailable" ? "We can’t verify your activity right now. No entries or outcomes have been assumed. Please try again shortly." : pendingOnly ? "Confirm your pending request above, or wait for the automatic result. Your activity will update when the entry is accepted." : state.incomplete ? "Check again to see whether more records are available." : declinedCount ? "You can revive a declined offer before its original deadline." : emptyMessages[filter].detail}</p>
      {declinedCount > 0 ? <div><Link href={declinedOfferHref(null, "completion")} className={styles.reviewDeclinedOffers}>
        Review {declinedCount} declined {declinedCount === 1 ? "offer" : "offers"} <span aria-hidden="true">→</span>
      </Link></div> : null}
      {openEntryCount > 0 ? <p className="mt-2 text-sm leading-6">{openEntryCount === 1 ? "You have 1 open entry awaiting results." : `You have ${openEntryCount} open entries awaiting results.`}</p> : null}
      {hasWins || openEntryCount > 0 ? <nav aria-label="Other available activity" className={styles.emptyShortcuts}>
        {hasWins ? <Link href={`/account/entries?filter=prize#${openEntriesAnchorId}`} data-filter="prize" className={styles.emptyShortcut}>You Won</Link> : null}
        {openEntryCount > 0 ? <Link href={openEntriesHref} data-filter="active" className={styles.emptyShortcut}>See Open Entries</Link> : null}
      </nav> : null}
      {!emptyPurchaseOptions && allItems.length > 0 ? <Link href="/account/entries" className="mt-5 inline-flex min-h-11 items-center rounded-xl bg-[#31e800] px-5 text-sm font-black text-[#002719]">See my other activity <span aria-hidden="true" className="ml-3">›</span></Link> : null}
    </div><div id="my-activity-empty-controls" className={styles.emptyControls}><Link href="/" className={styles.continueShopping}>Continue shopping</Link>{canClearDemoEntries && state.source !== "unavailable" ? <ClearAllEntriesButton ownerId={ownerId} /> : null}</div></>}
    <ActivitySelection state={verifiedState} selectedSlug={selectedSlug} selectedEntryId={selectedEntryId} destination="/account/entries" filter={filter} metricsBySlug={metricsBySlug} outcomeEmailPreference={outcomeEmailPreference} returnToOptions={returnToOptions} resumePurchase={resumePurchase} />
  </section>;
}
