import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { HeaderAccountMetrics } from "./HeaderAccountMetrics";
import { purchaseFundingHref, purchaseSelectionKey, setWalletFundingContext } from "@/lib/wallet/wallet-funding-context";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

afterEach(() => { cleanup(); setWalletFundingContext(null); sessionStorage.clear(); });
const activityState = { activeCount: 17, activity: [], source: "stored" as const, isPreview: false };

test.each([
  ["$0.00", false], ["$10", false], ["$999", false], ["$999.99", false],
  ["$1000", true], ["$1,000.00", true], ["$1010", true], ["$10,000", true],
  [null, false], ["Unavailable", false],
] as const)("balance %s marks whether the mobile logo needs extra room", (balance, large) => {
  render(<HeaderAccountMetrics isSignedIn liveBalance={balance} activityState={activityState} />);
  const wallet = screen.getByRole("link", { name: `${balance ?? "Unavailable"} playable balance` });
  expect(wallet.hasAttribute("data-header-large-balance")).toBe(large);
  expect(wallet.dataset.demoInitialHref).toBe(wallet.getAttribute("href"));
  expect(wallet.getAttribute("href")).toBe("/account/wallet?view=history#balance");
  expect(wallet.textContent).toBe(balance ?? "Unavailable");
});

test("the fit marker follows balance updates in both directions without changing the amount", () => {
  const view = render(<HeaderAccountMetrics isSignedIn liveBalance="$999" activityState={activityState} />);
  const wallet = screen.getByRole("link", { name: "$999 playable balance" });
  expect(wallet.hasAttribute("data-header-large-balance")).toBe(false);
  view.rerender(<HeaderAccountMetrics isSignedIn liveBalance="$1000" activityState={activityState} />);
  expect(wallet.getAttribute("data-header-large-balance")).toBe("true");
  view.rerender(<HeaderAccountMetrics isSignedIn liveBalance="$999.99" activityState={activityState} />);
  expect(wallet.hasAttribute("data-header-large-balance")).toBe(false);
  expect(wallet.textContent).toBe("$999.99");
});

test("an unavailable session offers recovery and a verified signed-out session offers sign-in", () => {
  const view = render(<HeaderAccountMetrics accountUnavailable isSignedIn={false} liveBalance={null} activityState={activityState} />);
  expect(screen.getByRole("button", { name: "Retry account connection" })).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
  view.rerender(<HeaderAccountMetrics isSignedIn={false} liveBalance={null} activityState={activityState} />);
  expect(screen.getByRole("link", { name: "Sign in" })).toBeTruthy();
});

test("signed-out headers never enable balance fitting", () => {
  const { container } = render(<HeaderAccountMetrics isSignedIn={false} liveBalance="$1000" activityState={activityState} />);
  expect(container.querySelector("[data-header-large-balance]")).toBeNull();
});

test("the balance keeps the selected purchase context and returns to normal after checkout closes", () => {
  const slug = "babys-essentials-bundle";
  const entry = "ent_11111111111111111111111111111111";
  render(<HeaderAccountMetrics isSignedIn liveBalance="$24" activityState={activityState} />);
  const wallet = screen.getByRole("link", { name: "$24 playable balance" });
  act(() => setWalletFundingContext({ href: purchaseFundingHref(slug, entry)!, slug, selected: ["option-1", "option-2"], decline: false }));
  expect(wallet.getAttribute("href")).toBe(`/account/wallet?view=history&from=${slug}&entry=${entry}&landing=balance#balance`);
  fireEvent.click(wallet);
  expect(JSON.parse(sessionStorage.getItem(purchaseSelectionKey)!)).toMatchObject({ slug, selected: ["option-1", "option-2"], decline: false });
  act(() => setWalletFundingContext(null));
  expect(wallet.getAttribute("href")).toBe("/account/wallet?view=history#balance");
});

test("tapping the header balance again on the wallet preserves the purchase return", () => {
  const url = "/account/wallet?view=history&from=babys-essentials-bundle&entry=ent_11111111111111111111111111111111#add-funds";
  history.replaceState(null, "", url);
  render(<HeaderAccountMetrics isSignedIn liveBalance="$24" activityState={activityState} />);
  fireEvent.click(screen.getByRole("link", { name: "$24 playable balance" }));
  expect(window.location.search).toBe("?view=history&from=babys-essentials-bundle&entry=ent_11111111111111111111111111111111");
  expect(window.location.hash).toBe("#balance");
  history.replaceState(null, "", "/");
});
