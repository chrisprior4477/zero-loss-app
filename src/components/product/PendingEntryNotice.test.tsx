import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
const mocks = vi.hoisted(() => ({ list: vi.fn(), resolve: vi.fn(), acknowledge: vi.fn(), refresh: vi.fn(), replace: vi.fn(), path: "/items/test-prize", search: "" }));
vi.mock("next/navigation", () => ({ usePathname: () => mocks.path, useSearchParams: () => new URLSearchParams(mocks.search), useRouter: () => ({ refresh: mocks.refresh, replace: mocks.replace }) }));
vi.mock("@/lib/entries/actions", () => ({ listPendingEntryRequests: mocks.list, resolvePendingEntryRequest: mocks.resolve, acknowledgeEntryReceipt: mocks.acknowledge }));
vi.mock("@/lib/sharing/actions", () => ({ getProductShareItem: async () => null }));
import { PRODUCT_SHARE_EVENT, shareDismissalKey } from "@/lib/sharing/product-share";
import { readEntryIntent, saveEntryIntent } from "@/lib/entries/return-intent";
import { readViewedProduct, rememberResultOrigin, rememberViewedProduct } from "@/lib/catalog/viewed-product";
import { PendingEntryNotice as AccountPendingEntryNotice } from "./PendingEntryNotice";
const PendingEntryNotice = ({ accountId = "test" }: { accountId?: string }) => <AccountPendingEntryNotice accountId={accountId} />;
import { ENTRY_REQUEST_CREATED_EVENT, ENTRY_REQUEST_EVENT, ENTRY_REQUEST_ROUTED_EVENT, RECENT_ENTRY_STORAGE_KEY, type EntryRequest } from "@/lib/entries/request";
const request: EntryRequest = { requestId: "41414141-4141-4141-8141-414141414141", slug: "test-prize", title: "Test prize", quantity: 3, amountCents: 300, status: "pending", duplicate: false, undoUntil: "2026-09-21T12:00:30Z", serverNow: "2026-09-21T12:00:00Z", href: null };
beforeEach(() => {
  vi.resetAllMocks(); mocks.path = "/items/test-prize"; mocks.search = ""; sessionStorage.clear(); mocks.list.mockResolvedValue({ requests: [] }); mocks.acknowledge.mockResolvedValue({});
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.show = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

test.each(["page", "query"])("manual Share closes on %s navigation without muting future sharing", async kind => {
  const view = render(<PendingEntryNotice />);
  await waitFor(() => expect(mocks.list).toHaveBeenCalled());
  const open = () => window.dispatchEvent(new CustomEvent(PRODUCT_SHARE_EVENT, { detail: { slug: request.slug, title: request.title } }));
  act(open);
  expect(await screen.findByRole("heading", { name: "Share this find" })).toBeTruthy();
  if (kind === "page") mocks.path = "/account/wallet";
  else mocks.search = "entry=another-entry";
  view.rerender(<PendingEntryNotice />);
  expect(screen.queryByRole("heading", { name: "Share this find" })).toBeNull();
  act(open);
  expect(await screen.findByRole("heading", { name: "Share this find" })).toBeTruthy();
});

test("opening Share for another win of the same product starts a fresh dialog", async () => {
  render(<PendingEntryNotice />);
  await waitFor(() => expect(mocks.list).toHaveBeenCalled());
  const open = (rewardId: string) => act(() => window.dispatchEvent(new CustomEvent(PRODUCT_SHARE_EVENT, {
    detail: { slug: request.slug, title: request.title, win: { rewardId, demo: true } },
  })));

  open(request.requestId);
  const firstDialog = await screen.findByRole("heading", { name: "Share your win" });
  open("51515151-5151-4151-8151-515151515151");
  expect(await screen.findByRole("heading", { name: "Share your win" })).not.toBe(firstDialog);
  expect(firstDialog.isConnected).toBe(false);
});

test("automatic sharing survives its entry handoff but closes when Back leaves that entry", async () => {
  const view = render(<PendingEntryNotice />);
  await waitFor(() => expect(mocks.list).toHaveBeenCalled());
  act(() => {
    window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_CREATED_EVENT, { detail: request.requestId }));
    window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: { ...request, status: "accepted", href: "/account/entries?entry=confirmed" } }));
  });
  expect(await screen.findByRole("heading", { name: "Share this find" })).toBeTruthy();
  mocks.path = "/account/entries"; mocks.search = "entry=confirmed";
  view.rerender(<PendingEntryNotice />);
  expect(screen.getByRole("heading", { name: "Share this find" })).toBeTruthy();
  mocks.path = "/items/test-prize"; mocks.search = "";
  view.rerender(<PendingEntryNotice />);
  expect(screen.queryByRole("heading", { name: "Share this find" })).toBeNull();
});

