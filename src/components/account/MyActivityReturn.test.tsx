import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MyZeroLossGallery } from "./MyZeroLossGallery";
import { PersonalDemoSession } from "@/components/layout/PersonalDemoSession";
import { storedActivityFixture } from "@/lib/account/activity.test-fixture";
import { activityViewReturnKey } from "@/lib/account/activity-view-return";

vi.mock("next/image", () => ({ default: () => <span /> }));
beforeEach(() => {
  window.history.replaceState({ framework: "preserved" }, "", "/account/entries?filter=completion");
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); window.history.replaceState({}, "", "/"); });
const props = () => ({ ownerId: "me", items: storedActivityFixture().activity, filter: "completion" as const, metricsBySlug: {} });

test("opening a later activity ticket bookmarks and restores its gallery position", async () => {
  const page = render(<MyZeroLossGallery {...props()} />);
  const rail = screen.getByRole("region", { name: "Your products" });
  rail.scrollLeft = 650;
  const card = rail.querySelector<HTMLAnchorElement>("a[data-activity-return-key]")!;
  fireEvent.click(card);
  expect(window.history.state).toMatchObject({ framework: "preserved", [activityViewReturnKey]: {
    ownerId: "me", filter: "completion", key: card.dataset.activityReturnKey, left: 650,
  } });
  page.unmount();
  render(<MyZeroLossGallery {...props()} />);
  await waitFor(() => expect(screen.getByRole("region", { name: "Your products" }).scrollLeft).toBe(650));
  expect(document.activeElement).toBe(screen.getByRole("region", { name: "Your products" }).querySelector("a[data-activity-return-key]"));
});

test.each(["other account", "different filter", "different URL", "removed record"])("does not restore an activity position for %s", async reason => {
  const p = props();
  window.history.replaceState({ [activityViewReturnKey]: {
    ownerId: reason === "other account" ? "another" : "me", href: reason === "different URL" ? "https://other.test/" : window.location.href,
    filter: reason === "different filter" ? "all" : "completion", key: reason === "removed record" ? "removed" : "active:playstation-5-slim",
    left: 650, scrollY: 0, cardTop: 0, width: 1440,
  } }, "");
  render(<MyZeroLossGallery {...p} />);
  expect(screen.getByRole("region", { name: "Your products" }).scrollLeft).toBe(0);
  expect(window.scrollTo).not.toHaveBeenCalled();
});

test("opening a new tab does not replace the current activity return bookmark", () => {
  render(<MyZeroLossGallery {...props()} />);
  fireEvent.click(screen.getByRole("region", { name: "Your products" }).querySelector("a")!, { ctrlKey: true });
  expect(window.history.state).toEqual({ framework: "preserved" });
});

test("following a shared activity ticket moves the gallery without opening or broadcasting it", () => {
  render(<PersonalDemoSession active><MyZeroLossGallery {...props()} /></PersonalDemoSession>);
  const rail = screen.getByRole("region", { name: "Your products" });
  const card = rail.querySelector<HTMLElement>("[data-activity-return-key]")!;
  const detail = "activity:" + card.dataset.activityReturnKey;
  const presented = vi.fn();
  window.addEventListener("zl-demo-page-detail-edited", presented);
  try {
    vi.spyOn(card, "getBoundingClientRect").mockReturnValue(new DOMRect(240, 150, 180, 95));
    window.dispatchEvent(new CustomEvent("zl-demo-follow-page-detail", { detail }));
    expect(rail.scrollLeft).toBe(240);
    expect(rail.dataset.demoPageDetail).toBe(detail);
    window.dispatchEvent(new CustomEvent("zl-demo-follow-page-detail", { detail: "activity:missing" }));
    expect(rail.scrollLeft).toBe(240);
    expect(presented).not.toHaveBeenCalled();
    expect(location.pathname).toBe("/account/entries");
  } finally {
    window.removeEventListener("zl-demo-page-detail-edited", presented);
  }
});
