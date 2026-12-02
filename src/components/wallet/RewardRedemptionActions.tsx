"use client";

import Link from "next/link";
import Image from "next/image";
import { ContinueShoppingLink } from "@/components/product/ContinueShoppingLink";
import { useRef, useState, type ReactNode } from "react";

type RewardRedemptionActionsProps = {
  displayCode: string | null;
  isPreview: boolean;
  shoppingSlug?: string;
  shoppingOrigin?: string;
  remainingOffers?: { count: number; retailer: string; slug: string };
  appleWalletUrl?: string | null;
  googleWalletUrl?: string | null;
  afterWalletButtons?: ReactNode;
  afterShopping?: ReactNode;
};

export function RewardRedemptionActions({
  displayCode,
  isPreview,
  shoppingSlug = "",
  shoppingOrigin,
  remainingOffers,
  appleWalletUrl = null,
  googleWalletUrl = null,
  afterWalletButtons,
  afterShopping,
}: RewardRedemptionActionsProps) {
  const [message, setMessage] = useState("");
  const [manualCopy, setManualCopy] = useState(false);
  const manualField = useRef<HTMLInputElement>(null);
  const latestCopy = useRef(0);


  async function copyCode() {
    if (!displayCode) return;
    const attempt = ++latestCopy.current;
    try {
      await navigator.clipboard.writeText(displayCode.replaceAll(" ", ""));
      if (attempt !== latestCopy.current) return;
      setManualCopy(false);
      setMessage(isPreview ? "Sample number copied." : "Reward number copied.");
    } catch {
      if (attempt !== latestCopy.current) return;
      setMessage("Automatic copying is unavailable. Copy the number from the field below.");
      setManualCopy(true);
      requestAnimationFrame(() => { manualField.current?.focus(); manualField.current?.select(); });
    }
  }
  const walletButton = "flex min-h-12 min-w-0 items-center justify-center gap-1 rounded-xl px-2 text-[11px] font-bold min-[380px]:text-xs sm:text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00b9ff] disabled:cursor-not-allowed";
  const appleLabel = <><span>Add to</span><Image src="/brands/apple-mark.svg" width={16} height={19} alt="" aria-hidden="true" /><span>Wallet</span></>;
  const googleLabel = <><span>Add to</span><Image src="/brands/google-g.png" width={18} height={18} alt="" aria-hidden="true" /><span>Wallet</span></>;

  return <>
    <div className="mt-4 grid max-[700px]:mt-3">
      <button
        type="button"
        onClick={copyCode}
        disabled={!displayCode}
        className="flex min-h-11 items-center justify-center gap-2 rounded-lg border-2 border-[#1878d5] bg-white px-4 text-sm font-black text-[#061630] transition hover:bg-[#edf9ff] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00b9ff] disabled:cursor-not-allowed disabled:opacity-45"
      >
        <span aria-hidden="true" className="text-lg">▣</span>
        Copy number
      </button>
    </div>

    {message ? <p role="status" className="mt-3 text-center text-xs font-bold text-[#173d5e]">{message}</p> : null}
    {manualCopy && displayCode ? <input aria-label="Gift card number to copy" readOnly value={displayCode.replaceAll(" ", "")}
      className="mt-2 w-full rounded-md border border-[#1878d5] bg-white p-2 text-sm text-[#061630]"
      ref={manualField} /> : null}

    <section aria-labelledby="mobile-wallet-heading" className="mt-4 border-t border-[#0d5688]/20 pt-4 max-[700px]:mt-3 max-[700px]:pt-3">
      <h3 id="mobile-wallet-heading" className="text-center text-[10px] font-black uppercase tracking-[0.16em] text-[#31536d]">Save for faster checkout</h3>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {appleWalletUrl ? <a href={appleWalletUrl} aria-label="Add to Apple Wallet" className={`${walletButton} bg-black text-white`}>{appleLabel}</a> : <button type="button" disabled aria-label="Add to Apple Wallet" className={`${walletButton} bg-[#494949] text-white`}>{appleLabel}</button>}
        {googleWalletUrl ? <a href={googleWalletUrl} aria-label="Add to Google Wallet" className={`${walletButton} border border-[#d7e1e8] bg-white text-[#182435]`}>{googleLabel}</a> : <button type="button" disabled aria-label="Add to Google Wallet" className={`${walletButton} border border-[#d7e1e8] bg-white text-[#526171]`}>{googleLabel}</button>}
      </div>
      {Boolean(appleWalletUrl) !== Boolean(googleWalletUrl) ? <p className="mt-2 text-center text-xs text-[#4a667c]">{appleWalletUrl ? "Google" : "Apple"} Wallet is unavailable for this reward.</p> : null}
      {remainingOffers && <Link href={`/account/purchase-options/${encodeURIComponent(remainingOffers.slug)}${shoppingOrigin ? `?${new URLSearchParams({ browse: shoppingOrigin })}` : ""}`} prefetch={false}
        className="mt-2 block w-full rounded-xl bg-[#ff861c] px-3 py-2.5 text-center text-sm font-black leading-6 text-[#061630] hover:bg-[#ff9a42] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#075b8c]">
        View your remaining{" "}
        <span className="inline-grid min-h-6 min-w-6 place-items-center rounded-full bg-white px-1 align-middle leading-none">{remainingOffers.count}</span>{" "}
        {remainingOffers.retailer} {remainingOffers.count === 1 ? "offer" : "offers"}
      </Link>}
      {afterWalletButtons}
      <ContinueShoppingLink slug={shoppingSlug} shoppingOrigin={shoppingOrigin} label="Continue Shopping" className="mt-3 flex min-h-12 w-full items-center justify-center rounded-xl bg-[#31e800] px-4 py-3 text-sm font-black text-[#061630] transition hover:bg-[#65f33d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00b9ff] max-[700px]:mt-2" />
      {afterShopping}
      {!appleWalletUrl && !googleWalletUrl ? <p className="mt-4 text-center text-[11px] leading-4 text-[#4a667c]">Wallet passes are not connected in this preview yet.</p> : null}
    </section>
  </>;
}
