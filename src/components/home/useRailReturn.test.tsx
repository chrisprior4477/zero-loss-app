import { useRef } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useRailReturn } from "./useRailReturn";

function Rail({ id = "marketplace", width = 300 }: { id?: string; width?: number }) {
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
    return id === "popular-rewards" ? link : <article key={index}>{link}</article>;
  })}</div>;
}

beforeEach(() => { window.history.replaceState({ __NA: true, tree: "next-router-state" }, "", "/"); vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

test("an explicit retailer return opens that retailer without a history bookmark", () => {
  window.history.replaceState(null, "", "/?reward-brand=brand-5#popular-rewards");
  render(<Rail id="popular-rewards" />);
  expect(screen.getByTestId("popular-rewards").scrollLeft).toBe(1496);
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
