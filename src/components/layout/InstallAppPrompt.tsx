"use client";

import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { usePersonalDemoGuest } from "./PersonalDemoSession";
import popupStyles from "./responsive-popup.module.css";

const DISMISS_KEY = "zeroloss-install-prompt-dismissed-at";
const DISMISS_FOR_MS = 7 * 24 * 60 * 60 * 1000;
export const INSTALL_APP_REQUEST_EVENT = "zero-loss-request-install";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

type ManualInstall = "ios" | "safari" | null;

function recentlyDismissed() {
  try {
    const dismissedAt = Number(window.localStorage.getItem(DISMISS_KEY) ?? 0);
    return Date.now() - dismissedAt < DISMISS_FOR_MS;
  } catch { return false; }
}

function rememberDismissal() {
  try { window.localStorage.setItem(DISMISS_KEY, String(Date.now())); }
  catch { /* Closing the suggestion must work even when storage is unavailable. */ }
}

function isStandalone() {
  const navigatorWithStandalone = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia("(display-mode: standalone)").matches || navigatorWithStandalone.standalone === true;
}

function manualInstallPlatform(): ManualInstall {
  const userAgent = navigator.userAgent;
  const isiOS = /iPad|iPhone|iPod/.test(userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (isiOS) return "ios";

  const isDesktopSafari = /Safari/.test(userAgent) && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS/.test(userAgent);
  return isDesktopSafari ? "safari" : null;
}

export function InstallAppPrompt() {
  const pathname = usePathname();
  const { guest } = usePersonalDemoGuest();
  const sharingGuest = useEffectEvent(() => guest === true);
  const deferredPrompt = useRef<BeforeInstallPromptEvent | null>(null);
  const dismissedThisVisit = useRef(false);
  const [canPrompt, setCanPrompt] = useState(false);
  const [manualPlatform, setManualPlatform] = useState<ManualInstall>(null);
  const [interacted, setInteracted] = useState(false);
  const [dismissed, setDismissed] = useState(true);
  const [showInstructions, setShowInstructions] = useState(false);
  const [explicitRequest, setExplicitRequest] = useState(false);
  const [alreadyInstalled, setAlreadyInstalled] = useState(false);
  const nativePromptPending = useRef(false);
  const installedThisVisit = useRef(false);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [installing, setInstalling] = useState(false);

  const offerInstall = useCallback(async () => {
    if (nativePromptPending.current) return;
    const prompt = deferredPrompt.current;
    if (!prompt) {
      setExplicitRequest(true);
      setShowInstructions(true);
      return;
    }
    nativePromptPending.current = true;
    setInstalling(true);
    deferredPrompt.current = null;
    setCanPrompt(false);
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === "dismissed") {
        rememberDismissal();
        dismissedThisVisit.current = true;
      }
      setDismissed(true);
      setExplicitRequest(false);
    } catch {
      setExplicitRequest(true);
      setShowInstructions(true);
    } finally {
      nativePromptPending.current = false;
      setInstalling(false);
    }
  }, []);

  useEffect(() => {
    const initialize = window.setTimeout(() => {
      setDismissed(dismissedThisVisit.current || recentlyDismissed());
      setManualPlatform(manualInstallPlatform());
      setAlreadyInstalled(installedThisVisit.current || isStandalone());
    }, 0);

    const noteInteraction = (event: Event) => {
      if (sharingGuest() || (event.target instanceof Element && event.target.closest("[data-personal-demo-tools]"))) return;
      setInteracted(true);
      stopWatchingInteraction();
    };
    const stopWatchingInteraction = () => {
      window.removeEventListener("click", noteInteraction);
      window.removeEventListener("keydown", noteInteraction);
    };
    const capturePrompt = (event: Event) => {
      event.preventDefault();
      deferredPrompt.current = event as BeforeInstallPromptEvent;
      setCanPrompt(true);
      setShowInstructions(false);
    };
    const noteInstalled = () => {
      installedThisVisit.current = true;
      setAlreadyInstalled(true);
      deferredPrompt.current = null;
      setCanPrompt(false);
      setDismissed(true);
    };
    const requestInstall = () => {
      if (nativePromptPending.current) return;
      setExplicitRequest(true);
      dismissedThisVisit.current = false;
      setInteracted(true);
      setDismissed(false);
      setManualPlatform(manualInstallPlatform());

      if (installedThisVisit.current || isStandalone()) {
        setAlreadyInstalled(true);
        setShowInstructions(true);
        return;
      }

      void offerInstall();
    };

    window.addEventListener("click", noteInteraction);
    window.addEventListener("keydown", noteInteraction);
    window.addEventListener("beforeinstallprompt", capturePrompt);
    window.addEventListener("appinstalled", noteInstalled);
    window.addEventListener(INSTALL_APP_REQUEST_EVENT, requestInstall);

    return () => {
      window.clearTimeout(initialize);
      stopWatchingInteraction();
      window.removeEventListener("beforeinstallprompt", capturePrompt);
      window.removeEventListener("appinstalled", noteInstalled);
      window.removeEventListener(INSTALL_APP_REQUEST_EVENT, requestInstall);
    };
  }, [offerInstall]);

  const dismiss = () => {
    rememberDismissal();
    dismissedThisVisit.current = true;
    setDismissed(true);
    setExplicitRequest(false);
    setShowInstructions(false);
  };

  const onAccountForm = pathname === "/login" || pathname === "/signup" || pathname === "/forgot-password" || pathname === "/reset-password" || pathname === "/auth/recovery";
  const visible = explicitRequest || (guest !== true && !onAccountForm && interacted && !dismissed && !alreadyInstalled && (canPrompt || manualPlatform !== null));
  useEffect(() => {
    if (!explicitRequest || !showInstructions) return;
    const previous = document.activeElement;
    const frame = requestAnimationFrame(() => closeButton.current?.focus({ preventScroll: true }));
    return () => {
      cancelAnimationFrame(frame);
      if (previous instanceof HTMLElement && previous.isConnected && previous !== document.body) previous.focus({ preventScroll: true });
    };
  }, [explicitRequest, showInstructions]);
  if (!visible) return null;

  const instructions = alreadyInstalled
    ? "Zero Loss is already installed on this device."
    : manualPlatform === "ios"
      ? "On iPhone or iPad, tap the Share button, then choose Add to Home Screen."
      : manualPlatform === "safari"
        ? "In Safari, open the File menu and choose Add to Dock."
        : "Installation is unavailable in this browser right now. You can bookmark Zero Loss for quick access.";

  return (
    <aside aria-label="Install Zero Loss" aria-live="polite" onKeyDown={event => {
      if (event.key === "Escape") { event.preventDefault(); dismiss(); }
    }} className={`${popupStyles.notice} ${!explicitRequest ? popupStyles.installSuggestion : ""} fixed inset-x-3 bottom-3 z-[110] mx-auto max-w-[430px] rounded-2xl border border-cyan-200/35 bg-[#03172f]/95 p-4 shadow-[0_18px_55px_rgba(0,0,0,.55),inset_0_1px_0_rgba(255,255,255,.12)] backdrop-blur-xl sm:inset-x-auto sm:bottom-5 sm:right-5 sm:mx-0`}>
      <div className="flex items-start gap-3">
        <Image src="/icons/zeroloss-icon-64.png" alt="" width={44} height={44} className="h-11 w-11 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-extrabold text-white">Install Zero Loss</p>
          <p className="mt-1 text-[12px] leading-5 text-white/70">{showInstructions ? instructions : "Keep Zero Loss one tap away on this device."}</p>
        </div>
        <button ref={closeButton} type="button" onClick={dismiss} aria-label="Dismiss install suggestion" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-xl text-white/60 hover:bg-white/8 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300">×</button>
      </div>
      {!showInstructions && (
        <div className="mt-3 flex justify-end gap-2">
          <button type="button" onClick={dismiss} className="min-h-10 rounded-lg px-4 text-[12px] font-bold text-white/65 hover:bg-white/8 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300">Not now</button>
          <button type="button" disabled={installing} onClick={offerInstall} className="min-h-10 rounded-lg bg-[#087feb] px-5 text-[12px] font-extrabold text-white shadow-[0_8px_20px_rgba(8,127,235,.3)] hover:bg-[#1692ff] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-200">Install</button>
        </div>
      )}
    </aside>
  );
}
