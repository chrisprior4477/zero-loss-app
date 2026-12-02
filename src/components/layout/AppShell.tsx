import { AccountHistoryReturn } from "@/components/account/AccountHistoryReturn";
import { getNotificationSnapshot } from "@/lib/account/notification-snapshot";
import { NotificationProvider } from "@/components/notifications/NotificationProvider";
import { ReturnToUpdates } from "@/components/notifications/HeaderNotifications";
import type { ReactNode } from "react";
import { Suspense } from "react";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { InstallAppPrompt } from "@/components/layout/InstallAppPrompt";
import { SiteBreadcrumbs } from "@/components/layout/SiteBreadcrumbs";
import { PendingEntryNotice } from "@/components/product/PendingEntryNotice";
import { FavoritesProvider } from "@/components/favorites/FavoritesProvider";
import { accountSession } from "@/lib/account/session";
import { getAccountContext } from "@/lib/account/context";
import { getFavoriteSnapshot } from "@/lib/favorites/reader";
import { MenuLayoutProvider } from "./MenuLayoutProvider";
import { MenuLayoutTrialBar } from "./MenuLayoutTrialBar";
import { MobileLogoSizeProvider } from "./MobileLogoSizeProvider";
import { MobileLogoSizeTrialBar } from "./MobileLogoSizeTrialBar";
import { isPreviewDataEnvironment } from "@/lib/preview/environment";
import { demoEnabled } from "@/lib/personal-demo/server";
import { PersonalDemoSession } from "./PersonalDemoSession";
import { PersonalDemo } from "./PersonalDemo";
import { DemoAuthFormHandoff } from "@/components/auth/DemoAuthFormHandoff";
import { TimeZoneProvider } from "@/components/account/TimeZoneProvider";
import { AccountStateSync } from "@/components/account/AccountStateSync";
import { DemoOutcomeMarksProvider } from "@/components/catalog/DemoOutcomeLetter";
import { getDemoOutcomeMarks } from "@/lib/catalog/demo-outcome-markers";
import { getOfferingAvailability } from "@/lib/catalog/availability-reader";
import { resolvedCatalogSlugs } from "@/lib/catalog/demo-visibility";

type AppShellProps = {
  children: ReactNode;
};

export async function AppShell({ children }: AppShellProps) {
  const account = await getAccountContext();
  const sessionUnavailable = !account && (await accountSession()).status === "unavailable";
  const [favorites, notifications, availability] = await Promise.all([
    account ? getFavoriteSnapshot(account.userId) : Promise.resolve({ slugs: [], available: true }),
    account ? getNotificationSnapshot() : Promise.resolve(null),
    getOfferingAvailability(),
  ]);
  const deposit = account?.personalDemo ? account.wallet?.entries.find(entry => entry.entry_type === "DEPOSIT") : undefined;
  const demoOutcomeMarks = getDemoOutcomeMarks(availability);
  for (const slug of resolvedCatalogSlugs(account?.activity)) delete demoOutcomeMarks[slug];
  return (
    <PersonalDemoSession active={Boolean(account?.personalDemo)} walletId={account?.personalDemo ? account.userId : undefined}>
    {account?.personalDemo && <DemoAuthFormHandoff walletId={account.userId} />}
    <DemoOutcomeMarksProvider value={demoOutcomeMarks}>
    <TimeZoneProvider value={account?.timezone ?? "America/New_York"} locale={account?.preferredLocale}>
    <NotificationProvider key={account?.userId ?? "guest"} initial={notifications} initialPopupStyle={account?.notificationPopupStyle ?? "rounded"} initialSpeed={account?.notificationBannerSpeed ?? 5} initialDisplaySeconds={account?.notificationBannerDisplaySeconds ?? 6} initialEnabled={account?.headerNotificationsEnabled ?? true} initialStyle={account?.notificationBannerStyle ?? "capsule"}>
    <MobileLogoSizeProvider key={account?.userId ?? "guest"} accountId={account?.userId} initialSize={account?.mobileLogoSize ?? 0}>
    <MenuLayoutProvider key={account?.userId ?? "guest"} accountId={account?.userId} initialLayout={account?.menuLayout ?? "classic"} initialTabletLayout={account?.tabletMenuLayout ?? "classic"} initialDesktopLayout={account?.desktopMenuLayout ?? "classic"}>
    <FavoritesProvider key={account?.userId ?? "guest"} accountId={account?.userId ?? null} initialSlugs={favorites.slugs} isSignedIn={Boolean(account)} available={favorites.available}>
    <div className="flex min-h-full flex-col" style={{ paddingBottom: "max(var(--menu-trial-height, 0px), var(--logo-size-trial-height, 0px))" }}>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-[var(--accent)] focus:px-3 focus:py-2 focus:text-sm focus:text-[var(--accent-foreground)]"
      >
        Skip to content
      </a>
      <SiteHeader />
      {demoEnabled() ? <PersonalDemo registered={Boolean(account && !account.personalDemo)} inviteOnly={sessionUnavailable} walletBalance={account?.wallet?.balanceCents} latestDeposit={deposit && { id: deposit.id, amount: deposit.amount }} hasDemoAccount={Boolean(account?.personalDemo)} /> : null}
      <AccountHistoryReturn accountLinks={Boolean(account)} />
      {account ? <AccountStateSync key={account.userId} accountId={account.userId} accountMode={demoEnabled() ? (account.personalDemo ? "demo" : "registered") : undefined} balanceCents={account.wallet?.balanceCents ?? null} activeCount={account.activity.activeCount}
        offerRevision={JSON.stringify(account.activity.activity.filter(item => item.completionOptionId)
          .map(item => [item.completionOptionId, item.completionOptionStatus, item.status]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))))} /> : null}
      <Suspense fallback={null}><SiteBreadcrumbs /></Suspense>
      <Suspense fallback={null}><ReturnToUpdates /></Suspense>
      <main id="main-content" data-first-demo-visit={demoEnabled() && !account && !sessionUnavailable || undefined} tabIndex={-1} className="flex-1 scroll-mt-[calc(var(--site-header-height,140px)+12px)] focus:outline-none">
        {sessionUnavailable ? <p role="status" className="mx-auto max-w-6xl px-4 py-2 text-sm text-amber-100">Account details couldn’t be verified. Refresh to check your session.</p> : null}
        {children}
      </main>
      <SiteFooter demoSharing={isPreviewDataEnvironment() && account?.wallet?.scope === "demo"} />
      <InstallAppPrompt />
      {account ? <Suspense fallback={null}><PendingEntryNotice accountId={account.userId} /></Suspense> : null}
      <MenuLayoutTrialBar />
      <MobileLogoSizeTrialBar />
    </div>
    </FavoritesProvider>
    </MenuLayoutProvider>
    </MobileLogoSizeProvider>
    </NotificationProvider>
    </TimeZoneProvider>
    </DemoOutcomeMarksProvider>
    </PersonalDemoSession>
  );
}
