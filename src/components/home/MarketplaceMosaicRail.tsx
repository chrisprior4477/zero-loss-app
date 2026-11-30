"use client";
import { clearPageChoice } from "@/lib/personal-demo/page-choice";

import { useHorizontalScrollEdges } from "@/components/layout/useHorizontalCategoryScroll";

import Image from "next/image";
import { productHrefWithBrowseReturn } from "@/lib/catalog/product-return";
import { useRailReturn } from "./useRailReturn";
import Link from "next/link";
import { type PointerEvent as ReactPointerEvent, useEffect, useRef } from "react";
import type { ProductCardMarkers } from "@/components/catalog/BrowseProductCard";
import { DemoOutcomeLetter } from "@/components/catalog/DemoOutcomeLetter";
import { FavoriteButton } from "@/components/ui/FavoriteButton";
import { CircularProgress } from "@/components/home/DollarChoiceCarouselLight";
import { dollarChoiceDemoItems, entryCapacityForValue, marketplaceMovementDemoItems } from "@/lib/home/demo-data";
import { availabilityForHref, availabilityStatus, progressAppearance } from "@/lib/catalog/availability";
import { useOfferingAvailability, useResolvedCatalogSlugs } from "./OfferingAvailabilityProvider";
import { isResolvedCatalogHref } from "@/lib/catalog/demo-visibility";
import { marketplaceColumns } from "@/lib/home/marketplace-columns";

const pilotHref = "/items/dewalt-20v-drill-kit";
const products = [...dollarChoiceDemoItems.filter(item => item.href === pilotHref),
  ...dollarChoiceDemoItems.filter(item => item.href !== pilotHref)];

function marketplaceProductHref(href: string) {
  const slug = /^\/items\/([a-z0-9-]+)$/.exec(href)?.[1];
  return slug ? productHrefWithBrowseReturn(slug, `/?marketplace-prize=${slug}#marketplace-mosaic-title`) : href;
}

function EntryButton({ compact = false }: { compact?: boolean }) {
  return <span className={compact
    ? "grid h-6 min-w-[38px] shrink-0 place-items-center rounded-md bg-[#73e72d] px-2 text-[11px] font-black text-[#00132e] shadow-[0_0_12px_rgba(49,232,0,0.24)] sm:h-7 sm:min-w-[48px] sm:text-[12px]"
    : "grid h-7 min-w-[58px] shrink-0 place-items-center whitespace-nowrap rounded-md bg-[#73e72d] px-1.5 text-[9px] font-extrabold text-[#00132e] shadow-[0_0_14px_rgba(49,232,0,0.22)] sm:h-9 sm:min-w-[78px] sm:px-3 sm:text-[12px]"}>{compact ? "$1" : "$1 Entry"}</span>;
}

