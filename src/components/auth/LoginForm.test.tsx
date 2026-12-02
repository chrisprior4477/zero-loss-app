import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { AuthDestinationLink, LoginForm } from "./LoginForm";
import ForgotPasswordPage from "@/app/forgot-password/page";
import { signInAction } from "@/lib/auth/actions";

vi.mock("@/lib/auth/actions", () => ({ signInAction: vi.fn(), requestPasswordResetAction: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("an invalid password keeps the email for retry, clears the password and preserves the destination", async () => {
  const submit = vi.mocked(signInAction);
  submit.mockClear().mockResolvedValue({ ok: false, message: "Invalid email or password." });
  const destination = "/account/orders?order=ord_123";
  render(<LoginForm returnTo={destination} />);
  const email = screen.getByLabelText("Email");
  const password = screen.getByLabelText("Password");
  const form = screen.getByRole("button", { name: "Sign in" }).closest("form")!;
  fireEvent.change(email, { target: { value: "person@example.test" } });
  fireEvent.change(password, { target: { value: "first-try" } });
  fireEvent.submit(form);
  expect((await screen.findByRole("alert")).textContent).toBe("Invalid email or password.");
  expect(email).toHaveProperty("value", "person@example.test");
  expect(password).toHaveProperty("value", "");
  fireEvent.change(password, { target: { value: "second-try" } });
  fireEvent.submit(form);
  expect(submit).toHaveBeenCalledTimes(2);
  const retry = submit.mock.calls[1][1];
  expect(retry.get("email")).toBe("person@example.test");
  expect(retry.get("returnTo")).toBe(destination);
  expect(retry.get("password")).toBe("second-try");
});

test("ordinary mobile sign-in links land the form just below the sticky header", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.spyOn(window, "requestAnimationFrame").mockImplementation(callback => { callback(0); return 1; });
  const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const top = this.id === "login-form" ? 600 : 0;
    const height = this.tagName === "HEADER" ? 163 : 0;
    return { top, height, left: 0, right: 0, bottom: top + height, width: 0, x: 0, y: top, toJSON: () => ({}) };
  });

  render(<><header className="sticky" /><section id="login-form"><LoginForm /></section></>);

  expect(scrollTo).toHaveBeenCalledWith({ top: 429, behavior: "auto" });
});

test("ordinary desktop sign-in leaves the introductory layout in place", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  render(<section id="login-form"><LoginForm /></section>);
  expect(scrollTo).not.toHaveBeenCalled();
});

test.each([
  ["/account/profile", "#mailing-address-heading", "/account/profile#mailing-address-heading"],
  ["/account/profile", "#personalize-menu-heading", "/account/profile#personalize-menu-heading"],
  ["/support", "#case-list", "/support#case-list"],
  ["/support", "#report-problem", "/support#report-problem"],
  ["/account/notifications?filter=account", "#alert-settings", "/account/notifications?filter=account#alert-settings"],
  ["/account/profile#personal-details-heading", "#mailing-address-heading", "/account/profile#personal-details-heading"],
  ["/account/profile", "#unknown", "/account/profile"],
])("sign-in preserves account section links from the browser (%s, %s)", (returnTo, hash, expected) => {
  window.history.replaceState(null, "", `/login${hash}`);
  try {
    render(<><AuthDestinationLink page="/signup" returnTo={returnTo}>Create an account</AuthDestinationLink><LoginForm returnTo={returnTo} /></>);
    const form = screen.getByRole("button", { name: "Sign in" }).closest("form")!;
    expect(new FormData(form).get("returnTo")).toBe(expected);
    for (const name of ["Create an account", "Sign up"]) {
      const link = screen.getByRole<HTMLAnchorElement>("link", { name });
      expect(new URL(link.href).searchParams.get("next")).toBe(expected);
    }
  } finally {
    window.history.replaceState(null, "", "/");
  }
});

test("the password detour carries the selected prize and quantity back into the sign-in form", async () => {
  const destination = "/items/playstation-5-slim?quantity=4#enter-entry";
  const base = "https://example.test";
  render(<LoginForm returnTo={destination} />);
  const forgot = new URL(screen.getByRole("link", { name: "Forgot your password?" }).getAttribute("href")!, base);
  expect(forgot.pathname).toBe("/forgot-password");
  cleanup();

  render(await ForgotPasswordPage({ searchParams: Promise.resolve(Object.fromEntries(forgot.searchParams)) }));
  const back = new URL(screen.getByRole("link", { name: /Back to sign in/ }).getAttribute("href")!, base);
  expect(back.pathname).toBe("/login");
  expect(back.searchParams.get("next")).toBe(destination);
  expect(back.searchParams.get("focus")).toBe("email");
  expect(back.hash).toBe("#login-form");
  cleanup();

  render(<LoginForm returnTo={back.searchParams.get("next")} />);
  const form = screen.getByRole("button", { name: "Sign in" }).closest("form")!;
  expect(new FormData(form).get("returnTo")).toBe(destination);
});

test.each(["", "#login-form#login-form"])("a recovery email stays with its exact sign-in history entry through Forward and reload (%s)", extraAnchors => {
  const destination = "/support#report-problem";
  const path = `/login?next=${encodeURIComponent(destination)}&focus=email#login-form`;
  const email = "private-recovery@example.test";
  const key = "zero-loss-login-email";
  const expires = Date.now() + 300_000;
  vi.spyOn(window, "requestAnimationFrame").mockImplementation(callback => { callback(0); return 1; });
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  window.history.replaceState({}, "", path);
  sessionStorage.setItem(key, JSON.stringify({ email, destination, expires, href: location.href }));
  history.replaceState({ preserve: true }, "", path + extraAnchors);
  try {
    render(<LoginForm returnTo={destination} />);
    expect(screen.getByLabelText("Email")).toHaveProperty("value", email);
    expect(location.hash).toBe("#login-form");
    const exactEntry = history.state;
    expect(exactEntry.preserve).toBe(true);
    expect(JSON.stringify(exactEntry)).not.toContain(email);
    cleanup();

    history.replaceState({}, "", path);
    render(<LoginForm returnTo={destination} />);
    expect(screen.getByLabelText("Email")).toHaveProperty("value", "");
    cleanup();

    history.replaceState(exactEntry, "", path);
    render(<LoginForm returnTo={destination} />);
    expect(screen.getByLabelText("Email")).toHaveProperty("value", email);
    expect(screen.getByLabelText("Password")).toHaveProperty("value", "");
    const editedEmail = "edited-private-recovery@example.test";
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: editedEmail } });
    cleanup();

    render(<LoginForm returnTo={destination} />);
    expect(screen.getByLabelText("Email")).toHaveProperty("value", editedEmail);
    cleanup();

    vi.spyOn(Date, "now").mockReturnValue(expires + 1);
    render(<LoginForm returnTo={destination} />);
    expect(screen.getByLabelText("Email")).toHaveProperty("value", "");
    expect(sessionStorage.getItem(key)).toBeNull();
  } finally {
    window.history.replaceState({}, "", "/");
    sessionStorage.removeItem(key);
  }
});

test.each([undefined, "https://outside.example", ["one", "two"]])("password help falls back to ordinary sign-in for a missing or invalid destination", async next => {
  render(await ForgotPasswordPage({ searchParams: Promise.resolve({ next }) }));
  expect(screen.getByRole("link", { name: /Back to sign in/ }).getAttribute("href")).toBe("/login?focus=email#login-form");
});
