import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { requestBrowseResultsFocus, SearchResultsAutoScroll } from "./SearchResultsAutoScroll";

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

beforeEach(() => {
  window.history.replaceState(null, "", "/browse");
  vi.useFakeTimers();
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => setTimeout(callback, 0));
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })));
});

test("choosing a category transfers focus to the loaded results once", () => {
  const destination = "/browse?category=electronics#search-results";
  requestBrowseResultsFocus(destination);
  window.history.replaceState(null, "", destination);
  const view = render(<><div id="search-results"><h2 id="browse-results-heading" tabIndex={-1}>Electronics prize results</h2></div><SearchResultsAutoScroll searchKey="" mobileBrowseKey={destination} /></>);
  expect(document.activeElement?.id).toBe("browse-results-heading");
  view.unmount();
  render(<><div id="search-results"><h2 id="browse-results-heading" tabIndex={-1}>Electronics prize results</h2></div><SearchResultsAutoScroll searchKey="" mobileBrowseKey={destination} /></>);
  expect(document.activeElement).toBe(document.body);
});

test("browser history returns focus to Clear filters", () => {
  const url = "/browse?category=electronics&q=Sony&maxValue=2500#browse-clear-filters";
  window.history.replaceState(null, "", url);
  render(<><div id="search-results"><a id="browse-clear-filters" href="/browse?category=electronics&q=Sony#search-results">Clear filters</a></div>
    <SearchResultsAutoScroll searchKey={url} /></>);
  expect(document.activeElement?.id).toBe("browse-clear-filters");
});

test.each(["price", "categories", "any-value"])("browser history returns focus to the %s recovery link", (kind) => {
  const id = "browse-recovery-" + kind;
  const url = "/browse?category=groceries&q=sony+headphones&maxValue=75#" + id;
  window.history.replaceState(null, "", url);
  render(<><div id="search-results"><a id={id} href="/browse?q=sony+headphones#search-results">Recover search</a></div>
    <SearchResultsAutoScroll searchKey={url} /></>);
  expect(document.activeElement?.id).toBe(id);
  expect(window.location.search).toBe("?category=groceries&q=sony+headphones&maxValue=75");
});

test.each([
  [true, "#prize-mac-lipstick"], [false, "#prize-mac-lipstick"],
  [true, "#search-results#prize-mac-lipstick"], [false, "#prize-mac-lipstick#search-results"],
])("a returned prize takes priority on mobile=%s with %s", (mobile, hash) => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: mobile })));
  window.history.replaceState({ frameworkState: "keep" }, "", `/browse?category=beauty&q=mac&batch=2${hash}`);
  render(<><article id="prize-mac-lipstick" /><div id="search-results" /><SearchResultsAutoScroll searchKey="" mobileBrowseKey="/browse?category=beauty" /></>);
  const prize = vi.fn(), search = vi.fn();
  document.getElementById("prize-mac-lipstick")!.scrollIntoView = prize;
  document.getElementById("search-results")!.scrollIntoView = search;
  act(() => vi.runAllTimers());
  expect(window.location.hash).toBe("#prize-mac-lipstick");
  expect(window.location.search).toBe("?category=beauty&q=mac&batch=2");
  expect(window.history.state).toEqual({ frameworkState: "keep" });
  expect(prize).toHaveBeenCalledTimes(2);
  expect(search).not.toHaveBeenCalled();
});

test("Browse targets retailer categories rather than products and settles after the menu closes", () => {
  window.history.replaceState(null, "", "/browse#retailer-categories-heading");
  render(<><h2 id="retailer-categories-heading" /><div id="search-results" /><SearchResultsAutoScroll searchKey="" /></>);
  const categories = vi.fn(), products = vi.fn();
  document.getElementById("retailer-categories-heading")!.scrollIntoView = categories;
  document.getElementById("search-results")!.scrollIntoView = products;
  act(() => vi.runAllTimers());
  expect(categories).toHaveBeenCalledTimes(2);
  expect(categories).toHaveBeenCalledWith({ block: "start", behavior: "instant" });
  expect(products).not.toHaveBeenCalled();
});

test("a category hash navigation works on the existing browse page and stops for user scrolling", () => {
  render(<><h2 id="retailer-categories-heading" /><SearchResultsAutoScroll searchKey="" /></>);
  const scroll = vi.fn(); document.getElementById("retailer-categories-heading")!.scrollIntoView = scroll;
  act(() => vi.runAllTimers()); expect(scroll).not.toHaveBeenCalled();
  window.history.replaceState(null, "", "/browse#retailer-categories-heading");
  fireEvent(window, new HashChangeEvent("hashchange"));
  act(() => vi.runAllTimers()); expect(scroll).toHaveBeenCalledTimes(3);
  fireEvent(window, new HashChangeEvent("hashchange"));
  fireEvent.touchStart(window); act(() => vi.runAllTimers());
  expect(scroll).toHaveBeenCalledTimes(4);
});

