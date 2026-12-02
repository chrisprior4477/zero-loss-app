import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { INSTALL_APP_REQUEST_EVENT, InstallAppPrompt } from "./InstallAppPrompt";
import { PersonalDemoSession, usePersonalDemoGuest } from "./PersonalDemoSession";
import popupStyles from "./responsive-popup.module.css";

beforeEach(() => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("blocked storage reads still allow the install instructions to initialize", async () => {
  vi.useFakeTimers();
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new DOMException("Blocked", "SecurityError"); });
  render(<InstallAppPrompt />);
  act(() => { vi.runOnlyPendingTimers(); });
  fireEvent(window, new Event(INSTALL_APP_REQUEST_EVENT));
  expect(screen.getByLabelText("Install Zero Loss")).toBeTruthy();
});

test("closing before initialization stays closed even when storage reads and writes fail", () => {
  vi.useFakeTimers();
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new DOMException("Blocked", "SecurityError"); });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("Blocked", "SecurityError"); });
  render(<InstallAppPrompt />);
  fireEvent(window, new Event(INSTALL_APP_REQUEST_EVENT));
  fireEvent.click(screen.getByRole("button", { name: "Dismiss install suggestion" }));
  act(() => { vi.runOnlyPendingTimers(); });
  expect(screen.queryByLabelText("Install Zero Loss")).toBeNull();
  fireEvent(window, new Event(INSTALL_APP_REQUEST_EVENT));
  expect(screen.getByLabelText("Install Zero Loss")).toBeTruthy();
});

test.each(["Dismiss install suggestion", "Not now"])("%s closes the suggestion when remembering it is blocked", name => {
  vi.useFakeTimers();
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("Full", "QuotaExceededError"); });
  render(<InstallAppPrompt />);
  act(() => { vi.runOnlyPendingTimers(); });
  const prompt = new Event("beforeinstallprompt", { cancelable: true });
  Object.assign(prompt, { prompt: vi.fn(), userChoice: Promise.resolve({ outcome: "dismissed" }) });
  fireEvent(window, prompt);
  fireEvent.click(window);
  fireEvent.click(screen.getByRole("button", { name }));
  expect(screen.queryByLabelText("Install Zero Loss")).toBeNull();
});

test("declining the native installation still dismisses guidance when storage is blocked", async () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("Blocked", "SecurityError"); });
  render(<InstallAppPrompt />);
  const prompt = new Event("beforeinstallprompt", { cancelable: true });
  Object.assign(prompt, { prompt: vi.fn(async () => {}), userChoice: Promise.resolve({ outcome: "dismissed" }) });
  fireEvent(window, prompt);
  await act(async () => { fireEvent(window, new Event(INSTALL_APP_REQUEST_EVENT)); });
  expect(screen.queryByLabelText("Install Zero Loss")).toBeNull();
});

test("an explicit request explains when the browser has no offered install method", async () => {
  render(<InstallAppPrompt />);
  fireEvent(window, new Event(INSTALL_APP_REQUEST_EVENT));
  expect(await screen.findByLabelText("Install Zero Loss")).toBeTruthy();
  expect(screen.getByText(/Installation is unavailable in this browser right now/)).toBeTruthy();
});

test("opening demo tools does not raise an install prompt and normal browsing still can", async () => {
  vi.useFakeTimers();
  render(<><div data-personal-demo-tools><button>Try together</button></div><button>Browse prizes</button><InstallAppPrompt /></>);
  act(() => { vi.runOnlyPendingTimers(); });
  fireEvent(window, new Event("beforeinstallprompt", { cancelable: true }));
  fireEvent.click(screen.getByRole("button", { name: "Try together" }));
  fireEvent.keyDown(screen.getByRole("button", { name: "Try together" }), { key: "Enter" });
  expect(screen.queryByLabelText("Install Zero Loss")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Browse prizes" }));
  expect(screen.getByLabelText("Install Zero Loss")).toBeTruthy();
});

test("a shared guest can request installation without receiving an automatic interruption", () => {
  vi.useFakeTimers();
  function Join() {
    const { setGuest } = usePersonalDemoGuest();
    return <div data-personal-demo-tools><button onClick={() => setGuest(true)}>Join demo</button></div>;
  }
  render(<PersonalDemoSession active><Join /><button>Browse prizes</button><InstallAppPrompt /></PersonalDemoSession>);
  act(() => { vi.runOnlyPendingTimers(); });
  fireEvent(window, new Event("beforeinstallprompt", { cancelable: true }));
  fireEvent.click(screen.getByRole("button", { name: "Join demo" }));
  fireEvent.click(screen.getByRole("button", { name: "Browse prizes" }));
  expect(screen.queryByLabelText("Install Zero Loss")).toBeNull();
  fireEvent(window, new Event(INSTALL_APP_REQUEST_EVENT));
  expect(screen.getByLabelText("Install Zero Loss")).toBeTruthy();
});

test("keyboard activation of the automatic Safari suggestion moves focus into the install instructions", () => {
  vi.useFakeTimers();
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("iPhone AppleWebKit Safari");
  render(<><button>Browse prizes</button><InstallAppPrompt /></>);
  act(() => { vi.runOnlyPendingTimers(); });
  fireEvent.click(screen.getByRole("button", { name: "Browse prizes" }));
  const notice = screen.getByLabelText("Install Zero Loss");
  expect(notice.classList.contains(popupStyles.installSuggestion)).toBe(true);
  const install = screen.getByRole("button", { name: "Install" });
  install.focus();
  fireEvent.click(install);
  act(() => { vi.runOnlyPendingTimers(); });

  expect(screen.getByText(/Add to Home Screen/)).toBeTruthy();
  const close = screen.getByRole("button", { name: "Dismiss install suggestion" });
  expect(document.activeElement).toBe(close);
  expect(notice.classList.contains(popupStyles.installSuggestion)).toBe(false);
  fireEvent.keyDown(close, { key: "Escape" });
  expect(screen.queryByLabelText("Install Zero Loss")).toBeNull();
});

test("manual install instructions move focus and Escape returns it to the opener", () => {
  vi.useFakeTimers();
  render(<><button type="button">Account menu</button><InstallAppPrompt /></>);
  const opener = screen.getByRole("button", { name: "Account menu" });
  opener.focus();
  fireEvent(window, new Event(INSTALL_APP_REQUEST_EVENT));
  act(() => { vi.runOnlyPendingTimers(); });
  const close = screen.getByRole("button", { name: "Dismiss install suggestion" });
  expect(document.activeElement).toBe(close);
  fireEvent.keyDown(close, { key: "Escape" });
  expect(screen.queryByLabelText("Install Zero Loss")).toBeNull();
  expect(document.activeElement).toBe(opener);
});
