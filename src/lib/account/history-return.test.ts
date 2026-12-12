import { afterEach, expect, test, vi } from "vitest";
import { onHistoryReturn } from "./history-return";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("restore once on Back and ignore subsequent navigation", () => {
  vi.useFakeTimers();
  const restore = vi.fn();
  onHistoryReturn(restore);
  window.dispatchEvent(new PopStateEvent("popstate"));
  window.dispatchEvent(new PopStateEvent("popstate"));
  expect(restore).toHaveBeenCalledTimes(1);
});

test("the original window loses its listener even when the global window is gone", () => {
  vi.useFakeTimers();
  const target = window;
  const restore = vi.fn();
  onHistoryReturn(restore);
  vi.stubGlobal("window", undefined);
  vi.advanceTimersByTime(650);
  vi.unstubAllGlobals();
  target.dispatchEvent(new PopStateEvent("popstate"));
  expect(restore).not.toHaveBeenCalled();
});

test("unmount can cancel a pending return before the timer fires", () => {
  vi.useFakeTimers();
  const restore = vi.fn();
  const cancel = onHistoryReturn(restore);
  cancel();
  window.dispatchEvent(new PopStateEvent("popstate"));
  expect(restore).not.toHaveBeenCalled();
});
