import type { AnchorHTMLAttributes } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { AccountNotification } from "@/lib/account/notifications";
import { notificationReturnKey, readNotificationReturn, type NotificationReturn } from "@/lib/account/notification-return";
import { NotificationsCenter } from "./NotificationsCenter";
import { PersonalDemoSession } from "@/components/layout/PersonalDemoSession";

const actions = vi.hoisted(() => ({ push: vi.fn(), mark: vi.fn() }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(location.search), useRouter: () => ({ push: actions.push, refresh: vi.fn() }) }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("next/link", () => ({ default: ({ onClick, ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) =>
  <a {...props} onClick={event => { onClick?.(event); event.preventDefault(); }} /> }));
vi.mock("@/lib/crew/actions", () => ({ respondToCrewRequest: vi.fn() }));
vi.mock("@/lib/account/notification-read-actions", () => ({ markNotificationsRead: actions.mark }));
vi.mock("@/lib/account/notification-preference-actions", () => ({ setInAppAlertPreference: vi.fn() }));

const href = "/account/notifications";
const orders: AccountNotification[] = Array.from({ length: 30 }, (_, i) => ({
  id: `order-${i}`, category: "orders", tone: "order", title: `Order ${i} issued`, body: "Your gift card is ready.",
  meta: `Order ${i}`, action: "View exact order", href: `/account/orders?order=order-${i}#order-order-${i}`,
}));
const entry: AccountNotification = { ...orders[0], id: "entry", category: "activity", tone: "active", title: "My entries", itemSlug: "tv", itemTitle: "TV", entryId: "entry", action: "See entry", href: "/account/entries/entry" };
const data = [...orders, entry, { ...entry, id: "entry-2", entryId: "entry-2", href: "/account/entries/entry-2" }];
function Page({ userId = "owner", notifications = data, unread = false }: { userId?: string; notifications?: AccountNotification[]; unread?: boolean }) {
  return <NotificationsCenter userId={userId} notifications={notifications} initialReadIds={unread ? [] : notifications.map(item => item.id)} activityAvailable walletAvailable crewAvailable readAvailable />;
}
let frames: Map<number, FrameRequestCallback>;
let scrollTo: ReturnType<typeof vi.fn>;
beforeEach(() => {
  window.history.replaceState({ frameworkState: "keep" }, "", href);
  scrollTo = vi.fn(); vi.stubGlobal("scrollTo", scrollTo); vi.stubGlobal("scrollY", 950);
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })));
  actions.mark.mockResolvedValue({ ok: true });
  frames = new Map(); let id = 0;
  vi.spyOn(window, "requestAnimationFrame").mockImplementation(callback => { frames.set(++id, callback); return id; });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(id => { frames.delete(id); });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.clearAllMocks(); window.history.replaceState({}, "", "/"); });
function flush() {
  act(() => {
    while (frames.size) { const [id, callback] = frames.entries().next().value!; frames.delete(id); callback(0); }
  });
}
function depart() {
  const page = render(<Page />); flush();
  fireEvent.click(screen.getByRole("button", { name: /Orders30/ })); flush();
  fireEvent.click(screen.getByRole("button", { name: /See more updates/ }));
  const list = document.getElementById("notification-tickets")!;
  list.scrollTop = 450;
  const link = screen.getAllByRole("link", { name: "View exact order" })[17];
  fireEvent.click(link);
  return { page, saved: window.history.state, link };
}

