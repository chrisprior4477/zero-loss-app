import { useRef } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useRailReturn } from "./useRailReturn";

function Rail({ id = "marketplace", width = 300, stacked = false }: { id?: string; width?: number; stacked?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useRailReturn(ref, id);
  return <div data-testid={id} ref={element => {
    ref.current = element;
    if (!element) return;
    Object.defineProperties(element, { clientWidth: { configurable: true, value: 500 }, scrollWidth: { configurable: true, value: width * 8 } });
    element.getBoundingClientRect = () => new DOMRect(0, 0, 500, 200);
    Array.from(element.children).forEach((child, index) => { child.getBoundingClientRect = () => new DOMRect(index * width - element.scrollLeft, 0, width, 200); });
  }}>{Array.from({ length: 8 }, (_, index) => {
    const link = <a key={index} href={id === "popular-rewards" ? `/rewards/brand-${index}` : `/items/product-${index}`} onClick={event => event.preventDefault()}>Product {index}</a>;
    const lower = "lower-" + index;
    if (id === "popular-rewards") return link;
    if (!stacked) return <article key={index}>{link}</article>;
    return <div key={index}><article>{link}</article><article>
      <a href={`/items/${lower}?from=${encodeURIComponent("/?marketplace-prize=" + lower + "#marketplace-mosaic-title")}`} onClick={event => event.preventDefault()}>Lower prize {index}</a>
    </article></div>;
  })}</div>;
}

beforeEach(() => { window.history.replaceState({ __NA: true, tree: "next-router-state" }, "", "/"); vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

test("an explicit retailer return opens that retailer without a history bookmark", () => {
  window.history.replaceState(null, "", "/?reward-brand=brand-5#popular-rewards");
  render(<Rail id="popular-rewards" />);
  expect(screen.getByTestId("popular-rewards").scrollLeft).toBe(1496);
});

test("a small trailing slice of the previous card does not become the shared selection", () => {
  render(<Rail id="dollar-choice" />);
  const track = screen.getByTestId("dollar-choice");
  fireEvent.wheel(track);
  track.scrollLeft = 1194;
  fireEvent.scroll(track);
  act(() => vi.advanceTimersByTime(200));
  expect(track.dataset.demoChosenDetail).toBe("rail:dollar-choice:product-4");
  expect(window.history.state.zeroLossShoppingRows.rows["dollar-choice"].left).toBe(1194);
});

test("tabbing between visible brands shares the focused brand even without a scroll", () => {
  render(<Rail id="popular-rewards" />);
  const track = screen.getByTestId("popular-rewards");
  const next = screen.getByRole("link", { name: "Product 1" });
  fireEvent.keyDown(document.body, { key: "Tab" });
  act(() => next.focus());
  fireEvent.keyUp(next, { key: "Tab" });
  fireEvent.scroll(track);
  act(() => vi.advanceTimersByTime(200));
  expect(track.dataset.demoChosenDetail).toBe("rail:popular-rewards:brand-1");
});

test("refreshing after moving past the original retailer focuses the brand in view", () => {
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([new DOMRect(0, 0, 100, 50)] as unknown as DOMRectList);
  const url = "/?reward-brand=brand-1#popular-rewards";
  window.history.replaceState({ zeroLossShoppingRows: { path: url.split("#")[0], rows: {
    "popular-rewards": { left: 1194, anchor: "/rewards/brand-3", inset: -294 },
  } } }, "", url);
  render(<Rail id="popular-rewards" />);
  expect(screen.getByTestId("popular-rewards").scrollLeft).toBe(1194);
  expect(document.activeElement).toBe(screen.getByRole("link", { name: "Product 4" }));
});

test("a shared retailer selection moves existing rail focus without publishing a selection back", () => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  render(<Rail id="popular-rewards" />);
  act(() => screen.getByRole("link", { name: "Product 0" }).focus());
  const edited = vi.fn();
  window.addEventListener("zl-demo-page-detail-edited", edited);
  try {
    fireEvent(window, new CustomEvent("zl-demo-follow-page-detail", { detail: "rail:popular-rewards:brand-4" }));
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "Product 4" }));
    expect(edited).not.toHaveBeenCalled();
    act(() => (document.activeElement as HTMLElement).blur());
    fireEvent(window, new CustomEvent("zl-demo-follow-page-detail", { detail: "rail:popular-rewards:brand-5" }));
    expect(document.activeElement).toBe(document.body);
  } finally {
    window.removeEventListener("zl-demo-page-detail-edited", edited);
  }
});

test("a deliberate prize-row scroll follows the same product on a narrower display without sending it back", () => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const host = render(<Rail id="dollar-choice" />);
  const track = screen.getByTestId("dollar-choice");
  fireEvent.pointerDown(track);
  track.scrollLeft = 930;
  fireEvent.scroll(track);
  act(() => vi.advanceTimersByTime(200));
  expect(track.dataset.demoChosenDetail).toBe("rail:dollar-choice:product-3");
  host.unmount();
  window.history.replaceState(null, "", "/");
  render(<Rail id="dollar-choice" width={160} />);
  const friend = screen.getByTestId("dollar-choice");
  const edited = vi.fn();
  window.addEventListener("zl-demo-page-detail-edited", edited);
  try {
    fireEvent(window, new CustomEvent("zl-demo-follow-page-detail", { detail: "rail:dollar-choice:product-3" }));
    expect(friend.scrollLeft).toBe(480);
    fireEvent.scroll(friend);
    act(() => vi.advanceTimersByTime(200));
    expect(edited).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener("zl-demo-page-detail-edited", edited);
  }
});

