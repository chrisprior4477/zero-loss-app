import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { storedActivityFixture } from "@/lib/account/activity.test-fixture";
import { buildAccountNotifications, type AccountNotification } from "@/lib/account/notifications";
import type { WalletSnapshot } from "@/lib/wallet/snapshot";
import { NotificationsCenter } from "./NotificationsCenter";
import { PersonalDemoSession } from "@/components/layout/PersonalDemoSession";
import { NotificationProvider, useNotifications } from "@/components/notifications/NotificationProvider";

vi.mock("next/image", () => ({ default: () => <span data-testid="notification-image" /> }));
const actionMocks = vi.hoisted(() => ({ respond: vi.fn(), requestStatus: vi.fn(), refresh: vi.fn(), push: vi.fn() }));
const readMocks = vi.hoisted(() => ({ mark: vi.fn() }));
const preferenceMocks = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => "/account/notifications", useSearchParams: () => new URLSearchParams(location.search), useRouter: () => ({ refresh: actionMocks.refresh, push: actionMocks.push }) }));
vi.mock("@/lib/crew/actions", () => ({ respondToCrewRequest: actionMocks.respond, getCrewRequestStatus: actionMocks.requestStatus }));
vi.mock("@/lib/account/notification-read-actions", () => ({ markNotificationsRead: readMocks.mark }));
vi.mock("@/lib/account/notification-preference-actions", () => ({ setInAppAlertPreference: preferenceMocks.save }));
beforeEach(() => {
  actionMocks.respond.mockReset();
  actionMocks.requestStatus.mockReset();
  readMocks.mark.mockResolvedValue({ ok: true, message: "Saved." });
  preferenceMocks.save.mockResolvedValue({ ok: true, message: "Off — your alert choice was saved." });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

test("a confirmed incoming alert updates the open list, count and read controls without changing its filter", async () => {
  const share: AccountNotification = { id: "fresh-share", category: "crew", title: "Chris shared a Walmart gift card", body: "Open this shared item.", meta: "Shared with You", href: "/account/favorites?tab=shared", action: "View shared item", visualLabel: "Your Crew", visualValue: "Shared pick", tone: "crew" };
  function Receive() {
    const value = useNotifications()!;
    return <button onClick={() => value.receiveConfirmed(share, false)}>Receive share</button>;
  }
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: false } as Response);
  try {
    render(<NotificationProvider initial={{ notifications: [], readIds: [], readAvailable: true, preferences: {} }} initialStyle="capsule" initialEnabled>
      <Receive /><NotificationsCenter notifications={[]} initialReadIds={[]} activityAvailable walletAvailable crewAvailable readAvailable />
    </NotificationProvider>);
    fireEvent.click(screen.getByRole("button", { name: /Your Crew0/ }));
    expect(screen.getByText("No Crew updates yet.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Receive share" }));
    expect(screen.getByRole("button", { name: /Your Crew1/ })).toHaveProperty("ariaPressed", "true");
    expect(screen.getByText(share.title)).toBeTruthy();
    expect(screen.queryByText("No Crew updates yet.")).toBeNull();
    expect(screen.getByRole("link", { name: /View shared item/ }).getAttribute("href")).toBe(share.href);
    fireEvent.click(screen.getByRole("button", { name: "Mark all as read" }));
    await waitFor(() => expect(readMocks.mark).toHaveBeenCalledWith([share.id]));
    expect(actionMocks.refresh).not.toHaveBeenCalled();
  } finally { fetch.mockRestore(); }
});

const wallet: WalletSnapshot = {
  walletAccountId: "11111111-1111-4111-8111-111111111111",
  scope: "demo",
  currency: "USD",
  balanceCents: 14600,
  transactionCount: 1,
  fundingAvailable: true,
  entries: [{ id: "ledger-1", entry_type: "DEPOSIT", amount: 15000, created_at: "2026-09-17T12:00:00.000Z" }],
};

