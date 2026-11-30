import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { PersonalDemo } from "./PersonalDemo";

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
