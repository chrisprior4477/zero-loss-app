"use server";

import { getShoppingCatalog } from "@/lib/catalog/shopping-catalog";
import { getDemoProduct } from "@/lib/catalog/demo-products";
import { isPreviewDataEnvironment } from "@/lib/preview/environment";
import { getFavoriteSnapshot } from "./reader";
import { ensurePreviewCustomer } from "@/lib/preview/provisioning";
import { accountSession } from "@/lib/account/session";

/** Recheck a conflicting refresh against the current authenticated account. */
export async function getCurrentFavorites() {
  try {
    const session = await accountSession();
    if (session.status !== "signed_in") return { slugs: [], available: false, accountId: null };
    const { user } = session;
    return { ...await getFavoriteSnapshot(user.id), accountId: user.id };
  } catch {
    return { slugs: [], available: false, accountId: null };
  }
}
export type FavoriteResult = { status: "saved" | "removed" | "error" | "unconfirmed" | "sign-in"; message?: string };
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export async function setFavorite(productSlug: string, shouldSave: boolean): Promise<FavoriteResult> {
  if (typeof productSlug !== "string" || productSlug.length > 120 || !slugPattern.test(productSlug) || typeof shouldSave !== "boolean") {
    return { status: "error", message: "That product could not be saved. Refresh and try again." };
  }
  if (shouldSave && !getDemoProduct(productSlug)) {
    return { status: "error", message: "That product is no longer in the catalog." };
  }

  let writeStarted = false;
  try {
    const session = await accountSession();
    if (session.status === "unavailable") return { status: "error", message: "Favorites could not be updated. Please try again." };
    if (session.status !== "signed_in") return { status: "sign-in", message: "Sign in to save favorites." };
    const { db, user } = session;
    if (isPreviewDataEnvironment()) await ensurePreviewCustomer(db, user);
    if (shouldSave) {
      const catalog = await getShoppingCatalog();
      if (catalog.unavailable || catalog.unverifiedSlugs?.has(productSlug)) return { status: "error", message: "Prize availability couldn’t be verified. Please try again." };
      if (catalog.hidden.has(productSlug)) return { status: "error", message: "This prize has closed and can’t be saved." };
    }
    writeStarted = true;
    const favorites = db.from("customer_favorites");
    const { error } = shouldSave
      ? await favorites.insert({ customer_id: user.id, product_slug: productSlug })
      : await favorites.delete().eq("customer_id", user.id).eq("product_slug", productSlug);
    if (error?.code === "42501") return { status: "error", message: "Favorites could not be updated. Please try again." };
    if (error && !(shouldSave && error.code === "23505")) throw error;
    return { status: shouldSave ? "saved" : "removed" };
  } catch {
    return { status: writeStarted ? "unconfirmed" : "error", message: "Favorites could not be updated. Please try again." };
  }
}
