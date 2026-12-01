import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { AccountSettingsLandingScroll } from "./AccountSettingsLandingScroll";
import { ACCOUNT_DETAIL_REVEALED } from "@/lib/account/landing-position";

afterEach(() => {
  cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals();
  document.querySelectorAll("[data-settings-scroll-fixture]").forEach(element => element.remove());
  Reflect.deleteProperty(document, "fonts");
  window.history.replaceState({}, "", "/");
});

function setup({ mobile = true, path = "/account/security", hash = "" } = {}) {
  window.history.replaceState({}, "", `${path}${hash}`);
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: mobile })));
  let scrollY = 0; let headerHeight = 80;
  vi.spyOn(window, "scrollY", "get").mockImplementation(() => scrollY);
  const scrollTo = vi.fn(({ top }: ScrollToOptions) => { scrollY = Number(top); });
  vi.stubGlobal("scrollTo", scrollTo);
  const frames = new Map<number, FrameRequestCallback>(); let nextId = 0;
  vi.spyOn(window, "requestAnimationFrame").mockImplementation(callback => { frames.set(++nextId, callback); return nextId; });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(id => { frames.delete(id); });
  const flush = () => act(() => {
    while (frames.size) { const [id, callback] = frames.entries().next().value!; frames.delete(id); callback(0); }
  });
  let resized = () => {};
  vi.stubGlobal("ResizeObserver", class { constructor(callback: () => void) { resized = callback; } observe() {} disconnect() {} });
  const siteHeader = document.createElement("header"); siteHeader.className = "sticky";
  siteHeader.dataset.settingsScrollFixture = "";
  siteHeader.getBoundingClientRect = () => new DOMRect(0, 0, 390, headerHeight);
  const container = document.createElement("main"); container.dataset.settingsScrollFixture = "";
  for (const [id, top] of [["account-settings-intro", 400], ["account-settings-sections", 600], ["profile-intro", 800], ["security-controls", 1000]] as const) {
    const element = document.createElement("div"); element.id = id;
    element.getBoundingClientRect = () => new DOMRect(0, top - scrollY, 390, 150);
    container.append(element);
  }
  document.body.append(siteHeader, container);
  return { scrollTo, flush, container, setHeaderHeight: (height: number) => { headerHeight = height; act(() => resized()); } };
}

test("Account & Security opens at its heading below the actual mobile header", () => {
  const { scrollTo, flush, container } = setup();
  render(<AccountSettingsLandingScroll target="account-settings-intro" />); flush();
  expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 308, behavior: "instant" });
  expect(container.style.getPropertyValue("--settings-header-bottom")).toBe("80px");
});

test("a funded entry return can land on its review instead of the older quantity heading", () => {
  const { scrollTo, flush } = setup({ hash: "#profile-intro" });
  render(<AccountSettingsLandingScroll target="account-settings-intro" initialTarget="security-controls" allScreens />); flush();
  expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 908, behavior: "instant" });
});

test("a compact review is centered beneath the sticky header", () => {
  vi.stubGlobal("innerHeight", 844);
  const { scrollTo, flush, container } = setup();
  container.querySelector<HTMLElement>("#security-controls")!.dataset.landingAlign = "center";
  render(<AccountSettingsLandingScroll target="security-controls" allScreens />); flush();
  // A 150px review sits at 387px: equal free space above and below it after the 80px header.
  expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 613, behavior: "instant" });
});

test("a review taller than the available screen starts below the header instead of being clipped", () => {
  vi.stubGlobal("innerHeight", 844);
  const { scrollTo, flush, container } = setup();
  const review = container.querySelector<HTMLElement>("#security-controls")!;
  review.dataset.landingAlign = "center";
  review.getBoundingClientRect = () => new DOMRect(0, 1000, 390, 900);
  render(<AccountSettingsLandingScroll target="security-controls" allScreens />); flush();
  expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 908, behavior: "instant" });
});

test.each(["/account/profile", "/account/payment-methods", "/account/crew/display"])("direct %s links retain the four section buttons", path => {
  const { scrollTo, flush } = setup({ path });
  render(<AccountSettingsLandingScroll target="account-settings-sections" />); flush();
  expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 508, behavior: "instant" });
});

test.each([["#account-settings-sections", 508], ["#profile-intro", 508], ["#security-controls", 908]])("respects section and deeper links: %s", (hash, top) => {
  const { scrollTo, flush } = setup({ hash });
  render(<AccountSettingsLandingScroll target="account-settings-intro" />); flush();
  expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top, behavior: "instant" });
});

