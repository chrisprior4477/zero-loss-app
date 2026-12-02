import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { DemoCard } from "@/lib/payments/demo-card";
const navigation = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => navigation, unstable_rethrow: () => {} }));
vi.mock("@/lib/payments/actions", () => ({ completeDemoFunding: vi.fn(), checkDemoDeposit: vi.fn(), reconcileDemoFunding: vi.fn(), saveDemoPaymentMethod: vi.fn(), deleteDemoPaymentMethod: vi.fn(), readDemoPaymentMethod: vi.fn() }));
import { completeDemoFunding, checkDemoDeposit, reconcileDemoFunding, saveDemoPaymentMethod, deleteDemoPaymentMethod, readDemoPaymentMethod } from "@/lib/payments/actions";
import { DemoFundingForm, DemoFundingRequests } from "./DemoFundingForm";
import { WalletPaymentMethods } from "./WalletPaymentMethods";
import { PersonalDemoSession } from "@/components/layout/PersonalDemoSession";

function openMobileCards() {
  fireEvent.click(screen.getByRole("button", { name: "Manage saved cards", expanded: false }));
}

test.each(["phone", "desktop"])("a selected week's credit and receipt keep their return week on %s", viewport => {
  vi.stubGlobal("matchMedia", () => ({ matches: viewport === "desktop" }));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-29T18:00:00Z"));
  try {
    const rows = ["2026-11-26", "2026-11-18"].map((day, i) => ({
      id: "receipt-" + i, amount: 200, currency: "USD" as const, status: "succeeded" as const,
      reconciliation: "reconciled" as const, created_at: day + "T16:00:00Z", postedAt: day + "T16:00:00Z", idempotencyKey: "request-" + i,
      ledgerId: "11111111-1111-4111-8111-11111111111" + i,
    }));
    const shopping = "/browse?q=Sony#prize-sony-headphones";
    const { rerender } = render(<DemoFundingRequests shoppingHref={shopping} requests={rows} sharedWeek="2026-11-23" focusRequest="request-0" />);
    expect(screen.getByRole("heading", { name: /Payment deposits ·/ })).toBeTruthy();
    const selected = document.getElementById("deposit-row-receipt-0")!;
    for (const action of ["a[data-deposit-credit]", "a[data-deposit-receipt]"]) {
      const url = new URL(selected.querySelector<HTMLAnchorElement>(action)!.href);
      expect(url.searchParams.get("depositWeek")).toBe("2026-11-23");
      expect(url.searchParams.get("browse")).toBe(shopping);
      expect(url.searchParams.has("entry")).toBe(false);
    }
    rerender(<DemoFundingRequests requests={rows} sharedWeek="2026-11-23" focusRequest="request-1" />);
    expect(screen.getByRole("heading", { name: "Payment deposits" })).toBeTruthy();
  } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
});

const refreshCards: DemoCard[] = [
  { token: "demo_card_4242", lastFour: "4242", isDefault: true, isDepositDefault: true },
  { token: "demo_card_5556", lastFour: "5556", isDefault: false, isDepositDefault: false },
];

test.each(["phone", "desktop"])("browser Back closes saved cards and retains the funding draft on %s", async viewport => {
  window.history.replaceState(null, "", "/account/wallet?view=history#add-funds");
  vi.stubGlobal("matchMedia", () => ({ matches: viewport === "desktop" }));
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  try {
    const href = "/items/playstation-5-slim?quantity=47#enter-entry";
    render(<DemoFundingForm walletId="wallet-a" requestKey="saved_card_history_req_01" savedCards={refreshCards}
      continueTo={{ title: "PlayStation", href }} />);
    fireEvent.change(screen.getByLabelText("Add specific amount (USD)"), { target: { value: "42" } });
    fireEvent.click(screen.getByRole("button", { name: "Manage saved cards" }));
    expect(window.location.hash).toBe("#add-card");
    const choose = screen.getByRole("radio", { name: /ending 5556 for this deposit/ });
    fireEvent.click(choose);
    window.history.back();
    await waitFor(() => expect(window.location.hash).toBe("#add-funds"));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Manage saved cards", expanded: false })));
    expect(screen.getByLabelText("Add specific amount (USD)")).toHaveProperty("value", "$42");
    expect(window.history.state?.fundingBalanceDraft).toMatchObject({ amount: "4200", customAmount: "42" });
    window.history.forward();
    await waitFor(() => expect(screen.getByRole("radio", { name: /ending 5556 for this deposit/ })).toHaveProperty("checked", true));
  } finally {
    cleanup();
    window.history.replaceState(null, "", "/");
    scroll.mockRestore();
    vi.unstubAllGlobals();
  }
});

