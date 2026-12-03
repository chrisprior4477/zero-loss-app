import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import Link from "next/link";
import { DesktopHeaderSearchFallback } from "./DesktopHeaderSearch";
import { PersonalDemo } from "./PersonalDemo";
import { keepSharedSearchFocusOffline, PersonalDemoSession } from "./PersonalDemoSession";
import { SharedDemoView } from "./SharedDemoView";
import { DEMO_FUNDING_CONTINUATION, entrySelectionMark, FOLLOW_ENTRY_SELECTION, SHARED_ENTRY_SELECTION, SHARED_SHOPPING_DESTINATION, sharedDestination, type DemoView, type ViewMessage } from "@/lib/personal-demo/shared-view";
import { resumeIncoming, watchIncomingInvitations } from "@/lib/personal-demo/incoming-invite";
import { clearShoppingHandoff, startShoppingHandoff } from "@/lib/personal-demo/shopping-handoff";

const { router } = vi.hoisted(() => ({ router: { refresh: vi.fn(), replace: vi.fn(), push: vi.fn() } }));
vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => router }));

function nextHistoryReturn() {
  return new Promise<void>(resolve => window.addEventListener("popstate", () => resolve(), { once: true }));
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  history.replaceState({}, "", "/");
  vi.unstubAllGlobals();
});

test("a personal text arriving during initial wallet setup survives the router restoring the bare homepage", async () => {
  const token = "9".repeat(64) + "." + "a".repeat(64);
  const stop = watchIncomingInvitations();
  history.pushState({}, "", "/#demo-invite=" + token);
  fireEvent(window, new Event("hashchange"));
  history.replaceState({}, "", "/");
  expect(resumeIncoming()).toBe(token);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal("fetch", vi.fn(async (_: string, init: RequestInit) => Response.json(
    JSON.parse(String(init.body)).action === "inspect" ? { sharedCode: "4567" } : { code: "1234", guest: false, guests: 0, balance: 0 },
  )));
  render(<PersonalDemo hasDemoAccount />);
  await screen.findByRole("heading", { name: "Join demo 4567?" });
  expect(location.hash).toBe("#demo-invite=" + token);
  history.replaceState(history.state, "", "/");
  fireEvent(window, new Event("focus"));
  await waitFor(() => expect(location.hash).toBe("#demo-invite=" + token));
  fireEvent.click(screen.getByRole("button", { name: "Close demo tools" }));
  expect(resumeIncoming()).toBe("");
  expect(location.hash).toBe("");
  stop();
});

test("a recovered connection clears its error and a paired owner's completed sharing decision closes the review", async () => {
  let sharing = true;
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const fetchDemo = vi.fn().mockRejectedValueOnce(new Error("Connection interrupted")).mockImplementation(async () =>
    Response.json({ code: "4827", guest: false, guests: sharing ? 1 : 0, paired: true, sharing, balance: 1200,
      pending: null, waiting: false, notice: null, revision: null, activityRevision: null, view: null }));
  vi.stubGlobal("fetch", fetchDemo);
  render(<PersonalDemo hasDemoAccount />);
  expect((await screen.findByRole("alert")).textContent).toContain("Connection interrupted");
  fireEvent(window, new Event("online"));
  await screen.findByRole("button", { name: "End guest sharing" });
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "End guest sharing" }));
  expect(screen.getByRole("button", { name: "Keep sharing" })).toBeTruthy();
  sharing = false;
  fireEvent(window, new Event("focus"));
  await screen.findByText("Guest sharing ended.");
  expect(screen.queryByRole("button", { name: "End sharing" })).toBeNull();
  expect(screen.getByRole("button", { name: /Share my demo with a friend/ })).toBeTruthy();
});

test.each(["guest", "paired"])("an earlier departure leaves the newer %s visit available on this device", async role => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let version = 1;
  const commands: string[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const { action, value } = JSON.parse(String(init.body));
    const departing = action === "leave" || action === "home";
    if (departing) {
      commands.push(value);
      version++;
    }
    return Response.json({ code: version === 3 ? "1111" : "4827", membershipId: "4827:" + version,
      membershipChanged: departing && version === 2, guest: role === "guest" && version < 3,
      canReturnHome: role === "paired" && version < 3, guests: 0, balance: 0 });
  });
  const previous = render(<PersonalDemo hasDemoAccount />);
  fireEvent.click(await screen.findByRole("button", { name: /demo · 4827/i }));
  const label = role === "guest" ? "Start my own demo" : "Return to my original demo";
  fireEvent.click(screen.getByRole("button", { name: label }));
  await screen.findByText("This device is now using demo 4827.");
  router.refresh.mockClear();
  fireEvent.click(screen.getByRole("button", { name: label }));
  await waitFor(() => expect(document.body.inert).toBe(true));
  expect(router.refresh).not.toHaveBeenCalled();
  expect(commands).toEqual(["4827:1", "4827:2"]);
  expect(history.state?.["zeroLossDialog-personal-demo-tools"]).toBeUndefined();
  previous.unmount();
  document.body.inert = false;
  render(<PersonalDemo hasDemoAccount />);
  await screen.findByRole("button", { name: "Demo · 1111" });
  await screen.findByText(/back in your own demo · 1111/);
});

test.each(["review", "confirm", "clipboard"])("replacing an invitation in another tab keeps the new guest connected during %s", async journey => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let sharingId = "initial";
  const submitted: string[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const { action, value } = JSON.parse(String(init.body));
    if (action === "revoke") {
      submitted.push(value);
      sharingId = "renewed";
    }
    return Response.json({ code: "4827", guest: false, guests: 1, sharing: true, sharingId, balance: 0,
      token: action === "share" ? "a".repeat(64) + "." + "b".repeat(64) : undefined,
      sharedCode: action === "inspect" ? "4827" : undefined });
  });
  render(<PersonalDemo hasDemoAccount />);
  if (journey === "clipboard") {
    fireEvent.click(await screen.findByRole("button", { name: "Try together" }));
    fireEvent.click(screen.getByRole("button", { name: /Copy demo link/ }));
    await screen.findByRole("textbox", { name: "Link to copy" });
  } else {
    fireEvent.click(await screen.findByRole("button", { name: /Demo · 4827/ }));
    fireEvent.click(screen.getByRole("button", { name: "End guest sharing" }));
    expect(await screen.findByRole("button", { name: "End sharing" })).toBeTruthy();
  }
  if (journey === "confirm") fireEvent.click(screen.getByRole("button", { name: "End sharing" }));
  else {
    sharingId = "renewed";
    fireEvent(window, new Event("focus"));
  }
  if (journey === "clipboard") {
    await screen.findByText(/Your copied demo link has expired/);
    expect(screen.queryByRole("textbox", { name: "Link to copy" })).toBeNull();
  } else {
    await screen.findByText("Your earlier link ended. Your new sharing link is active.");
    expect(screen.getByRole("button", { name: "End guest sharing" })).toBeTruthy();
  }
  expect(submitted).toEqual(journey === "confirm" ? ["initial"] : []);
  const closed = nextHistoryReturn();
  fireEvent.click(screen.getByRole("button", { name: "Close demo tools" }));
  await act(() => closed);
});

test.each([false, true])("an acknowledged removal closes the old notice even when its response is lost or another tab dismissed it (lost reply %s)", async lostReply => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let acknowledged = false;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    if (JSON.parse(String(init.body)).action === "ack") {
      acknowledged = true;
      throw new TypeError("Failed to fetch");
    }
    return Response.json({ code: "1111", guest: false, guests: 0, balance: 0,
      notice: acknowledged ? null : { kind: "ended", code: "2222", balance: 500 } });
  }));
  render(<PersonalDemo hasDemoAccount />);
  const proceed = await screen.findByRole("button", { name: "Start my own demo" });
  proceed.focus();
  if (lostReply) {
    fireEvent.click(proceed);
    await screen.findByRole("alert");
  } else acknowledged = true;
  fireEvent(window, new Event("focus"));
  await waitFor(() => expect(screen.queryByRole("heading", { name: "Your friend ended sharing" })).toBeNull());
  expect(screen.queryByRole("alert")).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: /Demo · 1111/ }));
  fireEvent.click(document.activeElement!);
  expect(screen.getByRole("heading", { name: "Demo tools" })).toBeTruthy();
});

test.each(["delayed", "offline", "reconnecting"])("closing a disconnection notice frees my tools while its acknowledgement is %s", async connection => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let notice = { kind: "ended", code: "2222", balance: 500, id: "first-" + connection };
  const receipts: unknown[] = [];
  let release!: () => void;
  const delayed = new Promise<void>(resolve => { release = resolve; });
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const { action, value } = JSON.parse(String(init.body));
    if (action === "ack") {
      receipts.push(JSON.parse(value));
      if (receipts.length === 1 && connection !== "delayed") throw new TypeError("Offline");
      await delayed;
    }
    return Response.json({ code: "1111", guest: false, guests: 0, balance: 0, notice });
  });
  render(<PersonalDemo hasDemoAccount />);
  await screen.findByRole("heading", { name: "Your friend ended sharing" });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Close demo tools" })));
  if (connection === "reconnecting") {
    fireEvent(window, new Event("online"));
    await waitFor(() => expect(receipts).toHaveLength(2));
  }
  fireEvent.click(screen.getByRole("button", { name: /Demo · 1111/ }));
  await screen.findByRole("heading", { name: "Demo tools" });
  expect(receipts).toEqual(connection === "delayed" ? [notice] : [notice, notice]);
  notice = { ...notice, id: "second-" + connection };
  const menuClosed = nextHistoryReturn();
  fireEvent(window, new Event("focus"));
  await screen.findByRole("heading", { name: "Your friend ended sharing" });
  await act(() => menuClosed);
  await act(async () => release());
  expect(screen.getByRole("heading", { name: "Your friend ended sharing" })).toBeTruthy();
});

test("the guest can reopen their tools as soon as their own wallet header mounts after a disconnection", async () => {
  const notice = { id: "header-remount", kind: "ended", code: "2222", balance: 500 };
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let acknowledgements = 0;
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    if (JSON.parse(String(init.body)).action === "ack") {
      acknowledgements++;
      throw new TypeError("Offline");
    }
    return Response.json({ code: "1111", guest: false, guests: 0, balance: 0, notice });
  });
  const guestHeader = render(<PersonalDemo hasDemoAccount />);
  await screen.findByRole("heading", { name: "Your friend ended sharing" });
  fireEvent.click(screen.getByRole("button", { name: "Close demo tools" }));
  guestHeader.unmount();
  render(<PersonalDemo hasDemoAccount />);
  fireEvent.click(await screen.findByRole("button", { name: /Demo · 1111/ }));
  await screen.findByRole("heading", { name: "Demo tools" });
  expect(acknowledgements).toBeGreaterThanOrEqual(2);
  const closed = nextHistoryReturn();
  fireEvent.click(screen.getByRole("button", { name: "Close demo tools" }));
  await act(() => closed);
  sessionStorage.removeItem("zl-dismissed-demo-disconnection");
});

test.each([false, true])("keeping my wallet from a new invitation also dismisses my previous disconnection (retry %s)", async retry => {
  history.replaceState({}, "", "/#demo-invite=" + "b".repeat(64) + "." + "c".repeat(64));
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let acknowledged = false;
  let attempts = 0;
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const { action } = JSON.parse(String(init.body));
    if (action === "inspect") return Response.json({ sharedCode: "2222" });
    if (action === "ack") {
      attempts++;
      if (retry && attempts === 1) throw new TypeError("Failed to fetch");
      acknowledged = true;
    }
    return Response.json({ code: "1111", guest: false, guests: 0, balance: 0,
      notice: acknowledged ? null : { kind: "ended", code: "2222", balance: 500 } });
  });
  const previous = render(<PersonalDemo hasDemoAccount />);
  await screen.findByRole("heading", { name: "Join demo 2222?" });
  const stay = screen.getByRole("button", { name: "Start my own demo" });
  fireEvent.click(stay);
  if (retry) {
    await screen.findByRole("alert");
    expect(location.hash).toContain("demo-invite");
    fireEvent.click(stay);
  }
  await screen.findByText("Your own demo is ready.");
  expect(acknowledged).toBe(true);
  expect(location.hash).toBe("");
  const closed = nextHistoryReturn();
  fireEvent.click(screen.getByRole("button", { name: "Close demo tools" }));
  await act(() => closed);
  previous.unmount();
  render(<PersonalDemo hasDemoAccount />);
  await screen.findByRole("button", { name: /Demo · 1111/ });
  expect(screen.queryByRole("heading", { name: "Your friend ended sharing" })).toBeNull();
});

test("first-visit demo controls become interactive after the wallet shell can keep them open", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ code: "4827", guest: false, guests: 0, balance: 0 })));
  let finish!: () => void;
  router.refresh.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
  const first = render(<PersonalDemo hasDemoAccount={false} />);
  await waitFor(() => expect(finish).toBeTypeOf("function"));
  expect(document.querySelector("[data-demo-wallet-starting]")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Try together" })).toBeNull();
  expect(screen.queryByRole("button", { name: /Demo · 4827/ })).toBeNull();
  first.unmount();
  await act(async () => finish());
  render(<PersonalDemo hasDemoAccount />);
  fireEvent.click(await screen.findByRole("button", { name: /Demo · 4827/ }));
  expect(screen.getByRole("heading", { name: "Demo tools" })).toBeTruthy();
});

test.each(["forward", "reload", "changed wallet", "new decision"])("revisiting a shopping page restores its Try together tools only in the same demo (%s)", async trip => {
  let wallet = "4827";
  let request: string | null = null;
  const commands: string[] = [];
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    commands.push(JSON.parse(String(init.body)).action);
    return Response.json({ code: wallet, balance: 0, guest: false, pending: request });
  }));
  history.replaceState({}, "", "/items/test-prize");
  const first = render(<PersonalDemo hasDemoAccount />);
  fireEvent.click(await screen.findByRole("button", { name: "Try together" }));
  const heading = "Try Zero Loss together";
  expect(screen.getByRole("heading", { name: heading })).toBeTruthy();
  const entry = history.state;
  await act(async () => { const done = nextHistoryReturn(); history.back(); await done; });
  expect(screen.queryByRole("heading", { name: heading })).toBeNull();
  if (trip === "forward") {
    await act(async () => { const done = nextHistoryReturn(); history.forward(); await done; });
  } else {
    first.unmount();
    if (trip === "changed wallet") wallet = "7421";
    if (trip === "new decision") request = "aaaaaaa1-1111-4111-8111-111111111111";
    history.pushState(entry, "", "/items/test-prize");
    render(<PersonalDemo hasDemoAccount />);
    await screen.findByRole("button", { name: new RegExp("Demo · " + wallet) });
  }
  if (trip === "changed wallet" || trip === "new decision") {
    expect(screen.queryByRole("heading", { name: heading })).toBeNull();
    if (request) expect(screen.getByRole("button", { name: "Connect device" })).toBeTruthy();
  } else expect(screen.getByRole("heading", { name: heading })).toBeTruthy();
  expect(commands.every(action => action === "start" || action === "state")).toBe(true);
});

test.each([
  ["Try together", "Try Zero Loss together", "/items/spin-bike", "/", "push"],
  ["Demo · 4827", "Demo tools", "/browse?q=Sony", "/browse?q=TV", "push"],
  ["Try together", "Try Zero Loss together", "/browse#one", "/browse#two", "replace"],
])("a friend can navigate under %s and Back still closes only the tools (%s, %s → %s)", async (button, heading, start, destination, method) => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ code: "4827", guest: false, guests: 0, balance: 0 })));
  history.replaceState({}, "", start);
  const page = render(<PersonalDemo hasDemoAccount />);
  fireEvent.click(await screen.findByRole("button", { name: button }));
  if (method === "replace") history.replaceState(history.state, "", destination);
  else history.pushState({}, "", destination);
  page.rerender(<PersonalDemo hasDemoAccount />);
  expect(screen.getByRole("heading", { name: heading })).toBeTruthy();
  expect(history.state?.demoToolsPage?.path).toBe(location.pathname + location.search);
  await act(async () => { const done = nextHistoryReturn(); history.back(); await done; });
  expect(location.pathname + location.search + location.hash).toBe(destination);
  expect(screen.queryByRole("heading", { name: heading })).toBeNull();
  await act(async () => { const done = nextHistoryReturn(); history.forward(); await done; });
  expect(screen.getByRole("heading", { name: heading })).toBeTruthy();
});

test.each(["Keep sharing", "browser Back", "Escape", "Enter"])("closing the end-sharing decision with %s resumes the friend's new page", async dismissal => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let view = { seq: 8, source: "friends-phone", surface: "page", url: "/", mark: "", x: 500, y: 500 };
  const actions: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    actions.push(JSON.parse(String(init.body)).action);
    return Response.json({ code: "4827", guest: false, guests: 1, sharing: true, balance: 0, view });
  }));
  const listeners = vi.spyOn(document, "addEventListener");
  render(<PersonalDemo hasDemoAccount />);
  await screen.findByRole("button", { name: "Demo · 4827" });
  const key = await waitFor(() => {
    const listener = listeners.mock.calls.findLast(([type, , capture]) => type === "keydown" && capture === true)?.[1];
    expect(listener).toBeTypeOf("function");
    return listener as EventListener;
  });
  listeners.mockRestore();
  if (!screen.queryByRole("button", { name: "End guest sharing" })) fireEvent.click(screen.getByRole("button", { name: "Demo · 4827" }));
  fireEvent.click(await screen.findByRole("button", { name: "End guest sharing" }));
  await screen.findByRole("button", { name: "Keep sharing" });
  view = { ...view, seq: 9, url: "/browse" };
  await act(async () => { fireEvent(window, new Event("focus")); });
  // Allow the shared view to receive the friend's move while this decision is open.
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 400)); });
  expect(router.push).not.toHaveBeenCalledWith("/browse");
  const keepSharing = screen.getByRole("button", { name: "Keep sharing" });
  if (dismissal === "browser Back") await act(async () => { const done = nextHistoryReturn(); history.back(); await done; });
  else {
    if (dismissal !== "Keep sharing") key.call(document, { isTrusted: true, key: dismissal,
      target: dismissal === "Escape" ? document.body : keepSharing } as unknown as KeyboardEvent);
    if (dismissal === "Escape") fireEvent.keyDown(document.body, { key: "Escape" });
    else fireEvent.click(keepSharing);
  }
  await waitFor(() => expect(router.push).toHaveBeenCalledWith("/browse"));
  expect(actions).not.toContain("revoke");
});

test("a history return during a private device decision preserves the page the guest selected", async () => {
  const send = vi.fn();
  const original: DemoView = { seq: 4, source: "guest", url: "/", surface: "page", mark: "", x: 500, y: 500 };
  const chosen = { ...original, seq: 5, url: "/browse" };
  const page = (paused: boolean, view: DemoView) => <>
    {paused && <section id="personal-demo-panel"><h2>Connect your other device?</h2></section>}
    <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={paused}
      send={send} view={view} onShortfall={() => {}} />
  </>;
  vi.useFakeTimers();
  try {
    const mounted = render(page(true, original));
    await act(() => vi.advanceTimersByTimeAsync(200));
    mounted.rerender(page(true, chosen));
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(router.push).not.toHaveBeenCalled();
    // A native router can announce the same-page return before the sheet handles Back.
    fireEvent(window, new PopStateEvent("popstate"));
    mounted.rerender(page(false, chosen));
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(router.push).toHaveBeenCalledExactlyOnceWith("/browse");
    expect(send).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); }
});

test.each(["before", "after"])("closing the connected desktop tools %s a history event keeps the prize the group selected", async order => {
  const chosen: DemoView = { seq: 7, source: "guest", url: "/items/milwaukee-packout-large-tool-box", surface: "page", mark: "", x: 500, y: 500 };
  const send = vi.fn().mockResolvedValue(null);
  const page = (open: boolean) => <>
    {open && <section id="personal-demo-panel"><h2>Demo tools</h2></section>}
    <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false}
      send={send} view={chosen} onShortfall={() => {}} />
  </>;
  vi.useFakeTimers();
  try {
    const mounted = render(page(true));
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(router.push).toHaveBeenCalledWith(chosen.url);
    // The route is still loading when the new companion closes the local tools.
    if (order === "before") mounted.rerender(page(false));
    fireEvent(window, new PopStateEvent("popstate"));
    if (order === "after") mounted.rerender(page(false));
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(send).not.toHaveBeenCalled();
    expect(router.push).toHaveBeenCalledTimes(1);
  } finally { vi.useRealTimers(); }
});

test.each([
  { moved: false, landed: true, restoring: false }, { moved: false, landed: false, restoring: false },
  { moved: true, landed: true, restoring: false }, { moved: false, landed: true, restoring: true },
])("the first desktop search survives pairing (moved: $moved, landed: $landed, old address restored: $restoring)", async ({ moved, landed, restoring }) => {
  const wallet: DemoView = { seq: 7, source: "phone", url: "/account/wallet?view=history#balance", surface: "page", mark: "", x: 500, y: 500 };
  const room = moved ? { ...wallet, seq: 8, url: "/browse?sort=ending-soon#search-results" } : wallet;
  const search = "/browse?q=Nintendo#search-results";
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal("fetch", vi.fn(async (_: string, init: RequestInit) => {
    const { action } = JSON.parse(String(init.body));
    if (action === "cancel") return Response.json({ code: "4827", paired: true, guests: 1, view: wallet, notice: { kind: "connected" } });
    return Response.json({ code: "1234", paired: false, guests: 0, waiting: action === "request", waitingId: "requested" });
  }));
  const previous = render(<PersonalDemo hasDemoAccount />);
  fireEvent.click(await screen.findByRole("button", { name: "Demo · 1234" }));
  fireEvent.click(screen.getByRole("button", { name: "Enter code from my phone" }));
  fireEvent.change(screen.getByPlaceholderText("4 digits"), { target: { value: "4827" } });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await screen.findByRole("heading", { name: "Waiting for your other device" });

  vi.useFakeTimers();
  try {
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Close demo tools" })));
    expect(router.refresh).toHaveBeenCalled();
    previous.unmount();
    // Search is available before the remounted shell has joined the room.
    const navigate = vi.fn((href: string) => { if (landed) history.replaceState({}, "", href); });
    const header = render(<DesktopHeaderSearchFallback navigate={navigate} />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Nintendo" } });
    fireEvent.submit(screen.getByRole("search"));
    expect(navigate).toHaveBeenCalledExactlyOnceWith(search);
    header.unmount();

    const send = vi.fn().mockResolvedValue(null);
    const page = (paused: boolean) => <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={paused}
      send={send} view={room} onShortfall={() => {}} />;
    const mounted = render(page(restoring));
    if (restoring) {
      history.replaceState({}, "", "/");
      fireEvent(window, new PopStateEvent("popstate"));
      await act(() => vi.advanceTimersByTimeAsync(200));
      expect(send).not.toHaveBeenCalled();
      mounted.rerender(page(false));
    }
    await act(() => vi.advanceTimersByTimeAsync(450));
    if (moved) {
      expect(send).not.toHaveBeenCalled();
      expect(router.push).toHaveBeenCalledExactlyOnceWith(room.url);
    } else {
      expect(send).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledWith(expect.objectContaining({ code: "4827", url: search, baseSeq: wallet.seq }));
      if (landed && !restoring) expect(router.push).not.toHaveBeenCalled();
      else expect(router.push).toHaveBeenCalledExactlyOnceWith(search);
    }
  } finally { vi.useRealTimers(); }
});

test.each([
  { href: "/browse?category=electronics", landed: true, moved: false },
  { href: "/browse?category=electronics", landed: false, moved: false },
  { href: "/browse?category=electronics", landed: true, moved: true },
  { href: "/account/wallet?view=history#balance", landed: true, moved: false },
  { href: "/account/entries?filter=active#my-activity-filters", landed: false, moved: false },
])("the first desktop header choice $href survives joining by invitation (landed: $landed, room moved: $moved)", async ({ href, landed, moved }) => {
  const home: DemoView = { seq: 7, source: "host", url: "/", surface: "page", mark: "", x: 500, y: 500 };
  const room = moved ? { ...home, seq: 8, url: "/browse?sort=ending-soon" } : home;
  const token = "a".repeat(64) + "." + "b".repeat(64);
  history.replaceState({ __NA: true, _N: true, shoppingReturn: "/browse" }, "", "/#demo-invite=" + token);
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal("fetch", vi.fn(async (_: string, init: RequestInit) => {
    const { action } = JSON.parse(String(init.body));
    if (action === "inspect") return Response.json({ sharedCode: "4827" });
    if (action === "join") return Response.json({ code: "4827", guest: true, paired: true, balance: 0, view: home });
    return Response.json({ code: "1234", guest: false, paired: false, guests: 0, balance: 0 });
  }));
  const capture = vi.spyOn(window, "addEventListener");
  const header = <header data-menu-layout="classic"><a href={href} data-demo-journey-link={href.startsWith("/account/") || undefined}>Choose page</a></header>;
  const previous = render(<>{header}<PersonalDemo hasDemoAccount /></>);
  const join = await screen.findByRole("button", { name: "Join your friend’s demo" });
  vi.useFakeTimers();
  try {
    await act(async () => fireEvent.click(join));
    expect(router.refresh).toHaveBeenCalled();
    expect(location.hash).toBe("");
    expect(history.state).toMatchObject({ shoppingReturn: "/browse" });
    expect(history.state.__NA).toBeUndefined();
    expect(history.state._N).toBeUndefined();
    // The public header is usable before the new wallet shell has settled.
    const click = capture.mock.calls.find(([type, , options]) => type === "click" && options === true)?.[1];
    if (typeof click === "function") click.call(window, {
      isTrusted: true, button: 0, target: screen.getByRole("link", { name: "Choose page" }),
    } as unknown as MouseEvent);
    previous.unmount();
    if (landed) history.replaceState({}, "", href);
    const send = vi.fn().mockResolvedValue(null);
    render(<SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false}
      send={send} view={room} onShortfall={() => {}} />);
    await act(() => vi.advanceTimersByTimeAsync(450));
    if (moved) {
      expect(send).not.toHaveBeenCalled();
      expect(router.push).toHaveBeenCalledExactlyOnceWith(room.url);
    } else {
      expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ code: "4827", url: href, baseSeq: home.seq }));
      if (landed) expect(router.push).not.toHaveBeenCalled();
      else expect(router.push).toHaveBeenCalledExactlyOnceWith(href);
    }
  } finally { capture.mockRestore(); vi.useRealTimers(); }
});

test("desktop Forward returns to the code form without submitting a previous code", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const actions: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    actions.push(JSON.parse(String(init.body)).action);
    return Response.json({ code: "4827", balance: 0, guest: false });
  }));
  render(<PersonalDemo hasDemoAccount />);
  const chip = await screen.findByRole("button", { name: "Demo · 4827" });
  fireEvent.click(chip);
  fireEvent.click(screen.getByRole("button", { name: "Enter code from my phone" }));
  fireEvent.change(screen.getByPlaceholderText("4 digits"), { target: { value: "1122" } });
  await act(async () => { const done = nextHistoryReturn(); history.back(); await done; });
  await act(async () => { const done = nextHistoryReturn(); history.forward(); await done; });
  expect(screen.getByPlaceholderText("4 digits")).toHaveProperty("value", "");
  expect(actions).not.toContain("request");
  const returned = nextHistoryReturn();
  fireEvent.click(screen.getByRole("button", { name: "Close demo tools" }));
  await act(async () => { await returned; });
  expect(document.activeElement).toBe(chip);
});