export function MarketplaceFeatureCard({ item: sample, markers }: { item: (typeof products)[number]; markers?: ProductCardMarkers }) {
  const current = availabilityForHref(useOfferingAvailability(), sample.href);
  const status = current ? availabilityStatus(current.capacity, current.sold) : { percentFilled: sample.percentFilled, ...progressAppearance(sample.percentFilled) };
  const item = { ...sample, percentFilled: status.percentFilled };
  const movement = marketplaceMovementDemoItems.find((entry) => entry.itemId === item.id);
  const ticketsLeft = current?.remaining ?? movement?.spotsLeft;
  const entryCapacity = current?.capacity ?? entryCapacityForValue(item.prizeValue);

  return (
    <article className="group relative w-[190px] shrink-0 overflow-hidden rounded-2xl border border-cyan-200/20 bg-[#031a3d] shadow-[0_18px_40px_rgba(0,0,0,0.28)] sm:w-[320px] sm:rounded-[22px]">
      <Link href={marketplaceProductHref(item.href)} draggable={false} className="block focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300">
        <div className="relative h-[136px] overflow-hidden bg-[linear-gradient(145deg,#fff,#e9eef2)] sm:h-[196px]">
          <span aria-hidden="true" className="absolute inset-x-[20%] bottom-3 h-10 rounded-full opacity-20 blur-xl" style={{ backgroundColor: item.accent }} />
          <Image
            src={item.image}
            alt=""
            aria-hidden="true"
            draggable={false}
            fill
            sizes="320px"
            style={{ objectPosition: "left center" }}
            className="object-contain p-3 pr-[68px] drop-shadow-[0_15px_14px_rgba(0,19,46,0.22)] transition-transform duration-300 group-hover:scale-[1.035] sm:p-4 sm:pr-[92px]"
          />
          {markers?.artwork}
          {ticketsLeft !== undefined ? <span style={{ position: "absolute", right: 10, top: 48 }} className="z-10 text-right text-[8px] font-extrabold uppercase leading-tight tracking-[0.04em] text-slate-500 sm:right-[14px] sm:top-[76px] sm:text-[10px]">
            <span className="block text-[15px] leading-none text-[#00132e]">{ticketsLeft.toLocaleString()}</span>
            {ticketsLeft === 0 ? "pool full" : "tickets left"}
          </span> : null}
          <span className="absolute bottom-2 right-2 z-10 scale-[.76] sm:bottom-5 sm:right-4 sm:scale-100">
            <CircularProgress percent={item.percentFilled} color={status.color} label={`${item.title} pool filled`} />
          </span>
        </div>
        <div className="flex min-h-[68px] items-center justify-between gap-2 px-3 py-2 sm:gap-4 sm:px-5 sm:py-3">
          <div style={{ maxWidth: 180 }} className="min-w-0">
            {status.almostFull || ticketsLeft === 0 ? <p className="mb-0.5 text-[8px] font-black uppercase tracking-[0.08em] sm:text-[9px]" style={{ color: status.almostFull ? "#ff7f8d" : status.color }}>{ticketsLeft === 0 ? "Pool full" : status.label}</p> : null}
            <div className={markers?.title ? "flex items-start gap-1" : "contents"}><h3 className="min-w-0 text-[11px] font-extrabold leading-tight text-white sm:text-[15px]">{item.title}</h3>{markers?.title}</div>
            <p className="mt-1 text-[8px] font-semibold leading-tight text-white/60 sm:text-[10px]">
              ${item.prizeValue.toLocaleString()} value · {entryCapacity.toLocaleString()} entries
            </p>
          </div>
          <EntryButton />
        </div>
      </Link>
      <FavoriteButton itemName={item.title} itemHref={item.href} returnTo={`/?marketplace-prize=${item.href.split("?")[0].slice("/items/".length)}#marketplace-mosaic-title`} className="absolute right-3 top-3 z-20" />
      <DemoOutcomeLetter product={item.href} position="right-10 top-[46px]" />
      {markers?.corner}
    </article>
  );
}

export function MarketplaceCompactCard({ item: sample, markers }: { item: (typeof products)[number]; markers?: ProductCardMarkers }) {
  const current = availabilityForHref(useOfferingAvailability(), sample.href);
  const status = current ? availabilityStatus(current.capacity, current.sold) : { percentFilled: sample.percentFilled, ...progressAppearance(sample.percentFilled) };
  const item = { ...sample, percentFilled: status.percentFilled };
  const entryCapacity = current?.capacity ?? entryCapacityForValue(item.prizeValue);
  return (
    <article className="group relative min-h-[95px] w-[125px] flex-1 overflow-hidden rounded-xl border border-cyan-200/15 bg-[linear-gradient(120deg,#052350,#021630)] shadow-[0_14px_30px_rgba(0,0,0,0.22)] sm:min-h-[123px] sm:w-[230px] sm:rounded-[20px]">
      <Link href={marketplaceProductHref(item.href)} draggable={false} className="flex h-full items-center gap-1.5 px-1.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300 sm:gap-2 sm:px-2.5 sm:pr-3">
        <div className="relative h-[78px] w-[62px] shrink-0 overflow-hidden rounded-lg bg-[radial-gradient(circle,#f9fbfc_0%,#dce8ef_66%,rgba(116,231,45,0.18)_100%)] sm:h-[106px] sm:w-[110px] sm:rounded-[16px]">
          <span aria-hidden="true" className="absolute inset-4 rounded-full opacity-20 blur-xl" style={{ backgroundColor: item.accent }} />
          <Image src={item.image} alt="" aria-hidden="true" draggable={false} fill sizes="110px" className="object-contain p-0.5 drop-shadow-[0_10px_10px_rgba(0,0,0,0.28)] transition-transform duration-300 group-hover:scale-105 sm:p-1" />
          {markers?.artwork}
        </div>
        <div className="min-w-0 flex-1">
          {status.almostFull || current?.remaining === 0 ? <p className="mb-0.5 text-[7px] font-black uppercase tracking-[0.08em] sm:text-[8px]" style={{ color: status.almostFull ? "#ff7f8d" : status.color }}>{status.label}</p> : null}
          <div className={markers?.title ? "flex items-start gap-1" : "contents"}><h3 className="line-clamp-2 min-w-0 text-[9px] font-extrabold leading-tight text-white sm:text-[14px]">{item.title}</h3>{markers?.title}</div>
          <p className="mt-1 text-[7px] font-semibold leading-tight text-white/60 sm:text-[9px]">
            ${item.prizeValue.toLocaleString()} · {entryCapacity.toLocaleString()} entries
          </p>
          <p className="mt-0.5 text-[8px] font-semibold text-white/55 sm:mt-1 sm:text-[10px]">{item.percentFilled}% filled</p>
          <div className="mt-1 sm:mt-2"><EntryButton compact /></div>
        </div>
      </Link>
      <FavoriteButton itemName={item.title} itemHref={item.href} returnTo={`/?marketplace-prize=${item.href.split("?")[0].slice("/items/".length)}#marketplace-mosaic-title`} className="absolute left-2 top-2 z-20" />
      <DemoOutcomeLetter product={item.href} position="left-[19px] top-[44px]" />
      {markers?.corner}
    </article>
  );
}

