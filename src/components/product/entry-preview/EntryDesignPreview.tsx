"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { DemoProduct } from "@/lib/catalog/demo-products";
import { availabilityStatus, type OfferingAvailability } from "@/lib/catalog/availability";
import { entryDesigns, entryDesignHref, type EntryDesign } from "@/lib/catalog/entry-designs";
import { freeEntryHref, productBrowseReturnLabel } from "@/lib/catalog/product-return";
import { WalletRollerPicker } from "@/components/wallet/WalletRollerPicker";
import { EntryUndoCountdown } from "@/components/product/EntryUndoCountdown";
import { ShareIcon } from "@/components/product/ShareIcon";
import quantityStyles from "@/components/product/entry-quantity-ticket.module.css";
import styles from "./entry-design-preview.module.css";

type Overlay = "compare" | "reward" | "details" | "extra" | "balance" | "share" | "confirm" | null;
type Step = "entry" | "funding" | "saved";
const money = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const banks = [
  { value: "boa", label: "Bank of America", detail: "Sample card •••• 4242" },
  { value: "discover", label: "Discover", detail: "Sample card •••• 5556" },
  { value: "capital", label: "Capital One", detail: "Sample card •••• 1881" },
  { value: "wells", label: "Wells Fargo", detail: "Sample card •••• 0002" },
  { value: "chase", label: "Chase", detail: "Sample card •••• 0010" },
];
const amounts = [10, 25, 50, 75, 100, 200, 300, 400, 500, 700, 1000].map(amount => ({ value: String(amount), label: `$${amount.toLocaleString()}` }));

