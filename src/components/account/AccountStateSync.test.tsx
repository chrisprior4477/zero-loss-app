import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
import { AccountStateSync } from "./AccountStateSync";
import { holdAccountRefresh, notifyAccountChanged } from "@/lib/account/account-state-events";

const sync = (balanceCents = 4300) => <AccountStateSync accountId="owner" balanceCents={balanceCents} activeCount={37} />;
const tick = () => act(() => vi.advanceTimersByTime(100));
beforeEach(() => {
  vi.useFakeTimers();
  router.refresh.mockClear();
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
});
afterEach(() => { cleanup(); localStorage.clear(); vi.useRealTimers(); vi.restoreAllMocks(); });

test("returning to a tab coalesces focus and visibility into one server refresh", () => {
  render(sync());
  window.dispatchEvent(new Event("focus"));
  document.dispatchEvent(new Event("visibilitychange"));
  tick();
  expect(router.refresh).toHaveBeenCalledOnce();
});

test.each([["demo", "registered"], ["registered", "demo"]] as const)("a %s tab rechecks the server when another tab opens a %s session", (mode, next) => {
  render(<AccountStateSync accountId="owner" accountMode={mode} balanceCents={4300} activeCount={37} />);
  const key = "zero-loss-browser-account-mode";
  expect(localStorage.getItem(key)).toBe(mode);
  window.dispatchEvent(new StorageEvent("storage", { key, newValue: mode }));
  expect(router.refresh).not.toHaveBeenCalled();
  window.dispatchEvent(new StorageEvent("storage", { key, newValue: next }));
  expect(router.refresh).toHaveBeenCalledOnce();
});

test("another tab's update refreshes the route without accepting its balance", () => {
  const writes = vi.spyOn(Storage.prototype, "setItem");
  render(sync());
  window.dispatchEvent(new StorageEvent("storage", { key: "zero-loss-account-changed:someone-else", newValue: "changed" }));
  tick();
  expect(router.refresh).not.toHaveBeenCalled();
  window.dispatchEvent(new StorageEvent("storage", { key: "zero-loss-account-changed:owner", newValue: '{"balanceCents":999999}' }));
  tick();
  expect(router.refresh).toHaveBeenCalledOnce();
  expect(writes).not.toHaveBeenCalled();
});

test("server balance changes broadcast only an invalidation, unchanged refreshes do not loop", () => {
  const writes = vi.spyOn(Storage.prototype, "setItem");
  const view = render(sync());
  expect(writes).not.toHaveBeenCalled();
  view.rerender(sync(54300));
  expect(writes).toHaveBeenCalledOnce();
  expect(writes.mock.calls[0][0]).toBe("zero-loss-account-changed:owner");
  expect(writes.mock.calls[0][1]).toMatch(/^[\da-f-]{36}$/);
  view.rerender(sync(54300));
  expect(writes).toHaveBeenCalledOnce();
  expect(router.refresh).not.toHaveBeenCalled();
});

test("hidden or offline tabs wait, then refresh on return or reconnection", () => {
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  const online = vi.spyOn(navigator, "onLine", "get");
  render(sync());
  window.dispatchEvent(new StorageEvent("storage", { key: "zero-loss-account-changed:owner", newValue: "changed" }));
  tick(); expect(router.refresh).not.toHaveBeenCalled();
  visibility.mockReturnValue("visible"); online.mockReturnValue(false);
  document.dispatchEvent(new Event("visibilitychange"));
  tick(); expect(router.refresh).not.toHaveBeenCalled();
  online.mockReturnValue(true); window.dispatchEvent(new Event("online"));
  tick(); expect(router.refresh).toHaveBeenCalledOnce();
});

test("restored browser pages refresh, and unmount removes listeners and queued work", () => {
  const view = render(sync());
  window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  tick(); expect(router.refresh).toHaveBeenCalledOnce();
  window.dispatchEvent(new Event("focus"));
  view.unmount(); tick();
  window.dispatchEvent(new Event("focus")); tick();
  expect(router.refresh).toHaveBeenCalledOnce();
});

test("blocked browser storage does not prevent focus refresh", () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
  const view = render(sync());
  view.rerender(sync(54300));
  window.dispatchEvent(new Event("focus")); tick();
  expect(router.refresh).toHaveBeenCalledOnce();
});

test("unavailable totals retry at most three times and stop when verified totals return", () => {
  const view = render(<AccountStateSync accountId="owner" balanceCents={null} activeCount={null} />);
  act(() => vi.advanceTimersByTime(1000));
  expect(router.refresh).toHaveBeenCalledOnce();
  view.rerender(sync());
  act(() => vi.advanceTimersByTime(30000));
  expect(router.refresh).toHaveBeenCalledOnce();
});

test("a sustained outage does not create an infinite refresh loop", () => {
  render(<AccountStateSync accountId="owner" balanceCents={null} activeCount={null} />);
  act(() => vi.advanceTimersByTime(60000));
  expect(router.refresh).toHaveBeenCalledTimes(3);
});

test("automatic recovery does not refresh hidden or offline tabs", () => {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  render(<AccountStateSync accountId="owner" balanceCents={null} activeCount={null} />);
  act(() => vi.advanceTimersByTime(15000));
  expect(router.refresh).not.toHaveBeenCalled();
});

test("offer identity/status changes broadcast even when money and ticket totals are unchanged", () => {
  const writes = vi.spyOn(Storage.prototype, "setItem");
  const view = render(<AccountStateSync accountId="owner" balanceCents={4300} activeCount={37} offerRevision="first:available" />);
  view.rerender(<AccountStateSync accountId="owner" balanceCents={4300} activeCount={37} offerRevision="second:available" />);
  expect(writes).toHaveBeenCalledOnce();
  view.rerender(<AccountStateSync accountId="owner" balanceCents={4300} activeCount={37} offerRevision="second:declined" />);
  expect(writes).toHaveBeenCalledTimes(2);
});

test("a confirmed decline signals other tabs without refreshing away its own Undo receipt", () => {
  const writes = vi.spyOn(Storage.prototype, "setItem");
  render(sync());
  notifyAccountChanged();
  tick();
  expect(writes).toHaveBeenCalledOnce();
  expect(router.refresh).not.toHaveBeenCalled();
});

test("focus and peer changes wait until an in-flight action and Undo receipt close", () => {
  render(sync());
  const release = holdAccountRefresh();
  try {
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new StorageEvent("storage", { key: "zero-loss-account-changed:owner", newValue: "changed" }));
    tick(); expect(router.refresh).not.toHaveBeenCalled();
  } finally { release(); }
  tick(); expect(router.refresh).toHaveBeenCalledOnce();
  release(); tick(); expect(router.refresh).toHaveBeenCalledOnce();
});

test("a hold started after scheduling a refresh still protects the receipt", () => {
  render(sync());
  window.dispatchEvent(new Event("focus"));
  const release = holdAccountRefresh();
  try { tick(); expect(router.refresh).not.toHaveBeenCalled(); }
  finally { release(); }
  tick(); expect(router.refresh).toHaveBeenCalledOnce();
});
