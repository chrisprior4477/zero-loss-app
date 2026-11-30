"use client";

import { useId, useEffect, useRef, useState } from "react";
import { useDialogBack } from "@/components/account/useDialogBack";
import { DEMO_CARD_COLORS, demoCardFixture, type DemoCard, type DemoCardArtwork as Artwork, type DemoCardToken } from "@/lib/payments/demo-card";
import { cardSaveMatches } from "@/lib/payments/card-save-review";
import { readDemoPaymentMethod, saveDemoPaymentMethod } from "@/lib/payments/actions";
import { DemoCardArtwork } from "./DemoCardArtwork";
import popupStyles from "@/components/layout/responsive-popup.module.css";
import styles from "./mobile-card-camera.module.css";

// Four palette indices per side: no image or readable text survives or is uploaded.
function palette(pixels: Uint8ClampedArray): number[] {
  return [0, 1, 2, 3].map(pixel => {
    let best = 0; let distance = Infinity;
    DEMO_CARD_COLORS.forEach((hex, index) => {
      const rgb = [1, 3, 5].map(start => parseInt(hex.slice(start, start + 2), 16));
      const delta = rgb.reduce((sum, color, channel) => sum + (color - pixels[pixel * 4 + channel]) ** 2, 0);
      if (delta < distance) { best = index; distance = delta; }
    });
    return best;
  });
}

async function sampleColors(file: File): Promise<number[]> {
  if (!file.type.startsWith("image/")) throw new Error("Choose a photo to continue.");
  const url = URL.createObjectURL(file);
  const photo = new Image();
  const canvas = document.createElement("canvas");
  try {
    photo.src = url;
    await photo.decode();
    canvas.width = 2; canvas.height = 2;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Photo preview is unavailable. You can still add a sample card manually.");
    context.drawImage(photo, 0, 0, 2, 2);
    return palette(context.getImageData(0, 0, 2, 2).data);
  } finally { photo.src = ""; canvas.width = 0; canvas.height = 0; URL.revokeObjectURL(url); }
}

