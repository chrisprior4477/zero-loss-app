import Image from "next/image";
import Link from "next/link";
import type { LedgerEntryRow, WalletSnapshot } from "@/lib/wallet/snapshot";
import { formatUsdFromCents } from "@/lib/wallet/money";
import { readyWalletRewards, walletRewardHref, walletTransactionListHref, type AccountActivity } from "@/lib/account/activity";
import { accountRoutes } from "@/lib/account/navigation";
import { DemoFundingForm, DemoFundingRequests } from "./DemoFundingForm";
import type { DemoFundingRequest } from "@/lib/payments/demo-provider";
import { DEMO_CARD_FIXTURES, demoCardFixture, type DemoCard } from "@/lib/payments/demo-card";
import { AccountIcon } from "@/components/account/AccountIcon";
import { AccountReadRetryButton } from "@/components/account/AccountReadRetryButton";
import { StatusTicket } from "@/components/account/StatusTicket";
import stripStyles from "@/components/account/account-status-strip.module.css";
import { WalletLedger } from "./WalletLedger";
import { DeleteAllFundsButton } from "./DeleteAllFundsButton";
import { AccountSettingsLandingScroll } from "@/components/account/AccountSettingsLandingScroll";
import { WalletHistoryLandingScroll, WalletTransactionsLink } from "./WalletLandingScroll";
import { fundingLandingHistoryKeys } from "./WalletCardEditor";
import { WalletPaymentMethods } from "./WalletPaymentMethods";
import { PurchaseDepositRecovery } from "./PurchaseDepositRecovery";
import { WeeklyDeposits } from "./WeeklyDeposits";
import styles from "./wallet-overview.module.css";
import type { SelectedTransaction } from "@/lib/wallet/selected-transaction";
import type { DemoWalletHistoryVisibility } from "@/lib/wallet/demo-history";
import type { FundingContinuation } from "@/lib/wallet/funding-navigation";
import { depositRequestKeyPattern } from "@/lib/payments/provider";

