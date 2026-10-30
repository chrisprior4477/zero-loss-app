import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EntryDesignPreview } from "@/components/product/entry-preview/EntryDesignPreview";
import { getDemoProduct } from "@/lib/catalog/demo-products";
import { getOfferingAvailability } from "@/lib/catalog/availability-reader";
import { parseEntryDesign } from "@/lib/catalog/entry-designs";
import { productBrowseReturnHref } from "@/lib/catalog/product-return";

export const metadata: Metadata = { title: "Entry page design preview", robots: { index: false, follow: false } };

export default async function EntryPreviewPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ design?: string; from?: string; wallet?: string }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const product = getDemoProduct(id);
  if (!product) notFound();
  const current = (await getOfferingAvailability())?.[product.slug];
  return <EntryDesignPreview key={`${id}:${query.design}:${query.wallet}`} product={product}
    design={parseEntryDesign(query.design) ?? 1} browseHref={productBrowseReturnHref(query.from)}
    initialBalance={query.wallet === "funded" ? 2500 : 0}
    availability={current ?? null} />;
}
