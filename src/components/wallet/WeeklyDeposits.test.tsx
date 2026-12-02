import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { WeeklyDeposits } from "./WeeklyDeposits";
import type { DemoFundingRequest } from "@/lib/payments/demo-provider";

vi.mock("@/components/layout/useMenuViewport", () => ({ useMenuViewport: () => "desktop" }));
const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
afterEach(cleanup);

const request = (id: string, amount: number): DemoFundingRequest => ({
  id, amount, currency: "USD", status: "succeeded", created_at: "2026-11-18T12:00:00Z",
  postedAt: "2026-11-18T12:00:00Z", idempotencyKey: `test-deposit-${id}`, reconciliation: "reconciled",
});

test("an exact weekly bookmark opens the archived receipt without adding it to chart totals", async () => {
  const archived = request("archived", 1800);
  render(<WeeklyDeposits requests={[archived, request("current", 2400)]} hiddenIds={[archived.id]}
    restoreReceipt={archived.idempotencyKey} asOf="2026-11-20T12:00:00Z" />);
  expect(await screen.findByText("Archived deposit receipt")).toBeTruthy();
  await waitFor(() => expect(screen.getByText("View $18 receipt").closest("details")).toHaveProperty("open", true));
  expect(screen.queryByText("View $24 receipt")).toBeNull();
});

test("a hidden archive or missing bookmark does not show an unrelated latest receipt", () => {
  const archived = request("archived", 1800);
  render(<WeeklyDeposits requests={[archived, request("current", 2400)]} hiddenIds={[archived.id]} hideArchived
    restoreReceipt={archived.idempotencyKey} asOf="2026-11-20T12:00:00Z" />);
  expect(screen.getByText("This deposit receipt is unavailable.")).toBeTruthy();
  expect(screen.queryByText("View $24 receipt")).toBeNull();
});

test("the selected week's receipt links to its credit with the same week", () => {
  const paid = { ...request("current", 2400), ledgerId: "11111111-1111-4111-8111-111111111111" };
  render(<WeeklyDeposits personalDemo sharedWeek="2026-11-16" requests={[paid]} asOf="2026-11-20T12:00:00Z" />);
  const href = document.querySelector("details[data-demo-weekly-receipt] a[data-deposit-credit]")?.getAttribute("href");
  expect(href).toContain("transaction=" + paid.ledgerId);
  expect(href).toContain("depositWeek=2026-11-16");
});

test("opening a week from a specific transaction leaves a Back step to that transaction", () => {
  const previous = location.href, state = history.state;
  try {
    history.replaceState({}, "", "/account/wallet?view=history&transaction=acde0000-0000-4000-8000-000000000001#transaction-acde0000-0000-4000-8000-000000000001");
    render(<WeeklyDeposits personalDemo requests={[request("current", 2400)]} asOf="2026-11-20T12:00:00Z" />);
    fireEvent.click(screen.getByRole("button", { name: /\$24.*in posted deposits/ }));
    expect(router.push).toHaveBeenCalledWith("/account/wallet?view=history&depositWeek=2026-11-16#weekly-deposit-heading", { scroll: false });
  } finally { history.replaceState(state, "", previous); }
});

test.each(["shared", "standalone"])("a %s demo can expand a loaded deposit week offline and navigate again after reconnecting", mode => {
  const previous = location.href, state = history.state;
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  router.replace.mockClear();
  try {
    history.replaceState({}, "", "/account/wallet?view=history");
    render(<div data-shared-demo={mode === "shared" || undefined}>
      <WeeklyDeposits personalDemo requests={[request("current", 2400)]} asOf="2026-11-20T12:00:00Z" />
    </div>);
    const week = screen.getByRole("button", { name: /\$24.*in posted deposits/ });

    fireEvent.click(week);
    expect(week.getAttribute("aria-expanded")).toBe("true");
    expect(router.replace).not.toHaveBeenCalled();
    fireEvent.click(week);
    expect(week.getAttribute("aria-expanded")).toBe("false");

    online.mockReturnValue(true);
    fireEvent.click(week);
    expect(router.replace).toHaveBeenCalledExactlyOnceWith("/account/wallet?view=history&depositWeek=2026-11-16#weekly-deposit-heading", { scroll: false });
  } finally {
    online.mockRestore();
    history.replaceState(state, "", previous);
  }
});
