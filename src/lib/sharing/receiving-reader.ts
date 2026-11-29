import "server-only";
import { createClient } from "@/lib/supabase/server";
import { createClient as shoppingClient } from "@/lib/personal-demo/shopper";
import { parseSharedProductContext } from "./receiving";
import { parseSavedProductShares } from "./saved-shares";
export async function getSharedProductContext(slug: string, token: unknown, signedIn: boolean, savedShareId?: string) {
  let db = await createClient();
  let resolved = typeof token === "string" && /^[0-9a-f-]{36}$/i.test(token) ? token : null;
  if (signedIn && savedShareId) {
    const shopper = await shoppingClient();
    const { data, error } = await shopper.rpc("get_saved_product_shares");
    const receipt = !error && parseSavedProductShares(data)?.find(share =>
      share.id === savedShareId && share.slug === slug && share.demo && share.token &&
      (token === undefined || token === share.token));
    if (receipt) {
      db = shopper;
      resolved = receipt.token;
    }
  }
  if (!resolved && signedIn) {
    const { data, error } = await db.rpc("get_received_product_shares");
    const shares = error ? null : parseSavedProductShares(data);
    resolved = shares?.find(share => share.slug === slug && (!savedShareId || share.id === savedShareId))?.token ?? null;
  }
  if (!resolved) return null;
  const { data } = await db.rpc("product_share_context", { p_token: resolved, p_slug: slug });
  return parseSharedProductContext(data);
}
