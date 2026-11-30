"use client";

import popupStyles from "@/components/layout/responsive-popup.module.css";
import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { recordReceivedProduct } from "@/lib/sharing/saved-share-actions";
import { readEntryIntent } from "@/lib/entries/return-intent";
import { authNavigationHref } from "@/lib/auth/entry-return";
import { notifyAccountChanged } from "@/lib/account/account-state-events";
import { readSharedProductReceiving, updateSharedProductReceiving } from "@/lib/sharing/receiving-actions";
import type { SharedProductContext } from "@/lib/sharing/receiving";
import { useDialogBack } from "@/components/account/useDialogBack";
import { usePersonalDemoSession } from "@/components/layout/PersonalDemoSession";
import { rememberFirstProductChoice, takeFirstProductChoice } from "@/lib/personal-demo/first-product-view";
import { revealBelowHeader } from "@/lib/account/landing-position";
import { containDialogTab, restoreDialogTrigger } from "@/components/account/dialog-keyboard";
import styles from "./shared-product-controls.module.css";
export function SharedProductControls({ slug, initial, signedIn, browseReturnHref, saveOnReturn = false, fromSavedShare = false, reviewOnReturn }: { slug: string; initial: SharedProductContext | null; signedIn: boolean; browseReturnHref?: string; saveOnReturn?: boolean; fromSavedShare?: boolean; reviewOnReturn?: "options" | "membership" }) {
  const [saved, setSaved] = useState<{ source: SharedProductContext | null; context: SharedProductContext } | null>(null);
  // Use the action response until the next server snapshot arrives.
  const context = saved?.source === initial ? saved.context : initial;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [reviewSnapshot, setReviewSnapshot] = useState(() => ({ source: initial, receiving: initial?.receiving ?? true, shareBack: initial?.shareBack ?? false }));
  const reviewChoice = reviewSnapshot.source === initial ? reviewSnapshot : { receiving: context?.receiving ?? true, shareBack: context?.shareBack ?? false };
  const [choiceFailed, setChoiceFailed] = useState(false);
  const choiceSubmit = useRef<HTMLButtonElement>(null);
  const [receiveDraft, setReceiveDraft] = useState<boolean | null>(null);
  const [shareBackDraft, setShareBackDraft] = useState<boolean | null>(null);
  const receive = receiveDraft ?? reviewChoice.receiving;
  const shareBack = shareBackDraft ?? reviewChoice.shareBack;
  const saveAttempt = useRef(0);
  const [unconfirmedChoice, setUnconfirmedChoice] = useState<{ receiving: boolean | null; sharing: boolean | null } | null>(null);
  const [dialogKind, setDialogKind] = useState<"leave" | "rejoin" | "options" | null>(() => {
    if (!signedIn || initial?.own || saveOnReturn) return null;
    if (reviewOnReturn === "membership" && initial) return initial.receiving ? "leave" : "rejoin";
    return reviewOnReturn ? "options" : null;
  });
  const membershipChoice = dialogKind === "leave" || dialogKind === "rejoin" ? dialogKind : null;
  const leaving = membershipChoice === "leave";
  const dialog = useRef<HTMLDialogElement>(null);
  const [savingItem, setSavingItem] = useState(false);
  const [legacyCrew, setLegacyCrew] = useState(false);
  const personalDemo = usePersonalDemoSession();
  const [saveFailed, setSaveFailed] = useState(false);
  const statusId = useId();
  const saveTrigger = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!signedIn || !reviewOnReturn) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("reviewShare") !== reviewOnReturn) return;
    url.searchParams.delete("reviewShare");
    window.history.replaceState(window.history.state, "", url);
  }, [signedIn, reviewOnReturn]);
  const previousReview = useRef<typeof dialogKind>(null);
  function closeChoices() {
    rememberFirstProductChoice("crew-options", null);
    setDialogKind(null);
  }
  useDialogBack(Boolean(dialogKind), () => {
    previousReview.current = dialogKind;
    closeChoices();
  }, busy, true, false, "shared-prize-review", () => {
    if ((context && !signedIn) || context?.own) return;
    const review = previousReview.current;
    if (review === "options" || review === "leave" && context?.receiving || review === "rejoin" && context && !context.receiving) setDialogKind(review);
  });
  useEffect(() => {
    if (savingItem || !saveFailed || dialogKind || !saveTrigger.current) return;
    const button = saveTrigger.current;
    if (document.activeElement !== document.body && document.activeElement !== button) return;
    button.focus({ preventScroll: true });
    revealBelowHeader(button);
  }, [dialogKind, saveFailed, savingItem]);
  const router = useRouter();
  const shareParams = new URLSearchParams(initial ? { share: initial.token } : { shared: "1" });
  if (browseReturnHref) shareParams.set("from", browseReturnHref);
  function returnPath() {
    const selection = readEntryIntent();
    const params = new URLSearchParams(shareParams);
    if (selection?.slug === slug) params.set("quantity", String(selection.quantity));
    return `/items/${slug}?${params}`;
  }
  function signIn(review: "options" | "membership") {
    router.push(authNavigationHref("/login", `${returnPath()}&reviewShare=${review}`));
  }
  useEffect(() => {
    if (!signedIn || initial?.own || (fromSavedShare && !saveOnReturn)) return;
    let active = true;
    void recordReceivedProduct(slug, initial?.token ?? null, saveOnReturn).then(result => {
      if (!active) return;
      if (!result.ok) setMessage(result.message); else if (saveOnReturn) router.replace(result.href);
    }).catch(() => { if (active) setMessage("This share could not be saved yet. Please try Save again."); });
    return () => { active = false; };
  }, [slug, initial?.token, initial?.own, signedIn, saveOnReturn, fromSavedShare, router]);
  async function saveItem() {
    rememberFirstProductChoice("crew-note", null);
    if (!signedIn) { router.push(authNavigationHref("/signup", `${returnPath()}&saveShared=1`)); return; }
    if (savingItem) return;
    setSavingItem(true); setMessage(""); setLegacyCrew(false); setSaveFailed(false);
    try {
      const result = await recordReceivedProduct(slug, context?.token ?? null, true);
      if (result.ok) router.push(result.href); else { setMessage(result.message); setSaveFailed(true); }
    } catch { setMessage("This shared item could not be saved. Please try again."); setSaveFailed(true); }
    finally { setSavingItem(false); }
  }
  useEffect(() => {
    if (!signedIn || !initial || initial.own || initial.hasChoice || reviewOnReturn) return;
    let alive = true;
    const attempt = saveAttempt.current;
    void updateSharedProductReceiving(initial.token, true, null, true).then(result => {
      if (!alive || attempt !== saveAttempt.current) return;
      if (result.context) setSaved({ source: initial, context: result.context });
      else setMessage(result.message);
    }).catch(() => { if (alive && attempt === saveAttempt.current) setMessage("Your receiving choice could not be loaded. Please try again."); });
    return () => { alive = false; };
  }, [initial, signedIn, reviewOnReturn]);
  useEffect(() => {
    const element = dialog.current;
    if (!element || !dialogKind) return;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    element.showModal();
    return () => { element.close(); restoreDialogTrigger(trigger); };
  }, [dialogKind]);
  useEffect(() => {
    if (dialogKind && choiceFailed && !busy && (document.activeElement === document.body || document.activeElement === dialog.current)) choiceSubmit.current?.focus();
  }, [dialogKind, choiceFailed, busy]);
  function openChoices() {
    if (!context) {
      rememberFirstProductChoice("crew-note", null);
      rememberFirstProductChoice("crew-options", 1);
    }
    setReviewSnapshot({ source: initial, receiving: context?.receiving ?? true, shareBack: context?.shareBack ?? false });
    setReceiveDraft(null); setShareBackDraft(null);
    setLegacyCrew(false); setSaveFailed(false); setChoiceFailed(false);
    setMessage(unconfirmedChoice ? "Check your previous save before changing these choices." : "");
    setDialogKind("options");
  }
  function reviewMembership() {
    if (!context) {
      rememberFirstProductChoice("crew-note", 1);
      setSaveFailed(false);
      setLegacyCrew(true);
      setMessage("This older link doesn’t identify a Crew.");
    } else if (!signedIn) {
      signIn("membership");
    } else {
      setChoiceFailed(false);
      setDialogKind(context.receiving ? "leave" : "rejoin");
    }
  }
  const restorePublicHelp = useEffectEvent(() => {
    if (takeFirstProductChoice("crew-options", "shared-prize-review")) openChoices();
    else if (takeFirstProductChoice("crew-note")) reviewMembership();
  });
  useEffect(() => {
    if (!personalDemo || initial || signedIn) return;
    const frame = requestAnimationFrame(() => restorePublicHelp());
    return () => cancelAnimationFrame(frame);
  }, [personalDemo, initial, signedIn]);
  async function save(receiving: boolean | null, sharing: boolean | null, checkOnly = false) {
    if (!context || busy || (unconfirmedChoice && !checkOnly)) return;
    if (receiving === null && sharing === null) { setDialogKind(null); return; }
    saveAttempt.current += 1;
    setBusy(true); setChoiceFailed(false); setMessage("");
    try {
      const result = checkOnly ? null : await updateSharedProductReceiving(context.token, receiving, sharing).catch(() => null);
      if (result?.context) {
        setMessage(result.message);
        setSaved({ source: initial, context: result.context });
        setDialogKind(null);
        window.dispatchEvent(new Event("zero-loss-notifications-read"));
        notifyAccountChanged();
        router.refresh();
        return;
      }
      const latest = await readSharedProductReceiving(slug, context.token).catch(() => null);
      setUnconfirmedChoice(latest ? null : { receiving, sharing });
      if (latest) {
        setSaved({ source: initial, context: latest });
        setReviewSnapshot({ source: initial, receiving: latest.receiving, shareBack: latest.shareBack });
        setReceiveDraft(null);
        setShareBackDraft(null);
      }
      if (latest && (receiving === null || latest.receiving === receiving) && (sharing === null || latest.shareBack === sharing)) {
        setDialogKind(null);
        setMessage("Your sharing choices were saved.");
        notifyAccountChanged();
        router.refresh();
      } else {
        setChoiceFailed(true);
        setMessage(latest ? "Your choice wasn’t saved. The current setting is shown." : "We couldn’t confirm your choice. Check the saved setting before retrying.");
      }
    }
    finally { setBusy(false); }
  }
  if (initial?.own) return null;
  const scope = context?.scope ?? "this Crew";
  return <section className={styles.controls} aria-label="Shared item options">
    {context ? <p>Shared by <strong>{context.sender}</strong>{context.demo ? " · Demo share" : context.isGroup ? ` · ${context.scope}` : ""}</p> : <p>A pick shared with you</p>}
    <div className={styles.buttons}>
      {!fromSavedShare ? <button ref={saveTrigger} aria-describedby={saveFailed && !dialogKind ? statusId : undefined} type="button" disabled={savingItem} onClick={() => void saveItem()}>{savingItem ? "Saving…" : "Save to Shared with You"}</button> : null}
      {context || !fromSavedShare ? <button type="button" disabled={busy} onClick={reviewMembership}>{context?.receiving ? `Leave ${scope}` : `${context?.hasChoice ? "Rejoin" : "Join"} ${scope}`}</button> : null}
      <button type="button" onClick={() => { if (context && !signedIn) signIn("options"); else openChoices(); }}>Sharing options</button>
    </div>
    {message && !dialogKind ? <p id={statusId} role="status" className={styles.status}>{message}{legacyCrew ? <> <Link href="/account/crew" className="underline">Open Your Crew</Link></> : null}</p> : null}
    <dialog data-demo-private-review ref={dialog} className={`${styles.dialog} ${popupStyles.dialog}`} onCancel={event => { event.preventDefault(); if (!busy) closeChoices(); }} onKeyDown={containDialogTab} aria-labelledby="shared-choice-heading">
      <div className={styles.heading}><h2 id="shared-choice-heading">{membershipChoice ? `${leaving ? "Leave" : "Rejoin"} ${scope}?` : "Sharing options"}</h2><button type="button" aria-label="Close sharing options" disabled={busy} onClick={closeChoices}>×</button></div>
      {context?.demo ? <p>This demo saves your choices for this sample share only. It does not contact anyone or share your picks.</p> : null}
      {membershipChoice ? <><p>{leaving ? "Stop receiving shares from this Crew or group. Items already sent to you stay in Shared with You, and you can rejoin from this link." : "Receive the picks they share with you again. This does not share your own picks."}</p><button ref={choiceSubmit} className={styles.save} type="button" disabled={busy || !context || Boolean(unconfirmedChoice)} onClick={() => void save(!leaving, null)}>{busy ? "Saving…" : leaving ? "Leave" : "Rejoin"}</button></> : context ? <>
        <label><input type="checkbox" checked={receive} disabled={busy} onChange={e => setReceiveDraft(e.target.checked === reviewChoice.receiving ? null : e.target.checked)} /><span>Receive shared picks from {scope}</span></label>
        <label><input type="checkbox" checked={shareBack} disabled={busy} onChange={e => setShareBackDraft(e.target.checked === reviewChoice.shareBack ? null : e.target.checked)} /><span>Let {context.sender} see picks I choose to share with my Crew</span></label>
        <p>Receiving is separate from sharing. Your private picks and wallet are never shared. Your existing audience settings still apply.</p>
        <button ref={choiceSubmit} className={styles.save} type="button" disabled={busy || Boolean(unconfirmedChoice)} onClick={() => void save(receiveDraft, shareBackDraft)}>{busy ? "Saving…" : "Save choices"}</button>
      </> : <p>This link has no Crew details. <Link href="/account/crew/display#account-settings-sections">Open your sharing preferences →</Link></p>}
      {unconfirmedChoice && <button type="button" className={styles.save} disabled={busy} onClick={() => void save(unconfirmedChoice.receiving, unconfirmedChoice.sharing, true)}>Check saved choices</button>}
      {message ? <p role={choiceFailed ? "alert" : "status"}>{message}</p> : null}
    </dialog>
  </section>;
}
