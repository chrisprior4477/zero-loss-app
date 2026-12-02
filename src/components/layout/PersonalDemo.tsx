"use client";

import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ACCOUNT_REFRESH_RELEASED_EVENT, isAccountRefreshHeld } from "@/lib/account/account-state-events";
import { releaseDialogStepsForNavigation, useDialogBack } from "@/components/account/useDialogBack";
import { rememberDemoReview } from "@/lib/personal-demo/review-history";
import { containDialogTab } from "@/components/account/dialog-keyboard";
import { SharedDemoView } from "./SharedDemoView";
import { DemoAccountLinks } from "@/components/auth/DemoAccountLinks";
import { blockingDemoModal, OPEN_PRIVATE_DEMO, OPEN_TRY_TOGETHER, usePersonalDemoGuest } from "./PersonalDemoSession";
import { detachedInstructionsPath, detachedProductPath, type DemoView, type ViewMessage } from "@/lib/personal-demo/shared-view";
import { clearShoppingHandoff, isDemoAuthPage, startShoppingHandoff } from "@/lib/personal-demo/shopping-handoff";
import { hasInvitationInAddress, linkInAddress, needsFreshJoin, rememberIncoming, restoreIncomingAddress, resumeIncoming } from "@/lib/personal-demo/incoming-invite";
import { clearViewedProduct, rememberResultOrigin } from "@/lib/catalog/viewed-product";
import styles from "./personal-demo.module.css";

type Notice = { id?: string; kind: "ended" | "connected" | "declined"; code?: string; balance?: number };
function noticeReceipt(notice?: Notice | null) {
  return JSON.stringify(notice ? { id: notice.id, kind: notice.kind, code: notice.code, balance: notice.balance } : null);
}
const dismissedDisconnectionKey = "zl-dismissed-demo-disconnection";
function readDisconnectionHere(notice: Notice | null) {
  if (notice?.kind !== "ended" || !notice.id) return false;
  try { return sessionStorage.getItem(dismissedDisconnectionKey) === notice.id; } catch { return false; }
}
type Demo = {
  code: string;
  membershipId?: string;
  guest: boolean;
  guests: number;
  paired: boolean;
  sharing: boolean;
  sharingId?: string | null;
  sharingScope?: string;
  pending: string | null;
  waiting: boolean;
  waitingId?: string;
  canReturnHome?: boolean;
  balance: number;
  revision: string | null;
  activityRevision: string | null;
  view: DemoView | null;
  notice: Notice | null;
  token?: string;
  sharedCode?: string;
};
type Panel = "" | "menu" | "device" | "entry" | "wait" | "approve" | "join" | "end" | "ended" | "tip" | "share" | "opening" | "invite-ended" | "registered-invite";
type CopyResult = { personal: boolean; manual: string | null; expired?: boolean };
const site = "https://zero-loss-app-git-openai-homepage-experiment-zero-loss.vercel.app/";
const invalidCodePaste = "Enter or paste one four-digit demo code.";
const money = (cents: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: cents % 100 ? 2 : 0,
  }).format(cents / 100);
function pairingLabel(id: string) {
  const words = ["Maple", "Coral", "Cedar", "Pearl", "Birch", "Jade", "Wren", "Sage",
    "Pine", "Amber", "Robin", "Aspen", "Elm", "Opal", "Finch", "Iris"];
  return words[parseInt(id[0], 16)] + " " + id.slice(1, 7).toUpperCase();
}
function LinkIcon() {
  return (
    <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="m10 13 4-4m-6 2-2 2a4 4 0 0 0 6 6l3-3m1-3 2-2a4 4 0 0 0-6-6l-3 3" />
    </svg>
  );
}
const toolsStep = "zeroLossDialog-personal-demo-tools";
function subscribeToToolsLocation(notify: () => void) {
  const navigation = (window as Window & { navigation?: EventTarget }).navigation;
  navigation?.addEventListener("currententrychange", notify);
  window.addEventListener("hashchange", notify);
  window.addEventListener("popstate", notify);
  return () => {
    navigation?.removeEventListener("currententrychange", notify);
    window.removeEventListener("hashchange", notify);
    window.removeEventListener("popstate", notify);
  };
}
function tabsAreCollapsed() {
  try { return localStorage.getItem("zl-collapse-demo-tabs") === "true"; } catch { return false; }
}
function isToolsPage(panel: unknown): panel is "menu" | "share" | "entry" | "device" {
  return panel === "menu" || panel === "share" || panel === "entry" || panel === "device";
}
function savedToolsPage(demo: Demo) {
  const entry = history.state;
  const saved = entry?.demoToolsPage;
  if (!entry?.[toolsStep] || !saved || tabsAreCollapsed() || saved.code !== demo.code || saved.guest !== demo.guest ||
      saved.path !== location.pathname + location.search || !isToolsPage(saved.panel) ||
      demo.waiting || demo.pending || (demo.notice && !readDisconnectionHere(demo.notice)) ||
      linkInAddress() || document.querySelector(blockingDemoModal)) return null;
  return saved.panel;
}
const returnNoticeKey = "zl-demo-wallet-return";
function rememberWalletReturn(code: string, action: string) {
  try { sessionStorage.setItem(returnNoticeKey, JSON.stringify({ code, action, at: Date.now() })); } catch {}
}
const tipKey = "zl-personal-demo-intro";
const deviceConnectedMessage = "Your other device is connected.";
const sharedDeviceMessage = (code: string) => "Connected. Both devices now use demo " + code + ".";
function seenTip() {
  try {
    return localStorage.getItem(tipKey) === "seen";
  } catch {
    return false;
  }
}
function markTipSeen() {
  try {
    localStorage.setItem(tipKey, "seen");
  } catch {
    /* Browsing still works. */
  }
}

class InviteEnded extends Error {}

function changedJoinMessage(code: string, target: string) {
  return "This browser switched to demo " + code + ". Tap Join again to switch to demo " + target + ".";
}

function demoConnectionError(error: unknown, fallback: string) {
  if (!(error instanceof Error) || error instanceof TypeError || error instanceof SyntaxError || error.name === "TimeoutError") return fallback;
  return error.message || fallback;
}

async function command(
  action: string,
  value = "",
  signal?: AbortSignal,
  joinFrom?: string,
): Promise<Demo & { missing?: boolean; registered?: boolean; membershipChanged?: boolean }> {
  const response = await fetch("/api/personal-demo", {
    method: "POST",
    cache: "no-store",
    signal: signal ?? (action === "state" ? AbortSignal.timeout(8000) : undefined),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, value, joinFrom }),
  });
  const result = await response.json();
  if (!response.ok && result.inviteEnded) throw new InviteEnded(result.message);
  if (!response.ok) throw new Error(result.message || "Couldn’t load your demo. Try again.");
  return result;
}
async function sendView(value: ViewMessage) {
  return (await command("present", JSON.stringify(value), AbortSignal.timeout(8000))).view;
}
async function readRoomView(code: string) {
  const room = await command("state");
  return room.code === code ? room.view : null;
}
function finishLink() {
  rememberIncoming("");
  if (!linkInAddress()) return;
  const state = { ...history.state };
  // Let Next adopt the clean address before the new wallet refreshes the header.
  // Passing its internal markers makes a later refresh restore the texted link.
  delete state.__NA;
  delete state._N;
  history.replaceState(state, "", location.pathname + location.search);
}
let starting: ReturnType<typeof command> | undefined;
function startDemo() {
  if (!starting) {
    const ensure = async () => {
      const existing = await command("state");
      if (!existing.missing) return existing;
      const deadline = AbortSignal.timeout(8000);
      try {
        const first = await command("start", "", deadline);
        return first.missing ? await command("start", "", deadline) : first;
      } catch (error) {
        if (!deadline.aborted) throw error;
        // The browser cookie and its wallet may already exist on the server.
        const recovered = await command("state");
        if (recovered.missing) throw error;
        return recovered;
      }
    };
    const serialized = async () =>
      navigator.locks ? await navigator.locks.request("zero-loss-demo-start", ensure) : await ensure();
    starting = serialized().finally(() => {
      starting = undefined;
    });
  }
  return starting;
}

