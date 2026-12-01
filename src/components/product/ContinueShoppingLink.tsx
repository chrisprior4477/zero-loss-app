"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { resultShoppingHref } from "@/lib/catalog/viewed-product";

const subscribe = () => () => {};
export function ContinueShoppingLink({ slug, className, label = "Continue shopping", shoppingOrigin }: { slug: string; className?: string; label?: string; shoppingOrigin?: string }) {
  const remembered = useSyncExternalStore(subscribe, () => resultShoppingHref(slug), () => "/");
  const href = shoppingOrigin ?? remembered;
  return <Link href={href} data-demo-shopping-return={shoppingOrigin ? true : undefined} className={className}>{label}</Link>;
}