test.each(["mount", "pageshow", "account link return"])("an observing demo device restores the filter in its address on %s", arrival => {
  const guestURL = href + "?filter=crew#notification-tickets-filters";
  const gift: AccountNotification = { ...entry, category: "crew", id: "shared-gift", title: "A friend shared a gift card", action: "View shared item", href: "/account/favorites?tab=shared" };
  const show = () => render(<PersonalDemoSession active><NotificationsCenter userId="observing-guest" notifications={[gift]}
    initialReadIds={[gift.id]} initialFilter="action" activityAvailable walletAvailable crewAvailable readAvailable /></PersonalDemoSession>);
  if (arrival === "pageshow") {
    window.history.replaceState({}, "", href + "?filter=action");
    show();
  }
  const bookmark = arrival === "account link return" ? { zeroLossAccountHistoryReturn: { source: new URL(guestURL, window.location.href).href } } : {};
  window.history.replaceState(bookmark, "", guestURL);
  if (arrival === "pageshow") act(() => window.dispatchEvent(new Event("pageshow")));
  else show();
  flush();
  expect(screen.getByRole("button", { name: /Your Crew1/ }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("link", { name: "View shared item" })).toBeTruthy();
});

test.each([["orders", "orders"], ["retired", null]])("a cached page cleans only an obsolete filter in the current address (%s)", (incoming, expected) => {
  window.history.replaceState({}, "", href + "?filter=" + incoming + "&notice=order-0");
  render(<PersonalDemoSession active><NotificationsCenter userId="observing-guest" notifications={orders}
    initialReadIds={[]} obsoleteFilter activityAvailable walletAvailable crewAvailable readAvailable /></PersonalDemoSession>);
  flush();
  const query = new URL(window.location.href).searchParams;
  expect(query.get("filter")).toBe(expected);
  expect(query.get("notice")).toBe("order-0");
});

test("a shared filter change reaches the client router before the demo refreshes", () => {
  window.history.replaceState({ __NA: true }, "", href);
  const push = vi.spyOn(window.history, "pushState");
  render(<PersonalDemoSession active><Page userId="new-guest" /></PersonalDemoSession>);
  fireEvent.click(screen.getByRole("button", { name: /Orders30/ }));
  expect(push).toHaveBeenCalledOnce();
  expect(push.mock.calls[0][0]?.__NA).toBeUndefined();
  expect(window.history.state.zeroLossPreviousNotificationFilter).toBe(href);
  expect(screen.getByRole("navigation", { name: "Notification filters" }).dataset.demoPickedView).toBe(href + "?filter=orders#notification-tickets-filters");
  expect(new URL(window.location.href).searchParams.get("filter")).toBe("orders");
});

test("the other shopper's filter updates a mounted notifications page without a browser Back event", () => {
  window.history.replaceState({}, "", href + "?filter=action");
  const page = () => <PersonalDemoSession active><Page userId="following-owner" /></PersonalDemoSession>;
  const mounted = render(page());
  window.history.pushState({}, "", href + "?filter=orders#notification-tickets-filters");
  mounted.rerender(page());
  expect(screen.getByRole("button", { name: /Orders30/ }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getAllByRole("link", { name: "View exact order" }).length).toBeGreaterThan(0);
});

test("an explicit return reveals an alert beyond the first batch, even after it was read", () => {
  window.history.replaceState({}, "", "/account/notifications?filter=action&notice=order-17#notification-tickets-filters");
  render(<NotificationsCenter userId="owner" notifications={orders} initialReadIds={["order-17"]} initialFilter="action" initialNotice="order-17" activityAvailable walletAvailable crewAvailable readAvailable />);
  flush();
  expect(screen.getByRole("button", { name: /Unread updates30/ }).getAttribute("aria-pressed")).toBe("true");
  expect(document.getElementById("notification-link-order-17")).toBeTruthy();
  expect(scrollTo).toHaveBeenCalled();
});

test.each([[280, 400, 1092], [50, 890, 1142]])("an exact alert return keeps its description and action in view when space permits (%i, %i)", (rowTop, linkBottom, expectedTop) => {
  const url = href + "?filter=orders&notice=order-0#notification-tickets-filters";
  window.history.replaceState({}, "", url);
  vi.stubGlobal("innerHeight", 710);
  const page = render(<PersonalDemoSession active><header className="sticky" /><Page /></PersonalDemoSession>);
  const rect = (top: number, bottom: number) => ({ top, bottom } as DOMRect);
  vi.spyOn(page.container.querySelector("header")!, "getBoundingClientRect").mockReturnValue(rect(0, 120));
  const link = document.getElementById("notification-link-order-0")!;
  vi.spyOn(link, "getBoundingClientRect").mockReturnValue(rect(linkBottom - 40, linkBottom));
  vi.spyOn(link.closest("article")!, "getBoundingClientRect").mockReturnValue(rect(rowTop, linkBottom + 10));
  flush();
  expect(scrollTo).toHaveBeenLastCalledWith({ top: expectedTop, behavior: "instant" });
  expect(document.activeElement).toBe(link);
});

test("returning to the same alert after trying a different filter restores its action again", () => {
  const exact = href + "?filter=orders&notice=order-0#notification-tickets-filters";
  window.history.replaceState({}, "", exact);
  render(<PersonalDemoSession active><Page /></PersonalDemoSession>);
  flush();
  expect(document.activeElement?.id).toBe("notification-link-order-0");
  fireEvent.click(screen.getByRole("button", { name: /Activity2/ }));
  flush();
  window.history.replaceState({}, "", exact);
  act(() => window.dispatchEvent(new PopStateEvent("popstate")));
  flush();
  expect(document.activeElement?.id).toBe("notification-link-order-0");
});

test("order Back preserves the category, expanded batches, internal scroll and page position", () => {
  const { page, saved, link } = depart();
  expect(saved.frameworkState).toBe("keep");
  expect(saved[notificationReturnKey]).toMatchObject({ userId: "owner", filter: "orders", start: 12, size: 12, listScrollTop: 450, scrollY: 950 });
  expect(link.getAttribute("href")).toBe("/account/orders?order=order-17&alerts=orders&notice=order-17#order-order-17");
  expect(window.location.pathname).toBe(href);
  page.unmount();
  window.history.replaceState({}, "", link.getAttribute("href"));
  window.history.replaceState(saved, "", saved[notificationReturnKey].href);
  scrollTo.mockClear(); render(<Page />); flush();
  expect(screen.getByRole("button", { name: /Orders30/ }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getAllByRole("article")).toHaveLength(24);
  expect(screen.getByRole("button", { name: "See more updates (6 remaining)" })).toBeTruthy();
  expect(document.getElementById("notification-tickets")!.scrollTop).toBe(450);
  expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 950, behavior: "instant" });
  // Close still collapses the expanded list after returning.
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(screen.getAllByRole("article")).toHaveLength(12);
});

test("restores variable phone batches without rounding them to desktop page sizes", () => {
  const { page, saved } = depart(); page.unmount();
  saved[notificationReturnKey].start = 5; saved[notificationReturnKey].size = 2;
  window.history.replaceState(saved, "", saved[notificationReturnKey].href); render(<Page />); flush();
  expect(screen.getAllByRole("article")).toHaveLength(7);
  expect(screen.getByRole("button", { name: "See more updates (23 remaining)" })).toBeTruthy();
});

test("entry stacks reopen around the exact entry, and a later departure saves current choices", () => {
  const page = render(<Page />); flush();
  fireEvent.click(screen.getByRole("button", { name: /Activity2/ })); flush();
  fireEvent.click(screen.getByRole("button", { name: "See all 2 entries for TV" }));
  fireEvent.click(screen.getByRole("link", { name: "See entry 2 for TV" }));
  expect(window.history.state[notificationReturnKey].expandedGroups).toEqual(["entries:tv"]);
  page.unmount(); render(<Page />); flush();
  expect(screen.getByRole("button", { name: "Collapse entries for TV" }).getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByRole("link", { name: "See entry 2 for TV" }).getAttribute("href")).toBe("/account/entries/entry-2");
  fireEvent.click(screen.getByRole("button", { name: /Orders30/ }));
  fireEvent.click(screen.getAllByRole("link", { name: "View exact order" })[0]);
  expect(window.history.state[notificationReturnKey]).toMatchObject({ filter: "orders", start: 0 });
});

test.each(["fresh visit", "different account", "different URL"])("does not reuse a bookmark for a %s", kind => {
  const { page } = depart(); page.unmount();
  if (kind === "fresh visit") window.history.replaceState({}, "", href);
  if (kind === "different URL") window.history.replaceState(window.history.state, "", `${href}#alert-settings`);
  render(<Page userId={kind === "different account" ? "other" : "owner"} />); flush();
  expect(screen.getByRole("button", { name: /All32/ }).getAttribute("aria-pressed")).toBe("true");
});

test("Back and Forward restore a retained component; fewer current records do not leave a blank list", () => {
  const { page, saved } = depart();
  fireEvent.click(screen.getByRole("button", { name: /All32/ }));
  window.history.replaceState(saved, "", saved[notificationReturnKey].href);
  act(() => window.dispatchEvent(new PopStateEvent("popstate"))); flush();
  expect(screen.getByRole("button", { name: /Orders30/ }).getAttribute("aria-pressed")).toBe("true");
  page.unmount(); render(<Page notifications={orders.slice(0, 2)} />); flush();
  expect(screen.getAllByRole("article")).toHaveLength(2);
  expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
});

test("unread order keeps its exact destination and saves the bookmark before awaiting read status", async () => {
  render(<Page unread />); flush();
  fireEvent.click(screen.getByRole("button", { name: /Orders30/ }));
  await act(async () => { fireEvent.click(screen.getAllByRole("link", { name: "View exact order" })[0]); });
  expect(actions.mark).toHaveBeenCalledWith(["order-0"]);
  expect(actions.push).toHaveBeenCalledWith(orders[0].href.replace("#", "&alerts=orders&notice=order-0#"));
  expect(window.history.state[notificationReturnKey].filter).toBe("orders");
});

test("modified clicks leave the existing tab's bookmark alone", () => {
  render(<Page />); flush();
  fireEvent.click(screen.getAllByRole("link", { name: "View exact order" })[0], { ctrlKey: true });
  expect(window.history.state[notificationReturnKey]).toBeUndefined();
});

test("late Back scroll corrections stop as soon as the user interacts", () => {
  const { page } = depart(); page.unmount(); vi.useFakeTimers();
  render(<Page />); flush(); scrollTo.mockClear();
  act(() => { vi.advanceTimersByTime(400); }); flush();
  expect(scrollTo).toHaveBeenCalled(); scrollTo.mockClear();
  fireEvent.wheel(window);
  act(() => { vi.advanceTimersByTime(1000); }); flush();
  expect(scrollTo).not.toHaveBeenCalled();
});

test.each([{ filter: "bad" }, { start: -1 }, { size: 0 }, { scrollY: Infinity }, { listScrollTop: -2 }, { expandedGroups: [42] }])("invalid bookmarks are ignored: %o", invalid => {
  const valid: NotificationReturn = { userId: "owner", href: window.location.href, filter: "orders", start: 0, size: 12, expandedGroups: [], scrollY: 0, listScrollTop: 0, linkId: "", linkTop: 0 };
  expect(readNotificationReturn({ [notificationReturnKey]: { ...valid, ...invalid } }, "owner", window.location.href)).toBeNull();
});


test('updated notification filter and collapsed batches survive refresh after Back', () => {
  const first = depart(); first.page.unmount();
  let page = render(<Page />); flush();
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  page.unmount(); page = render(<Page />); flush();
  expect(screen.getAllByRole('article')).toHaveLength(12);
  fireEvent.click(screen.getByRole('button', { name: /Activity2/ }));
  page.rerender(<Page notifications={data.map(row => ({ ...row }))} />); flush();
  expect(screen.getByRole('button', { name: /Activity2/ }).getAttribute('aria-pressed')).toBe('true');
  expect(window.history.state[notificationReturnKey]).toMatchObject({ filter: 'activity', start: 0, linkId: '' });
  page.unmount(); render(<Page />); flush();
  expect(screen.getByRole('button', { name: /Activity2/ }).getAttribute('aria-pressed')).toBe('true');
});