function onShoppingForm() {
  return (
    /\/wallet|\/purchase-options|\/checkout|\/identity/.test(location.pathname) ||
    Boolean(document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) ||
    isAccountRefreshHeld()
  );
}
export function PersonalDemo({ hasDemoAccount, latestDeposit, walletBalance, inviteOnly = false, registered = false }: { registered?: boolean; hasDemoAccount: boolean; latestDeposit?: { id: string; amount: number }; walletBalance?: number; inviteOnly?: boolean }) {
  const pathname = usePathname(),
    router = useRouter();
  const [demo, setDemo] = useState<Demo | null>(null),
    [panel, setPanel] = useState<Panel>("");
  const [signedInDuringDemo, setSignedInDuringDemo] = useState(false);
  const signedIn = registered || signedInDuringDemo;
  const interruptedTools = useRef<Panel>("");
  const shownPairingPrompt = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (panel === "approve") return;
    // Invitations and connection decisions are restored from their current server state.
    interruptedTools.current = ["menu", "device", "entry", "share", "tip", "end"].includes(panel) ? panel : "";
  }, [panel]);
  const { setGuest } = usePersonalDemoGuest();
  const watchingSharedDemo = Boolean(demo && (demo.guest || demo.guests > 0 || demo.paired));
  const [resumedRoom, setResumedRoom] = useState<string | null>(null);
  const lastDeposit = useRef<{ code: string; id?: string } | null>(null);
  const [fundsNotice, setFundsNotice] = useState("");
  const dismissFunds = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const showFunds = useCallback((text: string) => {
    clearTimeout(dismissFunds.current);
    setFundsNotice(text);
    dismissFunds.current = setTimeout(() => setFundsNotice(""), 6000);
  }, []);
  useEffect(() => () => clearTimeout(dismissFunds.current), []);
  useEffect(() => {
    if (!demo || !watchingSharedDemo || !hasDemoAccount || walletBalance === undefined) {
      lastDeposit.current = null;
      return;
    }
    const previous = lastDeposit.current;
    lastDeposit.current = { code: demo.code, id: latestDeposit?.id };
    if (previous?.code === demo.code && latestDeposit && previous.id !== latestDeposit.id)
      showFunds(money(latestDeposit.amount) + " added · Shared balance " + money(walletBalance));
  }, [demo, watchingSharedDemo, hasDemoAccount, latestDeposit, walletBalance, showFunds]);
  const [connectionPaused, setConnectionPaused] = useState(false);
  const [switchingRoom, startRoomSwitch] = useTransition();
  const [collapsed, setCollapsed] = useState(false);
  const originChip = useRef<HTMLButtonElement | null>(null);
  const togetherChip = useRef<HTMLButtonElement>(null);
  function collapseTabs(value: boolean) {
    setCollapsed(value);
    try { localStorage.setItem("zl-collapse-demo-tabs", String(value)); } catch {}
  }
  const [code, setCode] = useState(""),
    [offer, setOffer] = useState(""),
    [operation, setOperation] = useState<"action" | "copy" | null>(null);
  const busy = operation !== null;
  const changingDemo = operation === "action";
  const [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [copied, setCopied] = useState<CopyResult | null>(null);
  const [pairingError, setPairingError] = useState<{ request: string; message: string } | null>(null);
  const [joinError, setJoinError] = useState("");
  const cancelAttempt = useRef<string | undefined>(undefined);
  const [retryPending, setRetryPending] = useState(false);
  const setupErrorDismissed = useRef(false);
  const reviewedSharing = useRef<string | null>(null);
  const dismissedNotice = useRef<{ receipt: string; retry: boolean } | null>(null);
  const acknowledgeDismissal = useCallback((receipt: string) => {
    const dismissal = { receipt, retry: false };
    dismissedNotice.current = dismissal;
    void command("ack", receipt, AbortSignal.timeout(8000)).catch(() => { dismissal.retry = true; });
  }, []);
  const retryDismissal = useCallback(() => {
    if (dismissedNotice.current?.retry && navigator.onLine) acknowledgeDismissal(dismissedNotice.current.receipt);
  }, [acknowledgeDismissal]);
  useEffect(() => {
    window.addEventListener("online", retryDismissal);
    return () => window.removeEventListener("online", retryDismissal);
  }, [retryDismissal]);
  const inspection = useRef<AbortController | null>(null);
  const copying = useRef<AbortController | null>(null);
  const copyContext = useRef(0);
  useLayoutEffect(() => () => {
    copyContext.current++;
    if (copying.current) {
      copying.current.abort();
      copying.current = null;
      setOperation(null);
    }
  }, [panel, demo?.code, demo?.guest]);
  const copyFeedback = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!copied) return;
    const feedback = copyFeedback.current;
    const panel = feedback?.closest<HTMLElement>("#personal-demo-panel");
    if (!feedback || !panel) return;
    const box = feedback.getBoundingClientRect();
    const bounds = panel.getBoundingClientRect();
    const overflow = box.bottom - bounds.bottom;
    if (overflow > 0) panel.scrollTop += Math.max(0, Math.min(overflow + 8, box.top - bounds.top - 8));
  }, [copied]);
  const [desktop, setDesktop] = useState(false),
    [attempt, setAttempt] = useState(0);
  const current = useRef<Demo | null>(null),
    inFlight = useRef(false),
    version = useRef(0),
    tipSeen = useRef(false);
  const chip = useRef<HTMLButtonElement>(null),
    digits = useRef<HTMLElement>(null),
    tip = useRef<HTMLElement>(null),
    focusTip = useRef(false);
  const incomingToken = useRef("");
  const invitationPanel = useRef<"join" | "invite-ended">("join");
  const invite = useRef(""),
    pendingRefresh = useRef(false);
  const refreshAfterNextRead = useRef(false);
  const retriedAccountPage = useRef<string | null>(null);
  const authPage = isDemoAuthPage(pathname);
  // A sibling tab can finish signing in before this tab receives its new account shell.
  const showRegisteredAccount = useCallback(() => {
    restoreIncomingAddress(incomingToken.current);
    copyContext.current++;
    version.current++;
    inspection.current?.abort();
    current.current = null;
    dismissedNotice.current = null;
    invite.current = "";
    setDemo(null);
    setGuest(null);
    setOffer("");
    setError("");
    setMessage("");
    setCopied(null);
    setFundsNotice("");
    setSignedInDuringDemo(true);
    setPanel(hasInvitationInAddress() ? "registered-invite" : "");
  }, [setGuest]);
  useEffect(() => {
    if (signedInDuringDemo && !registered) router.refresh();
  }, [signedInDuringDemo, registered, router]);
  const showTip = useCallback((manual = false) => {
    tipSeen.current = true;
    markTipSeen();
    focusTip.current = manual;
    setError("");
    setCopied(null);
    setMessage("");
    setPanel("tip");
  }, []);
  const close = useCallback(() => {
    const closingInvitation = panel === "join" || panel === "opening" || panel === "invite-ended" || panel === "registered-invite";
    if (closingInvitation) {
      setJoinError("");
      version.current++;
      inspection.current?.abort();
      if (panel === "opening" && !current.current && !signedIn) {
        // Keep the dismissal on this history entry if the initial wallet load
        // or a reload finishes after the visitor has already closed the text.
        history.replaceState({ ...history.state, demoInviteDismissedBeforeWallet: true }, "");
      }
      incomingToken.current = "";
      finishLink();
      invite.current = "";
      if (!hasDemoAccount && !signedIn) {
        // Reload the cleaned address. A refresh of the initial shell can
        // restore the text's old fragment and offer the dismissed invite again.
        location.reload();
        return;
      }
    }
    const notice = current.current?.notice;
    if (notice && !(closingInvitation && notice.kind === "declined") &&
        (notice.kind !== "ended" || panel === "ended")) {
      const receipt = noticeReceipt(notice);
      if (notice.kind === "ended" && notice.id) {
        // The guest's own account header can mount immediately after this tap.
        try { sessionStorage.setItem(dismissedDisconnectionKey, notice.id); } catch {}
      }
      if (dismissedNotice.current?.receipt !== receipt || dismissedNotice.current.retry) acknowledgeDismissal(receipt);
    }
    setPanel("");
    if (panel === "menu" && !current.current && error) setupErrorDismissed.current = true;
    else setError("");
    setCopied(null);
    setMessage("");
    (originChip.current ?? (panel === "share" ? togetherChip.current : chip.current))?.focus({ preventScroll: true });
  }, [panel, hasDemoAccount, signedIn, error, acknowledgeDismissal]);
  useEffect(() => {
    if (!signedIn || authPage) return;
    clearShoppingHandoff();
    rememberIncoming("");
    function checkInvitation() {
      copyContext.current++;
      setCopied(null);
      setMessage("");
      setPanel(hasInvitationInAddress() ? "registered-invite" : "");
    }
    checkInvitation();
    window.addEventListener("hashchange", checkInvitation);
    return () => window.removeEventListener("hashchange", checkInvitation);
  }, [signedIn, authPage, pathname]);
  const update = useCallback(
    (data: Demo, action = "state", declinedInvite = false) => {
      const previous = current.current;
      const receipt = noticeReceipt(data.notice);
      if (dismissedNotice.current?.receipt !== receipt) dismissedNotice.current = null;
      const newDisconnection = data.notice?.kind === "ended" && noticeReceipt(previous?.notice) !== receipt;
      if (newDisconnection && !dismissedNotice.current && readDisconnectionHere(data.notice)) acknowledgeDismissal(receipt);
      const ended = newDisconnection && !dismissedNotice.current;
      const walletChanged = previous != null && previous.code !== data.code;
      const joiningRoom = action === "join" && data.guest && previous?.code !== data.code;
      const needsWalletRefresh = walletChanged || joiningRoom;
      const showingInvitation = Boolean(incomingToken.current);
      const request = data.waiting ? "wait:" + (data.waitingId ?? data.code) : data.pending;
      const promptKey = request || (data.notice?.kind === "declined" ? "declined:" + data.code : null);
      const presented = shownPairingPrompt.current;
      if (!promptKey) shownPairingPrompt.current = null;
      if (previous?.pending && previous.pending !== data.pending) setPairingError(null);
      const leftInAnotherTab = action === "state" && previous?.guest && !data.guest && previous.code !== data.code && !ended;
      const returning = action === "home" || (action === "leave" && previous?.guest) || leftInAnotherTab;
      const detachOldWallet = returning || ended || walletChanged;
      if (previous?.code === data.code && previous.sharing && (!data.sharing || previous.sharingId !== data.sharingId) && action === "state")
        setCopied(last => last?.personal ? { personal: true, manual: null, expired: true } : last);
      // A host can visit another wallet while their own guests keep shopping.
      // Rejoin the guests' page even if the other host ended the visit.
      const resumingGuests = data.guests > 0 && (returning || ended);
      if (returning || (walletChanged && resumingGuests)) {
        rememberWalletReturn(data.code, ended ? "ended" : action);
      }
      // Opening a different invitation also lands on the homepage. If the host
      // stays, their guests' current page still belongs to the original room.
      if (resumingGuests || (incomingToken.current && !data.guest && data.guests > 0)) setResumedRoom(data.code);
      else if (walletChanged || !data.guests) setResumedRoom(null);
      if (detachOldWallet && location.pathname === "/support" && location.search) {
        document.body.inert = true;
        window.addEventListener("pageshow", () => location.reload(), { once: true });
        location.replace("/support#report-problem");
        return;
      }
      const instructions = location.pathname === "/free-entry";
      if (detachOldWallet && (instructions || location.pathname.startsWith("/items/"))) {
        const destination = instructions ? detachedInstructionsPath(location.href) : detachedProductPath(location.href);
        const oldReviewOpen = walletChanged && !instructions && Boolean(document.querySelector(blockingDemoModal));
        clearViewedProduct();
        if (!instructions) rememberResultOrigin(location.pathname.slice(7), null);
        // The printable draft belongs to the wallet that just left, even on an identical URL.
        if (destination !== location.pathname + location.search + location.hash || (instructions && walletChanged) || oldReviewOpen) {
          document.body.inert = true;
          window.addEventListener("pageshow", () => location.reload(), { once: true });
          if (oldReviewOpen) releaseDialogStepsForNavigation();
          if ((instructions || oldReviewOpen) && destination.split("#")[0] === location.pathname + location.search) {
            history.replaceState(history.state, "", destination);
            location.reload();
          } else location.replace(destination);
          return;
        }
      }
      if (detachOldWallet && location.pathname.startsWith("/account")) {
        const slug = location.pathname.match(/^\/account\/purchase-options\/([a-z0-9-]+)$/)?.[1] ?? new URLSearchParams(location.search).get("reward");
        // Load the new account and its destination in one document. The old
        // reward cannot be operated under the new wallet while the page loads.
        document.body.inert = true;
        window.addEventListener("pageshow", () => location.reload(), { once: true });
        location.replace(slug && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ? "/items/" + slug : "/browse");
        return;
      }
      if (returning && declinedInvite) {
        // Refreshing the previous route can restore its invitation fragment
        // from the router cache after the new wallet has already opened.
        location.replace(location.pathname + location.search);
        return;
      }
      if (walletChanged && (action === "leave" || action === "home")) {
        // Loading the returned wallet and its controls together prevents a late
        // refresh of the old page from canceling the next text the guest opens.
        clearShoppingHandoff();
        releaseDialogStepsForNavigation();
        document.body.inert = true;
        window.addEventListener("pageshow", event => { if (event.persisted) location.reload(); });
        location.reload();
        return;
      }
      current.current = data;
      setDemo(data);
      if ((data.guests > 0 || data.guest) && !(previous && (previous.guests > 0 || previous.guest))) {
        tipSeen.current = true;
        markTipSeen();
        setPanel(old => old === "tip" && !focusTip.current ? "" : old);
      }
      setGuest(data.guest);
      setConnectionPaused(!navigator.onLine);
      if (ended)
        setPanel("ended");
      else if (promptKey && promptKey !== presented) {
        // Leave the requester's wait or declined reply behind the invitation.
        // The owner can still decide whether to approve a device request.
        if ((!showingInvitation || data.pending) && !document.querySelector(blockingDemoModal)) {
          shownPairingPrompt.current = promptKey;
          cancelAttempt.current = undefined;
          setCopied(null);
          setMessage("");
          if (request) {
            setPanel(data.waiting ? "wait" : "approve");
            setError("");
          } else {
            setPanel("entry");
            setError("The connection was declined. You can try again.");
          }
        }
      }
      else if (!showingInvitation && data.notice?.kind === "connected" && (previous?.notice?.kind !== "connected" || previous?.code !== data.code || previous?.waiting)) {
        setPanel("menu");
        setError("");
        setMessage(sharedDeviceMessage(data.code));
      } else if (!showingInvitation && action === "state" && previous?.waiting && presented?.startsWith("wait:") && !data.waiting && !data.notice) {
        setPanel("entry");
        const canceledHere = Boolean(previous.waitingId && cancelAttempt.current === previous.waitingId);
        setError(canceledHere ? "" : "This connection request is no longer active. You can enter the code again.");
      }
      if (!data.waiting) cancelAttempt.current = undefined;
      if (previous?.pending && !data.pending) {
        const token = incomingToken.current;
        let returnPanel = interruptedTools.current;
        if (token) returnPanel = invite.current === token ? invitationPanel.current : "opening";
        else if (data.waiting) returnPanel = "wait";
        else if (returnPanel === "end" && !data.sharing) returnPanel = "menu";
        if (token && (action === "allow" || action === "deny")) setPanel(returnPanel);
        else setPanel(old => old === "approve" ? returnPanel : old);
      }
      if (!previous) {
        if (history.state?.demoInviteDismissedBeforeWallet) {
          const entry = { ...history.state };
          delete entry.demoInviteDismissedBeforeWallet;
          history.replaceState(entry, "");
          if (!data.guest && data.guests > 0) setResumedRoom(data.code);
        }
        try {
          const returned = JSON.parse(sessionStorage.getItem(returnNoticeKey) ?? "null");
          sessionStorage.removeItem(returnNoticeKey);
          if (returned?.code === data.code && Date.now() - returned.at < 120000) {
            if (data.guests > 0) setResumedRoom(data.code);
            if (returned.action === "own") {
              setPanel("menu");
              setMessage("Your own demo is ready.");
            } else if (returned.action !== "ended") showFunds("You’re back in your own demo · " + data.code + ".");
          }
        } catch {}
      }
      if (needsWalletRefresh) {
        setCopied(null);
        if (returning) showFunds("You’re back in your own demo · " + data.code + ".");
        else setFundsNotice("");
        if (joiningRoom || data.paired && data.notice?.kind === "connected") startShoppingHandoff(data.code, data.view);
        else clearShoppingHandoff();
        // The account shell remounts for the new wallet. Let it finish before
        // a guest opens the sharing controls and copies their friend's link.
        startRoomSwitch(() => router.refresh());
      } else if (
        previous &&
        (previous.activityRevision !== data.activityRevision ||
          previous.revision !== data.revision ||
          previous.balance !== data.balance)
      )
        pendingRefresh.current = true;
      // The first snapshot arrives while the server-rendered page is still opening.
      // Reconcile the baseline on the next healthy read, keeping the rendered page if Wi-Fi drops.
      if (!previous && (data.guest || data.paired || data.guests > 0)) refreshAfterNextRead.current = true;
      // A shared room can recover while one phone still shows a failed
      // account read. Retry that read once, without replaying any action.
      const failedPage = (data.guest || data.paired || data.guests > 0) && document.querySelector("[data-account-session-retry]")
        ? data.code + location.pathname + location.search : null;
      if (failedPage && failedPage !== retriedAccountPage.current && !needsWalletRefresh) pendingRefresh.current = true;
      retriedAccountPage.current = failedPage;
      if (refreshAfterNextRead.current && (needsWalletRefresh || failedPage || (previous && action === "state" && navigator.onLine))) {
        refreshAfterNextRead.current = false;
        if (!needsWalletRefresh) pendingRefresh.current = true;
      }
      if (pendingRefresh.current && navigator.onLine && !isAccountRefreshHeld()) {
        pendingRefresh.current = false;
        router.refresh();
      }
    },
    [router, setGuest, startRoomSwitch, showFunds, acknowledgeDismissal],
  );
  useEffect(() => {
    const release = () => {
      if (pendingRefresh.current && navigator.onLine && !isAccountRefreshHeld()) {
        pendingRefresh.current = false;
        router.refresh();
      }
    };
    window.addEventListener(ACCOUNT_REFRESH_RELEASED_EVENT, release);
    return () => window.removeEventListener(ACCOUNT_REFRESH_RELEASED_EVENT, release);
  }, [router]);

  useEffect(() => {
    const restoreTabs = () => {
      setCollapsed(tabsAreCollapsed());
    };
    restoreTabs();
    const media = matchMedia("(min-width: 768px)");
    const sync = () => setDesktop(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  useEffect(() => {
    if (!inviteOnly || registered || authPage) return;
    let timer: ReturnType<typeof setTimeout>;
    let delay = 1500;
    function retry() {
      clearTimeout(timer);
      if (navigator.onLine && !document.hidden) router.refresh();
      delay = Math.min(delay * 2, 30000);
      timer = setTimeout(retry, delay);
    }
    timer = setTimeout(retry, delay);
    window.addEventListener("online", retry);
    document.addEventListener("visibilitychange", retry);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("online", retry);
      document.removeEventListener("visibilitychange", retry);
    };
  }, [inviteOnly, registered, authPage, router]);
  const reconcileSharingPanel = useEffectEvent((data: Demo) => {
    const previous = current.current;
    if (previous?.code !== data.code) return;
    if (previous.paired && !data.paired &&
        (message === deviceConnectedMessage || message === sharedDeviceMessage(data.code))) {
      setMessage("Your devices are no longer connected.");
    }
    if (panel === "end" && (!data.sharing || previous.sharingId !== data.sharingId)) {
      setPanel("menu");
      setError("");
      setMessage(data.sharing ? "Your earlier link ended. Your new sharing link is active." : "Guest sharing ended.");
    } else if (panel === "ended" && previous.notice?.kind === "ended" && !data.notice) {
      if (document.activeElement?.closest("#personal-demo-panel")) chip.current?.focus({ preventScroll: true });
      setPanel("");
      setError("");
      setMessage("");
    }
  });
  const serverAccountActive = useEffectEvent(() => signedInDuringDemo);
  const reportReadError = useEffectEvent((failure: unknown, initial: boolean) => {
    // A background invitation lookup can retry while the owner decides whether to connect a device.
    if (signedIn || panel === "approve" || (!initial && !incomingToken.current)) return;
    const token = incomingToken.current;
    if (token && invite.current === token && invitationPanel.current === "invite-ended") return;
    setError(demoConnectionError(failure, token ? "Couldn’t check the demo link. Check your connection and try again." :
      "Couldn’t reach your demo. Check your connection and try again."));
    if (token) setPanel(invite.current === token ? invitationPanel.current : "opening");
    else if (!setupErrorDismissed.current) setPanel("menu");
  });
  useEffect(() => {
    if (registered || authPage || inviteOnly && !linkInAddress() && !incomingToken.current && !resumeIncoming()) return;
    function showInvitation(next: "opening" | "join" | "invite-ended" | "", rechecking = false) {
      setPanel(old => old === "approve" || (rechecking && old !== "opening") ? old : next);
    }
    if (linkInAddress()) rememberIncoming(linkInAddress());
    incomingToken.current = linkInAddress() || incomingToken.current || resumeIncoming();
    restoreIncomingAddress(incomingToken.current);
    if (linkInAddress() && !invite.current) showInvitation("opening");
    let live = true,
      timer: ReturnType<typeof setTimeout>,
      checking = false;
    let lastInspection = 0;
    async function read(initial = false) {
      if (checking || inFlight.current || (copying.current && !current.current?.guest) || document.hidden || !live) return;
      checking = true;
      const epoch = version.current;
      try {
        let data = await (initial ? startDemo() : command("state"));
        if (data.missing) data = await startDemo();
        if (!live || epoch !== version.current) return;
        if (data.registered) {
          if (!serverAccountActive()) showRegisteredAccount();
          return;
        }
        if (!data.code) return;
        if (serverAccountActive()) {
          setSignedInDuringDemo(false);
          setPanel(linkInAddress() ? "opening" : "");
        }
        if (linkInAddress() && !current.current) showInvitation("opening");
        const first = !current.current;
        if (first && hasDemoAccount && !incomingToken.current) {
          const saved = savedToolsPage(data);
          if (saved) setPanel(old => old || saved);
        }
        if (first && !incomingToken.current) setError("");
        reconcileSharingPanel(data);
        update(data);
        const address = new URL(location.href);
        if (hasDemoAccount && address.pathname === "/" && address.searchParams.get("signedOut") === "1") {
          address.searchParams.delete("signedOut");
          history.replaceState(history.state, "", address.pathname + address.search + address.hash);
          showFunds("Signed out. You’re using demo " + data.code + " with " + money(data.balance) + ".");
        }
        const token = incomingToken.current;
        restoreIncomingAddress(token);
        if (first && !hasDemoAccount && !token) startRoomSwitch(() => router.refresh());
        if (token && invite.current === token) {
          setPanel(old => old === "opening" || !old ? invitationPanel.current : old);
          if (invitationPanel.current === "invite-ended") setError("");
        }
        const checkingOpenInvite = token === invite.current && invitationPanel.current === "join" && Date.now() - lastInspection >= 3500;
        if (token && (invite.current !== token || checkingOpenInvite)) {
          lastInspection = Date.now();
          const controller = new AbortController();
          inspection.current = controller;
          const timeout = setTimeout(() => controller.abort(), 8000);
          const offered = await command("inspect", token, controller.signal).catch(e => {
            if (!live || epoch !== version.current || incomingToken.current !== token) return null;
            if (e instanceof InviteEnded) {
              invite.current = token;
              invitationPanel.current = "invite-ended";
              showInvitation("invite-ended");
              setError("");
              return null;
            }
            if (controller.signal.aborted) throw Error("Couldn’t reach your demo. Try again.");
            throw e;
          }).finally(() => {
            clearTimeout(timeout);
            if (inspection.current === controller) inspection.current = null;
          });
          if (!offered) return;
          if (live && epoch === version.current && incomingToken.current === token) {
            if (offered.registered) {
              showRegisteredAccount();
              return;
            }
            if (!offered.sharedCode || !/^\d{4}$/.test(offered.sharedCode))
              throw Error("Couldn’t check the demo link. Check your connection and try again.");
            invite.current = token;
            setError("");
            // The same browser may have switched rooms in another tab while
            // this text was opening. Inspect reads both rooms together.
            const membership = offered.code ? offered : data;
            if (offered.code && offered.membershipId !== data.membershipId) update(offered);
            if (offered.sharedCode === membership.code) {
              setJoinError("");
              if (membership.pending) interruptedTools.current = "menu";
              if (!membership.guest && (membership.guests > 0 || membership.paired)) setResumedRoom(membership.code);
              incomingToken.current = "";
              invite.current = "";
              setOffer("");
              finishLink();
              showInvitation("");
              if (!hasDemoAccount) router.refresh();
            } else {
              invitationPanel.current = "join";
              setOffer(offered.sharedCode);
              if (needsFreshJoin(token, membership.membershipId))
                setJoinError(changedJoinMessage(membership.code, offered.sharedCode));
              showInvitation("join", checkingOpenInvite);
            }
          }
        }
      } catch (e) {
        if (!live || epoch !== version.current) return;
        if (live && epoch === version.current) setConnectionPaused(true);
        reportReadError(e, initial);
      } finally {
        checking = false;
        if (live) setRetryPending(false);
      }
    }
    async function poll() {
      await read(!current.current);
      if (live)
        timer = setTimeout(
          poll,
          current.current?.guests ||
            current.current?.guest ||
            current.current?.pending ||
            current.current?.waiting ||
            current.current?.paired
            ? 1100
            : current.current?.sharing
              ? 2200
              : 2500,
        );
    }
    void poll();
    const onFocus = () => {
      if (!document.hidden) void read(!current.current);
    };
    document.addEventListener("visibilitychange", onFocus);
    const offline = () => setConnectionPaused(true);
    window.addEventListener("offline", offline);
    window.addEventListener("online", onFocus);
    window.addEventListener("focus", onFocus);
    const onHashChange = () => {
      const token = linkInAddress();
      if (token === incomingToken.current) return;
      setJoinError("");
      version.current++;
      inspection.current?.abort();
      if (!token && incomingToken.current) {
        invite.current = "";
        setOffer("");
        setError("");
        setPanel(old => old === "opening" || old === "join" || old === "invite-ended" ? "" : old);
      }
      rememberIncoming(token);
      incomingToken.current = token;
      if (!serverAccountActive() && token && invite.current !== token) showInvitation("opening");
      onFocus();
    };
    window.addEventListener("popstate", onHashChange);
    window.addEventListener("hashchange", onHashChange);
    return () => {
      live = false;
      inspection.current?.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onFocus);
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", onFocus);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("popstate", onHashChange);
      window.removeEventListener("hashchange", onHashChange);
    };
  }, [registered, authPage, hasDemoAccount, inviteOnly, router, update, attempt, showFunds, startRoomSwitch, showRegisteredAccount]);
  useEffect(() => {
    if (authPage || collapsed || !hasDemoAccount || !demo || panel || tipSeen.current || seenTip() || demo.guest) return;
    let seconds = 0;
    try {
      seconds = Number(sessionStorage.getItem(tipKey)) || 0;
    } catch {}
    const interval = setInterval(() => {
      if (document.hidden || onShoppingForm() || tipSeen.current || seenTip()) return;
      seconds += 2;
      if (seconds % 10 === 0)
        try {
          sessionStorage.setItem(tipKey, String(seconds));
        } catch {}
      if (seconds >= 120) showTip();
    }, 2000);
    return () => clearInterval(interval);
  }, [authPage, hasDemoAccount, Boolean(demo), demo?.guest, collapsed, panel, showTip]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (panel !== "tip" || !tip.current || !digits.current) return;
    const box = tip.current,
      number = digits.current;
    if (focusTip.current) {
      box.focus({ preventScroll: true });
      focusTip.current = false;
    }
    function align() {
      const card = box.getBoundingClientRect(),
        target = number.getBoundingClientRect();
      box.style.setProperty("--pointer-x", String(target.left + target.width / 2 - card.left) + "px");
    }
    align();
    const observer = new ResizeObserver(align);
    observer.observe(box);
    observer.observe(number);
    if (chip.current) observer.observe(chip.current);
    window.addEventListener("resize", align);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", align);
    };
  }, [panel, demo?.code]);
  function keepOwnDemo(data: Demo) {
    incomingToken.current = "";
    version.current++;
    inspection.current?.abort();
    finishLink();
    invite.current = "";
    if (!hasDemoAccount) {
      rememberWalletReturn(data.code, "own");
      location.reload();
      return;
    }
    open("menu");
    setMessage("Your own demo is ready.");
  }
  const act = async (action: string, value = "", next?: Panel) => {
    if (inFlight.current || copying.current) return;
    const deadline = AbortSignal.timeout(8000);
    const startedWithInvite = incomingToken.current;
    inFlight.current = true;
    version.current++;
    inspection.current?.abort();
    setOperation("action");
    if (action === "join") {
      setJoinError("");
      rememberIncoming(value, null);
    }
    setError("");
    setPairingError(null);
    setMessage("");
    setCopied(null);
    try {
      if (action === "cancel") {
        cancelAttempt.current = demo?.waitingId;
        value = demo?.waitingId ?? "expired";
      }
      if (action === "ack") value = noticeReceipt(current.current?.notice);
      if (action === "leave" || action === "home") value = demo?.membershipId ?? "expired";
      const data = await command(action, value, deadline, action === "join" ? demo?.membershipId : undefined);
      if (data.registered) return showRegisteredAccount();
      if (!data.code) throw Error("Reopen your demo and try again.");
      const latestInvite = linkInAddress() || incomingToken.current;
      const acceptingOwnDemo = action === "ack" && panel === "join";
      if (latestInvite && latestInvite !== startedWithInvite && (acceptingOwnDemo || ["join", "leave", "home"].includes(action))) {
        // The wallet has switched. A router refresh of the original text can
        // put its old fragment back in the address before the new one is inspected.
        incomingToken.current = latestInvite;
        rememberIncoming(latestInvite);
        setPanel("opening");
        const address = new URL(location.href);
        address.hash = new URLSearchParams({ "demo-invite": latestInvite }).toString();
        history.replaceState(history.state, "", address.href);
        location.reload();
        return;
      }
      if (acceptingOwnDemo) {
        update(data, action);
        if (!data.guest && !data.canReturnHome && !data.notice) keepOwnDemo(data);
        return;
      }
      if (data.membershipChanged) {
        if (action === "join") {
          rememberIncoming(value, data.membershipId);
          update(data);
          setPanel("join");
          setJoinError(changedJoinMessage(data.code, data.sharedCode ?? offer));
          return;
        }
        if (!latestInvite) setPanel("menu");
        update(data);
        if (!data.notice) setMessage("This device is now using demo " + data.code + ".");
        return;
      }
      if (action === "join" || action === "leave" || (action === "home" && panel === "join")) {
        incomingToken.current = "";
        finishLink();
        invite.current = "";
      }
      if (action === "cancel" && data.waiting) setPanel("wait");
      else if (action !== "deny" || next !== undefined) setPanel(next ?? "menu");
      update(data, action, panel === "join" && (action === "leave" || action === "home"));
      if (action === "revoke") setMessage(data.sharing ? "Your earlier link ended. Your new sharing link is active." : "Guest sharing ended.");
      if (action === "leave")
        setMessage(
          demo?.guest ? "You left the shared wallet. Your own demo is ready · " + data.code + "." : "Your own demo is ready.",
        );
      if (action === "home") setMessage("You’re back in your original demo wallet · " + data.code + ".");
      if (action === "allow" && !incomingToken.current) setMessage(deviceConnectedMessage);
      if (action === "ack") chip.current?.focus({ preventScroll: true });
    } catch (e) {
      if (action === "join" && incomingToken.current !== startedWithInvite) return;
      const timedOut = deadline.aborted;
      // Read the actual membership again. The change may already have completed.
      if (timedOut) setAttempt(n => n + 1);
      if (e instanceof InviteEnded) {
        invitationPanel.current = "invite-ended";
        setPanel("invite-ended");
      }
      else if (action === "allow" || action === "deny") {
        setPairingError({ request: value, message: demoConnectionError(e, "Couldn’t confirm your device choice. Check your connection and try again.") });
      } else if ((e instanceof TypeError || timedOut) && (action === "request" || action === "cancel")) {
        setError(action === "request" ? "Couldn’t confirm your connection request. Check your connection and try again." :
          "Couldn’t confirm the cancellation. Check your connection and try again.");
      } else if ((e instanceof TypeError || timedOut) && action === "ack") {
        setError("Couldn’t dismiss this notice. Check your connection and try again.");
      } else if (action === "join") {
        setJoinError(demoConnectionError(e, "Couldn’t confirm you joined. Check your connection and try again."));
      } else setError(demoConnectionError(e, "Couldn’t confirm the change. Check your connection and try again."));
    } finally {
      inFlight.current = false;
      setOperation(null);
    }
  };
  const open = (next: Panel) => {
    if (next === "end") reviewedSharing.current = demo?.sharingId ?? null;
    setError("");
    setMessage("");
    setCopied(null);
    setPanel(next);
  };
  const transientPanel = ["menu", "share", "device", "entry", "wait", "approve", "end", "tip"].includes(panel);
  const toolsHref = useSyncExternalStore(subscribeToToolsLocation,
    () => transientPanel && !authPage ? location.href : "", () => "");
  const resolvePairing = (next: Panel) => {
    if (panel === "approve") void act("deny", demo?.pending ?? "", next);
    else if (panel === "wait") void act("cancel", "", next);
    else return false;
    return true;
  };
  const dismissPanel = () => {
    if (changingDemo) return true as const;
    if (resolvePairing("")) {
      return true as const;
    }
    close();
  };
  const endPanelHistory = useDialogBack(transientPanel && !authPage, dismissPanel, changingDemo, true, false, "personal-demo-tools", () => {
    const saved = !panel && !signedIn && !authPage && !collapsed && !incomingToken.current && current.current && savedToolsPage(current.current);
    if (saved) {
      originChip.current = saved === "share" ? togetherChip.current : chip.current;
      setCode("");
      open(saved);
    }
  }, toolsHref);
  const roomCode = demo?.code, roomGuest = demo?.guest;
  useLayoutEffect(() => {
    if (!roomCode || !transientPanel || !history.state?.[toolsStep] || authPage || signedIn) return;
    if (isToolsPage(panel)) {
      return rememberDemoReview(toolsStep, "demoToolsPage", { panel, code: roomCode, guest: roomGuest, path: location.pathname + location.search });
    }
    // Once a tool becomes a connection or sharing decision, only its live
    // state can reopen it. Never replay a decision from browser history.
    if (history.state.demoToolsPage) history.replaceState({ ...history.state, demoToolsPage: null }, "");
  }, [roomCode, roomGuest, panel, transientPanel, authPage, signedIn, toolsHref]);
  const dismissOnEscape = useEffectEvent(dismissPanel);
  useEffect(() => {
    if (!panel) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && !document.querySelector(blockingDemoModal)) dismissOnEscape();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [panel, close]);
  async function copy(personal: boolean) {
    if (inFlight.current || copying.current || (personal && !demo)) return;
    const request = new AbortController();
    copying.current = request;
    const context = copyContext.current;
    const stillHere = () => copying.current === request && copyContext.current === context;
    version.current++;
    setOperation("copy");
    setCopied(null);
    setMessage("");
    setError("");
    const timeout = personal ? setTimeout(() => request.abort(new DOMException("Timed out", "TimeoutError")), 8000) : undefined;
    const payload = personal
      ? command(demo?.guest ? "forward" : "share", demo?.sharingScope ?? (demo?.guest ? demo.code : ""), request.signal).then(async (prepared) => {
          const token = prepared.token;
          // The host can end sharing while the response from this tap is in transit.
          const data = token && stillHere() && !prepared.registered
            ? await command("inspect", token, request.signal) : prepared;
          if (!stillHere()) throw Error("This demo link is no longer available.");
          if (data.registered) {
            showRegisteredAccount();
            throw Error("You’re signed in to your Zero Loss account.");
          }
          if (!token || data.code !== demo?.code || data.sharedCode !== data.code || data.guest !== demo?.guest) {
            throw Error("This demo link is no longer available.");
          }
          version.current++;
          update(data);
          return site + "#demo-invite=" + token;
        })
      : Promise.resolve(site);
    try {
      let didCopy = false;
      // WebKit needs clipboard access within the initiating tap even while
      // the server is preparing a new guest link.
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        try {
          await navigator.clipboard.write([
            new ClipboardItem({
              "text/plain": payload.then((url) => new Blob([url], { type: "text/plain" })),
            }),
          ]);
          didCopy = true;
        } catch {}
      }
      const url = await payload;
      if (!stillHere()) return;
      if (!didCopy)
        try {
          await navigator.clipboard.writeText(url);
          didCopy = true;
        } catch {}
      if (!didCopy && stillHere()) {
        const field = document.createElement("textarea");
        field.value = url;
        field.style.cssText = "position:fixed;opacity:0";
        document.body.append(field);
        field.select();
        try {
          didCopy = document.execCommand("copy");
        } catch {
        } finally {
          field.remove();
        }
      }
      if (stillHere()) setCopied({ personal, manual: didCopy ? null : url });
    } catch (e) {
      if (stillHere()) setError(demoConnectionError(e, "Couldn’t copy the link. Check your connection and try again."));
    } finally {
      clearTimeout(timeout);
      if (copying.current === request) {
        copying.current = null;
        setOperation(null);
      }
    }
  }
  const startPrivateDemo = useEffectEvent(() => {
    if (current.current?.guest) void act("leave");
  });
  const openTryTogether = useEffectEvent(() => {
    if (signedIn || changingDemo || panel === "opening" || panel === "join") return;
    collapseTabs(false);
    if (!resolvePairing("share")) open("share");
  });
  useEffect(() => {
    window.addEventListener(OPEN_PRIVATE_DEMO, startPrivateDemo);
    window.addEventListener(OPEN_TRY_TOGETHER, openTryTogether);
    return () => {
      window.removeEventListener(OPEN_PRIVATE_DEMO, startPrivateDemo);
      window.removeEventListener(OPEN_TRY_TOGETHER, openTryTogether);
    };
  }, []);
  if (authPage || signedIn && panel !== "registered-invite" ||
      (!demo && !error && panel !== "opening" && panel !== "invite-ended" && panel !== "registered-invite")) return null;
  // The first wallet replaces the public account shell. Only offer the controls
  // once a tap or partially entered device code can survive that handoff.
  if (demo && !registered && !hasDemoAccount && switchingRoom && (!panel || panel === "menu")) {
    return <div data-demo-wallet-starting data-shared-demo={watchingSharedDemo || undefined} />;
  }
  const openMenu = () => {
    if (!panel) retryDismissal();
    if (panel) dismissPanel();
    else if (!demo && error) setPanel("menu");
    else
      open(
        demo?.notice?.kind === "ended" && dismissedNotice.current?.receipt !== noticeReceipt(demo.notice)
          ? "ended"
          : demo?.pending
            ? "approve"
            : demo?.waiting
              ? "wait"
              : "menu",
      );
  };
  const title = {
    menu: "Demo tools",
    opening: "Opening your friend’s demo…",
    share: "Try Zero Loss together",
    device: "Continue on your desktop",
    entry: "Enter your other device’s code",
    wait: "Waiting for your other device",
    approve: "Connect your other device?",
    join: "Join demo " + offer + "?",
    end: demo && demo.guests > 1 ? "End sharing for all " + demo.guests + " guests?" : "End guest sharing?",
    "invite-ended": "This sharing link is no longer available.",
    "registered-invite": "Join your friend’s demo",
    ended: "Your friend ended sharing",
    tip: "Your demo code is " + demo?.code,
  }[panel || "menu"];
  const visibleError = panel === "approve" && pairingError && pairingError.request === demo?.pending
    ? pairingError.message : panel === "join" && joinError ? joinError : error;
  const decisionPending = ["opening", "invite-ended", "join", "entry", "end", "ended", "approve", "wait"].includes(panel);
  const showConnectionPaused = connectionPaused && (watchingSharedDemo || hasDemoAccount);
  return (
    <div className={styles.dock} data-personal-demo-tools data-shared-demo={watchingSharedDemo || undefined}
      data-demo-wallet-starting={!signedIn && !hasDemoAccount && !busy || undefined}>
      {demo && hasDemoAccount && !signedIn && (
        <SharedDemoView
          key={demo.code + (resumedRoom === demo.code ? ":resume" : "")}
          code={demo.code}
          standby={!watchingSharedDemo && !demo.sharing}
          canLeadInitially={!demo.guest && demo.notice?.kind !== "connected"}
          following={watchingSharedDemo}
          followExistingView={demo.guest || demo.paired || demo.notice?.kind === "connected" || resumedRoom === demo.code}
          onShortfall={(kind, cents) => showFunds("Your friend needs " + money(cents) + " more to " + (kind === "entry" ? "enter this prize." : "complete this purchase."))}
          view={demo.view}
          paused={connectionPaused || decisionPending || switchingRoom && (demo.paired || demo.guest)}
          blockHistoryHandoff={decisionPending}
          onFundingReview={amount => showFunds("Your friend selected " + money(amount) + " in demo funds.")}
          onEntrySelection={(quantity, totalCents) => showFunds("Your friend selected " + quantity + (quantity === 1 ? " entry" : " entries") + " · " + money(totalCents) + " total")}
          send={sendView}
          readRoomView={readRoomView}
        />
      )}
      <div className={styles.anchor}>
        {demo && !signedIn && <button ref={togetherChip} type="button" disabled={changingDemo || switchingRoom || panel === "join" || panel === "opening"} className={styles.together} aria-label={collapsed ? "Expand demo tabs" : "Try together"} aria-expanded={!collapsed && panel === "share"} onClick={event => {
          originChip.current = event.currentTarget;
          if (collapsed) collapseTabs(false);
          else if (panel === "share") close();
          else if (!resolvePairing("share")) open("share");
        }}><LinkIcon />{!collapsed && "Try together"}</button>}
        {!signedIn && <button
          ref={chip}
          className={styles.chip}
          type="button"
          disabled={switchingRoom || changingDemo}
          aria-label={collapsed ? "Expand demo tabs" : undefined}
          onClick={event => {
            originChip.current = event.currentTarget;
            if (collapsed) collapseTabs(false);
            else if (panel === "share") open("menu");
            else openMenu();
          }}
          aria-expanded={Boolean(panel) && panel !== "share"}
          aria-controls="personal-demo-panel"
        >
          <LinkIcon />
          {!collapsed && <span>{showConnectionPaused ? "Connection paused" : demo?.guest ? "Shared demo" : "Demo"} · <b ref={digits}>{demo?.code ?? "…"}</b></span>}
        </button>}
        {!panel && fundsNotice && <div role="status" className={styles.fundsNotice}>{fundsNotice}</div>}
        {panel && (
          <section
            ref={tip}
            id="personal-demo-panel"
            onKeyDown={containDialogTab}
            data-account-footer={panel === "menu" || panel === "share" ? "" : undefined}
            className={panel === "tip" ? styles.tip : [styles.panel, panel === "share" && styles.sharePanel].filter(Boolean).join(" ")}
            aria-label={title}
            aria-busy={changingDemo || undefined}
            tabIndex={panel === "tip" ? -1 : undefined}
          >
            <div className={styles.heading}>
              <h2>{title}</h2>
              <button
                type="button"
                aria-label={panel === "tip" ? "Close demo explanation" : "Close demo tools"}
                disabled={changingDemo}
                onClick={dismissPanel}
              >
                ×
              </button>
            </div>
            {panel === "tip" && (
              <>
                <p>
                  <strong>
                    We give you a demo number so you can try Zero Loss without sharing your name, email
                    address, or phone number.
                  </strong>
                </p>
                <p>
                  {demo?.guest ? (
                    "This code belongs to the demo you share with your friend. You both see the same funds and prizes."
                  ) : (
                    <>
                      Your demo funds, prizes, and purchase options are saved automatically. Tap the white{" "}
                      <b>Demo</b> box to switch devices or share with a friend.
                    </>
                  )}
                </p>
                <button onClick={close}>Got it</button>
              </>
            )}
            {panel === "share" && demo && <>
              {demo.guest ? (
                <button className={styles.forwardLink} type="button" disabled={busy} onClick={() => void copy(true)}>
                  Copy the link your friend texted you
                  <small>Anyone you send this to can join this demo.</small>
                </button>
              ) : <>
                <p>Share your link to demo <b>{demo.code}</b>. Anyone who joins can follow you around the site and use the same demo wallet.</p>
                <button type="button" disabled={busy} onClick={() => void copy(true)}>Copy demo link to {desktop ? "email" : "text"}</button>
              </>}
              <p>Showing someone around? Pause between steps so everyone can follow along.</p>
            </>}
            {panel === "menu" && demo && (
              <>
                {showConnectionPaused ? <p role="status">Connection paused · Reconnecting</p> : demo.guest ? (
                  <p className={styles.status}>
                    You and your friend follow the same shopping pages and share this demo wallet.
                  </p>
                ) : (
                  demo.guests > 0 && <p>{demo.guests === 1 ? "Your guest can" : "Your guests can"} follow your taps and use your shared demo wallet.</p>
                )}
                <div className={styles.choices}>
                  <button className={styles.explain} type="button" disabled={busy} onClick={() => showTip(true)}>
                    Try without signing up<small>See how it works</small>
                  </button>
                  {demo.guest ? (
                    <button disabled={busy} onClick={() => void act("leave")}>
                      Start my own demo
                    </button>
                  ) : (
                    <>
                      <button disabled={busy} onClick={() => void copy(false)}>
                        Copy website link
                      </button>
                      <button
                        disabled={changingDemo}
                        onClick={() => {
                          setCode("");
                          open(desktop ? "entry" : "device");
                        }}
                      >
                        {desktop ? "Enter code from my phone" : "Use on my desktop"}
                      </button>
                      <button disabled={busy} onClick={() => void copy(true)}>
                        Share my demo with a friend<small>Follow each other’s taps and use the same wallet.</small>
                      </button>
                    </>
                  )}
                </div>
                {demo.canReturnHome && <button type="button" disabled={busy} onClick={() => void act("home")}>Return to my original demo</button>}
                {!demo.guest && demo.sharing && (
                  <div className={styles.manage}>
                    <span>{demo.guests > 1 ? demo.guests + " guests have access" : demo.guests === 1 ? "1 guest has access" : "Sharing link active"}</span>
                    <button disabled={changingDemo} onClick={() => open("end")}>End guest sharing</button>
                  </div>
                )}
              </>
            )}
            {panel === "device" && (
              <>
                <p>
                  Your demo code <strong className={styles.number}>{demo?.code}</strong>
                </p>
                <p>
                  On your desktop, open <b>Demo</b> and choose <b>Enter code from my phone</b>. Then approve
                  the connection on this phone.
                </p>
                <button type="button" onClick={() => { setCode(""); open("entry"); }}>Enter a code on this device</button>
              </>
            )}
            {panel === "entry" && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void act("request", code, "wait");
                }}
              >
                <label htmlFor="personal-demo-code" aria-live="polite">
                  {error === invalidCodePaste ? error : "Use the four digits in the white Demo box on your other device."}
                </label>
                {demo && demo.balance > 0 && <p>This device will switch from its {money(demo.balance)} demo wallet to the wallet on your other device. These balances stay separate.</p>}
                {demo && !demo.guest && demo.guests > 0 && <p>Your {demo.guests === 1 ? "guest stays" : demo.guests + " guests stay"} in demo {demo.code}. This device will switch to {code.length === 4 ? "demo " + code : "the other demo"}.</p>}
                <div className={styles.row}>
                  <input
                    id="personal-demo-code"
                    readOnly={changingDemo}
                    value={code}
                    placeholder="4 digits"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={4}
                    onPaste={event => {
                      if (event.currentTarget.readOnly) {
                        event.preventDefault();
                        return;
                      }
                      const text = event.clipboardData.getData("text");
                      const value = text.trim()
                        .replace(/^(?:shared )?demo\s*·\s*/i, "").replace(/[\s-]/g, "");
                      const { selectionStart, selectionEnd } = event.currentTarget;
                      const selectedLength = (selectionEnd ?? 0) - (selectionStart ?? 0);
                      // Let the browser insert a few digits at the caret only if they all fit.
                      if (/^\d{1,3}$/.test(text) && code.length - selectedLength + text.length <= 4) return;
                      event.preventDefault();
                      if (/^\d{4}$/.test(value)) {
                        setCode(value);
                        setError("");
                      } else {
                        setCode("");
                        setError(invalidCodePaste);
                      }
                    }}
                    onChange={e => {
                      setCode(e.target.value.replace(/\D/g, "").slice(0, 4));
                      setError("");
                    }}
                  />
                  <button disabled={busy || code.length !== 4}>Continue</button>
                </div>
              </form>
            )}
            {panel === "wait" && (
              <>
                {demo?.waitingId && <p>Match on both screens: <strong>{pairingLabel(demo.waitingId)}</strong></p>}
                <p>Approve this connection on the device showing that code.</p>
                <button disabled={busy} onClick={() => void act("cancel", "", "entry")}>
                  Cancel
                </button>
              </>
            )}
            {panel === "approve" && (
              <>
                <p>
                  Match <strong>{demo?.pending && pairingLabel(demo.pending)}</strong> on your other device. Approve only if you just entered your code there. It
                  will follow your shopping pages and use the same demo wallet and prizes.
                </p>
                <div className={styles.row}>
                  <button disabled={busy} onClick={() => void act("allow", demo?.pending ?? "")}>
                    Connect device
                  </button>
                  <button disabled={busy} onClick={() => void act("deny", demo?.pending ?? "")}>
                    Decline
                  </button>
                </div>
              </>
            )}
            {panel === "join" && (
              <>
                <p>
                  You and your friend will see each other’s shopping pages and taps, and share the same demo
                  funds and prizes.
                </p>
                {demo && !demo.guest && demo.guests > 0 && (
                  <p>Your {demo.guests === 1 ? "guest will" : `${demo.guests} guests will`} stay in demo {demo.code} and can keep using its wallet.</p>
                )}
                <div className={styles.row}>
                  <button disabled={busy} onClick={() => void act("join", invite.current, "")}>
                    Join your friend’s demo
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => {
                      if (demo?.guest || demo?.canReturnHome) {
                        void act(demo.guest ? "leave" : "home");
                        return;
                      }
                      if (demo?.notice?.kind === "ended") void act("ack");
                      else if (demo) keepOwnDemo(demo);
                    }}
                  >
                    Start my own demo
                  </button>
                </div>
              </>
            )}
            {panel === "end" && (
              <>
                <p>Your own devices stay connected. {demo && demo.guests > 1 ? "Each guest can continue in their own demo." : "Your guest can continue in their own demo."}</p>
                <div className={styles.row}>
                  <button disabled={busy} onClick={() => void act("revoke", reviewedSharing.current ?? "expired")}>
                    End sharing
                  </button>
                  <button disabled={busy} onClick={() => open("menu")}>Keep sharing</button>
                </div>
              </>
            )}
            {panel === "registered-invite" && (
              <>
                <p>You’re signed in to your Zero Loss account. Open this invitation in a private or incognito window to join your friend’s demo and keep this account open here.</p>
                <button type="button" onClick={async () => {
                  const context = ++copyContext.current;
                  const url = location.href;
                  setCopied(null);
                  setMessage("");
                  try {
                    await navigator.clipboard.writeText(url);
                    if (context === copyContext.current) setMessage("Invitation link copied.");
                  } catch {
                    if (context === copyContext.current) setCopied({ personal: true, manual: url });
                  }
                }}>Copy invitation link</button>
              </>
            )}
            {panel === "invite-ended" && (
              <>
                <p>{demo?.guest ? "You’re still sharing demo " + demo.code + "." : demo?.paired ? "Your devices are still connected to the same demo wallet." : demo?.guests ? "Your guests are still connected to your demo wallet." : "You can still explore Zero Loss with your own demo wallet."}</p>
                <button type="button" disabled={changingDemo} onClick={close}>{demo?.guest ? "Return to demo " + demo.code : demo && (demo.paired || demo.guests > 0) ? "Continue in demo " + demo.code : "Try Zero Loss on my own"}</button>
                {demo?.guest && <button type="button" disabled={busy} onClick={() => void act("leave")}>Leave shared demo {demo.code}</button>}
              </>
            )}
            {panel === "ended" && demo?.notice && (
              <>
                <p>
                  You’re disconnected from demo <b>{demo.notice.code}</b> and its shared wallet. Its{" "}
                  <b>{money(demo.notice.balance ?? 0)}</b> balance stayed in that wallet.
                </p>
                <p className={styles.status}>
                  Your own demo <b>{demo.code}</b> · <b>{money(demo.balance)}</b>
                </p>
                <button disabled={busy} onClick={() => void act("ack", "", "")}>
                  {demo.balance || demo.revision || demo.guests > 0 || demo.paired ? "Continue with my demo" : "Start my own demo"}
                </button>
              </>
            )}
            {copied?.expired && <p ref={copyFeedback} className={styles.status} role="status">Sharing ended. Your copied demo link has expired.</p>}
            {copied && !copied.expired && (
              <div ref={copyFeedback} className={styles.confirmation} role="status">
                {panel === "registered-invite" ? (
                  <>
                    <strong>Copy your friend’s demo link below.</strong>
                    <strong>Paste it into a private or incognito window to join your friend.</strong>
                  </>
                ) : (
                  <>
                    <strong>
                      {copied.manual
                        ? "Copy the " + (copied.personal ? "personal demo" : "public website") + " link below."
                        : (copied.personal ? demo?.guest ? "Shared demo" : "Personal demo" : "Public website") + " link copied."}
                    </strong>
                    <strong>
                      Paste it into {desktop ? "an email" : "a text"} to{" "}
                      {copied.personal ? "share your demo with a friend." : "share it with anyone."}
                    </strong>
                  </>
                )}
                {copied.manual && (
                  <input
                    aria-label="Link to copy"
                    readOnly
                    value={copied.manual}
                    onFocus={(e) => e.target.select()}
                  />
                )}
              </div>
            )}
            {(panel === "menu" || panel === "share") && demo && <button className={styles.collapse} type="button" disabled={changingDemo} onClick={() => {
              close();
              collapseTabs(true);
            }}>
              <LinkIcon />
              Collapse demo tabs
              <LinkIcon />
            </button>}
            {(panel === "menu" || panel === "share") && demo && !signedIn && (
              <div className={styles.accountFooter} inert={changingDemo}><DemoAccountLinks replace onNavigate={() => {
                endPanelHistory(true);
                setPanel("");
                setCopied(null);
                setMessage("");
                setError("");
              }} /></div>
            )}
            {message && (
              <p className={styles.status} role="status">
                {message}
              </p>
            )}
            {visibleError && !(panel === "entry" && visibleError === invalidCodePaste) && (
              <p className={styles.error} role="alert">
                {visibleError}{" "}
                {(!demo || panel === "opening") && (
                  <button
                    disabled={retryPending}
                    onClick={() => {
                      invite.current = "";
                      setRetryPending(true);
                      setAttempt((n) => n + 1);
                    }}
                  >
                    Try again
                  </button>
                )}
              </p>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