test("stacks only posted purchases from the same submission and reopens their exact transactions", async () => {
  const product = { slug: "playstation-5-slim", title: "PlayStation 5 Slim Model", image: "/console.png", retailer: "Best Buy" };
  const entries = ["one", "two", "three", "separate", "unlinked"].map((id, index) => ({
    id, entry_type: "ENTRY_DEBIT", amount: -100, created_at: "2026-11-14T22:45:00Z", product,
    entryBatchId: index < 3 ? "batch-1" : index === 3 ? "batch-2" : undefined,
  }));
  const notices = buildAccountNotifications({ ...storedActivityFixture(), activity: [] }, { ...wallet, entries }, true);
  const props = { initialFilter: "activity" as const, notifications: notices, initialReadIds: ["wallet-one"], activityAvailable: true, walletAvailable: true, crewAvailable: true, readAvailable: true };
  const view = render(<NotificationsCenter {...props} />);
  expect(screen.getByRole("heading", { name: "3 entry purchases posted" })).toBeTruthy();
  expect(screen.getByText("$3 total")).toBeTruthy();
  expect(screen.getAllByRole("heading", { name: "Entry purchase posted" })).toHaveLength(2);
  expect(screen.queryByRole("list", { name: /Wallet transactions/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /See 3 transactions/ }));
  const list = within(screen.getByRole("list", { name: /Wallet transactions/ }));
  expect(list.getAllByTestId("notification-image")).toHaveLength(3);
  expect(list.getAllByText("Posted -$1")).toHaveLength(3);
  expect(list.getAllByText("Unread")).toHaveLength(2);
  const second = list.getAllByRole("link", { name: "View transaction" })[1];
  expect(second.hasAttribute("data-demo-journey-link")).toBe(true);
  const destination = "/account/wallet?view=history&transaction=two&alerts=activity&notice=wallet-two#transaction-two";
  expect(second.getAttribute("href")).toBe(destination);
  fireEvent.click(second);
  await waitFor(() => expect(readMocks.mark).toHaveBeenCalledWith(["wallet-two"]));
  expect(actionMocks.push).toHaveBeenCalledWith(destination);
  view.unmount();
  render(<NotificationsCenter {...props} initialNotice="wallet-two" />);
  expect(screen.getByRole("button", { name: /Hide transactions/ }).getAttribute("aria-expanded")).toBe("true");
  expect(document.getElementById("notification-link-wallet-two")).toBeTruthy();
});

test("notifications are built from the signed-in account snapshot without inventing orders", () => {
  const notifications = buildAccountNotifications(storedActivityFixture(), wallet, true);
  expect(notifications.some(item => item.title === "Your $400 reward is ready")).toBe(true);
  expect(notifications.some(item => item.title === "Funds added to your playable wallet")).toBe(true);
  expect(notifications.some(item => item.body.includes("$146"))).toBe(true);
  expect(notifications[0].title).toBe("Your $400 reward is ready");
  expect(notifications.some(item => item.category === "orders")).toBe(false);
  expect(notifications.some(item => /shipped/i.test(item.title))).toBe(false);
});

test("notification filters, links, and read controls remain functional", () => {
  const notifications = buildAccountNotifications(storedActivityFixture(), wallet, true);
  render(<NotificationsCenter notifications={notifications} initialReadIds={[]} activityAvailable walletAvailable crewAvailable readAvailable />);
  expect(screen.getByRole("heading", { name: "Notifications" })).toBeTruthy();
  expect(screen.queryByText("Ø")).toBeNull();
  expect(screen.getByRole("link", { name: /Claim reward/ }).getAttribute("href")).toBe("/account/wallet?reward=samsung-m70h-tv&alerts=all&notice=reward-samsung-m70h-tv");
  fireEvent.click(screen.getByRole("button", { name: /Orders0/ }));
  expect(screen.getByText("No order updates")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /All6/ }));
  fireEvent.click(screen.getByRole("button", { name: "Mark all as read" }));
  expect((screen.getByRole("button", { name: "Mark all as read" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByRole("link", { name: /Alert settings/ }).getAttribute("href")).toBe("#alert-settings");
  expect(screen.getByRole("link", { name: /Sharing preferences/ }).getAttribute("href")).toBe("/account/crew?tab=privacy#crew-privacy");
});

test("mobile filter changes reveal the Notifications section below the sticky site header", () => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })));
  const scrollTo = vi.fn();
  vi.stubGlobal("scrollTo", scrollTo);
  const frames: FrameRequestCallback[] = [];
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => { frames.push(callback); return frames.length; });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  const originalScrollY = Object.getOwnPropertyDescriptor(window, "scrollY");
  Object.defineProperty(window, "scrollY", { configurable: true, value: 300 });
  const siteHeader = document.createElement("header");
  siteHeader.className = "sticky";
  siteHeader.getBoundingClientRect = vi.fn(() => new DOMRect(0, 0, 360, 150));
  document.body.append(siteHeader);

  try {
    render(<NotificationsCenter notifications={[]} initialReadIds={[]} activityAvailable walletAvailable crewAvailable readAvailable />);
    const heading = screen.getByRole("heading", { name: "Notifications" }).closest("header")!;
    heading.getBoundingClientRect = vi.fn(() => new DOMRect(0, 520, 360, 120));
    while (frames.length) frames.shift()?.(0);
    scrollTo.mockClear();
    window.history.replaceState({}, "", "/account/notifications#favorite-alert-preference");
    fireEvent.click(screen.getByRole("button", { name: /Needs attention0/ }));
    expect(window.location.hash).toBe("#notification-tickets-filters");
    expect(screen.getByText("Nothing needs attention")).toBeTruthy();
    frames.shift()?.(0);
    expect(scrollTo).toHaveBeenCalledWith({ top: 658, behavior: "auto" });

    fireEvent.click(screen.getByRole("button", { name: /Orders0/ }));
    expect(screen.getByText("No order updates")).toBeTruthy();
    frames.shift()?.(0);
    expect(scrollTo).toHaveBeenCalledTimes(2);
  } finally {
    siteHeader.remove();
    if (originalScrollY) Object.defineProperty(window, "scrollY", originalScrollY);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
});

