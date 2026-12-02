import { describe, expect, it } from "vitest";
import { detachedInstructionsPath, detachedProductPath, entrySelectionMark, mobileWeeklyReceiptPath, readEntrySelectionMark, readViewMessage, restoreProductSheetSelection, retryExplicitView, sharedDestination, storeProductSheetSelection, walletDepositSelection, type ViewMessage } from "./shared-view";
import { purchaseDetail, matchingPurchaseChoice, purchaseReviewDetail } from "./purchase-view";
import { readLedgerView } from "./ledger-view";
import { retailerView } from "./retailer-view";

it("a friend follows the same shopping return through a selected declined offer", () => {
  const offer = "11111111-1111-4111-8111-111111111111";
  const browse = "/browse?q=Hydro+Flask#prize-hydro-flask";
  const target = "/account/declined-offers?" + new URLSearchParams({ offer, browse }) + "#declined-offer-" + offer;
  const arrival = new URL(sharedDestination(target)!, "https://example.test");
  expect(arrival.searchParams.get("browse")).toBe(browse);
  expect(arrival.hash).toBe("#declined-offer-" + offer);
  expect(sharedDestination("/account/declined-offers?browse=" + encodeURIComponent(browse))).toBe("/account/declined-offers");
});

describe("shopping views shared between demo devices", () => {
  it("carries a public search only on the selected fulfillment record", () => {
    const selected = "/account/orders?rewardId=11111111-1111-4111-8111-111111111111";
    const search = "/browse?q=Dunkin#prize-dunkin-card";
    const show = (href: string, origin: string) => new URL(sharedDestination(href + "&rewardBrowse=" + encodeURIComponent(origin))!, "https://example.test").searchParams.get("rewardBrowse");
    expect(show(selected, search)).toBe(search);
    expect(show(selected, "/account/favorites?tab=shared")).toBeNull();
    expect(show("/account/orders?filter=fulfilled", search)).toBeNull();
  });
  it("carries the public shopping return into the guest’s active ticket and skips private account returns", () => {
    const ticket = "/account/entries/ent_" + "a".repeat(32);
    const browse = "/browse?category=electronics#prize-instax-mini-12-camera";
    const view = sharedDestination(ticket + "?" + new URLSearchParams({ filter: "active", browse }))!;
    expect(new URL(view, "https://example.test").searchParams.get("browse")).toBe(browse);
    expect(sharedDestination(ticket + "?browse=" + encodeURIComponent("/account/favorites"))).toBe(ticket);
  });

  it("retries the rendered copy of an explicitly submitted search without replacing a later choice", () => {
    const request: ViewMessage = { code: "1234", source: "reader", url: "/browse?q=Sony", surface: "page", baseSeq: 3, mark: "", x: 0, y: 0 };
    const rendered = { ...request, mark: "tap" };
    expect(retryExplicitView(request, rendered, request.url, "/items/old", 4)).toEqual({ ...rendered, baseSeq: 4 });
    expect(retryExplicitView(request, null, "/items/old", "/items/old", 4)).toEqual({ ...request, baseSeq: 4 });
    expect(retryExplicitView(request, { ...rendered, url: "/browse?q=Apple" }, request.url, "/items/old", 4)).toBeNull();
    expect(retryExplicitView(request, null, "/items/new", "/items/old", 4)).toBeNull();
  });
  it("keeps the exact receipt anchor when the router repeats it during navigation", () => {
    const receipt = "/account/wallet?deposit=demo_deposit_001&view=history";
    expect(sharedDestination(receipt + "#purchase-deposit#purchase-deposit")).toBe(receipt + "#purchase-deposit");
    expect(sharedDestination(receipt + "#purchase-deposit#balance")).toBe(receipt);
  });
  it("keeps followers in Payment methods while the presenter edits their own card", () => {
    const href = "/account/wallet?landing=balance&view=history";
    expect(sharedDestination(href + "#wallet-edit-card/demo_card_4242")).toBe(href + "#payment-methods");
    expect(sharedDestination(href + "#funding-card-editor")).toBeNull();
    expect(sharedDestination(href + "#add-card")).toBe(href + "#add-card");
    expect(sharedDestination("/browse#wallet-edit-card/demo_card_4242")).toBe("/browse");
  });
  it("keeps the selected purchased card on a shared return to My Activity", () => {
    const id = "2ff42a9e-e7b3-4ef3-abb3-b815c78b4580";
    const href = "/account/entries?viewedReward=" + id + "#my-activity-filters";
    expect(sharedDestination(href)).toBe(href);
    expect(sharedDestination("/account/entries?viewedReward=invalid")).toBe("/account/entries");
    expect(sharedDestination("/browse?viewedReward=" + id)).toBe("/browse");
  });
  it("limits shared reward-history selections to wallet record identifiers", () => {
    const base = { source: "342f4ee4-f69b-4e27-910d-d65fae418805", code: "0789", mark: "", x: 0, y: 0, surface: "page" };
    for (const id of [base.source, "ent_" + "a".repeat(32)]) {
      const message = { ...base, detail: "reward-history:" + id, url: "/account/wallet" };
      expect(readViewMessage(JSON.stringify(message))).toMatchObject(message);
      expect(readViewMessage(JSON.stringify({ ...message, url: "/account/entries" }))).toBeNull();
    }
    expect(readViewMessage(JSON.stringify({ ...base, url: "/account/wallet", detail: "reward-history:typed text" }))).toBeNull();
  });
  it("retains public retailer names with punctuation when opening results and returning from a prize", () => {
    for (const retailer of ["Academy Sports + Outdoors", "Disney Parks/Stores", "Hotels.com®", "Walmart (Alcohol / Tobacco / Firearms Prohibited)"]) {
      const browse = "/browse?" + new URLSearchParams({ partnerCategory: "specialty-retail", retailer }) + "#prize-test";
      expect(sharedDestination(browse)).toBe(browse);
      const product = "/items/test?" + new URLSearchParams({ from: browse });
      expect(sharedDestination(product)).toBe(product);
    }
    expect(sharedDestination("/browse?retailer=unlisted%2Fprivate")).toBe("/browse");
  });
  it("returns both participants to a saved entry after opening its Crew preview", () => {
    const from = "/account/entries/ent_" + "a".repeat(32) + "#entry-crew-share";
    const product = "/items/ps5?" + new URLSearchParams({ from });
    const sheet = "/free-entry?" + new URLSearchParams({ offering: "ps5", from });
    expect(sharedDestination(product)).toBe(product);
    expect(sharedDestination(sheet)).toBe(sheet);
    expect(sharedDestination("/items/ps5?" + new URLSearchParams({ from: from.replace("crew-share", "checkout") }))).toBe("/items/ps5");
    expect(detachedProductPath(product)).toBe("/items/ps5");
    expect(detachedInstructionsPath(sheet)).toBe("/free-entry?offering=ps5#free-entry-intro");
  });
  it("returns the group to the selected recent winner after product, instructions and wallet handoffs", () => {
    const winner = "/?recent-winner=samsung-m70h-tv#recent-winners";
    for (const [path, key] of [["/items/samsung-m70h-tv", "from"], ["/free-entry", "from"], ["/account/wallet", "browse"]]) {
      const link = path + "?" + new URLSearchParams({ [key]: winner });
      expect(sharedDestination(link)).toBe(link);
    }
    expect(sharedDestination("/?recent-winner=samsung-m70h-tv#ending-soon")).toBe("/#ending-soon");
  });
  it("carries a recognized Popular Rewards brand only on its homepage row", () => {
    expect(sharedDestination("/?reward-brand=nintendo#popular-rewards")).toBe("/?reward-brand=nintendo#popular-rewards");
    expect(sharedDestination("/?reward-brand=not-in-directory#popular-rewards")).toBe("/#popular-rewards");
    expect(sharedDestination("/?reward-brand=nintendo#ending-soon")).toBe("/#ending-soon");
  });
  it("keeps the chosen homepage product when a return repeats the same scrolling destination", () => {
    for (const [query, fragment] of [
      ["marketplace-prize=ps5", "#marketplace-mosaic-title"], ["recent-winner=samsung-m70h-tv", "#recent-winners"],
      ["reward-brand=nintendo", "#popular-rewards"], ["ending-prize=ps5", "#ending-soon"],
      ["choice-prize=ps5", "#dollar-choice-title"], ["upgrade-prize=ps5", "#dollar-choice-light-title"],
    ]) {
      const original = "/?" + query + fragment;
      expect(sharedDestination(original + fragment)).toBe(original);
    }
    expect(sharedDestination("/?reward-brand=nintendo#popular-rewards#ending-soon")).toBe("/");
  });
  it("keeps the exact public homepage selection and omits a visitor's Crew search", () => {
    for (const from of ["/?activity-prize=ps5#marketplace-activity", "/?social-post=social-instagram-1#social-activity-title",
        "/?crew-person=Maya&crew-prize=ps5&crew-panel=discovery#find-your-crew-heading"]) {
      const url = "/items/ps5?" + new URLSearchParams({ from });
      expect(sharedDestination(url)).toBe(url);
      expect(sharedDestination(from)).toBe(from);
    }
    expect(sharedDestination("/?crew-person=Maya&crew-prize=ps5&crew-panel=discovery&crew-search=personal#find-your-crew-heading#find-your-crew-heading"))
      .toBe("/?crew-person=Maya&crew-prize=ps5&crew-panel=discovery#find-your-crew-heading");
    expect(sharedDestination("/?crew-person=Maya&crew-prize=ps5&crew-panel=discovery&crew-search=personal#find-your-crew-heading"))
      .toBe("/?crew-person=Maya&crew-prize=ps5&crew-panel=discovery#find-your-crew-heading");
  });
  it("preserves a favorite on both checkout detours and detaches wallet-specific returns when leaving", () => {
    const from = "/account/favorites?item=ps5&watch=1";
    for (const [path, key] of [["/free-entry", "from"], ["/account/wallet", "browse"]]) {
      const url = path + "?" + new URLSearchParams({ [key]: from });
      expect(sharedDestination(url)).toBe(url);
    }
    expect(detachedProductPath("/items/ps5?" + new URLSearchParams({ from, transaction: "old", notice: "old", walletView: "1" }))).toBe("/items/ps5");
    const browse = "/items/ps5?" + new URLSearchParams({ from: "/browse?q=Sony", quantity: "2" });
    expect(detachedProductPath(browse + "&transaction=old")).toBe(browse);
  });
  it("keeps the same wallet transaction through a product detour only while using that wallet", () => {
    const id = "aabbccdd-1234-4321-9123-001122334455";
    const receipt = "/account/wallet?view=history&transaction=" + id + "&walletView=1#transaction-" + id;
    const paths = [["/free-entry?offering=ps5", "from"], ["/items/ps5?quantity=2", "from"], ["/account/wallet?review=entry", "browse"]];
    for (const [path, key] of paths) {
      const shared = (from: string) => new URL(sharedDestination(path + "&" + new URLSearchParams({ [key]: from }))!, "https://demo.invalid").searchParams.get(key);
      expect(shared(receipt)).toBe(receipt);
      expect(shared(receipt.replace("#transaction-", "&name=private#transaction-"))).toBeNull();
      expect(shared(receipt.replace("#transaction-", "#wrong-"))).toBeNull();
    }
    const query = new URLSearchParams({ from: receipt });
    expect(detachedProductPath("/items/ps5?" + query)).toBe("/items/ps5");
    expect(detachedInstructionsPath("/free-entry?offering=ps5&" + query)).toBe("/free-entry?offering=ps5#free-entry-intro");
  });
  it("carries the expired prize and the selected expired entry only on their corresponding screens", () => {
    const id = "ent_" + "1".repeat(32);
    const declined = "/account/declined-offers?from=expired-rewards&rewardPrize=netflix-25";
    expect(sharedDestination(declined)).toBe(declined);
    for (const key of ["expiredEntry", "expiredFocus"]) {
      expect(sharedDestination("/account/wallet?rewards=expired&" + key + "=" + id)).toContain(key + "=" + id);
      expect(sharedDestination("/browse?" + key + "=" + id)).toBe("/browse");
    }
  });
  it("keeps the offer landing when navigation repeats its section name", () => {
    const offer = "/account/purchase-options/test-prize";
    const rail = "#purchase-option-rail";
    expect(sharedDestination(offer + rail.repeat(4))).toBe(offer + rail);
    expect(sharedDestination(offer + rail + "#different")).toBe(offer);
  });
  it("accepts committed shared selections only for the corresponding screen", () => {
    const source = "acde0000-0000-4000-8000-000000000001";
    const packet = { code: "0007", source, x: 0, y: 0, mark: "", surface: "page" };
    const read = (url: string, detail: string) => readViewMessage(JSON.stringify({ ...packet, url, detail }));
    for (const detail of ["postcard:address", "postcard:artwork", "postcard:note"]) {
      expect(read("/free-entry?offering=airpods", detail)).toMatchObject({ detail });
      expect(read("/account/wallet", detail)).toBeNull();
    }
    expect(read("/free-entry", "postcard:Sample Reader")).toBeNull();
    const groups = "groups:active-ent_" + "a".repeat(32) + ",wallet-" + source;
    for (const [url, detail] of [["/account/wallet", "funding:10000"], ["/account/wallet", "funding:cleared"], ["/", "social:instagram"], ["/", "crew:Maya"],
      ["/account/notifications", groups], ["/account/notifications", "groups:"], ["/account/notifications", groups + "~2"],
      ["/account/declined-offers", "declined:0:demo-gift-card"]]) {
      expect(read(url, detail)).not.toBeNull();
      expect(read("/browse", detail)).toBeNull();
    }
    expect(read("/account/wallet", "funding:1050")).toBeNull();
    expect(read("/", "crew:Private contact")).toBeNull();
    expect(read("/account/notifications", groups + ",bad")).toBeNull();
    expect(read("/account/notifications", "groups:~0")).toBeNull();
    expect(read("/account/notifications", "groups:~2~3")).toBeNull();
  });
  it("follows the same free-entry instructions without sending form data or opening a printable insert", () => {
    const instructions = "/free-entry?offering=playstation-5-slim&quantity=2";
    expect(sharedDestination(instructions + "&name=Alex&ref=DEMO-123&share=private#free-entry-intro")).toBe(instructions + "#free-entry-intro");
    expect(sharedDestination(instructions + "#print-entry-insert")).toBeNull();
    expect(sharedDestination("/free-entry/print?offering=playstation-5-slim")).toBeNull();
    expect(sharedDestination("/free-entry?offering=invalid/slug&quantity=0")).toBe("/free-entry");
  });
  it("carries the public results back from free-entry instructions and strips unrelated data", () => {
    const from = "/browse?q=PlayStation#prize-playstation-5-slim";
    const path = "/free-entry?offering=playstation-5-slim&from=" + encodeURIComponent(from) + "#free-entry-intro";
    expect(sharedDestination(path)).toBe(path);
    expect(sharedDestination("/free-entry?from=%2Faccount%2Fprofile")).toBe("/free-entry");
  });
  it("retains the instructions' return link and quantity correction on the following phone", () => {
    for (const source of ["faq", "terms"]) {
      expect(sharedDestination("/free-entry?origin=" + source)).toBe("/free-entry?origin=" + source);
    }
    for (const path of ["/terms#free-entry", "/legal#free-entry-legal-link"]) expect(sharedDestination(path)).toBe(path);
    for (const path of ["/terms", "/legal", "/privacy", "/responsible-participation", "/free-entry"]) {
      expect(sharedDestination(path + "?from=signup")).toBeNull();
    }
    expect(sharedDestination("/free-entry?origin=terms&from=signup#free-entry-intro")).toBeNull();
    expect(sharedDestination("/free-entry?origin=private")).toBe("/free-entry");
    const productSheet = "/free-entry?offering=playstation-5-slim";
    const correction = productSheet + "&quantity=invalid&recheck=1";
    expect(sharedDestination(productSheet + "&quantity=unsubmitted-text&recheck=1&name=private")).toBe(correction);
    expect(sharedDestination(correction)).toBe(correction);
  });
  it("keeps public shopping context and removes the prior wallet and printable draft on exit", () => {
    const sheet = "/free-entry?offering=playstation-5-slim&quantity=2";
    expect(detachedInstructionsPath(sheet + "&from=%2Faccount%2Ffavorites%3Fwatch%3D1&ref=private#print-entry-insert"))
      .toBe(sheet + "#free-entry-intro");
    expect(detachedInstructionsPath(sheet + "&from=%2Fbrowse%3Fq%3DSony")).toBe(sheet + "&from=%2Fbrowse%3Fq%3DSony#free-entry-intro");
  });
  it.each([
    ["/free-entry?origin=terms&from=signup&ref=private", "/free-entry?origin=terms&from=signup#free-entry-intro"],
    ["/free-entry?from=signup&name=private#print-entry-insert", "/free-entry?from=signup#free-entry-intro"],
  ])("keeps a sign-up reader in the same private instructions after a wallet change", (source, expected) => {
    expect(detachedInstructionsPath(source)).toBe(expected);
    expect(sharedDestination(expected)).toBeNull();
  });
  it("opens the individual receipt inside the same week on a phone", () => {
    const key = "acde0000-0000-4000-8000-000000000001";
    expect(sharedDestination(mobileWeeklyReceiptPath(key, "2026-11-23"))).toContain("depositWeek=2026-11-23");
    expect(mobileWeeklyReceiptPath(key)).toBe("/account/wallet?view=history&panel=deposits&depositRow=" + key + "#payment-deposits");
  });
  it("opens a new deposit from a selected transaction and keeps the returning checkout and week", () => {
    const id = "acde0000-0000-4000-8000-000000000001";
    const receipt = "purchase_fund_" + id;
    const entry = "ent_" + "1".repeat(32);
    const selected = "/account/wallet?view=history&transaction=" + id + "&walletView=1&review=entry&entry=" + entry +
      "&depositWeek=2026-11-23&deposit=old&depositList=1#transaction-" + id;
    const weekly = walletDepositSelection(selected, "weekly", receipt);
    expect(weekly.hash).toBe("#weekly-deposit-heading");
    expect(weekly.searchParams.get("weeklyDeposit")).toBe(receipt);
    expect(weekly.searchParams.get("entry")).toBe(entry);
    expect(weekly.searchParams.get("depositWeek")).toBe("2026-11-23");
    for (const stale of ["transaction", "deposit", "depositList"]) expect(weekly.searchParams.has(stale)).toBe(false);
    const mobile = walletDepositSelection(weekly.href, "deposits", receipt);
    expect(mobile.hash).toBe("#payment-deposits");
    expect(mobile.searchParams.get("depositRow")).toBe(receipt);
    expect(mobile.searchParams.has("weeklyDeposit")).toBe(false);
    expect(walletDepositSelection(mobile.href, "deposits").searchParams.has("depositRow")).toBe(false);
  });
  it("keeps exact reward and weekly receipt returns only on their intended pages", () => {
    const id = "acde0000-0000-4000-8000-000000000001";
    expect(sharedDestination("/account/orders?focusReward=" + id)).toBe("/account/orders?focusReward=" + id);
    expect(sharedDestination("/account/wallet?weeklyDeposit=" + id)).toBe("/account/wallet?weeklyDeposit=" + id);
    expect(sharedDestination("/browse?focusReward=" + id + "&weeklyDeposit=" + id)).toBe("/browse");
  });
  it("keeps decorated catalog searches and the wallet's selected reward", () => {
    for (const query of ["Sony®", "Sony 🎧", "Sony!"]) {
      const url = "/browse?" + new URLSearchParams({ q: query }) + "#search-results";
      expect(sharedDestination(url)).toBe(url);
    }
    const card = "acde0000-0000-4000-8000-000000000001";
    expect(sharedDestination("/account/wallet?rewards=ready&card=" + card)).toBe("/account/wallet?card=" + card + "&rewards=ready");
    expect(sharedDestination("/account/favorites?card=" + card)).toBe("/account/favorites");
  });
  it("retains the receipt or debit that the presenter used to reach a review", () => {
    const id = "acde0000-0000-4000-8000-000000000001";
    const entry = "ent_" + "a".repeat(32);
    const funding = "/account/wallet?view=history&review=entry&entry=" + entry + "&entryTransaction=" + id + "&entryWalletView=1&entryFromOrders=1&entryOrderFilter=fulfilled#add-funds";
    const params = new URL(sharedDestination(funding)!, "https://example.test").searchParams;
    for (const [key, value] of new URL(funding, "https://example.test").searchParams) expect(params.get(key)).toBe(value);
    expect(sharedDestination("/account/wallet?entryTransaction=" + id + "&entryWalletView=1")).toBe("/account/wallet");
    expect(sharedDestination("/account/wallet?transaction=" + id + "&depositList=receipt")).toContain("depositList=receipt");
    expect(sharedDestination("/account/wallet?depositRow=" + id + "&depositAction=receipt")).toContain("depositAction=receipt");
    expect(sharedDestination("/account/orders?rewardId=" + id + "&details=1")).toContain("details=1");
    expect(sharedDestination("/account/orders?details=1")).toBe("/account/orders");
  });
  it("shares read-only disclosure state only on the corresponding page", () => {
    const source = "acde0000-0000-4000-8000-000000000001";
    const entry = "ent_" + "a".repeat(32);
    const packet = { code: "0007", source, x: 0, y: 0, mark: "", surface: "page" };
    for (const [url, detail] of [
      ["/account/entries/" + entry, "tickets:1~next:0"],
      ["/account/notifications", "group:1:active-" + entry],
      ["/account/notifications", "group:0:wallet-" + source],
    ]) {
      expect(readViewMessage(JSON.stringify({ ...packet, url, detail }))).not.toBeNull();
      expect(readViewMessage(JSON.stringify({ ...packet, url: "/browse", detail }))).toBeNull();
    }
    expect(readViewMessage(JSON.stringify({ ...packet, url: "/account/notifications", detail: "group:1:support-" + source }))).toBeNull();
  });
  it("shares the targeted transaction and expanded groups only on the wallet, and retailer results only in the picker", () => {
    const source = "acde0000-0000-4000-8000-000000000001";
    const view = { code: "0007", source, x: 0, y: 0, mark: "", url: "/account/wallet", surface: "page" };
    const detail = "ledger:all~" + source + "~" + source;
    expect(readLedgerView(detail)).toMatchObject({ anchor: source, openRows: [source] });
    expect(readViewMessage(JSON.stringify({ ...view, detail }))).not.toBeNull();
    expect(readLedgerView("ledger:all~typed text~")).toBeNull();
    const record = "acde0000-0000-4000-8000-000000000002";
    const expanded = "ledger:entries~" + record + "~" + source + "~" + record;
    expect(readLedgerView(expanded)).toMatchObject({ anchor: record, openRows: [source], relatedRows: [record] });
    expect(readViewMessage(JSON.stringify({ ...view, detail: expanded }))).not.toBeNull();
    expect(readLedgerView(detail + "~unrecognized")).toBeNull();
    expect(readLedgerView(expanded + "~" + record)).toBeNull();
    for (const detail of [retailerView(null), retailerView([]), retailerView(["Target", "Crate & Barrel", "Macy’s"])]) {
      expect(readViewMessage(JSON.stringify({ ...view, url: "/browse", surface: "retailers", detail }))).not.toBeNull();
      expect(readViewMessage(JSON.stringify({ ...view, detail }))).toBeNull();
    }
    expect(readViewMessage(JSON.stringify({ ...view, url: "/", detail: "marketplace:playstation-5-slim" }))).not.toBeNull();
  });
  it("hands over the exact offers and remaining choice, even in a different display order", () => {
    const offers = Array.from({ length: 40 }, (_, i) => ({
      completionOptionId: "11111111-1111-4111-8111-" + String(i).padStart(12, "0"), remainingCents: 2400,
    }));
    const selected = [offers[12].completionOptionId, offers[1].completionOptionId];
    for (const decline of [false, true]) {
      const detail = purchaseDetail(offers, selected, decline, false);
      expect(matchingPurchaseChoice(detail, [...offers].reverse())).toEqual({ selected, decline, needsReview: false });
      expect(matchingPurchaseChoice(detail, offers.slice(1))).toBeNull();
      expect(matchingPurchaseChoice(detail, [{ ...offers[0], remainingCents: 100 }, ...offers.slice(1)])).toBeNull();
      const view = { code: "0789", source: "342f4ee4-f69b-4e27-910d-d65fae418805", url: "/account/purchase-options/walgreens", mark: "", x: 500, y: 500, surface: "page", detail };
      expect(readViewMessage(JSON.stringify(view))).toEqual(view);
      expect(readViewMessage(JSON.stringify({ ...view, url: "/account/wallet" }))).toBeNull();
    }
    expect(purchaseDetail(offers, [], false, true)).toBe(purchaseReviewDetail);
  });
  it("keeps a product's public search return and strips private fields from it", () => {
    const from = "/browse?q=Sony&maxValue=75#prize-headphones";
    const asProduct = (returnTo: string) => "/items/headphones?" + new URLSearchParams({ from: returnTo });
    expect(sharedDestination(asProduct("/browse?private=hidden&maxValue=75&q=Sony#prize-headphones"))).toBe(
      asProduct(from.replace("q=Sony&maxValue=75", "maxValue=75&q=Sony")),
    );
    expect(sharedDestination(asProduct("/account/wallet?reward=secret"))).toBe("/items/headphones");
  });
  it("keeps the Ending Soon card in rewards and funding without sending private return routes", () => {
    const browse = "/?ending-prize=headphones#ending-soon";
    for (const [path, key] of [["/items/headphones", "from"], ["/account/wallet", "browse"], ["/account/wallet", "rewardBrowse"]]) {
      const destination = path + "?" + new URLSearchParams({ [key]: browse });
      expect(sharedDestination(destination)).toBe(destination);
      expect(sharedDestination(path + "?" + new URLSearchParams({ [key]: "/account/favorites?tab=shared" }))).toBe(path);
    }
    expect(sharedDestination('/browse?q=50%22+TV')).toBe('/browse?q=50%22+TV');
  });
  it("keeps the selected favorite and the return path from an alert", () => {
    const favorite = "/account/favorites?item=playstation&watch=1";
    const product = "/items/playstation?" + new URLSearchParams({ from: favorite });
    expect(sharedDestination(favorite)).toBe(favorite);
    expect(sharedDestination(product)).toBe(product);
    const ticket = "/account/entries/ent_a9?fromUpdates=1&updateCategory=entries";
    expect(sharedDestination(ticket)).toBe(ticket);
  });
  it("passes an exact ticket count and price in a marker without changing the selection", () => {
    for (const [quantity, totalCents] of [[3, 300], [2147483647, Number.MAX_SAFE_INTEGER]]) {
      const mark = entrySelectionMark(quantity, totalCents);
      expect(mark).toMatch(/^[a-z0-9]{1,20}$/);
      expect(readEntrySelectionMark(mark!)).toEqual({ quantity, totalCents });
    }
    expect(readEntrySelectionMark("eq13")).toBeNull();
  });
  it("keeps an exact reward, entry, and published shopping search", () => {
    expect(sharedDestination("/account/wallet?rewardId=rw_42&view=history#reward-pass")).toBe(
      "/account/wallet?rewardId=rw_42&view=history#reward-pass",
    );
    expect(sharedDestination("/account/entries/ent_a9?entries=open")).toBe(
      "/account/entries/ent_a9?entries=open",
    );
    expect(sharedDestination("/browse?q=Sony+TV&min=25")).toBe("/browse?min=25&q=Sony+TV");
  });
  it("keeps a completed decline, a saved share and both home choice rails exact", () => {
    const id = "00000000-0000-4000-9000-000000000001";
    const receipt = "/account/favorites?share=" + id + "&tab=shared";
    const decline = "/account/declined-offers?offer=" + id + "#declined-offer-" + id;
    for (const path of [receipt, decline]) expect(sharedDestination(path)).toBe(path);
    for (const from of [receipt, "/?choice-prize=ps5#dollar-choice-title", "/?upgrade-prize=ps5#dollar-choice-light-title"]) {
      const url = "/items/ps5?" + new URLSearchParams({ from });
      expect(sharedDestination(url)).toBe(url);
    }
    expect(sharedDestination("/items/ps5?share=" + id)).toBe("/items/ps5");
    expect(sharedDestination("/account/favorites?share=nope&tab=shared")).toBe("/account/favorites?tab=shared");
    expect(sharedDestination("/browse?q=PS5%2C+no+gift+cards")).toBe("/browse?q=PS5%2C+no+gift+cards");
  });
  it("scopes the entry explanation and public filter controls to their own screens", () => {
    const message = { code: "0007", source: "342f4ee4-f69b-4e27-910d-d65fae418805", x: 0, y: 0, mark: "" };
    for (const extra of [{ url: "/browse?q=Sony", surface: "filters", detail: "75:all:0:featured::75" },
        { url: "/items/ps5", surface: "info", detail: "entry-details" }]) {
      expect(readViewMessage(JSON.stringify({ ...message, ...extra }))).toMatchObject(extra);
      expect(readViewMessage(JSON.stringify({ ...message, ...extra, url: "/account/wallet" }))).toBeNull();
      expect(readViewMessage(JSON.stringify({ ...message, ...extra, detail: "anything typed" }))).toBeNull();
    }
  });
  it("keeps the selected quantity and photo behind each product information sheet", () => {
    const base = { code: "0007", source: "342f4ee4-f69b-4e27-910d-d65fae418805", x: 0, y: 0, mark: "", surface: "info", url: "/items/speaker" };
    const productSelection = entrySelectionMark(3, 300) + "~photo:1";
    for (const detail of [undefined, "entry-details", "fulfillment"]) {
      const message = { ...base, detail, productSelection };
      const accepted = readViewMessage(JSON.stringify(message));
      expect(accepted).toMatchObject({ productSelection });
      const stored = storeProductSheetSelection(accepted!);
      expect(stored).not.toHaveProperty("productSelection");
      expect(restoreProductSheetSelection({ ...stored, seq: 12 })).toMatchObject({ seq: 12, detail, productSelection });
      expect(readViewMessage(JSON.stringify({ ...message, url: "/account/wallet" }))).toBeNull();
      expect(readViewMessage(JSON.stringify({ ...message, surface: "page" }))).toBeNull();
      expect(readViewMessage(JSON.stringify({ ...message, productSelection: "not a shopping choice" }))).toBeNull();
    }
  });
  it("retains exact homepage, category and activity return destinations on a guest", () => {
    const entry = "ent_" + "1".repeat(32);
    for (const from of ["/?marketplace-prize=lg-tv#marketplace-mosaic-title", "/browse?q=Sony#category-preview~top~electronics~sony-headphones"]) {
      const product = "/items/sony-headphones?" + new URLSearchParams({ from });
      expect(sharedDestination(product)).toBe(product);
    }
    expect(sharedDestination("/account/purchase-options/test?activityEntry=" + entry + "&activityFilter=completion")).toContain("activityEntry=" + entry + "&activityFilter=completion");
    expect(sharedDestination("/account/entries?viewed=" + entry)).toContain("viewed=" + entry);
    expect(sharedDestination("/account/entries?viewed=invalid")).toBe("/account/entries");
  });

  it("shares only recognized controls for each destination", () => {
    const base = { source: "342f4ee4-f69b-4e27-910d-d65fae418805", code: "0789", mark: "", x: 500, y: 500 };
    for (const [url, surface, detail] of [
      ["/faq", "page", "faq:wallet:1010"], ["/account/wallet", "page", "ledger:funding"],
      ["/items/ps5", "page", entrySelectionMark(3, 300)!], ["/account/orders", "page", "order:rw_123"],
      ["/faq", "page", "faq:wallet:s:gAI="], ["/faq", "page", "faq:wallet:a:gAI="], ["/account/wallet", "page", "ledger:funding:2024-01-01:2024-01-31:"],
      ["/account/wallet", "page", "ledger:all:::" + base.source],
      ["/account/wallet", "page", "deposit-list:" + base.source], ["/account/wallet", "page", "deposit-list:closed"],
      ["/", "page", "hero:3"],
      ["/browse?category=groceries", "page", "rail:grocery-easy:pasta-night"],
      ["/browse?category=groceries", "page", "rail:grocery-occasion:weekend-breakfast"],
      ["/items/ps5", "page", entrySelectionMark(3, 300)! + "~photo:1"], ["/items/card", "info", "fulfillment"],
      ["/", "page", "bundle:" + "01".repeat(24) + "::0"],
      ["/browse", "filters", "25:all:0:featured::25~everyday-items"],
      ["/account/purchase-options/test", "page", "pc1:review:info"],
    ]) {
      expect(readViewMessage(JSON.stringify({ ...base, url, surface, detail }))).toBeTruthy();
      expect(readViewMessage(JSON.stringify({ ...base, url: "/about", surface, detail }))).toBeNull();
    }
  });
  it("keeps typed wallet search text and uncommitted date ranges out of the presentation", () => {
    const base = { source: "342f4ee4-f69b-4e27-910d-d65fae418805", code: "0789", mark: "", x: 500, y: 500, url: "/account/wallet", surface: "page" };
    for (const detail of ["ledger:all:::my private search", "ledger:funding:2026-02-01:2025-01-01:*"]) {
      expect(readViewMessage(JSON.stringify({ ...base, detail }))).toBeNull();
    }
  });
  it("drops credentials, private routes and external destinations", () => {
    for (const route of [
      "/login",
      "/account/profile",
      "/account/security",
      "/support",
      "/api/personal-demo",
      "//example.com/browse",
    ])
      expect(sharedDestination(route)).toBeNull();
    expect(sharedDestination("/?access_token=private#demo-invite=secret")).toBe("/");
    expect(sharedDestination("/account/wallet?next=https%3A%2F%2Fexample.com&view=history")).toBe(
      "/account/wallet?view=history",
    );
  });
  it("only accepts a visual marker and a known shopping panel", () => {
    const message = {
      source: "342f4ee4-f69b-4e27-910d-d65fae418805",
      code: "0789",
      surface: "info",
      url: "/items/tv",
      mark: "tap",
      x: 100,
      y: 400,
    };
    expect(readViewMessage(JSON.stringify(message))).toEqual(message);
    for (const patch of [
      { x: 1001 },
      { surface: "purchase" },
      { url: "/items/tv?secret=1" },
      { mark: "Enter a password" },
    ]) {
      expect(readViewMessage(JSON.stringify({ ...message, ...patch }))).toBeNull();
    }
  });
});
