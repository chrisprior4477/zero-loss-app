import { expect, test } from "vitest";
import { entryFundingAmounts, entryReviewFundingHref, entryReviewHref, fundingHref, fundingReturnPath, purchaseOptionReturnPath } from "./funding-navigation";
import { productEntryHref, fundedProductEntryHref } from "@/lib/entries/return-intent";
import { productBrowseReturnHref } from "@/lib/catalog/product-return";
import { authNavigationHref, entryReturnPath, signInReturnPath } from "@/lib/auth/entry-return";
import { accountReturnPath } from "@/lib/auth/account-return";
import { sharedDestination } from "@/lib/personal-demo/shared-view";

test("an active ticket’s shopping return survives entry review and adding demo funds", () => {
  const entry = "ent_" + "a".repeat(32);
  const browse = "/browse?category=electronics#prize-instax-mini-12-camera";
  const review = entryReviewHref(entry, 2, "active", { browse });
  const funding = entryReviewFundingHref("instax-mini-12-camera", entry, 2, "active", { browse });
  for (const path of [review, funding]) {
    expect(accountReturnPath(path)).toBe(path);
    expect(new URL(sharedDestination(path)!, "https://example.test").searchParams.get("browse")).toBe(browse);
  }
  expect(fundingReturnPath(funding)).toBe(funding);
  expect(fundingReturnPath(funding.replace(encodeURIComponent(browse), encodeURIComponent("/account/profile")))).toBeNull();
});

test("a purchase choice retains its public shopping return on both devices through funding", () => {
  const entry = "ent_" + "a".repeat(32);
  const choice = "11111111-1111-4111-8111-111111111111";
  const browse = "/?ending-prize=nike-court-shot-shoes#ending-soon";
  const wallet = fundingHref("nike-court-shot-shoes", entry, undefined, browse, choice);
  const offer = "/account/purchase-options/nike-court-shot-shoes?" + new URLSearchParams({ option: entry, choice, browse });
  expect(fundingReturnPath(wallet)).toBe(wallet);
  expect(purchaseOptionReturnPath(offer)).toBe(offer);
  for (const path of [offer, wallet]) {
    expect(accountReturnPath(path)).toBe(path);
    expect(new URL(sharedDestination(path)!, "https://example.test").searchParams.get("browse")).toBe(browse);
    const privatePath = path.replace(encodeURIComponent(browse), encodeURIComponent("/account/profile"));
    expect(signInReturnPath(privatePath)).toBeNull();
  }
});

test("both browsers carry the same reviewed choice through the wallet, sign-in and the offer", () => {
  const entry = "ent_11111111111111111111111111111111";
  const choice = "11111111-1111-4111-8111-111111111111." + "f".repeat(32);
  const wallet = fundingHref("dunkin", entry, undefined, undefined, choice);
  const checkout = "/account/purchase-options/dunkin?option=" + entry + "&resume=wallet&choice=" + choice;
  expect(fundingReturnPath(wallet)).toBe(wallet);
  expect(purchaseOptionReturnPath(checkout)).toBe(checkout);
  for (const path of [wallet, checkout]) {
    expect(accountReturnPath(path)).toContain("choice=" + choice);
    expect(sharedDestination(path)).toContain("choice=" + choice);
    expect(accountReturnPath(path.replace(choice, choice + "."))).toBeNull();
  }
  expect(fundingReturnPath(wallet.replace(choice, choice.slice(0, -1)))).toBeNull();
  expect(purchaseOptionReturnPath(checkout + ".other")).toBeNull();
});

test("an option alert returns through funding with its exact ticket and category", () => {
  const entry = "ent_11111111111111111111111111111111";
  const wallet = fundingHref("dunkin", entry, undefined, undefined, undefined, undefined, "options");
  expect(fundingReturnPath(wallet)).toBe(wallet);
  expect(wallet).toContain(`entry=${entry}&updateCategory=options#add-funds`);
  expect(fundingReturnPath(wallet.replace(`&entry=${entry}`, ""))).toBeNull();
  const offer = `/account/purchase-options/dunkin?option=${entry}&resume=wallet&fromUpdates=1&updateCategory=options`;
  expect(purchaseOptionReturnPath(offer)).toBe(offer);
  expect(purchaseOptionReturnPath(offer + "&updateCategory=wins")).toBeNull();
  expect(purchaseOptionReturnPath(offer.replace("updateCategory=options", "updateCategory=unknown"))).toBeNull();
});

