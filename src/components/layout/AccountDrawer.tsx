"use client";

import { authNavigationHref, signInReturnPath } from "@/lib/auth/entry-return";
import { currentProductEntryHref } from "@/lib/entries/return-intent";
import { fundingReturnPath } from "@/lib/wallet/funding-navigation";
import { isEntryQuantity } from "@/lib/entries/quantity";
import Link from "next/link";
import Image from "next/image";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { openEntriesHref, walletHistoryHref, type AccountActivity } from "@/lib/account/activity";
import { usePathname, useSearchParams } from "next/navigation";
import { DrawerOverview } from "@/components/account/DrawerOverview";
import { AccountIcon } from "@/components/account/AccountIcon";
import { EntryTicket } from "@/components/layout/EntryTicket";
import styles from "@/components/account/drawer.module.css";
import { marketplaceCategories, marketplaceCategoryHref } from "@/lib/catalog/navigation";
import { accountNavigation, accountRoutes } from "@/lib/account/navigation";
import { MenuTicket } from "@/components/account/MenuTicket";
import { SignOutForm } from "@/components/auth/SignOutForm";
import { DemoAccountLinks } from "@/components/auth/DemoAccountLinks";
import { INSTALL_APP_REQUEST_EVENT } from "@/components/layout/InstallAppPrompt";
import { ResetAllDemoActivityButton } from "@/components/account/ResetAllDemoActivityButton";
import { OPEN_PRIVATE_DEMO, usePersonalDemoGuest } from "./PersonalDemoSession";
import { useAccountProfileShortcut } from "./useAccountProfileShortcut";
import { useDialogBack } from "@/components/account/useDialogBack";
import { restoreDialogTrigger } from "@/components/account/dialog-keyboard";
import { rememberWalletSelection, useWalletFundingContext } from "@/lib/wallet/wallet-funding-context";
import { hasInvitationInAddress } from "@/lib/personal-demo/incoming-invite";

const drawerReturnKey = "zero-loss-account-menu-focus";

type AccountDrawerProps = {
  isSignedIn: boolean;
  personalDemo?: boolean;
  ownerId?: string;
  displayName: string;
  email: string | null;
  avatarUrl: string | null;
  showPhotoInMenu?: boolean;
  balanceLabel: string | null;
  fundingEnabled?: boolean;
  activityState: AccountActivity;
  onPreviewOpen?: () => void;
  previewExpanded?: boolean;
};

const secondaryLinks = [
  ["Official Rules & Free Entry", "/free-entry"],
  ["Help Center", "/support"],
  ["Privacy & Terms", "/legal"],
] as const;

const navigationVisuals: Record<(typeof accountNavigation)[number][0], { description: string; imageSrc: string; artworkTreatment?: "zoom" | "full" | "fit-wallet" | "fill-panel" | "declined" }> = {
  "My Activity": { description: "Track your entries and results.", imageSrc: "/account/drawer/my-activity-324x180.png" },
  "Favorites & Sent to You": { description: "Saved and shared items.", imageSrc: "/account/drawer/favorites-324x180.svg", artworkTreatment: "full" },
  "My Gift Cards & Rewards": { description: "See your prizes and rewards.", imageSrc: "/account/drawer/gift-cards-rewards-324x180.png" },
  "Wallet & Transactions": { description: "Manage your balance and view transactions.", imageSrc: "/account/drawer/wallet-transactions-324x180.png", artworkTreatment: "fit-wallet" },
  "Orders & Fulfillment": { description: "Track your orders and delivery updates.", imageSrc: "/account/drawer/orders-fulfillment-324x180.png", artworkTreatment: "fill-panel" },
  "Your Crew": { description: "Build your crew and see their activity.", imageSrc: "/account/drawer/your-crew-exact-324x180.png", artworkTreatment: "fill-panel" },
  "Notifications": { description: "The updates that need your attention.", imageSrc: "/account/drawer/notifications-exact-324x180.png", artworkTreatment: "full" },
  "Account & Security": { description: "Profile, preferences, and security settings.", imageSrc: "/account/drawer/account-security-324x180.png" },
  "Declined Offers": { description: "Review or revive a saved option.", imageSrc: "/account/drawer/declined-offers-blue-bag.png", artworkTreatment: "declined" },
};