test.each([
  ["/browse?batch=2#prize-new", "prize-new"],
  ["/browse?category=gift-cards#browse-search-input", "browse-search-input"],
  ["/browse?sort=ending-soon#search-results#ending-soon-search-input", "ending-soon-search-input"],
])("browse lands keyboard focus at the selected destination %s", (url, focusId) => {
  window.history.replaceState(null, "", url);
  render(<><article tabIndex={-1} id="prize-new" /><h2 id="browse-search-again">Search again</h2>
    <input id="browse-search-input" /><h2 id="ending-soon-search-again">Search Ending Soon</h2>
    <input id="ending-soon-search-input" /><SearchResultsAutoScroll searchKey={url} /></>);
  act(() => vi.runAllTimers());
  expect(document.activeElement?.id).toBe(focusId);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });
test("search lands at items, settles header height, and runs again for a new query", () => {
  const view = render(<><div id="search-results" /><SearchResultsAutoScroll searchKey="TV" /></>);
  const scroll = vi.fn(); document.getElementById("search-results")!.scrollIntoView = scroll;
  act(() => vi.runAllTimers());
  expect(scroll).toHaveBeenCalledWith({ block: "start", behavior: "instant" });
  expect(scroll).toHaveBeenCalledTimes(2);
  view.rerender(<><div id="search-results" /><SearchResultsAutoScroll searchKey="coffee" /></>);
  act(() => vi.runAllTimers()); expect(scroll).toHaveBeenCalledTimes(5);
});
test("ordinary browse does not jump and user interaction cancels pending scroll", () => {
  const view = render(<><div id="search-results" /><SearchResultsAutoScroll searchKey="" /></>);
  const scroll = vi.fn(); document.getElementById("search-results")!.scrollIntoView = scroll;
  act(() => vi.runAllTimers()); expect(scroll).not.toHaveBeenCalled();
  view.rerender(<><div id="search-results" /><SearchResultsAutoScroll searchKey="TV" /></>);
  fireEvent.wheel(window); act(() => vi.runAllTimers()); expect(scroll).toHaveBeenCalledOnce();
});

test("mobile browse, category and retailer routes land on offers and rerun for each selection", () => {
  const view = render(<><div id="search-results" /><SearchResultsAutoScroll searchKey="" mobileBrowseKey="/browse" /></>);
  const scroll = vi.fn(); document.getElementById("search-results")!.scrollIntoView = scroll;
  act(() => vi.runAllTimers()); expect(scroll).toHaveBeenCalledTimes(2);
  for (const route of ["/browse?partnerCategory=automotive", "/browse?partnerCategory=automotive&retailer=Jiffy+Lube", "/browse?partnerCategory=babies-and-kids&retailer=Babylist"]) {
    view.rerender(<><div id="search-results" /><SearchResultsAutoScroll searchKey="" mobileBrowseKey={route} /></>);
    act(() => vi.runAllTimers());
  }
  expect(scroll).toHaveBeenCalledTimes(11);
});

test("mobile browse still respects the explicit category directory destination", () => {
  window.history.replaceState(null, "", "/browse#retailer-categories-heading");
  render(<><h2 id="retailer-categories-heading" /><div id="search-results" /><SearchResultsAutoScroll searchKey="" mobileBrowseKey="/browse" /></>);
  const categories = vi.fn(), products = vi.fn();
  document.getElementById("retailer-categories-heading")!.scrollIntoView = categories;
  document.getElementById("search-results")!.scrollIntoView = products;
  act(() => vi.runAllTimers());
  expect(categories).toHaveBeenCalledTimes(2);
  expect(products).not.toHaveBeenCalled();
});

test("desktop category and retailer browsing retains its existing scroll position", () => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })));
  render(<><div id="search-results" /><SearchResultsAutoScroll searchKey="" mobileBrowseKey="/browse?partnerCategory=automotive&retailer=Jiffy+Lube" /></>);
  const scroll = vi.fn(); document.getElementById("search-results")!.scrollIntoView = scroll;
  act(() => vi.runAllTimers()); expect(scroll).not.toHaveBeenCalled();
});

