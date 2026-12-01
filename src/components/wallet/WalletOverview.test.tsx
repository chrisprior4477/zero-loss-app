import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));
import type { WalletSnapshot } from "@/lib/wallet/snapshot";
import { storedActivityFixture } from "@/lib/account/activity.test-fixture";
import { WalletOverview } from "./WalletOverview";
const empty: WalletSnapshot = { walletAccountId: null, scope: "production", currency: "USD", balanceCents: 0, transactionCount: 0, fundingAvailable: false, entries: [] };
afterEach(cleanup);
test("the main transaction list keeps the originating Orders filter in Support links", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  render(<WalletOverview ordersFilter="fulfilled" wallet={{ ...empty, transactionCount: 1,
    entries: [{ id, entry_type: "DEPOSIT", amount: 2500, created_at: "2026-11-20T12:00:00Z" }] }} />);
  const href = screen.getByRole("link", { name: /^Report a problem with / }).getAttribute("href")!;
  const params = new URL(href, "https://example.invalid").searchParams;
  expect(params.get("from")).toBe("wallet");
  expect(params.get("fromOrders")).toBe("1");
  expect(params.get("orderFilter")).toBe("fulfilled");
});
test("transaction dates and date filters use the selected time zone", () => {
  render(<WalletOverview timeZone="America/Los_Angeles" wallet={{ ...empty, transactionCount: 1, entries: [{ id: "late", entry_type: "DEPOSIT", amount: 100, created_at: "2026-09-15T02:00:00Z" }] }} />);
  expect(screen.getByText(/Sep 14, 2026, 7:00 PM PDT/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("From date"), { target: { value: "2026-09-15" } });
  expect(screen.queryByText(/Sep 14, 2026, 7:00 PM PDT/)).toBeNull();
});
test("verified empty snapshot displays zero and no fabricated transactions", () => {
  render(<WalletOverview wallet={empty} />);
  expect(screen.getByTestId("wallet-balance").textContent).toBe("$0.00");
  expect(screen.getByText("No transactions yet")).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Add funds" })).toBeNull();
  expect((screen.getByRole("button", { name: "Add funds unavailable" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByRole("heading", { name: "Add funds is unavailable" })).toBeTruthy();
  expect((screen.getByRole("button", { name: "Add Card" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByText("Pending funding")).toBeNull();
});
test("read failure shows Unavailable, not zero or no-transactions claim", () => {
  render(<WalletOverview wallet={null} />);
  expect(screen.getByTestId("wallet-balance").textContent).toBe("Unavailable");
  expect(screen.queryByText("$0.00")).toBeNull();
  expect(screen.queryByText("No transactions yet")).toBeNull();
});
test("only existing ledger records are rendered, funding remains disabled even with stale capability", () => {
  render(<WalletOverview wallet={{ ...empty, fundingAvailable: true, balanceCents: 2500, transactionCount: 2, entries: [{ id: "existing-funding", entry_type: "DEPOSIT", amount: 3000, created_at: "2026-09-14T12:00:00Z" }, { id: "existing-refund", entry_type: "REFUND", amount: -500, created_at: "2026-09-14T13:00:00Z" }] }} />);
  expect(screen.getByText("Refund")).toBeTruthy();
  expect(screen.getByTestId("wallet-balance").textContent).toBe("$25");
  expect(screen.queryByRole("link", { name: "Add funds" })).toBeNull();
});
test("wallet layout exposes responsive transaction filters without replacing ledger data", () => {
  render(<WalletOverview wallet={{ ...empty, balanceCents: 2500, transactionCount: 2, entries: [{ id: "funding", entry_type: "DEPOSIT", amount: 3000, created_at: "2026-09-14T12:00:00Z" }, { id: "entry", entry_type: "ENTRY_DEBIT", amount: -500, created_at: "2026-09-14T13:00:00Z" }] }} />);
  expect(screen.getByRole("heading", { name: "Playable Wallet" })).toBeTruthy();
  expect(screen.getByAltText("Zero Loss leather wallet")).toBeTruthy();
  expect(screen.getByRole("button", { name: "All" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByText("Entry purchase")).toBeTruthy();
});

test.each([undefined, { title: "Samsung TV", href: "/items/samsung-m70h-tv#entry-action" }])("the funding link targets the ticket heading with return context %j", returnToProduct => {
  render(<WalletOverview wallet={{ ...empty, walletAccountId: "wallet-a", scope: "demo", fundingAvailable: true }} fundingEnabled requests={[]} requestKey="stable_demo_request_001" returnToProduct={returnToProduct} />);
  expect(screen.getAllByRole("link", { name: "Add funds" }).map(link => link.getAttribute("href"))).toEqual(["#add-funds", "#add-funds"]);
  expect(screen.getByRole("article", { name: "Current balance" }).querySelector<HTMLAnchorElement>('a[href="#wallet-add-card"]')?.textContent).toBe("Add Card");
  const summary = screen.getByRole("navigation", { name: "Account wallet overview" });
  const shortcuts = Array.from(summary.querySelectorAll("a"));
  expect(shortcuts).toHaveLength(4);
  expect(shortcuts.every(link => link.hasAttribute("data-demo-journey-link"))).toBe(true);
  expect(screen.getByRole("link", { name: "Gift Cards & Rewards" }).hasAttribute("data-demo-journey-link")).toBe(true);
  const methods = screen.getByRole("link", { name: "View payment methods" });
  expect(methods.getAttribute("href")).toBe("#payment-methods");
  expect(methods.hasAttribute("data-demo-journey-link")).toBe(true);
  expect(screen.getByRole("link", { name: "View transactions" }).hasAttribute("data-demo-journey-link")).toBe(true);
  expect(screen.getByRole("article", { name: "Current balance" }).querySelector('a[href="#wallet-add-card"]')?.hasAttribute("data-demo-journey-link")).toBe(false);
  expect(screen.getByRole("form", { name: "Add funds" })).toBeTruthy();
  expect(document.querySelector("#add-funds h2")?.textContent).toBe("Add funds");
  expect(document.querySelectorAll("#add-funds")).toHaveLength(1);
  expect(screen.queryByText(/^demo payment$/i)).toBeNull();
  expect(screen.getByRole("button", { name: "Add funds" })).toBeTruthy();
  expect(screen.getByRole("article", { name: "Current balance" }).querySelector("button")?.textContent).toBe("Delete Funds");
  expect(screen.getByRole("navigation", { name: "Account wallet overview" }).querySelector("button")?.textContent).not.toBe("Delete Funds");
});

test.each(["reconciled", "credit_pending"] as const)("Add funds handles the selected %s deposit", reconciliation => {
  const wallet = { ...empty, walletAccountId: "wallet-a", scope: "demo" as const, fundingAvailable: true };
  const key = "deposit_11111111-1111-4111-8111-111111111111";
  render(<WalletOverview wallet={wallet} fundingEnabled recoveryKey={key} requests={[{ id: "receipt", amount: 2500, currency: "USD", status: "succeeded", reconciliation, created_at: "2026-11-12T12:00:00Z", idempotencyKey: key }]} />);
  const target = reconciliation === "reconciled" ? "/account/wallet?view=history&panel=funding#add-funds" : "#add-funds";
  expect(screen.getAllByRole("link", { name: "Add funds" }).map(link => link.getAttribute("href"))).toEqual([target, target]);
  expect(screen.queryByRole("form", { name: "Add funds" })).toBeNull();
});

test("leaving a selected record opens the chosen section and carries the Orders history filter", () => {
  const record = { id: "11111111-1111-4111-8111-111111111111", entry_type: "DEPOSIT", amount: 100, created_at: "2026-11-20T12:00:00Z" };
  render(<WalletOverview wallet={{ ...empty, scope: "demo", entries: [record] }} ordersFilter="fulfilled"
    selectedTransaction={{ requested: true, entry: record }} />);
  expect(screen.getByRole("link", { name: "View payment methods" }).getAttribute("href")).toBe("/account/wallet?view=history&panel=methods#payment-methods");
  expect(screen.getByRole("link", { name: "View transactions" }).getAttribute("href")).toBe("/account/wallet?view=history&panel=transactions&fromOrders=1&orderFilter=fulfilled#transactions");
});

test("wallet tickets reuse real account counts and direct destinations", () => {
  render(<WalletOverview wallet={empty} activity={storedActivityFixture()} requests={[]} />);
  expect(screen.getByRole("link", { name: "Playable Wallet: $0.00" }).getAttribute("href")).toBe("#balance");
  expect(screen.getByRole("link", { name: /Prize Ready: 1/ }).getAttribute("href")).toBe("/account/wallet?reward=samsung-m70h-tv");
  expect(screen.getByRole("link", { name: /Purchase Options: 2/ }).getAttribute("href")).toBe("/account/entries?filter=completion#my-activity-filters");
});

test("funding from a prize has a direct return to its entry controls", () => {
  render(<WalletOverview wallet={empty} returnToProduct={{ title: "Samsung TV", href: "/items/samsung-m70h-tv#enter-entry" }} />);
  expect(screen.getByText("Samsung TV")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Back to this prize" }).getAttribute("href")).toBe("/items/samsung-m70h-tv#enter-entry");
});

test("ordinary wallet visits do not invent a previous prize", () => {
  render(<WalletOverview wallet={empty} />);
  expect(screen.queryByRole("link", { name: "Back to this prize" })).toBeNull();
});
