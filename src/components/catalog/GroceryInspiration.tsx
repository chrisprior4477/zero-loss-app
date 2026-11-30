"use client";

import Image from "next/image";
import { DemoOutcomeLetter } from "@/components/catalog/DemoOutcomeLetter";
import Link from "next/link";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { groceryThemes, groceryThemeImage, type GroceryTheme } from "@/lib/catalog/grocery-themes";
import { productHrefWithBrowseReturn } from "@/lib/catalog/product-return";
import { useCrewCarousel } from "@/components/account/useCrewCarousel";
import { useRailReturn } from "@/components/home/useRailReturn";
import { clearPageChoice } from "@/lib/personal-demo/page-choice";
import { containDialogTab } from "@/components/account/dialog-keyboard";
import { revealBelowHeader } from "@/lib/account/landing-position";
import styles from "./grocery-inspiration.module.css";

export type GroceryInspirationOffer = { slug: string; title: string; entryPrice: number; remaining: number };

function GroceryRail({ children, label, id }: { children: ReactNode; label: string; id: string }) {
  const { rail, move, ...gestures } = useCrewCarousel();
  useRailReturn(rail, id);
  return <div className={styles.railWindow}>
    <div ref={rail} role="region" aria-roledescription="carousel" aria-label={label} tabIndex={0} className={styles.rail} {...gestures}
      onDragStart={event => event.preventDefault()}
      onKeyDown={event => {
        if (event.target === event.currentTarget && (event.key === "ArrowRight" || event.key === "ArrowLeft")) {
          event.preventDefault(); move(event.key === "ArrowRight" ? 1 : -1);
        }
      }}>
      {children}
    </div>
  </div>;
}

function ThemeCard({ theme, onChoose }: { theme: GroceryTheme; onChoose: () => void }) {
  return <button type="button" id={`grocery-idea-${theme.id}`} className={styles.themeCard} data-grocery-idea={theme.id} aria-label={`Explore ${theme.title}`} aria-haspopup="dialog" onClick={onChoose}>
    <span className={styles.themePhoto}><Image src={groceryThemeImage(theme.id)} alt="" fill sizes="(max-width: 640px) 45vw, 280px" draggable={false} className={styles.foodImage} /></span>
    <span className={styles.themeText}><strong>{theme.title}</strong></span>
    <span aria-hidden="true" className={styles.cardArrow}>↗</span>
  </button>;
}

