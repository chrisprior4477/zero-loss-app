import type { Metadata } from "next";
import Link from "next/link";
import { HelpLandingScroll } from "@/components/help/HelpLandingScroll";
import { AccountSettingsLandingScroll } from "@/components/account/AccountSettingsLandingScroll";
import { FreeEntryPrintCard } from "@/components/compliance/FreeEntryPrintCard";
import { getDemoProduct } from "@/lib/catalog/demo-products";
import { freeEntryChoices, freeEntryProduct } from "@/lib/catalog/shopping-catalog";
import { getAccountContext } from "@/lib/account/context";
import { freeEntryHref, productBrowseReturnLabel, productBrowseReturnPath } from "@/lib/catalog/product-return";
import { shareUuid } from "@/lib/sharing/saved-shares";
import { parseEntryQuantity, productEntryHref } from "@/lib/entries/return-intent";
import { matchingQueryValue } from "@/lib/navigation/query-value";
import { authNavigationHref } from "@/lib/auth/entry-return";
import { policyHref } from "@/lib/auth/registration-policy";

export const metadata: Metadata = { title: "Free Entry Information" };

type Props = { searchParams: Promise<{ offering?: string | string[]; share?: string | string[]; from?: string | string[]; quantity?: string | string[]; origin?: string; recheck?: string }> };

function FreeEntryInstructions({ prizeSelected = false }: { prizeSelected?: boolean }) {
  return <>
    <p className="mt-8 text-xs font-extrabold uppercase tracking-[0.15em] text-[#31e800]">Alternative method of entry prototype</p>
    <h1 id="free-entry-intro" tabIndex={-1} className="mt-2 text-3xl font-black sm:text-5xl">Enter without a purchase</h1>
    <p className="mt-4 max-w-3xl text-lg leading-8 text-white/75">No purchase is necessary. This page demonstrates a proposed mail-in entry workflow for counsel and operational review. It does not currently submit, reserve, or create an entry.</p>
    <section className="mt-8 rounded-3xl border border-cyan-300/30 bg-[#06264d] p-5 sm:p-7">
      <h2 className="text-xl font-extrabold">Proposed steps</h2>
      <ol className="mt-4 space-y-3 text-sm leading-6 text-white/75">
        <li><strong className="text-white">1.</strong> {prizeSelected ? "Confirm the offering shown below. If you are signed in, your saved legal name and demo account reference appear automatically; check them before printing." : "Choose a prize in Browse, then open its free-entry instructions for the prize-specific preview."}</li>
        <li><strong className="text-white">2.</strong> Print the sheet, cut around the dotted outline, and securely attach the insert to a standard rectangular postcard.</li>
        <li><strong className="text-white">3.</strong> Keep the entry barcode uncovered, flat, and readable. Secure the insert at its edges. Do not place tape over either the Zero Loss barcode or postal markings.</li>
        <li><strong className="text-white">4.</strong> Add one current domestic postcard stamp. USPS currently lists standard postcard postage at $0.65; verify the rate when mailing.</li>
        <li><strong className="text-white">5.</strong> Mail only after the Official Rules publish the processing address, entry period, received-by deadline, and per-person limit.</li>
      </ol>
    </section>
  </>;
}