test("overview tickets and every existing notification category keep their destinations", () => {
  const activity = storedActivityFixture();
  render(<NotificationsCenter notifications={buildAccountNotifications(activity, wallet, true)} initialReadIds={[]} activityAvailable walletAvailable crewAvailable readAvailable overview={{ balanceLabel: "$146", fundingEnabled: true, activity }} />);
  expect(screen.getByRole("link", { name: "Add funds" }).getAttribute("href")).toBe("/account/wallet?view=history&panel=funding#add-funds");
  expect(screen.getByRole("link", { name: /Prize Ready: 1/ }).getAttribute("href")).toBe("/account/wallet?reward=samsung-m70h-tv");
  expect(screen.getByRole("link", { name: /Purchase Options: 2/ }).getAttribute("href")).toBe("/account/entries?filter=completion#my-activity-filters");
  fireEvent.click(screen.getByRole("button", { name: /^Your Crew\s*0$/ }));
  expect(screen.getByText("No Crew updates yet.")).toBeTruthy();
});

test("the confirmed-email notification is highlighted without changing its destination", () => {
  const notifications = buildAccountNotifications(storedActivityFixture(), wallet, true);
  render(<NotificationsCenter notifications={notifications} initialReadIds={[]} activityAvailable walletAvailable crewAvailable readAvailable />);
  const email = screen.getByText("Your email is confirmed").closest("article");
  expect(email?.getAttribute("data-emphasis")).toBe("email");
  expect(email?.querySelector("a")?.getAttribute("href")).toBe("/account/security");
  expect(screen.getByText("Funds added to your playable wallet").closest("article")?.hasAttribute("data-emphasis")).toBe(false);
});

test("unavailable data sources are disclosed instead of replaced with samples", () => {
  render(<NotificationsCenter notifications={[]} initialReadIds={[]} activityAvailable={false} walletAvailable={false} crewAvailable={false} readAvailable={false} />);
  expect(screen.getByText(/Some account updates could not be verified/)).toBeTruthy();
  expect(screen.getByText("No notifications")).toBeTruthy();
});

test("a Crew lookup failure is disclosed even when other account data is available", () => {
  render(<NotificationsCenter notifications={[]} initialReadIds={[]} activityAvailable walletAvailable crewAvailable={false} readAvailable />);
  expect(screen.getByText(/Some account updates could not be verified/)).toBeTruthy();
});

test("in-app choices persist and hide only the selected optional updates", async () => {
  const notifications = buildAccountNotifications(storedActivityFixture(), wallet, true);
  render(<NotificationsCenter notifications={notifications} initialReadIds={[]} activityAvailable walletAvailable crewAvailable readAvailable initialAlertPreferences={{}} />);
  fireEvent.click(screen.getByRole("checkbox", { name: "Wallet activity in-app alerts" }));
  await waitFor(() => expect(preferenceMocks.save).toHaveBeenCalledWith("wallet_updates", false));
  await waitFor(() => expect(screen.getByRole("button", { name: /All5/ })).toBeTruthy());
  expect(screen.queryByText("Funds added to your playable wallet")).toBeNull();
  expect(screen.getByText("Your email is confirmed")).toBeTruthy();
});

