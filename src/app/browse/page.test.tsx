import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import BrowsePage from "./page";
import ProductRequestPage from "../contact/product-request/page";
import { storedActivityFixture } from "@/lib/account/activity.test-fixture";
// Full-directory integration renders hundreds of cards in jsdom.
vi.setConfig({ testTimeout: 20000 });

const account = vi.hoisted(() => ({ get: vi.fn().mockResolvedValue(null) }));
const availability = vi.hoisted(() => vi.fn().mockResolvedValue(null));
vi.mock("@/lib/catalog/availability-reader", () => ({ getOfferingAvailabilityReport: async () => ({ snapshot: await availability(), unverifiedSlugs: new Set(), incomplete: false }) }));

test("a Rare Finds preview and its category destination contain the same products", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const showModal = vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(function (this: HTMLDialogElement) { this.open = true; });
  try {
    render(await BrowsePage({ searchParams: Promise.resolve({ collection: "rare-finds" }) }));
    fireEvent.click(screen.getAllByRole("button", { name: "Categories" })[0]);
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.click(dialog.getByRole("button", { name: "Electronics" }));
    const preview = within(dialog.getByRole("region", { name: "Electronics product preview" }));
    const href = preview.getByRole("link", { name: /See all Electronics/ }).getAttribute("href")!;
    const destination = new URL(href, "https://example.test");
    expect(destination.searchParams.get("collection")).toBe("rare-finds");
    const slugs = (links: HTMLElement[]) => links.map(link => new URL((link as HTMLAnchorElement).href).pathname)
      .filter(path => path.startsWith("/items/")).sort();
    const previewSlugs = slugs(preview.getAllByRole("link"));
    expect(previewSlugs.length).toBeGreaterThan(0);
    cleanup();
    render(await BrowsePage({ searchParams: Promise.resolve(Object.fromEntries(destination.searchParams)) }));
    expect(slugs(screen.getAllByRole("link")).filter((slug, index, paths) => index === paths.indexOf(slug))).toEqual(previewSlugs);
  } finally { cleanup(); showModal.mockRestore(); vi.unstubAllGlobals(); }
});

test("the Headphones menu filters Electronics and preserves its return path", async () => {
  render(await BrowsePage({ searchParams: Promise.resolve({ category: "electronics", subcategory: "Headphones" }) }));
  expect(screen.getByRole("heading", { name: "Headphones" })).toBeTruthy();
  expect(screen.getByRole("link", { name: /Sony WH-1000XM5 Wireless Headphones/ }).getAttribute("href")).toContain("subcategory%3DHeadphones");
  expect(screen.queryByRole("link", { name: /LG OLED/ })).toBeNull();
  expect(screen.queryByRole("link", { name: /Fujifilm/ })).toBeNull();
  expect(screen.queryByRole("link", { name: /JBL Flip/ })).toBeNull();
  expect(screen.getAllByRole("link", { name: "Clear filters" })[0].getAttribute("href")).toBe("/browse?category=electronics#search-results");
});
vi.mock("@/lib/account/context", () => ({ getAccountContext: account.get }));

vi.mock("@/components/ui/FavoriteButton", () => ({ FavoriteButton: () => null }));
const navigation = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => navigation }));
beforeEach(() => {
  navigation.push.mockClear();
  navigation.replace.mockClear();
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value: function(this: HTMLDialogElement) { this.open = true; } });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value: function(this: HTMLDialogElement) { this.open = false; } });
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
});

afterEach(() => { cleanup(); vi.unstubAllGlobals(); account.get.mockResolvedValue(null); availability.mockResolvedValue(null); });
const topOptions = () => within(screen.getByRole("group", { name: "Browse options at the top" }));

test("a failed availability check never reports a verified empty search or hides a saved reward", async () => {
  vi.stubEnv("APP_DATA_ENVIRONMENT", "development-test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://ocgdfnvvjvutevgqzzgj.supabase.co");
  vi.stubEnv("VERCEL_ENV", "preview");
  try {
    const activity = storedActivityFixture();
    Object.assign(activity.activity[1], { rewardId: "samsung-reward", rewardStatus: "ready" });
    account.get.mockResolvedValue({ activity });
    render(await BrowsePage({ searchParams: Promise.resolve({ q: "Samsung", maxValue: "100" }) }));
    expect(screen.getByText("Prize count unavailable")).toBeTruthy();
    expect(screen.queryByText(/0 products|no open offers match/i)).toBeNull();
    expect(screen.getByRole("link", { name: /your reward: Samsung/i })).toBeTruthy();
    expect(screen.getByRole("list", { name: "Applied filters" }).textContent).toContain("$100 and under");
  } finally { vi.unstubAllEnvs(); }
});

