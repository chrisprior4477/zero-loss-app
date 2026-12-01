import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { DemoFundingRequest } from "@/lib/payments/demo-provider";
import type { WalletSnapshot } from "@/lib/wallet/snapshot";
const mocks = vi.hoisted(() => ({ refresh: vi.fn(), check: vi.fn(), finish: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock("@/lib/payments/actions", () => ({ checkDemoDeposit: mocks.check, reconcileDemoFunding: mocks.finish }));
vi.mock("./WalletCardEditor", () => ({ revealWalletSection: vi.fn() }));
vi.mock("@/components/account/AccountSettingsLandingScroll", () => ({ AccountSettingsLandingScroll: () => null }));
import { PurchaseDepositRecovery } from "./PurchaseDepositRecovery";
const key = "purchase_fund_11111111-1111-4111-8111-111111111111";
const receipt: DemoFundingRequest = { id: "receipt-one", amount: 7300, currency: "USD", status: "succeeded", reconciliation: "reconciled", created_at: "2026-11-10T12:00:00Z", idempotencyKey: key, sampleCard: "demo_card_0002" };
const wallet: WalletSnapshot = { walletAccountId: "wallet-owner", scope: "demo", currency: "USD", balanceCents: 39900, fundingAvailable: true, transactionCount: 1, entries: [] };
const continueTo = { title: "Nintendo Switch", href: "/account/purchase-options/nintendo-switch?option=ent_11111111111111111111111111111111&resume=wallet&choice=22222222-2222-4222-8222-222222222222" };
const props = { requestKey: key, requests: [receipt], wallet, continueTo, fundingEnabled: true };
afterEach(() => { cleanup(); vi.clearAllMocks(); });

test("the posted receipt preserves its own credit notification when returning to the wallet", () => {
  const ledgerId = "33333333-3333-4333-8333-333333333333";
  const selected = { ...props, continueTo: undefined, requests: [{ ...receipt, ledgerId }] };
  const notificationReturnHref = `/account/notifications?filter=activity&notice=wallet-${ledgerId}#notification-tickets-filters`;
  const { rerender } = render(<PurchaseDepositRecovery {...selected} notificationReturnHref={notificationReturnHref} />);
  const credit = () => new URL(screen.getByRole("link", { name: /View wallet credit/ }).getAttribute("href")!, location.origin);
  expect(credit().searchParams.get("notice")).toBe("wallet-" + ledgerId);
  expect(credit().searchParams.get("alerts")).toBe("activity");
  expect(credit().hash).toBe("#transaction-" + ledgerId);
  rerender(<PurchaseDepositRecovery {...selected} notificationReturnHref="/account/notifications?notice=wallet-another-credit" />);
  expect(credit().searchParams.has("notice")).toBe(false);
});

test("a receipt can return to the credit with its original Orders & Fulfillment filter", () => {
  const ledgerId = "33333333-3333-4333-8333-333333333333";
  render(<PurchaseDepositRecovery {...props} requests={[{ ...receipt, ledgerId }]} continueTo={undefined} ordersFilter="fulfilled" restoreLedgerView />);
  const url = new URL(screen.getByRole("link", { name: /View wallet credit/ }).getAttribute("href")!, location.origin);
  expect(url.searchParams.get("transaction")).toBe(ledgerId);
  expect(url.searchParams.get("fromOrders")).toBe("1");
  expect(url.searchParams.get("orderFilter")).toBe("fulfilled");
  expect(url.searchParams.get("panel")).toBe("transactions");
  expect(screen.getByRole("link", { name: "View wallet history" }).hasAttribute("data-demo-journey-link")).toBe(true);
  expect(screen.getByRole("link", { name: "View wallet history" }).getAttribute("href"))
    .toBe("/account/wallet?view=history&panel=transactions&fromOrders=1&orderFilter=fulfilled#transactions");
});

test("a receipt opened from Payment deposits links back to the same deposit row", () => {
  const ledgerId = "33333333-3333-4333-8333-333333333333";
  render(<PurchaseDepositRecovery {...props} requests={[{ ...receipt, ledgerId }]} continueTo={undefined} fromDeposits />);
  expect(screen.getByRole("link", { name: /View wallet credit/ }).getAttribute("href"))
    .toBe(`/account/wallet?view=history&transaction=${ledgerId}&depositList=receipt#transaction-${ledgerId}`);
  expect(screen.getByRole("link", { name: "Back to Payment deposits" }).getAttribute("href"))
    .toBe(`/account/wallet?view=history&panel=deposits&depositRow=${key}&depositAction=receipt#payment-deposits`);
  expect(screen.getByRole("status").textContent).not.toContain("Confirm your purchase");
  expect(screen.queryByRole("link", { name: "View your purchase options" })).toBeNull();
});

test("opens the exact older receipt and offers the original purchase review without paying again", () => {
  render(<PurchaseDepositRecovery {...props} requests={[...Array.from({ length: 12 }, (_, i) => ({ ...receipt, id: `new-${i}`, idempotencyKey: `other-${i}`, amount: 100 })), receipt]} />);
  expect(screen.getByText("$73 deposit")).toBeTruthy();
  expect(screen.getByRole("status").textContent).toContain("Current balance: $399");
  expect(screen.getByRole("link", { name: "Return to purchase review" }).getAttribute("href")).toBe(continueTo.href);
  expect(mocks.finish).not.toHaveBeenCalled(); expect(mocks.check).not.toHaveBeenCalled();
});

test("a recovered deposit follows the latest wallet balance and links its exact credit", async () => {
  const pendingReceipt = { ...receipt, reconciliation: "credit_pending" as const };
  mocks.check.mockResolvedValueOnce({ status: "credited", amount: 7300, balanceCents: 39900 });
  const { rerender } = render(<PurchaseDepositRecovery {...props} requests={[pendingReceipt]} />);
  fireEvent.click(screen.getByRole("button", { name: "Check this deposit" }));
  await screen.findByRole("link", { name: "Return to purchase review" });
  const ledgerId = "33333333-3333-4333-8333-333333333333";
  rerender(<PurchaseDepositRecovery {...props} requests={[{ ...receipt, ledgerId }]} wallet={{ ...wallet, balanceCents: 1000 }} />);
  expect(screen.getByRole("status").textContent).toContain("Current balance: $10.");
  expect(screen.getByRole("link", { name: /View wallet credit/ }).getAttribute("href"))
    .toBe(`/account/wallet?view=history&transaction=${ledgerId}#transaction-${ledgerId}`);
});

test.each([null, [], [{ ...receipt, idempotencyKey: "another-account-or-deposit" }]])("missing or unreadable exact receipt never substitutes another payment: %j", requests => {
  render(<PurchaseDepositRecovery {...props} requests={requests} />);
  expect(screen.queryByRole("link", { name: "Return to purchase review" })).toBeNull();
  expect(screen.queryByText("$73 deposit")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Check this deposit" }));
  expect(mocks.refresh).toHaveBeenCalledOnce(); expect(mocks.finish).not.toHaveBeenCalled();
});

test("a pending deposit finishes the original session and only then offers purchase review", async () => {
  mocks.check.mockResolvedValueOnce({ status: "credit_pending", sessionId: receipt.id }).mockResolvedValueOnce({ status: "credited", amount: 7300, balanceCents: 39900 });
  mocks.finish.mockResolvedValue({ status: "succeeded", message: "Saved" });
  const walletRequest = "33333333-3333-4333-8333-333333333333";
  const { container } = render(<PurchaseDepositRecovery {...props} requestKey={walletRequest}
    requests={[{ ...receipt, idempotencyKey: walletRequest, reconciliation: "credit_pending" }]} />);
  expect(container.querySelector("#purchase-deposit")?.getAttribute("data-landing-align")).toBe("center");
  expect(screen.getByRole("status").textContent).toContain("We received your $73 payment, but it hasn’t been added to your wallet yet.");
  fireEvent.click(screen.getByRole("button", { name: "Check this deposit" }));
  await screen.findByRole("button", { name: "Finish this deposit" });
  expect(screen.queryByRole("link", { name: "Return to purchase review" })).toBeNull();
  expect(mocks.check).toHaveBeenCalledWith(walletRequest, 7300, wallet.walletAccountId);
  fireEvent.click(screen.getByRole("button", { name: "Finish this deposit" }));
  await screen.findByRole("link", { name: "Return to purchase review" });
  expect(mocks.finish).toHaveBeenCalledOnce();
  expect(mocks.finish.mock.calls[0][1].get("sessionId")).toBe(receipt.id);
  await waitFor(() => expect(mocks.refresh).toHaveBeenCalledOnce());
});

test("discrepancy requires support and never offers another funding action", () => {
  render(<PurchaseDepositRecovery {...props} requests={[{ ...receipt, reconciliation: "discrepancy" }]} />);
  expect(screen.getByRole("alert").textContent).toContain("needs review");
  expect(screen.getByRole("link", { name: "Contact Support" }).getAttribute("href")).toBe(`/support?deposit=${key}&checkoutReturn=${encodeURIComponent(continueTo.href)}#report-problem`);
  expect(screen.queryByRole("button")).toBeNull();
});

test("ordinary deposit recovery has its own receipt and a contextual Support link", async () => {
  const requestKey = "33333333-3333-4333-8333-333333333333";
  mocks.check.mockResolvedValueOnce({ status: "discrepancy" });
  render(<PurchaseDepositRecovery {...props} requestKey={requestKey} continueTo={undefined}
    requests={[{ ...receipt, idempotencyKey: requestKey, reconciliation: "credit_pending" }]} />);
  expect(screen.getByRole("heading", { name: "Your deposit" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Check this deposit" }));
  const help = await screen.findByRole("link", { name: "Contact Support" });
  expect(help.getAttribute("href")).toBe(`/support?deposit=${requestKey}#report-problem`);
});

test("a recovered entry deposit shows the date and returns to the same entry review", () => {
  const destination = { title: "PlayStation", label: "Back to entry review" as const, href: "/account/entries/ent_11111111111111111111111111111111?quantity=7&review=entry#additional-entry-checkout" };
  const { container } = render(<PurchaseDepositRecovery {...props} requestKey="33333333-3333-4333-8333-333333333333" continueTo={destination}
    requests={[{ ...receipt, idempotencyKey: "33333333-3333-4333-8333-333333333333" }]} />);
  expect(container.querySelector("time")?.dateTime).toBe(receipt.created_at);
  expect(screen.getByRole("link", { name: "Return to entry review" }).getAttribute("href")).toBe(destination.href);
  expect(screen.queryByRole("button")).toBeNull();
  expect(mocks.finish).not.toHaveBeenCalled();
});