function PreviewPopup({ title, children, onClose, wide = false }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  const surface = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    close.current?.focus({ preventScroll: true });
    function keys(event: KeyboardEvent) {
      if (event.defaultPrevented || document.querySelector('[role="radiogroup"]')) return;
      if (event.key === "Escape") { event.preventDefault(); onClose(); }
      if (event.key !== "Tab") return;
      const controls = Array.from(surface.current?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),summary,[tabindex="0"]') ?? []).filter(control => control.getClientRects().length);
      const first = controls[0], last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
    document.addEventListener("keydown", keys);
    return () => {
      document.removeEventListener("keydown", keys);
      document.documentElement.style.overflow = overflow;
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [onClose]);
  return createPortal(<div className={styles.backdrop} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={surface} role="dialog" aria-modal="true" aria-labelledby={titleId} className={`${styles.popup} ${wide ? styles.wide : ""}`}>
      <button ref={close} type="button" aria-label="Close preview popup" className={styles.close} onClick={onClose}>×</button>
      <h2 id={titleId}>{title}</h2>{children}
    </div>
  </div>, document.body);
}

/** Deliberately contains no account actions. Six proposals can be compared without charging or writing entries. */
export function EntryDesignPreview({ product, design, browseHref, initialBalance, availability }: {
  product: DemoProduct; design: EntryDesign; browseHref: string; initialBalance: number; availability: OfferingAvailability | null;
}) {
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [step, setStep] = useState<Step>("entry");
  const [balance, setBalance] = useState(initialBalance);
  const [quantity, setQuantity] = useState(1);
  const [favorite, setFavorite] = useState(false);
  const [explained, setExplained] = useState(false);
  const [remember, setRemember] = useState(false);
  const [message, setMessage] = useState("");
  const [imageIndex, setImageIndex] = useState(0);
  const [funded, setFunded] = useState(false);
  const [bank, setBank] = useState("boa");
  const [amount, setAmount] = useState("25");
  const [custom, setCustom] = useState("");
  const [seconds, setSeconds] = useState(30);
  const anchor = useRef<HTMLDivElement>(null);
  const enterButton = useRef<HTMLButtonElement>(null);
  const deadline = useRef(0);
  const designName = entryDesigns[design - 1].name;
  const current = availabilityStatus(availability?.capacity ?? product.capacity, availability?.sold ?? product.sold);
  const sold = availability?.sold ?? product.sold;
  const priceCents = availability?.entryPriceCents ?? Math.round(product.entryPrice * 100);
  const total = quantity * priceCents;
  const depositDollars = custom ? Number(custom) : Number(amount);
  const validDeposit = (!custom || /^\d+$/.test(custom)) && Number.isSafeInteger(depositDollars * 100) && depositDollars >= 1 && Number.isSafeInteger(balance + depositDollars * 100);
  const image = product.gallery[imageIndex];
  const closePopup = useCallback(() => setOverlay(null), []);
  const browseUrl = new URL(browseHref, "https://zeroloss.local");
  browseUrl.searchParams.set("entryDesign", String(design));
  const browsePreviewHref = browseUrl.pathname === "/browse" ? browseUrl.pathname + browseUrl.search + "#more-groceries" : browseHref;

  useEffect(() => {
    const target = anchor.current;
    if (!target) return;
    let frame = 0;
    // Header height changes after hydration and across saved phone header layouts.
    const align = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => target.scrollIntoView({ block: "start", behavior: "instant" })); };
    align();
    const header = document.querySelector("header");
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(align);
    if (header) observer?.observe(header);
    const stop = window.setTimeout(() => observer?.disconnect(), 1800);
    return () => { cancelAnimationFrame(frame); clearTimeout(stop); observer?.disconnect(); };
  }, [step]);

  const complete = useCallback(() => {
    setBalance(value => Math.max(0, value - total));
    setOverlay(null); setStep("saved");
  }, [total]);
  useEffect(() => {
    if (overlay !== "confirm") return;
    const timer = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((deadline.current - Date.now()) / 1000));
      setSeconds(left);
      if (left === 0) complete();
    }, 250);
    return () => clearInterval(timer);
  }, [complete, overlay]);

  function addEntry() {
    setMessage("");
    if (!explained) { setOverlay("extra"); return; }
    setQuantity(value => Math.min(current.remaining, value + 1));
  }
  function startEntry() {
    if (balance < total) { setOverlay("balance"); return; }
    setSeconds(30); deadline.current = Date.now() + 30000; setOverlay("confirm");
  }
  function startFunding() { setOverlay(null); setStep("funding"); setMessage(""); }
  function addFunds() {
    if (!validDeposit) { setMessage("Only whole dollar amounts are accepted for deposits."); return; }
    setBalance(value => value + depositDollars * 100);
    setFunded(true); setStep("entry"); setMessage(`${money(depositDollars * 100)} added to this preview wallet. Your entries are ready to confirm.`);
    requestAnimationFrame(() => enterButton.current?.focus({ preventScroll: true }));
  }
  return <div className={styles.page}>
    <div ref={anchor} id="entry-design" className={styles.anchor} />
    {step !== "entry" ? <div className={styles.previewLabel}><span>DESIGN PREVIEW · {design}/6</span><button type="button" onClick={() => setOverlay("compare")}>{designName} ⌄</button></div> : null}
    {step === "entry" ? <section className={styles.board} data-design={design} aria-label={`${designName} entry page`} style={{ "--availability": current.color, "--filled": `${current.percentFilled}%` } as CSSProperties}>
      <div className={styles.nav}><Link href={browsePreviewHref}>← {productBrowseReturnLabel(browseHref)}</Link><button type="button" onClick={() => setOverlay("compare")}>{design}/6 · {designName} ⌄</button></div>
      <div className={styles.media}>
        <button type="button" className={styles.imageButton} onClick={() => setOverlay("details")} aria-label={`View pictures of ${product.title}`}><Image src={image.src} alt={image.alt} fill priority sizes="(max-width:767px) 90vw, 450px" className={styles.productImage} /></button>
        <button type="button" className={styles.favorite} aria-label={`${favorite ? "Remove" : "Add"} ${product.title} ${favorite ? "from" : "to"} preview favorites`} aria-pressed={favorite} onClick={() => setFavorite(value => !value)}>{favorite ? "♥" : "♡"}</button>
        {product.gallery.length > 1 ? <div className={styles.dots}>{product.gallery.map((picture, index) => <button type="button" key={picture.src + index} aria-label={`Show image ${index + 1}`} aria-pressed={imageIndex === index} onClick={() => setImageIndex(index)} />)}</div> : null}
      </div>
      <div className={styles.heading}><span>{product.category}</span><h1>{product.title}</h1></div>
      <button type="button" className={styles.share} onClick={() => setOverlay("share")}><ShareIcon name="share" /><span>Share this item</span></button>
      <button type="button" className={styles.reward} onClick={() => setOverlay("reward")}><span>Prize: <strong>${product.value.toLocaleString()} {product.retailer} digital gift card</strong></span><span aria-hidden="true">⌄</span></button>
      <div className={styles.price}><strong>{money(priceCents)}</strong><span>per entry</span></div>
      <div className={styles.progress}>
        <div className={styles.progressLabels}><strong>{current.remaining.toLocaleString()} left</strong><span>{current.label}</span></div>
        <div className={styles.track}><span /></div>
        <small>{sold.toLocaleString()} entries · One selected when the pool fills.</small>
      </div>
      <div className={`${styles.quantity} ${quantityStyles.ticket}`}>
        <span>Add extra entries</span><div><button type="button" aria-label="Remove one entry" disabled={quantity === 1} onClick={() => setQuantity(value => Math.max(1, value - 1))}>−</button><output aria-label="Selected entries">{quantity}</output><button type="button" aria-label="Add one entry" disabled={quantity >= current.remaining} onClick={addEntry}>+</button></div>
      </div>
      <p className={styles.terms}>Each {money(priceCents)} entry stands alone. If not selected, its payment stays with this {product.retailer} offering as its own completion option. Entries and completion options never combine.</p>
      <button type="button" className={styles.reset} onClick={() => { setExplained(false); setRemember(false); setMessage("Entry toast reset. Tap + to show it again."); }}>Reset Entry Toast</button>
      <div className={styles.action}><button ref={enterButton} type="button" className={`${styles.enter} ${funded ? styles.fundingCue : ""}`} disabled={!current.remaining} onClick={startEntry}>{current.remaining ? `Enter for ${money(total)}` : "No entries remaining"}</button></div>
      <div className={styles.wallet}><span>Preview wallet <strong>{money(balance)}</strong></span><button type="button" onClick={startFunding}>Add funds</button></div>
      <div className={styles.more}><button type="button" onClick={() => setOverlay("details")}>Product details</button><Link href={freeEntryHref(product.slug, browseHref)}>Enter without a purchase ↗</Link></div>
      <p className={styles.simulation}>Design walkthrough only. No funds or entries are saved.</p>
    </section> : step === "funding" ? <section className={`${styles.funding} ${styles.surface}`}>
      <button type="button" className={styles.back} onClick={() => setStep("entry")}>← Back to {product.retailer}</button>
      <h1>Add funds</h1><p>You’ll return to <strong>{product.title}</strong> with your {quantity} {quantity === 1 ? "entry" : "entries"} selected.</p>
      <div className={styles.fundTools}><button type="button" className={styles.blue} onClick={() => setMessage("This walkthrough uses the supplied sample cards. Choose one below.")}>Add Card</button><button type="button" className={styles.orange} onClick={() => setMessage("Camera and saved-card behavior stay as they are on the regular site. Choose a sample card for this design walkthrough.")}>Use camera</button></div>
      <WalletRollerPicker label="Current card in use" placeholder="Choose a card" options={banks} value={bank} onChange={setBank} />
      <WalletRollerPicker label="Amount (USD)" placeholder="Choose an amount" options={amounts} value={amount} onChange={value => { setAmount(value); setCustom(""); }} />
      <label className={styles.custom}>Add specific amount (USD)<input aria-label="Add specific amount (USD)" inputMode="numeric" value={custom} onChange={event => setCustom(event.target.value)} placeholder="Enter a whole-dollar amount" /></label>
      <button type="button" className={styles.enter} onClick={addFunds}>Add {validDeposit ? money(depositDollars * 100) : "funds"} to preview wallet</button>
      <p className={styles.simulation}>Simulated walkthrough. No card is charged.</p>
      <div className={styles.fundTools}><button type="button" onClick={() => setStep("entry")}>Back to prize</button><Link href={browsePreviewHref}>Continue shopping</Link></div>
    </section> : <section className={`${styles.saved} ${styles.surface}`}>
      <span className={styles.savedBadge}>PREVIEW ENTRY CONFIRMED</span><h1>You’re entered.</h1>
      <div className={styles.resultProduct}><Image src={product.gallery[0].src} alt="" width={100} height={80} /><h2>{product.title}</h2></div>
      <p>{quantity} separate {quantity === 1 ? "entry" : "entries"} · {money(total)} from this preview wallet.</p>
      <div className={styles.savedSummary}>Preview balance <strong>{money(balance)}</strong></div>
      <p>This shows the handoff only. The regular entry flow still opens the saved result in My Activity.</p>
      <button type="button" className={styles.enter} onClick={() => { setStep("entry"); setFunded(false); setQuantity(1); }}>Try this version again</button>
      <Link className={styles.secondary} href="/entry-designs">Compare all six versions</Link>
      <p className={styles.simulation}>Your actual wallet, activity, and ticket counts are unchanged.</p>
    </section>}
    {message ? <div className={styles.feedback} role="status"><span>{message}</span><button type="button" aria-label="Dismiss preview message" onClick={() => setMessage("")}>×</button></div> : null}
    <div className={styles.after}><Link href="/entry-designs">Compare all six designs</Link><p>Testing the page layout and return position. The regular deployment is unchanged.</p></div>

    {overlay ? <PreviewPopup title={overlay === "compare" ? "Choose a version" : overlay === "reward" ? "What you receive" : overlay === "details" ? "Product details" : overlay === "extra" ? "How extra chances work" : overlay === "balance" ? "Sorry, you don’t have enough to enter." : overlay === "share" ? "Share this item" : "Confirm your entry"} onClose={closePopup} wide={overlay === "extra"}>
      {overlay === "compare" ? <>
        <div className={styles.choices}>{entryDesigns.map(option => <Link key={option.id} aria-current={option.id === design ? "page" : undefined} href={entryDesignHref(product.slug, option.id, browseHref, balance ? "funded" : "empty")}><strong>{option.id}. {option.name}</strong><small>{option.note}</small></Link>)}</div>
        <p>Preview wallet</p><div className={styles.fundTools}><button type="button" onClick={() => { setBalance(0); setFunded(false); setOverlay(null); }}>Empty · $0</button><button type="button" onClick={() => { setBalance(2500); setFunded(false); setOverlay(null); }}>Funded · $25</button></div>
        <p className={styles.simulation}>These scenarios do not change your actual balance.</p>
      </> : overlay === "reward" ? <>
        <p className={styles.rewardValue}>${product.value.toLocaleString()} {product.retailer} digital gift card</p>
        <p>If you win or complete your purchase, find your gift card in Gift Cards &amp; Rewards. Use it online or in store where accepted, subject to {product.retailer}’s terms.</p>
        <p>{/gift card/i.test(product.title) ? "This gift card is not Playable Balance or withdrawable cash." : `Zero Loss does not ship the ${product.title} directly.`}</p>
        <button type="button" className={styles.secondary} onClick={closePopup}>Back to entry</button>
      </> : overlay === "details" ? <>
        <div className={styles.detailImage}><Image src={image.src} alt={image.alt} width={400} height={210} /></div>
        <h3>{product.title}</h3><p>{product.summary}</p>
        <ul>{product.highlights.map(highlight => <li key={highlight}>{highlight}</li>)}</ul>
        <a className={styles.textLink} href={product.sourceUrl} target="_blank" rel="noreferrer">View {product.sourceLabel} ↗</a>
        <button type="button" className={styles.secondary} onClick={closePopup}>Back to entry</button>
      </> : overlay === "extra" ? <div className={styles.extraLayout}>
        <Image src="/account/extra-entry-explainer-seamless-neon.jpg" alt="How extra chances work: each entry is a separate chance and never combines into one discount" width={390} height={498} className={styles.explainer} />
        <div><p>Each extra entry is a separate chance. Entry payments never combine into a larger discount.</p><p>A non-selected entry has its own optional 30-day right to complete this offering. One {money(priceCents)} entry leaves {money(Math.max(0, product.value * 100 - priceCents))} to complete one purchase.</p>
          <label className={styles.check}><input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)} />I understand how extra entries work.</label>
          <button type="button" disabled={!remember} className={styles.enter} onClick={() => { setExplained(true); setQuantity(value => Math.min(current.remaining, value + 1)); setOverlay(null); }}>I understand — save my choice</button>
          <p className={styles.simulation}>Explanation preference applies only to this preview.</p>
        </div>
      </div> : overlay === "balance" ? <>
        <p>Please add more funds.</p><div className={styles.balanceFacts}><span>{quantity} {quantity === 1 ? "entry" : "entries"}<strong>{money(total)}</strong></span><span>Preview balance<strong>{money(balance)}</strong></span></div>
        <p>Add <strong>{money(Math.max(0, total - balance))}</strong> more to continue. No entries have been placed.</p>
        <button type="button" className={styles.enter} onClick={startFunding}>Add funds</button><button type="button" className={styles.secondary} onClick={closePopup}>Keep browsing</button>
      </> : overlay === "share" ? <>
        <div className={styles.resultProduct}><Image src={product.gallery[0].src} alt="" width={90} height={70} /><h3>{product.title}</h3></div>
        <p>Share this prize with your people.</p><button type="button" className={styles.enter} onClick={async () => { try { await navigator.clipboard.writeText(window.location.href); setMessage("Preview link copied."); setOverlay(null); } catch { setMessage("Select and copy the link from your browser’s address bar."); } }}>Copy preview link</button>
        <p className={styles.simulation}>The existing Crew sharing flow stays unchanged.</p>
      </> : <>
        <div className={styles.confirmSummary}><div><strong>{quantity} {quantity === 1 ? "entry" : "entries"} for {money(total)}</strong><p>{product.title}</p></div><EntryUndoCountdown seconds={seconds} /></div>
        <p>{money(total)} will be taken from this preview wallet. Undo returns you to the entry controls.</p>
        <div className={styles.fundTools}><button type="button" onClick={closePopup}>Undo entry</button><button type="button" className={styles.enter} onClick={complete}>Confirm entry</button></div>
        <p className={styles.simulation}>Walkthrough only. No account records are created.</p>
      </>}
    </PreviewPopup> : null}
  </div>;
}