test("Ending Soon ranges combine with search and budget, reset paging and preserve prize returns", async () => {
  availability.mockResolvedValue(Object.fromEntries([[25, 1], [50, 2], [75, 5], [100, 11]].map(([value, remaining]) => {
    const slug = `best-buy-${value}-gift-card`;
    const capacity = value * 3;
    return [slug, { slug, capacity, sold: capacity - remaining, remaining, entryPriceCents: 100 }];
  })));
  const query = { category: "ending-soon", ticketsLeft: "2-5", q: "Best Buy", maxValue: "100", batch: "2", type: "gift-cards" };
  render(await BrowsePage({ searchParams: Promise.resolve(query) }));
  const cards = within(screen.getByRole("region", { name: "Products" })).getAllByRole("heading");
  expect(cards.map(card => card.textContent)).toEqual(["$50 Best Buy Gift Card", "$75 Best Buy Gift Card"]);
  const ranges = within(screen.getByRole("navigation", { name: "Tickets remaining" }));
  expect(ranges.getByRole("link", { name: "2–5 left" }).getAttribute("aria-current")).toBe("true");
  const next = new URL(ranges.getByRole("link", { name: "6–10 left" }).getAttribute("href")!, "https://example.test");
  expect(next.searchParams.get("ticketsLeft")).toBe("6-10");
  expect(next.searchParams.get("batch")).toBeNull();
  expect(next.searchParams.get("q")).toBe("Best Buy");
  expect(next.searchParams.get("maxValue")).toBe("100");
  const prize = within(cards[0].closest("article")!).getByRole("link");
  expect(new URL(prize.getAttribute("href")!, "https://example.test").searchParams.get("from")).toContain("ticketsLeft=2-5");
  const bottom = within(screen.getByRole("search", { name: "Search Ending Soon at the bottom" }));
  fireEvent.change(bottom.getByRole("searchbox"), { target: { value: "Walmart" } });
  fireEvent.click(bottom.getByRole("button", { name: "Go to search results" }));
  const searchUrl = new URL(navigation.push.mock.lastCall![0], "https://example.test");
  expect(searchUrl.searchParams.get("ticketsLeft")).toBe("2-5");
  expect(searchUrl.searchParams.get("q")).toBe("Walmart");
  cleanup();
  render(await BrowsePage({ searchParams: Promise.resolve({ ...query, ticketsLeft: undefined, batch: undefined }) }));
  expect(within(screen.getByRole("region", { name: "Products" })).getAllByRole("heading").map(card => card.textContent))
    .toEqual(["$100 Best Buy Gift Card", "$25 Best Buy Gift Card", "$50 Best Buy Gift Card", "$75 Best Buy Gift Card"]);
});

test("Ending Soon treats Featured as the default and can clear an explicit Featured selection", async () => {
  const category = "ending-soon";
  const { rerender } = render(await BrowsePage({ searchParams: Promise.resolve({ category }) }));
  expect(topOptions().getByRole("button", { name: "Filter & sort" })).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Clear filters" })).toBeNull();
  rerender(await BrowsePage({ searchParams: Promise.resolve({ category, sort: "featured" }) }));
  expect(topOptions().getByRole("button", { name: /^Filter & sort/ }).querySelector("b")?.textContent).toBe("1");
  expect(screen.getByRole("link", { name: "Clear filters" }).getAttribute("href")).toBe("/browse?category=ending-soon#search-results");
});

test("ticket ranges never show closed or less-than-90%-full pools and are absent from ordinary Browse", async () => {
  availability.mockResolvedValue(Object.fromEntries([[25, 0], [50, 20], [75, 5], [100, 11]].map(([value, remaining]) => {
    const slug = `best-buy-${value}-gift-card`;
    const capacity = value * 3;
    return [slug, { slug, capacity, sold: capacity - remaining, remaining, entryPriceCents: 100 }];
  })));
  render(await BrowsePage({ searchParams: Promise.resolve({ category: "ending-soon", q: "Best Buy", type: "gift-cards" }) }));
  expect(within(screen.getByRole("region", { name: "Products" })).getAllByRole("heading").map(card => card.textContent))
    .toEqual(["$100 Best Buy Gift Card", "$75 Best Buy Gift Card"]);
  cleanup();
  render(await BrowsePage({ searchParams: Promise.resolve({ q: "Best Buy", type: "gift-cards", ticketsLeft: "1" }) }));
  expect(screen.queryByRole("navigation", { name: "Tickets remaining" })).toBeNull();
  expect(screen.getByRole("heading", { name: "$75 Best Buy Gift Card" })).toBeTruthy();
});