test.each(["", "#security-controls"])("normal phone arrivals land on the filters from a plain or aliased link (%s)", hash => {
  const { scrollTo, flush } = setup({ hash, path: "/account/orders" });
  render(<AccountSettingsLandingScroll target="account-settings-sections" landingAlias="security-controls" />);
  flush();
  expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 508, behavior: "instant" });
});

test("a repeated offer section opens the visible rail and preserves the browser history entry", () => {
  const rail = "purchase-option-rail";
  const { container, flush, scrollTo } = setup({ path: "/account/purchase-options/test-prize", hash: ("#" + rail).repeat(4) });
  container.querySelector<HTMLElement>("#security-controls")!.id = rail;
  history.replaceState({ previous: "transaction" }, "");
  const length = history.length;
  render(<AccountSettingsLandingScroll target={rail} restrictToTargetHash allScreens />);
  flush();
  expect(location.hash).toBe("#" + rail);
  expect(history.state).toEqual({ previous: "transaction" });
  expect(history.length).toBe(length);
  expect(scrollTo).toHaveBeenCalledWith({ top: 908, behavior: "instant" });
});

test("the phone landing override leaves tablet and desktop scrolling to the browser", () => {
  const { scrollTo, flush } = setup({ mobile: false, hash: "#security-controls" });
  render(<AccountSettingsLandingScroll target="account-settings-sections" landingAlias="security-controls" />);
  flush();
  expect(scrollTo).not.toHaveBeenCalled();
});

test("a same-page click reveals a deeper control and repeated clicks still work", () => {
  const { scrollTo, flush } = setup();
  render(<AccountSettingsLandingScroll target="account-settings-intro" />); flush();
  const anchor = document.createElement("a"); anchor.href = "#security-controls";
  anchor.addEventListener("click", event => event.preventDefault());
  document.querySelector("main")!.append(anchor);
  fireEvent.pointerDown(anchor); fireEvent.click(anchor); flush();
  expect(scrollTo).toHaveBeenLastCalledWith({ top: 908, behavior: "instant" });
  scrollTo({ top: 100 }); scrollTo.mockClear();
  fireEvent.pointerDown(anchor); fireEvent.click(anchor); flush();
  expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 908, behavior: "instant" });
});

test("header settling corrects the landing until the user starts scrolling", () => {
  const { scrollTo, flush, setHeaderHeight } = setup();
  render(<AccountSettingsLandingScroll target="account-settings-intro" />); flush();
  setHeaderHeight(64); flush();
  expect(scrollTo).toHaveBeenLastCalledWith({ top: 324, behavior: "instant" });
  fireEvent.touchStart(window); setHeaderHeight(72); flush();
  expect(scrollTo).toHaveBeenCalledTimes(2);
});

test("a shared transaction takes over pending wallet scrolls until the next explicit landing", () => {
  const { scrollTo, flush, setHeaderHeight } = setup({ path: "/account/wallet", hash: "#security-controls" });
  render(<AccountSettingsLandingScroll target="security-controls" restrictToTargetHash settleAfterNavigation allScreens />);
  fireEvent(window, new Event(ACCOUNT_DETAIL_REVEALED));
  setHeaderHeight(60); flush();
  expect(scrollTo).not.toHaveBeenCalled();
  fireEvent(window, new HashChangeEvent("hashchange")); flush();
  expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 928, behavior: "instant" });
});

test("a scoped amount landing corrects the old anchor and lets a different card section take over", () => {
  const { scrollTo, flush, setHeaderHeight } = setup({ hash: "#profile-intro", path: "/account/wallet" });
  render(<AccountSettingsLandingScroll target="security-controls" landingAlias="profile-intro" restrictToTargetHash settleAfterNavigation />);
  flush();
  expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 908, behavior: "instant" });
  window.history.replaceState(null, "", "#account-settings-sections");
  fireEvent(window, new HashChangeEvent("hashchange"));
  setHeaderHeight(72);
  flush();
  expect(scrollTo).toHaveBeenCalledTimes(1);
});

test("a replaced streaming header is measured for the next section shortcut", async () => {
  const { scrollTo, flush, container } = setup();
  render(<AccountSettingsLandingScroll target="account-settings-intro" />); flush();
  const previous = document.querySelector<HTMLElement>("header.sticky")!;
  previous.getBoundingClientRect = () => new DOMRect();
  const replacement = previous.cloneNode() as HTMLElement;
  replacement.getBoundingClientRect = () => new DOMRect(0, 0, 390, 104);
  await act(async () => previous.replaceWith(replacement)); flush();
  const anchor = document.createElement("a"); anchor.href = "#security-controls";
  anchor.addEventListener("click", event => event.preventDefault()); container.append(anchor);
  scrollTo.mockClear(); fireEvent.pointerDown(anchor); fireEvent.click(anchor); flush();
  expect(scrollTo).toHaveBeenLastCalledWith({ top: 884, behavior: "instant" });
  expect(container.style.getPropertyValue("--settings-header-bottom")).toBe("104px");
});