export function MobileCardCamera({ token, walletId, savedCard, disabled, displayName, makeDefault = savedCard?.isDefault ?? true, makeDepositDefault = savedCard ? savedCard.isDepositDefault ?? savedCard.isDefault : true, onSaved }: {
  token: DemoCardToken; walletId?: string; savedCard?: DemoCard; disabled?: boolean; displayName?: string; makeDefault?: boolean; makeDepositDefault?: boolean; onSaved: (card: DemoCard) => void;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const captureHeading = useRef<HTMLHeadingElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const guide = useRef<HTMLDivElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const captureVersion = useRef(0);
  const decodingVersion = useRef<number | null>(null);
  const savingRef = useRef(false);
  const reviewedCard = useRef<DemoCard | undefined>(undefined);
  const [cameraToken, setCameraToken] = useState(token);
  const [futureTransactions, setFutureTransactions] = useState(makeDefault);
  const [futureDeposits, setFutureDeposits] = useState(makeDepositDefault);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(false);
  const [cameraStatus, setCameraStatus] = useState<"off" | "starting" | "live">("off");
  const [front, setFront] = useState<number[] | null>(null);
  const [artwork, setArtwork] = useState<Artwork | null>(null);
  const [back, setBack] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState<FormData | null>(null);
  function stopCamera() {
    stream.current?.getTracks().forEach(track => track.stop()); stream.current = null;
    if (video.current) video.current.srcObject = null;
    setCameraStatus("off");
  }
  useEffect(() => {
    function suspend() {
      if (!document.hidden) return;
      captureVersion.current++;
      if (decodingVersion.current !== null) {
        decodingVersion.current = null;
        setBusy(false);
        setError("Photo processing was interrupted. Choose the photo again to continue.");
      }
      stream.current?.getTracks().forEach(track => track.stop()); stream.current = null;
      if (video.current) video.current.srcObject = null;
      setCameraStatus("off");
    }
    document.addEventListener("visibilitychange", suspend);
    return () => {
      // This operation counter must invalidate the latest request, not its mount-time value.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      captureVersion.current++;
      stream.current?.getTracks().forEach(track => track.stop()); document.removeEventListener("visibilitychange", suspend);
    };
  }, []);
  async function startCamera() {
    const version = ++captureVersion.current;
    stopCamera(); setError("");
    if (!navigator.mediaDevices?.getUserMedia) { setError("Live camera isn’t available in this browser. Use your phone’s camera or choose a photo below."); return; }
    setCameraStatus("starting");
    try {
      const cameraStream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" } } });
      if (version !== captureVersion.current || !dialog.current?.open || !video.current) { cameraStream.getTracks().forEach(track => track.stop()); return; }
      stream.current = cameraStream;
      for (const track of cameraStream.getVideoTracks?.() ?? []) {
        track.addEventListener("ended", () => {
          if (version !== captureVersion.current || stream.current !== cameraStream) return;
          captureVersion.current++;
          stopCamera();
          setError("The camera stopped. Restart it or choose a photo below.");
        }, { once: true });
      }
      video.current.srcObject = cameraStream;
      await video.current.play();
      if (version === captureVersion.current) setCameraStatus("live");
    } catch (cause) {
      if (version !== captureVersion.current) return;
      stopCamera();
      setError(cause instanceof DOMException && cause.name === "NotAllowedError"
        ? "Camera access wasn’t allowed. Enable it in your browser’s site settings, or use a photo below."
        : "The live camera couldn’t open. Try again, or use your phone’s camera or a photo below.");
    }
  }
  function reset() { setUncertain(null); captureVersion.current++; decodingVersion.current = null; stopCamera(); setFront(null); setArtwork(null); setBack(false); setBusy(false); setError(""); if (input.current) input.current.value = ""; }
  function close() {
    if (savingRef.current) return true;
    reset();
    dialog.current?.close();
    setOpen(false);
    const opener = trigger.current;
    const page = window.location.href;
    const restore = () => {
      if (opener?.isConnected && window.location.href === page && document.activeElement === document.body) opener.focus({ preventScroll: true });
    };
    const onReturn = () => requestAnimationFrame(restore);
    window.addEventListener("popstate", onReturn, { once: true });
    window.setTimeout(() => window.removeEventListener("popstate", onReturn), 650);
    opener?.focus({ preventScroll: true });
    requestAnimationFrame(restore);
  }
  function openCameraReview(startLive: boolean) {
    if (disabled || saving) return;
    reset();
    reviewedCard.current = savedCard;
    setCameraToken(token);
    setFutureTransactions(makeDefault);
    setFutureDeposits(makeDepositDefault);
    dialog.current?.showModal();
    setOpen(true);
    if (startLive) void startCamera();
  }
  useDialogBack(open, close, saving, true, true, "card-camera-" + id, () => openCameraReview(false));
  useEffect(() => {
    if (open && (front || artwork)) captureHeading.current?.focus();
  }, [open, front, artwork]);
  function acceptColors(colors: number[]) {
    if (front) { setArtwork([...front, ...colors] as Artwork); stopCamera(); }
    else setFront(colors);
  }
  function capturePhoto() {
    const source = video.current;
    const frame = guide.current;
    if (!source?.videoWidth || !source.videoHeight || !frame) { setError("The camera is getting ready. Try taking the photo again."); return; }
    const canvas = document.createElement("canvas"); canvas.width = 2; canvas.height = 2;
    try {
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("No canvas");
      const view = source.getBoundingClientRect(); const crop = frame.getBoundingClientRect();
      const scale = Math.max(view.width / source.videoWidth, view.height / source.videoHeight);
      const x = (source.videoWidth - view.width / scale) / 2 + (crop.left - view.left) / scale;
      const y = (source.videoHeight - view.height / scale) / 2 + (crop.top - view.top) / scale;
      context.drawImage(source, x, y, crop.width / scale, crop.height / scale, 0, 0, 2, 2);
      acceptColors(palette(context.getImageData(0, 0, 2, 2).data)); setError("");
    } catch { setError("That photo wasn’t ready. Try again, or choose a photo below."); }
    finally { canvas.width = 0; canvas.height = 0; }
  }
  async function saveCard() {
    if (!artwork || savingRef.current || disabled || uncertain) return;
    savingRef.current = true; setSaving(true); setError("");
    const fixture = demoCardFixture(cameraToken)!;
    const data = new FormData();
    data.set("paymentMethod", fixture.token);
    if (walletId) data.set("walletId", walletId);
    const saved = reviewedCard.current;
    if (saved?.revision) data.set("cardRevision", saved.revision);
    if (!saved?.revision || futureTransactions !== saved.isDefault) data.set("makeDefault", String(futureTransactions));
    if (!saved?.revision || futureDeposits !== (saved.isDepositDefault ?? saved.isDefault)) data.set("makeDepositDefault", String(futureDeposits));
    data.set("artwork", JSON.stringify(artwork));
    try {
      const result = await saveDemoPaymentMethod({ status: "idle" }, data);
      if (result.status === "pending") setUncertain(data);
      if (result.status !== "succeeded") { setError(result.status === "idle" ? "The card was not saved. Please try again." : result.message); return; }
      const card: DemoCard = result.card ?? { token: fixture.token, lastFour: fixture.lastFour, isDefault: futureTransactions, isDepositDefault: futureDeposits, artwork };
      savingRef.current = false; setSaving(false); close(); onSaved(card);
    } catch {
      setUncertain(data);
      setError("We couldn’t confirm the card save. Check the saved card before retrying.");
    }
    finally { savingRef.current = false; setSaving(false); }
  }
  async function checkCardSave() {
    if (!uncertain || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const latest = await readDemoPaymentMethod(String(uncertain.get("paymentMethod")), walletId);
      if (latest.status !== "loaded") { setError("We still couldn’t check this saved card. Try checking again."); return; }
      setUncertain(null);
      if (latest.card && cardSaveMatches(latest.card, uncertain)) {
        savingRef.current = false;
        close();
        onSaved(latest.card);
      } else {
        reviewedCard.current = latest.card ?? undefined;
        setError("The saved card doesn’t match your changes. Review your choices before saving again.");
      }
    } catch { setError("We still couldn’t check this saved card. Try checking again."); }
    finally { savingRef.current = false; setSaving(false); }
  }
  const cameraLabel = savedCard ? `Use camera to update ${demoCardFixture(token)?.issuer ?? "sample card"} ending ${savedCard.lastFour}` : "Use camera";
  return <>
    <button type="button" ref={trigger} className={styles.trigger} disabled={disabled || saving} aria-label={cameraLabel} title={cameraLabel} onClick={() => openCameraReview(true)}>
      <span className={styles.camera} aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M8 5 9.5 3h5L16 5h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z" /><circle cx="12" cy="13" r="4" /></svg></span><span className={styles.label} aria-hidden="true">Use camera</span>
    </button>
    <dialog data-demo-private-review ref={dialog} className={`${styles.dialog} ${popupStyles.dialog}`} aria-label="Sample card camera" onCancel={event => { event.preventDefault(); close(); }}>
      <button type="button" className={styles.close} disabled={saving} aria-label="Close camera" onClick={close}>×</button>
      <p className={styles.eyebrow}>SAMPLE CARD CAMERA</p>
      <h2 ref={captureHeading} tabIndex={-1}>{artwork ? "Your sample card" : front ? "Now capture the back" : "Capture the front"}</h2>
      {savedCard ? <p><strong>This updates your saved {demoCardFixture(cameraToken)?.issuer} •••• {demoCardFixture(cameraToken)?.lastFour}.</strong> No additional card is added.</p> : null}
      <p>{artwork ? "We recreated the colors with fake details. The original photos are discarded." : front ? "Front captured. Flip your pretend card over and line up the back." : "Use any pretend card—even one drawn on paper. No real bank card needed. Allow camera access when your phone asks."}</p>
      {artwork ? <><p className={styles.issuer}><strong>{demoCardFixture(cameraToken)?.issuer} •••• {demoCardFixture(cameraToken)?.lastFour}</strong></p><DemoCardArtwork token={cameraToken} artwork={artwork} back={back} cardholder={displayName} /><button type="button" className={styles.flip} onClick={() => setBack(value => !value)}>See {back ? "front" : "back"}</button></> : <>
        <div className={styles.viewfinder} aria-label={`Align the ${front ? "back" : "front"} of your pretend card inside the corner guides`}>
          <video ref={video} autoPlay muted playsInline aria-label="Live card camera" />
          <div ref={guide} className={styles.cornerGuide} aria-hidden="true"><i /><i /><i /><i /></div>
          <span className={styles.sideLabel}>{front ? "02 · Back of card" : "01 · Front of card"}</span>
          {cameraStatus !== "live" ? <span className={styles.cameraHint}>{cameraStatus === "starting" ? "Allow camera access on your phone" : "Camera preview"}</span> : null}
        </div>
        <p className={styles.captureNote} role="status">{front ? "Front captured · Back next" : "Line up the front inside the four corners."}</p>
      </>}
      <input ref={input} type="file" accept="image/*" capture="environment" aria-label={front ? "Back of card photo" : "Front of card photo"} hidden style={{ display: "none" }} disabled={busy || saving} onChange={async event => {
        const file = event.currentTarget.files?.[0]; event.currentTarget.value = "";
        if (!file) return;
        if (file.size > 25 * 1024 * 1024) { setError("Choose a photo no larger than 25 MB."); return; }
        const version = ++captureVersion.current;
        decodingVersion.current = version;
        setBusy(true); setError("");
        try {
          const colors = await sampleColors(file);
          if (version !== captureVersion.current) return;
          acceptColors(colors);
        } catch { if (version === captureVersion.current) setError("We couldn’t read that photo. Try a JPG or PNG, or add a sample card manually."); }
        finally { if (version === captureVersion.current) { decodingVersion.current = null; setBusy(false); } }
      }} />
      {artwork ? <div className={styles.preferences}>
        <label><input type="checkbox" checked={futureTransactions} disabled={saving || Boolean(uncertain)} onChange={event => setFutureTransactions(event.target.checked)} />Use this card for future transactions</label>
        <label><input type="checkbox" checked={futureDeposits} disabled={saving || Boolean(uncertain)} onChange={event => setFutureDeposits(event.target.checked)} />Use this card for deposits</label>
      </div> : null}
      {error ? <p role="alert" className={styles.error}>{error}</p> : null}
      {uncertain && <button type="button" className={styles.primary} disabled={saving} onClick={() => void checkCardSave()}>Check whether this card saved</button>}
      <button type="button" className={styles.primary} disabled={Boolean(uncertain) || busy || saving || disabled || cameraStatus === "starting"} onClick={() => { if (artwork) void saveCard(); else if (cameraStatus === "live") capturePhoto(); else void startCamera(); }}>{saving ? "Saving card…" : busy ? "Creating sample colors…" : artwork ? "Save this card" : cameraStatus === "starting" ? "Opening camera…" : cameraStatus !== "live" ? "Start camera" : front ? "Take back photo" : "Take front photo"}</button>
      {!artwork ? <button type="button" className={styles.cancel} disabled={busy || saving} onClick={() => { captureVersion.current++; stopCamera(); input.current?.click(); }}>Use phone camera / choose photo</button> : null}
      <button type="button" className={styles.cancel} disabled={saving} onClick={artwork || front ? () => { reset(); void startCamera(); requestAnimationFrame(() => captureHeading.current?.focus()); } : close}>{artwork || front ? "Start again" : "Cancel"}</button>
      <p className={styles.note}>Saves this sample card to your wallet. No funds are added. No original photo or real card details are stored.</p>
    </dialog>
  </>;
}