test("a first visitor choosing their own demo carries that choice into the wallet page", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const wallet = { code: "1111", guest: false, guests: 0, balance: 0 };
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) =>
    Response.json(JSON.parse(String(init.body)).action === "inspect" ? { sharedCode: "2222" } : wallet)));
  history.replaceState({}, "", "/#demo-invite=" + "a".repeat(64) + "." + "b".repeat(64));
  const firstVisit = render(<PersonalDemo hasDemoAccount={false} />);
  fireEvent.click(await screen.findByRole("button", { name: "Start my own demo" }));
  expect(location.hash).toBe("");
  expect(resumeIncoming()).toBe("");
  expect(router.refresh).not.toHaveBeenCalled();
  firstVisit.unmount();
  render(<PersonalDemo hasDemoAccount />);
  await screen.findByText("Your own demo is ready.");
  expect(screen.getByRole("button", { name: /Demo · 1111/ })).toBeTruthy();
  expect(screen.queryByText("Join demo 2222?")).toBeNull();
});

test.each(["native review", "account menu"])("Escape in the %s preserves the invitation underneath it", async (surface) => {
  history.replaceState({}, "", "/#demo-invite=" + "c".repeat(64) + "." + "1".repeat(64));
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) =>
    Response.json(JSON.parse(String(init.body)).action === "inspect" ? { sharedCode: "2222" }
      : { code: "4827", guests: 0, guest: false, balance: 0 })));
  render(<PersonalDemo hasDemoAccount />);
  await screen.findByRole("heading", { name: "Join demo 2222?" });
  const review = document.createElement(surface === "native review" ? "dialog" : "aside");
  if (surface === "native review") review.setAttribute("open", "");
  else {
    review.setAttribute("role", "dialog");
    review.setAttribute("aria-modal", "true");
  }
  document.body.append(review);
  try {
    fireEvent.keyDown(review, { key: "Escape" });
    expect(screen.getByRole("heading", { name: "Join demo 2222?" })).toBeTruthy();
  } finally { review.remove(); }
  fireEvent.keyDown(window, { key: "Escape" });
  expect(location.hash).toBe("");
});

test("a guest dismissing an unopened text releases its lookup so their original room can keep updating", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let signal: AbortSignal | null = null;
  const wallet = { code: "1111", guest: true, guests: 1, balance: 0 };
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    if (JSON.parse(String(init.body)).action !== "inspect") return Response.json(wallet);
    signal = init.signal!;
    return new Promise<Response>((_, reject) => signal!.addEventListener("abort", () => reject(new Error("Interrupted")), { once: true }));
  }));
  history.replaceState({}, "", "/#demo-invite=" + "1".repeat(64) + "." + "a".repeat(64));
  render(<PersonalDemo hasDemoAccount />);
  await waitFor(() => expect(signal).not.toBeNull());
  fireEvent.click(screen.getByRole("button", { name: "Close demo tools" }));
  await waitFor(() => expect(signal).toHaveProperty("aborted", true));
  expect(screen.getByRole("button", { name: /Shared demo · 1111/ })).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(location.hash).toBe("");
});

test("a setup outage respects dismissal and keeps the visitor's retry visible until it finishes", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const reads = vi.fn().mockRejectedValue(new Error("Connection interrupted"));
  vi.stubGlobal("fetch", reads);
  render(<PersonalDemo hasDemoAccount={false} />);
  await screen.findByRole("alert");
  const closed = new Promise<void>(resolve => window.addEventListener("popstate", () => resolve(), { once: true }));
  fireEvent.click(screen.getByRole("button", { name: "Close demo tools" }));
  await act(() => closed);
  const previousReads = reads.mock.calls.length;
  await act(async () => window.dispatchEvent(new Event("focus")));
  expect(reads.mock.calls.length).toBeGreaterThan(previousReads);
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Demo ·/ }));
  const retry = screen.getByRole("button", { name: "Try again" });
  let finish!: (response: Response) => void;
  reads.mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve; }));
  fireEvent.click(retry);
  expect(retry).toHaveProperty("disabled", true);
  expect(screen.getByRole("alert").textContent).toContain("Connection interrupted");
  await waitFor(() => expect(finish).toBeTypeOf("function"));
  await act(async () => { finish(Response.json({ code: "1111", guest: false, guests: 0, balance: 0 })); });
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByRole("button", { name: /Demo · 1111/ })).toBeTruthy();
});

test.each([true, false])("a healthy room read retries a stranded account screen only when shared (%s)", async guest => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const data = { code: "4827", guest, guests: guest ? 1 : 0, paired: false, sharing: guest, balance: 600, view: null };
  const read = vi.fn().mockImplementation(async () => Response.json(data));
  vi.stubGlobal("fetch", read);
  const page = (failed: boolean) => <>{failed && <section data-account-session-retry />}<PersonalDemo hasDemoAccount /></>;
  const mounted = render(page(false));
  await screen.findByText("4827");
  router.refresh.mockClear();
  mounted.rerender(page(true));
  async function foreground() {
    const count = read.mock.calls.length;
    fireEvent(window, new Event("focus"));
    await waitFor(() => expect(read.mock.calls.length).toBeGreaterThan(count));
  }
  await foreground();
  await foreground();
  expect(router.refresh).toHaveBeenCalledTimes(guest ? 1 : 0);
  mounted.rerender(page(false));
  await foreground();
  mounted.rerender(page(true));
  await foreground();
  expect(router.refresh).toHaveBeenCalledTimes(guest ? 2 : 0);
});

test("a shared reward keeps its initial document until a second online room read", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const data = { code: "4827", guest: true, guests: 1, paired: false, sharing: true, balance: 500, view: null };
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(data)));
  const online = vi.spyOn(navigator, "onLine", "get");
  try {
    render(<PersonalDemo hasDemoAccount />);
    await screen.findByText("4827");
    expect(router.refresh).not.toHaveBeenCalled();
    online.mockReturnValue(false);
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(router.refresh).not.toHaveBeenCalled();
    online.mockReturnValue(true);
    fireEvent(window, new Event("online"));
    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(router.refresh).toHaveBeenCalledTimes(1);
  } finally { online.mockRestore(); }
});

test("a delayed personal link cannot put its manual copy field in another panel", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const data = { code: "4827", guest: false, guests: 0, paired: false, sharing: false, balance: 0 };
  let finish!: (response: Response) => void;
  const delayed = new Promise<Response>(resolve => { finish = resolve; });
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) =>
    JSON.parse(String(init.body)).action === "share" ? delayed : Response.json(data)));
  render(<PersonalDemo hasDemoAccount />);
  fireEvent.click(await screen.findByRole("button", { name: "Try together" }));
  fireEvent.click(screen.getByRole("button", { name: "Copy demo link to text" }));
  fireEvent.click(screen.getByRole("button", { name: "Close demo tools" }));
  fireEvent.click(screen.getByRole("button", { name: /Demo · 4827/ }));
  fireEvent.click(screen.getByRole("button", { name: "Use on my desktop" }));
  await act(async () => { finish(Response.json({ ...data, sharing: true, token: "example" })); });
  expect(screen.getByRole("heading", { name: "Continue on your desktop" })).toBeTruthy();
  expect(screen.queryByRole("textbox", { name: "Link to copy" })).toBeNull();
  expect(screen.queryByText(/paste it into/i)).toBeNull();
});

test.each([false, true])("a confirmed pairing request survives a lost reply and distinguishes cancellation from expiry (cancel %s)", async cancel => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let waiting = false;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const { action } = JSON.parse(String(init.body));
    if (action === "request" || action === "cancel") {
      waiting = action === "request";
      throw new TypeError("Failed to fetch");
    }
    return Response.json({ code: "1111", guest: false, guests: 0, balance: 0, notice: null,
      waiting, waitingId: waiting ? "d1b18c8d-4cca-4cc1-9872-0375e5cde881" : null });
  }));
  render(<PersonalDemo hasDemoAccount />);
  fireEvent.click(await screen.findByRole("button", { name: /Demo · 1111/ }));
  fireEvent.click(screen.getByRole("button", { name: "Enter code from my phone" }));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "2222" } });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect((await screen.findByRole("alert")).textContent).toContain("Couldn’t confirm your connection request");
  fireEvent(window, new Event("focus"));
  const cancelButton = await screen.findByRole("button", { name: "Cancel" });
  expect(screen.queryByRole("alert")).toBeNull();
  if (cancel) {
    fireEvent.click(cancelButton);
    expect((await screen.findByRole("alert")).textContent).toContain("Couldn’t confirm the cancellation");
  } else waiting = false;
  fireEvent(window, new Event("focus"));
  await screen.findByRole("button", { name: "Continue" });
  if (cancel) expect(screen.queryByRole("alert")).toBeNull();
  else expect(screen.getByRole("alert").textContent).toContain("request is no longer active");
});

test("a late Cancel keeps the newer desktop pairing request visible and cancellable", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const first = "01010101-1111-4111-8111-111111111111", second = "02020202-2222-4222-8222-222222222222";
  let waitingId: string | null = first;
  const cancellations: string[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const { action, value } = JSON.parse(String(init.body));
    if (action === "cancel") {
      cancellations.push(value);
      waitingId = value === second ? null : second;
    }
    return Response.json({ code: "1111", guest: false, guests: 0, balance: 0, waiting: Boolean(waitingId), waitingId });
  });
  render(<PersonalDemo hasDemoAccount />);
  fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
  await waitFor(() => expect((screen.getByRole("button", { name: "Cancel" }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await screen.findByRole("heading", { name: "Enter your other device’s code" });
  expect(cancellations).toEqual([first, second]);
  const closed = nextHistoryReturn();
  fireEvent.click(screen.getByRole("button", { name: "Close demo tools" }));
  await act(() => closed);
});

test.each(["declined", "expired", "connected"] as const)("an open friend's invitation survives a %s desktop request", async outcome => {
  const token = "b".repeat(64) + "." + "e".repeat(64);
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let settled = false;
  let joined = false;
  const fetchDemo = vi.fn(async (_url: string, init: RequestInit) => {
    const { action } = JSON.parse(String(init.body));
    if (action === "inspect") return Response.json({ sharedCode: "2222" });
    if (action === "join") joined = true;
    const paired = settled && outcome === "connected";
    return Response.json({
      code: joined ? "2222" : paired ? "3333" : "1111", guest: joined, guests: 0, balance: 0,
      waiting: !settled, waitingId: settled ? null : "d1b18c8d-4cca-4cc1-9872-0375e5cde881",
      notice: settled && !joined && outcome !== "expired" ? { kind: outcome } : null,
    });
  });
  vi.stubGlobal("fetch", fetchDemo);
  render(<PersonalDemo hasDemoAccount />);
  await screen.findByRole("heading", { name: "Waiting for your other device" });
  history.pushState({}, "", "/#demo-invite=" + token);
  fireEvent(window, new HashChangeEvent("hashchange"));
  await screen.findByRole("heading", { name: "Join demo 2222?" });

  settled = true;
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(screen.getByRole("heading", { name: "Join demo 2222?" })).toBeTruthy();
  expect(location.hash).toBe("#demo-invite=" + token);
  expect(joined).toBe(false);

  if (outcome === "declined") {
    fireEvent.click(screen.getByRole("button", { name: "Close demo tools" }));
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(screen.getByRole("alert").textContent).toContain("The connection was declined.");
    expect(fetchDemo.mock.calls.some(([, init]) => JSON.parse(String(init.body)).action === "ack")).toBe(false);
  } else {
    fireEvent.click(screen.getByRole("button", { name: "Join your friend’s demo" }));
    await screen.findByRole("button", { name: /Shared demo · 2222/ });
  }
});

test.each(["browsing", "entering", "sharing"])("a withdrawn device request restores the visitor who was %s", async place => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let pending: string | null = null;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    if (JSON.parse(String(init.body)).action === "deny") pending = null;
    return Response.json({ code: "4827", guest: false, guests: 0, balance: 0, pending });
  }));
  render(<PersonalDemo hasDemoAccount />);
  const chip = await screen.findByRole("button", { name: /Demo · 4827/ });
  if (place === "entering") {
    fireEvent.click(chip);
    fireEvent.click(screen.getByRole("button", { name: "Enter code from my phone" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "034" } });
  } else if (place === "sharing") fireEvent.click(screen.getByRole("button", { name: "Try together" }));
  pending = "aaaaaaa1-1111-4111-8111-111111111111";
  fireEvent(window, new Event("focus"));
  const decline = await screen.findByRole("button", { name: "Decline" });
  if (place === "sharing") fireEvent.click(decline);
  else {
    pending = null;
    fireEvent(window, new Event("focus"));
  }
  await waitFor(() => expect(screen.queryByRole("button", { name: "Decline" })).toBeNull());
  if (place === "entering") expect(screen.getByRole("textbox")).toHaveProperty("value", "034");
  else if (place === "sharing") expect(screen.getByRole("heading", { name: "Try Zero Loss together" })).toBeTruthy();
  else expect(document.querySelector("#personal-demo-panel")).toBeNull();
});

test.each([
  ["approve", false], ["approve", true], ["wait", false], ["wait", true],
] as const)("a %s request waits for the open account menu and respects withdrawal (withdrawn %s)", async (side, withdrawn) => {
  let pending: string | null = null;
  const commands: string[] = [];
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    commands.push(JSON.parse(String(init.body)).action);
    return Response.json({ code: "4827", guest: false, guests: 0, balance: 0,
      pending: side === "approve" ? pending : null, waiting: side === "wait" && Boolean(pending), waitingId: pending });
  }));
  const view = (drawer: boolean) => <><PersonalDemo hasDemoAccount />
    {drawer && <aside role="dialog" aria-modal="true" aria-label="Account menu" />}</>;
  const page = render(view(true));
  await screen.findByRole("button", { name: /Demo · 4827/ });
  pending = "aaaaaaa1-1111-4111-8111-111111111111";
  await act(async () => { fireEvent(window, new Event("focus")); });
  expect(document.querySelector("#personal-demo-panel")).toBeNull();
  expect(history.state?.["zeroLossDialog-personal-demo-tools"]).toBeUndefined();
  if (withdrawn) pending = null;
  page.rerender(view(false));
  await act(async () => { fireEvent(window, new Event("focus")); });
  if (withdrawn) expect(document.querySelector("#personal-demo-panel")).toBeNull();
  else expect(screen.getByRole("button", { name: side === "approve" ? "Connect device" : "Cancel" })).toBeTruthy();
  expect(commands).not.toContain("deny");
  expect(commands).not.toContain("allow");
  expect(commands).not.toContain("cancel");
});

test.each([false, true])("a declined connection waits for the private funding review and respects acknowledgment in another tab (%s)", async acknowledged => {
  let waiting = true;
  let declined = false;
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ code: "4827", balance: 0, waiting,
    waitingId: waiting ? "first-request" : undefined, notice: declined ? { kind: "declined" } : null })));
  const view = (review: boolean) => <><PersonalDemo hasDemoAccount />{review && <dialog open aria-label="Confirm deposit" />}</>;
  const page = render(view(true));
  await screen.findByRole("button", { name: /Demo · 4827/ });
  waiting = false;
  declined = true;
  await act(async () => { fireEvent(window, new Event("focus")); });
  expect(document.querySelector("#personal-demo-panel")).toBeNull();
  expect(history.state?.["zeroLossDialog-personal-demo-tools"]).toBeUndefined();
  if (acknowledged) declined = false;
  page.rerender(view(false));
  await act(async () => { fireEvent(window, new Event("focus")); });
  if (acknowledged) expect(document.querySelector("#personal-demo-panel")).toBeNull();
  else expect(screen.getByRole("alert").textContent).toContain("The connection was declined.");
});

test("an incoming device request clears the previous link-copy instructions", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let pending: string | null = null;
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ code: "4827", guest: false, guests: 0, balance: 0, pending })));
  render(<PersonalDemo hasDemoAccount />);
  fireEvent.click(await screen.findByRole("button", { name: /Demo · 4827/ }));
  fireEvent.click(screen.getByRole("button", { name: "Copy website link" }));
  await screen.findByText(/paste it into/i);
  pending = "aaaaaaa1-1111-4111-8111-111111111111";
  fireEvent(window, new Event("focus"));
  await screen.findByRole("button", { name: "Connect device" });
  expect(screen.queryByText(/paste it into/i)).toBeNull();
});

test("the owner's open confirmation follows a paired device returning to its own wallet", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let paired = false;
  let pending: string | null = "aaaaaaa1-1111-4111-8111-111111111111";
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    if (JSON.parse(String(init.body)).action === "allow") {
      paired = true;
      pending = null;
    }
    return Response.json({ code: "4827", guest: false, guests: 0, balance: 1100, pending, paired });
  }));
  render(<PersonalDemo hasDemoAccount />);
  fireEvent.click(await screen.findByRole("button", { name: "Connect device" }));
  await screen.findByText("Your other device is connected.");
  paired = false;
  fireEvent(window, new Event("focus"));
  await screen.findByText("Your devices are no longer connected.");
  expect(screen.queryByText("Your other device is connected.")).toBeNull();
});

test.each(["withdrawn", "declined", "approved"])("an interrupted invitation returns after the device request is %s", async decision => {
  const token = "b".repeat(64) + "." + "c".repeat(64);
  history.replaceState({}, "", "/#demo-invite=" + token);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let pending: string | null = null;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const { action } = JSON.parse(String(init.body));
    if (action === "inspect") return Response.json({ sharedCode: "2222" });
    if (action === "allow" || action === "deny") pending = null;
    return Response.json({ code: "4827", guest: false, guests: 0, balance: 0, pending });
  }));
  render(<PersonalDemo hasDemoAccount />);
  await screen.findByRole("heading", { name: "Join demo 2222?" });
  pending = "aaaaaaa1-1111-4111-8111-111111111111";
  fireEvent(window, new Event("focus"));
  await screen.findByRole("button", { name: "Connect device" });
  const returned = nextHistoryReturn();
  if (decision === "withdrawn") {
    pending = null;
    fireEvent(window, new Event("focus"));
  } else fireEvent.click(screen.getByRole("button", { name: decision === "approved" ? "Connect device" : "Decline" }));
  await screen.findByRole("heading", { name: "Join demo 2222?" });
  await act(() => returned);
  expect(screen.getByRole("button", { name: /Demo · 4827/ })).toBeTruthy();
  expect(screen.queryByText("Your other device is connected.")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Close demo tools" }));
  expect(location.hash).toBe("");
});

test.each([true, false])("an expired text can be dismissed while the current demo remains connected (guest %s)", async guest => {
  history.replaceState({}, "", "/#demo-invite=" + "b".repeat(64) + "." + "d".repeat(64));
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const actions: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const { action } = JSON.parse(String(init.body));
    actions.push(action);
    return action === "inspect"
      ? Response.json({ inviteEnded: true }, { status: 410 })
      : Response.json({ code: "4827", guest, guests: guest ? 0 : 1, sharing: true, balance: 1100 });
  }));
  render(<PersonalDemo hasDemoAccount />);
  await screen.findByRole("heading", { name: "This sharing link is no longer available." });
  fireEvent.click(await screen.findByRole("button", { name: guest ? "Return to demo 4827" : "Continue in demo 4827" }));
  expect(location.hash).toBe("");
  expect(actions).not.toContain("leave");
  expect(actions).not.toContain("revoke");
});

test.each(["expired link", "stay in own demo", "close invitation"])("a host stays with the original guest's prize after opening another text (%s)", async choice => {
  history.replaceState({}, "", "/#demo-invite=" + "a".repeat(64) + "." + "b".repeat(64));
  const navigation = vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ name: location.href, type: "navigate" }] as PerformanceNavigationTiming[]);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const prize = "/items/babys-essentials-bundle";
  const actions: string[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const { action } = JSON.parse(String(init.body));
    actions.push(action);
    if (action === "inspect") return choice === "expired link" ? Response.json({ inviteEnded: true }, { status: 410 }) : Response.json({ sharedCode: "2222" });
    return Response.json({ code: "4827", guest: false, guests: 1, sharing: true, balance: 0,
      view: { seq: 9, source: "guest", surface: "page", url: prize, mark: "", x: 500, y: 500 } });
  });
  try {
    render(<PersonalDemo hasDemoAccount />);
    await screen.findByRole("heading", { name: choice === "expired link" ? "This sharing link is no longer available." : "Join demo 2222?" });
    expect(router.push).not.toHaveBeenCalledWith(prize);
    const name = choice === "expired link" ? "Continue in demo 4827" : choice === "stay in own demo" ? "Start my own demo" : "Close demo tools";
    fireEvent.click(screen.getByRole("button", { name }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(prize));
    expect(actions).not.toContain("join");
    expect(actions).not.toContain("present");
  } finally { navigation.mockRestore(); }
});

test.each([false, true])("closing an opening text before the wallet loads returns a host to the group's prize (new document %s)", async reload => {
  history.replaceState({}, "", "/#demo-invite=" + "b".repeat(64) + "." + "c".repeat(64));
  const navigation = vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ name: location.href, type: "navigate" }] as PerformanceNavigationTiming[]);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const prize = "/items/samsung-m70h-tv";
  const fetchDemo = vi.fn(async () => {
    await gate;
    return Response.json({ code: "4827", guest: false, guests: 1, sharing: true, balance: 0,
      view: { seq: 9, source: "guest", surface: "page", url: prize, mark: "", x: 500, y: 500 } });
  });
  vi.stubGlobal("fetch", fetchDemo);
  try {
    const first = render(<PersonalDemo hasDemoAccount={!reload} />);
    await screen.findByRole("heading", { name: "Opening your friend’s demo…" });
    fireEvent.click(screen.getByRole("button", { name: "Close demo tools" }));
    expect(location.hash).toBe("");
    await act(async () => { release(); await gate; });
    if (reload) {
      first.unmount();
      render(<PersonalDemo hasDemoAccount />);
    } else fireEvent(window, new Event("focus"));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(prize));
    expect(screen.queryByRole("heading", { name: /Join demo/ })).toBeNull();
  } finally { navigation.mockRestore(); }
});

test("a friend's expired link waits for the current device decision", async () => {
  history.replaceState({}, "", "/#demo-invite=" + "b".repeat(64) + "." + "d".repeat(64));
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let pending: string | null = null;
  let expired = false;
  let reportedExpiry = false;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const { action } = JSON.parse(String(init.body));
    if (action === "inspect") {
      if (!expired) return Response.json({ sharedCode: "2222" });
      reportedExpiry = true;
      return Response.json({ inviteEnded: true }, { status: 410 });
    }
    if (action === "deny") pending = null;
    return Response.json({ code: "4827", guest: false, guests: 0, balance: 0, pending });
  }));
  render(<PersonalDemo hasDemoAccount />);
  await screen.findByRole("heading", { name: "Join demo 2222?" });
  pending = "aaaaaaa1-1111-4111-8111-111111111111";
  fireEvent(window, new Event("focus"));
  await screen.findByRole("button", { name: "Connect device" });
  expired = true;
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 4000);
  try {
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(reportedExpiry).toBe(true);
    const returned = nextHistoryReturn();
    fireEvent.click(screen.getByRole("button", { name: "Decline" }));
    await screen.findByRole("heading", { name: "This sharing link is no longer available." });
    await act(() => returned);
    expect(screen.queryByRole("button", { name: "Join your friend’s demo" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close demo tools" }));
    expect(location.hash).toBe("");
  } finally { clock.mockRestore(); }
});

test.each(["active", "ended", "same room"])("reloading a device decision with a %s invitation keeps the decision available", async link => {
  history.replaceState({}, "", "/#demo-invite=" + "c".repeat(64) + "." + "e".repeat(64));
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let pending: string | null = "aaaaaaa1-1111-4111-8111-111111111111";
  let inspections = 0;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const { action } = JSON.parse(String(init.body));
    if (action === "inspect") {
      inspections++;
      return link === "ended" ? Response.json({ inviteEnded: true }, { status: 410 })
        : Response.json({ sharedCode: link === "same room" ? "4827" : "2222" });
    }
    if (action === "deny") pending = null;
    return Response.json({ code: "4827", guest: false, guests: 0, balance: 0, pending });
  }));
  render(<PersonalDemo hasDemoAccount />);
  await waitFor(() => expect(inspections).toBeGreaterThan(0));
  if (link === "same room") await waitFor(() => expect(location.hash).toBe(""));
  const returned = link !== "same room" ? nextHistoryReturn() : null;
  fireEvent.click(screen.getByRole("button", { name: "Decline" }));
  const after = link === "active" ? "Join demo 2222?" : link === "ended" ? "This sharing link is no longer available." : "Demo tools";
  await screen.findByRole("heading", { name: after });
  if (returned) await act(() => returned);
  if (link === "same room") expect(location.hash).toBe("");
  else {
    fireEvent.click(screen.getByRole("button", { name: "Close demo tools" }));
    expect(location.hash).toBe("");
  }
});

test("connection loss keeps an inspected invitation actionable and never joins the wallet automatically", async () => {
  history.replaceState({}, "", "/#demo-invite=" + "c".repeat(64) + "." + "f".repeat(64));
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let offline = false;
  let joins = 0;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const { action } = JSON.parse(String(init.body));
    if (action === "join") joins++;
    if (offline) throw new TypeError("Failed to fetch");
    return Response.json(action === "inspect" ? { sharedCode: "2222" } : { code: "4827", guest: false, guests: 0, balance: 0 });
  }));
  render(<PersonalDemo hasDemoAccount />);
  const join = await screen.findByRole("button", { name: "Join your friend’s demo" });
  offline = true;
  fireEvent.click(join);
  expect((await screen.findByRole("alert")).textContent).toContain("Couldn’t confirm you joined.");
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(screen.getByRole("heading", { name: "Join demo 2222?" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Start my own demo" })).toBeTruthy();
  expect(screen.getByRole("alert").textContent).toContain("Check your connection");
  offline = false;
  await act(async () => { window.dispatchEvent(new Event("online")); });
  expect(joins).toBe(1);
  fireEvent.click(screen.getByRole("button", { name: "Start my own demo" }));
  await waitFor(() => expect(location.hash).toBe(""));
  expect(joins).toBe(1);
});

test("a first visitor recovers the wallet already created during a stalled setup reply", async () => {
  let starts = 0, reads = 0;
  let abortAllocation: (() => void) | undefined;
  const deadlines = new Map<AbortSignal, AbortController>();
  const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => {
    const controller = new AbortController();
    deadlines.set(controller.signal, controller);
    return controller.signal;
  });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    if (JSON.parse(String(init.body)).action === "state") {
      reads++;
      return Response.json(starts === 2 ? { code: "6089", guest: false, guests: 0, balance: 0 } : { missing: true });
    }
    if (++starts === 1) return Response.json({ missing: true });
    return new Promise<Response>((_, reject) => {
      abortAllocation = () => deadlines.get(init.signal!)?.abort(new DOMException("Timed out", "TimeoutError"));
      init.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
    });
  }));
  try {
    render(<PersonalDemo hasDemoAccount />);
    await waitFor(() => expect(abortAllocation).toBeTypeOf("function"));
    await act(async () => abortAllocation!());
    await screen.findByRole("button", { name: /Demo · 6089/ });
    expect(reads).toBeGreaterThanOrEqual(2);
    expect(starts).toBe(2);
    expect(screen.queryByRole("alert")).toBeNull();
  } finally { timeout.mockRestore(); }
});