export function MarketplaceMosaicRail() {
  const resolved = useResolvedCatalogSlugs();
  const availability = useOfferingAvailability();
  const columns = marketplaceColumns(products.filter(item => !isResolvedCatalogHref(item.href, resolved)
    && availabilityForHref(availability, item.href)?.remaining !== 0));
  const trackRef = useRef<HTMLDivElement>(null);
  useRailReturn(trackRef, "marketplace");
  const edges = useHorizontalScrollEdges(trackRef);
  const movingLocally = useRef(false);
  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    let timer: ReturnType<typeof setTimeout>;
    const columns = () => Array.from(track.children) as HTMLElement[];
    const product = (column: HTMLElement) => column.querySelector<HTMLAnchorElement>('a[href^="/items/"]')?.pathname.slice(7);
    function scrolled() {
      if (!track || !movingLocally.current) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!movingLocally.current) return;
        movingLocally.current = false;
        const left = track.getBoundingClientRect().left + parseFloat(getComputedStyle(track).paddingLeft);
        const first = columns().find(column => column.getBoundingClientRect().right > left + 1);
        const slug = first && product(first);
        if (slug) {
          clearPageChoice();
          track.dataset.demoMarketplace = slug;
          window.dispatchEvent(new Event("zl-demo-page-detail-edited"));
        }
      }, 150);
    }
    function follow(event: Event) {
      const detail = (event as CustomEvent<string>).detail;
      if (!track || !detail?.startsWith("marketplace:")) return;
      const slug = detail.slice("marketplace:".length);
      const column = columns().find(column => product(column) === slug || Array.from(column.querySelectorAll<HTMLAnchorElement>('a[href^="/items/"]')).some(link => link.pathname === "/items/" + slug));
      if (!column) return;
      movingLocally.current = false;
      clearTimeout(timer);
      track.dataset.demoMarketplace = slug;
      track.scrollLeft += column.getBoundingClientRect().left - track.getBoundingClientRect().left - parseFloat(getComputedStyle(track).paddingLeft);
      column.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
    }
    const intent = (event: Event) => {
      movingLocally.current = event.target instanceof Node && Boolean(track.closest("section")?.contains(event.target));
      if (!movingLocally.current) delete track.dataset.demoMarketplace;
    };
    for (const name of ["pointerdown", "wheel", "keydown"]) document.addEventListener(name, intent, { passive: true, capture: true });
    track.addEventListener("scroll", scrolled, { passive: true });
    window.addEventListener("zl-demo-follow-page-detail", follow);
    return () => {
      clearTimeout(timer);
      for (const name of ["pointerdown", "wheel", "keydown"]) document.removeEventListener(name, intent, true);
      track.removeEventListener("scroll", scrolled);
      window.removeEventListener("zl-demo-follow-page-detail", follow);
    };
  }, []);
  const dragRef = useRef({ active: false, moved: false, startX: 0, scrollLeft: 0 });

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    const track = trackRef.current;
    if (!track) return;
    dragRef.current = { active: true, moved: false, startX: event.clientX, scrollLeft: track.scrollLeft };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const track = trackRef.current;
    if (!track || !dragRef.current.active) return;
    const distance = event.clientX - dragRef.current.startX;
    if (Math.abs(distance) > 5) dragRef.current.moved = true;
    if (dragRef.current.moved) {
      event.preventDefault();
      if (!track.hasPointerCapture(event.pointerId)) {
        track.setPointerCapture(event.pointerId);
      }
    }
    track.scrollLeft = dragRef.current.scrollLeft - distance;
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    dragRef.current.active = false;
    if (trackRef.current?.hasPointerCapture(event.pointerId)) trackRef.current.releasePointerCapture(event.pointerId);
  };

  const scroll = (direction: -1 | 1) => trackRef.current?.scrollBy({ left: direction * 760, behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });

  return (
    <section aria-labelledby="marketplace-mosaic-title" className="relative left-1/2 mt-0 w-screen -translate-x-1/2 overflow-hidden bg-[#031b44] pb-2 pt-0 sm:mt-8 sm:py-8 md:mt-0 md:py-4">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_24%_50%,rgba(0,185,255,0.09),transparent_30%),radial-gradient(circle_at_72%_50%,rgba(49,232,0,0.07),transparent_31%)]" />
      <div className="relative z-10 mx-auto mb-5 flex items-start justify-between gap-3 px-4 sm:flex sm:items-end sm:justify-between sm:px-6 lg:px-[clamp(3rem,6vw,7rem)]">
        <div className="min-w-0 border-l-4 border-[#31e800] pl-3 sm:pl-4 lg:border-l-0 lg:pl-0">
          <h2 id="marketplace-mosaic-title" className="scroll-mt-[calc(var(--site-header-height,163px)+17px)] text-[20px] font-extrabold tracking-[-0.035em] text-white sm:text-[26px]">Browse the marketplace</h2>
          <p className="mt-1 text-[13px] text-white/58">Discover all rewards</p>
        </div>
        <Link href="/browse" className="zl-see-all">See all prizes</Link>
      </div>

      <div className="relative">
        <div
          ref={trackRef}
          className="zl-noscroll relative z-10 flex cursor-grab touch-auto select-none gap-3 overflow-x-auto overscroll-x-contain px-4 pb-3 active:cursor-grabbing sm:gap-5 sm:px-6 lg:px-[clamp(3rem,6vw,7rem)]"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={() => { dragRef.current.active = false; }}
          onClickCapture={(event) => {
            if (dragRef.current.moved) {
              event.preventDefault();
              event.stopPropagation();
              dragRef.current.moved = false;
            }
          }}
          onDragStart={(event) => event.preventDefault()}
        >
          {columns.map(column => column.length === 1
            ? <MarketplaceFeatureCard key={column[0].href} item={column[0]} />
            : <div key={column[0].href} className="flex shrink-0 flex-col gap-[7px] self-stretch">
                {column.map(item => <MarketplaceCompactCard key={item.href} item={item} />)}
              </div>)}
        </div>
        <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 z-20 w-[8vw] bg-gradient-to-r from-[#031b44] to-transparent" />
        <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 z-20 w-[8vw] bg-gradient-to-l from-[#031b44] to-transparent" />
        <button type="button" aria-label="Scroll marketplace left" disabled={!edges.left} onClick={() => scroll(-1)} className="absolute left-[clamp(1rem,2.5vw,3rem)] top-1/2 z-30 hidden h-11 w-11 -translate-y-1/2 place-items-center rounded-full border border-white/25 bg-[#00132e]/95 text-2xl text-white hover:border-cyan-300 disabled:pointer-events-none disabled:opacity-30 sm:grid">‹</button>
        <button type="button" aria-label="Scroll marketplace right" disabled={!edges.right} onClick={() => scroll(1)} className="absolute right-[clamp(1rem,2.5vw,3rem)] top-1/2 z-30 hidden h-11 w-11 -translate-y-1/2 place-items-center rounded-full border border-white/25 bg-[#00132e]/95 text-2xl text-white hover:border-cyan-300 disabled:pointer-events-none disabled:opacity-30 sm:grid">›</button>
      </div>
    </section>
  );
}
