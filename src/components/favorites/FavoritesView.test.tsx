import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { SavedProductShare } from "@/lib/sharing/saved-shares";
import { PRODUCT_SHARE_EVENT } from "@/lib/sharing/product-share";
import { PersonalDemoSession } from "@/components/layout/PersonalDemoSession";
const mocks = vi.hoisted(() => ({ toggle: vi.fn(), state: vi.fn(), readState: vi.fn(), alert: vi.fn(), router: { refresh: vi.fn() }, slugs: ["nike-court-shot-shoes"] }));
vi.mock("next/navigation", () => ({ useRouter: () => mocks.router, useSearchParams: () => new URLSearchParams(window.location.search) }));
vi.mock("./FavoritesProvider", () => ({ useFavorites: () => ({ slugs: mocks.slugs, available: true, isSignedIn: true, busySlugs: [], toggle: mocks.toggle }) }));
vi.mock("./FavoritesLandingScroll", () => ({ FavoritesLandingScroll: () => null }));
vi.mock("@/lib/sharing/saved-share-actions", () => ({ setReceivedProductState: mocks.state, readReceivedProductState: mocks.readState }));
vi.mock("@/lib/favorites/alert-actions", () => ({ setFavoriteCapacityAlert: mocks.alert, readFavoriteCapacityAlert: async () => true }));
vi.mock("next/image", () => ({ default: ({ src, alt }: { src: string; alt: string }) => <span role="img" aria-label={alt} data-src={src} /> }));
import { FavoritesView } from "./FavoritesView";
const share: SavedProductShare = { id: "11111111-1111-4111-8111-111111111111", token: "22222222-2222-4222-8222-222222222222", slug: "playstation-5-slim", title: "PlayStation", sender: "Alex", createdAt: "2026-10-25T12:00:00Z", viewedAt: null, savedAt: null, declinedAt: null, demo: false };
function show(props: Partial<React.ComponentProps<typeof FavoritesView>> = {}) { return render(<FavoritesView availability={null} initialAlerts={{}} emailEnabled initialShares={[share]} {...props} />); }
beforeEach(() => {
  vi.clearAllMocks();
  mocks.slugs = ["nike-court-shot-shoes"];
  mocks.readState.mockResolvedValue(null);
  window.history.replaceState({}, "", "/account/favorites");
  vi.stubGlobal("scrollTo", vi.fn());
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
  mocks.state.mockImplementation(async (_id, state) => ({ ok: true, viewedAt: "2026-10-25", declinedAt: state === "declined" ? "2026-10-25" : null, message: state === "declined" ? "Declined. This item stays in Shared with You." : "" }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.replaceState({}, "", "/"); });
test.each([true, false])("returning from a receipt refreshes the shared list without repeating the decision (demo=%s)", async demo => {
  const list = "/account/favorites?tab=shared";
  window.history.replaceState({}, "", list + "&share=" + share.id);
  const view = (receipt: SavedProductShare) => <PersonalDemoSession active={demo}><FavoritesView accountId="shopper"
    availability={null} initialAlerts={{}} emailEnabled initialTab="shared" initialShareId={share.id} initialShares={[receipt]} /></PersonalDemoSession>;
  const rendered = render(view(share));
  await screen.findByRole("button", { name: "Decline this share" });
  mocks.router.refresh.mockClear();
  act(() => {
    window.history.replaceState({}, "", list);
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  expect(mocks.router.refresh).toHaveBeenCalledTimes(demo ? 1 : 0);
  rendered.rerender(view({ ...share, declinedAt: "2026-11-30" }));
  expect(screen.getByRole("button", { name: "Declined 1" })).toBeTruthy();
  expect(mocks.router.refresh).toHaveBeenCalledTimes(demo ? 1 : 0);
  expect(mocks.state.mock.calls.every(([, action]) => action === "viewed")).toBe(true);
});
test.each([true, false])("opening a received prize records the local choice only for a personal demo (%s)", async demo => {
  window.history.replaceState({}, "", "/account/favorites?tab=shared");
  render(<PersonalDemoSession active={demo}><FavoritesView availability={null} initialAlerts={{}} emailEnabled
    initialTab="shared" initialShares={[share]} /></PersonalDemoSession>);
  fireEvent.click(screen.getByRole("button", { name: /View prize/ }));
  await screen.findByRole("button", { name: "Back to list" });
  expect(screen.getByRole("link", { name: "Open prize details →" }).hasAttribute("data-demo-journey-link")).toBe(demo);
  expect(screen.getByRole("tablist").getAttribute("data-demo-picked-view")).toBe(
    demo ? "/account/favorites?tab=shared&share=" + share.id : null);
});
test.each([true, false])("a guest verifies the decision on a followed declined receipt before offering Undo (%s)", async declined => {
  window.history.replaceState({}, "", `/account/favorites?tab=shared&share=${share.id}&view=declined`);
  mocks.readState.mockResolvedValue({ ...share, declinedAt: declined ? "2026-11-30" : null });
  render(<PersonalDemoSession active><FavoritesView accountId="room" availability={null} initialAlerts={{}} emailEnabled
    initialTab="shared" initialShareId={share.id} initialShares={[share]} /></PersonalDemoSession>);
  await waitFor(() => expect(mocks.readState).toHaveBeenCalledWith(share.id));
  expect(await screen.findByRole("button", { name: declined ? "Undo decline" : "Decline this share" })).toBeTruthy();
  expect(screen.getByRole("link", { name: declined ? "Reopen prize →" : "Open prize details →" }).hasAttribute("data-demo-journey-link")).toBe(true);
  expect(mocks.state.mock.calls.every(([, action]) => action === "viewed")).toBe(true);
});

test.each(["Back to list", "← Shared with You"])("a direct declined share returns to Declined through %s", name => {
  window.history.replaceState({}, "", `/account/favorites?tab=shared&share=${share.id}`);
  show({ initialTab: "shared", initialShareId: share.id, initialShares: [{ ...share, declinedAt: "2026-10-26" }] });
  fireEvent.click(screen.getByRole("button", { name }));
  expect(screen.getByRole("button", { name: "Declined 1", pressed: true })).toBeTruthy();
  expect(screen.getByRole("button", { name: /View declined share/ })).toBeTruthy();
  expect(window.location.search).toBe("?tab=shared&view=declined");
});
test("personal favorites are the default and the two tabs replace the introductory copy", () => {
  window.history.replaceState({ __NA: true }, "", "/account/favorites");
  const push = vi.spyOn(window.history, "pushState");
  show(); expect(screen.getByRole("tab", { name: "Your Favorites 1" }).getAttribute("aria-selected")).toBe("true");
  expect(screen.queryByText(/Want a heads-up/)).toBeNull(); expect(screen.queryByRole("button", { name: "Try an email share" })).toBeNull();
  fireEvent.click(screen.getByRole("tab", { name: "Shared with You 1" }));
  expect(screen.getByText("From Alex")).toBeTruthy(); expect(window.location.search).toBe("?tab=shared"); expect(mocks.toggle).not.toHaveBeenCalled();
  expect(push).toHaveBeenLastCalledWith({ zeroLossPreviousFavorites: "/account/favorites" }, "", "/account/favorites?tab=shared"); push.mockRestore();
});
test.each([true, false])("list choices signal the exact destination only in a personal demo (demo=%s)", demo => {
  render(<PersonalDemoSession active={demo}><FavoritesView availability={null} initialAlerts={{}} emailEnabled initialShares={[share]} /></PersonalDemoSession>);
  const tabs = screen.getByRole("tablist");
  fireEvent.click(screen.getByRole("tab", { name: /Shared with You/ }));
  expect(tabs.dataset.demoPickedView).toBe(demo ? "/account/favorites?tab=shared" : undefined);
  fireEvent.click(screen.getByRole("button", { name: /Declined/ }));
  expect(tabs.dataset.demoPickedView).toBe(demo ? "/account/favorites?tab=shared&view=declined" : undefined);
  fireEvent.click(screen.getByRole("button", { name: /Available/ }));
  expect(tabs.dataset.demoPickedView).toBe(demo ? "/account/favorites?tab=shared" : undefined);
  fireEvent.click(screen.getByRole("tab", { name: /Your Favorites/ }));
  expect(tabs.dataset.demoPickedView).toBe(demo ? "/account/favorites" : undefined);
});

test("declining moves the shared card to Declined and never changes personal favorites", async () => {
  window.history.replaceState({}, "", "/account/favorites?tab=shared");
  show({ initialTab: "shared" }); fireEvent.click(screen.getByRole("button", { name: /View prize/ }));
  fireEvent.click(screen.getByRole("button", { name: "Decline this share" }));
  await screen.findByRole("heading", { name: "No available shares" });
  expect(screen.getByText("Declined. This item stays in Shared with You.")).toBeTruthy();
  expect(screen.getByRole("tab", { name: "Shared with You 1" })).toBeTruthy(); expect(screen.getByRole("tab", { name: "Your Favorites 1" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Declined 1" }));
  expect(screen.getByRole("button", { name: /View declined share/ })).toBeTruthy(); expect(mocks.toggle).not.toHaveBeenCalled();
});

test("a delayed decline saves the share without closing a newly opened favorite", async () => {
  let finishDecline!: (value: unknown) => void;
  mocks.state.mockImplementation((_id, state) => state === "declined"
    ? new Promise(resolve => { finishDecline = resolve; })
    : Promise.resolve({ ok: true, viewedAt: "today", declinedAt: null, message: "" }));
  window.history.replaceState({}, "", `/account/favorites?tab=shared&share=${share.id}`);
  show({ initialTab: "shared", initialShareId: share.id });
  fireEvent.click(screen.getByRole("button", { name: "Decline this share" }));
  fireEvent.click(screen.getByRole("tab", { name: "Your Favorites 1" }));
  fireEvent.click(screen.getByRole("button", { name: "View Nike Men's Court Shot Shoes" }));

  await act(async () => finishDecline({ ok: true, viewedAt: "today", declinedAt: "today", message: "Declined." }));
  expect(window.location.search).toBe("?item=nike-court-shot-shoes");
  expect(screen.getByRole("heading", { name: "Nike Men's Court Shot Shoes" })).toBeTruthy();
  expect(screen.queryByText("Declined.")).toBeNull();

  fireEvent.click(screen.getByRole("tab", { name: "Shared with You 1" }));
  fireEvent.click(screen.getByRole("button", { name: "Declined 1" }));
  expect(screen.getByText("Declined", { selector: "span" })).toBeTruthy();
  expect(mocks.toggle).not.toHaveBeenCalled();
});

test("a list refresh keeps a decline confirmation on the visitor's own screen", async () => {
  window.history.replaceState({}, "", `/account/favorites?tab=shared&share=${share.id}`);
  const preview = show({ accountId: "room-one", initialTab: "shared", initialShareId: share.id });
  fireEvent.click(screen.getByRole("button", { name: "Decline this share" }));
  const confirmation = "Declined. This item stays in Shared with You.";
  await screen.findByText(confirmation);
  preview.unmount();
  const list = show({ accountId: "room-one", initialTab: "shared", initialShares: [{ ...share, declinedAt: "today" }] });
  expect(screen.getByText(confirmation)).toBeTruthy();
  list.unmount();
  show({ accountId: "room-two", initialTab: "shared" });
  expect(screen.queryByText(confirmation)).toBeNull();
});

test.each([share.token, null])("opening a saved share preserves its exact return destination and token %s", token => {
  show({ initialTab: "shared", initialShares: [{ ...share, token }] });
  fireEvent.click(screen.getByRole("button", { name: /View prize/ }));
  const link = new URL(screen.getByRole("link", { name: "Open prize details →" }).getAttribute("href")!, "https://example.test");
  expect(link.pathname).toBe("/items/playstation-5-slim");
  expect(link.searchParams.get("from")).toBe(`/account/favorites?tab=shared&share=${share.id}`);
  expect(link.searchParams.get("share")).toBe(token);
});
test.each([false, true])("a receipt keeps its alert return only for the visit that began in updates (declined=%s)", async declined => {
  const list = "/account/favorites?tab=shared";
  const receipt = list + "&share=" + share.id + (declined ? "&view=declined" : "");
  const alert = receipt + "&fromUpdates=1&updateCategory=shared";
  history.replaceState({}, "", alert);
  show({ initialTab: "shared", initialShareId: share.id, initialSharedView: declined ? "declined" : "available",
    initialShares: [{ ...share, declinedAt: declined ? "2026-11-30" : null }] });
  const returnPath = () => new URL((screen.getByRole("link", { name: /Open prize details|Reopen prize/ }) as HTMLAnchorElement).href).searchParams.get("from");
  expect(returnPath()).toBe(alert);
  fireEvent.click(screen.getByRole("button", { name: "Back to list" }));
  fireEvent.click(screen.getByRole("button", { name: declined ? /View declined share/ : /View prize/ }));
  expect(returnPath()).toBe(receipt);
  act(() => window.dispatchEvent(new CustomEvent("zl-demo-follow-favorite", { detail: alert })));
  await waitFor(() => expect(returnPath()).toBe(alert));
});

test("a failed read for the previous share does not appear on the current share", async () => {
  let finishFirstView!: (value: unknown) => void;
  const second = { ...share, id: "33333333-3333-4333-8333-333333333333", slug: "airpods-pro" };
  mocks.state.mockImplementation(id => id === share.id
    ? new Promise(resolve => { finishFirstView = resolve; })
    : Promise.resolve({ ok: true, viewedAt: "today", declinedAt: null }));
  window.history.replaceState({}, "", "/account/favorites?tab=shared");
  show({ initialTab: "shared", initialShares: [share, second] });
  fireEvent.click(screen.getByRole("button", { name: /View PlayStation/ }));
  fireEvent.click(screen.getByRole("tab", { name: "Your Favorites 1" }));
  fireEvent.click(screen.getByRole("tab", { name: "Shared with You 2" }));
  fireEvent.click(screen.getByRole("button", { name: /View Apple AirPods/ }));

  await act(async () => finishFirstView({ ok: false, message: "The first share could not be marked as viewed." }));
  expect(new URLSearchParams(window.location.search).get("share")).toBe(second.id);
  expect(screen.queryByText("The first share could not be marked as viewed.")).toBeNull();
});

test("a late viewed response cannot erase a completed decline", async () => {
  window.history.replaceState({}, "", "/account/favorites?tab=shared");
  let finishView!: (value: unknown) => void;
  mocks.state.mockImplementation((_id, state) => state === "viewed" ? new Promise(resolve => { finishView = resolve; }) : Promise.resolve({ ok: true, viewedAt: "today", declinedAt: "today", message: "Kept" }));
  show({ initialTab: "shared" }); fireEvent.click(screen.getByRole("button", { name: /View prize/ })); fireEvent.click(screen.getByRole("button", { name: "Decline this share" }));
  await screen.findByRole("heading", { name: "No available shares" });
  fireEvent.click(screen.getByRole("button", { name: "Declined 1" }));
  await act(async () => finishView({ ok: true, viewedAt: "today", declinedAt: null }));
  expect(screen.getByText("Declined", { selector: "span" })).toBeTruthy();
});
test("after a pool closes a saved detail, its entry button and its list count disappear together", () => {
  const view = show({ initialItem: "nike-court-shot-shoes" });
  expect(screen.getByRole("link", { name: "Enter for $1" })).toBeTruthy();
  view.rerender(<FavoritesView availability={null} hiddenSlugs={["nike-court-shot-shoes"]} initialAlerts={{}} emailEnabled initialShares={[]} />);
  expect(screen.queryByRole("link", { name: "Enter for $1" })).toBeNull();
  expect(screen.queryByRole("link", { name: "View prize →" })).toBeNull();
  expect(screen.getByRole("tab", { name: "Your Favorites 0" })).toBeTruthy();
  expect(mocks.toggle).not.toHaveBeenCalled();
});

test.each([true, false])("a removed favorite keeps its available prize reachable after a reload (demo=%s)", demo => {
  const slug = "nike-court-shot-shoes";
  const availability = { [slug]: { slug, capacity: 10, sold: 5, remaining: 5, entryPriceCents: 100, repeatableScenario: false } };
  mocks.slugs = [];
  window.history.replaceState({}, "", "/account/favorites?item=" + slug);
  render(<PersonalDemoSession active={demo}><FavoritesView initialItem={slug} availability={availability}
    initialAlerts={{}} emailEnabled initialShares={[]} /></PersonalDemoSession>);
  const browse = screen.getByRole("link", { name: "Browse products →" });
  expect(browse.getAttribute("data-demo-favorites-origin")).toBe(demo ? "/account/favorites?item=" + slug : null);
  const link = screen.getByRole("link", { name: "View prize →" });
  expect(link.hasAttribute("data-demo-journey-link")).toBe(demo);
  expect(link.getAttribute("href")).toBe("/items/nike-court-shot-shoes?from=%2Faccount%2Ffavorites%3Fitem%3Dnike-court-shot-shoes");
});

test("when a displayed favorite is removed, both the list and address recover", () => {
  window.history.replaceState({}, "", "/account/favorites?item=nike-court-shot-shoes");
  const view = show({ initialItem: "nike-court-shot-shoes" });
  expect(screen.getByRole("link", { name: "Enter for $1" })).toBeTruthy();
  mocks.slugs = [];
  view.rerender(<FavoritesView availability={null} hiddenSlugs={[]} initialAlerts={{}} emailEnabled initialShares={[]} />);
  expect(screen.getByText("Removed from Favorites.")).toBeTruthy();
  expect(window.location.search).toBe("");
  expect(screen.queryByText(/unavailable in your Favorites/)).toBeNull();
});

test("favorites capacity alerts retain their own saved preference", async () => {
  mocks.alert.mockResolvedValue({ ok: true, message: "Saved" }); show();
  fireEvent.click(screen.getByRole("checkbox", { name: /Email me when/ }));
  await waitFor(() => expect(mocks.alert).toHaveBeenCalledWith("nike-court-shot-shoes", true));
  expect(mocks.state).not.toHaveBeenCalled();
});

test("Watching shows only favorites with saved alerts and updates after an alert is turned off", async () => {
  mocks.slugs = ["nike-court-shot-shoes", "playstation-5-slim"];
  mocks.alert.mockResolvedValue({ ok: true, message: "Saved" });
  show({ initialAlerts: { "playstation-5-slim": true }, emailEnabled: false });

  fireEvent.click(screen.getByRole("button", { name: "Watching 1" }));
  expect(screen.getAllByRole("checkbox")).toHaveLength(1);
  expect(screen.getByRole("checkbox", { name: /PlayStation/ })).toHaveProperty("checked", true);
  expect(screen.getByText(/Favorite emails are paused/)).toBeTruthy();
  expect(mocks.alert).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("checkbox", { name: /PlayStation/ }));
  expect(await screen.findByRole("heading", { name: "No watched favorites" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Watching 0", pressed: true })).toBeTruthy();
  expect(mocks.alert).toHaveBeenCalledExactlyOnceWith("playstation-5-slim", false);

  fireEvent.click(screen.getByRole("button", { name: "All 2" }));
  expect(screen.getAllByRole("checkbox")).toHaveLength(2);
  expect(screen.getByRole("checkbox", { name: /PlayStation/ })).toHaveProperty("checked", false);
  fireEvent.click(screen.getByRole("tab", { name: "Shared with You 1" }));
  expect(screen.queryByRole("group", { name: "Filter favorites" })).toBeNull();
  expect(screen.getByRole("button", { name: "Available 1" })).toBeTruthy();
});

test("an old closed-share link explains the unavailable prize without exposing it or claiming no shares", () => {
 show({initialTab:"shared",initialShareId:share.id,hiddenSlugs:[share.slug]});
 expect(screen.getByRole("heading",{name:"This shared prize is no longer available"})).toBeTruthy();
 expect(screen.queryByText("Nothing shared with you yet")).toBeNull();
 expect(screen.queryByRole("button",{name:/View prize/})).toBeNull();
 expect(screen.queryByRole("link",{name:"Enter for $1"})).toBeNull();
 expect(mocks.state).not.toHaveBeenCalled();
});

test("a share-loading failure stays retryable instead of being described as a closed prize", () => {
 show({initialTab:"shared",initialShareId:share.id,initialShares:null});
 expect(screen.getByRole("alert").textContent).toContain("couldn’t be loaded");
 expect(screen.queryByText("This shared prize is no longer available")).toBeNull();
});

test("a withdrawn share replaces the open preview with the unavailable message", async () => {
  const props = { availability: null, initialAlerts: {}, emailEnabled: true, initialTab: "shared" as const, initialShareId: share.id };
  const view = render(<FavoritesView {...props} initialShares={[share]} />);
  expect(screen.getByRole("link", { name: "Open prize details →" })).toBeTruthy();
  await act(async () => {});

  view.rerender(<FavoritesView {...props} initialShares={null} />);
  expect(screen.getByRole("alert").textContent).toContain("couldn’t be loaded");
  expect(screen.queryByRole("link", { name: "Enter for $1" })).toBeNull();

  view.rerender(<FavoritesView {...props} initialShares={[]} />);
  expect(screen.getByRole("heading", { name: "This shared prize is no longer available" })).toBeTruthy();
  expect(screen.queryByRole("link", { name: /Open prize details|Enter for \$1/ })).toBeNull();
});

test("Forward to a withdrawn share preserves the unavailable state", async () => {
  window.history.replaceState({}, "", "/account/favorites?tab=shared");
  const view = show({ initialTab: "shared" });
  fireEvent.click(screen.getByRole("button", { name: /View prize/ }));
  act(() => window.history.back());
  await screen.findByRole("button", { name: /View prize/ });
  view.rerender(<FavoritesView availability={null} initialAlerts={{}} emailEnabled initialTab="shared" initialShares={[]} />);
  act(() => window.history.forward());
  expect(await screen.findByRole("heading", { name: "This shared prize is no longer available" })).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Enter for $1" })).toBeNull();
});

test("refreshed shares appear and disappear without resetting the active tab", () => {
  const view = show({ initialTab: "shared", initialShares: [] });
  expect(screen.getByRole("tab", { name: "Shared with You 0" })).toBeTruthy();
  view.rerender(<FavoritesView availability={null} initialAlerts={{}} emailEnabled initialTab="shared" initialShares={[share]} />);
  expect(screen.getByRole("tab", { name: "Shared with You 1" }).getAttribute("aria-selected")).toBe("true");
  expect(screen.getByText("From Alex")).toBeTruthy();
  view.rerender(<FavoritesView availability={null} initialAlerts={{}} emailEnabled initialTab="shared" initialShares={[]} />);
  expect(screen.getByRole("tab", { name: "Shared with You 0" }).getAttribute("aria-selected")).toBe("true");
  expect(screen.queryByText("From Alex")).toBeNull();
});

test("refreshed watch alerts update in both directions and keep an opened item selected", () => {
  const view = show({ initialAlerts: { "nike-court-shot-shoes": false } });
  const refreshed = (enabled: boolean) => <FavoritesView availability={null} initialAlerts={{ "nike-court-shot-shoes": enabled }} emailEnabled initialShares={[share]} />;
  view.rerender(refreshed(true));
  expect(screen.getByRole("checkbox", { name: /Email me when/ })).toHaveProperty("checked", true);
  view.rerender(refreshed(false));
  expect(screen.getByRole("checkbox", { name: /Email me when/ })).toHaveProperty("checked", false);
  fireEvent.click(screen.getByRole("button", { name: "View Nike Men's Court Shot Shoes" }));
  view.rerender(refreshed(true));
  expect(screen.getByRole("button", { name: "Back to list" })).toBeTruthy();
});

test("a successful watch choice survives stale snapshots until acknowledged, then follows later changes", async () => {
  let finish!: (value: unknown) => void;
  mocks.alert.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const view = show({ initialAlerts: { "nike-court-shot-shoes": false } });
  const refreshed = (enabled: boolean) => <FavoritesView availability={null} initialAlerts={{ "nike-court-shot-shoes": enabled }} emailEnabled initialShares={[share]} />;
  fireEvent.click(screen.getByRole("checkbox", { name: /Email me when/ }));
  view.rerender(refreshed(false));
  expect(screen.getByRole("checkbox", { name: /Email me when/ })).toHaveProperty("disabled", true);
  await act(async () => finish({ ok: true, message: "Saved" }));
  expect(screen.getByRole("checkbox", { name: /Email me when/ })).toHaveProperty("checked", true);
  view.rerender(refreshed(false));
  expect(screen.getByRole("checkbox", { name: /Email me when/ })).toHaveProperty("checked", true);
  view.rerender(refreshed(true));
  view.rerender(refreshed(false));
  expect(screen.getByRole("checkbox", { name: /Email me when/ })).toHaveProperty("checked", false);
});

test("a newer alert snapshot wins without an intermediate acknowledgment", async () => {
  mocks.alert.mockResolvedValue({ ok: true, message: "Saved", savedAt: 20 });
  const view = show({ alertsReadAt: 10, initialAlerts: { "nike-court-shot-shoes": false } });
  fireEvent.click(screen.getByRole("checkbox", { name: /Email me when/ }));
  await screen.findByText("Saved");
  view.rerender(<FavoritesView availability={null} alertsReadAt={30} initialAlerts={{ "nike-court-shot-shoes": false }} emailEnabled initialShares={[share]} />);
  expect(screen.getByRole("checkbox", { name: /Email me when/ })).toHaveProperty("checked", false);
});

test("fresh decline and restore states remain authoritative after a local response is acknowledged", async () => {
  window.history.replaceState({}, "", "/account/favorites?tab=shared");
  const viewedAt = "2026-11-06T12:01:00Z";
  const declinedAt = "2026-11-06T12:02:00Z";
  let finishView!: (value: unknown) => void;
  mocks.state.mockImplementation((_id, state) => state === "viewed" ? new Promise(resolve => { finishView = resolve; }) : Promise.resolve({ ok: true, viewedAt, declinedAt, message: "Saved" }));
  const view = show({ initialTab: "shared" });
  fireEvent.click(screen.getByRole("button", { name: /View prize/ }));
  fireEvent.click(screen.getByRole("button", { name: "Decline this share" }));
  await screen.findByRole("heading", { name: "No available shares" });
  fireEvent.click(screen.getByRole("button", { name: "Declined 1" }));
  const refreshed = (declined: string | null) => <FavoritesView availability={null} initialAlerts={{}} emailEnabled initialTab="shared" initialShares={[{ ...share, viewedAt, declinedAt: declined }]} />;
  view.rerender(refreshed(declinedAt));
  await act(async () => finishView({ ok: true, viewedAt, declinedAt: null }));
  expect(screen.getByText("Declined", { selector: "span" })).toBeTruthy();
  view.rerender(refreshed(null));
  expect(screen.queryByText("Declined", { selector: "span" })).toBeNull();
  expect(screen.getByRole("heading", { name: "No declined shares" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Available 1" }));
  expect(screen.getByText("Viewed")).toBeTruthy();
});
test("another visitor's undo can arrive before the first decline appears in a list snapshot", async () => {
  const viewed = { ...share, viewedAt: "2026-11-30T12:20:00Z" };
  const props = { accountId: "shared-room", initialTab: "shared" as const, availability: null, initialAlerts: {}, emailEnabled: true };
  window.history.replaceState({}, "", "/account/favorites?tab=shared");
  const view = render(<FavoritesView {...props} initialShares={[viewed]} />);
  fireEvent.click(screen.getByRole("button", { name: /View prize/ }));
  fireEvent.click(screen.getByRole("button", { name: "Decline this share" }));
  await screen.findByRole("heading", { name: "No available shares" });
  mocks.readState.mockResolvedValue(viewed);
  view.rerender(<FavoritesView {...props} initialShares={[{ ...viewed }]} />);
  await screen.findByRole("button", { name: /View prize/ });
  expect(screen.getByRole("button", { name: "Declined 0" })).toBeTruthy();
});
test("unavailable shared history does not hide personal favorites", () => {
  show({ initialShares: null }); expect(screen.getByRole("button", { name: "Nike Men's Court Shot Shoes" })).toBeTruthy();
  fireEvent.click(screen.getByRole("tab", { name: /Shared with You/ })); expect(screen.getByRole("alert").textContent).toMatch(/couldn’t be loaded/);
});
test("product artwork opens the inline detail and Share retains the existing sharing flow", () => {
  const shareEvent = vi.fn(); window.addEventListener(PRODUCT_SHARE_EVENT, shareEvent);
  show(); fireEvent.click(screen.getByRole("button", { name: "View Nike Men's Court Shot Shoes" }));
  expect(screen.getByRole("button", { name: "Back to list" })).toBeTruthy();
  expect(window.location.search).toBe("?item=nike-court-shot-shoes");
  fireEvent.click(screen.getByRole("button", { name: "Share" }));
  expect(shareEvent).toHaveBeenCalledOnce();
  expect((shareEvent.mock.calls[0][0] as CustomEvent).detail.slug).toBe("nike-court-shot-shoes");
  window.removeEventListener(PRODUCT_SHARE_EVENT, shareEvent);
});


test("Favorites keeps its preview and offers a prominent entry link back to Favorites", () => {
  show(); fireEvent.click(screen.getByRole("button", { name: "View Nike Men's Court Shot Shoes" }));
  expect(screen.getByRole("button", { name: "Back to list" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Enter for $1" }).getAttribute("href")).toBe("/items/nike-court-shot-shoes?from=%2Faccount%2Ffavorites%3Fitem%3Dnike-court-shot-shoes#entry-action");
  expect(screen.queryByRole("link", { name: /Open prize details/ })).toBeNull();
});

test("the entry button reflects the live price and disappears when the pool fills", () => {
  const slug = "nike-court-shot-shoes";
  const availability = { [slug]: { slug, capacity: 10, sold: 5, remaining: 5, entryPriceCents: 250, repeatableScenario: false } };
  const props = { initialItem: slug, initialAlerts: {}, emailEnabled: true, initialShares: [] };
  const view = render(<FavoritesView {...props} availability={availability} />);
  expect(screen.getByRole("link", { name: "Enter for $2.50" })).toBeTruthy();
  view.rerender(<FavoritesView {...props} availability={{ [slug]: { ...availability[slug], sold: 10, remaining: 0 } }} />);
  expect(screen.queryByRole("link", { name: /Enter for/ })).toBeNull();
  expect(screen.getByText("Pool full")).toBeTruthy();
});

test("browser Back restores the Favorites list and position, Forward reopens the item, and Back to list adds no extra stop", async () => {
  window.history.replaceState({}, "", "/account/entries");
  window.history.pushState({}, "", "/account/favorites");
  vi.stubGlobal("scrollY", 420);
  show();
  fireEvent.click(screen.getByRole("button", { name: "View Nike Men's Court Shot Shoes" }));
  act(() => window.history.back());
  await waitFor(() => expect(window.location.pathname + window.location.search).toBe("/account/favorites"));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Back to list" })).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "View Nike Men's Court Shot Shoes" })));
  expect(window.scrollTo).toHaveBeenCalledWith({ top: 420, behavior: "instant" });
  act(() => window.history.forward());
  await waitFor(() => expect(screen.getByRole("button", { name: "Back to list" })).toBeTruthy());
  fireEvent.click(screen.getByRole("button", { name: "Back to list" }));
  await waitFor(() => expect(window.location.search).toBe(""));
  act(() => window.history.back());
  await waitFor(() => expect(window.location.pathname).toBe("/account/entries"));
  expect(mocks.toggle).not.toHaveBeenCalled();
  expect(mocks.state).not.toHaveBeenCalled();
});

test("a shared preview returns to Shared with You on browser Back and reopens on Forward", async () => {
  window.history.replaceState({}, "", "/account/favorites?tab=shared");
  show({ initialTab: "shared" });
  fireEvent.click(screen.getByRole("button", { name: /View prize/ }));
  await waitFor(() => expect(mocks.state).toHaveBeenCalledWith(share.id, "viewed"));
  act(() => window.history.back());
  await waitFor(() => expect(window.location.search).toBe("?tab=shared"));
  await waitFor(() => expect(screen.getByRole("button", { name: /View prize/ })).toBeTruthy());
  expect(screen.getByRole("tab", { name: "Shared with You 1" }).getAttribute("aria-selected")).toBe("true");
  act(() => window.history.forward());
  await waitFor(() => expect(screen.getByRole("button", { name: "Decline this share" })).toBeTruthy());
  expect(mocks.state).toHaveBeenCalledTimes(1);
});

test("the friend's browser can go Back and Forward through a followed share without marking it viewed again", async () => {
  const list = "/account/favorites?tab=shared#saved-items-heading";
  const detail = "/account/favorites?share=" + share.id + "&tab=shared";
  window.history.replaceState({}, "", "/account/entries");
  window.history.pushState({}, "", list);
  show({ initialTab: "shared" });
  const follow = (href: string) => fireEvent(window, new CustomEvent("zl-demo-follow-favorite", { detail: href, cancelable: true }));
  follow(detail);
  expect(screen.getByRole("button", { name: "Back to list" })).toBeTruthy();
  act(() => window.history.back());
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: /View prize/ })));
  expect(window.location.pathname + window.location.search + window.location.hash).toBe(list);
  act(() => window.history.forward());
  await waitFor(() => expect(screen.getByRole("button", { name: "Decline this share" })).toBeTruthy());
  follow(list);
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: /View prize/ })));
  act(() => window.history.back());
  await waitFor(() => expect(window.location.pathname).toBe("/account/entries"));
  expect(mocks.state).not.toHaveBeenCalled();
});

test("refreshing an opened item preserves Back to list's history destination", async () => {
  window.history.replaceState({}, "", "/account/entries");
  window.history.pushState({}, "", "/account/favorites");
  const view = show();
  fireEvent.click(screen.getByRole("button", { name: "View Nike Men's Court Shot Shoes" }));
  view.unmount();
  show({ initialItem: "nike-court-shot-shoes" });
  fireEvent.click(screen.getByRole("button", { name: "Back to list" }));
  await waitFor(() => expect(window.location.pathname + window.location.search).toBe("/account/favorites"));
  await waitFor(() => expect(screen.getByRole("button", { name: "View Nike Men's Court Shot Shoes" })).toBeTruthy());
  act(() => window.history.back());
  await waitFor(() => expect(window.location.pathname).toBe("/account/entries"));
});

test("a late guest who joined on a prize can reopen it and go Back to the list they just saw", async () => {
  const list = "/account/favorites?tab=shared";
  const detail = list + "&share=" + share.id;
  window.history.replaceState({}, "", "/");
  window.history.pushState({}, "", detail);
  show({ initialTab: "shared", initialShareId: share.id });
  const follow = (href: string) => fireEvent(window, new CustomEvent("zl-demo-follow-favorite", { detail: href, cancelable: true }));
  follow(list);
  await screen.findByRole("button", { name: /View prize/ });
  follow(detail);
  await screen.findByRole("button", { name: "Back to list" });
  act(() => window.history.back());
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: /View prize/ })));
  expect(window.location.pathname + window.location.search).toBe(list);
  act(() => window.history.forward());
  await waitFor(() => expect(screen.getByRole("button", { name: "Back to list" })).toBeTruthy());
});

test("Back to list from a direct item link stays in Favorites", () => {
  window.history.replaceState({}, "", "/account/favorites?item=nike-court-shot-shoes");
  show({ initialItem: "nike-court-shot-shoes" });
  fireEvent.click(screen.getByRole("button", { name: "Back to list" }));
  expect(window.location.pathname + window.location.search).toBe("/account/favorites");
  expect(screen.getByRole("button", { name: "View Nike Men's Court Shot Shoes" })).toBeTruthy();
});

test("a cached Favorites route reopens the detail from the current history URL", () => {
  window.history.replaceState({}, "", "/account/favorites?item=nike-court-shot-shoes");
  show();
  expect(screen.getByRole("button", { name: "Back to list" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Enter for $1" })).toBeTruthy();
});

test("shared filters count only open shares and reopening preserves the exact declined share", () => {
  const declined = { ...share, id: "33333333-3333-4333-8333-333333333333", declinedAt: "today" };
  show({ initialTab: "shared", hiddenSlugs: ["nike-court-shot-shoes"], initialShares: [share, declined, { ...declined, id: "closed", slug: "nike-court-shot-shoes" }] });
  expect(screen.getByRole("button", { name: "Available 1" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getAllByRole("button", { name: /View prize/ })).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Declined 1" }));
  expect(window.location.search).toBe("?tab=shared&view=declined");
  expect(screen.queryByRole("button", { name: /View prize/ })).toBeNull();
  expect(screen.getByRole("link", { name: "Reopen prize →" }).hasAttribute("data-history-return")).toBe(true);
  const href = new URL(screen.getByRole("link", { name: "Reopen prize →" }).getAttribute("href")!, "https://example.test");
  expect(href.pathname).toBe("/items/playstation-5-slim");
  expect(href.searchParams.get("from")).toBe(`/account/favorites?tab=shared&share=${declined.id}&view=declined`);
  expect(href.searchParams.get("share")).toBe(share.token);
  expect(mocks.state).not.toHaveBeenCalled();
});

test("Declined survives refresh, preview Back/Forward and a closed pool removes Reopen", async () => {
  window.history.replaceState({}, "", "/account/favorites?tab=shared&view=declined");
  const props = { initialTab: "shared" as const, initialSharedView: "declined" as const, initialShares: [{ ...share, declinedAt: "today" }] };
  const view = show(props);
  fireEvent.click(screen.getByRole("button", { name: /View declined share/ }));
  expect(screen.getByRole("link", { name: "Reopen prize →" })).toBeTruthy();
  act(() => window.history.back());
  await screen.findByRole("button", { name: /View declined share/ });
  expect(screen.getByRole("button", { name: "Declined 1" }).getAttribute("aria-pressed")).toBe("true");
  act(() => window.history.forward());
  await screen.findByRole("button", { name: "Undo decline" });
  view.rerender(<FavoritesView availability={null} initialAlerts={{}} emailEnabled {...props} hiddenSlugs={[share.slug]} />);
  expect(screen.queryByRole("link", { name: "Reopen prize →" })).toBeNull();
  expect(screen.getByRole("tab", { name: "Shared with You 0" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "This shared prize is no longer available" })).toBeTruthy();
});

test("undo decline waits for a confirmed save and moves the share into Available", async () => {
  window.history.replaceState({}, "", `/account/favorites?tab=shared&share=${share.id}&view=declined`);
  let finish!: (value: unknown) => void;
  mocks.state.mockImplementation((_id, state) => state === "restore" ? new Promise(resolve => { finish = resolve; }) : Promise.resolve({ ok: true, viewedAt: "today", declinedAt: "today" }));
  show({ initialTab: "shared", initialSharedView: "declined", initialShareId: share.id, initialShares: [{ ...share, declinedAt: "today" }] });
  fireEvent.click(screen.getByRole("button", { name: "Undo decline" }));
  expect(screen.getByRole("button", { name: "Saving…" })).toHaveProperty("disabled", true);
  await act(async () => finish({ ok: false, message: "Please try again." }));
  expect(screen.getByText("We couldn’t confirm this change. Check the saved share.")).toBeTruthy();
  mocks.readState.mockResolvedValueOnce({ viewedAt: "today", declinedAt: "today" });
  fireEvent.click(screen.getByRole("button", { name: "Check saved share" }));
  fireEvent.click(await screen.findByRole("button", { name: "Undo decline" }));
  await act(async () => finish({ ok: true, viewedAt: "today", declinedAt: null, message: "Restored." }));
  expect(screen.getByRole("heading", { name: "No declined shares" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Available 1" }));
  expect(screen.getByRole("button", { name: /View prize/ })).toBeTruthy();
  expect(mocks.toggle).not.toHaveBeenCalled();
});