export function GroceryInspiration({ offers, browseHref, initialIdea, showShelf = true }: { offers: GroceryInspirationOffer[]; browseHref: string; initialIdea?: string | string[]; showShelf?: boolean }) {
  const [selected, setSelected] = useState<GroceryTheme | null>(() => groceryThemes.find(theme => theme.id === initialIdea) ?? null);
  const shelf = useRef<HTMLElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  function ideaHref(theme: GroceryTheme) {
    const url = new URL(browseHref, "https://zeroloss.local");
    url.searchParams.set("groceryIdea", theme.id);
    return url.pathname + url.search;
  }
  useLayoutEffect(() => {
    function restoreIdea() {
      if (window.location.pathname !== "/browse") return;
      const idea = new URLSearchParams(window.location.search).get("groceryIdea");
      setSelected(groceryThemes.find(theme => theme.id === idea) ?? null);
    }
    restoreIdea();
    window.addEventListener("popstate", restoreIdea);
    return () => window.removeEventListener("popstate", restoreIdea);
  }, [initialIdea]);
  useLayoutEffect(() => {
    if (!selected) return;
    clearPageChoice();
    const element = dialog.current;
    const trigger = opener.current?.isConnected ? opener.current : shelf.current?.querySelector<HTMLElement>(`[data-grocery-idea="${selected.id}"]`)
      ?? document.getElementById("browse-results-heading");
    const overflow = document.body.style.overflow;
    const rootOverflow = document.documentElement.style.overflow;
    element?.showModal();
    const focusedOffer = window.history.state?.zeroLossGroceryOffer ?? /^#grocery-offer-([a-z0-9-]+)$/.exec(window.location.hash)?.[1];
    const previousOffer = Array.from(element?.querySelectorAll<HTMLAnchorElement>("[data-grocery-offer]") ?? [])
      .find(link => link.dataset.groceryOffer === focusedOffer);
    previousOffer?.focus();
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    return () => {
      element?.close();
      document.body.style.overflow = overflow;
      document.documentElement.style.overflow = rootOverflow;
      if (trigger?.isConnected && window.location.pathname === "/browse") {
        if (trigger.dataset.groceryIdea) trigger.scrollIntoView?.({ block: "nearest", inline: "nearest", behavior: "instant" });
        trigger.focus({ preventScroll: true });
        revealBelowHeader(trigger);
      }
    };
  }, [selected]);
  function choose(theme: GroceryTheme) {
    opener.current = shelf.current?.querySelector<HTMLElement>(`[data-grocery-idea="${theme.id}"]`) ?? null;
    window.history.pushState({ ...window.history.state, zeroLossGroceryIdea: theme.id, zeroLossGroceryOffer: null }, "", ideaHref(theme));
    setSelected(theme);
  }
  function dismissIdea() {
    setSelected(null);
    if (selected && window.history.state?.zeroLossGroceryIdea === selected.id) {
      window.history.back();
      return;
    }
    const url = new URL(window.location.href);
    if (url.searchParams.has("groceryIdea")) {
      url.searchParams.delete("groceryIdea");
      if (url.hash.startsWith("#grocery-offer-")) url.hash = showShelf && selected ? "grocery-idea-" + selected.id : "search-results";
      window.history.replaceState(window.history.state, "", url);
    }
  }
  return <>
    {showShelf ? <section ref={shelf} id="grocery-inspiration" aria-labelledby="grocery-inspiration-heading" className={styles.panel}>
      <header className={styles.panelHeader}>
        <p className={styles.eyebrow}>A little inspiration for your next grocery run</p>
        <h2 id="grocery-inspiration-heading" tabIndex={-1}>Follow your appetite.</h2>
      </header>
      <div className={styles.shelves}>{["Easy favorites", "Make a night of it"].map((mood, index) => <div key={mood} className={styles.shelf}>
        <h3>{index === 0 ? "Keep it easy" : "Make a little occasion of it"}</h3>
        <GroceryRail id={index === 0 ? "grocery-easy" : "grocery-occasion"} label={index === 0 ? "Easy grocery ideas" : "Occasion grocery ideas"}>{groceryThemes.filter(theme => theme.mood === mood).map(theme => <ThemeCard key={theme.id} theme={theme} onChoose={() => choose(theme)} />)}</GroceryRail>
      </div>)}</div>
    </section> : null}
    {selected ? <dialog ref={dialog} className={styles.dialog} aria-labelledby="grocery-theme-title" onCancel={event => { event.preventDefault(); dismissIdea(); }} onKeyDown={containDialogTab} onClick={event => { if (event.target === event.currentTarget) dismissIdea(); }}>
      <div className={styles.dialogBody}>
        <button type="button" className={styles.close} aria-label="Close grocery idea" onClick={dismissIdea}>×</button>
        <div className={styles.dialogPhoto}><Image src={groceryThemeImage(selected.id)} alt="" fill sizes="(max-width: 640px) 100vw, 560px" className={styles.foodImage} /></div>
        <div className={styles.dialogCopy}>
          <span className={styles.eyebrow}>Your next grocery run, reimagined</span>
          <h2 id="grocery-theme-title">{selected.title}</h2><p>{selected.ingredients}</p>
          <h3>Make it happen with a grocery gift card</h3>
          <div className={styles.offerList}>{offers.length ? offers.map(offer => <Link key={offer.slug} data-grocery-offer={offer.slug} className="relative"
            href={productHrefWithBrowseReturn(offer.slug, ideaHref(selected) + `#grocery-offer-${offer.slug}`)}
            onNavigate={() => window.history.replaceState({ ...window.history.state, zeroLossGroceryOffer: offer.slug }, "")}>
            <span><strong>{offer.title}</strong><small>${offer.entryPrice.toFixed(2)} per entry · {offer.remaining.toLocaleString()} left</small></span><span aria-hidden="true">→</span><DemoOutcomeLetter product={offer.slug} position="right-2 top-1" />
          </Link>) : <p>No open grocery gift-card offers match right now. Browse the other grocery rewards below.</p>}</div>
          <p className={styles.disclaimer}>Choose your groceries at the retailer. Pictures are inspiration; the reward is a gift card.</p>
          <button type="button" className={styles.back} onClick={dismissIdea}>{showShelf ? "Keep exploring ideas" : "Back to grocery results"}</button>
        </div>
      </div>
    </dialog> : null}
  </>;
}
