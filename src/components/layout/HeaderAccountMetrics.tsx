"use client";

import { AccountReadRetryButton } from "@/components/account/AccountReadRetryButton";
import { HeaderNotifications } from "@/components/notifications/HeaderNotifications";
import Link from "next/link";
import { authNavigationHref, signInReturnPath } from "@/lib/auth/entry-return";
import { currentProductEntryHref, readEntryIntent } from "@/lib/entries/return-intent";
import { openEntriesHref, walletHistoryHref, type AccountActivity } from "@/lib/account/activity";
import { EntryTicket } from "@/components/layout/EntryTicket";
import { rememberWalletSelection, useWalletFundingContext } from "@/lib/wallet/wallet-funding-context";

function CreditIcon() {
  // Approved preview: shorten the painted outer lines (including round caps) by 20%.
  // 13 - (13 + 2.6) * .2 = 9.88; the coin, middle line and SVG box stay fixed.
  return <svg aria-hidden="true" viewBox="0 0 54 36" className="h-6 w-9 sm:h-[30px] sm:w-[45px]" fill="none"><circle cx="18" cy="18" r="14.5" stroke="currentColor" strokeWidth="2.4" /><circle cx="18" cy="18" r="7.5" stroke="currentColor" strokeWidth="2.2" /><path d="m11.5 25 13-14M37 10h9.88M39 18h11M37 26h9.88" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /></svg>;
}

export function HeaderAccountMetrics({
  isSignedIn,
  accountUnavailable = false,
  liveBalance,
  activityState,
}: {
  isSignedIn: boolean;
  accountUnavailable?: boolean;
  liveBalance: string | null;
  activityState: AccountActivity;
}) {
  function authDestination(event: React.MouseEvent<HTMLAnchorElement>, path: "/login" | "/signup") {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const { pathname, search, hash } = window.location;
    const returnTo = currentProductEntryHref(pathname, search, readEntryIntent())
      ?? signInReturnPath(pathname + search + hash) ?? signInReturnPath(pathname + search);
    if (!returnTo) return;
    event.preventDefault();
    window.location.assign(authNavigationHref(path, returnTo));
  }
  const state = activityState;
  const walletFunding = useWalletFundingContext();

  if (accountUnavailable) return <div data-header-auth className="flex items-center gap-2">
    <AccountReadRetryButton label="Retry account connection" className="grid min-h-9 place-items-center rounded-full bg-cyan-300 px-3 text-xs font-black text-[#00132e] sm:px-4 sm:text-sm" />
  </div>;

  if (!isSignedIn) {
    return (
      <div data-header-auth className="flex items-center gap-2">
        <Link href="/login" onClick={event => authDestination(event, "/login")} className="grid min-h-9 place-items-center px-2 text-xs font-bold text-white sm:px-3 sm:text-sm">Sign in</Link>
        <Link href="/signup" onClick={event => authDestination(event, "/signup")} className="grid min-h-9 place-items-center rounded-full bg-cyan-300 px-3 text-xs font-black text-[#00132e] hover:bg-cyan-200 sm:px-4 sm:text-sm">Create account</Link>
      </div>
    );
  }

  const ticketCount = state.activeCount;
  const ticketLabel = ticketCount === null ? "Active entries unavailable" : `${ticketCount} active ${ticketCount === 1 ? "entry" : "entries"}`;
  const balance = liveBalance ?? "Unavailable";
  // Presentation only: keep the wallet amount and saved logo preference untouched.
  const largeBalance = Number(balance.replace(/[$,]/g, "")) >= 1000;

  return (
    <HeaderNotifications>
      <Link data-demo-journey-link href={openEntriesHref} title={ticketLabel} aria-label={ticketLabel} className="inline-flex min-h-11 min-w-11 items-center text-white hover:opacity-80 focus:outline-none focus-visible:shadow-[inset_0_-3px_0_#6feaff]">
        <EntryTicket count={ticketCount} />
      </Link>
      <Link data-demo-journey-link data-demo-initial-href={`${walletHistoryHref}#balance`} href={walletFunding?.href ?? `${walletHistoryHref}#balance`} onClick={(event) => {
        if (walletFunding) {
          rememberWalletSelection(walletFunding);
        } else if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && event.button === 0 && window.location.pathname === "/account/wallet") {
          const query = new URLSearchParams(window.location.search);
          if (query.get("view") === "history" && !query.has("transaction") && !query.has("reward") && !query.has("rewardId")) {
            event.preventDefault();
            window.location.hash = "balance";
          }
        }
      }} aria-label={`${balance} playable balance`} data-header-large-balance={largeBalance || undefined} className="inline-grid grid-cols-[max-content_max-content] items-center gap-1 text-white hover:opacity-80 sm:gap-2">
        <CreditIcon />
        <span className="text-sm font-bold tabular-nums sm:text-xl">{balance}</span>
      </Link>
    </HeaderNotifications>
  );
}
