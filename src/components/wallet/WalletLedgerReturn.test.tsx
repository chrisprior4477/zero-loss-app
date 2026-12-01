import { storedActivityFixture } from "@/lib/account/activity.test-fixture";
import type { AnchorHTMLAttributes } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { WalletLedger } from "./WalletLedger";
import { WalletHistoryLandingScroll } from "./WalletLandingScroll";
import { ledgerReturnKey, rememberLedgerSupportReturn, walletSupportReturnHref, type LedgerReturn } from "@/lib/wallet/ledger-return";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("next/link", () => ({ default: ({ onClick, ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) =>
  <a {...props} onClick={event => { onClick?.(event); event.preventDefault(); }} /> }));

const href = "/account/wallet?view=history#transactions";
const entries = Array.from({ length: 12 }, (_, n) => ({ id: `funding-${n}`, entry_type: "DEPOSIT", amount: 100, created_at: "2026-11-05T17:00:00Z" }));
const allEntries = [...entries, { id: "entry-1", entry_type: "ENTRY_DEBIT", amount: -100, created_at: "2026-11-05T17:00:00Z" }];
let frames: Map<number, FrameRequestCallback>;
let scrollTo: ReturnType<typeof vi.fn>;
beforeEach(() => {
  window.history.replaceState({ frameworkState: "keep" }, "", href);
  scrollTo = vi.fn();
  vi.stubGlobal("scrollTo", scrollTo);
  vi.stubGlobal("scrollY", 1300);
  vi.stubGlobal("matchMedia", vi.fn((query: string) => ({ matches: query.includes("max-width") })));
  frames = new Map();
  let id = 0;
  vi.spyOn(window, "requestAnimationFrame").mockImplementation(callback => { frames.set(++id, callback); return id; });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(id => { frames.delete(id); });
});
afterEach(() => { cleanup(); sessionStorage.clear(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.history.replaceState({}, "", "/"); });
function flush() {
  act(() => {
    while (frames.size) {
      const [id, callback] = frames.entries().next().value!;
      frames.delete(id);
      callback(0);
    }
  });
}
function saveView() {
  const page = render(<WalletLedger walletId="wallet-1" entries={allEntries} />);
  fireEvent.click(screen.getByRole("button", { name: "Funding" }));
  fireEvent.change(screen.getByLabelText("From date"), { target: { value: "2026-11-01" } });
  fireEvent.change(screen.getByLabelText("To date"), { target: { value: "2026-11-06" } });
  fireEvent.click(screen.getByRole("button", { name: /See more transactions/ }));
  fireEvent.click(screen.getAllByRole("link", { name: /^Report a problem with / })[2]);
  return page;
}

test("browser Back restores a transaction search draft without applying it", () => {
  const page = render(<WalletLedger walletId="wallet-1" entries={allEntries} />);
  const search = screen.getByRole("searchbox", { name: "Search transactions" });
  fireEvent.change(search, { target: { value: "deposits" } });
  fireEvent.submit(search.closest("form")!);
  fireEvent.change(search, { target: { value: "deposits over $25" } });
  fireEvent.click(screen.getAllByRole("link", { name: /^Report a problem with / })[0]);
  const saved = window.history.state;
  expect(saved[ledgerReturnKey]).toMatchObject({ query: "deposits", draftQuery: "deposits over $25" });

  page.unmount();
  window.history.replaceState(saved, "", href);
  render(<WalletLedger walletId="wallet-1" entries={allEntries} />);
  flush();
  expect(screen.getByRole("searchbox", { name: "Search transactions" })).toHaveProperty("value", "deposits over $25");
  expect(screen.getByText("Showing 1–5 of 12 transactions")).toBeTruthy();
});

test.each(["transactions", "balance"])("a duplicated Wallet %s fragment is corrected without adding a history step", fragment => {
  window.history.replaceState({ frameworkState: "keep" }, "", "/account/wallet?view=history#" + fragment + "#" + fragment);
  const historyLength = window.history.length;
  render(<WalletHistoryLandingScroll enabled target="transactions" />);
  expect(window.location.hash).toBe("#" + fragment);
  expect(window.history.state.frameworkState).toBe("keep");
  expect(window.history.length).toBe(historyLength);
});

test("reopening the history section on a selected transaction focuses the history heading", () => {
  window.history.replaceState({}, "", "/account/wallet?view=history&transaction=funding-0#transactions");
  render(<><section id="transactions"><h2 id="transactions-heading" tabIndex={-1}>Transaction history</h2>
    <div id="transaction-funding-0" tabIndex={-1}>Selected record</div></section>
    <WalletHistoryLandingScroll enabled={false} selectedRequested selectedId="funding-0" target="transaction-funding-0" /></>);
  flush();
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Transaction history" }));
});

test("a repeated deposit anchor returns to the rendered receipt without creating a history step", () => {
  history.replaceState({ receipt: true }, "", "/account/wallet?deposit=demo_deposit_001#purchase-deposit#purchase-deposit");
  const before = history.length;
  render(<><section id="purchase-deposit" /><WalletHistoryLandingScroll enabled={false} target="transactions" /></>);
  expect(location.hash).toBe("#purchase-deposit");
  expect(history.length).toBe(before);
  expect(history.state).toEqual({ receipt: true });
});

test.each([true, false])("a repeated transaction fragment belongs to the selected wallet row (matches=%s)", matches => {
  const selectedId = "514c44d5-6b74-45b6-b79b-7b539a9bf28f";
  const fragment = "#transaction-" + (matches ? selectedId : "11111111-1111-4111-8111-111111111111");
  const path = "/account/wallet?view=history&walletView=1&transaction=" + selectedId;
  window.history.replaceState({ bookmark: "keep" }, "", path + fragment + fragment);
  const length = window.history.length;
  render(<WalletHistoryLandingScroll enabled={false} selectedId={selectedId} selectedRequested target={"transaction-" + selectedId} />);
  expect(window.location.pathname + window.location.search + window.location.hash).toBe(path + (matches ? fragment : fragment + fragment));
  expect(window.history.state.bookmark).toBe("keep");
  expect(window.history.length).toBe(length);
});

test("a fresh history visit restores the filter, dates, and page after reload", () => {
  const page = render(<WalletLedger walletId="wallet-1" entries={allEntries} />);
  fireEvent.click(screen.getByRole("button", { name: "Funding" }));
  fireEvent.change(screen.getByLabelText("From date"), { target: { value: "2026-11-01" } });
  fireEvent.click(screen.getByRole("button", { name: /See more transactions/ }));
  page.unmount();
  render(<WalletLedger walletId="wallet-1" entries={allEntries} />);
  flush();
  expect(screen.getByRole("button", { name: "Funding" }).getAttribute("aria-pressed")).toBe("true");
  expect((screen.getByLabelText("From date") as HTMLInputElement).value).toBe("2026-11-01");
  expect(screen.getByText("Showing 6–10 of 12 transactions")).toBeTruthy();
});

test("a mobile Support bookmark reopens the exact ticket on its six-ticket desktop page", () => {
  const mobile = saveView();
  mobile.unmount();
  vi.stubGlobal("matchMedia", vi.fn((query: string) => ({ matches: query.includes("min-width") })));
  render(<WalletLedger walletId="wallet-1" entries={allEntries} />);
  flush();
  expect(screen.getByText("Showing 7–12 of 12 transactions")).toBeTruthy();
  expect(document.getElementById("transaction-funding-7")).toBeTruthy();
  expect(screen.getByText("Most recent ↓")).toBeTruthy();
  expect(screen.getByText("Earlier ↓")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Previous" }));
  expect(screen.getByText("Showing 1–6 of 12 transactions")).toBeTruthy();
  const tickets = screen.getAllByRole("listitem");
  expect(tickets.map(row => row.id)).toEqual(entries.slice(0, 6).map(entry => `transaction-${entry.id}`));
  expect(tickets.every(row => row.firstElementChild?.tagName === "TIME")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Entries" }));
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
  expect(screen.queryByText("Earlier ↓")).toBeNull();
});

test("Support Back restores both dates, category, the five-ticket page and position without changing the support link", () => {
  const page = saveView();
  const saved = window.history.state;
  expect(saved.frameworkState).toBe("keep");
  expect(saved[ledgerReturnKey]).toMatchObject({ filter: "funding", from: "2026-11-01", through: "2026-11-06", offset: 5, rowId: "transaction-funding-7" });
  expect(screen.getAllByRole("link", { name: /^Report a problem with / })[2].getAttribute("href")).toBe("/support?transaction=funding-7&walletView=1");
  page.unmount();
  window.history.replaceState({}, "", "/support?transaction=funding-7");
  window.history.replaceState(saved, "", href);
  render(<WalletLedger walletId="wallet-1" entries={allEntries} />);
  flush();
  expect(screen.getByRole("button", { name: "Funding" }).getAttribute("aria-pressed")).toBe("true");
  expect((screen.getByLabelText("From date") as HTMLInputElement).value).toBe("2026-11-01");
  expect((screen.getByLabelText("To date") as HTMLInputElement).value).toBe("2026-11-06");
  expect(screen.getByText("Showing 6–10 of 12 transactions")).toBeTruthy();
  expect(document.getElementById("transaction-funding-7")).toBeTruthy();
  expect(document.getElementById("transaction-funding-0")).toBeNull();
  expect(scrollTo).toHaveBeenLastCalledWith({ top: 1300, behavior: "instant" });
  // A second visit stores the customer's current choices, not the first bookmark.
  fireEvent.click(screen.getByRole("button", { name: "Clear dates" }));
  fireEvent.click(screen.getByRole("button", { name: "Entries" }));
  fireEvent.click(screen.getByRole("link", { name: /^Report a problem with / }));
  expect(window.history.state[ledgerReturnKey]).toMatchObject({ filter: "entries", from: "", through: "", offset: 0, rowId: "transaction-entry-1" });
});

test("the explicit Support link restores the search, date range and filter for the selected transaction", () => {
  const page = saveView();
  fireEvent.change(screen.getByRole("searchbox", { name: "Search transactions" }), { target: { value: "$1" } });
  fireEvent.submit(screen.getByRole("search", { name: "Search wallet transactions" }));
  fireEvent.click(screen.getAllByRole("link", { name: /^Report a problem with / })[1]);
  page.unmount();
  window.history.replaceState({}, "", walletSupportReturnHref("funding-1", true));
  render(<WalletLedger walletId="wallet-1" selectedId="funding-1" entries={allEntries} />);
  flush();
  expect(screen.getByRole("button", { name: "Funding" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("searchbox", { name: "Search transactions" })).toHaveProperty("value", "$1");
  expect(screen.getByLabelText("From date")).toHaveProperty("value", "2026-11-01");
  expect(screen.getByLabelText("To date")).toHaveProperty("value", "2026-11-06");
  expect(document.getElementById("transaction-funding-1")?.getAttribute("aria-current")).toBe("true");
});

test("returning from Support restores the Purchases filter and its page", () => {
  const purchases = entries.map((entry, index) => ({ ...entry, id: `purchase-${index}`, entry_type: "PURCHASE_DEBIT", amount: -9900 }));
  const mixed = [...purchases, ...entries];
  const page = render(<WalletLedger walletId="wallet-1" entries={mixed} />);
  fireEvent.click(screen.getByRole("button", { name: "Purchases" }));
  fireEvent.click(screen.getByRole("button", { name: /See more transactions/ }));
  fireEvent.click(screen.getAllByRole("link", { name: /^Report a problem with / })[1]);
  expect(window.history.state[ledgerReturnKey]).toMatchObject({ filter: "purchases", offset: 5, rowId: "transaction-purchase-6" });
  page.unmount();
  render(<WalletLedger walletId="wallet-1" entries={mixed} />);
  flush();
  expect(screen.getByRole("button", { name: "Purchases" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByText("Showing 6–10 of 12 transactions")).toBeTruthy();
  expect(document.getElementById("transaction-purchase-6")).toBeTruthy();
  expect(screen.queryByText("Funds added")).toBeNull();
});

test.each(["fresh visit", "another wallet", "different selected transaction"])("does not apply a Support bookmark to %s", kind => {
  const page = saveView();
  page.unmount();
  if (kind === "fresh visit") window.history.replaceState({}, "", href);
  render(<WalletLedger walletId={kind === "another wallet" ? "wallet-2" : "wallet-1"} selectedId={kind === "different selected transaction" ? "entry-1" : undefined} entries={allEntries} />);
  flush();
  expect(screen.getByRole("button", { name: "All" }).getAttribute("aria-pressed")).toBe("true");
  expect((screen.getByLabelText("From date") as HTMLInputElement).value).toBe("");
  expect(scrollTo).not.toHaveBeenCalled();
});

test("Back/Forward can restore a retained wallet component and refresh uses the same bookmark", () => {
  const page = saveView();
  const saved = window.history.state;
  fireEvent.click(screen.getByRole("button", { name: "All" }));
  window.history.replaceState(saved, "", href);
  act(() => window.dispatchEvent(new PopStateEvent("popstate", { state: saved })));
  expect(screen.getByRole("button", { name: "Funding" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByText("Showing 6–10 of 12 transactions")).toBeTruthy();
  page.unmount();
  render(<WalletLedger walletId="wallet-1" entries={allEntries} />);
  flush();
  expect(screen.getByText("Showing 6–10 of 12 transactions")).toBeTruthy();
});

test("a guest returning from a second purchase option keeps the shared search, open records and exact link", () => {
  const release = "11111111-1111-4111-8111-000000000001";
  const hold = "11111111-1111-4111-8111-000000000002";
  const entryIds = ["ent_" + "a".repeat(32), "ent_" + "b".repeat(32)];
  const common = { created_at: "2026-11-05T17:00:00Z", entryRequestId: "reservation", entryIds };
  const activity = entryIds.map(entryId => ({ ...storedActivityFixture().activity[0], entryId, status: "completion" as const }));
  const props = { walletId: "wallet-1", activity, entries: [
    { ...common, id: release, entry_type: "ENTRY_HOLD_RELEASE", amount: 200 },
    { ...common, id: hold, entry_type: "ENTRY_HOLD", amount: -200 },
    ...allEntries,
  ] };
  const page = render(<WalletLedger {...props} />);
  const filters = `ledger:entries:::${release},${hold}`;
  act(() => { window.dispatchEvent(new CustomEvent("zl-demo-follow-page-detail", { detail: `${filters}~${hold}~${release}~${hold}` })); });
  const link = page.container.querySelectorAll<HTMLAnchorElement>(`[data-transaction-results="${hold}"] a`)[1];
  fireEvent.click(link);
  const selectedLink = link.getAttribute("href");
  expect(window.history.state[ledgerReturnKey].entryLink).toBe(selectedLink);
  page.unmount();
  render(<WalletLedger {...props} />);
  flush();
  expect(screen.getByText("Showing 2 of 2 transactions")).toBeTruthy();
  expect(screen.getByRole("navigation", { name: "Transaction filters" }).getAttribute("data-demo-page-detail")).toBe(`${filters}~${hold}~${release}~${hold}`);
  expect(document.activeElement?.getAttribute("href")).toBe(selectedLink);
  expect(screen.getByPlaceholderText("Showing shared search results")).toHaveProperty("value", "");
});

test.each([[1800, 12], [780, 12], [180, 180]])("returning to a shared transaction keeps it visible when its saved top was %i", (rowTop, expectedTop) => {
  const id = "funding-0";
  window.history.replaceState({}, "", walletSupportReturnHref(id, true));
  const saved: LedgerReturn = { walletId: "wallet-1", href: location.href, selectedId: id, filter: "all", from: "", through: "",
    showArchived: false, offset: 0, scrollY: 1300, rowId: "transaction-" + id, rowTop, expandedRows: [] };
  window.history.replaceState({ [ledgerReturnKey]: saved }, "");
  vi.stubGlobal("innerHeight", 800);
  render(<WalletLedger walletId="wallet-1" selectedId={id} entries={allEntries} />);
  const row = document.getElementById(saved.rowId)!;
  vi.spyOn(row, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 1800, 320, 90));
  flush();
  expect(scrollTo).toHaveBeenLastCalledWith({ top: 1300 + 1800 - expectedTop, behavior: "instant" });
  fireEvent(window, new CustomEvent("zl-demo-follow-page-detail", { detail: "ledger:all" }));
  expect(history.state[ledgerReturnKey]).toMatchObject({ rowId: saved.rowId, rowTop });
});

test.each(["offer", "wallet"])("a reload of the %s restores the correct wallet bookmark", source => {
  const id = "funding-0";
  window.history.replaceState({}, "", walletSupportReturnHref(id, true));
  const oldView: LedgerReturn = { walletId: "wallet-1", href: location.href, selectedId: id, filter: "all", from: "", through: "",
    showArchived: false, offset: 0, scrollY: 375, rowId: "", rowTop: 0, expandedRows: [] };
  sessionStorage.setItem("zero-loss-wallet-view:wallet-1", JSON.stringify({ [ledgerReturnKey]: oldView }));
  rememberLedgerSupportReturn({ ...oldView, rowId: "transaction-" + id, rowTop: 150 }, id);
  const name = source === "offer" ? location.origin + "/account/purchase-options/test-prize" : location.href.split("#")[0];
  vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type: "reload", name } as PerformanceNavigationTiming]);
  render(<WalletLedger walletId="wallet-1" selectedId={id} entries={allEntries} />);
  vi.spyOn(document.getElementById("transaction-" + id)!, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 1800, 320, 90));
  flush();
  expect(scrollTo).toHaveBeenLastCalledWith({ top: source === "offer" ? 2950 : 375, behavior: "instant" });
});

test("a smaller refreshed history clamps the restored batch instead of showing a blank page", () => {
  const page = saveView();
  page.unmount();
  render(<WalletLedger walletId="wallet-1" entries={entries.slice(0, 2)} />);
  flush();
  expect(screen.getByText("Showing 2 of 2 transactions")).toBeTruthy();
  expect(screen.getAllByRole("link", { name: /^Report a problem with / })).toHaveLength(2);
  expect(scrollTo).toHaveBeenLastCalledWith({ top: 1300, behavior: "instant" });
});

test.each([false, true])("wallet landing does not override Support restoration (selected transaction: %s)", selected => {
  window.history.replaceState({}, "", "/account/wallet?view=history");
  const saved: LedgerReturn = { walletId: "wallet-1", href: window.location.href, selectedId: selected ? "funding-0" : undefined, filter: "funding", from: "", through: "", showArchived: false, offset: 0, scrollY: 1300, rowId: "transaction-funding-0", rowTop: 150, expandedRows: [] };
  window.history.replaceState({ [ledgerReturnKey]: saved }, "");
  render(<><div id="balance" /><WalletHistoryLandingScroll walletId="wallet-1" selectedId={saved.selectedId} selectedRequested={selected} enabled={!selected} target="transaction-funding-0" /></>);
  flush();
  expect(scrollTo).not.toHaveBeenCalled();
});

test("opening Support in another tab does not overwrite this tab's return position", () => {
  render(<WalletLedger walletId="wallet-1" entries={entries} />);
  fireEvent.click(screen.getAllByRole("link", { name: /^Report a problem with / })[0], { ctrlKey: true });
  expect(window.history.state[ledgerReturnKey]).toBeUndefined();
});

test("corrects a late browser scroll but stops immediately when the customer starts scrolling", () => {
  vi.useFakeTimers();
  const page = saveView();
  page.unmount();
  render(<WalletLedger walletId="wallet-1" entries={allEntries} />);
  flush();
  scrollTo.mockClear();
  act(() => vi.advanceTimersByTime(400));
  flush();
  expect(scrollTo).toHaveBeenCalledWith({ top: 1300, behavior: "instant" });
  scrollTo.mockClear();
  fireEvent.wheel(window);
  act(() => vi.advanceTimersByTime(1000));
  flush();
  expect(scrollTo).not.toHaveBeenCalled();
});



test.each(["View result", "Nintendo Switch"])("%s preserves purchase filters, dates, page and the clicked transaction", label => {
  const item = { ...storedActivityFixture().activity[0], slug: "nintendo-switch", title: "Nintendo Switch", entryId: "ent_owned", status: "prize" as const, rewardId: "reward-owned", rewardStatus: "ready" as const };
  const purchases = entries.map((entry, index) => ({ ...entry, id: 'purchase-' + index, entry_type: "PURCHASE_DEBIT", amount: -39900, entryIds: [item.entryId], product: { slug: item.slug, title: item.title, image: "/test.png" } }));
  const mixed = [...entries, ...purchases];
  const props = { walletId: "wallet-1", entries: mixed, activity: [item] };
  const view = render(<WalletLedger {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Purchases" }));
  fireEvent.change(screen.getByLabelText("From date"), { target: { value: "2026-11-01" } });
  fireEvent.click(screen.getByRole("button", { name: /See more transactions/ }));
  fireEvent.click(screen.getAllByRole("link", { name: label })[1]);
  expect(window.history.state[ledgerReturnKey]).toMatchObject({ filter: "purchases", from: "2026-11-01", offset: 5, rowId: "transaction-purchase-6" });
  expect(window.history.state.frameworkState).toBe("keep");
  view.unmount();
  render(<WalletLedger {...props} />); flush();
  expect(screen.getByRole("button", { name: "Purchases" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByText("Showing 6–10 of 12 transactions")).toBeTruthy();
});


test('new filters, dates and page replace the Back bookmark and survive data refresh and reload', () => {
  const first = saveView(); first.unmount();
  let page = render(<WalletLedger walletId="wallet-1" entries={allEntries} />); flush();
  fireEvent.click(screen.getByRole('button', { name: 'Entries' }));
  fireEvent.change(screen.getByLabelText('From date'), { target: { value: '2026-11-02' } });
  page.rerender(<WalletLedger walletId="wallet-1" entries={allEntries.map(row => ({ ...row }))} />); flush();
  expect(screen.getByRole('button', { name: 'Entries' }).getAttribute('aria-pressed')).toBe('true');
  expect(window.history.state[ledgerReturnKey]).toMatchObject({ filter: 'entries', from: '2026-11-02', offset: 0, rowId: '' });
  page.unmount(); page = render(<WalletLedger walletId="wallet-1" entries={allEntries} />); flush();
  expect(screen.getByRole('button', { name: 'Entries' }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByLabelText('From date')).toHaveProperty('value', '2026-11-02');
  fireEvent.click(screen.getByRole('button', { name: 'Funding' }));
  fireEvent.click(screen.getByRole('button', { name: /See more transactions/ }));
  page.unmount(); page = render(<WalletLedger walletId="wallet-1" entries={allEntries} />); flush();
  expect(screen.getByText('Showing 6–10 of 12 transactions')).toBeTruthy();
  fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0]);
  page.unmount(); render(<WalletLedger walletId="wallet-1" entries={allEntries} />); flush();
  expect(screen.getByText('Showing 1–5 of 12 transactions')).toBeTruthy();
});

test('data-only refresh does not scroll the customer back to the departed ticket', () => {
  const page = saveView(); flush(); scrollTo.mockClear();
  page.rerender(<WalletLedger walletId="wallet-1" entries={allEntries.map(row => ({ ...row }))} />); flush();
  expect(scrollTo).not.toHaveBeenCalled();
});

test("mobile search keeps focus while typing and returns to the exact filtered ticket", () => {
  const purchases = entries.map((entry, index) => ({ ...entry, id: `search-${index}`, entry_type: "PURCHASE_DEBIT", amount: -24900,
    product: { title: "Apple AirPods Pro 3", retailer: index % 2 ? "Best Buy" : "Target", image: "/test.png" } }));
  const props = { walletId: "wallet-1", entries: [...entries, ...purchases] };
  const view = render(<WalletLedger {...props} />);
  const input = screen.getByRole("searchbox", { name: "Search transactions" });
  const list = screen.getByRole("list", { name: "Transaction tickets" });
  const scrollIntoView = vi.fn();
  list.scrollIntoView = scrollIntoView;
  input.focus();
  fireEvent.change(input, { target: { value: "Best Buy $249" } });
  expect(document.activeElement).toBe(input);
  expect(scrollIntoView).not.toHaveBeenCalled();
  expect(scrollTo).not.toHaveBeenCalled();
  fireEvent.submit(screen.getByRole("search", { name: "Search wallet transactions" }));
  expect(document.activeElement).toBe(list);
  expect(scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "instant" });

  fireEvent.click(screen.getByRole("button", { name: "Purchases" }));
  fireEvent.click(screen.getByRole("button", { name: /See more transactions/ }));
  expect(scrollIntoView).toHaveBeenCalledTimes(2);
  expect(screen.getByText("Showing 6–6 of 6 transactions")).toBeTruthy();
  fireEvent.click(screen.getByRole("link", { name: /^Report a problem with / }));
  expect(window.history.state[ledgerReturnKey]).toMatchObject({ query: "Best Buy $249", filter: "purchases", offset: 5, rowId: "transaction-search-11" });
  view.unmount();
  render(<WalletLedger {...props} />);
  flush();
  expect(screen.getByRole("searchbox", { name: "Search transactions" })).toHaveProperty("value", "Best Buy $249");
  expect(screen.getByText("Showing 6–6 of 6 transactions")).toBeTruthy();
  expect(document.getElementById("transaction-search-11")).toBeTruthy();
  expect(scrollTo).toHaveBeenLastCalledWith({ top: 1300, behavior: "instant" });
});