test("does not render either the countdown or View entry toast", async () => {
  mocks.list.mockResolvedValue({ requests: [request] });
  const { container } = render(<PendingEntryNotice />);
  await waitFor(() => expect(mocks.list).toHaveBeenCalled());
  expect(container.firstChild).toBeNull();
});

test.each(["pending", "accepted"] as const)("a %s receipt clears unfinished reminders after leaving the product", async status => {
  mocks.path = "/";
  rememberViewedProduct(request.slug);
  saveEntryIntent(request.slug, request.title, request.quantity);
  render(<PendingEntryNotice />);
  await waitFor(() => expect(mocks.list).toHaveBeenCalled());
  act(() => window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: { ...request, status } })));
  expect(readEntryIntent()).toBeNull();
  expect(readViewedProduct()).toBeNull();
});

test("dismissal closes only this entry; the next entry for the same prize and manual Share still open", async () => {
  render(<PendingEntryNotice accountId="account-a" />);
  await waitFor(() => expect(mocks.list).toHaveBeenCalled());
  const accepted = { ...request, status: "accepted", href: "/account/entries?item=test-prize" };
  act(() => { window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_CREATED_EVENT, { detail: request.requestId })); window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: accepted })); });
  fireEvent.click(await screen.findByRole("button", { name: "Not now" }));
  expect(sessionStorage.getItem(shareDismissalKey("account-a", request.requestId))).toBe("1");
  const next = { ...accepted, requestId: "51515151-5151-4151-8151-515151515151" };
  act(() => { window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_CREATED_EVENT, { detail: next.requestId })); window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: next })); });
  await waitFor(() => expect(mocks.acknowledge).toHaveBeenCalledWith(next.requestId));
  expect(await screen.findByRole("heading", { name: "Share this find" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Not now" }));
  const replacements = mocks.replace.mock.calls.length;
  act(() => window.dispatchEvent(new CustomEvent(PRODUCT_SHARE_EVENT, { detail: { slug: request.slug, title: request.title } })));
  fireEvent.click(await screen.findByRole("button", { name: "Close sharing toast" }));
  expect(mocks.replace).toHaveBeenCalledTimes(replacements);
});

test("receipt dismissal does not suppress another account", async () => {
  sessionStorage.setItem(shareDismissalKey("account-a", request.requestId), "1");
  render(<PendingEntryNotice accountId="account-b" />);
  await waitFor(() => expect(mocks.list).toHaveBeenCalled());
  act(() => { window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_CREATED_EVENT, { detail: request.requestId })); window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: { ...request, status: "accepted" } })); });
  expect(await screen.findByRole("heading", { name: "Share this find" })).toBeTruthy();
});

test("a legacy per-prize dismissal from before refresh cannot suppress a new confirmation", async () => {
  sessionStorage.setItem(`zero-loss:share-dismissed:v1:account-a:${request.slug}`, "1");
  render(<PendingEntryNotice accountId="account-a" />);
  await waitFor(() => expect(mocks.list).toHaveBeenCalled());
  act(() => { window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_CREATED_EVENT, { detail: request.requestId })); window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: { ...request, status: "accepted" } })); });
  expect(await screen.findByRole("heading", { name: "Share this find" })).toBeTruthy();
});

test("closing manual sharing cannot mute a subsequent confirmed entry", async () => {
  render(<PendingEntryNotice />);
  await waitFor(() => expect(mocks.list).toHaveBeenCalled());
  act(() => window.dispatchEvent(new CustomEvent(PRODUCT_SHARE_EVENT, { detail: { slug: request.slug, title: request.title } })));
  fireEvent.click(await screen.findByRole("button", { name: "Close sharing toast" }));
  expect(sessionStorage.length).toBe(0);
  act(() => { window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_CREATED_EVENT, { detail: request.requestId })); window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: { ...request, status: "accepted" } })); });
  expect(await screen.findByRole("heading", { name: "Share this find" })).toBeTruthy();
});

