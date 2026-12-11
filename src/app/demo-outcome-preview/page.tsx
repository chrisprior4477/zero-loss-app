import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { demoProducts } from "@/lib/catalog/demo-products";
import { placeholderDiscoveryOpportunities, placeholderFeaturedOpportunities } from "@/lib/home/placeholder-data";
import { OutcomePreview } from "./OutcomePreview";

export const metadata: Metadata = {
  title: "Demo outcome marker preview",
  robots: { index: false, follow: false },
};

export default async function DemoOutcomePreviewPage({ searchParams }: {
  searchParams: Promise<{ look?: string }>;
}) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { look } = await searchParams;
  const endingSoon = ["milani-color-fetish-lipstick", "nike-court-shot-shoes", "milani-stay-put-eyeliner"]
    .flatMap(slug => {
      const item = [...placeholderFeaturedOpportunities, ...placeholderDiscoveryOpportunities]
        .find(opportunity => opportunity.href === "/items/" + slug);
      return item ? [item] : [];
    });
  const browse = ["milani-color-fetish-lipstick", "nike-court-shot-shoes", "playstation-5-slim", "milani-baked-blush"]
    .flatMap(slug => {
      const product = demoProducts.find(item => item.slug === slug);
      return product ? [product] : [];
    });
  return <OutcomePreview initialLook={look} endingSoon={endingSoon} browse={browse} />;
}
