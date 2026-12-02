import { receiptShoppingOrigin } from "../personal-demo/shared-view";

/** Keep the shopper's public catalog return when a saved offer changes state. */
export function withOfferShoppingOrigin(href: string, browse: unknown) {
  const origin = receiptShoppingOrigin(browse);
  if (!origin) return href;
  const target = new URL(href, "https://navigation.invalid");
  if (target.pathname.startsWith("/account/purchase-options/") ||
      target.pathname === "/account/declined-offers" && (target.searchParams.has("offer") || target.searchParams.has("prize"))) {
    target.searchParams.set("browse", origin);
  } else if (target.pathname === "/account/wallet" && target.searchParams.has("rewardId")) {
    target.searchParams.set("rewardBrowse", origin);
  } else return href;
  return target.pathname + target.search + target.hash;
}
