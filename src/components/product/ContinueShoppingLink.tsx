"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { isPublicShoppingOrigin } from "@/lib/personal-demo/shared-view";
import { productBrowseReturnPath } from "@/lib/catalog/product-return";
import { useSyncExternalStore } from "react";
import { resultShoppingHref } from "@/lib/catalog/viewed-product";

const subscribe = () => () => {};
export function ContinueShoppingLink({ slug, className, label = "Continue shopping" }: { slug: string; className?: string; label?: string }) {
  const query = useSearchParams();
  const origin = query.get("reward") === slug ? query.get("browse") : null;
  const publicOrigin = origin && isPublicShoppingOrigin(origin) ? productBrowseReturnPath(origin) : null;
  const remembered = useSyncExternalStore(subscribe, () => resultShoppingHref(slug), () => "/");
  const href = publicOrigin ?? remembered;
  return <Link href={href} className={className}>{label}</Link>;
}