export default async function FreeEntryPage({ searchParams }: Props) {
  const { offering: requested, from, share, origin, recheck, quantity: quantityQuery } = await searchParams;
  const rawQuantity = matchingQueryValue(quantityQuery) ?? quantityQuery;
  const offering = Array.isArray(requested) && new Set(requested.map(slug => slug.toLowerCase())).size === 1 ? requested[0] : requested;
  if (!offering) {
    const fromSignup = from === "signup";
    const shoppingList = productBrowseReturnPath(from);
    let back = { href: policyHref("/legal#free-entry-legal-link", fromSignup), label: "Legal Center" };
    if (origin === "terms") back = { href: policyHref("/terms#free-entry", fromSignup), label: "Terms" };
    else if (origin === "faq") back = { href: "/faq#faq-free-entry", label: "FAQ" };
    else if (shoppingList) back = { href: shoppingList, label: productBrowseReturnLabel(shoppingList) };
    return <div className="amo-free-entry-page min-h-screen bg-[#00132e] px-4 py-10 text-white sm:px-7">
      <div className="mx-auto max-w-4xl">
        <Link data-demo-journey-link={!fromSignup || undefined} href={back.href} className="inline-flex min-h-8 items-center text-sm font-bold text-cyan-300 hover:text-white sm:min-h-0">← Back to {back.label}</Link>
        <AccountSettingsLandingScroll target="free-entry-intro" initialTarget="free-entry-intro" focusTarget="free-entry-intro" allScreens />
        <FreeEntryInstructions />
        <Link data-demo-journey-link href={shoppingList ?? "/browse#search-results"} className="mt-6 inline-flex min-h-11 items-center font-bold text-cyan-300 underline">Browse prizes →</Link>
      </div>
    </div>;
  }
  if (Array.isArray(offering)) {
    const choices = await freeEntryChoices(offering, share);
    return <div className="mx-auto max-w-3xl p-6 text-white">
    <AccountSettingsLandingScroll target="free-entry-choices" initialTarget="free-entry-choices" focusTarget="free-entry-choices" allScreens />
    <h1 id="free-entry-choices" tabIndex={-1} className="text-2xl font-black">{choices.length ? "Choose one prize for free entry" : "The selected prizes are unavailable"}</h1>
    <p className="mt-3">{choices.length ? "This link includes more than one prize selection." : "Return to prize selection to choose an open offering."}</p>
    {choices.length > 0 && choices.length < new Set(offering.map(value => value.toLowerCase())).size ? <p role="status" className="mt-3">Some of the selected prizes are unavailable. Choose an open prize below.</p> : null}
    {choices.length > 0 && <ul className="mt-4 space-y-2">{choices.map(({ product, share }) => <li key={product.slug}><Link className="text-cyan-300 underline" href={freeEntryHref(product.slug, from, parseEntryQuantity(rawQuantity), share) + (rawQuantity !== undefined && parseEntryQuantity(rawQuantity) === null ? "&quantity=invalid" : "") + "#free-entry-intro"}>{product.title}</Link></li>)}</ul>}
    <Link className="mt-4 inline-block text-cyan-300 underline" href={productBrowseReturnPath(from) ?? "/browse#search-results"}>Back to prize selection</Link>
    </div>;
  }
  const known = getDemoProduct(offering.toLowerCase());
  const product = known ? await freeEntryProduct(known.slug) : null;
  if (product === undefined) return <div className="mx-auto max-w-3xl p-6 text-white">
    <h1 className="text-2xl font-black">Availability temporarily unavailable</h1>
    <p className="mt-3">We couldn’t check this prize. Try again to open its free-entry instructions.</p>
    <Link className="mt-4 inline-block text-cyan-300 underline" prefetch={false} href={freeEntryHref(known?.slug ?? offering.toLowerCase(), from, parseEntryQuantity(rawQuantity), share) + (rawQuantity !== undefined && parseEntryQuantity(rawQuantity) === null ? "&quantity=invalid" : "")}>Try again</Link>
  </div>;
  const browseReturn = productBrowseReturnPath(from);
  const returnLabel = productBrowseReturnLabel(browseReturn ?? "/browse");
  if (!product) return <div className="mx-auto max-w-3xl p-6 text-white">
    <AccountSettingsLandingScroll target="free-entry-intro" initialTarget="free-entry-intro" focusTarget="free-entry-intro" allScreens settleAfterNavigation />
    <h1 id="free-entry-intro" tabIndex={-1} className="text-2xl font-black">Free-entry instructions unavailable</h1>
    <p className="mt-3">{known ? "This prize is no longer available for entry." : "We couldn’t find this prize in the catalog."}</p>
    <Link className="mt-4 inline-block text-cyan-300 underline" href={browseReturn ?? "/browse"}>Back to {returnLabel === "marketplace" ? "Browse" : returnLabel}</Link>
  </div>;
  const quantity = parseEntryQuantity(rawQuantity);
  const sharedToken = typeof share === "string" && shareUuid.test(share) ? share : undefined;
  const recheckPaidQuantity = recheck === "1";
  const backHref = productEntryHref(product.slug, quantity ?? 1, browseReturn, sharedToken).replace(/#enter-entry$/, "#entry-action");
  const returnUrl = new URL(backHref, "https://zeroloss.local");
  if (recheckPaidQuantity) returnUrl.searchParams.set("quantity", "invalid");
  const returnToProduct = returnUrl.pathname + returnUrl.search + returnUrl.hash;
  if (quantity === null && (rawQuantity !== undefined || recheckPaidQuantity)) return <div className="mx-auto max-w-3xl p-6 text-white">
    <h1 id="free-entry-intro" tabIndex={-1} className="text-2xl font-black">Check your free-entry quantity</h1>
    <HelpLandingScroll target="free-entry-intro" focusOnArrival />
    <p role="status" className="mt-3">{recheckPaidQuantity ? "Your paid-entry quantity needs review. You can continue with one free entry." : "This link does not contain a valid whole-number entry quantity."}</p>
    <Link data-demo-journey-link href={freeEntryHref(product.slug, browseReturn, 1, sharedToken) + (recheckPaidQuantity ? "&quantity=1&recheck=1" : "") + "#free-entry-intro"} className="mt-4 inline-flex min-h-11 items-center font-bold text-cyan-300 underline">Continue with one entry</Link>
    <Link data-demo-journey-link href={returnToProduct} className="ml-4 inline-flex min-h-11 items-center font-bold text-cyan-300 underline">Back to {product.title}</Link>
  </div>;
  const account = await getAccountContext();
  const legalName = [account?.legalFirstName, account?.legalLastName].filter(Boolean).join(" ");
  const demoAccountReference = account ? `DEMO-${account.userId.replace(/-/g, "").slice(0, 12).toUpperCase()}` : "";
  const instructionsHref = freeEntryHref(product.slug, browseReturn, quantity, sharedToken)
    + (recheckPaidQuantity ? (quantity === 1 ? "&quantity=1&recheck=1" : "&recheck=1") : "") + "#free-entry-intro";

  return (
    <FreeEntryPrintCard offeringTitle={product.title} offeringSlug={product.slug} initialLegalName={legalName} initialAccountReference={demoAccountReference}
      signInHref={account ? undefined : authNavigationHref("/login", instructionsHref)} intro={<>
        <Link data-demo-journey-link href={returnToProduct} scroll={false} className="inline-flex min-h-8 items-center text-sm font-bold text-cyan-300 hover:text-white sm:min-h-0">← Back to {product.title}</Link>
        <AccountSettingsLandingScroll target="free-entry-intro" focusTarget="free-entry-intro" visitKey={product.slug} restrictToTargetHash allScreens settleAfterNavigation skipForHistoryKey="zeroLossPrintInstructions" />
        <FreeEntryInstructions prizeSelected />
      </>} footer={
        <section className="print:hidden mt-8 rounded-3xl border border-white/12 bg-white/5 p-5 text-sm leading-6 text-white/65">
          <h2 className="text-lg font-extrabold text-white">Still awaiting approval</h2>
          <p className="mt-2">Counsel must approve eligibility, equal treatment, the maximum number of entries across paid and free methods, timing, required handwriting or printing, duplicate prevention, privacy disclosures, and state-specific restrictions. Operations must approve the physical address, scanning equipment, exception handling, audit trail, and retention policy.</p>
        </section>
      } />
  );
}
