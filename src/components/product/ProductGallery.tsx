"use client";

import Image from "next/image";
import { useCallback, useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import type { DemoProduct } from "@/lib/catalog/demo-products";
import { FavoriteButton } from "@/components/ui/FavoriteButton";
import { DemoOutcomeLetter } from "@/components/catalog/DemoOutcomeLetter";
import { ProductInfoDialog } from "./ProductInfoDialog";
import { usePersonalDemoSession } from "@/components/layout/PersonalDemoSession";
import { rememberFirstProductChoice, takeFirstProductChoice } from "@/lib/personal-demo/first-product-view";
import styles from "./product-entry-layout.module.css";

export function ProductGallery({ gallery, title, slug, signedOutCompact = false, compact = false, productInfo }: Pick<DemoProduct, "gallery" | "title" | "slug"> & { signedOutCompact?: boolean; compact?: boolean; productInfo?: ReactNode }) {
  const [selected, setSelected] = useState(0);
  const personalDemo = usePersonalDemoSession();
  const choosePhoto = useCallback((index: number) => {
    setSelected(index);
    if (!personalDemo || location.pathname !== "/items/" + slug) return;
    const page = location.pathname + location.search;
    const saved = history.state?.zeroLossProductPhoto;
    if (saved?.page !== page || saved.index !== index) {
      try { history.replaceState({ ...history.state, zeroLossProductPhoto: { page, index } }, ""); }
      catch { /* The shopper can still change pictures if history is unavailable. */ }
    }
  }, [personalDemo, slug]);
  useLayoutEffect(() => {
    const saved = history.state?.zeroLossProductPhoto;
    if (!personalDemo || saved?.page !== location.pathname + location.search) return;
    if (Number.isInteger(saved.index) && saved.index >= 0 && saved.index < gallery.length) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSelected(saved.index);
    }
  }, [personalDemo, slug, gallery.length]);
  useEffect(() => {
    if (!personalDemo) return;
    const frame = requestAnimationFrame(() => {
      const index = takeFirstProductChoice("photo");
      if (index !== undefined && index >= 0 && index < gallery.length) choosePhoto(index);
    });
    return () => cancelAnimationFrame(frame);
  }, [personalDemo, gallery.length, choosePhoto]);
  useEffect(() => {
    const follow = (event: Event) => {
      const match = /^photo:(\d{1,3})$/.exec((event as CustomEvent<string>).detail);
      if (match && Number(match[1]) < gallery.length) choosePhoto(Number(match[1]));
    };
    window.addEventListener("zl-demo-follow-page-detail", follow);
    return () => window.removeEventListener("zl-demo-follow-page-detail", follow);
  }, [gallery.length, choosePhoto]);
  const image = gallery[selected];

  const picture = <Image
          src={image.src}
          alt={image.alt}
          fill
          priority
          sizes="(max-width: 640px) calc(100vw - 2rem), (max-width: 768px) 100vw, 54vw"
          className={compact ? image.fit === "cover" ? styles.galleryImageCover : styles.galleryImage : image.fit === "cover" ? "object-cover" : image.fit === "reward" ? "object-contain p-2 sm:p-3" : "object-contain p-5 sm:p-9"}
        />;

  return (
    <div data-demo-gallery-index={gallery.length > 1 ? selected : undefined} className={compact ? styles.gallery : undefined}>
      <div className={compact ? styles.media : `relative overflow-hidden rounded-3xl border border-white/15 bg-white shadow-[0_24px_70px_rgba(0,0,0,.2)] ${signedOutCompact ? "h-36 min-[480px]:h-64 lg:aspect-[4/3] lg:h-auto" : "aspect-[16/9] sm:aspect-[4/3]"}`}>
        {compact && productInfo ? <ProductInfoDialog title="Product info" triggerLabel={`Product info for ${title}`} variant="ticket" className={styles.imageOpen} label={<>{picture}<span className={styles.productInfoLabel}>Product info</span></>}>
          {productInfo}
        </ProductInfoDialog> : picture}
        {compact && !productInfo ? <ProductInfoDialog title={title} className={styles.imageOpen} label={<span className="sr-only">View pictures of {title}</span>}>
          <Image src={image.src} alt={image.alt} width={1000} height={700} className={styles.enlargedImage} />
          {gallery.length > 1 ? <div className={styles.enlargedThumbs}>{gallery.map((picture, index) => <button key={`${picture.src}-${index}`} type="button" aria-label={`Show enlarged image ${index + 1} of ${gallery.length}`} aria-pressed={selected === index} onClick={() => choosePhoto(index)}><Image src={picture.src} alt="" fill sizes="70px" className="object-contain p-1" /></button>)}</div> : null}
        </ProductInfoDialog> : null}
        <DemoOutcomeLetter product={slug} />
        <FavoriteButton itemName={title} itemHref={`/items/${slug}`} size="large" className={`absolute right-3 top-3 z-10 sm:right-5 sm:top-5 ${compact ? styles.favorite : ""}`} />
      </div>
      {gallery.length > 1 ? <div className={compact ? styles.thumbs : signedOutCompact ? "mt-2 flex gap-2 overflow-x-auto pb-1 lg:mt-3 lg:gap-3" : "mt-2 flex gap-2 overflow-x-auto pb-1 sm:mt-3 sm:gap-3"} aria-label={`${title} image gallery`}>
        {gallery.map((galleryImage, index) => (
          <button
            key={`${galleryImage.src}-${index}`}
            type="button"
            onClick={() => { rememberFirstProductChoice("photo", index); choosePhoto(index); }}
            data-demo-photo-choice={index}
            aria-label={`Show image ${index + 1} of ${gallery.length}`}
            aria-pressed={selected === index}
            className={compact ? styles.thumb : `relative shrink-0 overflow-hidden rounded-xl bg-white transition ${signedOutCompact ? "h-10 w-14 lg:h-20 lg:w-24" : "h-12 w-16 sm:h-20 sm:w-24"} ${selected === index ? "ring-3 ring-cyan-300" : "border border-white/25 opacity-75 hover:opacity-100"}`}
          >
            <Image src={galleryImage.src} alt="" fill sizes={compact ? "44px" : "(max-width: 640px) 64px, 96px"} className={compact ? styles.thumbImage : galleryImage.fit === "reward" ? "object-contain p-1" : "object-contain p-2"} />
          </button>
        ))}
      </div> : null}
    </div>
  );
}