test.each(["join", "revoke"] as const)("a stalled %s reply reconciles the completed change without resubmitting", async action => {
  const token = "c".repeat(64) + "." + "f".repeat(64);
  if (action === "join") history.replaceState({}, "", "/#demo-invite=" + token);
  let submitted = 0;
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const request = JSON.parse(String(init.body)).action;
    if (request === action) {
      submitted++;
      return new Promise<Response>((_, reject) => init.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true }));
    }
    if (request === "inspect") return Response.json({ sharedCode: "2222" });
    const joined = action === "join" && submitted > 0;
    return Response.json({ code: joined ? "2222" : "4827", guest: joined, balance: 0, guests: action === "revoke" && !submitted ? 1 : 0, sharing: !submitted });
  }));
  render(<PersonalDemo hasDemoAccount />);
  if (action === "revoke") {
    fireEvent.click(await screen.findByRole("button", { name: /Demo · 4827/ }));
    fireEvent.click(screen.getByRole("button", { name: "End guest sharing" }));
  }
  const submit = await screen.findByRole("button", { name: action === "join" ? "Join your friend’s demo" : "End sharing" });
  const cutoff = new AbortController();
  const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(cutoff.signal);
  try {
    fireEvent.click(submit);
    expect(timeout).toHaveBeenCalledWith(8000);
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { cutoff.abort(new DOMException("Timed out", "TimeoutError")); });
    if (action === "join") {
      await screen.findByRole("button", { name: /Shared demo · 2222/ });
      await waitFor(() => expect(location.hash).toBe(""));
    } else await screen.findByText("Guest sharing ended.");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(submitted).toBe(1);
  } finally { timeout.mockRestore(); }
});

test("checking an invitation again leaves the failed join visible until the visitor retries", async () => {
  history.replaceState({}, "", "/#demo-invite=" + "a".repeat(64) + "." + "b".repeat(64));
  let attempts = 0, checks = 0;
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const { action } = JSON.parse(String(init.body));
    if (action === "inspect") {
      checks++;
      return Response.json({ sharedCode: "2222" });
    }
    if (action === "join" && ++attempts === 1) throw new TypeError("Failed to fetch");
    return Response.json({ code: attempts === 2 ? "2222" : "4827", guest: attempts === 2, guests: 0, balance: 0 });
  }));
  render(<PersonalDemo hasDemoAccount />);
  const join = await screen.findByRole("button", { name: "Join your friend’s demo" });
  fireEvent.click(join);
  await screen.findByRole("alert");
  const later = Date.now() + 5000;
  const clock = vi.spyOn(Date, "now").mockReturnValue(later);
  try {
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(checks).toBeGreaterThan(1);
    expect(screen.getByRole("alert").textContent).toContain("Couldn’t confirm you joined");
    expect(attempts).toBe(1);
    fireEvent.click(join);
    await screen.findByRole("button", { name: /Shared demo · 2222/ });
    expect(screen.queryByRole("alert")).toBeNull();
  } finally { clock.mockRestore(); }
});

test.each(["state", "inspect", "join"])("a sign-in in another tab preserves the text when %s first reports the account change", async trigger => {
  const originalHash = "#demo-invite=" + "2".repeat(64) + "." + "3".repeat(64);
  history.replaceState({}, "", "/" + originalHash);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let signedIn = false;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const { action } = JSON.parse(String(init.body));
    if (trigger === "inspect" && action === "inspect") signedIn = true;
    if (signedIn) return Response.json({ registered: true });
    return Response.json(action === "inspect" ? { sharedCode: "0342" } : { code: "0123", guest: false, guests: 0, balance: 0 });
  }));
  render(<PersonalDemo hasDemoAccount />);
  if (trigger !== "inspect") {
    const join = await screen.findByRole("button", { name: "Join your friend’s demo" });
    signedIn = true;
    if (trigger === "join") fireEvent.click(join);
    else fireEvent(window, new Event("focus"));
  }
  await screen.findByRole("button", { name: "Copy invitation link" });
  expect(location.hash).toBe(originalHash);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByRole("button", { name: /Demo · 0123/ })).toBeNull();
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(router.refresh).toHaveBeenCalledTimes(1);
  if (trigger !== "inspect") {
    signedIn = false;
    fireEvent(window, new Event("focus"));
    await screen.findByRole("heading", { name: "Join demo 0342?" });
  }
  fireEvent.click(screen.getByRole("button", { name: "Close demo tools" }));
});

test("an incomplete invitation lookup retries before offering a wallet to join", async () => {
  history.replaceState({}, "", "/#demo-invite=" + "3".repeat(64) + "." + "4".repeat(64));
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let ready = false;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    if (JSON.parse(String(init.body)).action === "inspect") return Response.json(ready ? { sharedCode: "0342" } : { missing: true });
    return Response.json({ code: "0123", guest: false, guests: 0, balance: 0 });
  }));
  render(<PersonalDemo hasDemoAccount />);
  await screen.findByRole("alert");
  expect(screen.queryByRole("button", { name: "Join your friend’s demo" })).toBeNull();
  ready = true;
  fireEvent(window, new Event("focus"));
  await screen.findByRole("heading", { name: "Join demo 0342?" });
  fireEvent.click(screen.getByRole("button", { name: "Close demo tools" }));
});

test("a guest forwarding after a cross-tab sign-in exits the old wallet without copying a link", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let signedIn = false;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    if (JSON.parse(String(init.body)).action === "forward") signedIn = true;
    return Response.json(signedIn ? { registered: true } : { code: "0123", guest: true, guests: 1, balance: 0 });
  }));
  render(<PersonalDemo hasDemoAccount />);
  fireEvent.click(await screen.findByRole("button", { name: "Try together" }));
  const returned = nextHistoryReturn();
  fireEvent.click(screen.getByRole("button", { name: /Copy the link your friend texted you/ }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Try together" })).toBeNull());
  await act(() => returned);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByRole("textbox", { name: "Link to copy" })).toBeNull();
});

test("a confirmed ended link still offers the visitor their own demo when the next read goes offline", async () => {
  history.replaceState({}, "", "/#demo-invite=" + "d".repeat(64) + "." + "f".repeat(64));
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let offline = false;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    if (offline) throw new TypeError("Failed to fetch");
    if (JSON.parse(String(init.body)).action === "inspect") return Response.json({ inviteEnded: true, message: "Sharing ended." }, { status: 410 });
    return Response.json({ code: "4827", guest: false, guests: 0, balance: 0 });
  }));
  render(<PersonalDemo hasDemoAccount />);
  await screen.findByRole("heading", { name: "This sharing link is no longer available." });
  offline = true;
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(screen.getByRole("button", { name: "Try Zero Loss on my own" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Join your friend’s demo" })).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Try Zero Loss on my own" }));
  expect(location.hash).toBe("");
});

test("a guest whose link could not be copied gets connection guidance and can retry", async () => {
  history.replaceState({}, "", "/items/test-product");
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let forwards = 0;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const { action } = JSON.parse(String(init.body));
    if (action === "forward") {
      forwards++;
      if (forwards === 1) throw new TypeError("Failed to fetch");
      return Response.json({ code: "4827", guest: true, guests: 1, balance: 0, token: "a".repeat(64) + "." + "b".repeat(64) });
    }
    return Response.json({ code: "4827", guest: true, guests: 1, balance: 0, sharedCode: action === "inspect" ? "4827" : undefined });
  }));
  render(<PersonalDemo hasDemoAccount />);
  await screen.findByRole("button", { name: /Shared demo · 4827/i });
  fireEvent.click(screen.getByRole("button", { name: /Try together/i }));
  const copy = screen.getByRole("button", { name: /Copy the link your friend texted you/i });
  fireEvent.click(copy);
  expect((await screen.findByRole("alert")).textContent).toContain("Couldn’t copy the link. Check your connection");
  fireEvent.click(copy);
  await screen.findByRole("textbox", { name: "Link to copy" });
  expect(screen.queryByRole("alert")).toBeNull();
  expect(forwards).toBe(2);
});

test.each(["revoked", "changed wallet", "signed in", "current guest", "current host"] as const)(
  "copy checks that the prepared invitation is still available (%s)", async outcome => {
    const token = "a".repeat(64) + "." + "b".repeat(64);
    const guest = outcome !== "current host";
    const data = { code: "4827", guest, guests: 1, balance: 0, sharing: guest };
    const allowed = outcome === "current guest" || outcome === "current host";
    let deliver!: (response: Response) => void;
    const prepared = new Promise<Response>(resolve => { deliver = resolve; });
    const exchange = vi.fn(async (_url: string, init: RequestInit) => {
      const { action } = JSON.parse(String(init.body));
      if (action === "share" || action === "forward") return prepared;
      if (action === "inspect") {
        if (outcome === "revoked") return Response.json({ inviteEnded: true, message: "This sharing link has ended." }, { status: 409 });
        if (outcome === "signed in") return Response.json({ registered: true });
        return Response.json({ ...data, code: outcome === "changed wallet" ? "1111" : data.code, sharedCode: data.code, sharing: true });
      }
      return Response.json(data);
    });
    class TestClipboardItem {
      constructor(readonly data: Record<string, Promise<Blob>>) {}
    }
    const writeText = vi.fn();
    const commit = vi.fn();
    const write = vi.fn(async ([item]: TestClipboardItem[]) => commit(await item.data["text/plain"]));
    const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText, write } });
    vi.stubGlobal("ClipboardItem", TestClipboardItem);
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    vi.stubGlobal("fetch", exchange);
    try {
      render(<PersonalDemo hasDemoAccount />);
      fireEvent.click(await screen.findByRole("button", { name: "Try together" }));
      fireEvent.click(screen.getByRole("button", { name: guest ? /Copy the link your friend/ : "Copy demo link to text" }));
      expect(write).toHaveBeenCalledTimes(1);
      expect(commit).not.toHaveBeenCalled();

      if (outcome === "signed in") {
        const returned = nextHistoryReturn();
        await act(async () => { deliver(Response.json({ ...data, token, sharing: true })); });
        expect(screen.queryByRole("button", { name: "Try together" })).toBeNull();
        await act(() => returned);
      } else {
        await act(async () => { deliver(Response.json({ ...data, token, sharing: true })); });
        if (allowed) expect(screen.getByText(guest ? "Shared demo link copied." : "Personal demo link copied.")).toBeTruthy();
        else expect(screen.getByRole("alert").textContent).toMatch(/no longer available|has ended/);
      }

      expect(exchange.mock.calls.map(([, init]) => JSON.parse(String(init.body))).filter(({ action }) => action === "inspect"))
        .toEqual([{ action: "inspect", value: token }]);
      expect(commit).toHaveBeenCalledTimes(allowed ? 1 : 0);
      expect(writeText).not.toHaveBeenCalled();
      expect(screen.queryByRole("textbox", { name: "Link to copy" })).toBeNull();
    } finally {
      if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
      else Reflect.deleteProperty(navigator, "clipboard");
    }
  },
);

test("leaving a delayed personal link lets the host copy the public link immediately", async () => {
  let deliver!: (response: Response) => void;
  let copyingSignal: AbortSignal | null | undefined;
  const pendingShare = new Promise<Response>(resolve => { deliver = resolve; });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    if (JSON.parse(String(init.body)).action === "share") {
      copyingSignal = init.signal;
      return pendingShare;
    }
    return Response.json({ code: "4827", guest: false, guests: 0, balance: 0 });
  }));
  render(<PersonalDemo hasDemoAccount />);
  fireEvent.click(await screen.findByRole("button", { name: "Try together" }));
  fireEvent.click(screen.getByRole("button", { name: "Copy demo link to text" }));
  fireEvent.click(screen.getByRole("button", { name: /Demo · 4827/ }));
  expect(copyingSignal?.aborted).toBe(true);
  const website = screen.getByRole("button", { name: "Copy website link" }) as HTMLButtonElement;
  expect(website.disabled).toBe(false);
  fireEvent.click(website);
  const publicLink = await screen.findByRole("textbox", { name: "Link to copy" }) as HTMLInputElement;
  expect(publicLink.value).not.toContain("#demo-invite");
  await act(async () => { deliver(Response.json({ registered: true })); });
  expect(screen.getByRole("button", { name: /Demo · 4827/ })).toBeTruthy();
  expect(screen.getByRole("textbox", { name: "Link to copy" })).toBe(publicLink);
});

test("a host ending sharing reaches a guest even during a delayed forward", async () => {
  let revoked = false;
  let deliver!: (response: Response) => void;
  const pendingForward = new Promise<Response>(resolve => { deliver = resolve; });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    if (JSON.parse(String(init.body)).action === "forward") return pendingForward;
    return Response.json(revoked
      ? { code: "3579", guest: false, guests: 0, balance: 0, notice: { kind: "ended" } }
      : { code: "4827", guest: true, guests: 1, balance: 25 });
  }));
  render(<PersonalDemo hasDemoAccount />);
  fireEvent.click(await screen.findByRole("button", { name: "Try together" }));
  fireEvent.click(screen.getByRole("button", { name: /Copy the link your friend/ }));
  revoked = true;
  const sharePanelClosed = nextHistoryReturn();
  fireEvent(window, new Event("focus"));
  await screen.findByRole("button", { name: /Demo · 3579/ });
  await act(() => sharePanelClosed);
  await act(async () => { deliver(Response.json({ registered: true })); });
  expect(screen.getByRole("button", { name: /Demo · 3579/ })).toBeTruthy();
  expect(screen.queryByRole("textbox", { name: "Link to copy" })).toBeNull();
});

test("a brief loss of connection keeps the host's device decision open above their invitation", async () => {
  history.replaceState({}, "", "/#demo-invite=" + "c".repeat(64) + "." + "f".repeat(64));
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let pending: string | null = null;
  let offline = false;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    if (offline) throw new TypeError("Failed to fetch");
    const { action } = JSON.parse(String(init.body));
    if (action === "inspect") return Response.json({ sharedCode: "2222" });
    if (action === "deny") pending = null;
    return Response.json({ code: "4827", guest: false, guests: 0, balance: 0, pending });
  }));
  render(<PersonalDemo hasDemoAccount />);
  await screen.findByRole("heading", { name: "Join demo 2222?" });
  pending = "aaaaaaa1-1111-4111-8111-111111111111";
  fireEvent(window, new Event("focus"));
  await screen.findByRole("button", { name: "Connect device" });
  offline = true;
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(screen.getByRole("button", { name: "Decline" })).toBeTruthy();
  offline = false;
  await act(async () => { window.dispatchEvent(new Event("online")); });
  const returned = nextHistoryReturn();
  fireEvent.click(screen.getByRole("button", { name: "Decline" }));
  await screen.findByRole("heading", { name: "Join demo 2222?" });
  await act(() => returned);
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Close demo tools" }));
});

test("reopening this room's text inspects it again without offering the last friend's wallet", async () => {
  const other = "a".repeat(64) + "." + "e".repeat(64);
  const own = "b".repeat(64) + "." + "f".repeat(64);
  let ownReads = 0;
  let finish!: (r: Response) => void;
  const secondRead = new Promise<Response>(resolve => { finish = resolve; });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const { action, value } = JSON.parse(String(init.body));
    if (action !== "inspect") return Response.json({ code: "4827", guest: false, guests: 0, balance: 0 });
    if (value === own && ++ownReads === 2) return secondRead;
    return Response.json({ sharedCode: value === other ? "2222" : "4827" });
  }));
  history.replaceState({}, "", "/#demo-invite=" + other);
  render(<PersonalDemo hasDemoAccount />);
  await screen.findByRole("heading", { name: "Join demo 2222?" });
  fireEvent.click(screen.getByRole("button", { name: "Close demo tools" }));
  const openOwn = async () => {
    history.pushState({}, "", "/#demo-invite=" + own);
    await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
  };
  await openOwn();
  await waitFor(() => expect(location.hash).toBe(""));
  await openOwn();
  expect(screen.queryByRole("heading", { name: "Join demo 2222?" })).toBeNull();
  expect(ownReads).toBe(2);
  await act(async () => { finish(Response.json({ sharedCode: "4827" })); });
  await waitFor(() => expect(location.hash).toBe(""));
  expect(screen.queryByRole("button", { name: "Join your friend’s demo" })).toBeNull();
});

test("an old approval error clears when the next device is waiting", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let pending = "aaaaaaa1-1111-4111-8111-111111111111";
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) =>
    JSON.parse(String(init.body)).action === "allow" ? Response.json({ message: "This request expired." }, { status: 409 }) :
      Response.json({ code: "4827", guest: false, guests: 0, pending, balance: 0 })));
  render(<PersonalDemo hasDemoAccount />);
  fireEvent.click(await screen.findByRole("button", { name: "Connect device" }));
  expect((await screen.findByRole("alert")).textContent).toContain("This request expired.");
  pending = "bbbbbbb2-2222-4222-8222-222222222222";
  fireEvent(window, new Event("focus"));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  expect(screen.getByRole("button", { name: "Connect device" })).toHaveProperty("disabled", false);
});

test.each(["request", "join"])("a submitted %s keeps its review until the device gets a decision", async action => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const wallet = { code: "1111", guest: false, guests: 0, balance: 0 };
  let finish!: (response: Response) => void;
  const result = new Promise<Response>(resolve => { finish = resolve; });
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const command = JSON.parse(String(init.body)).action;
    if (command === action) return result;
    return Response.json(command === "inspect" ? { sharedCode: "2222" } : wallet);
  }));
  if (action === "join") history.replaceState({}, "", "/#demo-invite=" + "a".repeat(64) + "." + "b".repeat(64));
  render(<PersonalDemo hasDemoAccount />);
  if (action === "request") {
    fireEvent.click(await screen.findByRole("button", { name: /Demo · 1111/ }));
    fireEvent.click(screen.getByRole("button", { name: "Enter code from my phone" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "2222" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("textbox")).toHaveProperty("readOnly", true);
  } else fireEvent.click(await screen.findByRole("button", { name: "Join your friend’s demo" }));
  const close = screen.getByRole("button", { name: "Close demo tools" });
  const review = screen.getByRole("region", { busy: true });
  expect(close).toHaveProperty("disabled", true);
  expect(screen.getByRole("button", { name: /Demo · 1111/ })).toHaveProperty("disabled", true);
  expect(screen.getByRole("button", { name: "Try together" })).toHaveProperty("disabled", true);
  fireEvent.keyDown(window, { key: "Escape" });
  expect(review.isConnected).toBe(true);
  await act(async () => { finish(Response.json({ message: "Try again." }, { status: 503 })); });
  expect((await screen.findByRole("alert")).textContent).toContain("Try again.");
  expect(close).toHaveProperty("disabled", false);
  if (action === "request") expect(screen.getByRole("textbox")).toHaveProperty("readOnly", false);
  const closedHistory = action === "request" ? new Promise<void>(resolve => window.addEventListener("popstate", () => resolve(), { once: true })) : null;
  fireEvent.click(close);
  if (closedHistory) await act(() => closedHistory);
  expect(screen.queryByRole("button", { name: "Close demo tools" })).toBeNull();
});

test("invitation lookup and retry use the browser's current room after another tab switches", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const token = "a".repeat(64) + "." + "b".repeat(64);
  const previous = { code: "1111", membershipId: "1111:0", guest: false, guests: 0, balance: 0 };
  let wallet = previous;
  const attempts: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const { action, joinFrom } = JSON.parse(String(init.body));
    if (action === "inspect") {
      if (wallet === previous) wallet = { ...previous, code: "2222", membershipId: "2222:1", guest: true };
      return Response.json({ ...wallet, sharedCode: "1111" });
    }
    if (action === "join") {
      attempts.push(joinFrom);
      if (attempts.length === 1) {
        wallet = { ...wallet, code: "3333", membershipId: "3333:2" };
        return Response.json({ ...wallet, sharedCode: "1111", membershipChanged: true });
      }
      wallet = { ...previous, membershipId: "1111:3" };
    }
    return Response.json(wallet);
  }));
  history.replaceState({}, "", "/#demo-invite=" + token);
  const firstPanel = render(<PersonalDemo hasDemoAccount />);
  await screen.findByRole("heading", { name: "Join demo 1111?" });
  fireEvent.click(screen.getByRole("button", { name: "Join your friend’s demo" }));
  expect(await screen.findByText(/This browser switched to demo 3333/)).toBeTruthy();
  firstPanel.unmount();
  render(<PersonalDemo hasDemoAccount />);
  expect(await screen.findByText(/This browser switched to demo 3333/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Join your friend’s demo" }));
  await waitFor(() => expect(attempts).toEqual(["2222:1", "3333:2"]));
});

test("joining one friend's demo preserves a second text opened during the first join", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const first = "a".repeat(64) + "." + "b".repeat(64);
  const second = "c".repeat(64) + "." + "d".repeat(64);
  const data = { code: "1111", guest: false, guests: 0, balance: 0 };
  let finish!: (response: Response) => void;
  const joining = new Promise<Response>(resolve => { finish = resolve; });
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const { action, value } = JSON.parse(String(init.body));
    if (action === "join") return joining;
    if (action === "inspect") return Response.json({ sharedCode: value === first ? "2222" : "3333" });
    return Response.json(data);
  }));
  history.replaceState({}, "", "/#demo-invite=" + first);
  render(<PersonalDemo hasDemoAccount />);
  await screen.findByRole("heading", { name: "Join demo 2222?" });
  fireEvent.click(screen.getByRole("button", { name: "Join your friend’s demo" }));
  history.pushState({}, "", "/#demo-invite=" + second);
  fireEvent(window, new Event("hashchange"));
  data.code = "2222";
  data.guest = true;
  await act(async () => { finish(Response.json(data)); });
  expect(location.hash).toBe("#demo-invite=" + second);
  expect(router.refresh).not.toHaveBeenCalled();
  fireEvent(window, new Event("focus"));
  await screen.findByRole("heading", { name: "Join demo 3333?" });
  fireEvent.click(screen.getByRole("button", { name: "Close demo tools" }));
});

test.each([
  ["#notification-tickets-filters", "#alert-settings"],
  ["#alert-settings", "#notification-tickets-filters"],
  ["#alert-settings", ""],
])("following the alert settings visit signals the exact landing (%s to %s)", async (start, end) => {
  const base = "/account/notifications?filter=activity&notice=wallet-posted";
  history.replaceState({}, "", base + start);
  const landed = vi.fn();
  window.addEventListener("hashchange", landed);
  vi.useFakeTimers();
  try {
    const view: DemoView = { seq: 5, source: "friend", url: base + end, surface: "page", mark: "", x: 500, y: 500 };
    render(<SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false}
      view={view} onShortfall={() => {}} send={vi.fn()} />);
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(location.hash).toBe(end);
    expect(landed).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      oldURL: location.origin + base + start, newURL: location.origin + base + end,
    }));
  } finally { window.removeEventListener("hashchange", landed); vi.useRealTimers(); }
});

test("a repeat visit to Add funds lands at the form after the companion closes their private review", async () => {
  const url = "/account/wallet?view=history#add-funds";
  history.replaceState({}, "", url);
  const view: DemoView = { seq: 5, source: "host-phone", url, surface: "page", mark: "addfunds", x: 500, y: 500 };
  const land = vi.fn(), send = vi.fn();
  const page = (review: boolean) => <>{review && <dialog open aria-labelledby="confirm-funding-title" />}
    <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false}
      view={view} onShortfall={() => {}} send={send} /></>;
  window.addEventListener("hashchange", land);
  vi.useFakeTimers();
  try {
    const mounted = render(page(true));
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(land).not.toHaveBeenCalled();
    mounted.rerender(page(false));
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(land).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
    window.removeEventListener("hashchange", land);
  }
});

test("a guest leaves the previous grocery card when the presenter reopens the same category", async () => {
  const url = "/browse?category=groceries";
  history.replaceState({ saved: true }, "", url + "#grocery-idea-fresh-for-the-week");
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({
    code: "4827", guest: true, guests: 1, paired: false, sharing: true, balance: 0, notice: null,
    view: { seq: 1, source: "342f4ee4-f69b-4e27-910d-d65fae418805", surface: "page", url, mark: "", x: 500, y: 500 },
  }) }));
  render(<PersonalDemo hasDemoAccount />);
  await waitFor(() => expect(location.pathname + location.search + location.hash).toBe(url));
  expect(history.state.saved).toBe(true);
});

test.each([
  ["reload", "", true],
  ["navigate", "previous", true],
  ["navigate", "url", false],
  ["navigate", "", false],
] as const)("owner arriving by %s with a %s handoff follows the room only when resuming (%s)", async (type, handoff, follow) => {
  const current = "/browse?q=Sony";
  const destination = "/browse?q=Nintendo";
  const key = "zl-shared-navigation-4827";
  history.replaceState({}, "", current);
  const navigation = vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ name: location.href, type }] as PerformanceNavigationTiming[]);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const room = { code: "4827", guest: false, guests: 1, paired: false, sharing: true, balance: 0,
    view: { seq: 8, source: "342f4ee4-f69b-4e27-910d-d65fae418805", surface: "page", url: destination, mark: "", x: 500, y: 500 } };
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(room)));
  try {
    if (handoff) sessionStorage.setItem(key, JSON.stringify({ [handoff]: current, at: Date.now() }));
    render(<PersonalDemo hasDemoAccount />);
    await screen.findByRole("button", { name: /Demo · 4827/ });
    if (follow) await waitFor(() => expect(router.push).toHaveBeenCalledWith(destination));
    else expect(router.push).not.toHaveBeenCalledWith(destination);
  } finally {
    navigation.mockRestore();
    sessionStorage.removeItem(key);
  }
});

test.each([false, true])("opening an alert during refresh survives the first room snapshot (late response %s)", async late => {
  const url = "/browse?q=Sony";
  history.replaceState({}, "", url);
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
  const navigation = vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ name: location.href, type: "reload" }] as PerformanceNavigationTiming[]);
  const view: DemoView = { seq: 5, source: "friend", surface: "page", url, mark: "", x: 500, y: 500 };
  const send = vi.fn().mockImplementation(async message => ({ ...message, seq: 6 }));
  const close = vi.fn();
  const tree = (current: DemoView | null) => <><dialog open data-demo-notice="list:options"><button aria-label="Close updates" onClick={close}>×</button></dialog>
    <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}} send={send} view={current} /></>;
  try {
    const page = render(tree(late ? null : view));
    vi.spyOn(screen.getByRole("dialog"), "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
    await act(() => vi.advanceTimersByTimeAsync(200));
    if (late) { page.rerender(tree(view)); await act(() => vi.advanceTimersByTimeAsync(200)); }
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ baseSeq: 5, url, surface: "updates", detail: "list:options" }));
    expect(close).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); navigation.mockRestore(); }
});