test("local accepted entry returns to My Activity and leaves a transient exact-entry marker", async () => {
  render(<PendingEntryNotice />);
  await waitFor(() => expect(mocks.list).toHaveBeenCalled());
  act(() => {
    window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_CREATED_EVENT, { detail: request.requestId }));
    window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: request }));
    window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: { ...request, status: "accepted", href: "/account/entries?item=test-prize&entry=ent_abcd" } }));
  });
  await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/account/entries?item=test-prize&entry=ent_abcd"));
  expect(JSON.parse(sessionStorage.getItem(RECENT_ENTRY_STORAGE_KEY) ?? "null")).toMatchObject({ slug: "test-prize", entryId: "ent_abcd" });
  expect(mocks.acknowledge).toHaveBeenCalledWith(request.requestId);
  expect(screen.getByRole("heading", { name: "Share this find" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Not now" }));
  act(() => window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: { ...request, status: "accepted" } })));
  expect(screen.queryByRole("heading", { name: "Share this find" })).toBeNull();
});

test("an accepted close-out goes straight to its purchase option", async () => {
  render(<PendingEntryNotice />);
  await waitFor(() => expect(mocks.list).toHaveBeenCalled());
  act(() => {
    window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_CREATED_EVENT, { detail: request.requestId }));
    window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: request }));
    window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: { ...request, status: "accepted",
      href: "/account/entries?filter=completion&item=dunkin-25-gift-card&entry=ent_abcd" } }));
  });
  await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/account/entries?filter=completion&item=dunkin-25-gift-card&entry=ent_abcd"));
  expect(screen.queryByRole("heading", { name: "Share this find" })).toBeNull();
});

test("a confirmed active entry keeps the exact shopping return across its share prompt and ticket", async () => {
  const browse = "/browse?category=electronics#prize-test-prize";
  const entry = "ent_" + "a".repeat(32);
  rememberResultOrigin(request.slug, browse);
  const view = render(<PendingEntryNotice />);
  await waitFor(() => expect(mocks.list).toHaveBeenCalled());
  act(() => {
    window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_CREATED_EVENT, { detail: request.requestId }));
    window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: { ...request, status: "accepted",
      href: `/account/entries?filter=active&item=${request.slug}&entry=${entry}` } }));
  });
  const search = new URLSearchParams({ filter: "active", browse }).toString();
  await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith(`/account/entries/${entry}?${search}`));
  mocks.path = `/account/entries/${entry}`; mocks.search = search;
  view.rerender(<PendingEntryNotice />);
  expect(screen.getByRole("heading", { name: "Share this find" })).toBeTruthy();
});

test("a purchase option keeps the same public shopping location when a friend takes over", async () => {
  const browse = "/?ending-prize=test-prize#ending-soon";
  const entry = "ent_" + "b".repeat(32);
  rememberResultOrigin(request.slug, browse);
  render(<PendingEntryNotice />);
  await waitFor(() => expect(mocks.list).toHaveBeenCalled());
  act(() => {
    window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_CREATED_EVENT, { detail: request.requestId }));
    window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: { ...request, status: "accepted",
      href: `/account/entries?filter=completion&item=${request.slug}&entry=${entry}` } }));
  });
  await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith(`/account/purchase-options/${request.slug}?${new URLSearchParams({ option: entry, browse })}`));
  expect(screen.queryByRole("heading", { name: "Share this find" })).toBeNull();
});

test("an accepted scripted winner keeps its public shopping origin on the wallet reward URL", async () => {
  const browse = "/?ending-prize=test-prize#ending-soon";
  rememberResultOrigin(request.slug, browse);
  render(<PendingEntryNotice />);
  await waitFor(() => expect(mocks.list).toHaveBeenCalled());
  act(() => {
    window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_CREATED_EVENT, { detail: request.requestId }));
    window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: request }));
    window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: { ...request, status: "accepted",
      href: "/account/wallet?reward=dunkin-25-gift-card&rewardId=11111111-1111-4111-8111-111111111111" } }));
  });
  await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/account/wallet?reward=dunkin-25-gift-card&rewardId=11111111-1111-4111-8111-111111111111&rewardBrowse=" + encodeURIComponent(browse)));
  expect(screen.queryByRole("heading", { name: "Share this find" })).toBeNull();
});

