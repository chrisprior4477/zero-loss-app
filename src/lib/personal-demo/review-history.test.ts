import { afterEach, expect, test, vi } from "vitest";
import { rememberDemoReview } from "./review-history";

afterEach(() => {
  history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
});

test("a same-entry room refresh preserves the open review alongside the router's new state", () => {
  const navigation = Object.assign(new EventTarget(), { currentEntry: { key: "original" } });
  vi.stubGlobal("navigation", navigation);
  history.replaceState({ marker: "review-id" }, "", "/items/example");
  const stop = rememberDemoReview("marker", "review", { selected: 3 });
  try {
    history.replaceState({ router: "fresh" }, "");
    navigation.dispatchEvent(Object.assign(new Event("currententrychange"), { navigationType: "replace" }));
    expect(history.state).toEqual({ router: "fresh", marker: "review-id", review: { selected: 3 } });
    navigation.currentEntry.key = "new-visit";
    history.replaceState({ router: "next" }, "");
    navigation.dispatchEvent(new Event("currententrychange"));
    window.dispatchEvent(new Event("pagehide"));
    expect(history.state).toEqual({ router: "next" });
  } finally { stop?.(); }
});

test("a released review stays closed and a legacy browser preserves only the still-open step", () => {
  vi.stubGlobal("navigation", undefined);
  history.replaceState({ marker: "review-id" }, "", "/account/wallet#add-funds");
  const stop = rememberDemoReview("marker", "fundingReview", { amountCents: 2500 });
  try {
    history.replaceState({ router: 1 }, "");
    window.dispatchEvent(new Event("pagehide"));
    expect(history.state.fundingReview.amountCents).toBe(2500);
    history.replaceState({ fundingReview: history.state.fundingReview }, "");
    window.dispatchEvent(new Event("pagehide"));
    history.replaceState({ router: 2 }, "");
    window.dispatchEvent(new Event("pagehide"));
    expect(history.state).toEqual({ router: 2 });
  } finally { stop?.(); }
});