const invitation: AccountNotification = {
  id: "crew-request-1", category: "crew", title: "Sam wants to join your Crew",
  body: "Approve or decline this request.", meta: "Crew request", href: "/account/crew?tab=requests",
  action: "Review request", visualLabel: "Your Crew", visualValue: "Approval needed",
  tone: "crew", crewRequestId: "33333333-3333-4333-8333-333333333333",
};

test.each([["approve", true, "Approve"], ["decline", false, "Decline"]] as const)("a Crew request links to the requests tab and can %s", async (_label, accept, button) => {
  actionMocks.respond.mockResolvedValue({ ok: true, message: "Request updated." });
  render(<NotificationsCenter notifications={[invitation]} initialReadIds={[]} activityAvailable walletAvailable crewAvailable readAvailable />);
  expect(screen.getByRole("link", { name: /Review request/ }).getAttribute("href")).toBe("/account/crew?tab=requests");
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: button })); });
  await waitFor(() => expect(actionMocks.respond).toHaveBeenCalledWith(invitation.crewRequestId, accept));
  await waitFor(() => expect(actionMocks.refresh).toHaveBeenCalledTimes(1));
});

test.each([["Approve", true], ["Decline", false]] as const)("a connection loss during %s preserves the card and checks status before another response", async (button, accept) => {
  actionMocks.respond.mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce({ ok: true, message: "Request updated." });
  actionMocks.requestStatus.mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce("pending");
  render(<NotificationsCenter notifications={[invitation]} initialReadIds={[]} activityAvailable walletAvailable crewAvailable readAvailable />);

  await act(async () => { fireEvent.click(screen.getByRole("button", { name: button })); });
  const card = within(screen.getByRole("heading", { name: invitation.title }).closest("article")!);
  expect((await card.findByRole("alert")).textContent).toContain("Check the request status");
  expect(screen.getByRole("heading", { name: "Notifications" })).toBeTruthy();
  expect(card.queryByRole("button", { name: "Approve" })).toBeNull();
  expect(card.queryByRole("button", { name: "Decline" })).toBeNull();

  await act(async () => { fireEvent.click(card.getByRole("button", { name: "Check request status" })); });
  expect(await card.findByText(/Check your connection/)).toBeTruthy();
  await act(async () => { fireEvent.click(card.getByRole("button", { name: "Check request status" })); });
  expect(await card.findByText(/This request is still pending/)).toBeTruthy();
  expect(actionMocks.requestStatus).toHaveBeenNthCalledWith(2, invitation.crewRequestId);
  expect(actionMocks.respond).toHaveBeenCalledExactlyOnceWith(invitation.crewRequestId, accept);

  await act(async () => { fireEvent.click(card.getByRole("button", { name: button })); });
  expect(await screen.findByText("Request updated.")).toBeTruthy();
  expect(actionMocks.respond).toHaveBeenNthCalledWith(2, invitation.crewRequestId, accept);
  expect(actionMocks.refresh).toHaveBeenCalledTimes(1);
});

