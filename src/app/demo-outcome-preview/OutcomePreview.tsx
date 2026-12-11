"use client";

import { useState } from "react";
import { BrowseProductCard, type ProductCardMarkers } from "@/components/catalog/BrowseProductCard";
import { DemoOutcomeMarksProvider } from "@/components/catalog/DemoOutcomeLetter";
import { EndingSoonCard } from "@/components/home/DesktopMarketplaceRails";
import { MarketplaceCompactCard, MarketplaceFeatureCard } from "@/components/home/MarketplaceMosaicRail";
import type { DemoProduct } from "@/lib/catalog/demo-products";
import { dollarChoiceDemoItems } from "@/lib/home/demo-data";
import type { PlaceholderOpportunity } from "@/lib/home/placeholder-data";
import styles from "./outcome-preview.module.css";

const looks = [
  { id: "1", label: "Beside the heart", note: "A bare letter beside the heart in the marketplace and in the upper-left corner on the other cards.", slot: "corner", shape: "plain", position: "beside" },
  { id: "2", label: "Under the heart", note: "A bare letter below the marketplace heart, with the other cards marked in the upper-left corner.", slot: "corner", shape: "plain", position: "under" },
  { id: "3", label: "Soft tint", note: "A lightly tinted mark beside the marketplace heart and in the upper-left corner on the other cards.", slot: "corner", shape: "tint", position: "beside" },
  { id: "4", label: "Faint ring", note: "A fine ring below the marketplace heart and in the upper-left corner on the other cards.", slot: "corner", shape: "ring", position: "under" },
  { id: "5", label: "Photo corner", note: "A little tinted letter in the lower-left corner of each product photo.", slot: "artwork", shape: "tint", position: "photo" },
  { id: "6", label: "By the product name", note: "A bare letter on the title line, clear of the heart and photo.", slot: "title", shape: "plain", position: "title" },
] as const;

// Only the scripted sample outcomes used in this preview. An open pool with
// an ordinary entry, such as PlayStation, always renders with no marker.
const outcomes: Partial<Record<string, "W" | "P">> = {
  "samsung-m70h-tv": "W",
  "milani-color-fetish-lipstick": "W",
  "nike-court-shot-shoes": "P",
  "milani-stay-put-eyeliner": "P",
};

const compactSamples = dollarChoiceDemoItems.filter(item =>
  item.href === "/items/samsung-m70h-tv" || item.href === "/items/nike-court-shot-shoes");
const featureSample = dollarChoiceDemoItems.find(item => item.href === "/items/milani-color-fetish-lipstick");

type CardSurface = "ending" | "compact" | "feature" | "browse";

export function OutcomePreview({ initialLook, endingSoon, browse }: {
  initialLook?: string;
  endingSoon: PlaceholderOpportunity[];
  browse: DemoProduct[];
}) {
  const [look, setLook] = useState(() => looks.find(style => style.id === initialLook) ?? looks[0]);
  const [showMarkers, setShowMarkers] = useState(true);

  function markers(slug: string, surface: CardSurface): ProductCardMarkers | undefined {
    const outcome = outcomes[slug];
    if (!showMarkers || !outcome) return;
    const description = outcome === "W" ? "Scripted demo winner" : "Scripted demo purchase option";
    return {
      [look.slot]: <span role="img" aria-label={description} title={description}
        className={styles.marker} data-outcome={outcome} data-surface={surface}
        data-shape={look.shape} data-position={look.position} data-slot={look.slot}>
        <span aria-hidden="true">{outcome}</span>
      </span>,
    };
  }

  function choose(next: (typeof looks)[number]) {
    setLook(next);
    const url = new URL(window.location.href);
    url.searchParams.set("look", next.id);
    window.history.replaceState(window.history.state, "", url);
  }

  return <DemoOutcomeMarksProvider value={{}}><div className={styles.preview}>
    <header className={styles.header}>
      <span className={styles.previewLabel}>Local demo preview</span>
      <h1>Demo outcome markers</h1>
      <div className={styles.legend} aria-label="Marker key">
        <span><strong data-outcome="W">W</strong> Demo winner</span>
        <span><strong data-outcome="P">P</strong> Demo purchase option</span>
        <span>Open entries have no marker.</span>
      </div>
      <div className={styles.looks} role="group" aria-label="Marker placement">
        {looks.map(option => <button key={option.id} type="button" aria-pressed={look.id === option.id} onClick={() => choose(option)}>
          <span aria-hidden="true">{option.id}</span> {option.label}
        </button>)}
      </div>
      <div className={styles.controls}>
        <p role="status">{look.note}</p>
        <label><input type="checkbox" checked={showMarkers} onChange={event => setShowMarkers(event.target.checked)} /> Show markers</label>
      </div>
    </header>

    <section className={styles.section} aria-labelledby="sample-ending">
      <h2 id="sample-ending" className={styles.ending}>Ending Soon</h2>
      <div className={"zl-noscroll " + styles.rail}>
        {endingSoon.map(item => <EndingSoonCard key={item.id} item={item} remaining={item.ticketCapacity - item.ticketsSold}
          markers={markers(item.href?.slice("/items/".length) ?? "", "ending")} />)}
      </div>
    </section>

    <section className={styles.section} aria-labelledby="sample-marketplace">
      <h2 id="sample-marketplace">Browse the marketplace</h2>
      <div className={"zl-noscroll " + styles.rail}>
        <div className={styles.stack}>
          {compactSamples.map(item => <MarketplaceCompactCard key={item.id} item={item}
            markers={markers(item.href.slice("/items/".length), "compact")} />)}
        </div>
        {featureSample ? <MarketplaceFeatureCard item={featureSample}
          markers={markers(featureSample.href.slice("/items/".length), "feature")} /> : null}
      </div>
    </section>

    <section className={styles.section} aria-labelledby="sample-browse">
      <h2 id="sample-browse">Browse every prize</h2>
      <div className={styles.productGrid}>
        {browse.map(product => <BrowseProductCard key={product.slug} product={product} open
          markers={markers(product.slug, "browse")} returnHref="/browse" />)}
      </div>
    </section>
  </div></DemoOutcomeMarksProvider>;
}