export function WalletOverview({ personalDemo = false, wallet, ledgerEntries, demoHistoryVisibility, activity, selectedTransaction, fundingEnabled = false, requestKey = "", recoveryKey, depositRow, depositAction, weeklyDeposit, depositWeek, receiptShoppingHref, fromDeposits, depositList, requests = null, savedCard = null, savedCards, cardUnavailable = false, returnToProduct, returnUnavailable = false, displayName, initialSection, timeZone, restoreLedgerView, transactionRetryHref, hiddenProducts, notificationReturnHref, ordersReturnHref, ordersFilter, transactionSearch, landOnBalance = false, unavailablePanel = false }:   {
  personalDemo?: boolean;
  timeZone?: string;
  restoreLedgerView?: boolean;
  hiddenProducts?: ReadonlySet<string>;
  displayName?: string;
  initialSection?: "methods" | "card";
  wallet: WalletSnapshot | null;
  ledgerEntries?: LedgerEntryRow[] | null;
  demoHistoryVisibility?: DemoWalletHistoryVisibility | null;
  activity?: AccountActivity;
  selectedTransaction?: SelectedTransaction;
  transactionRetryHref?: string;
  fundingEnabled?: boolean;
  requestKey?: string;
  recoveryKey?: string;
  depositRow?: string; depositAction?: "receipt";
  weeklyDeposit?: string;
  depositWeek?: string;
  receiptShoppingHref?: string;
  transactionSearch?: string;
  notificationReturnHref?: string;
  ordersReturnHref?: string;
  ordersFilter?: import("@/lib/account/fulfillment").FulfillmentFilter;
  landOnBalance?: boolean;
  unavailablePanel?: boolean;
  fromDeposits?: boolean;
  depositList?: boolean | "receipt";
  requests?: DemoFundingRequest[] | null;
  savedCard?: DemoCard | null;
  savedCards?: DemoCard[];
  cardUnavailable?: boolean;
  returnToProduct?: FundingContinuation;
  returnUnavailable?: boolean | "entry" | "purchase";
}) {
  const demo = wallet?.scope === "demo";
  const balance = wallet ? (wallet.balanceCents === 0 ? "$0.00" : formatUsdFromCents(wallet.balanceCents)) : "Unavailable";
  const pendingCents = requests?.filter(request => request.reconciliation === "credit_pending").reduce((sum, request) => sum + request.amount, 0);
  const recentCount = wallet ? Math.max(0, wallet.transactionCount - (demoHistoryVisibility?.ledgerEntryIds.length ?? 0)) : undefined;
  const canFund = Boolean(fundingEnabled && demo && wallet?.fundingAvailable);
  const sharedPrizeReturn = returnToProduct?.href.startsWith("/items/") || undefined;
  const allCardsSaved = Boolean(savedCards && DEMO_CARD_FIXTURES.every(fixture => savedCards.some(card => card.token === fixture.token)));
  const postedReceipt = recoveryKey && requests?.find(request => request.idempotencyKey === recoveryKey)?.reconciliation === "reconciled";
  const leaveRecord = !returnToProduct && (selectedTransaction?.requested || postedReceipt);
  const methodsHref = leaveRecord ? "/account/wallet?view=history&panel=methods#payment-methods" : "#payment-methods";
  const addFundsHref = postedReceipt
    ? "/account/wallet?view=history&panel=funding#add-funds" : "#add-funds";
  const canResetHistory = canFund && demoHistoryVisibility != null;
  const depositsByLedgerId = new Map<string, { requestKey: string; amount: number; cardLabel?: string; requestId?: string; receiptDate?: string }>();
  const resetDeposits = new Set(demoHistoryVisibility?.fullReset ? demoHistoryVisibility.fundingSessionIds : []);
  if (demo) for (const request of requests ?? []) {
    if (request.ledgerId && request.reconciliation === "reconciled" && depositRequestKeyPattern.test(request.idempotencyKey) && !resetDeposits.has(request.id)) {
      const card = demoCardFixture(request.sampleCard);
      depositsByLedgerId.set(request.ledgerId, { requestKey: request.idempotencyKey, amount: request.amount, requestId: request.id, receiptDate: request.postedAt ?? request.created_at, cardLabel: card ? `${card.issuer} ending ${card.lastFour}` : undefined });
    }
  }
  const requestedEntry = selectedTransaction?.entry;
  const selected = requestedEntry && !(demoHistoryVisibility?.fullReset && demoHistoryVisibility.ledgerEntryIds.includes(requestedEntry.id)) ? requestedEntry : null;
  const landingId = selected ? `transaction-${selected.id}` : selectedTransaction?.requested ? "unavailable-transaction" : "transactions";
  const ready = activity && activity.source !== "unavailable" && !activity.incomplete ? readyWalletRewards(activity) : null;
  const optionCount = activity && activity.source !== "unavailable" && !activity.incomplete ? activity.activity.filter(item => item.status === "completion").length : null;
  const rewardHref = ready?.length === 1 ? walletRewardHref(ready[0]) : ready?.length ? "/account/wallet?rewards=ready#ready-rewards" : accountRoutes.rewards;

  return <div className={styles.page}>
    <AccountSettingsLandingScroll target="balance" initialTarget={landOnBalance ? "balance" : undefined} focusTarget="balance" settleAfterNavigation allScreens restrictToTargetHash />
    {!recoveryKey && <AccountSettingsLandingScroll target="add-funds" focusTarget="funding-heading" settleAfterNavigation allScreens={!canFund || !returnToProduct} restrictToTargetHash skipForHistoryKey={fundingLandingHistoryKeys} />}
    <WalletHistoryLandingScroll key={recoveryKey ?? "wallet-history"} walletId={wallet?.walletAccountId ?? undefined} selectedId={selected?.id} selectedRequested={selectedTransaction?.requested} target={landingId} fromOrders={Boolean(ordersReturnHref)} enabled={!landOnBalance && !recoveryKey && !initialSection && !selectedTransaction?.requested && !returnToProduct && !returnUnavailable} />
    <div className={styles.shell}>
      <nav aria-label="Account wallet overview" className={stripStyles.row}>
        <StatusTicket size="top" variant="wallet" label="Playable Wallet" value={balance} action="Add funds" href="#balance" actionHref={canFund ? addFundsHref : undefined} actionDisabled={!canFund} />
        <StatusTicket size="top" variant="reward" label="Prize Ready" value={ready === null ? "Unavailable" : String(ready.length)} action={ready?.length === 1 ? "View reward" : "View rewards"} href={rewardHref} />
        <StatusTicket size="top" variant="option" label="Purchase Options" value={optionCount === null ? "Unavailable" : String(optionCount)} action="Continue with Purchase" href={accountRoutes.purchaseOptions} />
      </nav>

      <header className={styles.hero}>
        <div><h1>Playable Wallet</h1><p>Your balance and every move, all in one place.</p></div>
        <nav aria-label="Wallet sections" className={styles.walletSections}>
          <Link data-demo-journey-link href="/account/wallet">Gift Cards &amp; Rewards</Link>
          <Link data-demo-journey-link href="#balance" aria-current="page">Funds &amp; history</Link>
        </nav>
      </header>

      {recoveryKey && <PurchaseDepositRecovery shoppingHref={receiptShoppingHref} notificationReturnHref={notificationReturnHref} ordersFilter={ordersFilter} depositWeek={depositWeek} key={recoveryKey} requestKey={recoveryKey} requests={requests} wallet={wallet} continueTo={returnToProduct} fundingEnabled={canFund} timeZone={timeZone} fromDeposits={fromDeposits} restoreLedgerView={restoreLedgerView} />}

      <section className={styles.summaryGrid} aria-label="Wallet summary">
        <article id="balance" data-demo-wallet-record={!returnToProduct && (selected?.id || (postedReceipt && recoveryKey)) || undefined} tabIndex={-1} className={`${styles.ticketPanel} ${styles.balanceCard}`} aria-label="Current balance" aria-describedby={unavailablePanel ? "unavailable-wallet-panel" : undefined}>
          <div className={styles.balanceArt}><Image src="/account/drawer/wallet-transactions-324x180.png" alt="Zero Loss leather wallet" width={324} height={180} priority sizes="324px" /></div>
          <div className={styles.balanceCopy}>
            <h2>Current balance</h2>
            {unavailablePanel ? <p id="unavailable-wallet-panel" role="status" className={styles.balanceNote}>That saved Wallet section is unavailable. Use the links below to open the current sections.</p> : null}
            <div className={styles.balanceAmountRow}>
              <p data-testid="wallet-balance" className={styles.balance}>{balance}</p>
              {canFund ? <DeleteAllFundsButton value={balance} walletId={wallet?.walletAccountId ?? undefined} /> : null}
            </div>
            <p className={styles.balanceNote}>{wallet ? "Ready to use for entries." : "Balance could not be verified."}</p>
            <div className={styles.balanceActions}>
              {canFund ? <Link href={addFundsHref} className={styles.primaryAction}>Add funds<AccountIcon name="arrow" /></Link> : null}
              {returnToProduct?.entryQuantity ? <Link data-demo-journey-link={sharedPrizeReturn} href={returnToProduct.href} className={styles.entryReturn}>
                Back to {returnToProduct.entryQuantity} selected {returnToProduct.entryQuantity === 1 ? "entry" : "entries"}
              </Link> : null}
              <div className={styles.fundingActions}>
                {canFund ? <Link href={allCardsSaved ? "#payment-methods" : "#wallet-add-card"} className={styles.cardAction}><AccountIcon name="wallet" />{allCardsSaved ? "Choose saved card" : "Add Card"}</Link> : <button disabled type="button" className={styles.cardAction}><AccountIcon name="wallet" />Add Card</button>}
                {demo && !cardUnavailable ? <Link data-demo-journey-link href={methodsHref} className={styles.cardAction}><AccountIcon name="layers" />View payment methods</Link> : <button disabled type="button" className={styles.cardAction}><AccountIcon name="layers" />View payment methods</button>}
              </div>
              <WalletTransactionsLink className={styles.transactionsLink} href={leaveRecord ? walletTransactionListHref(ordersFilter) : undefined} />
            </div>
          </div>
        </article>
        <article className={`${styles.ticketPanel} ${styles.walletSummary}`} aria-labelledby="wallet-summary-heading">
          <h2 id="wallet-summary-heading">Wallet summary</h2>
          <div className={styles.summaryRow}><span className={styles.statIcon} data-tone="available"><AccountIcon name="wallet" /></span><span><small>Available</small><strong>{balance}</strong></span></div>
          <div className={styles.summaryRow}><span className={styles.statIcon} data-tone="pending"><AccountIcon name="active" /></span><span><small>Pending</small><strong>{pendingCents === undefined ? "—" : formatUsdFromCents(pendingCents)}</strong></span></div>
          <div className={styles.summaryRow}><span className={styles.statIcon} data-tone="activity"><AccountIcon name="all" /></span><span><small>Recent activity</small><strong>{recentCount ?? "—"}</strong></span></div>
        </article>
      </section>

      <section id="transactions" className={styles.transactions} aria-labelledby="transactions-heading">
        <div className={styles.sectionHeading}><div><h2 id="transactions-heading" tabIndex={-1}>Transaction history</h2><p>Posted activity from this account’s ledger.</p></div>{ordersReturnHref ? <Link className="font-bold text-[#126bbb] hover:underline" href={ordersReturnHref}>← Back to Orders &amp; Fulfillment</Link> : null}</div>
        {demo && demoHistoryVisibility === null ? <p role="alert" className={styles.alert}>Demo history controls are unavailable right now. Refresh to try again; your financial records are still safe.</p> : null}
        {selectedTransaction?.requested && !selected ? <div className={styles.alert}><p id="unavailable-transaction" tabIndex={-1} role="status">{selectedTransaction.failed ? "We couldn’t check this transaction right now. Try again or review the available history below." : "That transaction could not be opened for this account. Your available history is shown below."}</p>{selectedTransaction.failed && transactionRetryHref ? <a href={transactionRetryHref}>Check this transaction again</a> : null}{notificationReturnHref ? <Link href={notificationReturnHref}>← Back to this update</Link> : null}</div> : null}
        {selected && !(ledgerEntries ?? wallet?.entries)?.some(entry => entry.id === selected.id) ? <section aria-label="Selected older transaction" className={styles.olderTransaction}><h3>Selected transaction · older than your recent history</h3><WalletLedger shoppingHref={receiptShoppingHref} depositWeek={depositWeek} ordersFilter={ordersFilter} notificationReturnHref={notificationReturnHref} depositList={depositList} weeklyDeposit={weeklyDeposit} timeZone={timeZone} compact entries={[selected]} activity={activity?.activity} selectedId={selected.id} depositsByLedgerId={depositsByLedgerId} hiddenProducts={hiddenProducts} /></section> : null}
        {!wallet ? <div role="alert" className={styles.alert}>We couldn’t load your wallet. Balance and transaction history are unavailable. <AccountReadRetryButton label="Retry wallet history" className="font-bold underline" /></div> : <WalletLedger shoppingHref={receiptShoppingHref} depositWeek={depositWeek} ordersFilter={ordersFilter} notificationReturnHref={notificationReturnHref} depositList={depositList} weeklyDeposit={weeklyDeposit} key={selected?.id ?? (ordersFilter === "payment" ? "payment-history" : "history")} initialSearch={transactionSearch} walletId={wallet.walletAccountId ?? undefined} timeZone={timeZone} entries={ledgerEntries ?? wallet.entries} activity={activity?.source === "unavailable" ? [] : activity?.activity} totalCount={wallet.transactionCount} selectedId={selected?.id} hiddenIds={demoHistoryVisibility?.ledgerEntryIds} hideArchived={demoHistoryVisibility?.fullReset} canResetDemoHistory={canResetHistory} depositsByLedgerId={depositsByLedgerId} hiddenProducts={hiddenProducts} />}
        {wallet && !ledgerEntries && wallet.transactionCount > wallet.entries.length ? <p className={styles.finePrint}>Only the latest {wallet.entries.length} transactions could be loaded. Refresh to try the full history again. Balance includes all posted transactions.</p> : null}
      </section>

      <WalletPaymentMethods shoppingHref={returnToProduct?.shoppingHref} checkoutReturn={initialSection ? returnToProduct : undefined} walletId={wallet?.walletAccountId ?? undefined} initialSection={initialSection} savedCards={savedCards ?? (savedCard ? [savedCard] : undefined)} displayName={displayName} enabled={canFund} unavailable={cardUnavailable} />

      <section id="add-funds" className={`${styles.ticketPanel} ${styles.funding} ${demo ? styles.fundingDashboard : ""}`} aria-labelledby="funding-heading">
        <div className={styles.fundingBody}>
        <div className={styles.sectionHeading}><div><h2 id="funding-heading" tabIndex={-1}>Add funds</h2><p>{personalDemo && canFund && !cardUnavailable ? "Use a sample card. No real money is charged." : canFund ? "Choose an amount and confirm your preview deposit." : "Add playable balance when funding is available for your account."}</p></div>{!demo && <span className={styles.fundingBadge}>Funding</span>}</div>
        {returnToProduct && !recoveryKey ? <div className={styles.fundingReturn}><p>{returnToProduct.invalidQuantity
          ? "This link has an invalid entry quantity. Return to the prize or saved entry to choose a quantity before funding it."
          : returnToProduct.selectionUnavailable
          ? `Entry availability for ${returnToProduct.title} changed. Check the prize again before funding those entries.`
          : returnToProduct.label === "Open gift card"
            ? returnToProduct.rewardSource === "winner" ? `You won ${returnToProduct.title}. Check your reward status.` : `Your purchase of ${returnToProduct.title} is complete. Check your gift card status.`
            : returnToProduct.label === "Back to purchase option" && canFund
              ? `Add funds to complete your purchase of ${returnToProduct.title}. After your deposit, you’ll return to confirm the purchase.`
              : returnToProduct.title}</p><Link data-demo-journey-link={sharedPrizeReturn} href={returnToProduct.href}>{returnToProduct.label ?? "Back to this prize"} <span aria-hidden="true">→</span></Link></div> : null}
        {returnUnavailable === "entry" ? <p role="status" className={styles.fundingReturn}>We couldn’t find that saved entry in your account. <Link href="/account/entries?filter=active#my-activity-filters">View your open entries →</Link></p>
          : returnUnavailable ? <p role="status" className={styles.fundingReturn}>We couldn’t find that purchase option in your account. <Link href="/account/entries?filter=completion">View your purchase options →</Link></p> : null}
        {recoveryKey ? <p className={styles.fundingReturn}>Check the selected deposit before adding more funds. <a href="#purchase-deposit">Check this deposit →</a></p> : canFund ? <DemoFundingForm key={returnToProduct?.href ?? "wallet-funding"} displayName={displayName} timeZone={timeZone} balanceLabel={balance} requestKey={requestKey} walletId={wallet!.walletAccountId!} savedCard={savedCard} savedCards={savedCards} cardUnavailable={cardUnavailable} requests={requests} continueTo={returnToProduct} /> : <div className={styles.unavailable}><div><h3>Add funds is unavailable</h3><p>This account cannot start a deposit right now. Your balance and payment history remain available above.</p></div><button type="button" aria-label="Add funds unavailable" disabled>Add funds</button></div>}
        </div>
        {demo && <WeeklyDeposits shoppingHref={receiptShoppingHref} key={(weeklyDeposit ?? "weeks") + (depositWeek ?? "")} sharedWeek={depositWeek} personalDemo={personalDemo} restoreReceipt={selected ? undefined : weeklyDeposit} requests={demoHistoryVisibility === null ? null : requests} hiddenIds={demoHistoryVisibility?.fundingSessionIds} hideArchived={demoHistoryVisibility?.fullReset} asOf={new Date().toISOString()} timeZone={timeZone} />}
        {demo ? <DemoFundingRequests shoppingHref={receiptShoppingHref ?? returnToProduct?.shoppingHref} sharedWeek={depositWeek} walletId={wallet?.walletAccountId ?? undefined} requests={requests} timeZone={timeZone} focusRequest={depositRow} focusAction={depositAction} hiddenIds={demoHistoryVisibility?.fundingSessionIds} hideArchived={demoHistoryVisibility?.fullReset} canResetDemoHistory={canResetHistory} /> : null}
      </section>
    </div>
  </div>;
}