test.each([
  ["info", "entry-details", false], ["info", "fulfillment", false], ["info", "fulfillment", true],
  ["filters", "25:all:1:price-low::", false], ["categories", undefined, false],
  ["retailers", "retailers:all", false], ["filters", "25:all:1:price-low::", true],
] as const)("opening %s during reload preserves the chosen panel %s unless the room advances (%s)", async (panel, detail, advanced) => {
  const url = panel === "info" ? "/items/sony-headphones" : "/browse?q=Sony";
  history.replaceState({}, "", url);
  const key = "zl-shared-navigation-4827";
  sessionStorage.setItem(key, JSON.stringify({ previous: url, view: { seq: 8, source: "friend" }, at: Date.now() }));
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
  const navigation = vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ name: location.href, type: "reload" }] as PerformanceNavigationTiming[]);
  const visible = vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  const send = vi.fn().mockImplementation(async message => ({ ...message, seq: 10 }));
  const close = vi.fn();
  const view: DemoView = { seq: advanced ? 9 : 8, source: "friend", surface: "page", url, mark: "", x: 500, y: 500 };
  const tree = (room: DemoView | null) => <>
    {panel === "info" ? <button data-demo-product-info={detail} aria-expanded="true">Info</button>
      : panel === "filters" ? <button data-browse-filter aria-expanded="true">Filter</button>
      : <button data-browse-categories aria-expanded="true">Categories</button>}
    <dialog open>
      {panel === "info" ? <button data-demo-close-info={detail} onClick={close}>Close info</button>
        : <button aria-label="Close browse options" onClick={close}>Close</button>}
      {panel === "filters" && <form data-demo-filter-draft={detail} />}
      {panel === "retailers" && <><button data-demo-picker-mode="retailers" aria-pressed="true">Retailers</button><div data-demo-retailer-results={detail} /></>}
    </dialog>
    <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}} send={send} view={room} />
  </>;
  try {
    const page = render(tree(null));
    await act(() => vi.advanceTimersByTimeAsync(200));
    page.rerender(tree(view));
    await act(() => vi.advanceTimersByTimeAsync(350));
    if (advanced) {
      expect(send).not.toHaveBeenCalled();
      expect(close).toHaveBeenCalled();
    } else {
      expect(send).toHaveBeenCalledWith(expect.objectContaining({ baseSeq: 8, url, surface: panel, detail }));
      expect(close).not.toHaveBeenCalled();
    }
  } finally { sessionStorage.removeItem(key); visible.mockRestore(); navigation.mockRestore(); vi.useRealTimers(); }
});

test.each(["close filters", "open another prize", "select a price"] as const)("a nested price wheel keeps its own turn while friends %s", async choice => {
  const url = "/browse?q=Sony#search-results";
  const prize = "/items/sony-headphones";
  history.replaceState({}, "", url);
  vi.useFakeTimers();
  const capture = vi.spyOn(document, "addEventListener");
  const visible = vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  const close = vi.fn();
  const send = vi.fn().mockImplementation(async message => ({ ...message, seq: 9 }));
  const first: DemoView = { seq: 5, source: "friend", surface: "filters", url, detail: "all:all:0:featured::", mark: "", x: 500, y: 500 };
  const next: DemoView = choice === "select a price" ? first
    : { ...first, seq: 6, surface: "page", detail: undefined, url: choice === "open another prize" ? prize : url };
  const tree = (room: DemoView, wheel: boolean, detail = first.detail) => <>
    <button data-browse-filter aria-expanded="true">Filter</button>
    <dialog open><button aria-label="Close browse options" onClick={close}>×</button>
      <form data-demo-filter-draft={detail}>
        <button type="button" data-bound="minValue" aria-haspopup="dialog">From</button>
        {wheel && <dialog open data-demo-private-review aria-label="Minimum prize value" />}
      </form>
    </dialog>
    <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}} send={send} view={room} />
  </>;
  try {
    const view = render(tree(first, false));
    await act(() => vi.advanceTimersByTimeAsync(350));
    const listener = capture.mock.calls.find(([type, , useCapture]) => type === "click" && useCapture === true)?.[1];
    if (typeof listener !== "function") throw Error("Shared click listener did not mount");
    listener.call(document, { isTrusted: true, button: 0, target: screen.getByRole("button", { name: "From" }) } as unknown as MouseEvent);
    view.rerender(tree(next, true));
    await act(() => vi.advanceTimersByTimeAsync(700));
    expect(close).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    const committedDetail = "custom:all:0:featured:10:";
    if (choice === "select a price") window.dispatchEvent(new Event("zl-demo-page-detail-edited"));
    view.rerender(tree(next, false, choice === "select a price" ? committedDetail : first.detail));
    await act(() => vi.advanceTimersByTimeAsync(350));
    if (choice === "select a price") expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ surface: "filters", detail: committedDetail }));
    else if (choice === "open another prize") expect(router.replace).toHaveBeenCalledWith(prize);
    else expect(close).toHaveBeenCalled();
  } finally {
    capture.mockRestore();
    visible.mockRestore();
    vi.useRealTimers();
  }
});

test("an offline filter submission holds the local drawer until it is dismissed", async () => {
  const url = "/browse?q=Sony";
  const chosen = "/browse?q=Nintendo#search-results";
  const first: DemoView = { seq: 5, source: "friend", surface: "filters", url, detail: "all:all:0:featured::", mark: "", x: 500, y: 500 };
  const moved: DemoView = { ...first, seq: 6, surface: "page", url: chosen, detail: undefined };
  const send = vi.fn();
  const close = vi.fn();
  const tree = (room: DemoView, open: boolean) => <>
    <button data-browse-filter aria-expanded={open}>Filter</button>
    {open && <dialog open><button aria-label="Close browse options" onClick={close}>×</button>
      <form data-demo-offline-filters data-demo-filter-draft="75:all:0:featured::75"><input type="search" defaultValue="Garmin" /></form>
    </dialog>}
    <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}} send={send} view={room} />
  </>;
  history.replaceState({}, "", url);
  vi.useFakeTimers();
  const visible = vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  try {
    const page = render(tree(first, true));
    await act(() => vi.advanceTimersByTimeAsync(300));
    page.rerender(tree(moved, true));
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(close).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
    expect(screen.getByRole("searchbox")).toHaveProperty("value", "Garmin");

    page.rerender(tree(moved, false));
    await act(() => vi.advanceTimersByTimeAsync(350));
    expect(router.push).toHaveBeenCalledWith(chosen);
    expect(send).not.toHaveBeenCalled();
  } finally {
    visible.mockRestore();
    vi.useRealTimers();
  }
});

test.each(["close", "escape", "back", "enter", "closed escape", "closed click"])("dismissing a focused retailer picker with %s follows the friend's chosen results", async action => {
  const url = "/browse?q=Sony", chosen = "/browse?q=Sony&retailer=Publix#search-results";
  history.replaceState({}, "", url);
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
  const capture = vi.spyOn(document, "addEventListener");
  const visible = vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  const send = vi.fn();
  const start: DemoView = { seq: 5, source: "friend", surface: "retailers", detail: "retailers:all", url, mark: "", x: 500, y: 500 };
  const next: DemoView = { ...start, seq: 6, url: chosen, surface: "page", detail: undefined };
  const tree = (room: DemoView, open: boolean) => <>
    <button data-browse-categories aria-expanded={open}>Categories</button>
    {open && <dialog open>
      <input type="search" /><button aria-label="Close browse options">×</button>
      <button data-demo-picker-mode="retailers" aria-pressed="true">Retailers</button><div data-demo-retailer-results="retailers:all" />
    </dialog>}
    <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}} send={send} view={room} />
  </>;
  function trusted(type: string, target: Element, values = {}) {
    const listener = capture.mock.calls.find(([name, , options]) => name === type && options === true)?.[1];
    if (typeof listener !== "function") throw Error("Expected document listener for " + type);
    listener.call(document, { type, isTrusted: true, target, ...values } as unknown as Event);
  }
  try {
    const page = render(tree(start, true));
    const input = screen.getByRole("searchbox"), close = screen.getByRole("button", { name: "Close browse options" });
    input.focus();
    trusted("input", input);
    await act(() => vi.advanceTimersByTimeAsync(200));
    page.rerender(tree(next, true));
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(router.push).not.toHaveBeenCalled();
    // A dialog's capture handler can close it before the document sees the same event.
    if (action.startsWith("closed ")) {
      input.closest("dialog")!.removeAttribute("open");
      page.rerender(tree(next, false));
    }
    if (action === "close" || action === "closed click") trusted("click", close, { button: 0 });
    else if (action === "back") fireEvent.popState(window);
    else if (action.endsWith("escape")) trusted("keydown", input, { key: "Escape" });
    else trusted("keydown", close, { key: "Enter" });
    input.blur();
    page.rerender(tree(next, false));
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(router.push).toHaveBeenCalledWith(chosen);
    expect(send).not.toHaveBeenCalled();
  } finally { visible.mockRestore(); capture.mockRestore(); vi.useRealTimers(); }
});

test.each(["deposit approval", "extra dollars draft"])("a friend's revised checkout reaches the visitor during or after a private review (%s)", async scenario => {
  const url = "/account/purchase-options/test-speaker";
  history.replaceState({}, "", url);
  vi.useFakeTimers();
  const capture = vi.spyOn(document, "addEventListener");
  const send = vi.fn();
  const first = "20000000-0000-4000-8000-000000000001.14900";
  const second = "20000000-0000-4000-8000-000000000002.14900";
  const start: DemoView = { seq: 4, source: "friend", surface: "page", url, detail: "pc1:k:" + first + "," + second + "/", mark: "", x: 500, y: 500 };
  const next = { ...start, seq: 5, detail: "pc1:k:" + first + "/" + second };
  const delivered = vi.fn((event: Event) => event.preventDefault());
  window.addEventListener("zl-demo-follow-purchase-choice", delivered);
  const approval = scenario === "deposit approval";
  const tree = (room: DemoView, open: boolean) => <>
    {open && <div data-demo-review><div role="dialog"><input aria-label="Deposit" type={approval ? "checkbox" : "text"} /></div></div>}
    <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}} send={send} view={room} />
  </>;
  try {
    const page = render(tree(start, true));
    await act(() => vi.advanceTimersByTimeAsync(300));
    delivered.mockClear();
    const field = screen.getByLabelText("Deposit");
    field.focus();
    const listener = capture.mock.calls.find(([type, , options]) => type === "input" && options === true)?.[1];
    if (typeof listener !== "function") throw Error("Expected shared checkout input listener");
    listener.call(document, { isTrusted: true, target: field } as unknown as Event);
    page.rerender(tree(next, true));
    await act(() => vi.advanceTimersByTimeAsync(300));
    if (!approval) {
      expect(delivered).not.toHaveBeenCalled();
      fireEvent.popState(window);
      page.rerender(tree(next, false));
      await act(() => vi.advanceTimersByTimeAsync(300));
    }
    expect(delivered).toHaveBeenCalledWith(expect.objectContaining({ detail: next.detail }));
    expect(send).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener("zl-demo-follow-purchase-choice", delivered);
    capture.mockRestore();
    vi.useRealTimers();
  }
});

test.each(["", "clicked"])("returning from a shared deposit reveals the retained row only on Back (tap marker %j)", async mark => {
  const id = "22222222-2222-4222-8222-222222222222";
  const receipt = "/account/wallet?deposit=purchase_fund_" + id + "&view=history#purchase-deposit";
  const list = "/account/wallet?landing=balance&view=history#balance";
  const detail = "ledger:funding~" + id + "~";
  const start: DemoView = { seq: 5, source: "friend", surface: "page", url: receipt, mark: "", detail, x: 500, y: 500 };
  const send = vi.fn().mockResolvedValue(null);
  const followed = vi.fn();
  const view = (room: DemoView) => <><nav id="wallet-transaction-list-filters" data-demo-page-detail={detail} />
    <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}} send={send} view={room} /></>;
  history.replaceState({}, "", receipt);
  vi.useFakeTimers();
  window.addEventListener("zl-demo-follow-page-detail", followed);
  try {
    const page = render(view(start));
    vi.spyOn(screen.getByRole("navigation"), "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
    await act(() => vi.advanceTimersByTimeAsync(300));
    page.rerender(view({ ...start, seq: 6, url: list, mark }));
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(router.push).toHaveBeenCalledWith(list);
    history.replaceState({}, "", list);
    await act(() => vi.advanceTimersByTimeAsync(1300));
    expect(followed).toHaveBeenCalledTimes(mark ? 0 : 1);
    expect(send).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener("zl-demo-follow-page-detail", followed);
    vi.useRealTimers();
  }
});

test.each([
  ["reward", false, false], ["reward", false, true], ["reward", true, true],
  ["deposit", false, false], ["deposit", false, true], ["deposit", true, true],
] as const)("returning to a transaction during %s reload (friend moved %s, landing after first poll %s)", async (kind, moved, lateLanding) => {
  const id = "22222222-2222-4222-8222-222222222222";
  const pass = kind === "reward" ? "/account/wallet?rewardId=33333333-3333-4333-8333-333333333333&transaction=" + id + "&walletView=1"
    : "/account/wallet?deposit=purchase_fund_" + id + "&view=history&walletView=1#purchase-deposit";
  const returned = "/account/wallet?transaction=" + id + "&view=history&walletView=1#transaction-" + id;
  history.replaceState({}, "", lateLanding ? pass : returned);
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
  const navigation = vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ name: location.origin + pass, type: "reload" }] as PerformanceNavigationTiming[]);
  const view: DemoView = { seq: 8, source: "friend", surface: "page", url: pass, mark: "", x: 500, y: 500 };
  const send = vi.fn().mockImplementation(async message => ({ ...message, seq: 9 }));
  try {
    const tree = (room: DemoView) => <><ul><li id={"transaction-" + id}><a href={pass} data-wallet-deposit>View deposit receipt</a></li></ul>
      <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}} send={send} view={room} /></>;
    const page = render(tree(view));
    if (lateLanding) {
      await act(() => vi.advanceTimersByTimeAsync(300));
      expect(send).not.toHaveBeenCalled();
      history.replaceState({}, "", returned);
      if (moved) page.rerender(tree({ ...view, seq: 9, url: "/browse" }));
    }
    await act(() => vi.advanceTimersByTimeAsync(400));
    if (moved) {
      expect(router.push).toHaveBeenCalledWith("/browse");
      expect(send).not.toHaveBeenCalled();
    } else {
      expect(send).toHaveBeenCalledWith(expect.objectContaining({ baseSeq: 8, url: returned, surface: "page" }));
      expect(router.push).not.toHaveBeenCalledWith(pass);
    }
  } finally { vi.useRealTimers(); navigation.mockRestore(); }
});

test.each([
  ["reload", false, false], ["reload", true, false], ["reload", true, true],
  ["navigate", false, false], ["navigate", false, true],
] as const)("Back to the selected search result during product %s (late landing %s, newer room choice %s)", async (type, late, newer) => {
  const result = "/browse?q=Sony#prize-sony-headphones";
  const product = "/items/sony-headphones?from=" + encodeURIComponent(result) + (type === "navigate" ? "#enter-entry" : "");
  const key = "zl-shared-navigation-4827";
  const view: DemoView = { seq: 8, source: "guest", surface: "page", url: product, mark: "", x: 500, y: 500 };
  const other = { ...view, seq: 9, url: "/browse?q=Nintendo" };
  history.replaceState({}, "", late ? product : result);
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
  const navigation = vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ name: location.origin + (type === "reload" ? product : result), type }] as PerformanceNavigationTiming[]);
  const referrer = vi.spyOn(document, "referrer", "get").mockReturnValue(location.origin + product.split("#")[0]);
  const send = vi.fn().mockImplementation(async message => ({ ...message, seq: 10 }));
  const tree = (room: DemoView) => <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}} send={send} view={room} />;
  try {
    if (type === "navigate") sessionStorage.setItem(key, JSON.stringify({ previous: product, url: newer ? result : null, productView: { seq: 8, source: "guest" }, at: Date.now() }));
    const page = render(tree(newer && !late ? other : view));
    if (late) {
      await act(() => vi.advanceTimersByTimeAsync(300));
      history.replaceState({}, "", result);
      if (newer) page.rerender(tree(other));
    }
    await act(() => vi.advanceTimersByTimeAsync(400));
    if (newer) {
      expect(send).not.toHaveBeenCalled();
      expect(router.push).toHaveBeenCalledWith(other.url);
    } else {
      expect(send).toHaveBeenCalledWith(expect.objectContaining({ baseSeq: 8, url: result, surface: "page" }));
      expect(router.push).not.toHaveBeenCalledWith(product);
    }
  } finally { sessionStorage.removeItem(key); referrer.mockRestore(); navigation.mockRestore(); vi.useRealTimers(); }
});

test.each([false, true])("an older presenter's weekly receipt opens on the matching screen (desktop %s)", async desktop => {
  const id = "22222222-2222-4222-8222-222222222222", key = "purchase_fund_" + id;
  const shopping = "browse=%2Fbrowse%3Fq%3DSony&from=sony-wh-1000xm5-headphones";
  const url = "/account/wallet?" + shopping + "&transaction=" + id + "&view=history&weeklyDeposit=" + key + "#weekly-deposit-heading";
  history.replaceState({}, "", "/browse");
  vi.stubGlobal("matchMedia", () => ({ matches: desktop }));
  const view: DemoView = { seq: 12, source: "friend", surface: "page", url, mark: "", x: 500, y: 500 };
  render(<SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}} send={vi.fn()} view={view} />);
  const receipt = desktop ? "view=history&weeklyDeposit=" + key + "#weekly-deposit-heading"
    : "depositRow=" + key + "&panel=deposits&view=history#payment-deposits";
  await waitFor(() => expect(router.push).toHaveBeenCalledWith(sharedDestination("/account/wallet?" + shopping + "&" + receipt)));
});

test.each([
  ["/browse?q=gift+card", "/browse?q=gift+card", true],
  ["/rewards/amazon", "/rewards/amazon", true],
  ["/browse?maxValue=50", "/browse?q=gift+card", false],
] as const)("following a prize from %s keeps the Back bookmark only for its matching list %s", async (local, presenter, matching) => {
  const slug = "amazon-50-gift-card";
  const anchor = "prize-" + slug;
  const product = (list: string) => "/items/" + slug + "?from=" + encodeURIComponent(list + "#" + anchor);
  history.replaceState({ saved: 1 }, "", local + "#prize-previous");
  const historySize = history.length;
  const view: DemoView = { seq: 12, source: "friend", surface: "page", url: sharedDestination(product(presenter))!, mark: "", x: 500, y: 500 };
  render(<>{local.startsWith("/rewards/") ? <a id={anchor} href={product(local)}>Select $50</a>
    : <article id={anchor}><a href={product(local)}>Select $50</a></article>}
    <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}} send={vi.fn()} view={view} /></>);
  await waitFor(() => expect(router.push).toHaveBeenCalledWith(view.url));
  expect(location.hash).toBe(matching ? "#" + anchor : "#prize-previous");
  expect(history.state.saved).toBe(1);
  expect(history.length).toBe(historySize);
});

test.each(["/", "/?reward-brand=amazon#popular-rewards"])("following a retailer from %s bookmarks the selected homepage brand", async home => {
  history.replaceState({}, "", home);
  const view: DemoView = { seq: 12, source: "friend", surface: "page", url: "/rewards/petsmart", mark: "", x: 500, y: 500 };
  render(<><main id="popular-rewards"><Link href="/rewards/petsmart">PetSmart</Link></main>
    <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}} send={vi.fn()} view={view} /></>);
  await waitFor(() => expect(router.push).toHaveBeenCalledWith(view.url));
  expect(location.search + location.hash).toBe("?reward-brand=petsmart#popular-rewards");
  expect(history.state.zeroLossAccountHistoryReturn).toMatchObject({ source: location.href, href: "/rewards/petsmart", index: 0 });
});

test.each([
  ["ending-prize", "ending-soon", ""],
  ["choice-prize", "dollar-choice-title", "#entry-action"],
  ["upgrade-prize", "dollar-choice-light-title", "#entry-action"],
  ["marketplace-prize", "marketplace-mosaic-title", ""],
])("the follower's Back entry retains the exact homepage %s link", async (parameter, section, hash) => {
  history.replaceState({}, "", "/");
  const slug = "playstation-5-slim";
  const from = "/?" + parameter + "=" + slug + "#" + section;
  const href = "/items/" + slug + "?from=" + encodeURIComponent(from) + hash;
  const view: DemoView = { seq: 12, source: "friend", surface: "page", url: sharedDestination(href)!, mark: "", x: 500, y: 500 };
  render(<><main><a href={"/items/" + slug}>Another link to the same prize</a><a href={href}>Selected prize</a></main>
    <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}} send={vi.fn()} view={view} /></>);
  await waitFor(() => expect(router.push).toHaveBeenCalledWith(view.url));
  expect(location.pathname + location.search + location.hash).toBe(from);
  expect(history.state.zeroLossAccountHistoryReturn).toMatchObject({ href, source: location.href });
});

test("a rapid receipt selection uses the visible week while its navigation is still pending", () => {
  const wallet = "/account/wallet?view=history";
  const key = "purchase_fund_22222222-2222-4222-8222-222222222222";
  history.replaceState({}, "", wallet);
  const view: DemoView = { seq: 8, source: "friend", url: wallet, surface: "page", mark: "", x: 500, y: 500 };
  const send = vi.fn().mockResolvedValue({ ...view, seq: 9 });
  const capture = vi.spyOn(document, "addEventListener");
  try {
    render(<><details data-demo-weekly-receipt={key} data-demo-deposit-week="2026-11-30"><summary>Fourth deposit</summary></details>
      <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}} send={send} view={view} /></>);
    const click = capture.mock.calls.find(([type, , options]) => type === "click" && options === true)?.[1];
    if (typeof click !== "function") throw new Error("Missing shared navigation listener");
    click.call(document, { target: screen.getByText("Fourth deposit"), isTrusted: true, button: 0 } as unknown as MouseEvent);
    const path = wallet + "&weeklyDeposit=" + key + "&depositWeek=2026-11-30#weekly-deposit-heading";
    expect(router.replace).toHaveBeenCalledWith(path, { scroll: false });
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ url: sharedDestination(path) }));
  } finally { capture.mockRestore(); }
});

test("the owner reopening their own personal link follows the guest's current shopping page", async () => {
  const link = "7".repeat(64) + "." + "8".repeat(64);
  history.replaceState({}, "", "/#demo-invite=" + link);
  const navigation = vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ name: location.href }] as PerformanceEntry[]);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal("fetch", vi.fn(async (_: string, init: RequestInit) => Response.json(
    JSON.parse(String(init.body)).action === "inspect" ? { sharedCode: "4827" } : {
      code: "4827", guest: false, guests: 1, paired: false, sharing: true, balance: 0,
      view: { seq: 6, source: "342f4ee4-f69b-4e27-910d-d65fae418805", surface: "page", url: "/browse?q=Sony", mark: "", x: 500, y: 500 },
    },
  )));
  try {
    render(<PersonalDemo hasDemoAccount />);
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/browse?q=Sony"));
    expect(screen.queryByRole("button", { name: "Join your friend’s demo" })).toBeNull();
  } finally { navigation.mockRestore(); }
});

test("pasting the four-digit tab label or a spaced code preserves its leading zero and waits for Continue", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const read = vi.fn().mockImplementation(async () => Response.json({ code: "4827", guest: false, guests: 0, paired: false, balance: 0 }));
  vi.stubGlobal("fetch", read);
  render(<PersonalDemo hasDemoAccount />);
  fireEvent.click(await screen.findByRole("button", { name: /Demo · 4827/ }));
  fireEvent.click(screen.getByRole("button", { name: "Enter code from my phone" }));
  const field = screen.getByPlaceholderText("4 digits") as HTMLInputElement;
  const requests = read.mock.calls.length;
  for (const text of [" 0172 ", "Shared demo · 01 72"]) {
    fireEvent.change(field, { target: { value: "9" } });
    fireEvent.paste(field, { clipboardData: { getData: () => text } });
    expect(field.value).toBe("0172");
  }
  expect(read.mock.calls).toHaveLength(requests);
  expect(screen.getByRole("button", { name: "Continue" }).hasAttribute("disabled")).toBe(false);
});

test("a paste cannot truncate two codes or change the code already submitted for pairing", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const wallet = { code: "4827", guest: false, guests: 0, paired: false, balance: 0 };
  let finish!: (response: Response) => void;
  const requested: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const data = JSON.parse(String(init.body));
    if (data.action !== "request") return Response.json(wallet);
    requested.push(data.value);
    return new Promise<Response>(resolve => { finish = resolve; });
  }));
  render(<PersonalDemo hasDemoAccount />);
  fireEvent.click(await screen.findByRole("button", { name: /Demo · 4827/ }));
  fireEvent.click(screen.getByRole("button", { name: "Enter code from my phone" }));
  const input = screen.getByPlaceholderText("4 digits") as HTMLInputElement;
  const submit = screen.getByRole("button", { name: "Continue" });
  const paste = (text: string) => fireEvent.paste(input, { clipboardData: { getData: () => text } });
  for (const text of ["0172\n4827", "01729", "0172 is old"]) {
    fireEvent.change(input, { target: { value: "1234" } });
    expect(paste(text)).toBe(false);
    expect(input.value).toBe("");
    expect(submit.hasAttribute("disabled")).toBe(true);
    expect(screen.getByLabelText("Enter or paste one four-digit demo code.")).toBe(input);
  }
  fireEvent.change(input, { target: { value: "019" } });
  input.setSelectionRange(2, 3);
  expect(paste("72")).toBe(true);
  input.setSelectionRange(3, 3);
  expect(paste("72")).toBe(false);
  paste("Demo · 0172");
  fireEvent.click(submit);
  expect(input.readOnly).toBe(true);
  expect(paste("8888")).toBe(false);
  expect(input.value).toBe("0172");
  expect(requested).toEqual(["0172"]);
  await act(async () => finish(Response.json({ ...wallet, waiting: true })));
});

test.each(["leave", "ended"])("returning to an original demo after a full navigation rejoins its guest's current product (%s)", async action => {
  history.replaceState({}, "", "/browse");
  const product = "/items/exploding-kittens-original";
  const navigation = vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ name: location.href }] as PerformanceEntry[]);
  const key = "zl-demo-wallet-return";
  try {
    sessionStorage.setItem(key, JSON.stringify({ code: "4827", action, at: Date.now() }));
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => Response.json({
      code: "4827", guest: false, guests: 1, paired: false, sharing: true, balance: 1000, notice: null,
      view: { seq: 12, source: "342f4ee4-f69b-4e27-910d-d65fae418805", surface: "page", url: product, mark: "", x: 500, y: 500 },
    })));
    render(<PersonalDemo hasDemoAccount />);
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(product));
    expect(sessionStorage.getItem(key)).toBeNull();
  } finally {
    navigation.mockRestore();
    sessionStorage.removeItem(key);
  }
});