test("additional-entry funding preserves the exact review and quantity through sign-in", () => {
  const id = "ent_11111111111111111111111111111111";
  const funding = entryReviewFundingHref("playstation-5-slim", id, 23);
  expect(funding).toBe(`/account/wallet?view=history&from=playstation-5-slim&entry=${id}&quantity=23&review=entry#add-funds`);
  expect(fundingReturnPath(funding)).toBe(funding);
  expect(signInReturnPath(funding)).toBe(funding);
  const back = entryReviewHref(id, 23);
  expect(signInReturnPath(back)).toBe(back);
  const origin = { transaction: "11111111-1111-1111-1111-111111111111", walletView: "1", fromOrders: "1", orderFilter: "fulfilled" };
  const fromOrders = entryReviewFundingHref("playstation-5-slim", id, 23, "active", origin);
  expect(fromOrders).toContain("&entryFromOrders=1&entryOrderFilter=fulfilled");
  expect(fundingReturnPath(fromOrders)).toBe(fromOrders);
  expect(signInReturnPath(fromOrders)).toBe(fromOrders);
  const review = entryReviewHref(id, 23, "active", origin);
  expect(review).toContain("&fromOrders=1&orderFilter=fulfilled");
  expect(signInReturnPath(review)).toBe(review);
  expect(signInReturnPath(back.replace("quantity=23", "quantity=2147483648"))).toBeNull();
  expect(fundingReturnPath(funding.replace("&review=entry", "&review=entry&next=https://evil.test"))).toBeNull();
});

test("entry shortfalls use exact cents and only the new deposit rounds up to whole dollars", () => {
  expect(entryFundingAmounts(100, 23, 2200)).toEqual({ shortfallCents: 100, depositCents: 100 });
  expect(entryFundingAmounts(100, 1, 25)).toEqual({ shortfallCents: 75, depositCents: 100 });
  expect(entryFundingAmounts(100, 23, 2300)).toEqual({ shortfallCents: 0, depositCents: 0 });
  expect(entryFundingAmounts(null, 23, 2200)).toBeUndefined();
  expect(entryFundingAmounts(100, 23, null)).toBeUndefined();
  expect(entryFundingAmounts(Number.MAX_SAFE_INTEGER, 2, 0)).toBeUndefined();
});

test.each([
  "/browse?category=electronics&sort=fewest-left",
  "/browse?category=electronics&sort=ending-soon",
  "/browse?q=coffee+%26+tea&type=gift-cards&retailer=Dunkin%27&available=1&minValue=25&maxValue=100",
  "/rewards/nintendo",
  "/account/favorites?tab=shared&share=11111111-1111-4111-8111-111111111111",
])("shopping context survives funding, login and the product return: %s", browse => {
  const walletHref = fundingHref("playstation-5-slim", undefined, 111, browse);
  expect(fundingReturnPath(walletHref)).toBe(walletHref);
  expect(new URL(authNavigationHref("/login", walletHref), "https://example.test").searchParams.get("next")).toBe(walletHref);
  const walletQuery = new URL(walletHref, "https://example.test").searchParams;
  const back = productEntryHref(walletQuery.get("from")!, Number(walletQuery.get("quantity")), walletQuery.get("browse"));
  expect(entryReturnPath(back)).toBe(back);
  expect(signInReturnPath(back)).toBe(back);
  for (const path of [back, fundedProductEntryHref(back)]) {
    const url = new URL(path, "https://example.test");
    expect(url.pathname).toBe("/items/playstation-5-slim");
    expect(url.searchParams.get("quantity")).toBe("111");
    expect(productBrowseReturnHref(url.searchParams.get("from"))).toBe(browse);
    expect(url.hash).toBe("#enter-entry");
  }
});

test.each([
  "https://evil.test/browse", "//evil.test/browse", "/account/wallet", "/browse?next=https://evil.test",
  "/browse?category=electronics&category=gas", "/browse#wrong", "/browse\n", "/browse\\evil",
])("nested shopping addresses cannot become arbitrary redirects: %s", browse => {
  const suffix = encodeURIComponent(browse);
  expect(fundingHref("playstation-5-slim", undefined, 3, browse)).not.toContain("browse=");
  expect(signInReturnPath(`/account/wallet?view=history&from=playstation-5-slim&browse=${suffix}#add-funds`)).toBeNull();
  expect(entryReturnPath(`/items/playstation-5-slim?from=${suffix}#enter-entry`)).toBeNull();
});

