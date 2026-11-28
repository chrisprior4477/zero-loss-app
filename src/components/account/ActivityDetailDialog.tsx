"use client";

import { ContinueShoppingLink } from "@/components/product/ContinueShoppingLink";
import { VisibleOutcomeRead } from "@/components/notifications/VisibleOutcomeRead";

import popupStyles from "@/components/layout/responsive-popup.module.css";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useId, useRef } from "react";
import { useRouter } from "next/navigation";
import { activityPresentation, type ActivityDestination, type ActivityFilter, type ActivityItem } from "@/lib/account/activity";
import { formatUsdFromCents } from "@/lib/wallet/money";
import { AccountIcon } from "./AccountIcon";
import styles from "./showroom.module.css";
import { PurchaseOptionControls } from "./PurchaseOptionControls";
import type { ActivityOfferMetrics } from "@/lib/account/activity-progress";
import { EntryOutcomeEmailPreference } from "./EntryOutcomeEmailPreference";
import { availabilityStatus } from "@/lib/catalog/availability";
import { useAccountTimeZone } from "./TimeZoneProvider";
import { formatOfferDeadline } from "@/lib/account/timezone";

export function ActivityDetailDialog({ item, destination, filter = "all", offerMetrics, outcomeEmailPreference = null, returnToOptions = false, resumePurchase = false, expiredWalletReturn }: {
  item: ActivityItem;
  destination: ActivityDestination;
  filter?: ActivityFilter;
  offerMetrics?: ActivityOfferMetrics;
  outcomeEmailPreference?: boolean | null;
  returnToOptions?: boolean;
  resumePurchase?: boolean;
  expiredWalletReturn?: string;
}) {
  const timeZone = useAccountTimeZone();
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const purchaseSummaryRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const presentation = activityPresentation(item);
  const offerStatus = offerMetrics ? availabilityStatus(offerMetrics.capacity, offerMetrics.sold) : undefined;
  // The return destination is a fixed application route, never user-provided URL text.
  const returnHref = expiredWalletReturn ?? (returnToOptions ? `/account/purchase-options/${encodeURIComponent(item.slug)}?option=${encodeURIComponent(item.entryId ?? "")}#purchase-option-rail` : destination === "/account/entries" && filter !== "all" ? `${destination}?filter=${filter}` : destination);
  const close = () => router.replace(returnHref, { scroll: returnToOptions || Boolean(expiredWalletReturn) });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    // Native modal supplies the top layer, background inertness and focus trap.
    dialog.showModal();
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    // On a narrow phone, lead with the price and next action, not the tall image.
    const frame = !resumePurchase && item.status === "completion" && window.matchMedia?.("(max-width: 639px)")?.matches
      ? window.requestAnimationFrame(() => purchaseSummaryRef.current?.scrollIntoView?.({ block: "start", behavior: "auto" })) : null;
    return () => {
      if (frame !== null) window.cancelAnimationFrame(frame);
      dialog.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected && previousFocus !== document.body) previousFocus.focus();
      else Array.from(document.querySelectorAll<HTMLAnchorElement>("a[data-activity-slug]")).find(link => item.entryId ? link.dataset.activityEntryId === item.entryId : link.dataset.activitySlug === item.slug)?.focus();
    };
  }, [item.entryId, item.slug, item.status, resumePurchase]);

  const disabledAction = item.status === "completion" ? "Continue with option" : item.status === "active" ? "Entry participation" : presentation.action;
  const introduction = item.status === "completion"
    ? "Review the exact-product option created by this outcome. You decide whether to take the next step."
    : item.status === "prize"
      ? "Your winning outcome is ready. Follow its fulfillment path whenever you are ready."
      : item.status === "active"
        ? offerStatus?.remaining === 0
          ? "The pool is full. Your entry remains in play while the result is being prepared."
          : "Your entry is still in play. Watch this offer fill and check back for the result."
        : "This activity is complete. Its outcome remains here as part of your Zero Loss history.";
  return <dialog ref={dialogRef} aria-labelledby={titleId} onCancel={event => { event.preventDefault(); close(); }}
    onKeyDown={event => {
      if (event.key !== "Tab") return;
      const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]'));
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }}
    onClick={event => {
      if (event.target !== event.currentTarget) return;
      const box = event.currentTarget.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) close();
    }}
    className={`${styles.detailDialog} ${popupStyles.dialog}`} data-status={item.status}>
    {item.status === "completion" && item.completionOptionStatus === "available" && item.completionOptionId && <VisibleOutcomeRead id={"completion-" + item.completionOptionId} heading={titleId} />}
    {item.status === "prize" && (item.rewardStatus === "ready" || !item.rewardId) && (item.rewardId || item.entryId) &&
      <VisibleOutcomeRead id={"reward-" + (item.rewardId ?? item.entryId)} heading={titleId} />}
    <header className={styles.detailHeader}>
      <div><p className={styles.detailEyebrow}>MY ACTIVITY</p><p className={styles.detailHeaderLabel}>{item.status === "completion" ? "Purchase option" : item.status === "prize" ? "Winning outcome" : item.status === "active" ? "Entry details" : "Activity history"}</p></div>
      <button ref={closeRef} type="button" onClick={close} aria-label="Close activity details" className={styles.detailClose}>×</button>
    </header>
    <div role="region" aria-label="Product details" tabIndex={0} className={styles.detailBody}>
      {item.completionOptionStatus === "expired" ? <section className={styles.detailPanel}><p className={styles.panelEyebrow}>PURCHASE OPTION</p><h3 id={titleId}>{item.title}</h3><p className={styles.detailCopy}>{item.retailer}{item.entryId ? ` · Ticket #${item.entryId.slice(-8)}` : ""}</p><p className={styles.detailCopy}>This offer has expired. You can still view this entry in My Activity.</p></section> : item.status === "completion" ? <div className={styles.purchaseDetail}>
        <header className={styles.purchaseHeading}><h2>What you spent still counts.</h2><p>Apply your entry toward the product you chose.</p></header>
        <div className={styles.purchaseLayout}>
          <section className={styles.purchaseTicket} aria-label="Purchase option details">
            <div className={styles.purchaseProductImage}><Image src={item.image} alt={item.title} fill draggable={false} sizes="(max-width: 700px) 82vw, 330px" /></div>
            <div ref={purchaseSummaryRef} className={styles.purchaseSummary}>
              <p className={styles.purchaseBadge}><AccountIcon name="completion" />Purchase option</p>
              <h3 id={titleId}>{item.title}</h3>
              <p className={styles.purchaseRetailer}>{item.retailer}</p>
              <dl className={styles.purchaseMath}>
                {[["Product value", formatUsdFromCents(item.priceCents)], ["Your entry applied", `−${formatUsdFromCents(item.paidCents)}`], ["Remaining balance", formatUsdFromCents(item.remainingCents)]].map(([label, value], index) => <div key={label}><dt>{label}</dt><dd data-emphasis={index === 2}>{value}</dd></div>)}
              </dl>
              <p className={styles.purchaseNotice}>Pay the remaining amount to receive a retailer gift card for the advertised value. You decide whether to continue.</p>
              {item.completionOptionId ? <PurchaseOptionControls key={item.completionOptionId} item={{ ...item, completionOptionId: item.completionOptionId }} resumePurchase={resumePurchase} /> : <div className={styles.detailFooter}><button disabled type="button">Continue with option — not enabled</button><p role="status" className={styles.purchaseUnavailable}>This option is not available to complete yet.</p></div>}
              <p className={styles.purchaseNotice}>This credit applies only to this product and cannot be stacked or transferred.</p>
              {item.completionExpiresAt ? <p className={styles.purchaseNotice}><strong>Available until:</strong> <time dateTime={item.completionExpiresAt}>{formatOfferDeadline(item.completionExpiresAt, timeZone)}</time></p> : null}
            </div>
          </section>
          <aside className={styles.purchaseSteps} aria-labelledby="purchase-steps-title">
            <h3 id="purchase-steps-title">You already put <span>{formatUsdFromCents(item.paidCents)}</span> toward it.</h3>
            <p>Finish only if you still want the option.</p>
            <ol>
              <li><span>1</span><div><strong>Entry applied</strong><p>Your {formatUsdFromCents(item.paidCents)} entry has been applied to this product.</p></div></li>
              <li><span>2</span><div><strong>Review balance</strong><p>See what remains before you confirm the optional purchase.</p></div></li>
              <li><span>3</span><div><strong>Choose your next step</strong><p>Complete the gift-card purchase or decline this option.</p></div></li>
            </ol>
            <p className={styles.purchaseFinePrint}>The featured item is not guaranteed. Retailer inventory, variants, and costs above the gift-card value remain your responsibility.</p>
          </aside>
        </div>
      </div> : <>
      <section className={styles.detailHero}>
        <div className={styles.detailStage}><Image src={item.image} alt={item.title} fill draggable={false} sizes="(max-width: 700px) 88vw, 420px" className={styles.detailImage} /></div>
        <div className={styles.detailSummary}>
          <p className={styles.detailRetailer}>{item.retailer}</p>
          <h2 id={titleId} className={styles.detailTitle}>{item.title}</h2>
          <p className={styles.detailStatus}><AccountIcon name={item.status} />{offerStatus?.remaining === 0 ? "Awaiting result" : presentation.label}</p>
          <p className={styles.detailIntroduction}>{introduction}</p>
        </div>
      </section>

      {item.status === "prize" ? <>
        <section className={styles.detailPanel}>
          <p className={styles.panelEyebrow}>REWARD READY</p>
          <div className={styles.rewardValue}><span>{item.rewardKind === "digital" ? "Digital reward" : "Physical prize"}</span><strong>{formatUsdFromCents(item.priceCents)}</strong><small>{item.retailer}</small></div>
          <p className={styles.detailCopy}>Your retailer gift card is ready in Gift Cards &amp; Rewards. Use it toward the featured item or another eligible purchase from that retailer.</p>
        </section>
      </> : item.status === "active" ? <>
        <section className={styles.detailPanel}>
          <p className={styles.panelEyebrow}>IN PLAY</p>
          <h3>{offerStatus?.remaining === 0 ? "Pool full — awaiting result" : "Your entry is still open"}</h3>
          {offerMetrics ? <div className={styles.offerMetrics}>
            <div className={styles.offerMetricsHeading}><strong>{offerMetrics.percentFilled}% full</strong><span>{offerStatus?.remaining === 0 ? "Pool full" : `${offerMetrics.remaining.toLocaleString("en-US")} tickets left`}</span></div>
            <div role="progressbar" aria-label={`${item.title} offer filled`} aria-valuenow={offerMetrics.percentFilled} aria-valuemin={0} aria-valuemax={100} className={styles.offerMetricsTrack}><span style={{ width: `${offerMetrics.percentFilled}%`, backgroundColor: offerStatus?.color }} /></div>
            <p>{offerMetrics.sold.toLocaleString("en-US")} of {offerMetrics.capacity.toLocaleString("en-US")} entries filled</p>
          </div> : <p className={styles.detailCopy}>Current ticket availability could not be verified. Check the product page for the latest count.</p>}
          <p className={styles.detailCopy}>After this offer closes and an outcome is posted, your result—win or no win—will appear here and in <Link href="/account/notifications">Notifications</Link>. If you do not win, you can decide whether to complete the gift-card purchase. Its deadline and remaining balance will be shown then; completing it is optional.</p>
          <dl className={styles.entryFacts}><div><dt>Entry amount</dt><dd>{formatUsdFromCents(item.paidCents)}</dd></div><div><dt>Current status</dt><dd>{offerStatus?.remaining === 0 ? "Awaiting result" : "Still open"}</dd></div></dl>
        </section>
        <EntryOutcomeEmailPreference initialEnabled={outcomeEmailPreference} />
      </> : <section className={styles.detailPanel}><p className={styles.panelEyebrow}>COMPLETED</p><h3>Activity complete</h3><p className={styles.detailCopy}>Completed activity details. No additional fulfillment action is enabled in this checkpoint.</p></section>}

      <div className={styles.detailFooter}><button disabled type="button">{disabledAction} — not enabled</button><p>This action is not available yet.</p></div>
      </>}
      <nav aria-label="Activity detail exits" className={styles.detailExits}>
        <ContinueShoppingLink slug={item.slug} />
        <Link href={returnHref}>{returnToOptions ? "Return to Purchase Options" : expiredWalletReturn?.includes("view=history") ? "Back to this transaction" : expiredWalletReturn ? "Back to expired rewards" : "Return to My Activity"}</Link>
      </nav>
    </div>
  </dialog>;
}