test("automatic sharing clears on the reward page, where manual Share still works", async () => {
  const { rerender } = render(<PendingEntryNotice />);
  await waitFor(() => expect(mocks.list).toHaveBeenCalled());
  act(() => {
    window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_CREATED_EVENT, { detail: request.requestId }));
    window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: { ...request, status: "accepted" } }));
  });
  expect(await screen.findByRole("heading", { name: "Share this find" })).toBeTruthy();
  mocks.path = "/account/wallet";
  rerender(<PendingEntryNotice />);
  expect(screen.queryByRole("heading", { name: "Share this find" })).toBeNull();
  act(() => window.dispatchEvent(new CustomEvent(PRODUCT_SHARE_EVENT, { detail: { slug: request.slug, title: request.title } })));
  expect(await screen.findByRole("heading", { name: "Share this find" })).toBeTruthy();
});

test("restored older receipt is acknowledged without redirecting", async () => {
  mocks.list.mockResolvedValue({ requests: [{ ...request, status: "accepted", href: "/account/entries" }] });
  render(<PendingEntryNotice />);
  await waitFor(() => expect(mocks.acknowledge).toHaveBeenCalledWith(request.requestId));
  expect(mocks.replace).not.toHaveBeenCalled();
  expect(screen.queryByRole("heading", { name: "Share this find" })).toBeNull();
});

test.each(["cancelled", "rejected"])("%s entries never show a sharing prompt", async status => {
  render(<PendingEntryNotice />);
  await waitFor(() => expect(mocks.list).toHaveBeenCalled());
  act(() => {
    window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_CREATED_EVENT, { detail: request.requestId }));
    window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: { ...request, status } }));
  });
  await waitFor(() => expect(mocks.acknowledge).toHaveBeenCalled());
  expect(screen.queryByRole("heading", { name: "Share this find" })).toBeNull();
});

test("expired pending request is checked with the server, not accepted by the browser", async () => {
  mocks.list.mockResolvedValue({ requests: [{ ...request, serverNow: request.undoUntil }] });
  mocks.resolve.mockResolvedValue({ request: { ...request, status: "accepted", href: "/account/entries" } });
  render(<PendingEntryNotice />);
  await waitFor(() => expect(mocks.resolve).toHaveBeenCalledWith(request.requestId, false));
  expect(mocks.replace).not.toHaveBeenCalled();
});

test("a hold omitted after another tab acknowledges Undo is reconciled and broadcast", async () => {
  const observed = vi.fn();
  window.addEventListener(ENTRY_REQUEST_EVENT, observed);
  try {
    render(<PendingEntryNotice />);
    await waitFor(() => expect(mocks.list).toHaveBeenCalled());
    act(() => window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: request })));
    mocks.resolve.mockResolvedValue({ request: { ...request, status: "cancelled" } });
    act(() => window.dispatchEvent(new Event("focus")));
    await waitFor(() => expect(mocks.resolve).toHaveBeenCalledWith(request.requestId, false));
    await waitFor(() => expect(mocks.acknowledge).toHaveBeenCalledWith(request.requestId));
    expect(observed.mock.calls.some(([event]) => event.detail.status === "cancelled")).toBe(true);
    expect(mocks.replace).not.toHaveBeenCalled();
  } finally { window.removeEventListener(ENTRY_REQUEST_EVENT, observed); }
});

test("a failed missing-hold check remains pending and is checked again on reconnect", async () => {
  render(<PendingEntryNotice />);
  await waitFor(() => expect(mocks.list).toHaveBeenCalled());
  act(() => window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: request })));
  mocks.resolve.mockResolvedValueOnce({ error: "Connection interrupted" });
  act(() => window.dispatchEvent(new Event("focus")));
  await waitFor(() => expect(mocks.resolve).toHaveBeenCalledTimes(1));
  expect(mocks.acknowledge).not.toHaveBeenCalled();
  mocks.resolve.mockResolvedValue({ request: { ...request, status: "cancelled" } });
  act(() => window.dispatchEvent(new Event("online")));
  await waitFor(() => expect(mocks.acknowledge).toHaveBeenCalledWith(request.requestId));
});