test("an unavailable prize keeps its exact shopping link on the results history entry", () => {
  const requested = "/browse?q=Dunkin#prize-dunkin-25-gift-card";
  window.history.replaceState({ frameworkState: "keep", __NA: true }, "", requested);
  const writes = vi.spyOn(window.history, "replaceState");
  render(<><h2 id="browse-results-heading" /><div id="search-results" /><SearchResultsAutoScroll searchKey="Dunkin" /></>);
  document.getElementById("search-results")!.scrollIntoView = vi.fn();
  act(() => vi.runAllTimers());
  expect(location.search + location.hash).toBe("?q=Dunkin#search-results");
  expect(history.state).toMatchObject({ frameworkState: "keep", missingPrizeHref: requested });
  expect(document.getElementById("search-results")?.dataset.missingPrizeHref).toBe(requested);
  expect(writes).toHaveBeenLastCalledWith({ frameworkState: "keep", missingPrizeHref: requested }, "", "/browse?q=Dunkin#search-results");
  writes.mockRestore();
});

test("a shopper who leaves the closed prize results before hydration keeps their next destination", () => {
  window.history.replaceState(null, "", "/browse?q=Dunkin#prize-closed");
  render(<><div id="search-results" /><SearchResultsAutoScroll searchKey="Dunkin" /></>);
  window.history.replaceState({ next: true }, "", "/browse?q=Sony#prize-speaker");
  act(() => vi.runAllTimers());
  expect(location.search + location.hash).toBe("?q=Sony#prize-speaker");
  expect(history.state).toEqual({ next: true });
});

test("desktop category return normalizes a repeated results anchor and lands on the results", () => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })));
  window.history.replaceState({ frameworkState: "keep" }, "", "/browse?category=electronics#search-results#search-results");
  render(<><div id="search-results" /><SearchResultsAutoScroll searchKey="" mobileBrowseKey="/browse?category=electronics" /></>);
  const scroll = vi.fn(); document.getElementById("search-results")!.scrollIntoView = scroll;
  act(() => vi.runAllTimers());
  expect(window.location.hash).toBe("#search-results");
  expect(window.history.state).toEqual({ frameworkState: "keep" });
  expect(scroll).toHaveBeenCalledTimes(2);
});

test("touch interaction cancels the pending mobile browse scroll", () => {
  render(<><div id="search-results" /><SearchResultsAutoScroll searchKey="" mobileBrowseKey="/browse" /></>);
  const scroll = vi.fn(); document.getElementById("search-results")!.scrollIntoView = scroll;
  fireEvent.touchStart(window);
  act(() => vi.runAllTimers()); expect(scroll).not.toHaveBeenCalled();
});

test("the grocery inspiration shortcut lands on the remaining offers instead of jumping back to search", () => {
  window.history.replaceState(null, "", "/browse?category=groceries#more-groceries");
  render(<><div id="more-groceries" /><div id="search-results" /><SearchResultsAutoScroll searchKey="" mobileBrowseKey="/browse?category=groceries" /></>);
  const groceries = vi.fn(), search = vi.fn();
  document.getElementById("more-groceries")!.scrollIntoView = groceries;
  document.getElementById("search-results")!.scrollIntoView = search;
  act(() => vi.runAllTimers());
  expect(groceries).toHaveBeenCalledTimes(2);
  expect(search).not.toHaveBeenCalled();
});

test.each(["", "#search-results", "#search-results#search-results"])("Groceries lands at its inspiration panel for a %s destination", hash => {
  window.history.replaceState(null, "", `/browse?category=groceries${hash}`);
  render(<><div id="grocery-inspiration" /><div id="search-results" /><SearchResultsAutoScroll searchKey="" mobileBrowseKey="/browse?category=groceries" groceryKey="/browse?category=groceries" /></>);
  const inspiration = vi.fn(), search = vi.fn();
  document.getElementById("grocery-inspiration")!.scrollIntoView = inspiration;
  document.getElementById("search-results")!.scrollIntoView = search;
  act(() => vi.runAllTimers());
  expect(inspiration).toHaveBeenCalledTimes(2);
  expect(search).not.toHaveBeenCalled();
});

test("desktop grocery landing also starts below the header at inspiration", () => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })));
  render(<><div id="grocery-inspiration" /><SearchResultsAutoScroll searchKey="" mobileBrowseKey="/browse?category=groceries" groceryKey="/browse?category=groceries" /></>);
  const scroll = vi.fn(); document.getElementById("grocery-inspiration")!.scrollIntoView = scroll;
  act(() => vi.runAllTimers()); expect(scroll).toHaveBeenCalledTimes(2);
});
