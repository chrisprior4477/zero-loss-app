"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { checkoutRewardsHref, completedActivityHref, purchasedRewardHref } from "@/lib/account/activity";
import type { CheckoutCard } from "@/lib/account/checkout-cards";
import { formatUsdFromCents } from "@/lib/wallet/money";
import { CheckoutGiftCardList } from "./CheckoutGiftCardList";
import { AccountSettingsLandingScroll } from "./AccountSettingsLandingScroll";
import checkout from "./purchase-checkout.module.css";
import styles from "./checkout-gift-cards.module.css";

export function CompletedPurchaseReceipt({ title, totalCents, count, cards, slug, receipt, shoppingOrigin, notificationReturnHref, transactionReturnHref }: {
  title: string; totalCents: number; count: number; cards: CheckoutCard[]; slug: string; receipt: string; fallbackHref: string; shoppingOrigin?: string; notificationReturnHref?: string; transactionReturnHref?: string;
}) {
  const [showToast, setShowToast] = useState(true);
  const [showCards, setShowCards] = useState(false);
  const cardsHeading = useRef<HTMLHeadingElement>(null);
  const first = cards[0];
  const cardsHref = checkoutRewardsHref(slug, receipt, undefined, shoppingOrigin);
  const readyCount = cards.filter(({ item }) => item.rewardStatus === "ready").length;
  const allReady = readyCount === count;
  function revealCards() {
    setShowToast(false);
    setShowCards(true);
    cardsHeading.current?.focus();
  }
  return <div className={checkout.page} data-demo-checkout-receipt={receipt}><div className={checkout.shell}>
    <AccountSettingsLandingScroll target="purchase-complete" visitKey={receipt} settleAfterNavigation allScreens />
    {notificationReturnHref ? <Link href={notificationReturnHref} className={styles.secondary}>← Back to this notification</Link> : null}
    {transactionReturnHref && <Link href={transactionReturnHref} data-demo-journey-link className={styles.secondary}>← Back to this transaction</Link>}
    <h1 id="purchase-complete" className={styles.title}>Purchase receipt</h1>
    {showToast ? <aside className={styles.toast} aria-label="Purchase confirmation">
      <div role="status">
        <strong>{allReady ? count === 1 ? "Your gift card is ready" : `Your ${count} gift cards are ready` : "Purchase complete"}</strong>
        <p>{formatUsdFromCents(totalCents)} paid from your wallet</p>
      </div>
      <button type="button" data-demo-reveal-cards className={styles.dismiss} aria-label="Dismiss purchase confirmation" onClick={revealCards}>×</button>
      <div className={styles.actions}>
        {count > 1 ? <button type="button" className={checkout.primary} onClick={revealCards}>View {count} gift cards</button>
          : first ? <Link className={checkout.primary} href={purchasedRewardHref(first.id, slug, receipt, shoppingOrigin)} prefetch={false}>{allReady ? "Open gift card" : "View gift card status"}</Link>
            : null}
        <Link className={styles.secondary} href={cardsHref} prefetch={false}>Open My Gift Cards &amp; Rewards</Link>
      </div>
    </aside> : null}
    <section data-demo-cards={showCards || undefined} className={`${checkout.ticket} ${checkout.content}`} aria-labelledby="purchased-cards-heading">
      <h2 id="purchased-cards-heading" ref={cardsHeading} tabIndex={-1} className={styles.heading}>Cards from this checkout</h2>
      <p>{title} · {count} {count === 1 ? "gift card" : "gift cards"}</p>
      {showCards ? <CheckoutGiftCardList cards={cards} count={count} slug={slug} receipt={receipt} shoppingOrigin={shoppingOrigin} /> : null}
      {!cards.length ? <Link className={checkout.primary} href={cardsHref}>View completed purchases</Link> : null}
      <Link className={`${styles.secondary} ${styles.returnButton}`} href={completedActivityHref(first?.item.entryId, { slug, receipt, shoppingOrigin })}>← Back to My Activity</Link>
    </section>
  </div></div>;
}