test.each(["acknowledge", "close", "other tab"])("returning to a demo with a guest follows their prize after disconnection (%s)", async dismiss => {
  history.replaceState({}, "", "/browse");
  const navigation = vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ name: location.href, type: "navigate" }] as PerformanceNavigationTiming[]);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const prize = "/items/babys-essentials-bundle";
  let ended = true;
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    if (JSON.parse(String(init.body)).action === "ack") ended = false;
    return Response.json({
      code: "4827", guest: false, guests: 1, sharing: true, balance: 0,
      notice: ended ? { kind: "ended", code: "2345", balance: 600 } : null,
      view: { seq: 9, source: "342f4ee4-f69b-4e27-910d-d65fae418805", surface: "page", url: prize, mark: "", x: 500, y: 500 },
    });
  });
  try {
    render(<PersonalDemo hasDemoAccount />);
    await screen.findByRole("heading", { name: "Your friend ended sharing" });
    expect(router.push).not.toHaveBeenCalledWith(prize);
    if (dismiss === "other tab") {
      ended = false;
      fireEvent(window, new Event("focus"));
    } else {
      const name = dismiss === "close" ? "Close demo tools" : "Continue with my demo";
      fireEvent.click(screen.getByRole("button", { name }));
    }
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(prize));
  } finally {
    navigation.mockRestore();
  }
});

test.each([false, true])("ending sharing replaces a wallet's old product review, even on the same address (open %s)", async open => {
  const product = "/items/babys-essentials-bundle?quantity=2#entry-action";
  history.replaceState({ "zeroLossDialog-product-entry": "review" }, "", product);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let ended = false;
  const read = vi.fn(async () => Response.json(ended
    ? { code: "1111", guest: false, guests: 0, balance: 0, notice: { kind: "ended", code: "2222", balance: 500 } }
    : { code: "2222", guest: true, guests: 1, balance: 500 }));
  vi.stubGlobal("fetch", read);
  try {
    render(<><dialog open={open} data-demo-review /><PersonalDemo hasDemoAccount /></>);
    await screen.findByRole("button", { name: /Shared demo · 2222/ });
    ended = true;
    fireEvent(window, new Event("focus"));
    if (open) {
      await waitFor(() => expect(history.state["zeroLossDialog-product-entry"]).toBeUndefined());
      expect(document.body.inert).toBe(true);
      expect(router.refresh).not.toHaveBeenCalled();
      expect(location.pathname + location.search + location.hash).toBe(product);
    } else {
      await screen.findByRole("heading", { name: "Your friend ended sharing" });
      expect(document.body.inert).toBeFalsy();
      expect(router.refresh).toHaveBeenCalled();
    }
  } finally { document.body.inert = false; }
});

test("the buyer keeps the recovery address while the friend only receives a verified receipt", async () => {
  const path = "/account/purchase-options/nintendo-switch";
  const receipt = "342f4ee4-f69b-4e27-910d-d65fae418805";
  const purchase = path + "?receipt=" + receipt;
  history.replaceState({}, "", purchase);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const presented: string[] = [];
  vi.stubGlobal("fetch", async (_url: string, options: RequestInit) => {
    const body = JSON.parse(String(options.body));
    if (body.action === "present") presented.push(JSON.parse(body.value).url);
    return Response.json({ code: "4827", guest: false, guests: 1, paired: false, sharing: true, balance: 0, notice: null, view: null });
  });
  const page = (pending: boolean) => <><main data-demo-unverified-purchase={pending ? receipt : undefined} /><PersonalDemo hasDemoAccount /></>;
  const screen = render(page(true));
  await waitFor(() => expect(presented).toContain(path));
  expect(location.pathname + location.search).toBe(purchase);
  expect(presented).not.toContain(purchase);
  screen.rerender(page(false));
  fireEvent(window, new Event("zl-demo-page-detail-edited"));
  await waitFor(() => expect(presented).toContain(purchase));
});

test.each(["#payment-methods", "#wallet-add-card", "#add-card"])("a guest opens the shared wallet panel %s in the current wallet document", async hash => {
  const wallet = "/account/wallet?view=history";
  history.replaceState({}, "", wallet + "#add-funds");
  const view: DemoView = { seq: 3, source: "other-browser", surface: "page", url: wallet + hash, mark: "", x: 500, y: 500 };
  render(<SharedDemoView code="4827" canLeadInitially={false} followExistingView following onShortfall={() => {}} paused={false} send={vi.fn()} view={view} />);
  await waitFor(() => expect(location.hash).toBe(hash));
  expect(router.replace).not.toHaveBeenCalled();
  expect(router.push).not.toHaveBeenCalled();
});

test("Back immediately after a followed menu closes and a new prize opens is shared with the presenter", async () => {
  const list = "/account/favorites?tab=shared";
  const item = "/account/favorites?share=342f4ee4-f69b-4e27-910d-d65fae418805&tab=shared";
  history.replaceState({}, "", list);
  const send = vi.fn().mockResolvedValue(null);
  const view: DemoView = { seq: 1, source: "other-browser", surface: "page", url: list, mark: "", x: 500, y: 500 };
  const page = (view: DemoView) => <><button aria-label="Open account menu" aria-expanded="true" />
    <button aria-label="Close account menu" onClick={() => screen.getByLabelText("Open account menu").setAttribute("aria-expanded", "false")} />
    <SharedDemoView code="4827" canLeadInitially={false} followExistingView following onShortfall={() => {}} paused={false} send={send} view={view} /></>;
  const mounted = render(page(view));
  const close = screen.getByLabelText("Close account menu");
  vi.spyOn(close, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  await waitFor(() => expect(screen.getByLabelText("Open account menu").getAttribute("aria-expanded")).toBe("false"));
  const follow = (event: Event) => {
    event.preventDefault();
    history.pushState({}, "", item);
  };
  window.addEventListener("zl-demo-follow-favorite", follow, { once: true });
  mounted.rerender(page({ ...view, seq: 2, url: item }));
  await waitFor(() => expect(location.search).toContain("share="));
  history.back();
  await waitFor(() => expect(send).toHaveBeenCalledWith(expect.objectContaining({ url: list, surface: "page" })));
});

test.each(["/terms", "/free-entry?offering=airpods", "/account/wallet", "/browse"])("a guest follows %s through the same open product instructions when the link exists", async url => {
  history.replaceState({}, "", "/items/airpods");
  const follow = vi.fn();
  const close = vi.fn();
  const visible = vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  try {
    const view: DemoView = { seq: 3, source: "other-browser", surface: "page", url, mark: "", x: 500, y: 500 };
    render(<>
      <button data-demo-product-info="entry-details" aria-expanded="true">Entry details</button>
      <dialog open>
        <button data-demo-close-info="entry-details" onClick={close}>Close</button>
        {["/terms", "/free-entry?offering=airpods", "/account/wallet"].map(href =>
          <a key={href} href={href} onClick={event => { event.preventDefault(); follow(href); }}>{href}</a>)}
      </dialog>
      <SharedDemoView code="4827" canLeadInitially={false} followExistingView following onShortfall={() => {}} paused={false} send={vi.fn()} view={view} />
    </>);
    if (url === "/browse") {
      await waitFor(() => expect(router.replace).toHaveBeenCalledWith(url));
      expect(follow).not.toHaveBeenCalled();
    } else {
      await waitFor(() => expect(follow).toHaveBeenCalledWith(url));
      expect(close).not.toHaveBeenCalled();
      expect(router.replace).not.toHaveBeenCalled();
    }
  } finally { visible.mockRestore(); }
});

test.each([true, false])("a shared ticket switches in place only when the current entry list recognizes it (%s)", async listed => {
  const id = "ent_" + "a".repeat(32);
  const next = "ent_" + "b".repeat(32);
  const start = "/account/entries/" + id + "?entries=first";
  const url = "/account/entries/" + next + "?entries=open";
  history.replaceState({}, "", start);
  const follow = vi.fn((event: Event) => {
    if (listed) { event.preventDefault(); history.replaceState(history.state, "", url); }
  });
  window.addEventListener("zl-demo-follow-entry-ticket", follow);
  try {
    const view: DemoView = { seq: 5, source: "other-browser", surface: "page", url, detail: "tickets:0", mark: "", x: 500, y: 500 };
    render(<SharedDemoView code="4827" canLeadInitially={false} followExistingView following onShortfall={() => {}} paused={false} send={vi.fn()} view={view} />);
    await waitFor(() => expect(follow).toHaveBeenCalledTimes(1));
    if (listed) {
      expect(location.pathname + location.search).toBe(url);
      expect(router.push).not.toHaveBeenCalled();
    } else expect(router.push).toHaveBeenCalledWith(url);
  } finally {
    window.removeEventListener("zl-demo-follow-entry-ticket", follow);
  }
});

test.each([
  { url: "/free-entry?offering=airpods", open: "postcard:note", closed: "postcard:artwork" },
  { url: "/account/orders", open: "order:342f4ee4-f69b-4e27-910d-d65fae418805", closed: "order-page:342f4ee4-f69b-4e27-910d-d65fae418805" },
])("following a dismissal on $url keeps the next browser Forward available without sending the friend back", async ({ url, open, closed }) => {
  history.replaceState({}, "", url);
  const view: DemoView = { seq: 8, source: "other-browser", surface: "page", url, detail: open, mark: "", x: 500, y: 500 };
  const send = vi.fn().mockResolvedValue(null);
  const page = (current: DemoView) => <><section data-demo-page-detail={open} /><SharedDemoView code="4827" canLeadInitially={false}
    followExistingView following paused={false} send={send} view={current} onShortfall={() => {}} /></>;
  vi.useFakeTimers();
  const mounted = render(page(view));
  const card = mounted.container.querySelector("section")!;
  vi.spyOn(card, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  const follow = (event: Event) => {
    card.dataset.demoPageDetail = (event as CustomEvent<string>).detail;
    queueMicrotask(() => window.dispatchEvent(new PopStateEvent("popstate")));
  };
  window.addEventListener("zl-demo-follow-page-detail", follow);
  try {
    await act(() => vi.advanceTimersByTimeAsync(300));
    mounted.rerender(page({ ...view, seq: 9, detail: closed }));
    await act(() => vi.advanceTimersByTimeAsync(450));
    expect(card.dataset.demoPageDetail).toBe(closed);
    expect(send).not.toHaveBeenCalled();
    card.dataset.demoPageDetail = open;
    fireEvent(window, new PopStateEvent("popstate"));
    await act(() => vi.advanceTimersByTimeAsync(150));
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ detail: open, baseSeq: 9 }));
  } finally {
    window.removeEventListener("zl-demo-follow-page-detail", follow);
    vi.useRealTimers();
  }
});

test.each(["Ending Soon", "search", "browser Back", "changed wallet", "request return", "request Back", "support return"])("leaving a private page preserves the right shared destination (%s)", async journey => {
  const ending = "/browse?sort=ending-soon#search-results";
  const search = "/browse?q=Sony#search-results";
  const reward = "/account/orders?rewardId=342f4ee4-f69b-4e27-910d-d65fae418805&details=1#fulfillment-records";
  const companion: DemoView = { seq: 20, source: "friend", surface: "page", url: "/browse?q=Dunkin#search-results", mark: "", x: 500, y: 500 };
  const send = vi.fn().mockResolvedValue(null);
  const tree = (onStore: boolean, walletId = "original-demo-wallet") => <PersonalDemoSession active walletId={walletId}>
    <header data-menu-layout="compact"><Link href={ending}>Ending Soon</Link></header>
    {!onStore && <div id="product-request"><Link href={search}>Back to search</Link></div>}
    {!onStore && <section id="report-problem"><Link href={reward}>Back to this reward</Link></section>}
    {onStore && <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}} send={send} view={companion} />}
  </PersonalDemoSession>;
  const request = journey.startsWith("request");
  const support = journey === "support return";
  history.replaceState({}, "", support ? "/support" : request ? "/contact/product-request" : journey === "search" ? "/login" : "/signup");
  const listeners = vi.spyOn(window, "addEventListener");
  vi.useFakeTimers();
  try {
    const mounted = render(tree(false));
    if (journey === "search") fireEvent(window, new CustomEvent(SHARED_SHOPPING_DESTINATION, { detail: search }));
    else {
      const click = listeners.mock.calls.find(([name, , options]) => name === "click" && options === true)?.[1];
      if (typeof click !== "function") throw Error("Expected a capture listener for storefront links");
      const name = support ? "Back to this reward" : request ? "Back to search" : "Ending Soon";
      click.call(window, { type: "click", isTrusted: true, target: screen.getByRole("link", { name }), button: 0 } as unknown as Event);
    }
    expect(send).not.toHaveBeenCalled();
    const destination = support ? reward : journey === "search" || request ? search : ending;
    history.replaceState({}, "", destination);
    const back = journey === "browser Back" || journey === "request Back";
    if (back) fireEvent(window, new PopStateEvent("popstate"));
    mounted.rerender(tree(true, journey === "changed wallet" ? "different-demo-wallet" : undefined));
    await act(() => vi.advanceTimersByTimeAsync(500));
    if (back || journey === "changed wallet") {
      expect(router.push).toHaveBeenCalledWith(companion.url);
      expect(send).not.toHaveBeenCalled();
    } else {
      expect(send).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledWith(expect.objectContaining({ url: sharedDestination(destination), baseSeq: companion.seq }));
      expect(router.push).not.toHaveBeenCalled();
    }
  } finally {
    listeners.mockRestore();
    vi.useRealTimers();
  }
});

test.each([
  ["/browse?q=Lowes", "navigate", "/login"],
  ["/browse?sort=ending-soon#search-results", "navigate", "/login"],
  ["/account/wallet?view=history#balance", "navigate", "/login"],
  ["/browse?q=Lowes", "back_forward", "/login"],
  ["/browse?q=Film+scanner#search-results", "navigate", "/contact/product-request"],
  ["/browse?q=Film+scanner#search-results", "back_forward", "/contact/product-request"],
  ["/faq#faq-request-product", "navigate", "/contact/product-request"],
  ["/rewards/amazon#reward-brand-title", "navigate", "/contact/product-request"],
  ["/account/orders#fulfillment-records", "navigate", "/support"],
  ["/account/orders#fulfillment-records", "back_forward", "/support"],
  ["/items/samsung-m70h-tv", "navigate", "/account/crew"],
  ["/account/favorites?tab=shared", "navigate", "/account/crew"],
  ["/items/samsung-m70h-tv", "back_forward", "/account/crew"],
])("the browser's first navigation to %s (%s from %s) respects the shared room", async (result, type, origin) => {
  const companion: DemoView = { seq: 21, source: "friend", surface: "page", url: "/browse?q=Xbox#search-results", mark: "", x: 500, y: 500 };
  const send = vi.fn().mockResolvedValue(null);
  history.replaceState({}, "", result);
  vi.useFakeTimers();
  const from = vi.spyOn(document, "referrer", "get").mockReturnValue(new URL(origin, location.origin).href);
  const navigation = vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ name: location.href, type } as PerformanceNavigationTiming]);
  try {
    const page = <PersonalDemoSession active walletId="demo-wallet">
      <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}} send={send} view={companion} />
    </PersonalDemoSession>;
    const mounted = render(page);
    await act(() => vi.advanceTimersByTimeAsync(500));
    if (type === "navigate") {
      expect(send).toHaveBeenCalledWith(expect.objectContaining({ url: result, baseSeq: companion.seq }));
      expect(router.push).not.toHaveBeenCalled();
      mounted.unmount();
      send.mockClear();
      render(page);
      await act(() => vi.advanceTimersByTimeAsync(500));
    }
    expect(send).not.toHaveBeenCalled();
    expect(router.push).toHaveBeenCalledWith(companion.url);
  } finally {
    navigation.mockRestore();
    from.mockRestore();
    vi.useRealTimers();
  }
});

test.each(["saved ticket", "funding card"])("a private %s review can reopen and close while a friend continues shopping", async kind => {
  const savedTicket = kind === "saved ticket";
  const url = savedTicket ? "/account/entries/ent_" + "1".repeat(32) + "?filter=active#entry-details-intro" : "/account/wallet?view=history#add-card";
  const review = savedTicket ? url.split("?")[0] + "?quantity=3&review=entry#additional-entry-checkout" : "/account/wallet?view=history#funding-card-editor";
  const first: DemoView = { seq: 8, source: "friend", surface: "page", url, mark: "", x: 500, y: 500 };
  const send = vi.fn();
  const page = (privateReview: boolean, view: DemoView) => <>
    {privateReview && savedTicket && <div data-demo-review data-demo-private-entry-quote />}
    <SharedDemoView code="4827" canLeadInitially={false} followExistingView following onShortfall={() => {}} paused={false} send={send} view={view} />
  </>;
  vi.useFakeTimers();
  try {
    history.replaceState({}, "", url);
    const mounted = render(page(false, first));
    await act(() => vi.advanceTimersByTimeAsync(300));
    history.replaceState({}, "", review);
    mounted.rerender(page(true, first));
    fireEvent(window, new PopStateEvent("popstate"));
    await act(() => vi.advanceTimersByTimeAsync(300));
    const search = { ...first, seq: 9, url: "/browse?q=Sony" };
    mounted.rerender(page(true, search));
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(router.push).not.toHaveBeenCalled();
    history.replaceState({}, "", url);
    fireEvent(window, new PopStateEvent("popstate"));
    mounted.rerender(page(false, search));
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(router.push).toHaveBeenCalledWith(search.url);
    expect(send).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); }
});

test.each(["pagehide", "confirmed page", "restored only", "newer filter", "newer page"])("the first wallet filter after refresh respects the current room (%s)", async scenario => {
  const wallet = "/account/wallet?view=history#transactions";
  const today = "ledger:all:2026-12-02:2026-12-02:*";
  const picked = scenario !== "restored only";
  const detail = scenario === "newer filter" ? "ledger:entries" : today;
  const handoffKey = "zl-shared-navigation-4827" + (scenario === "confirmed page" ? "-confirmed-page" : "");
  const previous = { seq: 8, source: "friend" };
  const newer = scenario === "newer filter" || scenario === "newer page";
  const room: DemoView = { ...previous, seq: newer ? 9 : 8, detail, surface: "page",
    url: scenario === "newer page" ? "/browse?q=Sony" : wallet, mark: "", x: 500, y: 500 };
  const send = vi.fn().mockResolvedValue(null);
  const followed = vi.fn();
  history.replaceState({}, "", wallet);
  vi.useFakeTimers();
  const navigation = vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type: "reload", name: location.href }] as PerformanceNavigationTiming[]);
  const rects = vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  sessionStorage.setItem(handoffKey, JSON.stringify({ previous: wallet, view: previous, at: Date.now() }));
  window.addEventListener("zl-demo-follow-page-detail", followed);
  try {
    render(<>
      <nav id="wallet-transaction-list-filters" data-demo-page-detail="ledger:all" data-demo-picked-ledger={picked || undefined} />
      <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}} send={send} view={room} />
    </>);
    await act(() => vi.advanceTimersByTimeAsync(400));
    if (picked && !newer) {
      expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: wallet, detail: "ledger:all", baseSeq: 8 }));
      expect(followed).not.toHaveBeenCalled();
    } else {
      expect(send).not.toHaveBeenCalled();
      if (scenario === "newer page") expect(router.push).toHaveBeenCalledWith(room.url);
      else expect(followed).toHaveBeenCalledWith(expect.objectContaining({ detail }));
    }
  } finally {
    window.removeEventListener("zl-demo-follow-page-detail", followed);
    sessionStorage.removeItem(handoffKey);
    sessionStorage.removeItem("zl-shared-navigation-4827-confirmed-page");
    rects.mockRestore();
    navigation.mockRestore();
    vi.useRealTimers();
  }
});

test.each(["activity", "first activity selection", "reward history", "restored carousel", "newer selection", "newer destination",
  "order opened", "order closed", "order restored", "newer order view", "newer shopping from orders"])(
  "a shared gallery selection made before the room loads respects the current room (%s)", async scenario => {
    const rewards = scenario === "reward history";
    const orders = scenario.startsWith("order ") || scenario === "newer order view" || scenario === "newer shopping from orders";
    const wallet = "/account/wallet?rewardHistory=1&rewards=ready#reward-history";
    const url = rewards ? wallet : orders ? "/account/orders" : "/account/entries";
    const prefix = rewards ? "reward-history:" : orders ? "order:" : "activity:";
    const record = "ent_" + "1".repeat(32);
    const first = (scenario === "order opened" ? "order-page:" : prefix) + record;
    const picked = orders ? (scenario === "order opened" ? "order:" : "order-page:") + record : prefix + "ent_" + "2".repeat(32);
    const newest = prefix + "ent_" + "3".repeat(32);
    const newerSelection = scenario === "newer selection" || scenario === "newer order view";
    const newerDestination = scenario === "newer destination" || scenario === "newer shopping from orders";
    const changed = newerSelection || newerDestination;
    const restored = scenario === "restored carousel" || scenario === "order restored";
    const detail = scenario === "first activity selection" ? undefined : newerSelection ? newest : first;
    const previous = { seq: 18, source: "friend" };
    const room: DemoView = { ...previous, seq: changed ? 19 : 18, detail, surface: "page",
      url: newerDestination ? "/browse?q=Sony" : url, mark: "", x: 500, y: 500 };
    const key = "zl-shared-navigation-4827-confirmed-page";
    const send = vi.fn().mockResolvedValue(null);
    const followed = vi.fn();
    history.replaceState({}, "", url);
    vi.useFakeTimers();
    const navigation = vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type: "reload", name: location.href }] as PerformanceNavigationTiming[]);
    const rects = vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
    sessionStorage.setItem(key, JSON.stringify({ previous: url, view: previous, at: Date.now() }));
    window.addEventListener("zl-demo-follow-page-detail", followed);
    try {
      render(<>
        <div data-activity-gallery={!rewards && !orders || undefined} data-reward-history-rail={rewards || undefined} data-order-gallery={orders || undefined}
          data-demo-page-detail={picked} data-demo-picked-gallery={restored ? undefined : picked} />
        <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}} send={send} view={room} />
      </>);
      await act(() => vi.advanceTimersByTimeAsync(400));
      if (!restored && !changed) {
        expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url, detail: picked, baseSeq: 18 }));
        expect(followed).not.toHaveBeenCalled();
      } else {
        expect(send).not.toHaveBeenCalled();
        if (newerDestination) expect(router.push).toHaveBeenCalledWith(room.url);
        else expect(followed).toHaveBeenCalledWith(expect.objectContaining({ detail }));
      }
    } finally {
      window.removeEventListener("zl-demo-follow-page-detail", followed);
      sessionStorage.removeItem(key);
      rects.mockRestore();
      navigation.mockRestore();
      vi.useRealTimers();
    }
  }
);

test.each(["next", "all tickets", "both", "latest ticket choice", "latest destination", "passive restore", "private review"])(
  "a saved entry disclosure chosen before the room loads respects the shared snapshot (%s)", async scenario => {
    const ticket = "/account/entries/ent_" + "1".repeat(32) + "#entry-details-intro";
    const amount = entrySelectionMark(3, 300)!;
    const choseList = scenario === "all tickets" || scenario === "both";
    const choseNext = scenario !== "all tickets" && scenario !== "passive restore";
    const list = choseList ? "tickets:0" : "tickets:1";
    const next = choseList && !choseNext ? "next:1" : "next:0";
    const newerChoice = scenario === "latest ticket choice";
    const newerPage = scenario === "latest destination";
    const key = "zl-shared-navigation-4827-confirmed-page";
    const original = { seq: 12, source: "friend" };
    const latestAmount = newerChoice ? entrySelectionMark(4, 400)! : amount;
    const detail = `${list}~${latestAmount}~${next}`;
    const room: DemoView = { ...original, seq: newerChoice || newerPage ? 13 : 12, surface: "page", detail,
      url: newerPage ? "/browse?q=Sony" : ticket, mark: "", x: 500, y: 500 };
    const send = vi.fn().mockResolvedValue(null);
    const followed = vi.fn();
    const quantities = vi.fn();
    history.replaceState({}, "", ticket);
    vi.useFakeTimers();
    const navigation = vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type: "reload", name: location.href }] as PerformanceNavigationTiming[]);
    const rects = vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
    sessionStorage.setItem(key, JSON.stringify({ previous: ticket, view: original, at: Date.now() }));
    window.addEventListener("zl-demo-follow-page-detail", followed);
    window.addEventListener(FOLLOW_ENTRY_SELECTION, quantities);
    try {
      render(<>
        <section data-demo-ticket-list={choseList ? "tickets:1" : "tickets:0"} data-demo-picked-entry-section={choseList ? "tickets:1" : undefined} />
        <button type="button" data-demo-entry-next={choseNext ? "1" : "0"} data-demo-picked-entry-section={choseNext ? "next:1" : undefined}>What happens next</button>
        <section data-demo-additional-quantity={entrySelectionMark(1, 100)} />
        {scenario === "private review" && <div data-demo-review data-demo-private-entry-quote />}
        <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}} send={send} view={room} />
      </>);
      await act(() => vi.advanceTimersByTimeAsync(400));
      if (["next", "all tickets", "both"].includes(scenario)) {
        expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: ticket, detail: `tickets:1~${amount}~next:1`, baseSeq: 12 }));
        expect(followed).toHaveBeenCalledWith(expect.objectContaining({ detail: "tickets:1" }));
        expect(followed).toHaveBeenCalledWith(expect.objectContaining({ detail: "next:1" }));
        expect(quantities).toHaveBeenCalledWith(expect.objectContaining({ detail: amount }));
      } else {
        expect(send).not.toHaveBeenCalled();
        if (newerPage) expect(router.push).toHaveBeenCalledWith(room.url);
        if (newerChoice) {
          expect(followed).toHaveBeenCalledWith(expect.objectContaining({ detail: "next:0" }));
          expect(quantities).toHaveBeenCalledWith(expect.objectContaining({ detail: latestAmount }));
        }
      }
    } finally {
      window.removeEventListener("zl-demo-follow-page-detail", followed);
      window.removeEventListener(FOLLOW_ENTRY_SELECTION, quantities);
      sessionStorage.removeItem(key);
      rects.mockRestore();
      navigation.mockRestore();
      vi.useRealTimers();
    }
  }
);