test("product navigation and remount restore the row while preserving Next history state", () => {
  const view = render(<Rail />);
  const track = screen.getByTestId("marketplace");
  track.scrollLeft = 950;
  fireEvent.click(screen.getByRole("link", { name: "Product 4" }));
  expect(window.history.state.tree).toBe("next-router-state");
  view.unmount();
  render(<Rail />);
  expect(screen.getByTestId("marketplace").scrollLeft).toBe(950);
  act(() => vi.advanceTimersByTime(1000));
  expect(screen.getByTestId("marketplace").scrollLeft).toBe(950);
});

test("returning at a smaller card width retains the same visible product", () => {
  const view = render(<Rail />);
  screen.getByTestId("marketplace").scrollLeft = 950;
  fireEvent.click(screen.getByRole("link", { name: "Product 4" }));
  view.unmount();
  render(<Rail width={190} />);
  expect(screen.getByTestId("marketplace").scrollLeft).toBe(620);
});

test("Ending Soon restores focus to the activated prize and keeps the row position", () => {
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([new DOMRect(0, 0, 100, 50)] as unknown as DOMRectList);
  const view = render(<Rail id="ending-soon" />);
  screen.getByTestId("ending-soon").scrollLeft = 950;
  fireEvent.click(screen.getByRole("link", { name: "Product 4" }));
  view.unmount();
  render(<Rail id="ending-soon" />);
  expect(screen.getByTestId("ending-soon").scrollLeft).toBe(950);
  expect(document.activeElement).toBe(screen.getByRole("link", { name: "Product 4" }));
});

test("the marketplace return link and browser Back both restore the chosen prize in a stacked column", () => {
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([new DOMRect(0, 0, 100, 50)] as unknown as DOMRectList);
  window.history.replaceState(null, "", "/?marketplace-prize=lower-3#marketplace-mosaic-title");
  const first = render(<Rail stacked />);
  expect(document.activeElement).toBe(screen.getByRole("link", { name: "Lower prize 3" }));
  first.unmount();
  window.history.replaceState(null, "", "/");
  const home = render(<Rail stacked />);
  screen.getByTestId("marketplace").scrollLeft = 900;
  fireEvent.click(screen.getByRole("link", { name: "Lower prize 3" }));
  home.unmount();
  render(<Rail stacked />);
  expect(document.activeElement).toBe(screen.getByRole("link", { name: "Lower prize 3" }));
});

test("a repeated marketplace fragment on arrival still lands on the correct lower prize", () => {
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([new DOMRect(0, 0, 100, 50)] as unknown as DOMRectList);
  const path = "/?marketplace-prize=lower-3";
  window.history.replaceState({ __NA: true }, "", path + "#marketplace-mosaic-title#marketplace-mosaic-title");
  render(<Rail stacked />);
  expect(window.location.search + window.location.hash).toBe(path.slice(1) + "#marketplace-mosaic-title");
  expect(window.history.state.__NA).toBe(true);
  expect(document.activeElement).toBe(screen.getByRole("link", { name: "Lower prize 3" }));
});

test("a presenter can point to the lower marketplace prize without changing columns", () => {
  render(<Rail stacked />);
  const row = screen.getByTestId("marketplace");
  fireEvent.keyDown(document.body, { key: "Tab" });
  const lower = screen.getByRole("link", { name: "Lower prize 0" });
  act(() => lower.focus());
  fireEvent.keyUp(lower, { key: "Tab" });
  expect(row.dataset.demoChosenDetail).toBe("marketplace:lower-0");
  expect(row.scrollLeft).toBe(0);
});

test("a follower on the upper marketplace prize can continue from the selected lower prize", () => {
  render(<Rail stacked />);
  act(() => screen.getByRole("link", { name: "Product 0" }).focus());
  fireEvent(window, new CustomEvent("zl-demo-follow-page-detail", { detail: "marketplace:lower-0" }));
  expect(document.activeElement).toBe(screen.getByRole("link", { name: "Lower prize 0" }));
  expect(screen.getByTestId("marketplace").dataset.demoChosenDetail).toBe("marketplace:lower-0");
});

test("touch scrolling saves each row independently and stops correcting after the next gesture", () => {
  const view = render(<><Rail /><Rail id="dollar-choice" /></>);
  const first = screen.getByTestId("marketplace"), second = screen.getByTestId("dollar-choice");
  first.scrollLeft = 600; fireEvent.scroll(first);
  second.scrollLeft = 1200; fireEvent.scroll(second);
  act(() => vi.advanceTimersByTime(160));
  view.unmount();
  render(<><Rail /><Rail id="dollar-choice" /></>);
  expect(screen.getByTestId("marketplace").scrollLeft).toBe(600);
  expect(screen.getByTestId("dollar-choice").scrollLeft).toBe(1200);
  fireEvent.pointerDown(screen.getByTestId("marketplace"));
  screen.getByTestId("marketplace").scrollLeft = 750;
  fireEvent.scroll(screen.getByTestId("marketplace"));
  act(() => vi.advanceTimersByTime(1000));
  expect(screen.getByTestId("marketplace").scrollLeft).toBe(750);
});

test("another page's bookmark is ignored and invalid offsets cannot break the row", () => {
  window.history.replaceState({ zeroLossShoppingRows: { path: "/browse", rows: { marketplace: { left: 900, anchor: null, inset: 0 } } } }, "", "/");
  const view = render(<Rail />);
  expect(screen.getByTestId("marketplace").scrollLeft).toBe(0);
  view.unmount();
  window.history.replaceState({ zeroLossShoppingRows: { path: "/", rows: { marketplace: { left: -100, anchor: null, inset: 0 } } } }, "", "/");
  render(<Rail />);
  expect(screen.getByTestId("marketplace").scrollLeft).toBe(0);
});