function DrawerAvatar({ avatar, initials, size }: { avatar: string | null; initials: string; size: "small" | "large" }) {
  const dimension = size === "small" ? "h-9 w-9" : "h-[62px] w-[62px]";
  return avatar ? (
    <span className={`relative ${dimension} shrink-0 overflow-hidden rounded-full ${size === "small" ? "border-2 border-cyan-300/50" : ""}`}>
      <Image src={avatar} alt="" fill unoptimized className="object-cover" />
    </span>
  ) : (
    <span aria-hidden="true" className={`grid ${dimension} shrink-0 place-items-center rounded-full font-black ${size === "small" ? "border border-cyan-300/40 bg-cyan-300 text-[13px] text-[#002131]" : "bg-gradient-to-br from-[#168cff] to-[#0965eb] text-[22px] text-white"}`}>
      {initials}
    </span>
  );
}

export function AccountDrawer({ isSignedIn, personalDemo, ownerId, displayName, email, avatarUrl, showPhotoInMenu = true, balanceLabel, fundingEnabled = false, activityState, onPreviewOpen, previewExpanded = false }: AccountDrawerProps) {
  const { guest } = usePersonalDemoGuest();
  const [open, setOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(!isSignedIn);
  const [currentWalletHref, setCurrentWalletHref] = useState<string | null>(null);
  const pathname = usePathname();
  const [guestDestination, setGuestDestination] = useState<string | null>(null);
  const search = useSearchParams().toString();
  const walletFunding = useWalletFundingContext();
  const walletHref = walletFunding?.href ?? (currentWalletHref ? `${currentWalletHref}#balance` : walletHistoryHref);
  const drawerFundingHref = fundingReturnPath(`${walletHref.split("#")[0].replace(/&landing=balance(?=&|$)/, "")}#add-funds`);
  const exactFundingHref = drawerFundingHref && drawerFundingHref !== `${walletHistoryHref}#add-funds` ? drawerFundingHref : undefined;
  const [accountPath, setAccountPath] = useState<"pleasure" | "business">("pleasure");
  const [avatarUpdate, setAvatarUpdate] = useState<{ original: string | null; photo: string | null } | null>(null);
  const [menuVisibilityUpdate, setMenuVisibilityUpdate] = useState<{ original: boolean; enabled: boolean } | null>(null);
  const titleId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const navigating = useRef(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const profileShortcut = useAccountProfileShortcut(isSignedIn && !personalDemo && !onPreviewOpen);
  const endDrawerHistory = useDialogBack(open, () => setOpen(false), false, false, false, "account-drawer", () => setOpen(true));
  const [replaceDrawerStep, setReplaceDrawerStep] = useState(false);
  useLayoutEffect(() => {
    // The drawer's marked history entry is installed by useDialogBack first.
    if (!open) return;
    const ownsStep = Boolean(window.history.state?.["zeroLossDialog-account-drawer"]);
    let openCycle = true;
    queueMicrotask(() => { if (openCycle) setReplaceDrawerStep(ownsStep); });
    return () => { openCycle = false; };
  }, [open]);
  const dismiss = useCallback(() => {
    const href = window.location.href;
    const restore = () => requestAnimationFrame(() => {
      if (window.location.href === href && document.activeElement === document.body) {
        restoreDialogTrigger(triggerRef.current);
      }
    });
    window.addEventListener("popstate", restore, { once: true });
    window.setTimeout(() => window.removeEventListener("popstate", restore), 650);
    endDrawerHistory();
    setOpen(false);
  }, [endDrawerHistory]);

  useEffect(() => {
    // Includes browser Back/Forward and query-only navigation.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpen(false);
  }, [pathname, search]);
  useEffect(() => {
    let frame = 0;
    let settleTimer = 0;
    function restoreDrawerReturn() {
      let origin: string | null = null;
      try { origin = window.sessionStorage.getItem(drawerReturnKey); } catch { return; }
      if (!origin || window.location.href !== origin) return;
      cancelAnimationFrame(frame);
      window.clearTimeout(settleTimer);
      const restore = () => {
        const active = document.activeElement;
        const landingFocus = active instanceof HTMLElement && active.tabIndex < 0 && /^H[1-6]$/.test(active.tagName);
        if (window.location.href === origin && (active === document.body || landingFocus)) restoreDialogTrigger(triggerRef.current);
      };
      frame = requestAnimationFrame(restore);
      // The destination may mount a new header and assign its own landing focus.
      settleTimer = window.setTimeout(() => {
        if (window.location.href !== origin) return;
        restore();
        try { window.sessionStorage.removeItem(drawerReturnKey); } catch { /* Storage may be unavailable. */ }
      }, 350);
    }
    restoreDrawerReturn();
    window.addEventListener("popstate", restoreDrawerReturn);
    window.addEventListener("pageshow", restoreDrawerReturn);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(settleTimer);
      window.removeEventListener("popstate", restoreDrawerReturn);
      window.removeEventListener("pageshow", restoreDrawerReturn);
    };
  }, [pathname, search]);

  useEffect(() => {
    const updateAvatar = (event: Event) => {
      const detail = (event as CustomEvent<{ photo: string | null }>).detail;
      setAvatarUpdate({ original: avatarUrl, photo: detail.photo });
    };
    window.addEventListener("zero-loss-avatar-updated", updateAvatar);
    return () => window.removeEventListener("zero-loss-avatar-updated", updateAvatar);
  }, [avatarUrl]);

  useEffect(() => {
    const updateVisibility = (event: Event) => {
      const detail = (event as CustomEvent<{ enabled: boolean }>).detail;
      setMenuVisibilityUpdate({ original: showPhotoInMenu, enabled: detail.enabled });
    };
    window.addEventListener("zero-loss-photo-menu-visibility", updateVisibility);
    return () => window.removeEventListener("zero-loss-photo-menu-visibility", updateVisibility);
  }, [showPhotoInMenu]);

  useEffect(() => {
    if (!open) return;
    navigating.current = false;
    const previousOverflow = document.body.style.overflow;
    const previousRootOverflow = document.documentElement.style.overflow;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const trigger = triggerRef.current;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    const focusFrame = window.requestAnimationFrame(() => {
      if (document.activeElement === previouslyFocused || !drawerRef.current?.contains(document.activeElement)) {
        closeRef.current?.focus({ preventScroll: true });
      }
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      // A portal-mounted confirmation owns Escape and Tab until it closes.
      // Preventing Escape here also prevents the native dialog's cancel event.
      if (event.defaultPrevented || document.querySelector("dialog[open]")) return;
      if (event.key === "Escape") {
        event.preventDefault();
        dismiss();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        drawerRef.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])') ?? [],
      ).filter((element) => !element.hasAttribute("hidden") && element.getClientRects().length > 0);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const inside = focusable.includes(document.activeElement as HTMLElement);
      if (event.shiftKey && (!inside || document.activeElement === first)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (!inside || document.activeElement === last)) {
        event.preventDefault();
        first.focus();
      }
    };

    let review: HTMLDialogElement | null = null;
    function revealInvitation() {
      review?.removeEventListener("close", revealInvitation);
      review = null;
      if (!hasInvitationInAddress()) return;
      review = document.querySelector<HTMLDialogElement>("dialog[open]");
      if (review) {
        review.addEventListener("close", revealInvitation, { once: true });
        return;
      }
      // The text opened a new history entry. Dismissing the drawer with Back would discard the text.
      navigating.current = true;
      setOpen(false);
    }
    window.addEventListener("hashchange", revealInvitation);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.body.style.overflow = previousOverflow;
      document.documentElement.style.overflow = previousRootOverflow;
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("hashchange", revealInvitation);
      review?.removeEventListener("close", revealInvitation);
      if (!navigating.current) (previouslyFocused?.isConnected ? previouslyFocused : trigger)?.focus();
    };
  }, [open, dismiss]);

  const close = () => { navigating.current = true; endDrawerHistory(true); setOpen(false); };
  const openWallet = () => {
    if (walletFunding) rememberWalletSelection(walletFunding);
    close();
  };
  const requestInstall = () => {
    dismiss();
    window.dispatchEvent(new Event(INSTALL_APP_REQUEST_EVENT));
  };
  const state = activityState.source === "unavailable" ? { ...activityState, activity: [], activeCount: null } : activityState;
  const showAccountContent = isSignedIn;
  const shownName = isSignedIn ? displayName : "Welcome";
  const initials = shownName.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "ZL";
  const resolvedAvatar = avatarUpdate?.original === avatarUrl ? avatarUpdate.photo : avatarUrl;
  const resolvedMenuVisibility = menuVisibilityUpdate?.original === showPhotoInMenu ? menuVisibilityUpdate.enabled : showPhotoInMenu;
  const hasSavedAvatar = isSignedIn && resolvedMenuVisibility && Boolean(resolvedAvatar);
  const ticketLabel = state.activeCount === null ? "Active entries unavailable" : `${state.activeCount} active ${state.activeCount === 1 ? "entry" : "entries"}`;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        {...profileShortcut}
        onClick={() => {
          if (onPreviewOpen) { onPreviewOpen(); return; }
          if (!isSignedIn) {
            const { pathname, search, hash } = window.location;
            const draft = window.history.state?.freeEntryDraft;
            const selection = draft && typeof draft.slug === "string" && isEntryQuantity(draft.quantity) ? { slug: draft.slug, quantity: draft.quantity } : null;
            setGuestDestination(currentProductEntryHref(pathname, search, selection)
              ?? (signInReturnPath(pathname + search + hash) ?? signInReturnPath(pathname + search)));
          }
          const query = new URLSearchParams(window.location.search);
          const inWallet = pathname === "/account/wallet" && query.get("view") === "history" && !query.has("reward") && !query.has("rewardId");
          setCurrentWalletHref(inWallet ? `${pathname}${window.location.search}` : null);
          setReplaceDrawerStep(false);
          setOpen(true);
        }}
        aria-label="Open account menu"
        title={isSignedIn && !onPreviewOpen ? "Tap for menu. Hold for your profile." : undefined}
        aria-expanded={onPreviewOpen ? previewExpanded : open}
        className={`${styles.menuTrigger} grid h-9 w-9 place-items-center transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300 ${hasSavedAvatar ? "rounded-full border border-cyan-300/40 bg-[#07533f] hover:border-cyan-200" : "rounded-md text-white/75 hover:bg-white/8 hover:text-white"}`}
      >
        {hasSavedAvatar ? (
          <DrawerAvatar avatar={resolvedAvatar} initials={initials} size="small" />
        ) : (
          <span aria-hidden="true" className="flex w-[17px] flex-col gap-[3px]"><span className="h-px w-full bg-current" /><span className="h-px w-full bg-current" /><span className="h-px w-full bg-current" /></span>
        )}
      </button>

      {open && typeof document !== "undefined" ? createPortal(
        <div className="fixed inset-0 z-[120]" role="presentation">
          <button type="button" tabIndex={-1} aria-hidden="true" onClick={dismiss} className="absolute inset-0 h-full w-full cursor-default bg-black/65" />
          <aside ref={drawerRef} onClickCapture={event => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
            if (!link || link.target && link.target !== "_self" || link.origin !== location.origin) return;
            if (link.pathname !== location.pathname || link.search !== location.search) {
              try { window.sessionStorage.setItem(drawerReturnKey, window.location.href); } catch { /* Navigation still works. */ }
              return;
            }
            if (link.hash && link.hash !== location.hash && link.pathname !== "/account/notifications") return;
            event.preventDefault();
            event.stopPropagation();
            dismiss();
          }} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} className={`absolute inset-y-0 right-0 flex h-dvh flex-col overflow-hidden outline-none ${showAccountContent ? styles.drawer : "w-[min(100%,440px)] border-l border-cyan-300/25 bg-[#03172f] shadow-[-18px_0_50px_rgba(0,0,0,.45)]"}`}>
            {showAccountContent ? (
              <div className={styles.accountHeader}>
                <Link href={personalDemo ? "/login" : "/account/profile#profile-intro"} replace={replaceDrawerStep} onClick={event => {
                  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                  close();
                }} aria-label={`Open ${shownName}'s account`} className={styles.profile}>
                  <DrawerAvatar avatar={resolvedMenuVisibility ? resolvedAvatar : null} initials={initials} size="large" />
                  <span><strong>{shownName}</strong><small>Your account</small></span>
                </Link>
                <span id={titleId} className="sr-only">Your Zero Loss account menu</span>
                <div className={styles.accountActions}>
                  <Link href={openEntriesHref} replace={replaceDrawerStep} onClick={close} title={ticketLabel} aria-label={ticketLabel} className={styles.ticketLink}>
                    <EntryTicket count={state.activeCount} />
                  </Link>
                  <Link href="/account/notifications" replace={replaceDrawerStep} onClick={close} aria-label="Open notifications" className={styles.notificationLink}><AccountIcon name="bell" /></Link>
                  <button ref={closeRef} type="button" onClick={dismiss} aria-label="Close account menu" className={styles.closeButton}>
                    <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true"><path d="M7 7 25 25M25 7 7 25" /></svg>
                  </button>
                </div>
              </div>
            ) : (
            <div className="flex shrink-0 items-center gap-3 border-b border-cyan-200/15 px-5 py-4">
                <Link href={authNavigationHref("/signup", guestDestination)} replace={replaceDrawerStep} onClick={close} aria-label="Create a Zero Loss account" className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-[#31e800]/55 bg-[#31e800]/12 transition hover:bg-[#31e800]/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300">
                  <span aria-hidden="true" className="h-7 w-7 bg-[#73e72d] [mask:url('/zeroloss-favicon.svg')_center/contain_no-repeat] [-webkit-mask:url('/zeroloss-favicon.svg')_center/contain_no-repeat]" />
                </Link>
              <div className="min-w-0 flex-1"><h2 id={titleId} className="truncate text-[18px] font-bold text-white">{shownName}</h2><p className="text-[12px] text-white/55">Sign in or create an account</p></div>
              <button ref={closeRef} type="button" onClick={dismiss} aria-label="Close account menu" className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-2xl font-light text-white hover:bg-white/8 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300">×</button>
            </div>
            )}

            <div className={`min-h-0 flex-1 overflow-y-auto ${showAccountContent ? styles.accountContent : "px-5 py-4"}`}>
              {showAccountContent ? <>
                {personalDemo && <div className={styles.demoAccountLinks}><DemoAccountLinks replace={replaceDrawerStep} onNavigate={close} /></div>}
                <DrawerOverview state={state} balanceLabel={balanceLabel} fundingEnabled={fundingEnabled}
                  walletHref={walletHref} fundingHref={exactFundingHref} replace={replaceDrawerStep} onWalletNavigate={openWallet} onNavigate={close} />

                <nav aria-label="Account navigation" className={styles.nav}>
                  {accountNavigation.map(([label, href]) => {
                    const active = href.startsWith("/account/wallet") ? pathname === "/account/wallet" && (href === walletHistoryHref) === Boolean(currentWalletHref) : pathname === href || pathname?.startsWith(href + "/");
                    const visual = navigationVisuals[label];
                    const isWallet = href === walletHistoryHref;
                    const destination = isWallet ? walletHref : href === accountRoutes.crew ? `${href}#crew-intro` : href;
                    return <MenuTicket key={href} title={label} description={visual.description} href={destination} imageSrc={visual.imageSrc} artworkTreatment={visual.artworkTreatment} onNavigate={isWallet ? openWallet : close} replace={replaceDrawerStep} active={active} wrapTitle={href === accountRoutes.favorites} />;
                  })}
                </nav>
                <div className={styles.promoWrap}>
                  <div className={styles.promo}><span className={styles.promoIcon} aria-hidden="true"><span className={styles.promoMark} /></span><strong>Real prizes. Real possibilities.</strong></div>
                </div>
                <div className={styles.utilityWrap}>
                  <Link href="/signup?account=business" replace={replaceDrawerStep} onClick={close} className={styles.installButton}><AccountIcon name="layers" /><span>Business application</span><AccountIcon name="chevron" /></Link>
                  <button type="button" onClick={requestInstall} className={styles.installButton}><AccountIcon name="install" /><span>Add to Home Screen</span><AccountIcon name="chevron" /></button>
                </div>
                {email ? <span className="sr-only">Signed in as {displayName}, {email}</span> : null}
              </> : <section className="space-y-4">
                <nav aria-label="Shop categories" className="zl-noscroll flex gap-2 overflow-x-auto pb-1">
                  {marketplaceCategories.map((category) => (
                    <Link key={category.id} href={marketplaceCategoryHref(category.id)} replace={replaceDrawerStep} onClick={close} className="shrink-0 rounded-full border border-cyan-200/20 bg-white/5 px-3 py-2 text-[11px] font-bold text-white hover:border-cyan-300 hover:text-cyan-300">
                      {category.label}
                    </Link>
                  ))}
                </nav>
                <div className="relative overflow-hidden rounded-2xl border border-cyan-300/20 bg-[#001b3d] p-5">
                  <span aria-hidden="true" className="absolute -left-5 -top-6 h-32 w-32 bg-[#ff630f]/65 [mask:url('/zeroloss-favicon.svg')_center/contain_no-repeat] [-webkit-mask:url('/zeroloss-favicon.svg')_center/contain_no-repeat]" />
                  <span aria-hidden="true" className="absolute -bottom-16 -right-12 h-52 w-52 bg-[#31e800]/16 [mask:url('/zeroloss-favicon.svg')_center/contain_no-repeat] [-webkit-mask:url('/zeroloss-favicon.svg')_center/contain_no-repeat]" />
                  <div className="relative z-10">
                    <span aria-hidden="true" className="absolute right-0 top-0 block h-12 w-12 bg-[#69edff] drop-shadow-[0_0_14px_rgba(105,237,255,.42)] [mask:url('/zeroloss-favicon.svg')_center/contain_no-repeat] [-webkit-mask:url('/zeroloss-favicon.svg')_center/contain_no-repeat]" />
                    <p className="text-[10px] font-black uppercase tracking-[0.18em] text-cyan-300">Your Zero Loss account</p>
                    <h3 className="mt-3 text-3xl font-black leading-[.95] tracking-[-0.05em] text-white">One account.<br /><span className="text-[#31e800]">Every $1 shot counts.</span></h3>
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-[10px] font-black uppercase tracking-[0.16em] text-[#ff8a45]">What brings you to Zero Loss?</p>
                  <div className="grid grid-cols-2 gap-2" role="group" aria-label="Choose account type">
                    <button type="button" aria-pressed={accountPath === "pleasure"} onClick={() => setAccountPath("pleasure")} className={`min-h-16 rounded-xl border p-3 text-left transition ${accountPath === "pleasure" ? "border-[#31e800] bg-[#31e800]/12" : "border-white/12 bg-white/5"}`}><strong className={accountPath === "pleasure" ? "text-[#72ff4e]" : "text-white"}>For personal use</strong><span className="mt-1 block text-[11px] text-white/50">Enter and explore</span></button>
                    <button type="button" aria-pressed={accountPath === "business"} onClick={() => setAccountPath("business")} className={`min-h-16 rounded-xl border p-3 text-left transition ${accountPath === "business" ? "border-cyan-300 bg-cyan-300/12" : "border-white/12 bg-white/5"}`}><strong className={accountPath === "business" ? "text-cyan-300" : "text-white"}>For business</strong><span className="mt-1 block text-[11px] text-white/50">Offer products or rewards</span></button>
                  </div>
                </div>

                <Link href={accountPath === "business" ? "/signup?account=business" : authNavigationHref("/signup", guestDestination)} replace={replaceDrawerStep} onClick={close} className="grid min-h-12 w-full place-items-center rounded-xl bg-[#087feb] px-4 text-sm font-black text-white transition hover:bg-[#1692ff]">Sign up</Link>
                <p className="text-center text-xs text-white/50">Already registered? <Link href={`${authNavigationHref("/login", guestDestination)}${guestDestination ? "&" : "?"}focus=email#login-form`} replace={replaceDrawerStep} onClick={close} className="font-bold text-cyan-300 hover:underline">Sign in</Link></p>
                <Link href="/how-it-works" onClick={close} className="grid min-h-11 w-full place-items-center rounded-xl border border-[#ff7a2d] bg-[#ff630f] px-4 text-sm font-black text-white transition hover:bg-[#ff7a2d]">How It Works</Link>
                <Link href={accountRoutes.favorites} replace={replaceDrawerStep} onClick={close} className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-cyan-300/35 bg-[#082848] px-4 text-sm font-bold text-cyan-100"><span aria-hidden="true" className="text-lg text-[#31e800]">♡</span>Favorites &amp; Sent to You</Link>
              </section>}

              {!showAccountContent ? <div className="mt-3 border-t border-cyan-200/15 pt-3">
                <button type="button" onClick={() => setMoreOpen((current) => !current)} aria-expanded={moreOpen} aria-controls="account-drawer-help-links" className="flex min-h-12 w-full items-center justify-between rounded-lg px-2 text-left text-[14px] font-semibold text-white/88 hover:bg-white/7 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300">
                  <span>Help, Rules & Policies</span><span aria-hidden="true" className="text-cyan-300">{moreOpen ? "⌄" : "›"}</span>
                </button>
                <nav hidden={!moreOpen} id="account-drawer-help-links" aria-label="Help, rules and policies" className="pb-2 pl-2">{secondaryLinks.map(([label, href]) => <Link key={label} href={href === "/free-entry" && guestDestination?.startsWith("/browse") ? `${href}?from=${encodeURIComponent(guestDestination)}` : href} replace={replaceDrawerStep} onClick={close} className="flex min-h-11 items-center text-sm font-bold text-cyan-300 hover:underline">{label}</Link>)}</nav>
              </div> : null}
            </div>
            {showAccountContent ? (
              <div className={styles.accountFooter}>
                {personalDemo && guest ? <div>
                  <button type="button" className={styles.signOutButton} onClick={() => {
                    close();
                    window.dispatchEvent(new Event(OPEN_PRIVATE_DEMO));
                  }}>Start my own demo</button>
                  <p className="px-3 pb-2 text-sm text-[#36506a]">The host keeps the shared wallet and activity.</p>
                </div> : fundingEnabled && (!personalDemo || guest === false) ? <ResetAllDemoActivityButton ownerId={ownerId} /> : null}
                {!personalDemo && <SignOutForm>
                  <button type="submit" className={styles.signOutButton}><AccountIcon name="signout" /><span>Sign out</span></button>
                </SignOutForm>}
              </div>
            ) : null}
          </aside>
        </div>,
        document.body,
      ) : null}
    </>
  );
}