test.each(["selected", "selected and expanded", "selected and remounted", "passive restore", "newer on origin", "newer destination", "changed return path", "private quote"])(
  "a numbered ticket selected before the first room read respects the confirmed view (%s)", async scenario => {
    const origin = "/account/entries/ent_" + "1".repeat(32) + "?entries=first&filter=active#entry-details-intro";
    const pickedTicket = "ent_" + "2".repeat(32);
    const target = `/account/entries/${pickedTicket}?entries=open&filter=active#entry-details-intro`;
    const current = scenario === "changed return path" ? target.replace("filter=active", "filter=all") : target;
    const source = { seq: 12, source: "friend" };
    const amount = entrySelectionMark(3, 300)!;
    const detail = `tickets:0~${amount}~next:1`;
    const newer = scenario.startsWith("newer");
    const expanded = scenario === "selected and expanded";
    const remounted = scenario === "selected and remounted";
    const room: DemoView = { ...source, seq: newer ? 13 : 12, surface: "page", detail,
      url: scenario === "newer destination" ? "/browse?q=Sony" : origin, mark: "", x: 500, y: 500 };
    const key = "zl-shared-navigation-4827-confirmed-page";
    let accepted: DemoView | null = null;
    const send = vi.fn(async (message: ViewMessage) => {
      if (remounted) accepted = { ...message, seq: room.seq + 1 };
      return accepted;
    });
    const followed = vi.fn();
    history.replaceState({}, "", current);
    vi.useFakeTimers();
    const navigation = vi.spyOn(performance, "getEntriesByType").mockReturnValue([
      { type: "reload", name: new URL(origin, location.origin).href } as PerformanceNavigationTiming,
    ]);
    const rects = vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
    sessionStorage.setItem(key, JSON.stringify({ previous: origin, view: source, at: Date.now() }));
    window.addEventListener(FOLLOW_ENTRY_SELECTION, followed);
    try {
      const page = (view: DemoView | null, replaced = false) => <>
        <section key={replaced ? "refreshed rail" : "original rail"} data-demo-ticket-list={expanded ? "tickets:1" : "tickets:0"} data-demo-picked-entry-section={expanded ? "tickets:1" : undefined}
          data-demo-picked-entry-ticket={replaced || scenario === "passive restore" ? undefined : pickedTicket} />
        <section data-demo-additional-quantity={entrySelectionMark(1, 100)} />
        {scenario === "private quote" && <div data-demo-review data-demo-private-entry-quote />}
        <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}} send={send} view={view} />
      </>;
      const mounted = render(page(room));
      await act(() => vi.advanceTimersByTimeAsync(400));
      if (scenario === "selected" || expanded || remounted) {
        expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: target, detail: expanded ? `tickets:1~${amount}~next:1` : detail, baseSeq: 12 }));
        expect(followed).toHaveBeenCalledWith(expect.objectContaining({ detail: amount }));
        expect(router.push).not.toHaveBeenCalled();
        if (remounted) {
          expect(accepted).not.toBeNull();
          followed.mockClear();
          mounted.rerender(page(accepted, true));
          // The replacement markup is already visible, but the first selection
          // event arrives before its controls have subscribed on WebKit.
          await act(() => vi.advanceTimersByTimeAsync(300));
          expect(followed.mock.calls.length).toBeGreaterThanOrEqual(2);
          expect(followed).toHaveBeenCalledWith(expect.objectContaining({ detail: amount }));
          mounted.container.querySelector<HTMLElement>("[data-demo-additional-quantity]")!.dataset.demoAdditionalQuantity = amount;
          const instructions = document.createElement("section");
          instructions.dataset.demoEntryNext = "1";
          mounted.container.append(instructions);
          followed.mockClear();
          await act(() => vi.advanceTimersByTimeAsync(500));
          expect(followed).not.toHaveBeenCalled();
          expect(send).toHaveBeenCalledTimes(1);
        }
      } else {
        expect(send).not.toHaveBeenCalled();
        if (newer) expect(router.push).toHaveBeenCalledWith(room.url);
      }
    } finally {
      window.removeEventListener(FOLLOW_ENTRY_SELECTION, followed);
      sessionStorage.removeItem(key);
      rects.mockRestore();
      navigation.mockRestore();
      vi.useRealTimers();
    }
  }
);

test.each(["tap", "Escape", "Enter"])("closing the wallet search with %s follows the companion’s latest page", async gesture => {
  const wallet = "/account/wallet?view=history#transactions";
  const first: DemoView = { seq: 8, source: "friend", surface: "page", url: wallet, mark: "", x: 500, y: 500 };
  const next = { ...first, seq: 9, url: "/browse?q=Nintendo#search-results" };
  const send = vi.fn().mockResolvedValue(null);
  const page = (view: DemoView) => <>
    <form role="search" aria-label="Search wallet transactions">
      <input aria-label="Search transactions" type="search" defaultValue="Walmart" />
      <button type="button" aria-label="Close transaction search">×</button>
    </form>
    <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}} send={send} view={view} />
  </>;
  history.replaceState({}, "", wallet);
  vi.useFakeTimers();
  const capture = vi.spyOn(document, "addEventListener");
  function trusted(type: string, target: Element, values = {}) {
    const listener = capture.mock.calls.find(([name, , options]) => name === type && options === true)?.[1];
    if (typeof listener !== "function") throw Error("Expected document listener for " + type);
    listener.call(document, { type, isTrusted: true, target, ...values } as unknown as Event);
  }
  try {
    const tick = () => act(() => vi.advanceTimersByTimeAsync(350));
    const mounted = render(page(first));
    await tick();
    const field = screen.getByRole("searchbox", { name: "Search transactions" });
    field.focus();
    trusted("input", field);
    mounted.rerender(page(next));
    await tick();
    expect(router.push).not.toHaveBeenCalled();

    if (gesture === "Escape") trusted("keydown", field, { key: "Escape" });
    else {
      const close = screen.getByRole("button", { name: "Close transaction search" });
      close.focus();
      if (gesture === "Enter") trusted("keydown", close, { key: "Enter" });
      trusted("click", close, { button: 0 });
    }
    await tick();
    expect(send).not.toHaveBeenCalled();
    expect(router.push).toHaveBeenCalledWith(next.url);
  } finally {
    capture.mockRestore();
    vi.useRealTimers();
  }
});

test.each(["tap", "Enter"])("closing a saved-ticket review opened by %s resumes the page held during entry edits", async gesture => {
  const ticket = "/account/entries/ent_" + "1".repeat(32);
  const overview = ticket + "?filter=active#entry-details-intro";
  const review = ticket + "?filter=active&quantity=2&review=entry#additional-entry-checkout";
  const first: DemoView = { seq: 8, source: "friend", surface: "page", url: overview, mark: "", x: 500, y: 500 };
  const shopping = { ...first, seq: 9, url: "/browse?q=Ryobi#search-results" };
  const send = vi.fn().mockResolvedValue(null);
  const page = (view: DemoView, reviewing = false) => <>
    <input aria-label="Number of additional entries" defaultValue="2" />
    {reviewing
      ? <div data-demo-review data-demo-private-entry-quote />
      : <button type="button" data-demo-entry-review-trigger>Add 2 more entries</button>}
    <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}} send={send} view={view} />
  </>;
  history.replaceState({}, "", overview);
  vi.useFakeTimers();
  const capture = vi.spyOn(document, "addEventListener");
  function trusted(type: string, target: Element, values = {}) {
    const listener = capture.mock.calls.find(([name, , options]) => name === type && options === true)?.[1];
    if (typeof listener !== "function") throw Error("Expected document listener for " + type);
    listener.call(document, { type, isTrusted: true, target, ...values } as unknown as Event);
  }
  try {
    const tick = () => act(() => vi.advanceTimersByTimeAsync(350));
    const mounted = render(page(first));
    await tick();
    const field = screen.getByRole("textbox", { name: "Number of additional entries" });
    field.focus();
    trusted("input", field);
    mounted.rerender(page(shopping));
    await tick();
    expect(router.push).not.toHaveBeenCalled();

    const open = screen.getByRole("button", { name: "Add 2 more entries" });
    open.focus();
    if (gesture === "Enter") trusted("keydown", open, { key: "Enter" });
    trusted("click", open, { button: 0 });
    history.pushState({}, "", review);
    mounted.rerender(page(shopping, true));
    await tick();
    expect(router.push).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();

    history.replaceState({}, "", overview);
    fireEvent(window, new PopStateEvent("popstate"));
    mounted.rerender(page(shopping));
    await tick();
    expect(router.push).toHaveBeenCalledWith(shopping.url);
    expect(send).not.toHaveBeenCalled();
  } finally {
    capture.mockRestore();
    vi.useRealTimers();
  }
});

test.each([false, true])("the wallet picker holds another page until the shopper leaves or commits an amount (commit %s)", async commit => {
  const url = "/account/wallet?view=history#add-funds";
  const prize = "/items/sony-headphones";
  history.replaceState({}, "", url);
  const first: DemoView = { seq: 8, source: "friend", url, surface: "page", mark: "", x: 500, y: 500 };
  const next: DemoView = { ...first, seq: 9, url: prize };
  const send = vi.fn().mockImplementation(async message => ({ ...message, seq: 10 }));
  const tree = (room: DemoView, open: boolean) => <>
    <section data-demo-chosen-detail="funding:700" />
    {open && <div data-demo-wallet-picker="choices" role="region" aria-label="Amount choices"><button>Choose $13</button></div>}
    <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}} send={send} view={room} />
  </>;
  vi.useFakeTimers();
  const visible = vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  try {
    const view = render(tree(first, true));
    await act(() => vi.advanceTimersByTimeAsync(400));
    view.rerender(tree(next, true));
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(router.push).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    if (commit) {
      view.container.querySelector("section")!.dataset.demoChosenDetail = "funding:1300";
      window.dispatchEvent(new Event("zl-demo-page-detail-edited"));
    }
    view.rerender(tree(next, false));
    await act(() => vi.advanceTimersByTimeAsync(400));
    if (commit) {
      expect(router.push).not.toHaveBeenCalled();
      expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url, detail: "funding:1300", baseSeq: 9 }));
    } else {
      expect(router.push).toHaveBeenCalledWith(prize);
      expect(send).not.toHaveBeenCalled();
    }
  } finally { visible.mockRestore(); vi.useRealTimers(); }
});

test("a committed funding amount takes over when a companion's older review arrives first", async () => {
  const url = "/account/wallet?view=history#balance";
  history.replaceState({}, "", url);
  const previous: DemoView = { seq: 8, source: "other-browser", surface: "page", url, mark: "", x: 500, y: 500 };
  const send = vi.fn().mockResolvedValueOnce({ ...previous, seq: 9, detail: "funding:700", mark: "fund700" })
    .mockImplementation(async message => ({ ...message, seq: 10 }));
  const page = render(<><section id="funding-amount" /><SharedDemoView code="4827" canLeadInitially={false} followExistingView following
    onShortfall={() => {}} paused={false} send={send} view={previous} /></>);
  const section = page.container.querySelector("section")!;
  vi.spyOn(section, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  section.dataset.demoChosenDetail = "funding:1300";
  fireEvent(window, new Event("zl-demo-page-detail-edited"));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  expect(send.mock.calls.map(([value]) => [value.detail, value.mark, value.baseSeq])).toEqual([
    ["funding:1300", "", 8], ["funding:1300", "", 9],
  ]);
});

test.each(["tap", "Enter"])("opening a local funding review by %s keeps the companion’s newer page", async gesture => {
  const wallet = "/account/wallet?view=history#add-funds";
  const browse = "/browse?q=Sony#search-results";
  const first: DemoView = { seq: 7, source: "friend", url: wallet, surface: "page", mark: "", x: 500, y: 500 };
  const moved: DemoView = { ...first, seq: 8, url: browse };
  const send = vi.fn().mockResolvedValue(null);
  const tree = (view: DemoView, review = false) => <>
    <section id="funding-amount"><input id="demo-funding-custom-amount" aria-label="Deposit amount" defaultValue="7" />
      <button data-demo-funding-review-trigger type="button">Review deposit</button>
    </section>
    {review && <dialog open aria-labelledby="confirm-funding-title"><h2 id="confirm-funding-title">Review $7</h2></dialog>}
    <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}} send={send} view={view} />
  </>;
  history.replaceState({}, "", wallet);
  vi.useFakeTimers();
  const capture = vi.spyOn(document, "addEventListener");
  const visible = vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  function trusted(type: string, target: Element, values = {}) {
    const listener = capture.mock.calls.find(([name, , options]) => name === type && options === true)?.[1];
    if (typeof listener !== "function") throw Error("Expected document listener for " + type);
    listener.call(document, { type, isTrusted: true, target, ...values } as unknown as Event);
  }
  try {
    const tick = () => act(() => vi.advanceTimersByTimeAsync(350));
    const page = render(tree(first));
    await tick();
    const field = screen.getByRole("textbox", { name: "Deposit amount" });
    field.focus();
    trusted("input", field);
    page.rerender(tree(moved));
    await tick();
    expect(router.push).not.toHaveBeenCalled();

    if (gesture === "Enter") trusted("keydown", field, { key: "Enter" });
    else {
      field.blur();
      page.container.querySelector("section")!.dataset.demoChosenDetail = "funding:700";
      fireEvent(window, new CustomEvent("zl-demo-page-detail-edited", { detail: "funding-draft" }));
      trusted("click", screen.getByRole("button", { name: "Review deposit" }), { button: 0 });
    }
    page.rerender(tree(moved, true));
    page.container.querySelector("section")!.dataset.demoChosenDetail = "funding:700";
    fireEvent(window, new CustomEvent("zl-demo-page-detail-edited", { detail: "funding-draft" }));
    fireEvent(window, new CustomEvent("zl-demo-funding-review", { detail: 700 }));
    await tick();
    expect(send).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();

    field.blur();
    page.rerender(tree(moved));
    await tick();
    expect(router.push).toHaveBeenCalledWith(browse);
    expect(send).not.toHaveBeenCalled();
  } finally {
    capture.mockRestore();
    visible.mockRestore();
    vi.useRealTimers();
  }
});

test("an additional-ticket count survives a competing update from the other reader", async () => {
  const url = "/account/entries/ent_" + "1".repeat(32) + "#entry-details-intro";
  history.replaceState({}, "", url);
  const previous: DemoView = { seq: 4, source: "friend", url, surface: "page", mark: "", x: 500, y: 500 };
  const send = vi.fn().mockResolvedValueOnce({ ...previous, seq: 5 })
    .mockImplementation(async message => ({ ...message, seq: 6 }));
  const page = render(<><section data-demo-additional-quantity={entrySelectionMark(5, 500)!} />
    <SharedDemoView code="4827" canLeadInitially={false} followExistingView following onShortfall={() => {}} paused={false} send={send} view={previous} /></>);
  vi.spyOn(page.container.querySelector("section")!, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  fireEvent(window, new CustomEvent(SHARED_ENTRY_SELECTION, { detail: { quantity: 5, totalCents: 500 } }));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  const detail = "tickets:0~" + entrySelectionMark(5, 500);
  expect(send.mock.calls.map(([message]) => [message.detail, message.baseSeq])).toEqual([[detail, 4], [detail, 5]]);
});

test("Back to wallet from an edited funding card takes companions to the requested balance", () => {
  history.replaceState({}, "", "/account/wallet?view=history#funding-card-editor");
  const friend: DemoView = { seq: 5, source: "friend", surface: "page", url: "/browse?q=Sony", mark: "", x: 500, y: 500 };
  const destination = "/account/wallet?landing=balance&view=history#balance";
  const send = vi.fn().mockResolvedValue(null);
  const capture = vi.spyOn(document, "addEventListener");
  try {
    render(<><form data-demo-card-draft="true"><Link data-demo-card-return href={destination}>Back to wallet</Link></form>
      <SharedDemoView code="4827" canLeadInitially={false} followExistingView following onShortfall={() => {}} paused={false} send={send} view={friend} /></>);
    const click = capture.mock.calls.find(([type, , options]) => type === "click" && options === true)?.[1];
    if (typeof click !== "function") throw new Error("Missing shared navigation listener");
    click.call(document, { target: screen.getByRole("link"), isTrusted: true, button: 0 } as unknown as MouseEvent);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ url: destination, baseSeq: friend.seq, surface: "page" }));
  } finally { capture.mockRestore(); }
});

test("a wallet link handled locally before the shared click listener still takes the next turn", async () => {
  const destination = "/account/wallet?landing=balance&view=history#balance";
  history.replaceState({}, "", destination);
  const friend: DemoView = { seq: 12, source: "friend", surface: "page", url: "/browse?q=Sony", mark: "", x: 500, y: 500 };
  const send = vi.fn().mockResolvedValueOnce({ ...friend, seq: 13 }).mockImplementation(async value => ({ ...value, seq: 14 }));
  const capture = vi.spyOn(document, "addEventListener");
  try {
    render(<SharedDemoView code="4827" canLeadInitially={false} followExistingView following onShortfall={() => {}} paused={false} send={send} view={friend} />);
    // WalletPaymentMethods has already opened #balance and unmounted the editor.
    const link = document.createElement("a");
    link.href = destination;
    link.setAttribute("data-demo-card-return", "");
    const click = capture.mock.calls.find(([type, , options]) => type === "click" && options === true)?.[1];
    if (typeof click !== "function") throw new Error("Missing shared navigation listener");
    click.call(document, { target: link, isTrusted: true, button: 0, defaultPrevented: true } as unknown as MouseEvent);
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(send.mock.calls.map(([view]) => [view.url, view.mark, view.baseSeq])).toEqual([
      [destination, "", 12], [destination, "", 13],
    ]);
  } finally { capture.mockRestore(); }
});

test("finishing a private Crew contact draft resumes the other shopper's search", async () => {
  history.replaceState({}, "", "/");
  const next = "/browse?q=Nintendo";
  const view: DemoView = { seq: 10, source: "friend", surface: "page", url: next, mark: "", x: 500, y: 500 };
  const send = vi.fn();
  const mounted = (editing: boolean) => <><h2 id="find-your-crew-heading" data-demo-chosen-detail="crew:closed" />
    {editing && <section data-demo-review="crew-contact" />}
    <SharedDemoView code="4827" canLeadInitially={false} followExistingView following onShortfall={() => {}} paused={false} send={send} view={view} /></>;
  vi.useFakeTimers();
  try {
    const page = render(mounted(true));
    await act(() => vi.advanceTimersByTimeAsync(450));
    expect(router.push).not.toHaveBeenCalledWith(next);
    fireEvent(window, new Event("zl-demo-page-detail-edited"));
    page.rerender(mounted(false));
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(router.push).toHaveBeenCalledWith(next);
    expect(send).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); }
});

test.each([false, true])("a private return retries a missed presenter change once unless the visitor leaves again (%s)", async cancel => {
  history.replaceState({}, "", "/support#report-problem");
  const previous: DemoView = { seq: 5, source: "other-browser", surface: "page", url: "/account/orders", mark: "", x: 500, y: 500 };
  let finish!: (view: DemoView) => void;
  const send = vi.fn().mockImplementationOnce(() => new Promise<DemoView>(resolve => { finish = resolve; }))
    .mockResolvedValue({ ...previous, seq: 7 });
  const capture = vi.spyOn(document, "addEventListener");
  try {
    render(<><Link href="/account/orders?details=1&order=ord_second" data-demo-return-order-reward="342f4ee4-f69b-4e27-910d-d65fae418805">Back to this order</Link>
      <SharedDemoView code="4827" canLeadInitially={false} followExistingView following onShortfall={() => {}} paused={false} send={send} view={previous} /></>);
    const click = capture.mock.calls.find(([type, , options]) => type === "click" && options === true)?.[1];
    if (typeof click !== "function") throw new Error("Missing shared navigation listener");
    click.call(document, { target: screen.getByRole("link"), isTrusted: true, button: 0 } as unknown as MouseEvent);
    expect(send).toHaveBeenCalledTimes(1);
    if (cancel) window.dispatchEvent(new PopStateEvent("popstate"));
    finish({ ...previous, seq: 6 });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(send).toHaveBeenCalledTimes(cancel ? 1 : 2);
    if (!cancel) expect(send.mock.calls[1][0]).toEqual({ ...send.mock.calls[0][0], baseSeq: 6, detail: "order:342f4ee4-f69b-4e27-910d-d65fae418805" });
  } finally {
    capture.mockRestore();
  }
});

test.each(["arrived", "still on list", "companion moved"])("opening Share before the next poll preserves the reached public prize (%s)", async scenario => {
  const list = "/account/entries?filter=prize";
  const reward = "/account/wallet?reward=ace-hardware&rewardId=342f4ee4-f69b-4e27-910d-d65fae418805&via=won";
  history.replaceState({}, "", list);
  const room: DemoView = { seq: 5, source: "other-browser", surface: "page", url: list, mark: "", x: 500, y: 500 };
  const capture = vi.spyOn(document, "addEventListener");
  const send = vi.fn().mockResolvedValue(null);
  const page = (view: DemoView) => <><Link href={reward}>My winning card</Link><button data-product-share="ace-hardware">Share</button>
    <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}} send={send} view={view} /></>;
  vi.useFakeTimers();
  try {
    const mounted = render(page(room));
    await act(() => vi.advanceTimersByTimeAsync(350));
    const click = capture.mock.calls.find(([type, , options]) => type === "click" && options === true)?.[1];
    if (typeof click !== "function") throw new Error("Missing shared navigation listener");
    click.call(document, { target: screen.getByRole("link"), isTrusted: true, button: 0 } as unknown as MouseEvent);
    if (scenario !== "still on list") history.replaceState({}, "", reward);
    if (scenario === "companion moved") mounted.rerender(page({ ...room, seq: 6, url: "/browse?q=Sony" }));
    click.call(document, { target: screen.getByRole("button", { name: "Share" }), isTrusted: true, button: 0 } as unknown as MouseEvent);
    window.dispatchEvent(new Event("zero-loss-open-product-share"));
    if (scenario === "arrived") expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: reward, surface: "page", mark: "", baseSeq: 5 }));
    else expect(send).not.toHaveBeenCalled();
  } finally { capture.mockRestore(); vi.useRealTimers(); }
});

test.each([false, true])("opening an extra-entry explanation preserves a friend's choice, including immediately on arrival (%s)", async justArrived => {
  history.replaceState({}, "", justArrived ? "/browse?q=Sony" : "/items/sony-headphones");
  vi.useFakeTimers();
  const capture = vi.spyOn(document, "addEventListener");
  const send = vi.fn().mockResolvedValue(null);
  const page = (opened: boolean) => <><button>Add one entry</button>{opened && <dialog open data-demo-review />}
    <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} view={null} send={send} onShortfall={() => {}} /></>;
  try {
    const mounted = render(page(false));
    await act(() => vi.advanceTimersByTimeAsync(200));
    if (justArrived) history.replaceState({}, "", "/items/sony-headphones");
    const click = capture.mock.calls.find(([type, , options]) => type === "click" && options === true)?.[1];
    if (typeof click !== "function") throw new Error("Missing shared navigation listener");
    click.call(document, { target: screen.getByRole("button", { name: "Add one entry" }), isTrusted: true, button: 0 } as unknown as MouseEvent);
    mounted.rerender(page(true));
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(send).not.toHaveBeenCalled();
    window.dispatchEvent(new CustomEvent("zl-demo-funding-shortfall", { detail: { kind: "entry", cents: 300 } }));
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ mark: "need300" }));
  } finally {
    capture.mockRestore();
    vi.useRealTimers();
  }
});

test.each(["wallet edit", "room left", "another destination"])("returning from Add funds shares the landed prize after a simultaneous %s", async scenario => {
  const wallet = "/account/wallet?panel=funding#add-funds";
  const prize = "/items/sony-headphones?quantity=3#entry-action";
  history.replaceState({}, "", wallet);
  const previous: DemoView = { seq: 8, source: "guest", surface: "page", url: wallet, mark: "", x: 500, y: 500 };
  const guestView = { ...previous, seq: 9, url: scenario === "room left" ? "/browse?q=Sony" : wallet, mark: "fund100" };
  const send = vi.fn().mockResolvedValueOnce(guestView).mockImplementation(async message => ({ ...message, seq: 10 }));
  const capture = vi.spyOn(document, "addEventListener");
  vi.useFakeTimers();
  try {
    render(<><a data-demo-journey-link href={prize}>Back to 3 selected entries</a>
      <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false}
        view={previous} send={send} onShortfall={() => {}} /></>);
    await act(() => vi.advanceTimersByTimeAsync(200));
    const click = capture.mock.calls.find(([type, , options]) => type === "click" && options === true)?.[1];
    if (typeof click !== "function") throw new Error("Missing shared navigation listener");
    click.call(document, { target: screen.getByRole("link"), isTrusted: true, button: 0 } as unknown as MouseEvent);
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(send).not.toHaveBeenCalled();
    history.replaceState({}, "", scenario === "another destination" ? "/faq" : prize);
    await act(() => vi.advanceTimersByTimeAsync(500));
    const expectedSequences = scenario === "wallet edit" ? [8, 9] : scenario === "room left" ? [8] : [];
    expect(send.mock.calls.map(([message]) => [message.url, message.baseSeq, message.mark]))
      .toEqual(expectedSequences.map(seq => [prize, seq, ""]));
    if (scenario === "room left") expect(router.push).toHaveBeenCalledWith(guestView.url);
  } finally { capture.mockRestore(); vi.useRealTimers(); }
});

test.each(["succeeded", "pending", "elsewhere"])("shared funding follows only the actual shopping return (%s)", async outcome => {
  history.replaceState({}, "", "/account/wallet?panel=funding#add-funds");
  const destination = "/items/sony-headphones?quantity=3#entry-action";
  const send = vi.fn().mockResolvedValue(null);
  vi.useFakeTimers();
  try {
    render(<SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false}
      view={null} send={send} onShortfall={() => {}} />);
    await act(() => vi.advanceTimersByTimeAsync(200));
    window.dispatchEvent(new CustomEvent(DEMO_FUNDING_CONTINUATION, { detail: destination }));
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(send).not.toHaveBeenCalled();
    if (outcome === "pending") window.dispatchEvent(new CustomEvent(DEMO_FUNDING_CONTINUATION, { detail: null }));
    history.replaceState({}, "", outcome === "elsewhere" ? "/faq" : destination.replace("#", "&funded=1#"));
    await act(() => vi.advanceTimersByTimeAsync(220));
    if (outcome === "succeeded") expect(send).toHaveBeenCalledWith(expect.objectContaining({ url: destination, surface: "page" }));
    else expect(send).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); }
});

test.each(["arrived", "cancelled", "other ticket"])("reviving a declined ticket shares only the saved return (%s)", async outcome => {
  const offer = "/account/purchase-options/dunkin?fromUpdates=1&option=ent_11111111111111111111111111111111&updateCategory=options";
  history.replaceState({}, "", "/account/declined-offers?offer=11111111-1111-4111-8111-111111111111");
  const send = vi.fn().mockResolvedValue(null);
  vi.useFakeTimers();
  try {
    render(<SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} view={null} send={send} onShortfall={() => {}} />);
    await act(() => vi.advanceTimersByTimeAsync(200));
    window.dispatchEvent(new CustomEvent("zl-demo-revive-continuation", { detail: offer }));
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(send).not.toHaveBeenCalled();
    if (outcome === "cancelled") window.dispatchEvent(new CustomEvent("zl-demo-revive-continuation", { detail: null }));
    history.replaceState({}, "", outcome === "other ticket" ? offer.replace("ent_1", "ent_2") : offer);
    await act(() => vi.advanceTimersByTimeAsync(220));
    if (outcome === "arrived") expect(send).toHaveBeenCalledWith(expect.objectContaining({ url: offer, surface: "page" }));
    else expect(send).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); }
});

test("a shared page that never reaches the room gets a bounded retry", async () => {
  history.replaceState({}, "", "/browse?q=books");
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const room = { code: "4827", guests: 1, guest: false, sharing: true, balance: 0, view: null as DemoView | null };
  const deadlines = new Map<AbortSignal, AbortController>();
  const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => {
    const controller = new AbortController();
    deadlines.set(controller.signal, controller);
    return controller.signal;
  });
  const attempts: ViewMessage[] = [];
  let stalled: AbortSignal | null | undefined;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const { action, value } = JSON.parse(String(init.body));
    if (action === "present") {
      attempts.push(JSON.parse(value));
      if (attempts.length === 1) {
        stalled = init.signal;
        return new Promise<Response>((_, reject) => stalled?.addEventListener("abort", () => reject(stalled?.reason), { once: true }));
      }
      room.view = { ...attempts[attempts.length - 1], seq: 1 };
    }
    return Response.json(room);
  }));
  try {
    render(<PersonalDemo hasDemoAccount />);
    await waitFor(() => expect(attempts).toHaveLength(1));
    expect(deadlines.has(stalled!)).toBe(true);
    await act(async () => { deadlines.get(stalled!)!.abort(); });
    await waitFor(() => expect(attempts).toHaveLength(2), { timeout: 4000 });
    expect(attempts[1]).toEqual(attempts[0]);
  } finally { timeout.mockRestore(); }
});