test.each(["methods", "funding"])("an uncertain default-card change verifies the reviewed card in %s", async section => {
  window.history.replaceState(null, "", `/account/wallet?view=history#${section === "methods" ? "payment-methods" : "add-funds"}`);
  const card = { ...refreshCards[1], revision: "2026-11-23T12:00:00Z" };
  vi.mocked(saveDemoPaymentMethod).mockResolvedValueOnce({ status: "pending", message: "Response uncertain" });
  vi.mocked(readDemoPaymentMethod).mockResolvedValueOnce({ status: "loaded", card: { ...card, isDefault: true } });
  try {
    if (section === "methods") render(<WalletPaymentMethods enabled walletId="wallet-a" savedCards={[card]} />);
    else {
      render(<DemoFundingForm walletId="wallet-a" requestKey="default_card_pending_req_01" savedCards={[card]} />);
      openMobileCards();
    }
    const choice = screen.getByRole("checkbox", { name: /default payment method/ });
    fireEvent.click(choice);
    expect(await screen.findByText("Your default card preference was saved.")).toBeTruthy();
    expect(readDemoPaymentMethod).toHaveBeenCalledWith(card.token, "wallet-a");
    expect(screen.getByRole("checkbox", { name: /default payment method/ })).toHaveProperty("checked", true);
  } finally {
    cleanup();
    window.history.replaceState(null, "", "/");
    vi.mocked(readDemoPaymentMethod).mockReset();
  }
});
test("a background deposit-card change requires new approval before sending the new card", async () => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  const props = { requestKey: "card_refresh_request_01", savedCards: refreshCards };
  const view = render(<DemoFundingForm {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Add funds" }));
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.click(dialog.getByRole("checkbox"));
  view.rerender(<DemoFundingForm {...props} savedCards={refreshCards.map(card => ({ ...card, isDepositDefault: card.token === "demo_card_5556" }))} />);
  expect(dialog.getByText(/5556/)).toBeTruthy();
  expect((dialog.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
  expect((dialog.getByRole("button", { name: "Confirm $25 deposit" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.submit(screen.getByRole("form", { name: "Add funds" }));
  expect(completeDemoFunding).not.toHaveBeenCalled();
  vi.mocked(completeDemoFunding).mockResolvedValueOnce({ status: "succeeded", message: "Demo funds added." });
  fireEvent.click(dialog.getByRole("checkbox"));
  fireEvent.click(dialog.getByRole("button", { name: "Confirm $25 deposit" }));
  await waitFor(() => expect(completeDemoFunding).toHaveBeenCalledTimes(1));
  expect(vi.mocked(completeDemoFunding).mock.calls[0][1].get("paymentMethod")).toBe("demo_card_5556");
});

test.each([{ remaining: refreshCards.slice(1) }, { remaining: [] }])("removing a reviewed wallet card blocks submission even after another refresh: $remaining", ({ remaining }) => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  const props = { requestKey: "card_refresh_request_02", savedCards: refreshCards };
  const view = render(<DemoFundingForm {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Add funds" }));
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.click(dialog.getByRole("checkbox"));
  view.rerender(<DemoFundingForm {...props} savedCards={remaining} />);
  view.rerender(<DemoFundingForm {...props} savedCards={remaining.map(card => ({ ...card }))} />);
  expect(dialog.getByText(remaining.length ? /Cancel and choose another card/ : /Cancel and use Add Card/)).toBeTruthy();
  expect(dialog.queryByText(/confirm again/)).toBeNull();
  expect((dialog.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
  expect((dialog.getByRole("checkbox") as HTMLInputElement).disabled).toBe(true);
  fireEvent.submit(screen.getByRole("form", { name: "Add funds" }));
  expect(completeDemoFunding).not.toHaveBeenCalled();
  expect(sessionStorage.getItem("zero-loss-demo-request:test")).toBeNull();
  view.rerender(<DemoFundingForm {...props} savedCards={[{ ...refreshCards[0], isDepositDefault: true }]} />);
  expect(dialog.getByRole("checkbox")).toHaveProperty("checked", false);
  expect(screen.queryByText(/Your selected card was removed/)).toBeNull();
});

test("an unchanged saved-card refresh preserves deposit approval", () => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  const props = { requestKey: "card_refresh_request_03", savedCards: refreshCards };
  const view = render(<DemoFundingForm {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Add funds" }));
  const checkbox = within(screen.getByRole("dialog")).getByRole("checkbox") as HTMLInputElement;
  fireEvent.click(checkbox);
  view.rerender(<DemoFundingForm {...props} savedCards={refreshCards.map(card => ({ ...card }))} />);
  expect(checkbox.checked).toBe(true);
  expect(completeDemoFunding).not.toHaveBeenCalled();
});

test("an open shared funding review reflects the remaining need and requires fresh consent when it changes", () => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  const page = (shortfallCents: number, selectionUnavailable = false) => <PersonalDemoSession active>
    <DemoFundingForm requestKey="shared_entry_funding_01" walletId="wallet-a" continueTo={{
      title: "Test prize", href: "/items/test-prize#entry-action", entryQuantity: selectionUnavailable ? undefined : 2,
      shortfallCents: selectionUnavailable ? undefined : shortfallCents, depositCents: shortfallCents, selectionUnavailable,
    }} />
  </PersonalDemoSession>;
  const view = render(page(200));
  fireEvent.click(screen.getByRole("button", { name: "Add $2 in demo funds" }));
  const review = within(screen.getByRole("dialog"));
  const consent = review.getByRole("checkbox");
  fireEvent.click(consent);
  view.rerender(page(200));
  expect(consent).toHaveProperty("checked", true);
  view.rerender(page(100));
  expect(review.getByText(/needs \$1 more for 2 entries/)).toBeTruthy();
  expect(consent).toHaveProperty("checked", false);
  fireEvent.click(consent);
  view.rerender(page(0));
  expect(review.getByText(/wallet already covers/)).toBeTruthy();
  expect(review.getByRole("button", { name: "Confirm $2 deposit" })).toHaveProperty("disabled", true);
  fireEvent.submit(screen.getByRole("form", { name: "Add funds" }));
  expect(completeDemoFunding).not.toHaveBeenCalled();
  fireEvent.click(consent);
  view.rerender(page(0, true));
  expect(review.getByText(/entries are no longer available/)).toBeTruthy();
  expect(consent).toHaveProperty("checked", false);
});

test("leaving the funding screen without depositing returns to the original prize in Browse", () => {
  const shoppingHref = "/browse?category=electronics#prize-instax-mini-12-camera";
  const { unmount } = render(<DemoFundingForm requestKey="return_to_category_01" continueTo={{ title: "Fujifilm instax mini 12", href: "/items/instax-mini-12-camera", shoppingHref }} />);
  const exit = screen.getByRole("link", { name: "Continue Shopping" });
  expect(exit.getAttribute("href")).toBe(shoppingHref);
  expect(exit.hasAttribute("data-demo-journey-link")).toBe(true);
  expect(exit.hasAttribute("data-demo-shopping-return")).toBe(true);
  unmount();
});

test("entry funding suggests the shortfall and only returns after explicit deposit confirmation", async () => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  const href = "/account/entries/ent_11111111111111111111111111111111?quantity=23&review=entry#add-entries-title";
  vi.mocked(completeDemoFunding).mockResolvedValueOnce({ status: "succeeded", message: "Demo funds added." });
  render(<DemoFundingForm requestKey="entry_shortfall_request_01" continueTo={{ title: "PlayStation", href, label: "Back to entry review", entryQuantity: 23, shortfallCents: 100, depositCents: 100 }} />);
  expect((screen.getByLabelText("Add specific amount (USD)") as HTMLInputElement).value).toBe("$1");
  expect(screen.getByRole("link", { name: "Back to entry review" }).hasAttribute("data-demo-journey-link")).toBe(false);
  expect(completeDemoFunding).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Add funds" }));
  expect(screen.getByRole("dialog", { name: "Add $1 to your balance?" })).toBeTruthy();
  expect(completeDemoFunding).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("checkbox", { name: /I confirm this amount/ }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm $1 deposit" }));
  await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith(href));
});
test("mobile amount roller offers the requested presets and feeds the exact choice into confirmation", async () => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  const { container } = render(<DemoFundingForm requestKey="roller_amount_request_01" />);
  const select = screen.getByRole("combobox", { name: "Amount (USD)" }) as HTMLSelectElement;
  expect(Array.from(select.options).slice(1).map(option => option.text)).toEqual(["$10", "$25", "$50", "$75", "$100", "$200", "$300", "$400", "$500", "$700", "$1,000"]);
  fireEvent.click(screen.getByRole("button", { name: "Amount (USD) $25" }));
  fireEvent.click(screen.getByRole("radio", { name: "$1,000" }));
  await waitFor(() => expect(screen.queryByRole("radiogroup")).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: "Add funds" }));
  expect(screen.getByRole("dialog", { name: "Add $1000 to your balance?" })).toBeTruthy();
  expect(container.querySelector<HTMLInputElement>('[name="amountCents"]')?.value).toBe("100000");
  expect(completeDemoFunding).not.toHaveBeenCalled();
});
test("Add Card opens manual entry and cancel keeps the deposit amount", () => {
  const { container } = render(<DemoFundingForm requestKey="stable_demo_request_001" displayName="Demo Customer" />);
  fireEvent.change(screen.getByLabelText("Add specific amount (USD)"), { target: { value: "50" } });
  fireEvent.click(screen.getByRole("button", { name: "Add Card" }));
  expect(screen.getByLabelText("Card number")).toBeTruthy();
  expect(screen.getByText(/Your \$50 deposit is waiting/)).toBeTruthy();
  expect(saveDemoPaymentMethod).not.toHaveBeenCalled();
  expect(completeDemoFunding).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect((screen.getByLabelText("Add specific amount (USD)") as HTMLInputElement).value).toBe("$50");
  expect(container.querySelector<HTMLInputElement>('[name="idempotencyKey"]')?.value).toBe("stable_demo_request_001");
});

test("deposit confirmation stays on the page and requires an unchecked acknowledgment, not a password", () => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  render(<DemoFundingForm requestKey="stable_demo_request_001" blocked={false} />);
  fireEvent.click(screen.getByRole("button", { name: "Add funds" }));
  expect(screen.getByRole("dialog", { name: "Add $25 to your balance?" })).toBeTruthy();
  expect(screen.queryByLabelText("Account password")).toBeNull();
  expect(screen.getByRole("button", { name: "Confirm $25 deposit" })).toBeTruthy();
  expect(screen.getByText(/does not limit your rights/)).toBeTruthy();
  fireEvent.click(screen.getByRole("checkbox", { name: /I confirm this amount/ }));
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(sessionStorage.length).toBe(0);
  fireEvent.change(screen.getByRole("combobox", { name: "Amount (USD)" }), { target: { value: "1000" } });
  fireEvent.click(screen.getByRole("button", { name: "Add funds" }));
  expect(screen.getByRole("dialog", { name: "Add $10 to your balance?" })).toBeTruthy();
  expect((screen.getByRole("checkbox", { name: /I confirm this amount/ }) as HTMLInputElement).checked).toBe(false);
  expect(sessionStorage.getItem("zero-loss-demo-request:test")).toBeNull();
});

test("a guest only leads a custom deposit selection after editing it", () => {
  render(<PersonalDemoSession active><DemoFundingForm requestKey="shared_focus_amount_001" /></PersonalDemoSession>);
  const field = screen.getByLabelText("Add specific amount (USD)");
  const share = vi.fn();
  const follow = (cents: number) => fireEvent(window, new CustomEvent("zl-demo-follow-page-detail", { detail: "funding:" + cents }));
  window.addEventListener("zl-demo-page-detail-edited", share);
  try {
    follow(3700);
    field.focus();
    follow(4300);
    expect(field).toHaveProperty("value", "$43");
    field.blur();
    expect(share).not.toHaveBeenCalled();

    field.focus();
    fireEvent.change(field, { target: { value: "46" } });
    follow(5000);
    expect(field).toHaveProperty("value", "$46");
    field.blur();
    expect(share).toHaveBeenCalledTimes(1);
    expect(document.getElementById("funding-amount")?.dataset.demoChosenDetail).toBe("funding:4600");
    field.focus();
    follow(5000);
    expect(screen.getByRole("button", { name: "Add $50 in demo funds" })).toBeTruthy();
    field.blur();
    expect(share).toHaveBeenCalledTimes(1);
  } finally {
    window.removeEventListener("zl-demo-page-detail-edited", share);
  }
});

test("clearing a shared custom amount retires the old choice without broadcasting unfinished input", () => {
  render(<PersonalDemoSession active><DemoFundingForm requestKey="shared_clear_amount_001" /></PersonalDemoSession>);
  const field = screen.getByLabelText("Add specific amount (USD)");
  const marker = () => document.getElementById("funding-amount")?.dataset.demoChosenDetail;
  const follow = (detail: string) => fireEvent(window, new CustomEvent("zl-demo-follow-page-detail", { detail }));
  const share = vi.fn();
  window.addEventListener("zl-demo-page-detail-edited", share);
  try {
    follow("funding:1700");
    field.focus();
    fireEvent.change(field, { target: { value: "invalid" } });
    field.blur();
    expect(share).not.toHaveBeenCalled();
    expect(marker()).toBe("funding:1700");

    field.focus();
    fireEvent.change(field, { target: { value: "" } });
    expect(share).not.toHaveBeenCalled();
    field.blur();
    expect(share).toHaveBeenCalledTimes(1);
    expect(marker()).toBe("funding:cleared");
    follow("funding:2300");
    expect(field).toHaveProperty("value", "$23");
    follow("funding:cleared");
    expect(field).toHaveProperty("value", "");
    expect(screen.getByRole("button", { name: "Add funds" })).toHaveProperty("disabled", true);
    expect(marker()).toBe("funding:cleared");
    expect(share).toHaveBeenCalledTimes(1);
  } finally {
    window.removeEventListener("zl-demo-page-detail-edited", share);
  }
});

test.each(["same wallet", "removed card", "different wallet"])("Forward restores the visitor's private deposit review after a companion edits the amount (%s)", async scenario => {
  history.replaceState({}, "", "/account/wallet#add-funds");
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  const page = (walletId = "wallet-a", cards = refreshCards) => <PersonalDemoSession active>
    <DemoFundingForm key={walletId} walletId={walletId} requestKey="personal_forward_request" savedCards={cards} />
  </PersonalDemoSession>;
  const mounted = render(page());
  try {
    fireEvent.change(screen.getByLabelText("Add specific amount (USD)"), { target: { value: "7" } });
    fireEvent.click(screen.getByRole("button", { name: "Add $7 in demo funds" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("checkbox"));
    history.back();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    if (scenario === "removed card") mounted.rerender(page("wallet-a", refreshCards.slice(1)));
    if (scenario === "different wallet") mounted.rerender(page("wallet-b"));
    fireEvent(window, new CustomEvent("zl-demo-follow-page-detail", { detail: "funding:1300" }));
    expect(screen.getByLabelText("Add specific amount (USD)")).toHaveProperty("value", "$13");
    history.forward();
    await waitFor(() => expect(history.state?.fundingReview?.draft.amountCents).toBe(700));
    if (scenario === "same wallet") {
      const dialog = within(await screen.findByRole("dialog", { name: "Add $7 to your balance?" }));
      expect(dialog.getByRole("checkbox")).toHaveProperty("checked", false);
      expect(dialog.getByRole("button", { name: "Confirm $7 deposit" })).toHaveProperty("disabled", true);
    } else {
      expect(screen.queryByRole("dialog")).toBeNull();
      if (scenario === "removed card") expect(screen.getByText(/Your previous card is no longer available/)).toBeTruthy();
    }
    expect(completeDemoFunding).not.toHaveBeenCalled();
  } finally {
    history.replaceState({}, "", "/");
    mounted.unmount();
  }
});

test.each(["refresh", "rejoin"])("a personal demo restores only its original funding review history entry on %s", scenario => {
  history.replaceState({}, "", "/account/wallet#add-funds");
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  const page = (requestKey: string) => <PersonalDemoSession active>
    <DemoFundingForm walletId="shared-wallet" requestKey={requestKey} savedCards={refreshCards} />
  </PersonalDemoSession>;
  const mounted = render(page("first_visit"));
  fireEvent.click(screen.getByRole("button", { name: "Add $25 in demo funds" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("checkbox"));
  const entry = history.state;
  expect(entry.fundingReview.draft.amountCents).toBe(2500);
  // Earlier releases also saved this review for the whole tab.
  sessionStorage.setItem(entry.fundingReview.scope, JSON.stringify(entry.fundingReview.draft));
  // Both journeys reach the same wallet and URL, with a new server request key.
  // Only a refresh is on the entry where this browser opened a review.
  history.replaceState({}, "", "/browse");
  mounted.unmount();
  history.pushState(scenario === "refresh" ? entry : {}, "", "/account/wallet#add-funds");
  render(page("next_visit"));
  if (scenario === "refresh") {
    expect(within(screen.getByRole("dialog")).getByRole("checkbox")).toHaveProperty("checked", false);
  } else {
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Add $25 in demo funds" })).toBeTruthy();
  }
  expect(completeDemoFunding).not.toHaveBeenCalled();
});

test("refresh restores an unsubmitted custom deposit without carrying approval forward", () => {
  const props = { requestKey: "unsubmitted_review_key_01", walletId: "wallet-a", savedCards: refreshCards };
  const view = render(<DemoFundingForm {...props} />);
  fireEvent.change(screen.getByLabelText("Add specific amount (USD)"), { target: { value: "37" } });
  fireEvent.click(screen.getByRole("button", { name: "Add funds" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("checkbox"));
  view.unmount();
  render(<DemoFundingForm {...props} requestKey="unsubmitted_review_key_02" />);
  const review = within(screen.getByRole("dialog", { name: "Add $37 to your balance?" }));
  expect(review.getByText(/4242/)).toBeTruthy();
  expect((review.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
  expect((review.getByRole("button", { name: "Confirm $37 deposit" }) as HTMLButtonElement).disabled).toBe(true);
  expect(completeDemoFunding).not.toHaveBeenCalled();
  expect(sessionStorage.getItem("zero-loss-demo-request:wallet-a")).toBeNull();
});
afterEach(() => { cleanup(); history.replaceState({}, "", "/"); sessionStorage.clear(); localStorage.clear(); vi.mocked(completeDemoFunding).mockReset(); vi.mocked(checkDemoDeposit).mockReset(); vi.mocked(reconcileDemoFunding).mockReset(); vi.mocked(saveDemoPaymentMethod).mockReset(); vi.mocked(deleteDemoPaymentMethod).mockReset(); navigation.replace.mockReset(); navigation.refresh.mockReset(); });
test("a rejected confirmation clears the recovery marker and can be retried", async () => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  vi.mocked(completeDemoFunding)
    .mockResolvedValueOnce({ status: "error", message: "Check the box to confirm this demo deposit.", beforePayment: true })
    .mockResolvedValueOnce({ status: "succeeded", message: "Demo funds added." });
  render(<DemoFundingForm requestKey="stable_demo_request_001" walletId="wallet-a" blocked={false} />);
  fireEvent.click(screen.getByRole("button", { name: "Add funds" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /I confirm this amount/ }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm $25 deposit" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Confirm deposit again" })).toBeTruthy());
  await waitFor(() => expect(sessionStorage.getItem("zero-loss-demo-request:wallet-a")).toBeNull());
  expect(vi.mocked(completeDemoFunding).mock.calls[0]?.[1].get("fundingPolicy")).toBe("funding-confirmation-v1");
  fireEvent.click(screen.getByRole("button", { name: "Confirm deposit again" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /I confirm this amount/ }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm $25 deposit" }));
  await waitFor(() => expect(screen.getByText("Demo funds added.")).toBeTruthy());
  expect(vi.mocked(completeDemoFunding).mock.calls[1]?.[1].get("fundingPolicy")).toBe("funding-confirmation-v1");
});
test.each(["", "&from=%2Fbrowse%3Fcategory%3Delectronics%26sort%3Dfewest-left"])("successful funding returns to the product, quantity and shopping context: %s", async context => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  vi.mocked(completeDemoFunding).mockResolvedValueOnce({ status: "succeeded", message: "Demo funds added." });
  const { container } = render(<DemoFundingForm requestKey="stable_demo_request_001" blocked={false} continueTo={{ title: "Samsung TV", href: `/items/samsung-m70h-tv?quantity=4${context}#enter-entry`, entryQuantity: 4 }} />);
  expect(screen.getByRole("link", { name: "Back to this prize" }).hasAttribute("data-demo-journey-link")).toBe(true);
  expect(screen.getByRole("link", { name: "Continue Shopping" }).getAttribute("href")).toBe("/");
  fireEvent.click(screen.getByRole("button", { name: "Add Card" }));
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(container.querySelector<HTMLInputElement>('[name="returnTo"]')?.value).toBe(`/items/samsung-m70h-tv?quantity=4${context}#enter-entry`);
  fireEvent.click(screen.getByRole("button", { name: "Add funds" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /I confirm this amount/ }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm $25 deposit" }));
  await waitFor(() => expect(screen.getByText("Demo funds added.")).toBeTruthy());
  await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith(`/items/samsung-m70h-tv?quantity=4${context}&funded=1#enter-entry`));
  expect(screen.getByRole("link", { name: "Continue your entry" }).getAttribute("href")).toBe(`/items/samsung-m70h-tv?quantity=4${context}&funded=1#enter-entry`);
  expect(screen.getByRole("button", { name: "Add more funds" })).toBeTruthy();
});
test("successful funding returns to the exact purchase option that needed more balance", async () => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  const purchaseHref = "/account/entries?item=babys-essentials-bundle&entry=ent_11111111111111111111111111111111";
  vi.mocked(completeDemoFunding).mockResolvedValueOnce({ status: "succeeded", message: "Demo funds added." });
  const { container } = render(<DemoFundingForm requestKey="stable_demo_request_001" walletId="wallet-a" continueTo={{ title: "Baby's Essentials Bundle", href: purchaseHref, label: "Back to purchase option" }} />);
  expect(container.querySelector<HTMLInputElement>('[name="returnTo"]')?.value).toBe(purchaseHref);
  fireEvent.click(screen.getByRole("button", { name: "Add funds" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /I confirm this amount/ }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm $25 deposit" }));
  await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith(purchaseHref));
});
test.each(["lost response", "uncertain server result"])("%s can be checked after refresh without starting a second deposit", async mode => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  if (mode === "lost response") vi.mocked(completeDemoFunding).mockRejectedValueOnce(new TypeError("Failed to fetch"));
  else vi.mocked(completeDemoFunding).mockResolvedValueOnce({ status: "pending", message: "Check this request." });
  const props = { requestKey: "stable_demo_request_001", walletId: "wallet-a", balanceLabel: "$10" };
  const firstVisit = render(<DemoFundingForm {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Add funds" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /I confirm this amount/ }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm $25 deposit" }));
  await screen.findByRole("button", { name: "Check this deposit" });
  firstVisit.unmount();
  render(<DemoFundingForm {...props} requestKey="another_page_request_02" />);
  vi.mocked(checkDemoDeposit).mockRejectedValueOnce(new TypeError("Offline"))
    .mockResolvedValueOnce({ status: "credited", amount: 2500, balanceCents: 3500 });
  fireEvent.click(await screen.findByRole("button", { name: "Check this deposit" }));
  await screen.findByText(/Check your connection/);
  fireEvent.click(screen.getByRole("button", { name: "Check this deposit" }));
  await screen.findByText("Your $25 demo deposit was credited to your wallet.");
  expect(screen.getByText("Balance after this deposit: $35")).toBeTruthy();
  expect(checkDemoDeposit).toHaveBeenLastCalledWith(props.requestKey, 2500, props.walletId);
  expect(completeDemoFunding).toHaveBeenCalledTimes(1);
  expect(reconcileDemoFunding).not.toHaveBeenCalled();
  expect(sessionStorage.getItem("zero-loss-demo-request:wallet-a")).toBeNull();
});

test("a request that never arrived needs fresh confirmation with the same key", async () => {
  const key = "original_request_key_01";
  sessionStorage.setItem("zero-loss-demo-request:wallet-a", JSON.stringify({ key, amount: "100", awaitingReceipt: true, paymentMethod: "demo_card_4242", makeDefault: false }));
  vi.mocked(checkDemoDeposit).mockResolvedValueOnce({ status: "missing" });
  vi.mocked(completeDemoFunding).mockResolvedValueOnce({ status: "succeeded", message: "Demo funds added." });
  render(<DemoFundingForm walletId="wallet-a" requestKey="new_server_render_key_02" />);
  fireEvent.click(screen.getByRole("button", { name: "Check this deposit" }));
  fireEvent.click(await screen.findByRole("button", { name: "Review same deposit" }));
  expect(screen.getByRole("dialog", { name: "Add $1 to your balance?" })).toBeTruthy();
  expect(completeDemoFunding).not.toHaveBeenCalled();
  const agree = screen.getByRole("checkbox", { name: /I confirm this amount/ }) as HTMLInputElement;
  expect(agree.checked).toBe(false);
  fireEvent.click(agree);
  fireEvent.click(screen.getByRole("button", { name: "Confirm $1 deposit" }));
  await screen.findByText("Demo funds added.");
  const submitted = vi.mocked(completeDemoFunding).mock.calls[0][1];
  expect(submitted.get("idempotencyKey")).toBe(key);
  expect(submitted.get("amountCents")).toBe("100");
});

test("a pending history record opens the one matching recovery card without posting a credit", () => {
  render(<DemoFundingRequests requests={[
    { id: "pending", amount: 2500, currency: "USD", status: "processing", created_at: "2026-09-14", idempotencyKey: "pending_request_key_01", reconciliation: "credit_pending" },
  ]} />);
  expect(screen.getByRole("link", { name: "Check this deposit" }).getAttribute("href")).toBe("/account/wallet?view=history&deposit=pending_request_key_01&panel=deposits#purchase-deposit");
  expect(reconcileDemoFunding).not.toHaveBeenCalled();
});

test("archived demo deposits are hidden by default but can still be reviewed", () => {
  render(<DemoFundingRequests canResetDemoHistory hiddenIds={["archived"]} requests={[
    { id: "archived", amount: 2500, currency: "USD", status: "succeeded", created_at: "2026-09-14", idempotencyKey: "archived_request_key_01", reconciliation: "reconciled" },
    { id: "current", amount: 10000, currency: "USD", status: "succeeded", created_at: "2026-09-15", idempotencyKey: "current_request_key_01", reconciliation: "reconciled" },
  ]} />);
  expect(screen.queryByText("Request archived")).toBeNull();
  expect(screen.getByRole("button", { name: "Delete All Demo Deposits" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /View archived demo deposits/ }));
  expect(screen.getByText("Request archived")).toBeTruthy();
});
test("form submits cents, USD and a stable request key", () => {
  const { container } = render(<DemoFundingForm requestKey="stable_demo_request_001" blocked={false} />);
  expect(container.querySelector<HTMLInputElement>('[name="amountCents"]')?.value).toBe("2500");
  expect(container.querySelector<HTMLInputElement>('[name="currency"]')?.value).toBe("USD");
  expect(container.querySelector<HTMLInputElement>('[name="idempotencyKey"]')?.value).toBe("stable_demo_request_001");
  expect((screen.getByRole("button", { name: "Add funds" }) as HTMLButtonElement).disabled).toBe(false);
  expect(screen.getByText("Simulation only — no payment will be processed.")).toBeTruthy();
});
test("custom whole-dollar amounts replace the preset and use the same confirmation", () => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  const { container } = render(<DemoFundingForm requestKey="stable_demo_request_001" blocked={false} />);
  const custom = screen.getByLabelText("Add specific amount (USD)") as HTMLInputElement;
  expect(custom.inputMode).toBe("numeric");
  expect(custom.placeholder).toBe("Enter a whole-dollar amount");
  fireEvent.change(custom, { target: { value: "500" } });
  expect(custom.value).toBe("$500");
  expect(custom.checkValidity()).toBe(true);
  expect(container.querySelector<HTMLInputElement>('[name="amountCents"]')?.value).toBe("50000");
  expect((screen.getByRole("combobox", { name: "Amount (USD)" }) as HTMLSelectElement).value).toBe("");
  fireEvent.click(screen.getByRole("button", { name: "Add funds" }));
  expect(screen.getByRole("dialog", { name: "Add $500 to your balance?" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  fireEvent.change(custom, { target: { value: "275" } });
  expect(custom.value).toBe("$275");
  expect(container.querySelector<HTMLInputElement>('[name="amountCents"]')?.value).toBe("27500");
  fireEvent.click(screen.getByRole("button", { name: "Add funds" }));
  expect(screen.getByRole("dialog", { name: "Add $275 to your balance?" })).toBeTruthy();
});
test("manual amount opens confirmation, posts the chosen cents and refreshes the ledger balance", async () => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  vi.mocked(completeDemoFunding).mockResolvedValueOnce({ status: "succeeded", message: "Demo funds added." });
  render(<DemoFundingForm requestKey="stable_demo_request_001" walletId="wallet-a" />);
  const custom = screen.getByLabelText("Add specific amount (USD)") as HTMLInputElement;
  fireEvent.change(custom, { target: { value: "$37" } });
  expect(custom.value).toBe("$37");
  fireEvent.click(screen.getByRole("button", { name: "Add funds" }));
  expect(screen.getByRole("dialog", { name: "Add $37 to your balance?" })).toBeTruthy();
  fireEvent.click(screen.getByRole("checkbox", { name: /I confirm this amount/ }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm $37 deposit" }));
  await waitFor(() => expect(completeDemoFunding).toHaveBeenCalled());
  expect(vi.mocked(completeDemoFunding).mock.calls[0]?.[1].get("amountCents")).toBe("3700");
  await waitFor(() => expect(navigation.refresh).toHaveBeenCalled());
});
test("a $500 deposit can be confirmed even when earlier deposits exceed $1,000", () => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  render(<DemoFundingForm requestKey="stable_demo_request_001" requests={[
    { id: "prior-1", amount: 50000, currency: "USD", status: "succeeded", created_at: "2026-10-14", idempotencyKey: "earlier_request_key_01", reconciliation: "reconciled" },
    { id: "prior-2", amount: 50000, currency: "USD", status: "succeeded", created_at: "2026-10-15", idempotencyKey: "earlier_request_key_02", reconciliation: "reconciled" },
    { id: "prior-3", amount: 5200, currency: "USD", status: "succeeded", created_at: "2026-10-16", idempotencyKey: "earlier_request_key_03", reconciliation: "reconciled" },
  ]} />);
  const custom = screen.getByLabelText("Add specific amount (USD)") as HTMLInputElement;
  fireEvent.change(custom, { target: { value: "500" } });
  expect((screen.getByRole("button", { name: "Add funds" }) as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Add funds" }));
  expect(screen.getByRole("dialog", { name: "Add $500 to your balance?" })).toBeTruthy();
});
test("choosing a preset clears the custom amount and invalid custom amounts cannot advance", () => {
  const { container } = render(<DemoFundingForm requestKey="stable_demo_request_001" blocked={false} />);
  const custom = screen.getByLabelText("Add specific amount (USD)") as HTMLInputElement;
  fireEvent.change(custom, { target: { value: "10000" } });
  expect((screen.getByRole("button", { name: "Add funds" }) as HTMLButtonElement).disabled).toBe(false);
  expect(container.querySelector<HTMLInputElement>('[name="amountCents"]')?.value).toBe("1000000");
  fireEvent.change(custom, { target: { value: "0" } });
  expect((screen.getByRole("button", { name: "Add funds" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByRole("alert").textContent).toContain("at least $1");
  fireEvent.change(screen.getByRole("combobox", { name: "Amount (USD)" }), { target: { value: "10000" } });
  expect(custom.value).toBe("");
  expect(container.querySelector<HTMLInputElement>('[name="amountCents"]')?.value).toBe("10000");
  expect((screen.getByRole("button", { name: "Add funds" }) as HTMLButtonElement).disabled).toBe(false);
});
test("unknown or outstanding requests block a new form submission", () => {
  render(<DemoFundingForm requestKey="stable_demo_request_001" blocked />);
  expect((screen.getByRole("button", { name: "Add funds" }) as HTMLButtonElement).disabled).toBe(true);
});
test("Add funds recovers the exact older deposit before showing the credited toast", async () => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  const request = { id: "older-session", amount: 7300, currency: "USD" as const, status: "succeeded" as const, created_at: "2026-11-10T12:00:00Z", idempotencyKey: "older_deposit_request_01", reconciliation: "credit_pending" as const };
  const requests = [
    ...Array.from({ length: 7 }, (_, index) => ({ ...request, id: `new-${index}`, idempotencyKey: `new_deposit_request_${index}`, amount: 2500, reconciliation: "reconciled" as const })),
    request,
  ];
  vi.mocked(checkDemoDeposit).mockResolvedValueOnce({ status: "credit_pending", sessionId: request.id })
    .mockResolvedValueOnce({ status: "credited", amount: request.amount, balanceCents: 9000 });
  vi.mocked(reconcileDemoFunding).mockResolvedValueOnce({ status: "succeeded", message: "Credited" });
  render(<DemoFundingForm walletId="wallet-a" requestKey="stable_demo_request_001" requests={requests} />);

  expect((screen.getByRole("button", { name: "Add funds" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Check this deposit · $73" }));
  expect(screen.getByRole("heading", { name: "Check your $73 deposit" })).toBeTruthy();
  expect(checkDemoDeposit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Check this deposit" }));
  expect(checkDemoDeposit).toHaveBeenCalledWith(request.idempotencyKey, request.amount, "wallet-a");
  expect(screen.queryByLabelText("Deposit confirmation")).toBeNull();
  fireEvent.click(await screen.findByRole("button", { name: "Finish this deposit" }));

  const notice = await screen.findByRole("dialog", { name: "Deposit confirmation" });
  expect(notice.textContent).toContain("$73 credited to your wallet");
  expect(document.documentElement.style.overflow).toBe("hidden");
  expect(vi.mocked(reconcileDemoFunding).mock.calls[0]?.[1].get("sessionId")).toBe(request.id);
  expect(completeDemoFunding).not.toHaveBeenCalled();
  fireEvent.click(within(notice).getByRole("button", { name: "Dismiss deposit confirmation" }));
  expect(screen.queryByLabelText("Deposit confirmation")).toBeNull();
  expect(document.documentElement.style.overflow).toBe("");
  expect(screen.getByText("Balance after this deposit: $90")).toBeTruthy();
});
test("failed request list is unavailable, not empty", () => {
  render(<DemoFundingRequests requests={null} />);
  expect(screen.getByRole("alert").textContent).toContain("unavailable");
  expect(screen.queryByText("No payment deposits yet.")).toBeNull();
});
test.each(["1000", "5050"])("unavailable payment history keeps the original request and %s cents locked for safety", amount => {
  sessionStorage.setItem("zero-loss-demo-request:wallet-a", JSON.stringify({ key: "original_request_key_01", amount }));
  const { container } = render(<DemoFundingForm walletId="wallet-a" requestKey="new_server_render_key_02" requests={null} blocked={false} />);
  expect(container.querySelector<HTMLInputElement>('[name="idempotencyKey"]')?.value).toBe("original_request_key_01");
  expect(container.querySelector<HTMLInputElement>('[name="amountCents"]')?.value).toBe(amount);
  expect(screen.getByRole("button", { name: "Retry same request" })).toBeTruthy();
  expect((screen.getByRole("combobox", { name: "Amount (USD)" }) as HTMLSelectElement).disabled).toBe(true);
  expect(container.querySelector<HTMLInputElement>('[name="recoveryOnly"]')?.value).toBe("true");
});
test("a browser marker absent from verified payment history cannot freeze a new deposit", async () => {
  sessionStorage.setItem("zero-loss-demo-request:wallet-a", JSON.stringify({ key: "old_unaccepted_request_01", amount: "2500" }));
  const { container } = render(<DemoFundingForm walletId="wallet-a" requestKey="new_server_render_key_02" requests={[]} blocked={false} />);
  await waitFor(() => expect(screen.getByRole("button", { name: "Add funds" })).toBeTruthy());
  expect(sessionStorage.getItem("zero-loss-demo-request:wallet-a")).toBeNull();
  expect(container.querySelector<HTMLInputElement>('[name="idempotencyKey"]')?.value).toBe("new_server_render_key_02");
  const amount = screen.getByRole("combobox", { name: "Amount (USD)" }) as HTMLSelectElement;
  expect(amount.disabled).toBe(false);
  fireEvent.change(amount, { target: { value: "10000" } });
  expect(amount.value).toBe("10000");
});

test("a completed deposit marker becomes a new Add funds form after demo funds are cleared", async () => {
  sessionStorage.setItem("zero-loss-demo-request:wallet-a", JSON.stringify({ key: "original_request_key_01", amount: "2500", paymentMethod: "demo_card_4242", makeDefault: true }));
  const { container } = render(<DemoFundingForm walletId="wallet-a" requestKey="new_server_render_key_02" requests={[
    { id: "paid-session", amount: 2500, currency: "USD", status: "succeeded", created_at: "2026-10-14", idempotencyKey: "original_request_key_01", reconciliation: "reconciled" },
  ]} />);
  await waitFor(() => expect(screen.getByRole("button", { name: "Add funds" })).toBeTruthy());
  expect(container.querySelector<HTMLInputElement>('[name="idempotencyKey"]')?.value).toBe("new_server_render_key_02");
  expect(sessionStorage.getItem("zero-loss-demo-request:wallet-a")).toBeNull();
  expect(screen.getByRole("button", { name: "Manage saved cards", expanded: false })).toBeTruthy();
});

test("an interrupted matching deposit can be retried while new deposits are blocked", async () => {
  sessionStorage.setItem("zero-loss-demo-request:wallet-a", JSON.stringify({ key: "original_request_key_01", amount: "2500", paymentMethod: "demo_card_4242", makeDefault: true }));
  const { container } = render(<DemoFundingForm walletId="wallet-a" requestKey="new_server_render_key_02" requests={[
    { id: "pending-session", amount: 2500, currency: "USD", status: "processing", created_at: "2026-10-14", idempotencyKey: "original_request_key_01", reconciliation: "credit_pending" },
  ]} />);
  const retry = screen.getByRole("button", { name: "Retry same request" }) as HTMLButtonElement;
  expect(retry.disabled).toBe(false);
  expect(container.querySelector<HTMLInputElement>('[name="idempotencyKey"]')?.value).toBe("original_request_key_01");
});

test.each(["button", "wallet link", "shared demo button"])("a completed deposit can start again through the %s", async (entrance) => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  vi.mocked(completeDemoFunding).mockResolvedValueOnce({ status: "succeeded", message: "Demo funds added." });
  const shared = entrance === "shared demo button";
  if (shared) history.replaceState({ __NA: true }, "", "/account/wallet?view=history#balance");
  const { container } = render(<PersonalDemoSession active={shared}><DemoFundingForm requestKey="stable_demo_request_001" walletId="wallet-a" /></PersonalDemoSession>);
  fireEvent.click(screen.getByRole("button", { name: shared ? "Add $25 in demo funds" : "Add funds" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /I confirm this amount/ }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm $25 deposit" }));
  await waitFor(() => expect(screen.getByRole("region", { name: "Deposit complete" })).toBeTruthy());
  expect(screen.queryByRole("form", { name: "Add funds" })).toBeNull();
  expect(screen.getByRole("link", { name: "Back to wallet" }).getAttribute("href")).toBe("/account/wallet?view=history&landing=balance#balance");
  if (entrance === "wallet link") { window.history.replaceState(null, "", "#add-funds"); fireEvent(window, new HashChangeEvent("hashchange")); }
  else {
    const replace = vi.spyOn(history, "replaceState");
    try {
      fireEvent.click(screen.getByRole("button", { name: "Add more funds" }));
      if (shared) expect(replace).toHaveBeenCalledWith(null, "", "#add-funds");
    } finally { replace.mockRestore(); }
  }

  expect(screen.getByRole("button", { name: "Manage saved cards", expanded: false })).toBeTruthy();
  expect(container.querySelector<HTMLInputElement>('[name="idempotencyKey"]')?.value).not.toBe("stable_demo_request_001");

});

test("a previously credited deposit keeps its original prize continuation without claiming new funds", async () => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  vi.mocked(completeDemoFunding).mockResolvedValueOnce({ status: "already_credited", message: "This deposit was already credited. No new funds were added." });
  render(<DemoFundingForm requestKey="stable_demo_request_001" walletId="wallet-a" continueTo={{ title: "Samsung TV", href: "/items/samsung-m70h-tv#enter-entry" }} />);
  fireEvent.click(screen.getByRole("button", { name: "Add funds" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /I confirm this amount/ }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm $25 deposit" }));
  const continuation = await screen.findByRole("link", { name: /Continue your entry/ });
  expect(continuation.getAttribute("href")).toBe("/items/samsung-m70h-tv?funded=1#enter-entry");
  expect(continuation.hasAttribute("data-demo-journey-link")).toBe(true);
  expect(screen.getByRole("status").textContent).toContain("No new funds were added");
  expect(navigation.replace).not.toHaveBeenCalled();
});
test("an already credited purchase-option deposit offers a safe return without claiming new funds", async () => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  const purchaseHref = "/account/entries?item=babys-essentials-bundle&entry=ent_11111111111111111111111111111111";
  vi.mocked(completeDemoFunding).mockResolvedValueOnce({ status: "already_credited", message: "This deposit was already credited. No new funds were added." });
  render(<DemoFundingForm requestKey="stable_demo_request_001" walletId="wallet-a" continueTo={{ title: "Baby's Essentials Bundle", href: purchaseHref, label: "Back to purchase option" }} />);
  fireEvent.click(screen.getByRole("button", { name: "Add funds" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /I confirm this amount/ }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm $25 deposit" }));
  await waitFor(() => expect(screen.getByRole("link", { name: "Back to purchase option" }).getAttribute("href")).toBe(purchaseHref));
  expect(screen.getByRole("status").textContent).toContain("No new funds were added");
  expect(navigation.replace).not.toHaveBeenCalled();
});

test("supplied test-card details are display-only and never submitted", () => {
  const { container } = render(<DemoFundingForm requestKey="stable_demo_request_001" blocked={false} />);
  openMobileCards();
  expect(screen.getByRole("region", { name: "Add Credit Card" })).toBeTruthy();
  expect(screen.getAllByText("4242 4242 4242 4242").length).toBeGreaterThan(0);
  const form = new FormData(container.querySelector("form")!);
  expect(form.get("paymentMethod")).toBe("demo_card_4242");
  expect(form.get("makeDefault")).toBe("false");
  expect([...form.values()]).not.toContain("4242 4242 4242 4242");
  expect([...form.values()]).not.toContain("123");
});

test("saved default is restored and customer may opt out", async () => {
  vi.mocked(saveDemoPaymentMethod).mockResolvedValue({ status: "succeeded", message: "Saved" });
  const { container } = render(<DemoFundingForm requestKey="stable_demo_request_001" blocked={false} savedCard={{ token: "demo_card_4242", lastFour: "4242", isDefault: true, revision: "2026-10-01T10:00:00Z" }} />);
  openMobileCards();
  const checkbox = screen.getByRole("checkbox", { name: "Use as my default payment method" }) as HTMLInputElement;
  expect(checkbox.checked).toBe(true);
  fireEvent.click(checkbox);
  await waitFor(() => expect(container.querySelector<HTMLInputElement>('[name="makeDefault"]')?.value).toBe("false"));
  expect(vi.mocked(saveDemoPaymentMethod).mock.calls.at(-1)?.[1].get("cardRevision")).toBe("2026-10-01T10:00:00Z");
});

test("additional sample cards form a two-card selection and can be saved", async () => {
  vi.mocked(saveDemoPaymentMethod).mockResolvedValue({ status: "succeeded", message: "Saved" });
  const { container } = render(<DemoFundingForm requestKey="stable_demo_request_001" blocked={false} savedCards={[{ token: "demo_card_4242", lastFour: "4242", isDefault: true, revision: "2026-10-01T10:00:00Z" }]} />);
  openMobileCards();
  fireEvent.click(screen.getByRole("button", { name: /Add another card/ }));
  fireEvent.change(screen.getByLabelText("Cardholder name"), { target: { value: "Demo Customer" } });
  fireEvent.click(screen.getByRole("button", { name: "Save card" }));
  await waitFor(() => expect(saveDemoPaymentMethod).toHaveBeenCalled());
  expect(vi.mocked(saveDemoPaymentMethod).mock.calls[0]?.[1].get("paymentMethod")).toBe("demo_card_5556");
  expect(container.querySelectorAll("article")).toHaveLength(2);
});

test("a funding card added back by a companion requires a fresh delete review", () => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  const sample = { token: "demo_card_4242" as const, lastFour: "4242", isDefault: true };
  const form = (present: boolean) => <DemoFundingForm requestKey="stable_demo_request_001" savedCards={present ? [sample] : []} />;
  const { rerender } = render(form(true));
  fireEvent.click(screen.getByRole("button", { name: "Manage saved cards" }));
  fireEvent.click(screen.getByRole("button", { name: /Delete Card.*4242/ }));
  expect(screen.getByRole("button", { name: "Yes, delete" })).toBeTruthy();
  rerender(form(false));
  rerender(form(true));
  expect(screen.queryByRole("button", { name: "Yes, delete" })).toBeNull();
  expect(deleteDemoPaymentMethod).not.toHaveBeenCalled();
});

test("saved card deletion asks for confirmation and leaves deposit history untouched", async () => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  vi.mocked(deleteDemoPaymentMethod).mockResolvedValue({ status: "succeeded", message: "Test card removed. Earlier deposits remain unchanged." });
  const { container } = render(<DemoFundingForm requestKey="stable_demo_request_001" blocked={false} savedCards={[
    { token: "demo_card_4242", lastFour: "4242", isDefault: true },
    { token: "demo_card_5556", lastFour: "5556", isDefault: false },
  ]} />);
  openMobileCards();
  fireEvent.click(screen.getAllByRole("button", { name: /^Delete Card .+ ending \d{4}$/ })[0]);
  const confirmation = screen.getByRole("dialog", { name: "Delete saved card" });
  expect(within(confirmation).getByText("Bank of America •••• 4242")).toBeTruthy();
  expect(confirmation.closest("article")).toBeNull();
  expect(document.documentElement.style.overflow).toBe("hidden");
  expect(screen.getByText("Are you sure you want to delete this card?")).toBeTruthy();
  expect(screen.getByRole("timer").getAttribute("aria-label")).toContain("30 seconds");
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  expect(deleteDemoPaymentMethod).not.toHaveBeenCalled();
  expect(document.documentElement.style.overflow).toBe("");
  fireEvent.click(screen.getAllByRole("button", { name: /^Delete Card .+ ending \d{4}$/ })[0]);
  fireEvent.click(screen.getByRole("button", { name: "Yes, delete" }));
  await waitFor(() => expect(deleteDemoPaymentMethod).toHaveBeenCalledWith("demo_card_4242", undefined, "test"));
  await waitFor(() => expect(container.querySelectorAll("article")).toHaveLength(1));
  expect(container.querySelector<HTMLInputElement>('[name="paymentMethod"]')?.value).toBe("demo_card_5556");
  expect(container.querySelector<HTMLInputElement>('[name="makeDefault"]')?.value).toBe("false");
  expect(navigation.refresh).toHaveBeenCalled();
});

test("removing the only saved card blocks funding until another card is chosen", async () => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  vi.mocked(deleteDemoPaymentMethod).mockResolvedValue({ status: "succeeded", message: "Test card removed." });
  render(<DemoFundingForm requestKey="stable_demo_request_001" blocked={false} savedCards={[{ token: "demo_card_4242", lastFour: "4242", isDefault: true }]} />);
  openMobileCards();
  fireEvent.click(screen.getAllByRole("button", { name: /^Delete Card .+ ending \d{4}$/ })[0]);
  fireEvent.click(screen.getByRole("button", { name: "Yes, delete" }));
  await waitFor(() => expect(screen.getByText("No card selected. Add a sample card above to continue.")).toBeTruthy());
  expect((screen.getByRole("button", { name: "Add funds" }) as HTMLButtonElement).disabled).toBe(true);
  vi.mocked(saveDemoPaymentMethod).mockResolvedValue({ status: "succeeded", message: "Saved" });
  fireEvent.click(screen.getByRole("button", { name: "+ Add another card" }));
  fireEvent.change(screen.getByLabelText("Cardholder name"), { target: { value: "Demo Customer" } });
  fireEvent.click(screen.getByRole("button", { name: "Save card" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Add funds" })).toBeTruthy());
  expect((screen.getByRole("button", { name: "Add funds" }) as HTMLButtonElement).disabled).toBe(false);
  expect(window.location.hash).toBe("#funding-amount");
});

test("retry restores and locks the original default preference, not the current preference", () => {
  sessionStorage.setItem("zero-loss-demo-request:wallet-a", JSON.stringify({ key: "original_request_key_01", amount: "1000", paymentMethod: "demo_card_4242", makeDefault: true }));
  const { container } = render(<DemoFundingForm walletId="wallet-a" requestKey="new_server_render_key_02" blocked={false} requests={[
    { id: "pending-session", amount: 1000, currency: "USD", status: "processing", created_at: "2026-10-14", idempotencyKey: "original_request_key_01", reconciliation: "credit_pending" },
  ]} />);
  openMobileCards();
  const checkbox = screen.getByRole("checkbox") as HTMLInputElement;
  expect(checkbox.checked).toBe(true);
  expect(checkbox.disabled).toBe(true);
  expect(container.querySelector<HTMLInputElement>('[name="recoveryOnly"]')?.value).toBe("false");
});

test("failed saved-card lookup blocks a fresh payment rather than overwriting the preference", () => {
  render(<DemoFundingForm requestKey="stable_demo_request_001" blocked={false} cardUnavailable />);
  expect(screen.getByRole("alert").textContent).toContain("couldn’t be loaded");
  expect((screen.getByRole("button", { name: "Add funds" }) as HTMLButtonElement).disabled).toBe(true);
});
test("pending request offers recovery but discrepancy requires review", () => {
  render(<DemoFundingRequests requests={[
    { id: "pending", amount: 2500, currency: "USD", status: "processing", created_at: "2026-09-14", idempotencyKey: "pending_request_key_01", reconciliation: "credit_pending" },
    { id: "bad", amount: 2500, currency: "USD", status: "succeeded", created_at: "2026-09-14", idempotencyKey: "aaaaaaaaaaaaaaaa", reconciliation: "discrepancy" },
  ]} />);
  const pending = within(screen.getByRole("region", { name: "Deposits to check" }));
  expect(pending.getByRole("link", { name: "Check this deposit" }).getAttribute("href"))
    .toBe("/account/wallet?view=history&deposit=pending_request_key_01&panel=deposits#purchase-deposit");
  expect(pending.getByRole("alert").textContent).toContain("operator review");
  expect(pending.getByRole("link", { name: "Contact Support" }).getAttribute("href")).toContain("aaaaaaaaaaaaaaaa");
});

test("older interrupted deposits are shown once above history and return to history when credited", async () => {
  const recent = Array.from({ length: 7 }, (_, index) => ({
    id: `posted-${index}`, amount: 100, currency: "USD" as const, status: "succeeded" as const,
    created_at: "2026-11-14", idempotencyKey: `posted_request_key_${index}`, reconciliation: "reconciled" as const,
  }));
  const pending = {
    id: "older-request", amount: 7300, currency: "USD" as const, status: "processing" as const,
    created_at: "2026-11-09", idempotencyKey: "older_request_key_01", reconciliation: "credit_pending" as const,
  };
  const { container, rerender } = render(<DemoFundingRequests requests={[...recent, pending]} focusRequest={pending.idempotencyKey} />);
  const pendingRegion = screen.getByRole("region", { name: "Deposits to check" });
  expect(pendingRegion.contains(screen.getByText("$73 USD"))).toBe(true);
  expect(container.querySelector("#deposit-row-older-request details")?.hasAttribute("open")).toBe(true);
  expect(screen.getAllByText("$73 USD")).toHaveLength(1);
  expect(screen.getByRole("button", { name: "See more deposits (2 remaining)" })).toBeTruthy();
  await waitFor(() => expect(document.activeElement?.id).toBe("deposit-row-older-request"));

  rerender(<DemoFundingRequests requests={[...recent, { ...pending, status: "succeeded", reconciliation: "reconciled" }]} focusRequest={pending.idempotencyKey} />);
  expect(screen.queryByRole("region", { name: "Deposits to check" })).toBeNull();
  const credited = screen.getByText("$73 USD").closest("li");
  expect(credited?.id).toBe("deposit-row-older-request");
  expect(credited?.textContent).toContain("Payment & credit matched");
  expect(credited?.querySelector("details")?.hasAttribute("open")).toBe(true);
  await waitFor(() => expect(document.activeElement).toBe(credited));
});

test("payment deposits return to their heading when the full list is collapsed", () => {
  const requests = Array.from({ length: 7 }, (_, index) => ({ id: `request-${index}`, amount: 100, currency: "USD" as const, status: "succeeded", created_at: "2026-09-14", idempotencyKey: `payment_request_key_${index}`, reconciliation: "reconciled" as const }));
  const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
  const scrollIntoView = vi.fn();
  HTMLElement.prototype.scrollIntoView = scrollIntoView;
  try {
    render(<DemoFundingRequests requests={requests} />);
    const section = screen.getByRole("region", { name: "Payment deposits" });
    const heading = screen.getByRole("heading", { name: "Payment deposits" });
    expect(screen.getByRole("link", { name: "Continue shopping" }).getAttribute("href")).toBe("/");
    expect(screen.getAllByText("Payment & credit matched")).toHaveLength(5);
    fireEvent.click(screen.getByRole("button", { name: /See more deposits/ }));
    expect(screen.getAllByText("Payment & credit matched")).toHaveLength(7);
    expect(scrollIntoView).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]);
    expect(screen.getAllByText("Payment & credit matched")).toHaveLength(5);
    expect(document.activeElement).toBe(heading);
    expect(scrollIntoView).toHaveBeenCalledOnce();
    expect(scrollIntoView.mock.contexts[0]).toBe(section);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "auto" });
  } finally {
    HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
  }
});

test("desktop receipts start with the six most recent, and See more reveals every older receipt", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
  try {
    const requests = Array.from({ length: 15 }, (_, index) => ({
      id: `r${index}`, amount: (index + 1) * 100, status: "succeeded", currency: "USD" as const,
      created_at: "2026-10-01T12:00:00Z", postedAt: new Date(Date.UTC(2026, 10, 1 + index)).toISOString(),
      idempotencyKey: `request_key_example_${index}`, reconciliation: "reconciled" as const,
    }));
    render(<PersonalDemoSession active><DemoFundingRequests requests={requests} /></PersonalDemoSession>);
    expect(screen.getAllByRole("listitem").map(item => item.querySelector("p span")?.textContent)).toEqual(
      ["$15 USD", "$14 USD", "$13 USD", "$12 USD", "$11 USD", "$10 USD"]);
    fireEvent.click(screen.getByRole("button", { name: "See more deposits (9 remaining)" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(15);
    expect(document.querySelector("[data-demo-chosen-detail]")?.getAttribute("data-demo-chosen-detail")).toBe("deposit-list:request_key_example_8");
    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]);
    expect(screen.getAllByRole("listitem")).toHaveLength(6);
    fireEvent(window, new CustomEvent("zl-demo-follow-page-detail", { detail: "deposit-list:request_key_example_2" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(15);
    expect(document.activeElement?.id).toBe("deposit-row-r2");
    expect(document.querySelector("#wallet-deposit-list details[open]")).toBeNull();
    fireEvent(window, new CustomEvent("zl-demo-follow-page-detail", { detail: "deposit-list:closed" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(6);
  } finally {
    vi.unstubAllGlobals();
  }
});


test("whole-dollar notice can close or save acknowledgement without changing or submitting the amount", () => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  const view = render(<DemoFundingForm requestKey="whole_notice_check_001" walletId="notice-wallet" />);
  const input = screen.getByLabelText("Add specific amount (USD)") as HTMLInputElement;
  input.focus();
  fireEvent.change(input, { target: { value: "50.50" } });
  const notice = screen.getByRole("dialog", { name: "Whole-dollar deposit notice" });
  expect(within(notice).getByText("Only whole dollar amounts are accepted for deposits.")).toBeTruthy();
  expect(document.documentElement.style.overflow).toBe("hidden");
  fireEvent.click(screen.getByRole("button", { name: "Close whole-dollar notice" }));
  expect(document.documentElement.style.overflow).toBe("");
  expect(document.activeElement).toBe(input);
  expect(input.value).toBe("$50.50");
  expect((screen.getByRole("button", { name: "Add funds" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(input, { target: { value: "50" } });
  fireEvent.change(input, { target: { value: "50.50" } });
  fireEvent.click(screen.getByRole("button", { name: "I understand and save" }));
  expect(completeDemoFunding).not.toHaveBeenCalled();
  expect(input.value).toBe("$50.50");
  view.unmount();
  render(<DemoFundingForm requestKey="whole_notice_check_002" walletId="notice-wallet" />);
  fireEvent.change(screen.getByLabelText("Add specific amount (USD)"), { target: { value: "1.25" } });
  expect(screen.queryByRole("button", { name: "I understand and save" })).toBeNull();
  expect(screen.getByRole("alert").textContent).toContain("whole dollars");
  expect((screen.getByRole("button", { name: "Add funds" }) as HTMLButtonElement).disabled).toBe(true);
});

test("desktop decimal typing is rejected without converting $50.50 into $5050", () => {
  const {container}=render(<DemoFundingForm requestKey="whole_amount_check_001" />);
  const input=screen.getByLabelText("Add specific amount (USD)") as HTMLInputElement;
  for(const value of ["5","$50","$50.","$50.5","$50.50"]) fireEvent.change(input,{target:{value}});
  expect(input.value).toBe("$50.50");
  expect(container.querySelector<HTMLInputElement>('[name="amountCents"]')?.value).toBe("");
  expect((screen.getByRole("button",{name:"Add funds"}) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByRole("alert").textContent).toContain("whole dollars");
  expect(completeDemoFunding).not.toHaveBeenCalled();
});

test.each(["1.25", "50.50", "50.505", "50,50", "-50", "1e3"])("invalid %s is not changed into a larger deposit", value => {
  render(<DemoFundingForm requestKey="decimal_amount_check_002" />);
  fireEvent.change(screen.getByLabelText("Add specific amount (USD)"), { target: { value } });
  expect(screen.getByLabelText("Add specific amount (USD)")).toHaveProperty("value", `$${value}`);
  expect(screen.getByRole("button", { name: "Add funds" })).toHaveProperty("disabled", true);
  expect(screen.getByRole("alert").textContent).toContain("whole dollars");
});
