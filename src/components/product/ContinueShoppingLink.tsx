"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { resultShoppingHref } from "@/lib/catalog/viewed-product";

const subscribe = () => () => {};
export function ContinueShoppingLink({ slug, className, label = "Continue shopping" }: { slug: string; className?: string; label?: string }) {
  const href = useSyncExternalStore(subscribe, () => resultShoppingHref(slug), () => "/");
  return <Link href={href} className={className}>{label}</Link>;
}
