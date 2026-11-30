import { afterEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { FOLLOW_ENTRY_SELECTION, entrySelectionMark } from "@/lib/personal-demo/shared-view";
import { EntryPageActions } from "./EntryPageActions";
import { PersonalDemoSession } from "@/components/layout/PersonalDemoSession";
import { HeaderAccountMetrics } from "@/components/layout/HeaderAccountMetrics";
import { ENTRY_REQUEST_EVENT, type EntryRequest } from "@/lib/entries/request";

const createPreviewEntry = vi.hoisted(() => vi.fn());
const checkSavedPreviewEntry = vi.hoisted(() => vi.fn());
const confirmPendingEntryRequest = vi.hoisted(() => vi.fn());
const resolvePendingEntryRequest = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());
const replace = vi.hoisted(() => vi.fn());
const sharePrizeWithCrew = vi.hoisted(() => vi.fn());
vi.mock("@/lib/entries/actions", () => ({ checkSavedPreviewEntry, createPreviewEntry, confirmPendingEntryRequest, resolvePendingEntryRequest }));
vi.mock("@/lib/crew/actions", () => ({ sharePrizeWithCrew }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, replace }) }));
vi.mock("./EntryOutcomeEmailPreference", () => ({ EntryOutcomeEmailPreference: () => <div data-testid="outcome-email-preference" /> }));
afterEach(() => { cleanup(); vi.clearAllMocks(); localStorage.clear(); });

