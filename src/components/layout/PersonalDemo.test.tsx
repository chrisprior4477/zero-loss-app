import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { PersonalDemo } from "./PersonalDemo";
import { SharedDemoView } from "./SharedDemoView";
import type { DemoView } from "@/lib/personal-demo/shared-view";

const { router } = vi.hoisted(() => ({ router: { refresh: vi.fn(), replace: vi.fn() } }));
vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => router }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  history.replaceState({}, "", "/");
  vi.unstubAllGlobals();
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