test.each(["delayed", "lost"])("an exact room snapshot releases the next shopping page when the first reply is %s", async reply => {
  vi.useFakeTimers();
  history.replaceState({}, "", "/browse?q=books");
  let failLate!: () => void;
  const send = vi.fn().mockImplementationOnce(() => new Promise((_, reject) => {
    failLate = () => reject(new Error("Response lost"));
  })).mockResolvedValue(null);
  const page = (view: DemoView | null) => <SharedDemoView code="4827" canLeadInitially followExistingView following
    onShortfall={() => {}} paused={false} send={send} view={view} />;
  try {
    const mounted = render(page(null));
    const tick = () => act(() => vi.advanceTimersByTimeAsync(200));
    await tick();
    expect(send).toHaveBeenCalledTimes(1);
    const saved: DemoView = { ...send.mock.calls[0][0], seq: 8 };
    if (reply === "lost") {
      failLate();
      await tick();
    }
    history.replaceState({}, "", "/browse?q=coffee");
    fireEvent(window, new PopStateEvent("popstate"));
    mounted.rerender(page({ ...saved, mark: "different" }));
    await tick();
    expect(send).toHaveBeenCalledTimes(1);
    mounted.rerender(page(saved));
    await tick();
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][0].url).toBe("/browse?q=coffee");
    if (reply === "delayed") failLate();
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(send).toHaveBeenCalledTimes(2);
  } finally { vi.useRealTimers(); }
});

test.each([true, false])("a lost tap reply is retried only when its room update was unconfirmed (%s)", async confirmed => {
  vi.useFakeTimers();
  history.replaceState({}, "", "/browse?q=tea");
  const send = vi.fn().mockRejectedValueOnce(new Error("Lost reply")).mockResolvedValue(null);
  const page = (view: DemoView | null) => <SharedDemoView code="4827" canLeadInitially followExistingView following
    onShortfall={() => {}} paused={false} send={send} view={view} />;
  try {
    const mounted = render(page(null));
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(send).toHaveBeenCalledTimes(1);
    if (confirmed) mounted.rerender(page({ ...send.mock.calls[0][0], seq: 3 }));
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(send).toHaveBeenCalledTimes(confirmed ? 1 : 2);
  } finally { vi.useRealTimers(); }
});

test("a refused offline search click holds the editor until the shopper leaves it", async () => {
  const local = "/browse?q=Sony";
  const remote = "/browse?q=Nintendo#search-results";
  const first: DemoView = { seq: 1, source: "friend", url: local, surface: "page", mark: "", x: 500, y: 500 };
  const send = vi.fn().mockResolvedValue(null);
  const tree = (view: DemoView) => <div data-shared-demo>
    <input type="search" aria-label="Search prizes" defaultValue="Dunkin" />
    <button type="button">Search</button>
    <SharedDemoView code="4827" canLeadInitially={false} followExistingView following
      onShortfall={() => {}} paused={false} send={send} view={view} />
  </div>;
  history.replaceState({}, "", local);
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  vi.useFakeTimers();
  try {
    const tick = () => act(() => vi.advanceTimersByTimeAsync(300));
    const app = render(tree(first));
    await tick();
    const field = screen.getByRole<HTMLInputElement>("searchbox");
    screen.getByRole("button", { name: "Search" }).focus();
    expect(keepSharedSearchFocusOffline(field)).toBe(true);
    online.mockReturnValue(true);
    app.rerender(tree({ ...first, seq: 2, url: remote }));
    await tick();
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe("Dunkin");
    expect(router.push).not.toHaveBeenCalled();

    field.blur();
    await tick();
    expect(router.push).toHaveBeenCalledWith(remote);
  } finally {
    online.mockRestore();
    vi.useRealTimers();
  }
});

test.each(["landed", "in flight", "newer remote", "private review"])("the remaining device reconnects after shopping alone (%s)", async scenario => {
  const previous = "/browse?q=desk";
  const chosen = "/browse?q=coffee#search-results";
  const oldView: DemoView = { seq: 8, source: "other-phone", url: previous, surface: "page", mark: "", x: 500, y: 500 };
  const send = vi.fn().mockResolvedValue(null);
  const page = (standby: boolean, view: DemoView | null) => <>
    {scenario === "private review" && <dialog open data-demo-private-review />}
    <SharedDemoView code="4827" canLeadInitially followExistingView following={!standby} standby={standby}
      onShortfall={() => {}} paused={false} send={send} view={view} /></>;
  history.replaceState({}, "", previous);
  vi.useFakeTimers();
  try {
    const tick = () => act(() => vi.advanceTimersByTimeAsync(220));
    const mounted = render(page(false, oldView));
    await tick();
    mounted.rerender(page(true, null));
    fireEvent(window, new CustomEvent(SHARED_SHOPPING_DESTINATION, { detail: chosen }));
    if (scenario !== "in flight") history.replaceState({}, "", chosen);
    await tick();
    expect(send).not.toHaveBeenCalled();
    const returning = scenario === "newer remote" ? { ...oldView, seq: 9, url: "/browse?q=speaker" } : oldView;
    mounted.rerender(page(false, returning));
    await tick();
    if (scenario === "landed" || scenario === "in flight") {
      expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: chosen, baseSeq: 8, surface: "page" }));
    } else {
      expect(send).not.toHaveBeenCalled();
      if (scenario === "newer remote") expect(router.push).toHaveBeenCalledWith(returning.url);
    }
  } finally { vi.useRealTimers(); }
});

test.each(["reload", "different page", "other wallet", "new visit", "private draft"])("shopping while alone survives only the same tab's ordinary reload (%s)", async scenario => {
  const desk = "/browse?q=desk", coffee = "/browse?q=coffee";
  const view: DemoView = { seq: 8, source: "phone", url: desk, surface: "page", mark: "", x: 500, y: 500 };
  const send = vi.fn().mockResolvedValue(null);
  const page = (standby: boolean, code = "4827") => <SharedDemoView code={code} canLeadInitially
    followExistingView following={!standby} standby={standby} onShortfall={() => {}} paused={false} send={send} view={standby ? null : view} />;
  const firstPage = (standby: boolean) => <>{scenario === "private draft" && standby && <dialog open data-demo-private-review />}{page(standby)}</>;
  vi.useFakeTimers();
  const navigation = vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type: scenario === "new visit" ? "navigate" : "reload", name: location.href }] as PerformanceNavigationTiming[]);
  try {
    const tick = () => act(() => vi.advanceTimersByTimeAsync(200));
    history.replaceState({}, "", desk);
    const first = render(firstPage(false));
    await tick();
    first.rerender(firstPage(true));
    history.replaceState({}, "", coffee);
    fireEvent(window, new Event("pagehide"));
    const recorded = JSON.parse(sessionStorage.getItem("zl-paired-page-reload-4827") ?? "null");
    if (scenario === "private draft") expect(recorded).toBeNull();
    else expect(recorded).toMatchObject({ url: coffee, moved: true, view: { seq: 8, source: "phone" } });
    first.unmount();
    if (scenario === "different page") history.replaceState({}, "", "/browse?q=other");
    const code = scenario === "other wallet" ? "9301" : "4827";
    const restored = render(page(true, code));
    await tick();
    expect(send).not.toHaveBeenCalled();
    restored.rerender(page(false, code));
    await tick();
    if (scenario === "reload") expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: coffee, baseSeq: 8 }));
    else expect(send).not.toHaveBeenCalled();
  } finally {
    sessionStorage.removeItem("zl-paired-page-reload-4827");
    navigation.mockRestore();
    vi.useRealTimers();
  }
});

test.each([
  ["/", "/items/samsung-m70h-tv?from=%2F%3Fending-prize%3Dsamsung-m70h-tv%23ending-soon", false, "catalog"],
  ["/", "/browse?category=groceries", false, "catalog"],
  ["/browse?category=groceries", "/items/publix-100-gift-card", false, "catalog"],
  ["/", "/browse?category=groceries", true, "catalog"],
  ["/items/publix-100-gift-card", "/", false, "header"],
  ["/browse?sort=ending-soon", "/browse?category=electronics", false, "header"],
  ["/items/publix-100-gift-card", "/account/wallet?view=history#balance", false, "header"],
  ["/items/publix-100-gift-card", "/account/entries?filter=active#my-activity-filters", false, "header"],
  ["/items/publix-100-gift-card", "/", true, "header"],
] as const)("a displayed shopping link opened before scripts load follows the room (%s to %s, newer choice %s, %s)", async (source, href, moved, placement) => {
  const key = "zl-shared-navigation-4827";
  const destination = sharedDestination(href)!;
  history.replaceState({}, "", source);
  vi.useFakeTimers();
  const timing = vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type: "navigate", name: location.origin + href }] as PerformanceNavigationTiming[]);
  const referrer = vi.spyOn(document, "referrer", "get").mockReturnValue(location.origin + source);
  const first: DemoView = { source: "friend", seq: 12, url: source, surface: "page", mark: "", x: 0, y: 0 };
  const send = vi.fn().mockImplementation(async message => ({ ...message, seq: 14 }));
  const view = (room: DemoView) => <SharedDemoView code="4827" canLeadInitially={false} followExistingView following view={room}
    send={send} paused={false} onShortfall={() => {}} />;
  try {
    const links = placement === "catalog" ? <main><a href={href}>Shop</a></main> :
      <header data-menu-layout="home-ending-search">
        <Link href="/">Home</Link><Link href="/browse?category=electronics">Electronics</Link>
        <Link data-demo-journey-link href="/account/entries?filter=active#my-activity-filters">Active entries</Link>
        <Link data-demo-journey-link data-demo-initial-href="/account/wallet?view=history#balance"
          href="/account/wallet?view=history&from=publix-100-gift-card&landing=balance#balance">Wallet</Link>
      </header>;
    const old = render(<>{links}{view(first)}</>);
    await act(() => vi.advanceTimersByTimeAsync(300));
    fireEvent(window, new Event("pagehide"));
    old.unmount();
    history.replaceState({}, "", href);
    render(view(moved ? { ...first, seq: 13, url: "/browse?category=electronics" } : first));
    await act(() => vi.advanceTimersByTimeAsync(400));
    if (moved) {
      expect(send).not.toHaveBeenCalled();
      expect(router.push).toHaveBeenCalledWith("/browse?category=electronics");
    } else expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: destination, baseSeq: first.seq }));
  } finally { sessionStorage.removeItem(key); timing.mockRestore(); referrer.mockRestore(); vi.useRealTimers(); }
});

test.each([false, true])("a new guest follows the page received during the wallet refresh (host moved: %s)", async moved => {
  const initial: DemoView = { source: "host", seq: 12, url: "/browse?sort=ending-soon", surface: "page", mark: "", x: 0, y: 0 };
  const latest = moved ? { ...initial, seq: 13, url: "/account/wallet?view=history#add-funds" } : initial;
  history.replaceState({}, "", "/");
  vi.useFakeTimers();
  const send = vi.fn(async () => null);
  const view = (page: DemoView, paused: boolean) => <SharedDemoView code="4827" canLeadInitially={false} followExistingView
    following paused={paused} view={page} send={send} onShortfall={() => {}} />;
  try {
    startShoppingHandoff("4827", initial);
    const mounted = render(view(initial, true));
    await act(() => vi.advanceTimersByTimeAsync(350));
    mounted.rerender(view(latest, true));
    await act(() => vi.advanceTimersByTimeAsync(350));
    expect(router.push).not.toHaveBeenCalled();

    mounted.rerender(view(latest, false));
    await act(() => vi.advanceTimersByTimeAsync(350));
    expect(router.push).toHaveBeenCalledExactlyOnceWith(latest.url);
    expect(send).not.toHaveBeenCalled();
  } finally {
    clearShoppingHandoff();
    vi.useRealTimers();
  }
});

test.each([
  ["/browse?sort=ending-soon", "/"],
  ["/browse?sort=ending-soon", "/browse?sort=ending-soon"],
  ["/browse?q=Sony", "/browse?category=electronics"],
])("a shared header click from %s keeps the chosen destination %s while a guest's wallet update arrives", async (origin, href) => {
  history.replaceState({}, "", origin);
  vi.useFakeTimers();
  const capture = vi.spyOn(document, "addEventListener");
  const first: DemoView = { source: "guest", seq: 12, url: origin, surface: "page", mark: "", x: 0, y: 0 };
  const funding: DemoView = { ...first, seq: 13, url: "/account/wallet?view=history#add-funds" };
  const send = vi.fn(async (message: ViewMessage): Promise<DemoView> => message.baseSeq === 12 ? funding : { ...message, seq: 14 });
  const tree = (view: DemoView) => <>
    <header data-menu-layout="home-ending-search"><a href={href}>Choose page</a></header>
    <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} view={view}
      send={send} onShortfall={() => {}} />
  </>;
  try {
    const mounted = render(tree(first));
    await act(() => vi.advanceTimersByTimeAsync(350));
    const click = capture.mock.calls.find(([type, , options]) => type === "click" && options === true)?.[1];
    if (typeof click !== "function") throw new Error("Shared click listener did not mount");
    click.call(document, { isTrusted: true, button: 0, target: screen.getByRole("link", { name: "Choose page" }), clientX: 10, clientY: 10 } as unknown as MouseEvent);
    await act(() => vi.advanceTimersByTimeAsync(350));
    mounted.rerender(tree(funding));
    await act(() => vi.advanceTimersByTimeAsync(350));
    expect(send.mock.calls.map(([message]) => [message.url, message.baseSeq])).toEqual([[href, 12], [href, 13]]);
    expect(send.mock.calls.every(([message]) => Boolean(message.mark))).toBe(true);
    expect(router.push).not.toHaveBeenCalledWith(funding.url);
    expect(router.replace).not.toHaveBeenCalledWith(funding.url);
  } finally { capture.mockRestore(); vi.useRealTimers(); }
});

test.each([
  ["host", "", false, "none", true], ["guest", "", false, "none", true], ["guest", "https://mail.example/", false, "none", true],
  ["guest", "", true, "none", true], ["host", "", true, "none", true],
  ["guest", "", false, "connection", true], ["guest", "", false, "decision", true], ["guest", "", true, "connection", true],
  ["guest", "", false, "connection", false], ["guest", "", false, "decision", false], ["guest", "", true, "connection", false],
] as const)("a %s opening a copied prize in the same tab respects the room's latest choice (referrer %s, moved %s, pause %s, pagehide %s)", async (role, referrer, moved, pause, pagehide) => {
  const source = "/items/previous-prize", destination = "/items/copied-prize";
  const first: DemoView = { source: "friend", seq: 12, url: source, surface: "page", mark: "", x: 0, y: 0 };
  const send = vi.fn().mockImplementation(async message => ({ ...message, seq: 14 }));
  const view = (room: DemoView, departure = false) => <SharedDemoView code="4827" canLeadInitially={role === "host"} followExistingView={role === "guest"}
    following paused={departure && pause !== "none"} blockHistoryHandoff={departure && pause === "decision"}
    view={room} send={send} onShortfall={() => {}} />;
  vi.useFakeTimers();
  const timing = vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type: "navigate", name: location.origin + source }] as PerformanceNavigationTiming[]);
  const referring = vi.spyOn(document, "referrer", "get").mockReturnValue(referrer);
  try {
    history.replaceState({}, "", source);
    const original = render(view(first, true));
    await act(() => vi.advanceTimersByTimeAsync(400));
    if (pagehide) fireEvent(window, new Event("pagehide"));
    original.unmount();
    send.mockClear();
    history.replaceState({}, "", destination);
    timing.mockReturnValue([{ type: "navigate", name: location.href }] as PerformanceNavigationTiming[]);
    render(<><main><button data-product-share="copied-prize">Share</button></main>{view(moved ? { ...first, seq: 13, url: "/browse" } : first)}</>);
    await act(() => vi.advanceTimersByTimeAsync(400));
    if (moved || pause === "decision") {
      expect(send).not.toHaveBeenCalled();
      expect(router.push).toHaveBeenCalledWith(moved ? "/browse" : source);
    } else expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: destination, baseSeq: 12 }));
  } finally {
    sessionStorage.removeItem("zl-shared-navigation-4827");
    sessionStorage.removeItem("zl-shared-navigation-4827-copied-prize");
    sessionStorage.removeItem("zl-shared-navigation-4827-confirmed-page");
    timing.mockRestore(); referring.mockRestore(); vi.useRealTimers();
  }
});

test.each([
  ["back", false, true], ["forward", false, true], ["newer turn", false, true], ["different room", false, true],
  ["back", true, true], ["forward", true, true],
  ["back", false, false], ["forward", true, false], ["newer turn", true, false], ["different room", false, false],
] as const)("history around a copied prize shares only the verified transition (%s, connection recovering %s, pagehide %s)", async (direction, recovering, pagehide) => {
  const origin = "/items/previous-prize?quantity=2#entry-action";
  const prize = "/items/copied-prize";
  const forward = direction === "forward";
  const [before, after] = forward ? [origin, prize] : [prize, origin];
  const first: DemoView = { source: "friend", seq: 13, url: before, surface: "page", mark: "", x: 0, y: 0 };
  const marker = "zl-shared-navigation-" + (direction === "different room" ? "1111" : "4827") + "-copied-prize";
  const send = vi.fn().mockImplementation(async message => ({ ...message, seq: 15 }));
  const view = (room: DemoView, paused = false) => <SharedDemoView code="4827" canLeadInitially={false} followExistingView following
    view={room} paused={paused} blockHistoryHandoff={false} send={send} onShortfall={() => {}} />;
  vi.useFakeTimers();
  const timing = vi.spyOn(performance, "getEntriesByType");
  try {
    sessionStorage.setItem(marker, JSON.stringify({ from: origin, prize, at: Date.now() }));
    history.replaceState({}, "", before);
    timing.mockReturnValue([{ type: "navigate", name: location.href }] as PerformanceNavigationTiming[]);
    const old = render(view(first, recovering));
    await act(() => vi.advanceTimersByTimeAsync(400));
    if (pagehide) fireEvent(window, new Event("pagehide"));
    old.unmount();
    history.replaceState({}, "", after);
    timing.mockReturnValue([{ type: "back_forward", name: location.href }] as PerformanceNavigationTiming[]);
    render(view(direction === "newer turn" ? { ...first, seq: 14, url: "/browse" } : first));
    await act(() => vi.advanceTimersByTimeAsync(400));
    if (direction === "newer turn" || direction === "different room") {
      expect(send).not.toHaveBeenCalled();
      expect(router.push).toHaveBeenCalledWith(direction === "newer turn" ? "/browse" : prize);
    } else expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: after, baseSeq: 13 }));
    if (direction === "back") {
      // The room accepted Back, but this tab hasn't received its next poll.
      fireEvent(window, new Event("pagehide"));
      const handoff = JSON.parse(sessionStorage.getItem("zl-shared-navigation-4827") ?? "null");
      expect(handoff).toMatchObject({ previous: origin, view: { seq: 15 } });
    }
  } finally {
    sessionStorage.removeItem("zl-shared-navigation-4827");
    sessionStorage.removeItem("zl-shared-navigation-4827-confirmed-page");
    sessionStorage.removeItem(marker);
    timing.mockRestore();
    vi.useRealTimers();
  }
});

const issuedOrderList = "/account/orders?filter=fulfilled#fulfillment-records";
const orderPaymentHistory = sharedDestination("/account/wallet?view=history&panel=transactions&fromOrders=1&orderFilter=fulfilled#transactions")!;
const issuedCardId = "11111111-1111-4111-8111-111111111111";
const issuedWalletCard = sharedDestination(`/account/wallet?reward=card-one&rewardId=${issuedCardId}&via=orders&orderFilter=fulfilled`)!;
const issuedCardList = sharedDestination(`/account/orders?filter=fulfilled&focusReward=${issuedCardId}#fulfillment-records`)!;
const selectedOrderNumber = "ord_443311";
const selectedIssuedOrder = sharedDestination(`/account/orders?order=${selectedOrderNumber}&filter=fulfilled#order-${selectedOrderNumber}`)!;
const selectedOrderPass = sharedDestination(`/account/wallet?reward=card-one&rewardId=${issuedCardId}&via=order-selection&orderFilter=fulfilled&order=${selectedOrderNumber}`)!;
const selectedRewardOrder = sharedDestination(`/account/orders?filter=fulfilled&rewardId=${issuedCardId}#fulfillment-records`)!;
const selectedRewardPass = sharedDestination(`/account/wallet?reward=card-one&rewardId=${issuedCardId}&via=order-selection&orderFilter=fulfilled`)!;
const selectedOrderDetails = sharedDestination(`/account/orders?order=${selectedOrderNumber}&filter=fulfilled&details=1#order-${selectedOrderNumber}`)!;
const shoppingReturnParam = "&rewardBrowse=" + encodeURIComponent("/browse?q=Dunkin#prize-dunkin-card");
const rewardOrderWithSearch = sharedDestination(selectedRewardOrder.replace("#", shoppingReturnParam + "#"))!;
const rewardPassWithSearch = sharedDestination(selectedRewardPass + shoppingReturnParam)!;

test.each([
  [issuedOrderList, orderPaymentHistory, false], [orderPaymentHistory, issuedOrderList, false],
  [issuedOrderList, orderPaymentHistory, true],
  [issuedOrderList, issuedWalletCard, false], [issuedWalletCard, issuedCardList, false],
  [issuedCardList, issuedWalletCard, true],
  [selectedOrderPass, selectedIssuedOrder, false], [selectedIssuedOrder, selectedOrderPass, false],
  [selectedRewardPass, selectedRewardOrder, false], [selectedOrderDetails, selectedOrderPass, false],
  [selectedIssuedOrder, selectedOrderPass, true],
  [rewardOrderWithSearch, rewardPassWithSearch, false], [rewardPassWithSearch, rewardOrderWithSearch, false],
] as const)("a native orders link tapped while scripts load follows the current room (%s to %s, newer room %s)", async (source, destination, moved) => {
  const key = "zl-shared-navigation-4827";
  history.replaceState({}, "", source);
  vi.useFakeTimers();
  const timing = vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type: "navigate", name: location.origin + destination }] as PerformanceNavigationTiming[]);
  const referrer = vi.spyOn(document, "referrer", "get").mockReturnValue(location.origin + source.split("#")[0]);
  const first: DemoView = { source: "friend", seq: 12, url: source, surface: "page", mark: "", x: 500, y: 500 };
  const send = vi.fn().mockImplementation(async message => ({ ...message, seq: 14 }));
  const view = (snapshot: DemoView) => <SharedDemoView code="4827" canLeadInitially={false} followExistingView following view={snapshot}
    send={send} paused={false} onShortfall={() => {}} />;
  try {
    const old = render(view(first));
    await act(() => vi.advanceTimersByTimeAsync(300));
    fireEvent(window, new Event("pagehide"));
    old.unmount();
    history.replaceState({}, "", destination);
    const next = moved ? { ...first, seq: 13, url: "/browse" } : first;
    render(view(next));
    await act(() => vi.advanceTimersByTimeAsync(400));
    if (moved) {
      expect(send).not.toHaveBeenCalled();
      expect(router.push).toHaveBeenCalledWith("/browse");
    } else expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: destination, baseSeq: 12 }));
  } finally { sessionStorage.removeItem(key); timing.mockRestore(); referrer.mockRestore(); vi.useRealTimers(); }
});

test.each([
  [issuedOrderList, orderPaymentHistory, false, false, true],
  [issuedOrderList, orderPaymentHistory, true, false, true],
  [orderPaymentHistory, issuedOrderList, false, false, true],
  [orderPaymentHistory, issuedOrderList, true, false, true],
  [issuedOrderList, orderPaymentHistory, true, true, false],
  [orderPaymentHistory, "/account/orders?filter=exceptions#fulfillment-records", true, false, false],
  [issuedCardList, issuedWalletCard, false, false, true],
  [issuedWalletCard, issuedCardList, true, false, true],
  [issuedWalletCard, issuedCardList.replace(issuedCardId, "22222222-2222-4222-8222-222222222222"), true, false, false],
  [issuedOrderList, issuedWalletCard.replace("fulfilled", "exceptions"), false, false, false],
  [issuedOrderList, issuedWalletCard.replace("via=orders", "via=order-selection"), false, false, false],
  [selectedIssuedOrder, selectedOrderPass, true, false, true],
  [selectedOrderPass, selectedIssuedOrder, false, false, true],
  [selectedOrderPass, selectedIssuedOrder.replaceAll(selectedOrderNumber, "ord_992200"), false, false, false],
  [selectedIssuedOrder, selectedOrderPass.replace(selectedOrderNumber, "ord_992200"), true, false, false],
  [selectedOrderPass, issuedCardList, false, false, false],
  [selectedRewardOrder, selectedRewardPass, false, false, true],
  [rewardOrderWithSearch, rewardPassWithSearch, true, false, true],
  [rewardOrderWithSearch, selectedRewardPass, true, false, false],
  [selectedRewardPass, selectedRewardOrder, true, false, true],
  [selectedRewardOrder, selectedRewardPass.replace(issuedCardId, "22222222-2222-4222-8222-222222222222"), false, false, false],
] as const)("a first tap after reloading orders or wallet history follows the same list (%s to %s, late %s, friend moved %s)", async (source, destination, late, moved, shouldFollow) => {
  history.replaceState({}, "", late ? source : destination);
  vi.useFakeTimers();
  const timing = vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type: "reload", name: location.origin + source }] as PerformanceNavigationTiming[]);
  const room: DemoView = { source: "friend", seq: 12, url: source, surface: "page", mark: "", x: 500, y: 500 };
  const send = vi.fn().mockImplementation(async message => ({ ...message, seq: 13 }));
  const view = (snapshot: DemoView) => <SharedDemoView code="4827" canLeadInitially={false} followExistingView following
    view={snapshot} send={send} paused={false} onShortfall={() => {}} />;
  try {
    const page = render(view(room));
    if (late) {
      await act(() => vi.advanceTimersByTimeAsync(300));
      history.replaceState({}, "", destination);
      if (moved) page.rerender(view({ ...room, seq: 13, url: "/browse" }));
    }
    await act(() => vi.advanceTimersByTimeAsync(400));
    if (shouldFollow) expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: destination, baseSeq: 12 }));
    else expect(send).not.toHaveBeenCalled();
  } finally { timing.mockRestore(); vi.useRealTimers(); }
});

