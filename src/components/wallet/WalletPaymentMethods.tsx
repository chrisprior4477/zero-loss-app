"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useMenuViewport } from "@/components/layout/useMenuViewport";
import { deleteDemoPaymentMethod, readDemoPaymentMethod, saveDemoPaymentMethod } from "@/lib/payments/actions";
import { AccountReadRetryButton } from "@/components/account/AccountReadRetryButton";
import { useDialogBack } from "@/components/account/useDialogBack";
import { restoreDialogTrigger } from "@/components/account/dialog-keyboard";
import { DEMO_CARD_FIXTURES, demoCardFixture, type DemoCard, type DemoCardToken } from "@/lib/payments/demo-card";
import { DeleteCardToast } from "./DeleteCardToast";
import { DemoCardArtwork } from "./DemoCardArtwork";
import { MobileCardCamera } from "./MobileCardCamera";
import { WalletCardEditor, walletBalanceHref, fundingCardEditorId, openWalletPanel, revealWalletSection, savedCardEditPrefix } from "./WalletCardEditor";
import walletStyles from "./wallet-overview.module.css";
import styles from "./wallet-payments.module.css";

const emptyCards: DemoCard[] = [];
function revealMethods() { revealWalletSection("payment-methods", "payment-methods", true, true); }
export function WalletPaymentMethods({ savedCards = emptyCards, displayName, enabled, unavailable = false, initialSection, walletId, shoppingHref = "/", checkoutReturn }: { shoppingHref?: string; checkoutReturn?: { href: string; label?: string }; initialSection?: "methods" | "card"; savedCards?: DemoCard[]; displayName?: string; enabled: boolean; unavailable?: boolean; walletId?: string }) {
  const router = useRouter();
  const mobile = useMenuViewport() === "mobile";
  const [cards, setCards] = useState(savedCards);
  const [panelHash, setPanelHash] = useState("");
  const [message, setMessage] = useState("");
  const [missingCardToken, setMissingCardToken] = useState<string | null>(null);
  const missingCard = !unavailable && missingCardToken !== null && !cards.some(card => card.token === missingCardToken);
  const missingCardNotice = useRef<HTMLParagraphElement>(null);
  const [defaultError, setDefaultError] = useState<{ token: DemoCardToken; message: string } | null>(null);
  const defaultErrorId = useId();
  const failedControl = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleteMessage, setDeleteMessage] = useState("");
  const deleteRevision = useRef<string | undefined>(undefined);
  const [deleting, setDeleting] = useState<DemoCardToken | null>(null);
  const [deleteDeadline, setDeleteDeadline] = useState<number>();
  const lastDeleteReview = useRef<{
    token: DemoCardToken;
    revision?: string;
    walletId?: string;
    deadline: number;
    origin: { control: HTMLButtonElement; href: string; top: number };
  } | null>(null);
  const [preview, setPreview] = useState<{ walletId?: string; token?: DemoCardToken }>({});
  const lastPreview = useRef<{ walletId?: string; token?: DemoCardToken }>({});
  const previewKey = walletId ? `zero-loss-wallet-card-preview:${walletId}` : null;
  const expanded = preview.walletId === walletId ? preview.token : undefined;
  useEffect(() => {
    if (!previewKey) return;
    try {
      const token = demoCardFixture(sessionStorage.getItem(previewKey))?.token;
      // Hydrate the read-only preview from this wallet's tab state.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPreview({ walletId, token });
    } catch { /* The preview can always be opened manually. */ }
  }, [previewKey, walletId]);
  function selectPreview(token?: DemoCardToken) {
    if (token) lastPreview.current = { walletId, token };
    setPreview({ walletId, token });
    if (previewKey) try {
      if (token) sessionStorage.setItem(previewKey, token);
      else sessionStorage.removeItem(previewKey);
    } catch { /* The preview still works for this visit. */ }
  }
  const [lastSavedCards, setLastSavedCards] = useState(savedCards);
  if (savedCards !== lastSavedCards) { setLastSavedCards(savedCards); setCards(savedCards); }
  useLayoutEffect(() => {
    const review = lastDeleteReview.current;
    if (!review || unavailable || cards.some(card => card.token === review.token)) return;
    lastDeleteReview.current = null;
    if (deleting) {
      // A companion removed the reviewed card. Re-adding its sample must require a fresh choice.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDeleting(null);
      setMissingCardToken(review.token);
    }
  }, [cards, deleting, unavailable]);
  function showDeleteReview(card: DemoCard, deadline: number) {
    deleteRevision.current = card.revision;
    setDeleteDeadline(deadline);
    setDeleteMessage("");
    setDeleting(card.token);
  }
  function openDeleteReview(card: DemoCard, control: HTMLButtonElement) {
    const deadline = Date.now() + 30_000;
    lastDeleteReview.current = {
      token: card.token, revision: card.revision, walletId, deadline,
      origin: { control, href: window.location.href, top: window.scrollY },
    };
    showDeleteReview(card, deadline);
  }
  function dismissDeleteReview() {
    setDeleting(null);
    const review = lastDeleteReview.current;
    if (!mobile || !review) return;
    const { control, href, top } = review.origin;
    const restore = () => {
      if (lastDeleteReview.current !== review || !control.isConnected || window.location.href !== href || document.querySelector("dialog[open]")) return;
      const active = document.activeElement;
      if (active !== document.body && active !== control && active?.id !== "payment-methods") return;
      control.focus({ preventScroll: true });
      window.scrollTo({ top, behavior: "instant" });
    };
    requestAnimationFrame(restore);
    window.setTimeout(restore, 100);
  }
  useDialogBack(mobile && Boolean(deleting), dismissDeleteReview, busy, true, false, "saved-card-delete", () => {
    const saved = lastDeleteReview.current;
    if (!saved || !mobile || !enabled || unavailable || busy || saved.walletId !== walletId || saved.deadline <= Date.now()) return;
    const card = cards.find(candidate => candidate.token === saved.token && candidate.revision === saved.revision);
    if (card && saved.origin.href === window.location.href) showDeleteReview(card, saved.deadline);
  });
  const availableToken = DEMO_CARD_FIXTURES.find(fixture => !cards.some(card => card.token === fixture.token))?.token;
  const cameraToken = availableToken ?? cards[0]?.token ?? DEMO_CARD_FIXTURES[0].token;
  const isEdit = panelHash.startsWith(savedCardEditPrefix);
  const savedCard = isEdit ? cards.find(card => card.token === panelHash.slice(savedCardEditPrefix.length)) : undefined;
  const isAdd = panelHash === "#wallet-add-card";
  const editorToken = isAdd ? availableToken : savedCard?.token;
  const panelOpen = isEdit || isAdd || panelHash === "#payment-methods";
  function focusPreview(token: DemoCardToken) {
    restoreDialogTrigger(document.getElementById(`saved-card-preview-${token}`), true);
  }
  const endPreviewStep = useDialogBack(Boolean(expanded && panelHash === "#payment-methods"), () => {
    if (!expanded) return;
    selectPreview();
    focusPreview(expanded);
  }, false, false, false, "saved-card-preview", () => {
    const saved = lastPreview.current;
    if (saved.walletId === walletId && saved.token && cards.some(card => card.token === saved.token)) selectPreview(saved.token);
  });
  function closePreview(token: DemoCardToken) {
    endPreviewStep();
    selectPreview();
    focusPreview(token);
  }
  function showMethods() { openWalletPanel("#payment-methods"); }
  function addCard() {
    setMessage("");
    if (availableToken) {
      openWalletPanel("#wallet-add-card");
      return;
    }
    const firstEdit = document.getElementById(`edit-saved-card-${cards[0]?.token}`);
    if (firstEdit) {
      firstEdit.focus({ preventScroll: true });
      revealWalletSection(firstEdit.id);
    }
  }
  useEffect(() => {
    let lastSyncedHref = "";
    const sync = (initial = false) => {
      if (window.location.pathname !== "/account/wallet") return;
      let hash = window.location.hash;
      if (initial && initialSection && !hash.startsWith(savedCardEditPrefix) && !["#balance", "#add-funds", "#funding-amount", "#payment-methods", "#wallet-add-card", "#transactions", `#${fundingCardEditorId}`].includes(hash)) {
        hash = initialSection === "card" ? "#wallet-add-card" : "#payment-methods";
        window.history.replaceState(null, "", hash);
      }
      const previousHash = lastSyncedHref ? new URL(lastSyncedHref).hash : "";
      lastSyncedHref = window.location.href;
      if (hash.startsWith(savedCardEditPrefix)) setMissingCardToken(null);
      setPanelHash(hash);
      if (hash === "#payment-methods" && previousHash.startsWith(savedCardEditPrefix)) {
        const editId = `edit-saved-card-${previousHash.slice(savedCardEditPrefix.length)}`;
        requestAnimationFrame(() => restoreDialogTrigger(document.getElementById(editId), true));
      }
      else if (hash === "#payment-methods") revealMethods();
      else if (hash === "#wallet-add-card" || hash.startsWith(savedCardEditPrefix)) revealWalletSection("wallet-card-editor", "wallet-card-editor", true);
      // WalletOverview owns the balance landing. A late card-panel mount
      // must not pull a companion away from the restored transaction.
      else if (hash === "#add-funds") revealWalletSection("add-funds");
    };
    const click = (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(anchor instanceof HTMLAnchorElement) || anchor.target && anchor.target !== "_self") return;
      const url = new URL(anchor.href);
      if (url.origin !== window.location.origin || url.pathname !== window.location.pathname || url.search !== window.location.search || !["#balance", "#add-funds", "#payment-methods", "#wallet-add-card"].includes(url.hash)) return;
      if (event.defaultPrevented) return;
      event.preventDefault();
      openWalletPanel(url.hash);
    };
    // A confirmation can close on Back without changing the wallet destination.
    const onPop = () => { if (window.location.href !== lastSyncedHref) sync(); };
    const onHash = () => sync();
    sync(true); window.addEventListener("hashchange", onHash); window.addEventListener("popstate", onPop); document.addEventListener("click", click, true);
    return () => { window.removeEventListener("hashchange", onHash); window.removeEventListener("popstate", onPop); document.removeEventListener("click", click, true); };
  }, [initialSection]);
  useLayoutEffect(() => {
    if (!panelOpen) return;
    if (editorToken) { revealWalletSection("wallet-card-editor", "wallet-card-editor", true); return; }
    if ((isEdit || isAdd) && !unavailable) {
      // Handle a card that disappeared while this browser URL was selected.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (isEdit) setMissingCardToken(panelHash.slice(savedCardEditPrefix.length));
      openWalletPanel("#payment-methods", window.history.state, true);
    }
    revealMethods();
  }, [panelOpen, panelHash, editorToken, isEdit, isAdd, unavailable]);
  useEffect(() => {
    if (missingCard && panelHash === "#payment-methods") {
      requestAnimationFrame(() => missingCardNotice.current?.focus({ preventScroll: true }));
    }
  }, [missingCard, panelHash]);
  useEffect(() => {
    if (busy || !defaultError) return;
    if (document.activeElement === document.body) failedControl.current?.focus();
  }, [busy, defaultError]);
  async function setDefault(card: DemoCard, control: HTMLInputElement) {
    const value = control.checked;
    failedControl.current = control;
    const reportError = (message: string) => setDefaultError({ token: card.token, message });
    setBusy(true); setMessage(""); setDefaultError(null);
    if (!card.revision) { reportError("Refresh your saved cards before changing the default."); setBusy(false); router.refresh(); return; }
    const data = new FormData(); if (walletId) data.set("walletId", walletId); data.set("paymentMethod", card.token); data.set("makeDefault", String(value));
    data.set("cardRevision", card.revision);
    try {
      const result = await saveDemoPaymentMethod({ status: "idle" }, data).catch(() => null);
      if (result?.status === "error") {
        reportError(result.message);
        if (result.stale) router.refresh();
        return;
      }
      let saved = result?.status === "succeeded" ? result.card : undefined;
      if (result?.status === "succeeded") setMessage(result.message);
      else {
        const latest = await readDemoPaymentMethod(card.token, walletId).catch(() => null);
        if (latest?.status !== "loaded" || latest.card?.isDefault !== value) {
          reportError("We couldn’t confirm your preference. Check your saved cards before trying again.");
          router.refresh();
          return;
        }
        saved = latest.card;
        setMessage("Your default card preference was saved.");
      }
      setCards(current => current.map(item => item.token === card.token
        ? saved ?? { ...item, isDefault: value }
        : value ? { ...item, isDefault: false } : item));
      router.refresh();
    }
    finally { setBusy(false); }
  }
  async function removeCard(token: DemoCardToken) {
    setBusy(true);
    setDeleteMessage("");
    try {
      const result = await (deleteRevision.current ? deleteDemoPaymentMethod(token, deleteRevision.current, walletId) : walletId ? deleteDemoPaymentMethod(token, undefined, walletId) : deleteDemoPaymentMethod(token));
      if (result.status !== "succeeded") { setDeleteMessage(result.message); return; }
      setMessage(result.message);
      const index = cards.findIndex(card => card.token === token);
      const remaining = cards.filter(card => card.token !== token);
      setCards(remaining);
      if (expanded === token) selectPreview();
      setDeleting(null);
      const next = remaining[Math.min(index, remaining.length - 1)];
      requestAnimationFrame(() => restoreDialogTrigger(
        document.getElementById(next ? "edit-saved-card-" + next.token : "payment-methods-title"), true));
      router.refresh();
    } catch { setDeleteMessage("Could not confirm the card was removed. Refresh before trying again."); }
    finally { setBusy(false); }
  }
  async function refreshDeletion(token: DemoCardToken) {
    setBusy(true);
    try {
      const latest = await readDemoPaymentMethod(token, walletId);
      if (latest.status === "loaded" && latest.card === null) {
        setCards(current => current.filter(card => card.token !== token));
        if (expanded === token) selectPreview();
        setDeleting(null);
        setMessage("The card was removed.");
        router.refresh();
        return false;
      }
      if (latest.status !== "loaded" || !latest.card?.revision) {
        setDeleteMessage("We couldn’t verify this card. Close this review and refresh your saved cards.");
        return false;
      }
      deleteRevision.current = latest.card.revision;
      const review = lastDeleteReview.current;
      if (review?.token === token) lastDeleteReview.current = { ...review, revision: latest.card.revision, deadline: Date.now() + 30_000 };
      setDeleteMessage("");
      return true;
    } catch {
      setDeleteMessage("We couldn’t verify this card. Try again when your connection returns.");
      return false;
    } finally { setBusy(false); }
  }
  function acceptSavedCard(card: DemoCard) {
    setCards(current => [...current.filter(item => item.token !== card.token).map(item => ({ ...item, isDefault: card.isDefault ? false : item.isDefault, isDepositDefault: card.isDepositDefault ? false : item.isDepositDefault })), card]);
    setMessage(`${demoCardFixture(card.token)?.issuer} •••• ${card.lastFour} saved. Your wallet balance has not changed.`);
    router.refresh();
  }
  return <section id="payment-methods" hidden={!panelOpen} className={`${walletStyles.ticketPanel} ${walletStyles.funding} ${styles.panel}`} aria-label="Payment methods">
    {checkoutReturn ? <Link href={checkoutReturn.href} className="font-bold underline">← {checkoutReturn.label ?? "Back to checkout"}</Link> : null}
    {unavailable ? <p role="alert">Your saved payment methods couldn’t be loaded. <AccountReadRetryButton label="Retry saved cards" className="font-bold underline" /></p> : null}
    {editorToken ? <WalletCardEditor walletId={walletId} key={panelHash + editorToken} token={editorToken} savedCard={savedCard} displayName={displayName} disabled={!enabled || unavailable} onAddCard={isEdit && availableToken ? addCard : undefined} onCancel={() => {
      const target = isEdit ? `edit-saved-card-${editorToken}` : "wallet-add-card-trigger";
      openWalletPanel("#payment-methods", window.history.state, true);
      requestAnimationFrame(() => restoreDialogTrigger(document.getElementById(target), true));
    }} onSaved={(card, source) => {
      if (source === "camera" || !isEdit || card.token !== editorToken) showMethods();
      acceptSavedCard(card);
    }} /> : <>
      <h2 id="payment-methods-title" tabIndex={-1}>Payment methods</h2><p>Your saved cards, ready when you need them.</p>
      {missingCard ? <p ref={missingCardNotice} tabIndex={-1} role="status">This saved card is no longer available. {cards.length ? "Choose a card from your payment methods." : "Use Add Card to continue."}</p> : null}
      {message ? <p role="status" className={styles.notice}>{message}</p> : null}
      <div id="payment-methods-controls">
      {!availableToken && enabled && !unavailable ? <p className={styles.notice}><span>All five sample cards are saved. Choose a saved card to edit.</span>{" "}The camera here updates the {demoCardFixture(cameraToken)?.issuer} card ending {demoCardFixture(cameraToken)?.lastFour}.</p> : null}
        <div className={`${styles.actions} ${styles.pairedActions} ${styles.cardEntryActions}`}><button type="button" id="wallet-add-card-trigger" className={styles.primary} disabled={!enabled || unavailable || busy} onClick={() => addCard()}>{availableToken ? "Add Card" : "Choose saved card"}</button><MobileCardCamera walletId={walletId} token={cameraToken} savedCard={cards.find(card => card.token === cameraToken)} displayName={displayName} disabled={!enabled || unavailable || busy} onSaved={acceptSavedCard} /></div>
      </div>
      <div className={styles.cards}>{cards.map(card => {
        const cardLabel = `${demoCardFixture(card.token)?.issuer ?? "Sample card"} ending ${card.lastFour}`;
        return <article key={card.token} className={styles.card} aria-label={`Saved card ${card.lastFour}`} onKeyDown={event => {
          if (event.key !== "Escape" || event.defaultPrevented || expanded !== card.token || deleting || document.querySelector("dialog[open]")) return;
          event.preventDefault();
          closePreview(card.token);
        }}>
        <strong>{demoCardFixture(card.token)?.issuer}</strong><p>Sample card •••• {card.lastFour}{card.isDepositDefault ? " · Deposit default" : ""}</p>
        <label className={styles.choice}><input type="checkbox" checked={card.isDefault} aria-label={`Use ${cardLabel} as my default payment method`} disabled={!enabled || unavailable || busy} aria-describedby={defaultError?.token === card.token ? defaultErrorId : undefined} onChange={event => void setDefault(card, event.currentTarget)} />Use as my default payment method</label>
        {defaultError?.token === card.token ? <p id={defaultErrorId} role="alert" className={styles.notice}>{defaultError.message}</p> : null}
        <div className={`${styles.actions} ${styles.cardActions}`}><button type="button" className={styles.secondary} disabled={!enabled || unavailable || busy} id={`edit-saved-card-${card.token}`} aria-label={`Edit ${cardLabel}`} onClick={() => openWalletPanel(savedCardEditPrefix + card.token)}>Edit</button><button type="button" id={`saved-card-preview-${card.token}`} aria-label={`${expanded === card.token ? "Hide card" : "See card"}: ${cardLabel}`} className={styles.secondary} aria-expanded={expanded === card.token} aria-controls={`saved-art-${card.token}`} onClick={event => {
          if (expanded === card.token) {
            closePreview(card.token);
            return;
          }
          selectPreview(card.token);
          if (mobile) {
            event.currentTarget.focus({ preventScroll: true });
            revealWalletSection(event.currentTarget.id);
          }
        }}>{expanded === card.token ? "Hide card" : "See card"}</button><button type="button" className={styles.danger} aria-label={`Delete Card: ${cardLabel}`} disabled={!enabled || unavailable || busy} onClick={event => openDeleteReview(card, event.currentTarget)}>Delete Card</button></div>
        <div id={`saved-art-${card.token}`} hidden={expanded !== card.token} className={styles.artwork}><DemoCardArtwork token={card.token} artwork={card.artwork} /></div>
        {deleting === card.token ? <DeleteCardToast key={card.token} parentHistory mobileCard={mobile ? `${demoCardFixture(card.token)?.issuer ?? "Sample card"} •••• ${card.lastFour}` : undefined} busy={busy} message={deleteMessage} initialDeadline={deleteDeadline} onUndo={dismissDeleteReview} onReview={() => refreshDeletion(card.token)} onDelete={() => void removeCard(card.token)} /> : null}
      </article>;
      })}</div>
      {!unavailable && !enabled ? <p>Payment method changes are unavailable for this wallet.</p> : !unavailable && !cards.length ? <p>No saved cards yet. Add a card to get started.</p> : null}
      <div className={`${styles.actions} ${styles.pairedActions}`}><Link href={walletBalanceHref} scroll={false} className={styles.secondary}>Back to wallet</Link><Link data-demo-journey-link href={shoppingHref} className={styles.confirm}>Continue Shopping</Link></div>
    </>}
  </section>;
}