test.each([["accepted", "approved"], ["declined", "declined"]] as const)("a lost response that already committed as %s never sends another write", async (status, label) => {
  actionMocks.respond.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  actionMocks.requestStatus.mockResolvedValueOnce(status);
  render(<NotificationsCenter notifications={[invitation]} initialReadIds={[]} activityAvailable walletAvailable crewAvailable readAvailable />);

  await act(async () => { fireEvent.click(screen.getByRole("button", { name: status === "accepted" ? "Approve" : "Decline" })); });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Check request status" })); });
  expect(await screen.findByText(`This Crew request was already ${label}.`)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Decline" })).toBeNull();
  expect(actionMocks.respond).toHaveBeenCalledTimes(1);
  expect(actionMocks.refresh).toHaveBeenCalledTimes(1);
});

test("read status survives a return visit when loaded from the account record", async () => {
  const notifications = buildAccountNotifications(storedActivityFixture(), wallet, true);
  const first = render(<NotificationsCenter notifications={notifications} initialReadIds={[]} activityAvailable walletAvailable crewAvailable readAvailable />);
  fireEvent.click(screen.getByRole("button", { name: "Mark all as read" }));
  await waitFor(() => expect(readMocks.mark).toHaveBeenCalledWith(notifications.map((notification) => notification.id)));
  await readMocks.mark.mock.results[0].value;
  first.unmount();
  render(<NotificationsCenter notifications={notifications} initialReadIds={notifications.map((notification) => notification.id)} activityAvailable walletAvailable crewAvailable readAvailable />);
  expect((screen.getByRole("button", { name: "Mark all as read" }) as HTMLButtonElement).disabled).toBe(true);
  expect(document.querySelectorAll('[data-read="true"]')).toHaveLength(notifications.length);
});

test("a failed save restores unread status and explains the failure", async () => {
  readMocks.mark.mockResolvedValue({ ok: false, message: "Read status could not be saved." });
  const notifications = buildAccountNotifications(storedActivityFixture(), wallet, true);
  render(<NotificationsCenter notifications={notifications} initialReadIds={[]} activityAvailable walletAvailable crewAvailable readAvailable />);
  fireEvent.click(screen.getByRole("button", { name: "Mark all as read" }));
  expect(await screen.findAllByText("Read status could not be saved.")).toHaveLength(1);
  await waitFor(() => expect((screen.getByRole("button", { name: "Mark all as read" }) as HTMLButtonElement).disabled).toBe(false));
  await waitFor(() => expect(document.querySelectorAll('[data-read="true"]')).toHaveLength(0));
});

test("following an unread notification also saves its status", async () => {
  const notifications = buildAccountNotifications(storedActivityFixture(), wallet, true);
  const reward = notifications.find((notification) => notification.action === "Claim reward")!;
  render(<NotificationsCenter notifications={[reward]} initialReadIds={[]} activityAvailable walletAvailable crewAvailable readAvailable />);
  fireEvent.click(screen.getByRole("link", { name: /Claim reward/ }));
  await waitFor(() => expect(readMocks.mark).toHaveBeenCalledWith([reward.id]));
  await waitFor(() => expect(actionMocks.push).toHaveBeenCalledWith(`${reward.href}&alerts=all&notice=${reward.id}`));
});

test("a slow read receipt never delays opening the exact notification destination", async () => {
  let finish!: (value: unknown) => void;
  readMocks.mark.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const reward = buildAccountNotifications(storedActivityFixture(), wallet, true)[0];
  render(<NotificationsCenter notifications={[reward]} initialReadIds={[]} activityAvailable walletAvailable crewAvailable readAvailable />);
  fireEvent.click(screen.getByRole("link", { name: reward.action }));
  expect(actionMocks.push).toHaveBeenCalledWith(`${reward.href}&alerts=all&notice=${reward.id}`);
  expect(readMocks.mark).toHaveBeenCalledWith([reward.id]);
  await act(async () => finish({ ok: true, message: "Saved" }));
  expect(actionMocks.push).toHaveBeenCalledTimes(1);
});

test("opening a notification in another tab leaves normal link behavior intact", () => {
  const reward = buildAccountNotifications(storedActivityFixture(), wallet, true)[0];
  render(<NotificationsCenter notifications={[reward]} initialReadIds={[]} activityAvailable walletAvailable crewAvailable readAvailable />);
  const link = screen.getByRole("link", { name: reward.action });
  expect(link.getAttribute("href")).toBe(`${reward.href}&alerts=all&notice=${reward.id}`);
  fireEvent.click(link, { ctrlKey: true });
  expect(actionMocks.push).not.toHaveBeenCalled();
  expect(readMocks.mark).not.toHaveBeenCalled();
});

test("a failed read receipt never blocks opening the reward", async () => {
  readMocks.mark.mockRejectedValue(new Error("offline"));
  const reward = buildAccountNotifications(storedActivityFixture(), wallet, true)[0];
  render(<NotificationsCenter notifications={[reward]} initialReadIds={[]} activityAvailable walletAvailable crewAvailable readAvailable />);
  fireEvent.click(screen.getByRole("link", { name: /Claim reward/ }));
  await waitFor(() => expect(actionMocks.push).toHaveBeenCalledWith(`${reward.href}&alerts=all&notice=${reward.id}`));
  await waitFor(() => expect(document.querySelector('[data-read="false"]')).not.toBeNull());
});

function openEntries(count: number): AccountNotification[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `active-${index}`, entryId: `entry-${index}`, itemSlug: "bundle", itemTitle: "Gift-card bundle",
    title: "Gift-card bundle is still open", body: "Your $1 entry is still active. We’ll keep the latest status here.",
    meta: "Entry recorded", href: `/account/entries/entry-${index}`, action: "See My Entry", category: "activity", tone: "active",
    preferenceKey: "pool_progress",
  }));
}