const props = {
  entryId: "ent_11111111111111111111111111111111",
  itemTitle: "PlayStation 5 Slim Model",
  itemImage: "/playstation.png",
  slug: "playstation-5-slim",
  remaining: 6,
  entryPriceCents: 100,
  balanceCents: 2400,
  entryEnabled: true,
  requestKey: "11111111-1111-4111-8111-111111111111",
  requestHead: { ready: true as const, requestId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" },
  crew: [{ id: "22222222-2222-4222-8222-222222222222", name: "Jordan", avatarUrl: null }],
  senderName: "Chris",
  emailEnabled: true,
  returnHref: "/account/entries?viewed=ent_11111111111111111111111111111111",
};

test("a followed quantity updates a saved ticket without approving or charging it", () => {
  render(<EntryPageActions {...props} />);
  const send = (quantity: number, amount: number) => act(() => {
    window.dispatchEvent(new CustomEvent(FOLLOW_ENTRY_SELECTION, { detail: entrySelectionMark(quantity, amount) }));
  });
  send(2, 200);
  expect(screen.getByRole("button", { name: "Add 2 more entries to PlayStation 5" })).toBeTruthy();
  send(3, 1);
  expect(screen.getByRole("button", { name: "Add 2 more entries to PlayStation 5" })).toBeTruthy();
  expect(createPreviewEntry).not.toHaveBeenCalled();
});

test.each(["deselect", "send"])("a demo's unsent Crew selection returns only on its own ticket until the visitor chooses to %s", async finish => {
  const ticket = (ownerId: string, entryId = props.entryId) => (
    <PersonalDemoSession active><EntryPageActions {...props} ownerId={ownerId} entryId={entryId} /></PersonalDemoSession>
  );
  const owner = "crew-draft-wallet";
  const key = `zero-loss-entry-crew-return:${owner}:${props.entryId}`;
  try {
    const page = render(ticket(owner));
    fireEvent.click(screen.getByRole("button", { name: "Notify Jordan" }));
    expect(JSON.parse(sessionStorage.getItem(key)!)).toMatchObject({ recipients: [props.crew[0].id] });
    page.rerender(ticket("other-wallet"));
    expect(screen.getByRole("button", { name: "Notify Jordan" })).toBeTruthy();
    page.rerender(ticket(owner, "ent_" + "2".repeat(32)));
    expect(screen.getByRole("button", { name: "Notify Jordan" })).toBeTruthy();
    page.rerender(ticket(owner));
    const selected = await screen.findByRole("button", { name: "Remove Jordan" });
    expect(sharePrizeWithCrew).not.toHaveBeenCalled();
    if (finish === "deselect") fireEvent.click(selected);
    else {
      sharePrizeWithCrew.mockResolvedValueOnce({ ok: false, message: "Try again." });
      fireEvent.click(screen.getByRole("button", { name: "Send to My Crew" }));
      await screen.findByText("Try again.");
      expect(sessionStorage.getItem(key)).not.toBeNull();
      sharePrizeWithCrew.mockResolvedValueOnce({ ok: true, message: "Share request saved." });
      fireEvent.click(screen.getByRole("button", { name: "Send to My Crew" }));
      await waitFor(() => expect(sessionStorage.getItem(key)).toBeNull());
    }
    expect(sessionStorage.getItem(key)).toBeNull();
    page.unmount();
    render(ticket(owner));
    expect(screen.getByRole("button", { name: "Send to My Crew" })).toHaveProperty("disabled", true);
  } finally { sessionStorage.removeItem(key); }
});

test("a newer request head clears prior approval and supplies the new reference", async () => {
  const newest = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const view = render(<EntryPageActions {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Add more entries to PlayStation 5" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /approve this demo entry transaction/i }));
  view.rerender(<EntryPageActions {...props} balanceCents={2300} requestHead={{ ready: true, requestId: newest }} />);
  const submit = screen.getByRole("button", { name: "Confirm entry for $1" });
  expect(submit).toHaveProperty("disabled", true);
  fireEvent.click(screen.getByRole("checkbox", { name: /approve this demo entry transaction/i }));
  createPreviewEntry.mockResolvedValueOnce({ status: "error", message: "Fixture intercepted submit." });
  fireEvent.click(submit);
  await waitFor(() => expect(createPreviewEntry).toHaveBeenCalledOnce());
  expect(createPreviewEntry.mock.calls[0][1].get("previousRequestId")).toBe(newest);
});

test("a refreshed entry exposes an owner-scoped hold even while the latest request is unavailable", () => {
  const pending: EntryRequest = {
    slug: props.slug, title: props.itemTitle, requestId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", quantity: 2, amountCents: 200,
    status: "pending", serverNow: new Date().toISOString(), undoUntil: new Date(Date.now() + 30_000).toISOString(),
    href: null, duplicate: false,
  };
  const view = render(<EntryPageActions {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Add more entries to PlayStation 5" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /approve this demo entry transaction/i }));
  view.rerender(<EntryPageActions {...props} balanceCents={2200} requestHead={{ ready: false, requestId: null }} initialReceipt={pending} />);
  expect(screen.getByText(/will confirm when the timer ends/)).toBeTruthy();
  expect(screen.getByRole("button", { name: /undo.*entr/i })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Confirm entry for $1" })).toBeNull();
  expect(createPreviewEntry).not.toHaveBeenCalled();
});

test("typing additional entries updates review and clears any previous approval", () => {
  render(<EntryPageActions {...props} remaining={150} balanceCents={20000} />);
  const input = screen.getByRole("spinbutton", { name: "Number of additional entries" });
  fireEvent.change(input, { target: { value: "101" } });
  fireEvent.click(screen.getByRole("button", { name: "Add 101 more entries to PlayStation 5" }));
  expect(screen.getByRole("button", { name: "Confirm 101 entries for $101" })).toBeTruthy();
  fireEvent.click(screen.getByRole("checkbox", { name: /approve this demo entry transaction/i }));
  fireEvent.change(input, { target: { value: "2" } });
  fireEvent.click(screen.getByRole("button", { name: "Add 2 more entries to PlayStation 5" }));
  expect(screen.getByRole("button", { name: "Confirm 2 entries for $2" }).hasAttribute("disabled")).toBe(true);
  expect(createPreviewEntry).not.toHaveBeenCalled();
});

test("the header wallet and inline funding return to this exact ticket and additional quantity", () => {
  render(<HeaderAccountMetrics isSignedIn liveBalance="$1" activityState={{ source: "stored", isPreview: true, activeCount: 1, activity: [] }} />);
  const wallet = screen.getByRole("link", { name: "$1 playable balance" });
  const ticket = render(<EntryPageActions {...props} remaining={100} balanceCents={100} />);
  for (const quantity of [6, 7, 9, 10]) {
    fireEvent.change(screen.getByRole("spinbutton", { name: "Number of additional entries" }), { target: { value: String(quantity) } });
    const href = `/account/wallet?view=history&from=${props.slug}&entry=${props.entryId}&quantity=${quantity}&review=entry`;
    expect(wallet.getAttribute("href")).toBe(href + "&landing=balance#balance");
    fireEvent.click(screen.getByRole("button", { name: `Add ${quantity} more entries to PlayStation 5` }));
    expect(screen.getByRole("link", { name: "Add funds" }).getAttribute("href")).toBe(href + "#add-funds");
  }
  ticket.unmount();
  expect(wallet.getAttribute("href")).toBe("/account/wallet?view=history#balance");
  expect(createPreviewEntry).not.toHaveBeenCalled();
});

test("low balance offers Add funds for this exact entry review instead of collected rewards", () => {
  render(<EntryPageActions {...props} remaining={100} balanceCents={2200} />);
  selectQuantity(23);
  fireEvent.click(screen.getByRole("button", { name: "Add 23 more entries to PlayStation 5" }));
  expect(screen.getByRole("link", { name: "Add funds" }).getAttribute("href"))
    .toBe(`/account/wallet?view=history&from=playstation-5-slim&entry=${props.entryId}&quantity=23&review=entry#add-funds`);
  expect(screen.getByLabelText("Additional entry checkout").textContent).toContain("Add $1 more");
  expect(createPreviewEntry).not.toHaveBeenCalled();
});

test("returning from funding restores the entry review but still requires approval", () => {
  render(<EntryPageActions {...props} remaining={100} balanceCents={2300} initialQuantity={23} resumeReview />);
  expect(screen.getByLabelText("Additional entry checkout")).toBeTruthy();
  expect(screen.getByRole("checkbox", { name: /approve this demo entry transaction/i }).hasAttribute("checked")).toBe(false);
  expect(screen.getByRole("button", { name: "Confirm 23 entries for $23" }).hasAttribute("disabled")).toBe(true);
  expect(screen.queryByRole("link", { name: "Add funds" })).toBeNull();
  expect(createPreviewEntry).not.toHaveBeenCalled();
});

test("Forward and reload restore the ticket count a shopper reviewed and require fresh approval", () => {
  const pathname = "/account/entries/" + props.entryId;
  const previous = location.href;
  const component = <EntryPageActions {...props} ownerId="wallet-one" />;
  try {
    history.replaceState({}, "", pathname);
    const mounted = render(component);
    selectQuantity(3);
    fireEvent.click(screen.getByRole("button", { name: "Add 3 more entries to PlayStation 5" }));
    const review = { url: location.href, state: history.state };
    fireEvent.click(screen.getByRole("checkbox", { name: /approve this demo entry/i }));
    history.replaceState({}, "", pathname);
    fireEvent(window, new PopStateEvent("popstate"));
    const followFive = () => fireEvent(window, new CustomEvent(FOLLOW_ENTRY_SELECTION, { detail: entrySelectionMark(5, 500) }));
    followFive();
    expect(screen.getByRole("spinbutton")).toHaveProperty("value", "5");
    history.replaceState(review.state, "", review.url);
    fireEvent(window, new PopStateEvent("popstate"));
    followFive();
    expect(screen.getByRole("button", { name: "Confirm 3 entries for $3" })).toHaveProperty("disabled", true);
    mounted.unmount();
    const restored = render(<EntryPageActions {...props} ownerId="wallet-one" resumeReview initialQuantity={3} />);
    followFive();
    expect(restored.container.querySelector("[data-demo-private-entry-quote]")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Confirm 3 entries for $3" })).toHaveProperty("disabled", true);
    restored.unmount();
    const other = render(<EntryPageActions {...props} ownerId="wallet-two" resumeReview initialQuantity={3} />);
    expect(other.container.querySelector("[data-demo-private-entry-quote]")).toBeNull();
    expect(createPreviewEntry).not.toHaveBeenCalled();
  } finally { history.replaceState({}, "", previous); }
});

test("entry review identifies the original prize above its review heading", () => {
  render(<EntryPageActions {...props} resumeReview />);
  const review = screen.getByLabelText("Additional entry checkout");
  expect(review.querySelector("img")?.getAttribute("alt")).toBe(props.itemTitle);
  expect(review.querySelector("h4")?.previousElementSibling?.textContent).toBe(props.itemTitle);
  expect(review.getAttribute("data-landing-align")).toBe("center");
  expect(screen.getByRole("button", { name: "Confirm entry for $1" }).hasAttribute("disabled")).toBe(true);
});

function selectQuantity(quantity: number) {
  for (let selected = 1; selected < quantity; selected++) {
    fireEvent.click(screen.getByRole("button", { name: "Add one extra entry" }));
  }
}

function pendingReceipt(quantity = 24): EntryRequest {
  return { requestId: "22222222-2222-4222-8222-222222222222", slug: props.slug, title: props.itemTitle,
    quantity, amountCents: quantity * 100, status: "pending", duplicate: false,
    undoUntil: new Date(Date.now() + 30000).toISOString(), serverNow: new Date().toISOString(), href: null };
}

test("reserving the full balance never asks to fund the same 24 entries a second time", async () => {
  const request = pendingReceipt();
  createPreviewEntry.mockResolvedValue({ status: "request", request });
  const view = render(<EntryPageActions {...props} remaining={100} initialQuantity={24} resumeReview />);
  fireEvent.click(screen.getByRole("checkbox", { name: /approve this demo entry transaction/i }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm 24 entries for $24" }));
  await screen.findByRole("button", { name: "Confirm now" });
  // Revalidation sees the hold deducted, including when it fills the pool.
  view.rerender(<EntryPageActions {...props} remaining={0} balanceCents={0} initialQuantity={24} resumeReview />);
  expect(screen.queryByRole("link", { name: "Add funds" })).toBeNull();
  expect(screen.queryByText("Review additional entries")).toBeNull();
  expect(screen.queryByRole("checkbox", { name: /approve this demo entry transaction/i })).toBeNull();
  expect(screen.queryByText(/Only 0 additional/)).toBeNull();
  expect(screen.getByRole("button", { name: "Undo all 24 entries" })).toBeTruthy();
  expect(screen.getByRole("timer").className).toContain("compact");
});

test("a reloaded pending hold is recovered even with zero balance and no unreserved tickets", async () => {
  const request = pendingReceipt();
  confirmPendingEntryRequest.mockResolvedValue({ request: { ...request, status: "accepted", href: "/account/entries", entryId: props.entryId } });
  render(<EntryPageActions {...props} remaining={0} balanceCents={0} initialReceipt={request} resumeReview />);
  expect(screen.getByText(/will confirm when the timer ends/)).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Add funds" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Confirm now" }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith(`/account/entries/${props.entryId}#entry-details-intro`));
  expect(createPreviewEntry).not.toHaveBeenCalled();
  expect(screen.queryByRole("link", { name: "Add funds" })).toBeNull();
  // A stale in-flight poll cannot resurrect the receipt or its controls.
  act(() => window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: request })));
  expect(screen.queryByRole("button", { name: "Undo entry" })).toBeNull();
});

test("Undo releases the existing hold and requires a fresh review and approval", async () => {
  const request = pendingReceipt(1);
  resolvePendingEntryRequest.mockResolvedValue({ request: { ...request, status: "cancelled" } });
  render(<EntryPageActions {...props} initialReceipt={request} />);
  fireEvent.click(screen.getByRole("button", { name: "Undo entry" }));
  await screen.findByText(/This submission was not entered/);
  expect(screen.getByLabelText("Additional entry checkout").hasAttribute("data-demo-local-undo")).toBe(true);
  expect(resolvePendingEntryRequest).toHaveBeenCalledWith(request.requestId, true);
  expect(screen.queryByRole("checkbox", { name: /approve this demo entry transaction/i })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Review entries again" }));
  fireEvent.click(screen.getByRole("button", { name: "Add more entries to PlayStation 5" }));
  expect(screen.getByRole("button", { name: "Confirm entry for $1" }).hasAttribute("disabled")).toBe(true);
  expect(createPreviewEntry).not.toHaveBeenCalled();
});

test("an unknown outcome can recover the original request after its hold reduces the balance", async () => {
  createPreviewEntry.mockRejectedValueOnce(new Error("Connection lost"));
  checkSavedPreviewEntry.mockResolvedValueOnce({ status: "request", request: { ...pendingReceipt(), duplicate: true } });
  const view = render(<EntryPageActions {...props} remaining={100} initialQuantity={24} resumeReview />);
  fireEvent.click(screen.getByRole("checkbox", { name: /approve this demo entry transaction/i }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm 24 entries for $24" }));
  await screen.findByRole("button", { name: "Check saved submission" });
  view.rerender(<EntryPageActions {...props} remaining={0} balanceCents={0} initialQuantity={24} resumeReview />);
  expect(screen.queryByRole("link", { name: "Add funds" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Check saved submission" }));
  await screen.findByRole("button", { name: "Undo all 24 entries" });
  expect(checkSavedPreviewEntry).toHaveBeenCalledWith(props.slug, props.requestKey, undefined);
  expect(createPreviewEntry).toHaveBeenCalledOnce();
});

test("reload restores the exact interrupted entry and checks it without another submission", async () => {
  const ownerId = "owner-reload-test";
  const storageKey = "zero-loss:entry-details:attempt:" + ownerId + ":" + props.slug;
  createPreviewEntry.mockRejectedValueOnce(new Error("Connection interrupted"));
  checkSavedPreviewEntry.mockResolvedValueOnce({ status: "request", request: { ...pendingReceipt(), duplicate: true } });
  const view = render(<EntryPageActions {...props} ownerId={ownerId} remaining={100} initialQuantity={24} resumeReview />);
  fireEvent.click(screen.getByRole("checkbox", { name: /approve this demo entry transaction/i }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm 24 entries for $24" }));
  await screen.findByRole("button", { name: "Check saved submission" });
  expect(sessionStorage.getItem(storageKey)).toContain(props.requestKey);
  view.unmount();
  render(<EntryPageActions {...props} ownerId={ownerId} remaining={0} balanceCents={0} requestKey="new-key-after-reload" />);
  fireEvent.click(await screen.findByRole("button", { name: "Check saved submission" }));
  await screen.findByRole("button", { name: "Undo all 24 entries" });
  expect(checkSavedPreviewEntry).toHaveBeenCalledWith(props.slug, props.requestKey, ownerId);
  expect(createPreviewEntry).toHaveBeenCalledOnce();
  expect(sessionStorage.getItem(storageKey)).toBeNull();
});

test.each([11, 101])("Entry Details reviews and submits %i entries without a customer cap", async quantity => {
  createPreviewEntry.mockResolvedValue({ status: "succeeded", message: "Entries confirmed.", href: "/account/entries", outcome: "active" });
  render(<EntryPageActions {...props} remaining={150} balanceCents={20000} />);
  selectQuantity(quantity);
  fireEvent.click(screen.getByRole("button", { name: `Add ${quantity} more entries to PlayStation 5` }));
  const confirm = screen.getByRole("button", { name: `Confirm ${quantity} entries for $${quantity}` });
  expect(confirm.hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByRole("checkbox", { name: /approve this demo entry transaction/i }));
  fireEvent.click(confirm);
  await waitFor(() => expect(createPreviewEntry).toHaveBeenCalledOnce());
  const form = createPreviewEntry.mock.calls[0][1] as FormData;
  expect(form.get("quantity")).toBe(String(quantity));
  expect(form.get("idempotencyKey")).toBe(props.requestKey);
});

test("larger quantities still stop at actual capacity and cannot spend unavailable funds", () => {
  render(<EntryPageActions {...props} remaining={101} balanceCents={10000} />);
  selectQuantity(101);
  expect(screen.getByRole("button", { name: "Add one extra entry" }).hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Add 101 more entries to PlayStation 5" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /approve this demo entry transaction/i }));
  const confirm = screen.getByRole("button", { name: "Confirm 101 entries for $101" });
  expect(confirm.hasAttribute("disabled")).toBe(true);
  fireEvent.click(confirm);
  expect(screen.getByText(/Not enough demo funds for this quantity/)).toBeTruthy();
  expect(createPreviewEntry).not.toHaveBeenCalled();
});

test("a capacity refresh blocks a now-too-large selection until it is reduced", () => {
  const { rerender } = render(<EntryPageActions {...props} remaining={150} balanceCents={20000} />);
  selectQuantity(11);
  fireEvent.click(screen.getByRole("button", { name: "Add 11 more entries to PlayStation 5" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /approve this demo entry transaction/i }));
  rerender(<EntryPageActions {...props} remaining={8} balanceCents={20000} />);
  expect(screen.getByRole("button", { name: "Add one extra entry" }).hasAttribute("disabled")).toBe(true);
  expect(screen.getByText(/Only 8 additional tickets are available now/)).toBeTruthy();
  const confirm = screen.getByRole("button", { name: "Confirm 11 entries for $11" });
  expect(confirm.hasAttribute("disabled")).toBe(true);
  fireEvent.click(confirm);
  expect(createPreviewEntry).not.toHaveBeenCalled();
  for (let i = 0; i < 3; i++) fireEvent.click(screen.getByRole("button", { name: "Remove one extra entry" }));
  fireEvent.click(screen.getByRole("button", { name: "Add 8 more entries to PlayStation 5" }));
  expect((screen.getByRole("checkbox", { name: /approve this demo entry transaction/i }) as HTMLInputElement).checked).toBe(false);
});

test.each([0, null, -1, NaN, 1.5, Infinity, 2_147_483_648])("unavailable or invalid capacity %s never offers a purchase", remaining => {
  render(<EntryPageActions {...props} remaining={remaining} />);
  expect(screen.getByText("No additional tickets are available right now.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Add one extra entry" })).toBeNull();
});

test("checking for a missing large submission preserves the key and requires approval before retrying", async () => {
  checkSavedPreviewEntry.mockResolvedValueOnce({ status: "error", message: "No saved submission was found." });
  createPreviewEntry.mockRejectedValueOnce(new Error("Interrupted"))
    .mockResolvedValueOnce({ status: "succeeded", message: "Entries confirmed.", href: "/account/entries", outcome: "active" });
  render(<EntryPageActions {...props} remaining={150} balanceCents={20000} />);
  selectQuantity(101);
  fireEvent.click(screen.getByRole("button", { name: "Add 101 more entries to PlayStation 5" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /approve this demo entry transaction/i }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm 101 entries for $101" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Check saved submission" })).toBeTruthy());
  expect(screen.getByRole("button", { name: "Add one extra entry" }).hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Check saved submission" }));
  await screen.findByText("No saved submission was found.");
  expect(createPreviewEntry).toHaveBeenCalledOnce();
  const approval = screen.getByRole("checkbox", { name: /approve this demo entry transaction/i });
  expect(approval).toHaveProperty("checked", false);
  fireEvent.click(approval);
  fireEvent.click(screen.getByRole("button", { name: "Confirm 101 entries for $101" }));
  await waitFor(() => expect(createPreviewEntry).toHaveBeenCalledTimes(2));
  const first = createPreviewEntry.mock.calls[0][1] as FormData;
  const retry = createPreviewEntry.mock.calls[1][1] as FormData;
  expect(checkSavedPreviewEntry).toHaveBeenCalledWith(props.slug, first.get("idempotencyKey"), undefined);
  expect(retry.get("idempotencyKey")).toBe(first.get("idempotencyKey"));
  expect(retry.get("quantity")).toBe("101");
});

test("additional entries are reviewed and confirmed on the same page", async () => {
  createPreviewEntry.mockResolvedValue({ status: "succeeded", message: "2 entries confirmed.", href: "/account/entries", outcome: "active" });
  render(<EntryPageActions {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Add one extra entry" }));
  fireEvent.click(screen.getByRole("button", { name: "Add 2 more entries to PlayStation 5" }));
  expect(screen.getByText(/2 separate entries × \$1 =/)).toBeTruthy();
  expect(screen.getByText("Want to help this pool close faster?").closest("section")?.className).toContain("entryActionPanel");
  expect(screen.queryByRole("link", { name: /Review 2 more entries/ })).toBeNull();
  expect(screen.getByTestId("outcome-email-preference").closest("section")?.getAttribute("aria-labelledby")).toBe("add-entries-title");
  expect(screen.getByRole("link", { name: /Return to My Activity/ }).getAttribute("href")).toBe(props.returnHref);
  expect(screen.getByRole("link", { name: "Continue shopping" }).getAttribute("href")).toBe("/");
  fireEvent.click(screen.getByRole("checkbox", { name: /approve this demo entry transaction/i }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm 2 entries for $2" }));
  await waitFor(() => expect(createPreviewEntry).toHaveBeenCalledOnce());
  const form = createPreviewEntry.mock.calls[0][1] as FormData;
  expect(form.get("offeringSlug")).toBe("playstation-5-slim");
  expect(form.get("quantity")).toBe("2");
  expect(form.get("previousRequestId")).toBe(props.requestHead.requestId);
  await waitFor(() => expect(screen.getByText(/You can stay on this page/)).toBeTruthy());
  expect(refresh).toHaveBeenCalled();
});

test("Crew tiles save a selected real member for email without claiming delivery", async () => {
  sharePrizeWithCrew.mockResolvedValue({ ok: true, queued: 1, alreadyShared: 0, message: "Saved for email delivery to 1 connected Crew member." });
  render(<EntryPageActions {...props} returnHref="/account/entries?filter=active" entryContext={{ alerts: "activity", notice: "open:1" }} />);
  fireEvent.click(screen.getByRole("button", { name: "Notify Jordan" }));
  expect(screen.getByRole("button", { name: "Remove Jordan" }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Send to My Crew" }));
  await waitFor(() => expect(sharePrizeWithCrew).toHaveBeenCalledWith(props.slug, [props.crew[0].id]));
  expect(screen.getByRole("button", { name: "Share request saved" }).hasAttribute("disabled")).toBe(true);
  expect(screen.getByText("Saved for email delivery to 1 connected Crew member.")).toBeTruthy();
  expect(screen.getByRole("link", { name: /View the PlayStation 5 Slim Model prize page/ }).getAttribute("href"))
    .toBe(`/items/playstation-5-slim?from=${encodeURIComponent(`/account/entries/${props.entryId}?filter=active&alerts=activity&notice=open%3A1#entry-crew-share`)}`);
});

test("Crew rail can be dragged by mouse without disrupting member buttons", () => {
  render(<EntryPageActions {...props} />);
  const rail = screen.getByLabelText("Crew members");
  rail.scrollLeft = 50;
  fireEvent.pointerDown(rail, { pointerType: "mouse", button: 0, pointerId: 1, clientX: 100 });
  fireEvent.pointerMove(rail, { pointerType: "mouse", pointerId: 1, clientX: 70 });
  expect(rail.scrollLeft).toBe(80);
  fireEvent.pointerUp(rail, { pointerType: "mouse", pointerId: 1 });
  fireEvent.click(screen.getByRole("button", { name: "Notify Jordan" }));
  expect(screen.getByRole("button", { name: "Remove Jordan" })).toBeTruthy();
});

test("pending entry can be confirmed here without a checkout redirect", async () => {
  const request = {
    requestId: "22222222-2222-4222-8222-222222222222",
    slug: props.slug, title: props.itemTitle, quantity: 1, amountCents: 100,
    status: "pending" as const, undoUntil: new Date(Date.now() + 30000).toISOString(),
    serverNow: new Date().toISOString(), href: null,
  };
  createPreviewEntry.mockResolvedValue({ status: "request", message: "Reserved", request });
  confirmPendingEntryRequest.mockResolvedValue({ request: { ...request, status: "accepted", href: "/account/entries" } });
  render(<EntryPageActions {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Add more entries to PlayStation 5" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /approve this demo entry transaction/i }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm entry for $1" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Confirm now" })).toBeTruthy());
  expect(screen.getByText(/header counts active entries after confirmation/)).toBeTruthy();
  expect(screen.getByText(/will confirm when the timer ends/).closest("[role='status']")?.className).toContain("receiptBox");
  expect(screen.getByRole("timer", { name: /seconds left to undo/ })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Undo entry" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Confirm now" }));
  await waitFor(() => expect(screen.getByText(/new entry is confirmed and saved in My Activity/)).toBeTruthy());
  expect(confirmPendingEntryRequest).toHaveBeenCalledWith(request.requestId);
  expect(refresh).toHaveBeenCalled();
});

test("an additional entry that closes the pool opens its purchase option", async () => {
  const request = {
    requestId: "22222222-2222-4222-8222-222222222222",
    slug: props.slug, title: props.itemTitle, quantity: 1, amountCents: 100,
    status: "pending" as const, undoUntil: new Date(Date.now() + 30000).toISOString(),
    serverNow: new Date().toISOString(), href: null,
  };
  createPreviewEntry.mockResolvedValue({ status: "request", message: "Reserved", request });
  const destination = "/account/entries?filter=completion&item=playstation-5-slim&entry=ent_1234";
  confirmPendingEntryRequest.mockResolvedValue({ request: { ...request, status: "accepted", href: destination } });
  render(<EntryPageActions {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Add more entries to PlayStation 5" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /approve this demo entry transaction/i }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm entry for $1" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Confirm now" })).toBeTruthy());
  fireEvent.click(screen.getByRole("button", { name: "Confirm now" }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith(destination));
});

test("an additional winning entry goes to the highlighted win in My Activity", async () => {
  const request = {
    requestId: "22222222-2222-4222-8222-222222222222",
    slug: props.slug, title: props.itemTitle, quantity: 1, amountCents: 100,
    status: "pending" as const, undoUntil: new Date(Date.now() + 30000).toISOString(),
    serverNow: new Date().toISOString(), href: null,
  };
  createPreviewEntry.mockResolvedValue({ status: "request", message: "Reserved", request });
  confirmPendingEntryRequest.mockResolvedValue({ request: { ...request, status: "accepted", entryId: "ent_1234",
    href: "/account/wallet?reward=playstation-5-slim&rewardId=11111111-1111-4111-8111-111111111111" } });
  render(<EntryPageActions {...props} remaining={1} />);
  fireEvent.click(screen.getByRole("button", { name: "Add more entries to PlayStation 5" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /approve this demo entry transaction/i }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm entry for $1" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Confirm now" })).toBeTruthy());
  fireEvent.click(screen.getByRole("button", { name: "Confirm now" }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/account/entries?filter=prize&viewed=ent_1234"));
});

test("an extra-ticket purchase that fills the pool returns to My Activity even if its receipt is still open", async () => {
  createPreviewEntry.mockResolvedValue({ status: "succeeded", message: "Entry confirmed.",
    href: "/account/entries?filter=active&item=playstation-5-slim&entry=ent_1234", outcome: "active" });
  render(<EntryPageActions {...props} remaining={2} />);
  fireEvent.click(screen.getByRole("button", { name: "Add one extra entry" }));
  fireEvent.click(screen.getByRole("button", { name: "Add 2 more entries to PlayStation 5" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /approve this demo entry transaction/i }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm 2 entries for $2" }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/account/entries?viewed=ent_1234"));
});

test("a pending last-ticket purchase returns to My Activity after confirmation", async () => {
  const request = {
    requestId: "22222222-2222-4222-8222-222222222222",
    slug: props.slug, title: props.itemTitle, quantity: 1, amountCents: 100,
    status: "pending" as const, undoUntil: new Date(Date.now() + 30000).toISOString(),
    serverNow: new Date().toISOString(), href: null,
  };
  createPreviewEntry.mockResolvedValue({ status: "request", message: "Reserved", request });
  confirmPendingEntryRequest.mockResolvedValue({ request: { ...request, status: "accepted", entryId: "ent_1234",
    href: "/account/entries?filter=active&item=playstation-5-slim&entry=ent_1234" } });
  render(<EntryPageActions {...props} remaining={1} />);
  fireEvent.click(screen.getByRole("button", { name: "Add more entries to PlayStation 5" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /approve this demo entry transaction/i }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm entry for $1" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Confirm now" })).toBeTruthy());
  fireEvent.click(screen.getByRole("button", { name: "Confirm now" }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/account/entries?viewed=ent_1234"));
});

test("a stale checkout shows the recovered receipt honestly and uses it for the next attempt", async () => {
  const recoveredId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  createPreviewEntry.mockResolvedValueOnce({
    status: "request", message: "Earlier submission recovered",
    request: { requestId: recoveredId, slug: props.slug, title: props.itemTitle, quantity: 1,
      amountCents: 100, status: "accepted", duplicate: true,
      undoUntil: new Date(Date.now() - 30000).toISOString(), serverNow: new Date().toISOString(),
      href: "/account/entries" },
  }).mockResolvedValueOnce({ status: "succeeded", message: "Entry confirmed.", href: "/account/entries", outcome: "active" });
  render(<EntryPageActions {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Add more entries to PlayStation 5" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /approve this demo entry transaction/i }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm entry for $1" }));
  await waitFor(() => expect(screen.getByText(/No additional entries were added or charged/)).toBeTruthy());
  fireEvent.click(screen.getByRole("button", { name: "Add another entry" }));
  fireEvent.click(screen.getByRole("button", { name: "Add more entries to PlayStation 5" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /approve this demo entry transaction/i }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm entry for $1" }));
  await waitFor(() => expect(createPreviewEntry).toHaveBeenCalledTimes(2));
  expect((createPreviewEntry.mock.calls[1][1] as FormData).get("previousRequestId")).toBe(recoveredId);
});