test("automatic confirmation navigates before a refresh can hide the result", async () => {
  mocks.list.mockResolvedValue({ requests: [] });
  mocks.resolve.mockResolvedValue({ request: { ...request, status: "accepted",
    href: "/account/entries?filter=completion&item=dunkin-25-gift-card&entry=ent_abcd" } });
  render(<PendingEntryNotice />);
  await waitFor(() => expect(mocks.list).toHaveBeenCalled());
  act(() => {
    window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_CREATED_EVENT, { detail: request.requestId }));
    window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: { ...request, serverNow: request.undoUntil } }));
  });
  await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/account/entries?filter=completion&item=dunkin-25-gift-card&entry=ent_abcd"));
});

test.each(["wallet", "another prize", "query", "away and back"])("confirmation stays in the background after navigating to %s", async destination => {
  const view = render(<PendingEntryNotice />);
  await waitFor(() => expect(mocks.list).toHaveBeenCalled());
  act(() => {
    window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_CREATED_EVENT, { detail: request.requestId }));
    window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: request }));
  });
  if (destination === "query") mocks.search = "another-task=1";
  else mocks.path = destination === "another prize" ? "/items/another-prize" : "/account/wallet";
  view.rerender(<PendingEntryNotice />);
  if (destination === "away and back") {
    mocks.path = "/items/test-prize";
    view.rerender(<PendingEntryNotice />);
  }
  act(() => window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: {
    ...request, status: "accepted", href: "/account/entries?entry=ent_confirmed",
  } })));
  await waitFor(() => expect(mocks.acknowledge).toHaveBeenCalledWith(request.requestId));
  expect(mocks.replace).not.toHaveBeenCalled();
  expect(screen.queryByRole("heading", { name: "Share this find" })).toBeNull();
  expect(sessionStorage.getItem(RECENT_ENTRY_STORAGE_KEY)).toBeNull();
});

test("a resolver already in flight cannot redirect over a wallet draft", async () => {
  let finish!: (value: { request: EntryRequest }) => void;
  mocks.resolve.mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const view = render(<><PendingEntryNotice /><input aria-label="Deposit draft" defaultValue="" /></>);
  await waitFor(() => expect(mocks.list).toHaveBeenCalled());
  act(() => {
    window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_CREATED_EVENT, { detail: request.requestId }));
    window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: { ...request, serverNow: request.undoUntil } }));
  });
  await waitFor(() => expect(mocks.resolve).toHaveBeenCalledWith(request.requestId, false));
  mocks.path = "/account/wallet"; mocks.search = "view=history&panel=funding";
  view.rerender(<><PendingEntryNotice /><input aria-label="Deposit draft" defaultValue="" /></>);
  fireEvent.change(screen.getByLabelText("Deposit draft"), { target: { value: "73" } });
  await act(async () => finish({ request: { ...request, status: "accepted", href: "/account/entries?entry=ent_confirmed" } }));
  await waitFor(() => expect(mocks.acknowledge).toHaveBeenCalledWith(request.requestId));
  expect(mocks.replace).not.toHaveBeenCalled();
  expect((screen.getByLabelText("Deposit draft") as HTMLInputElement).value).toBe("73");
  expect(screen.queryByRole("heading", { name: "Share this find" })).toBeNull();
});

test("automatic confirmation does not refresh over an Activity-detail redirect", async () => {
  mocks.resolve.mockResolvedValue({ request: { ...request, status: "accepted",
    href: "/account/entries?filter=completion&item=dunkin-25-gift-card&entry=ent_abcd" } });
  const onReceipt = (event: Event) => {
    const updated = (event as CustomEvent<EntryRequest>).detail;
    if (updated.status === "accepted") window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_ROUTED_EVENT, { detail: updated.requestId }));
  };
  window.addEventListener(ENTRY_REQUEST_EVENT, onReceipt);
  try {
    render(<PendingEntryNotice />);
    await waitFor(() => expect(mocks.list).toHaveBeenCalled());
    act(() => window.dispatchEvent(new CustomEvent(ENTRY_REQUEST_EVENT, { detail: { ...request, serverNow: request.undoUntil } })));
    await waitFor(() => expect(mocks.resolve).toHaveBeenCalledWith(request.requestId, false));
    await waitFor(() => expect(mocks.acknowledge).toHaveBeenCalledWith(request.requestId));
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(mocks.replace).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener(ENTRY_REQUEST_EVENT, onReceipt);
  }
});