test("browse context cannot replace an exact purchase option or appear without a product", () => {
  const browse = encodeURIComponent("/browse?category=electronics");
  expect(fundingHref(undefined, undefined, undefined, "/browse?category=electronics")).not.toContain("browse=");
  for (const path of [
    `/account/wallet?view=history&browse=${browse}#add-funds`,
    `/account/wallet?view=history&from=playstation-5-slim&entry=ent_11111111111111111111111111111111&browse=${browse}#add-funds`,
    `/account/wallet?view=history&from=playstation-5-slim&browse=${browse}&browse=${browse}#add-funds`,
    `/items/playstation-5-slim?from=${browse}&from=${browse}#enter-entry`,
  ]) expect(signInReturnPath(path)).toBeNull();
});

test("funding retains one exact purchase entry, never an arbitrary return URL", () => {
  const entry = "ent_11111111111111111111111111111111";
  const destination = `/account/wallet?view=history&from=babys-essentials-bundle&entry=${entry}#add-funds`;
  expect(fundingHref("babys-essentials-bundle", entry)).toBe(destination);
  expect(fundingReturnPath(destination)).toBe(destination);
  expect(fundingHref("babys-essentials-bundle", "https://evil.test")).not.toContain("entry=");
  expect(fundingReturnPath(`${destination.replace("#add-funds", "")}&entry=${entry}#add-funds`)).toBeNull();
  expect(fundingReturnPath(`/account/wallet?view=history&entry=${entry}#add-funds`)).toBeNull();
});

test("funding links target the form and retain the originating prize", () => {
  expect(fundingHref("samsung-m70h-tv")).toBe("/account/wallet?view=history&from=samsung-m70h-tv#add-funds");
  expect(fundingHref()).toBe("/account/wallet?view=history&panel=funding#add-funds");
  expect(fundingReturnPath(fundingHref())).toBe(fundingHref());
  expect(fundingReturnPath(fundingHref("samsung-m70h-tv"))).toBe(fundingHref("samsung-m70h-tv"));
  expect(fundingHref("samsung-m70h-tv", undefined, 4)).toBe("/account/wallet?view=history&from=samsung-m70h-tv&quantity=4#add-funds");
  expect(fundingReturnPath(fundingHref("samsung-m70h-tv", undefined, 4))).toBe(fundingHref("samsung-m70h-tv", undefined, 4));
  expect(fundingHref("samsung-m70h-tv", undefined, 111)).toBe("/account/wallet?view=history&from=samsung-m70h-tv&quantity=111#add-funds");
  expect(fundingHref("samsung-m70h-tv", "ent_11111111111111111111111111111111", 4)).not.toContain("quantity=");
});

test("invalid prize identifiers cannot turn into URL parameters or redirects", () => {
  for (const value of ["//evil.test", "../account", "thing&next=https://evil.test", "", "thing#other"]) {
    expect(fundingHref(value)).toBe("/account/wallet?view=history&panel=funding#add-funds");
  }
});

test.each([
  "https://evil.test/account/wallet?view=history#add-funds",
  "//evil.test/account/wallet?view=history#add-funds",
  "/account/wallet?view=history&from=../account#add-funds",
  "/account/wallet?view=history&from=%2F%2Fevil.test#add-funds",
  "/account/wallet?view=history&from=thing&next=https://evil.test#add-funds",
  "/account/wallet?view=history&from=thing&from=other#add-funds",
  "/account/wallet?view=card#add-funds",
  "/account/wallet?view=history#transactions",
  "/account/wallet?view=history#add-funds\n",
  "/account/wallet?view=history&from=thing&quantity=2147483648#add-funds",
  "/account/wallet?view=history&from=thing&quantity=2&quantity=3#add-funds",
  null,
  ["/account/wallet?view=history#add-funds"],
])("rejects destinations outside the exact funding path: %s", (value) => {
  expect(fundingReturnPath(value)).toBeNull();
});


test("wallet choice tokens survive sign-in without accepting arbitrary redirects or malformed tokens", () => {
  const token = "11111111-1111-4111-8111-111111111111";
  const path = fundingHref("nintendo-switch", "ent_11111111111111111111111111111111", undefined, undefined, token);
  expect(fundingReturnPath(path)).toBe(path);
  expect(signInReturnPath(path)).toBe(path);
  expect(fundingReturnPath(path.replace(token, "x"))).toBeNull();
  expect(fundingReturnPath(path.replace(/&entry=[^&]+/, ""))).toBeNull();
});