test("a stack expands every entry without marking it read, and follows only the selected entry", async () => {
  const entries = openEntries(3);
  render(<NotificationsCenter notifications={entries} initialReadIds={[entries[0].id]} activityAvailable walletAvailable crewAvailable readAvailable />);
  expect(screen.getAllByRole("article")).toHaveLength(1);
  expect(screen.getByRole("button", { name: /All3/ })).toBeTruthy();
  const expand = screen.getByRole("button", { name: "See all 3 entries for Gift-card bundle" });
  expect(expand.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(expand);
  expect(readMocks.mark).not.toHaveBeenCalled();
  const list = screen.getByRole("list", { name: "Entries for Gift-card bundle" });
  expect(list.id).toBe(expand.getAttribute("aria-controls"));
  expect(within(list).getAllByRole("listitem")).toHaveLength(3);
  entries.forEach((entry, index) => expect(screen.getByRole("link", { name: `See entry ${index + 1} for Gift-card bundle` }).getAttribute("href")).toBe(entry.href));
  const secondEntry = screen.getByRole("link", { name: "See entry 2 for Gift-card bundle" });
  expect(secondEntry.hasAttribute("data-demo-journey-link")).toBe(true);
  fireEvent.click(secondEntry);
  await waitFor(() => expect(readMocks.mark).toHaveBeenCalledWith([entries[1].id]));
  await waitFor(() => expect(actionMocks.push).toHaveBeenCalledWith(entries[1].href));
  expect(screen.getByRole("article").getAttribute("data-read")).toBe("false");
  fireEvent.click(screen.getByRole("button", { name: "Collapse entries for Gift-card bundle" }));
  expect(screen.queryByRole("list", { name: "Entries for Gift-card bundle" })).toBeNull();
});

test("mark all read includes collapsed entries and updates their stack marker", async () => {
  const entries = openEntries(5);
  render(<NotificationsCenter notifications={entries} initialReadIds={[entries[0].id]} activityAvailable walletAvailable crewAvailable readAvailable />);
  fireEvent.click(screen.getByRole("button", { name: "Mark all as read" }));
  await waitFor(() => expect(readMocks.mark).toHaveBeenCalledWith(entries.slice(1).map(item => item.id)));
  expect(screen.getByRole("article").getAttribute("data-read")).toBe("true");
});

test("stack numbers use saved entry order even when activity arrives newest first", async () => {
  const state = storedActivityFixture();
  const product = state.activity[0];
  const ids = ["a", "b", "c", "d", "e"].map(char => `ent_${char.repeat(32)}`);
  const dates = ["2026-10-23T21:48:00Z", "2026-10-23T21:48:00Z", "2026-10-24T12:00:00Z", "invalid", null];
  state.activity = ids.map((entryId, index) => ({ ...product, entryId, enteredAt: dates[index] })).reverse();
  const notifications = buildAccountNotifications(state, null, true);
  render(<NotificationsCenter notifications={notifications} initialReadIds={[]} activityAvailable walletAvailable crewAvailable readAvailable />);
  fireEvent.click(screen.getByRole("button", { name: `See all 5 entries for ${product.title}` }));
  ids.forEach((id, index) => expect(screen.getByRole("link", { name: `See entry ${index + 1} for ${product.title}` }).getAttribute("href")).toBe(`/account/entries/${id}?alerts=all&notice=active-${id}`));
  fireEvent.click(screen.getByRole("link", { name: `See entry 2 for ${product.title}` }));
  await waitFor(() => expect(readMocks.mark).toHaveBeenCalledWith([`active-${ids[1]}`]));
  await waitFor(() => expect(actionMocks.push).toHaveBeenCalledWith(`/account/entries/${ids[1]}?alerts=all&notice=active-${ids[1]}`));
});

test("show more reveals the remaining records and filters retain their full counts", async () => {
  const transactions = Array.from({ length: 15 }, (_, index): AccountNotification => ({
    id: `wallet-${index}`, category: "activity", tone: "wallet", title: `Transaction ${index}`, body: "Funds posted.",
    meta: "Wallet activity", href: `/account/wallet?transaction=${index}`, action: "View transaction",
  }));
  render(<NotificationsCenter notifications={transactions} initialReadIds={[]} activityAvailable walletAvailable crewAvailable readAvailable />);
  expect(screen.getAllByRole("article")).toHaveLength(12);
  expect(screen.getByRole("button", { name: /All15/ })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Mark all as read" }));
  await waitFor(() => expect(readMocks.mark).toHaveBeenCalledWith(transactions.map(item => item.id)));
  fireEvent.click(screen.getByRole("button", { name: /See more updates/ }));
  expect(screen.getAllByRole("article")).toHaveLength(15);
  expect(screen.queryByRole("button", { name: /See more updates/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(screen.getAllByRole("article")).toHaveLength(12);
  fireEvent.click(screen.getByRole("button", { name: /See more updates/ }));
  fireEvent.click(screen.getByRole("button", { name: /Activity15/ }));
  expect(screen.getAllByRole("article")).toHaveLength(12);
});

test("following more notifications expands and collapses the same rows without reading them", () => {
  const notifications = Array.from({ length: 29 }, (_, index): AccountNotification => ({
    id: `wallet-${index}`, category: "activity", tone: "wallet", title: `Transaction ${index}`,
    body: "Funds posted.", meta: "Wallet activity", href: "/account/wallet", action: "View transaction",
  }));
  const { container } = render(<PersonalDemoSession active><NotificationsCenter notifications={notifications} initialReadIds={[]}
    activityAvailable walletAvailable crewAvailable readAvailable /></PersonalDemoSession>);
  const detail = () => container.querySelector("[data-demo-page-detail]")?.getAttribute("data-demo-page-detail");
  const follow = (pages: number) => act(() => { window.dispatchEvent(new CustomEvent("zl-demo-follow-page-detail", { detail: "groups:~" + pages })); });
  fireEvent.click(screen.getByRole("button", { name: /See more updates/ }));
  expect(detail()).toBe("groups:~2");
  follow(3);
  expect(screen.getAllByRole("article")).toHaveLength(29);
  expect(document.activeElement).toBe(screen.getAllByRole("article")[24]);
  follow(1);
  expect(screen.getAllByRole("article")).toHaveLength(12);
  expect(readMocks.mark).not.toHaveBeenCalled();
});

test("expanded notifications append to the page and the bottom read button saves every update", async () => {
  const transactions = Array.from({ length: 26 }, (_, index): AccountNotification => ({
    id: `wallet-${index}`, category: "activity", tone: "wallet", title: `Transaction ${index}`, body: "Funds posted.",
    meta: "Wallet activity", href: `/account/wallet?transaction=${index}`, action: "View transaction",
  }));
  render(<NotificationsCenter notifications={transactions} initialReadIds={[]} activityAvailable walletAvailable crewAvailable readAvailable />);
  fireEvent.click(screen.getByRole("button", { name: /See more updates/ }));
  expect(screen.getAllByRole("article")).toHaveLength(24);
  fireEvent.click(screen.getByRole("button", { name: /See more updates/ }));
  expect(screen.getAllByRole("article")).toHaveLength(26);
  expect(document.activeElement).toBe(screen.getAllByRole("article")[24]);
  expect(document.getElementById("notification-tickets")?.style.maxHeight).toBe("");
  const bottomRead = screen.getByRole("button", { name: "Mark All as Read" });
  const close = screen.getByRole("button", { name: "Close" });
  expect(bottomRead.compareDocumentPosition(close) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(bottomRead);
  await waitFor(() => expect(readMocks.mark).toHaveBeenCalledWith(transactions.map(item => item.id)));
  await waitFor(() => expect((screen.getByRole("button", { name: "Mark All as Read" }) as HTMLButtonElement).disabled).toBe(true));
  fireEvent.click(close);
  expect(screen.getAllByRole("article")).toHaveLength(12);
});

const attentionFixtures: AccountNotification[] = [
  { id: "claim-unread", category: "action", title: "Reward waiting to be claimed", body: "Claim your reward.", meta: "$100", href: "/account/wallet?rewardId=one", action: "Claim reward", tone: "reward" },
  { id: "offer-read", category: "action", title: "Offer still available", body: "Complete your offer.", meta: "$99", href: "/account/purchase-options/example", action: "View purchase option", tone: "completion" },
  { id: "deposit-unread", category: "activity", title: "Your deposit posted", body: "$25 added.", meta: "$25", href: "/account/wallet?transaction=deposit", action: "View transaction", tone: "wallet" },
  { id: "order-unread", category: "orders", title: "Gift card issued", body: "Ready to use.", meta: "$100", href: "/account/wallet?rewardId=two", action: "Open gift card", tone: "reward" },
  { id: "old-read", category: "account", title: "Old account update", body: "Already read.", meta: "Account", href: "/account/profile", action: "View profile", tone: "account" },
];
function renderAttention(initialFilter: "all" | "action" = "action") {
  return render(<NotificationsCenter notifications={attentionFixtures} initialReadIds={["offer-read", "old-read"]} initialFilter={initialFilter} activityAvailable walletAvailable crewAvailable readAvailable />);
}

test("Needs attention includes unread updates once and keeps existing category and destination buttons", () => {
  renderAttention("all");
  expect(screen.queryByRole("button", { name: /^Unread/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /2 actions needed · 3 unread updates/ }));
  const list = screen.getByRole("region", { name: "Needs attention notifications" });
  expect(within(list).getAllByRole("article")).toHaveLength(4);
  expect(screen.getByRole("button", { name: "Needs attention4" }).getAttribute("aria-pressed")).toBe("true");
  expect(within(list).queryByText("Old account update")).toBeNull();
  expect(within(list).getAllByText("Unread")).toHaveLength(3);
  expect(within(list).getByRole("link", { name: /Claim reward/ }).getAttribute("href")).toBe(attentionFixtures[0].href);
  expect(within(list).getByRole("link", { name: /Open gift card/ }).getAttribute("href")).toBe(attentionFixtures[3].href);
  fireEvent.click(screen.getByRole("button", { name: "Orders1" }));
  expect(screen.getByRole("region", { name: "Orders notifications" }).querySelectorAll("article")).toHaveLength(1);
});

test("reading an informational update removes it from attention but retains it under All", async () => {
  renderAttention();
  fireEvent.click(screen.getByRole("link", { name: /View transaction/ }));
  await waitFor(() => expect(readMocks.mark).toHaveBeenCalledWith(["deposit-unread"]));
  expect(actionMocks.push).toHaveBeenCalledWith(`${attentionFixtures[2].href}&alerts=action&notice=${attentionFixtures[2].id}`);
  expect(screen.queryByText("Your deposit posted")).toBeNull();
  expect(screen.getByRole("button", { name: "Needs attention3" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "All5" }));
  expect(screen.getByText("Your deposit posted").closest("article")?.getAttribute("data-read")).toBe("true");
});

test("reading a reward or marking all read does not hide outstanding actions", async () => {
  renderAttention();
  fireEvent.click(screen.getByRole("link", { name: /Claim reward/ }));
  await waitFor(() => expect(readMocks.mark).toHaveBeenCalledWith(["claim-unread"]));
  expect(screen.getByText("Reward waiting to be claimed").closest("article")?.getAttribute("data-read")).toBe("true");
  expect(screen.getByRole("button", { name: "Needs attention4" })).toBeTruthy();
  await waitFor(() => expect((screen.getByRole("button", { name: "Mark all as read" }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole("button", { name: "Mark all as read" }));
  await waitFor(() => expect(readMocks.mark).toHaveBeenCalledWith(["deposit-unread", "order-unread"]));
  expect(screen.getByRole("button", { name: "Needs attention2" })).toBeTruthy();
  expect(screen.getByRole("link", { name: /Claim reward/ })).toBeTruthy();
  expect(screen.getByRole("link", { name: /View purchase option/ })).toBeTruthy();
  expect(screen.queryByText("Unread")).toBeNull();
});

test("failed read persistence restores the unread update to Needs attention", async () => {
  readMocks.mark.mockResolvedValueOnce({ ok: false, message: "Read status could not be saved." });
  renderAttention();
  fireEvent.click(screen.getByRole("link", { name: /View transaction/ }));
  await waitFor(() => expect(readMocks.mark).toHaveBeenCalledWith(["deposit-unread"]));
  await waitFor(() => expect(screen.getByText("Your deposit posted").closest("article")?.getAttribute("data-read")).toBe("false"));
  expect(screen.getByRole("button", { name: "Needs attention4" })).toBeTruthy();
});