describe("Browse search results", () => {
  test("links an exact closed prize without offering it as an available result", async () => {
    const slug = "roku-streaming-stick-plus";
    availability.mockResolvedValue({
      [slug]: { slug, capacity: 75, sold: 75, remaining: 0, entryPriceCents: 100 },
    });
    const search = { q: "Roku streaming dongle" };
    render(await BrowsePage({ searchParams: Promise.resolve(search) }));
    const closed = within(screen.getByRole("region", { name: "Closed offering" }));
    expect(closed.getByRole("heading").textContent).toMatch(/Roku Streaming Stick.*has closed/);
    const details = new URL(closed.getByRole("link", { name: "View the prize details" }).getAttribute("href")!, "https://example.test");
    expect(details.pathname).toBe(`/items/${slug}`);
    expect(details.searchParams.get("from")).toContain("#search-results");
    cleanup();
    render(await BrowsePage({ searchParams: Promise.resolve({ ...search, available: "1" }) }));
    expect(screen.queryByRole("region", { name: "Closed offering" })).toBeNull();
  });

  test.each([
    ["Best Buy one hundred dollars", [100, 75, 50, 25]],
    ["Best Buy seventy-five dollar gift cards", [75, 50, 25]],
    ["Walmart $100", [100, 75, 50, 25]],
  ])("shows the requested gift-card amount first, then lower values for %s", async (q, amounts) => {
    render(await BrowsePage({ searchParams: Promise.resolve({ q }) }));
    const cards = within(screen.getByRole("region", { name: "Products" })).getAllByRole("heading").map(card => card.textContent);
    const retailer = q.startsWith("Best Buy") ? "Best Buy" : "Walmart";
    const expected = amounts.map(amount => `$${amount} ${retailer} Gift Card`);
    expect(cards[0]).toBe(expected[0]);
    expect(cards.filter(title => expected.includes(title))).toEqual(expected);
    expect(screen.getByText(/Includes lower-value gift cards/)).toBeTruthy();
    if (amounts[0] === 75) expect(screen.queryByRole("heading", { name: "$100 Best Buy Gift Card" })).toBeNull();
  });

  test("finds the closed $100 Best Buy denomination and leaves entry links on open cards", async () => {
    availability.mockResolvedValue(Object.fromEntries([100, 75, 50, 25].map(value => {
      const slug = `best-buy-${value}-gift-card`;
      const capacity = value * 3;
      const remaining = value === 100 ? 0 : 1;
      return [slug, { slug, capacity, sold: capacity - remaining, remaining, entryPriceCents: 100 }];
    })));
    render(await BrowsePage({ searchParams: Promise.resolve({ q: "Best Buy one hundred dollars", minValue: "50" }) }));
    const cards = within(screen.getByRole("region", { name: "Products" })).getAllByRole("heading");
    expect(cards.map(card => card.textContent)).toEqual(["$100 Best Buy Gift Card", "$75 Best Buy Gift Card", "$50 Best Buy Gift Card"]);
    const fullCard = within(cards[0].closest("article")!);
    expect(fullCard.getByText("No open entries")).toBeTruthy();
    expect(fullCard.queryByRole("link")).toBeNull();
    expect(within(cards[1].closest("article")!).getByRole("link")).toBeTruthy();
    expect(screen.getByText(/Requested value \$100/)).toBeTruthy();
    cleanup();
    render(await BrowsePage({ searchParams: Promise.resolve({ q: "Best Buy", category: "gift-cards", available: "1" }) }));
    expect(screen.queryByRole("heading", { name: "$100 Best Buy Gift Card" })).toBeNull();
    expect(screen.getByRole("heading", { name: "$75 Best Buy Gift Card" })).toBeTruthy();
  });

  test("both Ending Soon bars share a voice draft and clear the search inside the current filters", async () => {
    let speak!: (text: string) => void;
    vi.stubGlobal("SpeechRecognition", class {
      onresult?: (event: unknown) => void;
      start() { speak = text => this.onresult?.({ results: [[{ transcript: text }]] }); }
      stop() {}
    });
    render(await BrowsePage({ searchParams: Promise.resolve({ sort: "ending-soon", maxValue: "100", q: "Walmart", batch: "2" }) }));
    const top = within(screen.getByRole("search", { name: "Search Ending Soon at the top" }));
    const bottom = within(screen.getByRole("search", { name: "Search Ending Soon at the bottom" }));
    fireEvent.click(bottom.getByRole("button", { name: "Start voice search" }));
    act(() => speak("Walmart one hundred dollars"));
    expect((top.getByRole("searchbox") as HTMLInputElement).value).toBe("Walmart one hundred dollars");
    fireEvent.click(bottom.getByRole("button", { name: "Go to search results" }));
    expect(navigation.push).toHaveBeenLastCalledWith("/browse?sort=ending-soon&maxValue=100&q=Walmart+one+hundred+dollars#search-results", { scroll: false });
    fireEvent.focus(top.getByRole("searchbox"));
    fireEvent.change(top.getByRole("searchbox"), { target: { value: "unsubmitted" } });
    fireEvent.click(top.getByRole("button", { name: "Close search" }));
    expect((bottom.getByRole("searchbox") as HTMLInputElement).value).toBe("Walmart");
    fireEvent.click(bottom.getByRole("button", { name: "Clear search" }));
    expect((top.getByRole("searchbox") as HTMLInputElement).value).toBe("");
    expect(navigation.push).toHaveBeenLastCalledWith("/browse?sort=ending-soon&maxValue=100#ending-soon-search-input", { scroll: false });
  });
  test("Movie Night opens the selected collection and preserves it in product links", async () => {
    render(await BrowsePage({ searchParams: Promise.resolve({ category: "movie-night" }) }));
    expect(screen.getByRole("heading", { name: "Movie Night" })).toBeTruthy();
    for (const name of [/Samsung 50.*M70H/i, /65-inch LG OLED/i, /\$25 Netflix Gift Card/i, /\$100 Regal Gift Card/i, /\$100 The Popcorn Factory Gift Card/i]) {
      const link = screen.getByRole("link", { name });
      expect(new URL(link.getAttribute("href")!, "https://example.test").searchParams.get("from")).toBe(`/browse?category=movie-night#${link.closest("article")!.id}`);
    }
    expect(screen.queryByRole("link", { name: /Dyson V8/i })).toBeNull();
  });
  test("finds a completed Samsung result in this account without offering another entry or claiming it is missing", async () => {
    const activity = storedActivityFixture();
    Object.assign(activity.activity[1], { rewardId: "samsung-reward", rewardStatus: "ready", rewardClaimedAt: "2026-10-25T12:00:00Z" });
    account.get.mockResolvedValue({ activity });
    render(await BrowsePage({ searchParams: Promise.resolve({ q: "Samsung" }) }));
    expect(screen.getByRole("heading", { name: "No open offers match “Samsung” here." })).toBeTruthy();
    expect(screen.getByRole("link", { name: /View your reward: Samsung/ }).getAttribute("href")).toBe("/account/wallet?reward=samsung-m70h-tv&rewardId=samsung-reward");
    expect(screen.queryByRole("heading", { name: /in the catalog yet/ })).toBeNull();
    expect(screen.queryByRole("region", { name: "Products" })).toBeNull();
  });

  test("search returns an existing purchase option without reopening the offer", async () => {
    account.get.mockResolvedValue({ activity: storedActivityFixture() });
    render(await BrowsePage({ searchParams: Promise.resolve({ q: "nike court shot" }) }));
    expect(screen.getByRole("link", { name: /View your purchase option: Nike/ }).getAttribute("href")).toBe("/account/purchase-options/nike-court-shot-shoes");
  });

  test("saved activity from outside the selected price range is labeled separately", async () => {
    account.get.mockResolvedValue({ activity: storedActivityFixture() });
    render(await BrowsePage({ searchParams: Promise.resolve({ q: "nike court shot", maxValue: "10" }) }));
    expect(screen.getByRole("heading", { name: "Saved in your account · outside your filters" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /View your purchase option: Nike/ })).toBeTruthy();
  });

  test("an oversized search retains the editable text and shows a length error", async () => {
    const q = "Sony headphones " + "wireless ".repeat(60).trimEnd();
    render(await BrowsePage({ searchParams: Promise.resolve({ q }) }));
    expect(screen.getByRole("alert").textContent).toContain("Search is too long");
    expect(screen.getByRole("searchbox", { name: "Search all prizes" })).toHaveProperty("value", q);
    expect(screen.queryByRole("heading", { name: /in the catalog yet/ })).toBeNull();
  });

  test("lands at two compact discovery controls on All and Ending Soon", async () => {
    render(await BrowsePage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("heading", { name: "Browse every product" })).toBeTruthy();
    expect(topOptions().getByRole("button", { name: "Categories" })).toBeTruthy();
    expect(topOptions().getByRole("button", { name: "Filter & sort" })).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(within(screen.getByRole("region", { name: "Products" })).getAllByRole("article")).toHaveLength(24);
    const browseFooter = within(screen.getByRole("region", { name: "Didn’t find what you were looking for?" }));
    expect(browseFooter.getByRole("button", { name: "Start voice search" })).toBeTruthy();
    const footerOptions = within(browseFooter.getByRole("group", { name: "Browse options at the bottom" }));
    fireEvent.click(footerOptions.getByRole("button", { name: "Categories" }));
    expect(screen.getByRole("dialog", { name: "Find your category" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close browse options" }));
    fireEvent.click(footerOptions.getByRole("button", { name: "Filter & sort" }));
    expect(screen.getByRole("dialog", { name: "Filter & sort" })).toBeTruthy();
    expect(browseFooter.getByRole("link", { name: "Show 24 more prizes" }).getAttribute("href")).toMatch(/^\/browse\?batch=2#prize-/);
    cleanup();

    render(await BrowsePage({ searchParams: Promise.resolve({ sort: "ending-soon" }) }));
    expect(screen.getByRole("heading", { name: "Ending Soon" })).toBeTruthy();
    expect(topOptions().getByRole("button", { name: "Categories" })).toBeTruthy();
    expect(topOptions().getByRole("button", { name: "Filter & sort" })).toBeTruthy();
    expect(screen.queryByRole("complementary", { name: "Filter products" })).toBeNull();
    expect(screen.getAllByRole("article")).toHaveLength(24);
    expect(screen.getAllByRole("searchbox", { name: "Search all Ending Soon prizes" })).toHaveLength(2);
    const more = screen.getByRole("link", { name: "Next 24 Prizes" }).getAttribute("href")!;
    expect(more).toMatch(/batch=2#prize-/);
    cleanup();
    render(await BrowsePage({ searchParams: Promise.resolve({ sort: "ending-soon", batch: "2" }) }));
    expect(screen.getAllByRole("article")).toHaveLength(48);
    expect(document.getElementById(more.split("#")[1])).toBeTruthy();
    const card = screen.getAllByRole("article")[34];
    const productHref = new URL(within(card).getByRole("link").getAttribute("href")!, "https://example.test");
    expect(productHref.searchParams.get("from")).toBe(`/browse?sort=ending-soon&batch=2#${card.id}`);
  });

  test("Ending Soon switches the first-batch shortcut at batch four and opens the final 24", async () => {
    const filters = { sort: "ending-soon", maxValue: "100", available: "1" };
    const browse = async (batch: string) => render(await BrowsePage({ searchParams: Promise.resolve({ ...filters, batch }) }));
    await browse("2");
    expect(screen.getByRole("link", { name: "First 24" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Previous 24" })).toBeNull();
    cleanup();
    await browse("3");
    expect(screen.getByRole("link", { name: "First 24" }).getAttribute("href")).toBe("/browse?sort=ending-soon&available=1&maxValue=100#search-results");
    expect(screen.getByRole("link", { name: "Previous 24" }).getAttribute("href")).toMatch(/batch=2#prize-/);
    cleanup();
    await browse("4");
    expect(screen.queryByRole("link", { name: "First 24" })).toBeNull();
    const last = new URL(screen.getByRole("link", { name: "Last 24" }).getAttribute("href")!, "https://example.test");
    expect(Object.fromEntries(last.searchParams)).toEqual({ ...filters, batch: "last" });
    cleanup();
    await browse("last");
    const cards = screen.getAllByRole("article");
    expect(cards).toHaveLength(24);
    expect(`#${cards[0].id}`).toBe(last.hash);
    expect(screen.getByText(/Showing the last 24 of/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Next .* Prize/ })).toBeNull();
    const card = cards[0];
    const href = new URL(within(card).getByRole("link").getAttribute("href")!, "https://example.test");
    expect(href.searchParams.get("from")).toBe(`/browse${last.search}${last.hash}`);
    const previous = new URL(screen.getByRole("link", { name: "Previous 24" }).getAttribute("href")!, "https://example.test");
    expect(previous.searchParams.get("batch")).toBe("last-2");
    cleanup();
    await browse("last-2");
    const earlier = screen.getAllByRole("article");
    expect(earlier).toHaveLength(24);
    expect(`#${earlier[0].id}`).toBe(previous.hash);
    expect(earlier.some(item => cards.some(lastCard => lastCard.id === item.id))).toBe(false);
    expect(screen.getByRole("link", { name: "Next 24 Prizes" }).getAttribute("href")).toBe(`/browse${last.search}${last.hash}`);
  });

  test("loads the next 24 in a filtered category, preserves the card return, and starts a footer voice search at batch one", async () => {
    let speak!: (text: string) => void;
    vi.stubGlobal("SpeechRecognition", class {
      onresult?: (event: unknown) => void;
      start() { speak = text => this.onresult?.({ results: [[{ transcript: text }]] }); }
      stop() {}
    });
    const query = { category: "gift-cards", sort: "value-high", q: "gift card", maxValue: "100" };
    render(await BrowsePage({ searchParams: Promise.resolve(query) }));
    const more = screen.getByRole("link", { name: "Show 24 more prizes" }).getAttribute("href")!;
    const next = new URL(more, "https://example.test");
    expect(Object.fromEntries(next.searchParams)).toEqual({ ...query, batch: "2" });
    cleanup();

    render(await BrowsePage({ searchParams: Promise.resolve({ ...query, batch: "2" }) }));
    const cards = within(screen.getByRole("region", { name: "Products" })).getAllByRole("article");
    expect(cards).toHaveLength(48);
    expect(`#${cards[24].id}`).toBe(next.hash);
    const card = cards[34];
    const product = new URL(within(card).getByRole("link").getAttribute("href")!, "https://example.test");
    expect(product.searchParams.get("from")).toBe(`${next.pathname}${next.search}#${card.id}`);
    const footer = within(screen.getByRole("search", { name: "Search browse results at the bottom" }));
    fireEvent.click(footer.getByRole("button", { name: "Start voice search" }));
    act(() => speak("Walmart one hundred dollars"));
    expect(footer.getByRole("searchbox")).toHaveProperty("value", "Walmart one hundred dollars");
    expect(navigation.push).not.toHaveBeenCalled();
    fireEvent.click(footer.getByRole("button", { name: "Go to search results" }));
    expect(navigation.push).toHaveBeenLastCalledWith("/browse?category=gift-cards&sort=value-high&maxValue=100&q=Walmart+one+hundred+dollars#search-results", { scroll: false });
  });

  test("shows matching catalog items for familiar wording", async () => {
    render(await BrowsePage({ searchParams: Promise.resolve({ q: "TV" }) }));

    expect(screen.getByRole("heading", { name: "Search results" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Samsung 50.*M70H Mini LED 4K Smart TV/i })).toBeTruthy();
    expect(screen.getByRole("link", { name: /65-inch LG OLED evo AI C6 4K Smart TV/i })).toBeTruthy();
  });

  test("chooses a category and sorts its results without losing the applied search", async () => {
    render(await BrowsePage({ searchParams: Promise.resolve({ q: "Best Buy" }) }));
    fireEvent.click(topOptions().getByRole("button", { name: "Categories" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /Gift Cards.*Browse prizes/ }));
    expect(navigation.replace).toHaveBeenLastCalledWith("/browse?category=gift-cards&q=Best+Buy#search-results", { scroll: false });

    cleanup();
    render(await BrowsePage({ searchParams: Promise.resolve({ category: "gift-cards", q: "Best Buy", maxValue: "75" }) }));
    expect(screen.getByRole("searchbox", { name: "Search Gift Cards" })).toHaveProperty("value", "Best Buy");
    fireEvent.click(topOptions().getByRole("button", { name: /Filter & sort/ }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("radio", { name: "Highest prize value" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Apply filters" }));
    expect(navigation.replace).toHaveBeenLastCalledWith("/browse?maxValue=75&category=gift-cards&q=Best+Buy&sort=value-high#search-results", { scroll: false });
  });

  test("hides this account's closed demo prizes in browsing and restores them after reset", async () => {
    const base = { title: "", retailer: "", image: "", rewardKind: "digital", priceCents: 100, paidCents: 100, remainingCents: 0, availability: "open" };
    account.get.mockResolvedValue({ activity: { source: "stored", activity: [
      { ...base, slug: "samsung-m70h-tv", status: "prize" },
      { ...base, slug: "nike-court-shot-shoes", status: "completion" },
      { ...base, slug: "babys-essentials-bundle", status: "completed" },
      { ...base, slug: "publix-100-gift-card", status: "active" },
    ] } });
    render(await BrowsePage({ searchParams: Promise.resolve({ sort: "ending-soon" }) }));
    expect(screen.queryByRole("link", { name: /Samsung 50.*M70H/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /Nike.*Court Shot/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /Baby's Essentials Bundle/i })).toBeNull();
    cleanup();
    account.get.mockResolvedValue({ activity: { source: "customer-empty", activity: [] } });
    render(await BrowsePage({ searchParams: Promise.resolve({ sort: "ending-soon" }) }));
    expect(screen.getByRole("link", { name: /Samsung 50.*M70H/i })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Nike.*Court Shot/i })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Baby's Essentials Bundle/i })).toBeTruthy();
  });

  test("removes a won Walmart card from its gift-card listings until the demo reset", async () => {
    const params = { category: "groceries", retailer: "Walmart", type: "gift-cards" };
    account.get.mockResolvedValue({ activity: { source: "stored", activity: [{ slug: "walmart-100-gift-card", status: "prize" }] } });
    render(await BrowsePage({ searchParams: Promise.resolve(params) }));
    expect(screen.queryByRole("link", { name: /\$100 Walmart Gift Card/i })).toBeNull();
    cleanup();
    account.get.mockResolvedValue({ activity: { source: "customer-empty", activity: [] } });
    render(await BrowsePage({ searchParams: Promise.resolve(params) }));
    expect(screen.getByRole("link", { name: /\$100 Walmart Gift Card/i })).toBeTruthy();
  });

  test.each([
    { q: "kayak" },
    { q: "kayak", minValue: "5", maxValue: "25", sort: "value-high", type: "pictured", available: "1", retailer: "Best Buy" },
  ])("returns from a product request to the same search and filters: %j", async query => {
    render(await BrowsePage({ searchParams: Promise.resolve(query) }));

    expect(screen.getByRole("heading", { name: "retailer" in query ? "No “kayak” matches in Best Buy." : "We don't have “kayak” in the catalog yet." })).toBeTruthy();
    expect(screen.getByText(/Shopping should never feel like a/i)).toBeTruthy();
    expect(screen.getByText("loss.").className).toContain("text-[#31e800]");
    const request = new URL(screen.getByRole("link", { name: /Request a product/i }).getAttribute("href")!, "https://example.test");
    expect(request.pathname).toBe("/contact/product-request");
    expect(request.searchParams.get("product")).toBe("kayak");
    expect(request.hash).toBe("#product-request");
    cleanup();
    render(await ProductRequestPage({ searchParams: Promise.resolve(Object.fromEntries(request.searchParams)) }));
    expect((screen.getByLabelText("What would you like to see?") as HTMLInputElement).value).toBe("kayak");
    const back = new URL(screen.getByRole("link", { name: /Back to search/ }).getAttribute("href")!, "https://example.test");
    expect(back.pathname).toBe("/browse");
    expect(Object.fromEntries(back.searchParams)).toEqual(query);
    expect(back.hash).toBe("#search-results");
  });

  test.each(["auto", "spark plugs"])("takes %s to the Automotive directory from either search box", async query => {
    render(await BrowsePage({ searchParams: Promise.resolve({ q: query }) }));
    const matches = within(screen.getByRole("region", { name: "Matching retailer categories" }));
    expect(matches.getByRole("link", { name: /Automotive/ }).getAttribute("href"))
      .toBe(`/browse?${new URLSearchParams({ q: query, partnerCategory: "automotive" })}#search-results`);
    expect(screen.getByRole("link", { name: /\$100 AutoZone.*Gift Card/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: /\$100 Jiffy Lube.*Gift Card/ })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: `No current product listings match “${query}” yet.` })).toBeNull();
  });

  test("result-page category suggestions retain value, type, availability and sort", async () => {
    render(await BrowsePage({ searchParams: Promise.resolve({ q: "auto", minValue: "5", maxValue: "25", type: "gift-cards", available: "1", sort: "value-high" }) }));
    const matches = within(screen.getByRole("region", { name: "Matching retailer categories" }));
    const url = new URL(matches.getByRole("link", { name: /Automotive/ }).getAttribute("href")!, "https://example.test");
    expect(Object.fromEntries(url.searchParams)).toEqual({ q: "auto", partnerCategory: "automotive", type: "gift-cards", available: "1", minValue: "5", maxValue: "25", sort: "value-high" });
    expect(url.hash).toBe("#search-results");
  });

  test.each([
    ["Target", "electronics", /Cuisinart Frozen Yogurt/],
    ["Best Buy", "beauty", /Apple AirPods/],
    ["Cuisinart", "electronics", /Cuisinart Frozen Yogurt/],
  ] as const)("offers a working all-category search for %s from %s", async (q, category, expectedProduct) => {
    const filters = { available: "1", sort: "value-high" };
    render(await BrowsePage({ searchParams: Promise.resolve({ category, q, ...filters }) }));
    const url = new URL(screen.getByRole("link", { name: "Search all categories" }).getAttribute("href")!, "https://example.test");
    expect(Object.fromEntries(url.searchParams)).toEqual({ q, ...filters });
    expect(url.hash).toBe("#search-results");
    expect(screen.queryByRole("region", { name: "Matching retailer categories" })).toBeNull();
    cleanup();
    render(await BrowsePage({ searchParams: Promise.resolve(Object.fromEntries(url.searchParams)) }));
    expect(screen.getByRole("link", { name: expectedProduct })).toBeTruthy();
  });

  test("offers broader results only if another category has a match within the remaining filters", async () => {
    render(await BrowsePage({ searchParams: Promise.resolve({ category: "electronics", q: "Target", maxValue: "5" }) }));
    expect(screen.queryByRole("link", { name: "Search all categories" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Remove price filter" })).toBeNull();
    cleanup();
    render(await BrowsePage({ searchParams: Promise.resolve({ category: "electronics", q: "Best Buy" }) }));
    expect(screen.queryByRole("link", { name: "Search all categories" })).toBeNull();
    expect(screen.getByRole("link", { name: /Apple AirPods/ })).toBeTruthy();
  });

  test("finds baby essentials using everyday language", async () => {
    render(await BrowsePage({ searchParams: Promise.resolve({ q: "baby stuff" }) }));
    expect(screen.getByRole("link", { name: /Baby's Essentials Bundle/i }).getAttribute("href"))
      .toBe("/items/babys-essentials-bundle?from=%2Fbrowse%3Fq%3Dbaby%2Bstuff%23prize-babys-essentials-bundle");
  });

  test("uses the available mobile width for one search result", async () => {
    render(await BrowsePage({ searchParams: Promise.resolve({ q: "dyson v8" }) }));
    expect(screen.getAllByRole("article")).toHaveLength(1);
    expect(screen.getByRole("region", { name: "Products" }).className).toContain("grid-cols-1");
  });

  test.each(["everyday-items", "electronics", "home-essentials", "ending-soon"])(
    "puts pictured items before gift cards in %s",
    async category => {
      render(await BrowsePage({ searchParams: Promise.resolve(category === "ending-soon" ? { sort: "ending-soon", batch: "2" } : { category }) }));
      const headings = Array.from(document.querySelectorAll('section[aria-label="Products"] article h2'), heading => heading.textContent ?? "");
      const firstGiftCard = headings.findIndex(title => /gift card|demo reward|bed bath & beyond \+ wayfair bundle/i.test(title));
      expect(firstGiftCard).toBeGreaterThan(0);
      expect(headings.slice(0, firstGiftCard).every(title => !/gift card/i.test(title))).toBe(true);
      expect(headings.slice(firstGiftCard).every(title => /gift card|demo reward|bed bath & beyond \+ wayfair bundle/i.test(title))).toBe(true);
    },
  );

  test("Groceries opens the approved inspiration shelves and leads with grocery-store offers", async () => {
    render(await BrowsePage({ searchParams: Promise.resolve({ category: "groceries" }) }));
    expect(screen.getByRole("heading", { name: "Follow your appetite." })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Easy grocery ideas" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Occasion grocery ideas" })).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Grocery preview layouts" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Next Easy grocery ideas" })).toBeNull();
    const titles = within(screen.getByRole("region", { name: "Products" })).getAllByRole("heading").map(heading => heading.textContent ?? "");
    const coffee = titles.findIndex(title => /Dunkin|Peet|Dutch Bros/i.test(title));
    const storeCards = titles.map((title, index) => /(?:Publix|Walmart).*Gift Card/i.test(title) ? index : -1).filter(index => index >= 0);
    expect(storeCards.length).toBeGreaterThan(2);
    expect(coffee === -1 || storeCards.every(index => index < coffee)).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Explore Stir-Fry Night" }));
    const popup = within(screen.getByRole("dialog", { name: "Stir-Fry Night" }));
    const offer = popup.getAllByRole("link", { name: /Publix Gift Card/ })[0];
    expect(new URL(offer.getAttribute("href")!, "https://example.test").searchParams.get("from")).toBe("/browse?category=groceries&groceryIdea=stir-fry-night#grocery-offer-publix-100-gift-card");
    fireEvent.click(popup.getByRole("button", { name: "Keep exploring ideas" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("heading", { name: "Follow your appetite." })).toBeTruthy();
  });

  test("an explicit grocery sort keeps its requested order and the search controls", async () => {
    render(await BrowsePage({ searchParams: Promise.resolve({ category: "groceries", sort: "price-low" }) }));
    expect(screen.queryByRole("heading", { name: "Follow your appetite." })).toBeNull();
    expect(topOptions().getByRole("button", { name: /Filter & sort/ })).toBeTruthy();
    const titles = within(screen.getByRole("region", { name: "Products" })).getAllByRole("heading").map(heading => heading.textContent ?? "");
    expect(titles[0]).toMatch(/Acme Market/);
    expect(titles).toEqual([...titles].sort((left, right) => left.localeCompare(right)));
  });

  test("clearly identifies indirect retailer results as gift cards", async () => {
    render(await BrowsePage({ searchParams: Promise.resolve({ q: "reciprocating saw" }) }));
    expect(screen.getAllByText("Related retailer gift card · Check retailer product availability.").length).toBeGreaterThanOrEqual(4);
    expect(screen.getByRole("link", { name: /\$25 The Home Depot Gift Card/i }).getAttribute("href"))
      .toBe("/items/home-depot-25-gift-card?from=%2Fbrowse%3Fq%3Dreciprocating%2Bsaw%23prize-home-depot-25-gift-card");
    expect(screen.queryByRole("heading", { name: "Reciprocating Saw" })).toBeNull();
  });

  test("uses the picker search to find a department while keeping the applied prize search", async () => {
    render(await BrowsePage({ searchParams: Promise.resolve({ q: "paper towels" }) }));
    expect(screen.queryByRole("navigation", { name: "Browse categories" })).toBeNull();
    fireEvent.click(topOptions().getByRole("button", { name: "Categories" }));
    const panel = within(screen.getByRole("dialog"));
    expect(panel.getByRole("region", { name: "Scrollable categories" })).toBeTruthy();
    expect(panel.queryByRole("combobox")).toBeNull();
    fireEvent.change(panel.getByRole("searchbox", { name: "Find a category or retailer" }), { target: { value: "spark plugs" } });
    fireEvent.click(panel.getByRole("button", { name: /Automotive/ }));
    expect(navigation.replace).toHaveBeenCalledWith("/browse?partnerCategory=automotive&q=paper+towels#search-results", { scroll: false });
    expect(screen.getAllByText("Related retailer gift card · Check retailer product availability.")).toHaveLength(9);
  });

  test("does not claim the whole catalog is empty when only a selected category has no matches", async () => {
    render(await BrowsePage({ searchParams: Promise.resolve({ q: "paper towels", category: "gas" }) }));
    expect(screen.getByRole("heading", { name: "No “paper towels” matches in Gas." })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Search all categories" }).getAttribute("href")).toBe("/browse?q=paper+towels#search-results");
  });

  test("an empty category search has two search bars and keeps the recovery actions", async () => {
    render(await BrowsePage({ searchParams: Promise.resolve({ category: "electronics", q: "PetSmart", maxValue: "500", batch: "3" }) }));
    expect(screen.queryByRole("search", { name: "Search Electronics again" })).toBeNull();
    expect(screen.getByRole("search", { name: "Search browse results at the bottom" })).toBeTruthy();
    expect(screen.getByText(/matches outside Electronics · \$500 and under/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Search all categories" }).getAttribute("href")).toBe("/browse?maxValue=500&q=PetSmart#search-results");
    expect(screen.getByRole("link", { name: /Request a product/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Browse available rewards" })).toBeTruthy();
    expect(screen.getByRole("search", { name: "Search marketplace" })).toBeTruthy();
  });

  test("filters to a current retailer and keeps product-type selection", async () => {
    render(await BrowsePage({ searchParams: Promise.resolve({ category: "everyday-items", retailer: "Walmart", type: "pictured" }) }));
    expect(screen.getByText("4 products shown")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Ninja 4-Quart Air Fryer/i })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Baby's Essentials Bundle/i })).toBeTruthy();
    expect(screen.getByText(/Showing Walmart/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "View all in this category" }).getAttribute("href")).toBe("/browse?category=everyday-items&type=pictured#search-results");
  });

  test("product links preserve the chosen category and filters for a return trip", async () => {
    render(await BrowsePage({ searchParams: Promise.resolve({ category: "groceries", type: "gift-cards", available: "1" }) }));
    expect(screen.getByRole("link", { name: /\$100 Walmart Gift Card/i }).getAttribute("href"))
      .toBe("/items/walmart-100-gift-card?from=%2Fbrowse%3Fcategory%3Dgroceries%26type%3Dgift-cards%26available%3D1%23prize-walmart-100-gift-card");
  });

  test("shows an honest no-offer state for a directory-only retailer", async () => {
    render(await BrowsePage({ searchParams: Promise.resolve({ category: "everyday-items", retailer: "AutoZone®" }) }));
    expect(screen.getByRole("heading", { name: "No current AutoZone® offer matches here." })).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Clear filters" }).some(link => link.getAttribute("href") === "/browse?category=everyday-items")).toBe(true);
  });

  test("drills from a partner category into only its current offers", async () => {
    render(await BrowsePage({ searchParams: Promise.resolve({ partnerCategory: "pharmacy" }) }));
    expect(topOptions().getByRole("button", { name: "Pharmacy" }).getAttribute("aria-haspopup")).toBe("dialog");
    expect(screen.getByText("10 products shown")).toBeTruthy();
    expect(screen.getAllByRole("article")).toHaveLength(10);
    expect(screen.queryByRole("link", { name: /Walmart Gift Card/i })).toBeNull();
  });

  test("Clear filters keeps the selected retailer category and search", async () => {
    render(await BrowsePage({ searchParams: Promise.resolve({ partnerCategory: "pharmacy", q: "Walgreens", maxValue: "75" }) }));
    expect(screen.getByRole("link", { name: "Clear filters" }).getAttribute("href"))
      .toBe("/browse?partnerCategory=pharmacy&q=Walgreens#search-results");
  });

  test("a category search without extra filters omits the no-op reset link", async () => {
    render(await BrowsePage({ searchParams: Promise.resolve({ category: "electronics", q: "purple unicorn typewriter" }) }));
    expect(screen.queryByRole("link", { name: "Clear filters" })).toBeNull();
    expect(within(screen.getByRole("search", { name: "Search browse results at the bottom" })).getByRole("button", { name: "Start voice search" })).toBeTruthy();
  });

  test("opens the added simulated Walgreens card from its retailer category", async () => {
    render(await BrowsePage({ searchParams: Promise.resolve({ partnerCategory: "pharmacy", retailer: "Walgreens" }) }));
    expect(screen.getByRole("link", { name: /\$100 Walgreens Gift Card/ }).getAttribute("href")).toContain("/items/directory-walgreens-100-gift-card");
    expect(screen.getByRole("link", { name: /Milani Stay Put Eyeliner/ })).toBeTruthy();
    expect(screen.getAllByRole("article")).toHaveLength(5);
  });

  test("filters by the displayed prize value while retaining the inline search", async () => {
    render(await BrowsePage({ searchParams: Promise.resolve({ type: "gift-cards", maxValue: "25" }) }));
    const cards = screen.getAllByRole("article");
    expect(cards.length).toBeGreaterThan(0);
    expect(cards.every(card => /\$25 value/.test(card.textContent ?? ""))).toBe(true);
    expect(screen.getAllByRole("searchbox", { name: "Search all prizes" })).toHaveLength(1);
  });

  test("an old filtered search explains which limit blocks a match", async () => {
    render(await BrowsePage({ searchParams: Promise.resolve({ q: "PlayStation", maxValue: "25" }) }));
    expect(screen.getByRole("heading", { name: "No products match these filters." })).toBeTruthy();
    expect(screen.getByText(/matches? (?:is|are) above \$25\./)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Search all categories" })).toBeNull();
    expect(within(screen.getByRole("list", { name: "Applied filters" })).getByText("$25 and under")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Remove price filter" }).getAttribute("href")).toBe("/browse?q=PlayStation#search-results");
  });

  test("shows the filters beside the empty results and removes only the price range", async () => {
    const search = { category: "electronics", retailer: "Best Buy", q: "PlayStation", sort: "value-high", available: "1" };
    const { rerender } = render(await BrowsePage({ searchParams: Promise.resolve({ ...search, minValue: "5", maxValue: "25" }) }));
    const appliedFilters = screen.getByRole("list", { name: "Applied filters" });
    expect(within(appliedFilters).getByText("Electronics")).toBeTruthy();
    expect(within(appliedFilters).getByText("Best Buy")).toBeTruthy();
    expect(within(appliedFilters).getByText("Available only")).toBeTruthy();
    expect(within(appliedFilters).getByText(/\$5.*\$25/)).toBeTruthy();
    const remove = screen.getByRole("link", { name: "Remove price filter" });
    const destination = new URL(remove.getAttribute("href")!, "https://navigation.invalid");
    expect(destination.hash).toBe("#search-results");
    expect(Object.fromEntries(destination.searchParams)).toEqual(search);
    rerender(await BrowsePage({ searchParams: Promise.resolve(search) }));
    expect(screen.getByRole("link", { name: /PlayStation 5 Slim Model/ })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Remove price filter" })).toBeNull();
  });

  test("offers either filter recovery when both independently restore a result", async () => {
    render(await BrowsePage({ searchParams: Promise.resolve({ category: "gift-cards", q: "Best Buy", minValue: "150", sort: "value-high", available: "1" }) }));
    expect(screen.getByText("4 matches are below $150 in Gift Cards.")).toBeTruthy();
    expect(screen.getByText(/matches outside Gift Cards · \$150 and over/)).toBeTruthy();
    const price = screen.getByRole("link", { name: "Remove price filter" });
    expect(price.getAttribute("href")).toBe("/browse?category=gift-cards&sort=value-high&available=1&q=Best+Buy#search-results");
    const categories = screen.getByRole("link", { name: "Search all categories" });
    const destination = new URL(categories.getAttribute("href")!, "https://example.test");
    expect(Object.fromEntries(destination.searchParams)).toEqual({ q: "Best Buy", minValue: "150", sort: "value-high", available: "1" });
    cleanup();
    render(await BrowsePage({ searchParams: Promise.resolve(Object.fromEntries(destination.searchParams)) }));
    expect(screen.getByRole("link", { name: /Apple AirPods Pro 3/ })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "$75 Best Buy Gift Card" })).toBeNull();
  });

  test("keeps product requests available when neither filter would restore a match", async () => {
    render(await BrowsePage({ searchParams: Promise.resolve({ category: "gift-cards", q: "ceramic telescope", maxValue: "50" }) }));
    expect(screen.queryByRole("link", { name: "Search all categories" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Remove price filter" })).toBeNull();
    expect(screen.getByRole("link", { name: /Request a product/ }).getAttribute("href")).toContain("product=ceramic+telescope");
  });
});