test("header replacement never pulls back someone who has started reading", async () => {
  const { scrollTo, flush } = setup();
  render(<AccountSettingsLandingScroll target="account-settings-intro" />); flush();
  fireEvent.touchStart(window); scrollTo({ top: 900 }); scrollTo.mockClear();
  const previous = document.querySelector<HTMLElement>("header.sticky")!;
  const replacement = previous.cloneNode() as HTMLElement;
  replacement.getBoundingClientRect = () => new DOMRect(0, 0, 390, 104);
  await act(async () => previous.replaceWith(replacement)); flush();
  expect(scrollTo).not.toHaveBeenCalled();
});

test("reopening the current account page from any plain link returns to its heading", () => {
  const { scrollTo, flush } = setup({ hash: "#security-controls" });
  render(<AccountSettingsLandingScroll target="account-settings-intro" />); flush();
  const anchor = document.createElement("a"); anchor.href = "/account/security";
  anchor.addEventListener("click", event => event.preventDefault());
  document.querySelector("main")!.append(anchor);
  scrollTo.mockClear(); fireEvent.pointerDown(anchor); fireEvent.click(anchor); flush();
  expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 308, behavior: "instant" });
});

test("rerenders and viewport changes do not interrupt reading, but another settings page lands again", () => {
  const { scrollTo, flush } = setup();
  const view = render(<AccountSettingsLandingScroll target="account-settings-sections" visitKey="profile" />); flush();
  scrollTo({ top: 900 }); scrollTo.mockClear();
  view.rerender(<AccountSettingsLandingScroll target="account-settings-sections" visitKey="profile" />);
  fireEvent(window, new Event("resize")); flush(); expect(scrollTo).not.toHaveBeenCalled();
  view.rerender(<AccountSettingsLandingScroll target="account-settings-sections" visitKey="payment" />); flush();
  expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 508, behavior: "instant" });
});

test("desktop retains normal page positioning", () => {
  const { scrollTo, flush } = setup({ mobile: false });
  render(<AccountSettingsLandingScroll target="account-settings-intro" />); flush();
  expect(scrollTo).not.toHaveBeenCalled();
});

test("purchase landing corrects late browser restoration without pulling back a user scroll", () => {
  const { scrollTo, flush } = setup();
  render(<AccountSettingsLandingScroll target="account-settings-intro" settleAfterNavigation />); flush();
  scrollTo({ top: 0 }); scrollTo.mockClear();
  fireEvent.scroll(window); flush();
  expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 308, behavior: "instant" });
  fireEvent.touchStart(window);
  scrollTo({ top: 900 }); scrollTo.mockClear();
  fireEvent.scroll(window); flush();
  expect(scrollTo).not.toHaveBeenCalled();
});

test("settling timers also leave the user's choice and position alone", () => {
  vi.useFakeTimers();
  try {
    const { scrollTo, flush } = setup();
    const view = render(<AccountSettingsLandingScroll target="account-settings-intro" settleAfterNavigation />); flush();
    scrollTo({ top: 0 }); scrollTo.mockClear();
    act(() => vi.advanceTimersByTime(150)); flush();
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 308, behavior: "instant" });
    fireEvent.pointerDown(window); scrollTo.mockClear();
    act(() => vi.advanceTimersByTime(1000)); flush();
    expect(scrollTo).not.toHaveBeenCalled();
    view.unmount();
  } finally { vi.useRealTimers(); }
});

test.each(["ready", "unmount", "touch"])("waits for fonts without stealing a later interaction: %s", async outcome => {
  const { scrollTo, flush, container } = setup(); let ready!: () => void;
  Object.defineProperty(document, "fonts", { configurable: true, value: { ready: new Promise<void>(resolve => { ready = resolve; }) } });
  const view = render(<AccountSettingsLandingScroll target="account-settings-intro" />); flush();
  expect(scrollTo).not.toHaveBeenCalled();
  if (outcome === "unmount") view.unmount();
  if (outcome === "touch") fireEvent.touchStart(window);
  await act(async () => ready()); flush();
  expect(scrollTo).toHaveBeenCalledTimes(outcome === "ready" ? 1 : 0);
  if (outcome === "unmount") expect(container.style.getPropertyValue("--settings-header-bottom")).toBe("");
});
