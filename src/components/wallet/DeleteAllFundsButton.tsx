"use client";

import { usePersonalDemoGuest, usePersonalDemoSession } from "@/components/layout/PersonalDemoSession";

import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { restoreDialogTrigger } from "@/components/account/dialog-keyboard";
import { useDialogBack } from "@/components/account/useDialogBack";
import { useRouter } from "next/navigation";
import { checkDemoBalanceClear, clearDemoBalance, previewDemoBalanceClear } from "@/lib/wallet/demo-balance-actions";
import { formatUsdFromCents } from "@/lib/wallet/money";
import { readWalletReset, saveWalletReset } from "@/lib/wallet/reset-recovery";
import styles from "./delete-all-funds-button.module.css";

export function DeleteAllFundsButton({ value, walletId }: { value: string; walletId?: string }) {
  const personal = usePersonalDemoSession();
  const { guest } = usePersonalDemoGuest();
  const router = useRouter();
  const [balanceCents, setBalanceCents] = useState<number | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const [notice, setNotice] = useState("");
  const [pending, startTransition] = useTransition();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const previewAttempt = useRef<AbortController | null>(null);
  const requestKey = useRef<string | null>(null);
  const storageKey = `zero-loss:wallet-reset:${walletId ?? "demo"}:balance`;

  useEffect(() => {
    if (!pending && balanceCents !== null && !dialogRef.current?.open) dialogRef.current?.showModal();
    if (balanceCents === null && !pending && restoreFocus.current) {
      restoreFocus.current = false;
      restoreDialogTrigger(trigger.current);
    }
  }, [balanceCents, pending]);

  useEffect(() => {
    const cancelPreview = (event: KeyboardEvent) => {
      const attempt = previewAttempt.current;
      if (event.key !== "Escape" || event.defaultPrevented || !attempt || attempt.signal.aborted) return;
      event.preventDefault();
      attempt.abort();
      restoreFocus.current = true;
      setNotice("Balance check canceled. No reset was requested.");
    };
    window.addEventListener("keydown", cancelPreview);
    return () => {
      window.removeEventListener("keydown", cancelPreview);
      previewAttempt.current?.abort();
    };
  }, [storageKey]);

  useDialogBack(balanceCents !== null, closeDialog, pending, true, false, "clear-demo-funds", () => { if (value !== "Unavailable") openConfirmation(); });

  function closeDialog() {
    restoreFocus.current = true;
    dialogRef.current?.close();
    setBalanceCents(null);
    if (!uncertain) requestKey.current = null;
    setUncertain(false);
  }

  function openConfirmation() {
    const origin = window.location.href;
    setNotice("");
    const pendingReset = requestKey.current ?? readWalletReset(storageKey);
    if (pendingReset) { requestKey.current = pendingReset; checkBalance(); return; }
    const attempt = new AbortController();
    previewAttempt.current?.abort();
    previewAttempt.current = attempt;
    startTransition(async () => {
      try {
        const preview = await previewDemoBalanceClear();
        if (attempt.signal.aborted || window.location.href !== origin || !trigger.current?.isConnected) return;
        if (preview.status === "error") { setNotice(preview.message); return; }
        if (preview.balanceCents === 0) { setNotice("Your demo Playable Balance is already $0."); return; }
        requestKey.current = crypto.randomUUID();
        setBalanceCents(preview.balanceCents);
      } catch {
        if (!attempt.signal.aborted && window.location.href === origin && trigger.current?.isConnected) {
          setNotice("We couldn’t check your balance. Check your connection and try Delete Funds again. No reset was requested.");
        }
      } finally {
        if (previewAttempt.current === attempt) previewAttempt.current = null;
      }
    });
  }

  function confirmClear() {
    if (balanceCents === null || !requestKey.current || uncertain) return;
    startTransition(async () => {
      saveWalletReset(storageKey, requestKey.current);
      try {
        const result = await clearDemoBalance(balanceCents, requestKey.current!);
        if (result.status === "error") { setNotice(result.message); setUncertain(true); return; }
        saveWalletReset(storageKey, null);
        requestKey.current = null;
        closeDialog();
        setNotice(`${formatUsdFromCents(result.clearedCents)} in demo funds cleared. Your entries, rewards, and wallet history remain.`);
        router.refresh();
      } catch {
        setUncertain(true);
        setNotice("The connection was interrupted. Your reset may already be saved. Check your wallet balance before trying again.");
      }
    });
  }

  function checkBalance() {
    startTransition(async () => {
      try {
        const result = await checkDemoBalanceClear(requestKey.current!);
        if (result.status === "error") { setNotice(result.message); return; }
        saveWalletReset(storageKey, null);
        requestKey.current = null;
        closeDialog();
        setNotice(result.status === "succeeded"
          ? `${formatUsdFromCents(result.clearedCents)} in demo funds cleared. Your entries, rewards, and wallet history remain.`
          : `There’s no record of this reset yet. Your current demo Playable Balance is ${formatUsdFromCents(result.balanceCents)}.`);
        router.refresh();
      } catch { setNotice("We still couldn’t check your balance. Reconnect and check again; no additional reset was requested."); }
    });
  }

  if (personal && guest !== false) return null;
  return <>
    <div className={styles.control}>
      <button type="button" ref={trigger} className={styles.trigger} onClick={openConfirmation} disabled={pending || value === "Unavailable"}>
        {pending && balanceCents === null ? "Checking balance…" : "Delete Funds"}
      </button>
      {notice && balanceCents === null ? <span className={styles.notice} role="status">{notice}</span> : null}
    </div>
    {balanceCents !== null && typeof document !== "undefined" ? createPortal(
      <dialog data-demo-private-review ref={dialogRef} className={styles.dialog} onCancel={event => { event.preventDefault(); if (!pending) closeDialog(); }} aria-labelledby="demo-balance-clear-title" aria-describedby="demo-balance-clear-description">
        <div className={styles.ticket}>
          <h2 id="demo-balance-clear-title">Delete demo funds?</h2>
          <p id="demo-balance-clear-description">This will clear <strong>{formatUsdFromCents(balanceCents)}</strong> from your demo Playable Balance. It will not delete your entries, gift cards, rewards, or wallet history. This does not charge or refund a card.</p>
          <p className={styles.caution}>Funds added or returned after this reset will appear in your wallet normally.</p>
          {notice ? <p role="alert" className={styles.error}>{notice}</p> : null}
          <div className={styles.actions}>
            <button type="button" onClick={closeDialog} disabled={pending} className={styles.cancel}>{uncertain ? "Close" : "Cancel"}</button>
            {uncertain ? <button type="button" onClick={checkBalance} disabled={pending} className={styles.confirm}>{pending ? "Checking…" : "Check wallet reset"}</button>
              : <button type="button" onClick={confirmClear} disabled={pending} className={styles.confirm}>{pending ? "Clearing…" : "Clear demo funds"}</button>}
          </div>
        </div>
      </dialog>, document.body) : null}
  </>;
}