const purchaseReceiptId = "342f4ee4-f69b-4e27-910d-d65fae418805";
const purchaseReceipt = "/account/purchase-options/card-one?receipt=" + purchaseReceiptId;
const purchasedCard = sharedDestination(`/account/wallet?reward=card-one&rewardId=${issuedCardId}&via=purchase&receipt=${purchaseReceiptId}#reward-pass`)!;
const checkoutCards = sharedDestination(`/account/wallet?checkout=card-one&receipt=${purchaseReceiptId}&card=${issuedCardId}#checkout-gift-cards`)!;
const productEntry = "/items/card-one#entry-action";
const freeEntrySheet = "/free-entry?offering=card-one#free-entry-intro";
const entryFunding = "/account/wallet?from=card-one&view=history#add-funds";
const receivedPrize = "/account/favorites?share=11111111-1111-4111-8111-111111111111&tab=shared";
const declinedList = "/account/favorites?tab=shared&view=declined";
const declinedPrize = receivedPrize + "&view=declined";
const receivedProduct = sharedDestination("/items/card-one?from=" + encodeURIComponent(receivedPrize))!;
const declinedProduct = sharedDestination("/items/card-one?from=" + encodeURIComponent(declinedPrize))!;
test.each([
  [receivedProduct, receivedPrize, false, true],
  [declinedProduct, declinedPrize, false, true],
  [declinedProduct, receivedPrize, false, false],
  [declinedProduct, declinedPrize, true, false],
] as const)("native Back from a prize returns both shoppers to its exact received share (%s, %s, newer room %s)", async (product, receipt, newer, follows) => {
  const key = "zl-shared-navigation-4827";
  history.replaceState({}, "", receipt);
  vi.useFakeTimers();
  const timing = vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type: "back_forward", name: location.href }] as PerformanceNavigationTiming[]);
  sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), previous: product, displayedLinks: [],
    view: { seq: 31, source: "friend" } }));
  const send = vi.fn().mockImplementation(async message => ({ ...message, seq: 33 }));
  try {
    render(<SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}}
      view={{ source: "friend", seq: newer ? 32 : 31, url: product, surface: "page", mark: "", x: 500, y: 500 }} send={send} />);
    await act(() => vi.advanceTimersByTimeAsync(400));
    if (follows) expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: receipt, baseSeq: 31 }));
    else expect(send).not.toHaveBeenCalled();
  } finally { sessionStorage.removeItem(key); timing.mockRestore(); vi.useRealTimers(); }
});

const postedDebitId = "514c44d5-6b74-45b6-b79b-7b539a9bf28f";
const postedDebit = sharedDestination(`/account/wallet?view=history&transaction=${postedDebitId}&walletView=1#transaction-${postedDebitId}`)!;
test.each([
  ["back", true, false, true], ["forward", true, false, true],
  ["back", false, false, false], ["back", true, true, false], ["forward", true, true, false],
] as const)("a whole-document wallet %s keeps the friend on the same verified record or section (verified %s, newer view %s)", async (direction, verified, moved, follows) => {
  const section = sharedDestination("/account/wallet?view=history&panel=transactions#transactions")!;
  const [source, destination] = direction === "back" ? [section, postedDebit] : [postedDebit, section];
  const key = "zl-shared-navigation-4827";
  history.replaceState({}, "", destination);
  sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), previous: source, displayedLinks: direction === "forward" ? [section] : [],
    view: { seq: 12, source: "friend" } }));
  vi.useFakeTimers();
  const timing = vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type: "back_forward", name: location.href }] as PerformanceNavigationTiming[]);
  const send = vi.fn().mockImplementation(async message => ({ ...message, seq: 14 }));
  try {
    render(<><article data-demo-wallet-record={verified ? postedDebitId : undefined}><a data-demo-journey-link href={section}>View transactions</a></article>
      <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}}
        view={{ source: "friend", seq: moved ? 13 : 12, url: source, surface: "page", mark: "", x: 500, y: 500 }} send={send} /></>);
    await act(() => vi.advanceTimersByTimeAsync(400));
    if (follows) expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: destination, baseSeq: 12 }));
    else expect(send).not.toHaveBeenCalled();
  } finally { sessionStorage.removeItem(key); timing.mockRestore(); vi.useRealTimers(); }
});

test.each([
  ["/account/favorites", "/account/favorites", "/browse", false, true],
  ["/account/favorites?item=tool-box", "/account/favorites?item=tool-box", "/browse", false, true],
  ["/account/favorites?item=tool-box", "/account/favorites", "/browse", false, false],
  ["/account/favorites", "/account/favorites", "/browse?q=Sony", false, false],
  ["/account/favorites", "/account/favorites", "/browse", true, false],
] as const)("Back from browsing honors the restored empty favorites list (%s, %s, %s, moved %s)", async (destination, rendered, previous, moved, follows) => {
  const key = "zl-shared-navigation-4827";
  history.replaceState({}, "", destination);
  sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), previous, displayedLinks: [], view: { seq: 12, source: "friend" } }));
  vi.useFakeTimers();
  const timing = vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type: "back_forward", name: location.href }] as PerformanceNavigationTiming[]);
  const send = vi.fn().mockImplementation(async message => ({ ...message, seq: 14 }));
  try {
    render(<><a data-demo-favorites-origin={rendered} href="/browse">Browse products</a>
      <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}}
        view={{ source: "friend", seq: moved ? 13 : 12, url: previous, surface: "page", mark: "", x: 500, y: 500 }} send={send} /></>);
    await act(() => vi.advanceTimersByTimeAsync(400));
    if (follows) expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: destination, baseSeq: 12 }));
    else expect(send).not.toHaveBeenCalled();
  } finally { sessionStorage.removeItem(key); timing.mockRestore(); vi.useRealTimers(); }
});

const cameraShelf = "/browse?category=electronics#prize-instax-mini-12-camera";
const bundleShelf = "/?ending-prize=babys-essentials-bundle#ending-soon";
const shoppingEntry = "/account/entries/ent_" + "1".repeat(32);
const shoppingOffer = "/account/purchase-options/babys-essentials-bundle?option=" + issuedCardId;
const fundingFromShelf = sharedDestination("/account/wallet?view=history&from=instax-mini-12-camera&browse=" + encodeURIComponent(cameraShelf) + "#add-funds")!;
const offerFromShelf = sharedDestination(shoppingOffer + "&browse=" + encodeURIComponent(bundleShelf))!;
const entryFromShelf = sharedDestination(shoppingEntry + "?browse=" + encodeURIComponent(cameraShelf))!;

test.each([
  [cameraShelf, fundingFromShelf, cameraShelf, false, true],
  [bundleShelf, offerFromShelf, bundleShelf, false, true],
  [cameraShelf, entryFromShelf, cameraShelf, false, true],
  [cameraShelf, fundingFromShelf, null, false, false],
  [cameraShelf, fundingFromShelf, bundleShelf, false, false],
  [cameraShelf, offerFromShelf, cameraShelf, false, false],
  [bundleShelf, offerFromShelf, bundleShelf, true, false],
  [cameraShelf, fundingFromShelf, "https://example.org" + cameraShelf, false, false],
] as const)("native Back from shopping to its verified demo page (%s to %s, link %s, newer room %s)", async (source, destination, link, moved, follows) => {
  const key = "zl-shared-navigation-4827";
  history.replaceState({}, "", destination);
  sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), previous: source, displayedLinks: [], view: { seq: 12, source: "friend" } }));
  vi.useFakeTimers();
  const timing = vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type: "back_forward", name: location.href }] as PerformanceNavigationTiming[]);
  const send = vi.fn().mockImplementation(async message => ({ ...message, seq: 14 }));
  try {
    render(<>{link && <a data-demo-shopping-return href={link}>Continue shopping</a>}
      <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}}
        view={{ source: "friend", seq: moved ? 13 : 12, url: source, surface: "page", mark: "", x: 500, y: 500 }} send={send} /></>);
    await act(() => vi.advanceTimersByTimeAsync(400));
    if (follows) expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: destination, baseSeq: 12 }));
    else expect(send).not.toHaveBeenCalled();
  } finally { sessionStorage.removeItem(key); timing.mockRestore(); vi.useRealTimers(); }
});

const wonShoppingShelf = "/browse?q=Dunkin#prize-dunkin-25-gift-card";
const remainingResults = "/browse?q=Dunkin#search-results";
const winFromSearch = sharedDestination("/account/wallet?reward=dunkin-25-gift-card&rewardId=" + issuedCardId + "&rewardBrowse=" + encodeURIComponent(wonShoppingShelf))!;

test.each([
  ["navigate", true, wonShoppingShelf, false, true],
  ["back_forward", true, wonShoppingShelf, false, true],
  ["back_forward", true, undefined, false, true],
  ["back_forward", false, wonShoppingShelf, false, true],
  ["back_forward", false, undefined, false, false],
  ["navigate", true, "/browse?q=Other#prize-dunkin-25-gift-card", false, false],
  ["back_forward", false, "/browse?q=Dunkin#prize-other-card", false, false],
  ["back_forward", false, wonShoppingShelf, true, false],
] as const)("the shared win and its remaining search results follow %s (to browse %s, missing prize %s, friend moved %s)", async (type, toBrowse, missing, moved, follows) => {
  const [source, destination] = toBrowse ? [winFromSearch, remainingResults] : [remainingResults, winFromSearch];
  const key = "zl-shared-navigation-4827";
  // A route refresh may replace custom history state while the same result list remains mounted.
  history.replaceState(toBrowse && type === "back_forward" ? { missingPrizeHref: missing } : {}, "", destination);
  sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), previous: source, displayedLinks: toBrowse ? [wonShoppingShelf] : [],
    missingPrize: toBrowse ? null : missing, view: { seq: 12, source: "friend" } }));
  vi.useFakeTimers();
  const timing = vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type, name: location.href }] as PerformanceNavigationTiming[]);
  const referrer = vi.spyOn(document, "referrer", "get").mockReturnValue(location.origin + source.split("#")[0]);
  const send = vi.fn().mockImplementation(async message => ({ ...message, seq: 14 }));
  try {
    render(<>{toBrowse ? <section id="search-results" data-missing-prize-href={missing} /> : <a data-demo-shopping-return href={wonShoppingShelf}>Continue shopping</a>}
      <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}}
        view={{ source: "friend", seq: moved ? 13 : 12, url: source, surface: "page", mark: "", x: 500, y: 500 }} send={send} /></>);
    await act(() => vi.advanceTimersByTimeAsync(400));
    if (follows) expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: destination, baseSeq: 12 }));
    else expect(send).not.toHaveBeenCalled();
  } finally { referrer.mockRestore(); sessionStorage.removeItem(key); timing.mockRestore(); vi.useRealTimers(); }
});

const debitProduct = sharedDestination(`/items/card-one?transaction=${postedDebitId}&walletView=1`)!;

test.each([
  [purchaseReceipt, purchasedCard, "navigate", true, false],
  [purchaseReceipt, purchasedCard, "reload", true, false],
  [purchasedCard, checkoutCards, "navigate", true, false],
  [checkoutCards, purchasedCard, "reload", true, false],
  [purchaseReceipt, purchasedCard, "navigate", false, false],
  [purchaseReceipt, purchasedCard, "reload", false, false],
  [purchaseReceipt, purchasedCard, "reload", true, true],
  [purchasedCard, checkoutCards, "navigate", true, true],
  ["/account/orders", "/faq", "reload", true, false],
  ["/account/orders", "/about", "navigate", true, false],
  ["/account/orders", "/faq", "reload", false, false],
  ["/account/orders", "/about", "reload", true, true],
  [productEntry, freeEntrySheet, "reload", true, false],
  [productEntry, freeEntrySheet, "navigate", true, false],
  [freeEntrySheet, productEntry, "reload", true, false],
  [freeEntrySheet, productEntry, "navigate", true, false],
  [productEntry, freeEntrySheet, "reload", false, false],
  [freeEntrySheet, productEntry, "navigate", true, true],
  [entryFunding, productEntry, "reload", true, false],
  [entryFunding, productEntry, "navigate", true, false],
  [entryFunding, productEntry, "reload", true, true],
  ["/legal", "/free-entry", "reload", true, false],
  ["/terms", "/free-entry?origin=terms", "navigate", true, false],
  ["/free-entry?origin=terms", "/browse#search-results", "navigate", true, false],
  ["/free-entry", "/legal#free-entry-legal-link", "reload", true, false],
  ["/free-entry?origin=terms", "/terms#free-entry", "reload", true, true],
  [receivedPrize, receivedProduct, "back_forward", true, false],
  [declinedPrize, declinedProduct, "back_forward", true, false],
  [declinedPrize, declinedProduct, "back_forward", true, true],
  [declinedPrize, declinedProduct, "back_forward", false, false],
  [receivedPrize, receivedProduct, "navigate", true, false],
  [receivedPrize, receivedProduct, "reload", true, false],
  [declinedList, declinedProduct, "navigate", true, false],
  [declinedPrize, declinedProduct, "reload", true, false],
  [declinedList, declinedProduct, "reload", true, true],
  [receivedPrize, receivedProduct, "navigate", false, false],
  ["/account/wallet?view=history#add-funds", "/browse?category=electronics#prize-instax-mini-12-camera", "reload", true, false],
  [postedDebit, debitProduct, "reload", true, false],
  ["/account/notifications?filter=activity", postedDebit, "reload", true, false],
  ["/account/notifications?filter=activity", postedDebit, "navigate", true, false],
  ["/account/notifications?filter=activity", postedDebit, "reload", true, true],
  [postedDebit, debitProduct, "navigate", true, false],
  [postedDebit, debitProduct, "reload", true, true],
] as const)("a displayed journey link hands off after refresh (%s to %s, %s, displayed %s, friend moved %s)", async (origin, destination, type, displayed, moved) => {
  const key = "zl-shared-navigation-4827";
  const original: DemoView = { source: "friend", seq: 21, url: origin, surface: "page", mark: "", x: 500, y: 500 };
  const send = vi.fn().mockImplementation(async msg => ({ ...msg, seq: 23 }));
  const room = (view: DemoView) => <SharedDemoView code="4827" canLeadInitially={false} followExistingView following
    view={view} send={send} paused={false} onShortfall={() => {}} />;
  history.replaceState({}, "", origin);
  vi.useFakeTimers();
  const timing = vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type: "navigate", name: location.href }] as PerformanceNavigationTiming[]);
  const referrer = vi.spyOn(document, "referrer", "get").mockReturnValue(location.href.split("#")[0]);
  try {
    const href = displayed ? destination : "/browse";
    let links = <a data-demo-journey-link href={href}>Continue</a>;
    if ([purchaseReceipt, purchasedCard, checkoutCards].includes(origin)) links = <div data-demo-checkout-receipt={purchaseReceiptId}><a href={href}>Open gift card</a></div>;
    if (origin === "/account/orders") links = <footer id="footer"><a href={href}>Learn more</a></footer>;
    const previous = render(<>{links}{room(original)}</>);
    await act(() => vi.advanceTimersByTimeAsync(350));
    fireEvent(window, new Event("pagehide"));
    previous.unmount();
    history.replaceState({}, "", destination);
    timing.mockReturnValue([{ type, name: location.origin + (type === "reload" ? origin : destination) }] as PerformanceNavigationTiming[]);
    render(room(moved ? { ...original, seq: 22, url: "/browse" } : original));
    await act(() => vi.advanceTimersByTimeAsync(600));
    if (displayed && !moved) expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: destination, baseSeq: 21 }));
    else expect(send).not.toHaveBeenCalled();
  } finally { sessionStorage.removeItem(key); referrer.mockRestore(); timing.mockRestore(); vi.useRealTimers(); }
});

const guestSelections = {
  share: ["/account/favorites?tab=shared", "/account/favorites?share=11111111-1111-4111-8111-111111111111&tab=shared"],
  item: ["/account/favorites", "/account/favorites?item=nike-court-shot-shoes"],
  available: ["/account/favorites?tab=shared&view=declined", "/account/favorites?tab=shared"],
  favorites: ["/account/favorites?tab=shared&view=declined", "/account/favorites"],
  filter: ["/account/notifications?filter=action#notification-tickets-filters", "/account/notifications?filter=crew#notification-tickets-filters"],
} as const;

test.each([
  [guestSelections.share[1], guestSelections.share[0], false],
  [guestSelections.share[1] + "&view=declined", "/account/favorites?tab=shared&view=declined", false],
  [guestSelections.item[1], guestSelections.item[0], true],
  [guestSelections.item[1], "/account/favorites?tab=shared", false],
])("a guest returning from a freshly reloaded saved prize follows the matching list (%s to %s, late=%s)", async (detail, list, late) => {
  history.replaceState({}, "", late ? detail : list);
  vi.useFakeTimers();
  const timing = vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ name: location.origin + detail, type: "reload" }] as PerformanceNavigationTiming[]);
  const send = vi.fn().mockImplementation(async message => ({ ...message, seq: 13 }));
  const room: DemoView = { source: "friend", seq: 12, url: detail, surface: "page", mark: "", x: 500, y: 500 };
  try {
    render(<SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}} send={send} view={room} />);
    if (late) {
      await act(() => vi.advanceTimersByTimeAsync(250));
      history.replaceState({}, "", list);
    }
    await act(() => vi.advanceTimersByTimeAsync(400));
    if (detail === guestSelections.item[1] && list !== guestSelections.item[0]) expect(send).not.toHaveBeenCalled();
    else expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: list, baseSeq: 12 }));
  } finally { timing.mockRestore(); vi.useRealTimers(); }
});

test.each(["share", "item", "available", "favorites", "notification filter", "friend moved", "guest went back"])("an early guest selection before the first room read (%s)", async scenario => {
  const filter = scenario === "notification filter";
  const [list, detail] = scenario in guestSelections ? guestSelections[scenario as keyof typeof guestSelections] : guestSelections[filter ? "filter" : "share"];
  const room: DemoView = { source: "owner", seq: 12, url: scenario === "friend moved" ? "/browse" : list,
    surface: "page", mark: "", x: 500, y: 500 };
  history.replaceState({}, "", list);
  vi.useFakeTimers();
  let answer!: (view: DemoView) => void;
  const send = vi.fn().mockImplementationOnce(() => new Promise<DemoView>(resolve => { answer = resolve; })).mockResolvedValue(null);
  const capture = vi.spyOn(document, "addEventListener");
  try {
    render(<><button>View prize</button><SharedDemoView code="4827" canLeadInitially={false} followExistingView following view={null}
      onShortfall={() => {}} paused={false} send={send} /></>);
    const click = capture.mock.calls.find(([type, , options]) => type === "click" && options === true)?.[1];
    if (typeof click !== "function") throw Error("Missing click listener");
    click.call(document, { isTrusted: true, button: 0, clientX: 20, clientY: 40, target: screen.getByText("View prize") } as unknown as Event);
    history.pushState(filter ? { zeroLossPreviousNotificationFilter: list } : { zeroLossPreviousFavorites: list }, "", detail);
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: detail, baseSeq: 0 }));
    if (scenario === "guest went back") history.replaceState({}, "", list);
    await act(async () => { answer(room); });
    if (scenario === "friend moved" || scenario === "guest went back") expect(send).toHaveBeenCalledTimes(1);
    else expect(send).toHaveBeenNthCalledWith(2, expect.objectContaining({ url: detail, baseSeq: 12 }));
  } finally { capture.mockRestore(); vi.useRealTimers(); }
});

test.each([{ filter: false, moved: false }, { filter: false, moved: true }, { filter: true, moved: false }, { filter: true, moved: true }])("a choice made before sharing mounts respects a newer destination (%o)", async ({ filter, moved }) => {
  const [list, detail] = filter ? guestSelections.filter : guestSelections.share;
  history.replaceState(filter ? { zeroLossPreviousNotificationFilter: list } : { zeroLossPreviousFavorites: list }, "", detail);
  const room: DemoView = { source: "owner", seq: 15, url: moved ? "/browse" : list, surface: "page", mark: "", x: 500, y: 500 };
  const send = vi.fn().mockResolvedValue(null);
  vi.useFakeTimers();
  try {
    const tree = (view: DemoView | null) => <><div data-demo-picked-view={detail} />
      <SharedDemoView code="4827" canLeadInitially={false} followExistingView following view={view}
        onShortfall={() => {}} paused={false} send={send} /></>;
    const page = render(tree(null));
    await act(() => vi.advanceTimersByTimeAsync(200));
    page.rerender(tree(room));
    await act(() => vi.advanceTimersByTimeAsync(400));
    if (moved) {
      expect(send).not.toHaveBeenCalled();
      expect(router.push).toHaveBeenCalledWith("/browse");
    } else expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: detail, baseSeq: 15 }));
    expect(document.querySelector("[data-demo-picked-view]")).toBeNull();
  } finally { vi.useRealTimers(); }
});

test("the search submit and landing share one saved view when the server reply is lost", async () => {
  history.replaceState({}, "", "/browse?q=books");
  const url = "/browse?q=tea#search-results";
  const send = vi.fn().mockRejectedValueOnce(new Error("Reply lost")).mockResolvedValue(null);
  const read = vi.fn(async () => ({ ...send.mock.calls[0][0], seq: 12 }));
  vi.useFakeTimers();
  try {
    render(<SharedDemoView code="4827" canLeadInitially={false} followExistingView following view={null}
      onShortfall={() => {}} paused={false} send={send} readRoomView={read} />);
    await act(() => vi.advanceTimersByTimeAsync(200));
    fireEvent(window, new CustomEvent(SHARED_SHOPPING_DESTINATION, { detail: url }));
    history.replaceState({}, "", url);
    fireEvent(window, new CustomEvent(SHARED_SHOPPING_DESTINATION, { detail: url }));
    await act(() => vi.advanceTimersByTimeAsync(2400));
    expect(read).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledOnce();
  } finally { vi.useRealTimers(); }
});

test("arriving at acknowledged search results does not take another turn from a guest's later search", async () => {
  const start: DemoView = { seq: 3, source: "host", url: "/browse?q=Coffee#search-results", surface: "page", mark: "", x: 500, y: 500 };
  const chosen = "/browse?q=Sony#search-results";
  const later: DemoView = { ...start, seq: 5, source: "other-guest", url: "/browse?q=Dyson#search-results" };
  const send = vi.fn(async (message: ViewMessage) => ({ ...message, seq: 4 }));
  const page = (view: DemoView) => <SharedDemoView code="4827" canLeadInitially={false} followExistingView following view={view}
    onShortfall={() => {}} paused={false} send={send} />;
  history.replaceState({}, "", start.url);
  vi.useFakeTimers();
  try {
    const mounted = render(page(start));
    await act(() => vi.advanceTimersByTimeAsync(200));
    fireEvent(window, new CustomEvent(SHARED_SHOPPING_DESTINATION, { detail: chosen }));
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: chosen, baseSeq: start.seq }));

    history.pushState({}, "", chosen);
    mounted.rerender(page(later));
    await act(() => vi.advanceTimersByTimeAsync(450));
    expect(send).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledExactlyOnceWith(later.url);
  } finally { vi.useRealTimers(); }
});

test.each(["entryrail", "entrylist", "entrynext"])("a friend's %s shortcut reveals the ticket section without activating its controls", async mark => {
  const url = "/account/entries/ent_" + "2".repeat(32);
  history.replaceState({}, "", url);
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const clicked = vi.fn();
  try {
    const view: DemoView = { seq: 1, source: "other-phone", mark, url, surface: "page", x: 500, y: 500 };
    render(<>
      <button data-demo-ticket-section={mark} aria-controls="ticket-list" aria-expanded="true" onClick={clicked}>View</button>
      <section id={mark === "entryrail" ? "saved-entry-rail" : "ticket-list"}><p>Ticket details</p></section>
      <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}} send={vi.fn()} view={view} />
    </>);
    vi.spyOn(screen.getByRole("button"), "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
    const section = screen.getByText("Ticket details").parentElement!;
    vi.spyOn(section, "getBoundingClientRect").mockReturnValue({ top: 1800, bottom: 1980 } as DOMRect);
    await waitFor(() => expect(scroll).toHaveBeenCalledWith(expect.objectContaining({ top: expect.any(Number) })));
    expect(clicked).not.toHaveBeenCalled();
    expect(location.pathname).toBe(url);
  } finally { scroll.mockRestore(); }
});

test.each([true, false])("a friend's notification group toggle reveals the matching group after its label changes (%s)", async expanded => {
  const url = "/account/notifications";
  const listId = "notification-entries-playstation";
  history.replaceState({}, "", url);
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  try {
    // This marker identifies the list across the presenter's and guest's expand/collapse labels.
    const view: DemoView = { seq: 1, source: "other-phone", mark: "cx4fl8", url, surface: "page", x: 500, y: 500 };
    render(<>
      <button data-demo-notification-list={listId} aria-controls={listId} aria-expanded={expanded}>{expanded ? "Collapse" : "See all 2"}</button>
      <ol id={listId} hidden={!expanded}><li>Second entry</li></ol>
      <SharedDemoView code="4827" canLeadInitially={false} followExistingView following paused={false} onShortfall={() => {}} send={vi.fn()} view={view} />
    </>);
    const toggle = screen.getByRole("button");
    vi.spyOn(toggle, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
    vi.spyOn(expanded ? screen.getByRole("list") : toggle, "getBoundingClientRect").mockReturnValue({ top: 1700, bottom: 1850 } as DOMRect);
    await waitFor(() => expect(scroll).toHaveBeenCalled());
    expect(toggle.getAttribute("aria-expanded")).toBe(String(expanded));
    expect(document.activeElement).toBe(document.body);
  } finally { scroll.mockRestore(); }
});

test("a signed-in recipient can copy an explicit invitation without switching accounts", async () => {
  const fetchDemo = vi.fn();
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("fetch", fetchDemo);
  vi.stubGlobal("matchMedia", () => ({
    matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }));
  const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  try {
    history.replaceState({}, "", "/#demo-invite=" + "a".repeat(64) + "." + "b".repeat(64));
    const original = location.href;
    render(<PersonalDemo registered hasDemoAccount={false} />);
    expect(screen.getByText(/Open this invitation in a private or incognito window/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try together" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Copy invitation link" }));
    await screen.findByText("Invitation link copied.");
    expect(writeText).toHaveBeenCalledWith(original);
    writeText.mockRejectedValueOnce(new Error("Clipboard unavailable"));
    fireEvent.click(screen.getByRole("button", { name: "Copy invitation link" }));
    const link = await screen.findByRole("textbox", { name: "Link to copy" });
    expect((link as HTMLInputElement).value).toBe(original);
    expect(screen.getByText("Copy your friend’s demo link below.")).toBeTruthy();
    expect(screen.getByText("Paste it into a private or incognito window to join your friend.")).toBeTruthy();
    expect(screen.queryByText(/to share your demo with a friend/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close demo tools" }));
    await waitFor(() => expect(location.hash).toBe(""));
    expect(fetchDemo).not.toHaveBeenCalled();
    expect(router.refresh).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
  } finally {
    if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
    else Reflect.deleteProperty(navigator, "clipboard");
  }
});

test("a signed-in visitor opening the next text never gets clipboard feedback for the previous one", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  let finish!: () => void;
  const writeText = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  try {
    const openText = (digit: string) => {
      history.replaceState({}, "", "/#demo-invite=" + digit.repeat(64) + "." + "a".repeat(64));
      fireEvent(window, new Event("hashchange"));
    };
    openText("1");
    render(<PersonalDemo registered hasDemoAccount={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Copy invitation link" }));
    openText("2");
    await act(async () => finish());
    expect(screen.queryByText("Invitation link copied.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Copy invitation link" }));
    expect(writeText).toHaveBeenLastCalledWith(location.href);
    await act(async () => finish());
    expect(screen.getByText("Invitation link copied.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close demo tools" }));
  } finally {
    if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
    else Reflect.deleteProperty(navigator, "clipboard");
  }
});
