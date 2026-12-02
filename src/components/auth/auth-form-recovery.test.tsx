import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { redirect } from "next/navigation";
import { ChangePasswordControl } from "@/components/account/ChangePasswordControl";
import { LoginForm } from "./LoginForm";
import { SignUpForm } from "./SignUpForm";
import { ResetPasswordForm } from "./ResetPasswordForm";
import { recoverAuthForm } from "./recover-auth-form";
import { DemoAuthFormHandoff } from "./DemoAuthFormHandoff";
import { rememberAuthForm, signupContactFields } from "./form-history-handoff";
import { rememberEmailForSignup } from "./signup-email-handoff";

const m = vi.hoisted(() => ({
  signInAction: vi.fn(), signUpAction: vi.fn(), updateRecoveredPasswordAction: vi.fn(),
  changeAccountPasswordAction: vi.fn(), resendVerificationAction: vi.fn(),
}));
vi.mock("@/lib/auth/actions", () => m);
afterEach(() => { cleanup(); vi.resetAllMocks(); });
const destination = "/account/orders?order=ord_123";

test.each([
  { label: "Sign in", submit: m.signInAction, view: <LoginForm returnTo={destination} />, hidden: "returnTo" },
  { label: "Create account", submit: m.signUpAction, view: <SignUpForm returnTo={destination} />, hidden: "returnTo" },
  { label: "Save new password", submit: m.updateRecoveredPasswordAction, view: <ResetPasswordForm returnTo={destination} />, hidden: "next" },
  { label: "Save new password", submit: m.changeAccountPasswordAction, view: <ChangePasswordControl />, hidden: null },
])("a lost $label response keeps the form available without replaying the request", async ({ label, submit, view, hidden }) => {
  submit.mockRejectedValueOnce(new Error("offline"));
  render(view);
  if (!hidden) fireEvent.click(screen.getByRole("button", { name: "Change password" }));
  const form = screen.getByRole("button", { name: label }).closest("form")!;
  const input = (name: string) => form.elements.namedItem(name) as HTMLInputElement | null;
  if (input("email")) fireEvent.change(input("email")!, { target: { value: "person@example.test" } });
  if (input("legal_first_name")) fireEvent.change(input("legal_first_name")!, { target: { value: "Sample" } });
  for (const field of form.querySelectorAll('input[type="password"]')) {
    fireEvent.change(field, { target: { value: "fictional-password-123" } });
  }
  fireEvent.submit(form);
  expect((await screen.findByRole("alert")).textContent).toContain("couldn’t confirm");
  const retry = screen.getByRole("button", { name: label }) as HTMLButtonElement;
  expect(retry.disabled).toBe(false);
  const data = new FormData(retry.form!);
  if (hidden) expect(data.get(hidden)).toBe(destination);
  if (data.has("email")) expect(data.get("email")).toBe("person@example.test");
  if (data.has("legal_first_name")) expect(data.get("legal_first_name")).toBe("Sample");
  for (const field of retry.form!.querySelectorAll<HTMLInputElement>('input[type="password"]')) expect(field.value).toBe("");
  expect(submit).toHaveBeenCalledOnce();
  expect(m.resendVerificationAction).not.toHaveBeenCalled();
});

test("a successful redirect still propagates through auth form recovery", async () => {
  const interrupted = vi.fn();
  const action = recoverAuthForm(async () => redirect(destination), interrupted);
  await expect(action(undefined, new FormData())).rejects.toThrow("NEXT_REDIRECT");
  expect(interrupted).not.toHaveBeenCalled();
});

test("the same demo signup entry keeps contact fields after a second return from Terms", async () => {
  history.replaceState({}, "", "/signup");
  const visit = () => render(<SignUpForm />);
  const field = (name: string) => screen.getByLabelText(name, { exact: true });
  const change = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
  try {
    visit();
    change("First name", "Sample");
    change("Last name", "Visitor");
    change("Email", "signup-draft@example.test");
    change("Password", "fictional-password-123");
    const form = screen.getByRole("button", { name: "Create account" }).closest("form")!;
    rememberAuthForm("signup", signupContactFields(form), { revisit: true });
    const signupEntry = history.state;
    expect(JSON.stringify(signupEntry)).not.toContain("signup-draft");
    expect(JSON.stringify(signupEntry)).not.toContain("Sample");
    for (const firstReturn of [true, false]) {
      cleanup();
      history.replaceState({}, "", "/terms?from=signup");
      history.replaceState(signupEntry, "", "/signup");
      visit();
      await waitFor(() => expect(field("Email")).toHaveProperty("value", "signup-draft@example.test"));
      expect(field("First name")).toHaveProperty("value", firstReturn ? "Sample" : "Updated");
      expect(field("Last name")).toHaveProperty("value", "Visitor");
      expect(field("Password")).toHaveProperty("value", "");
      if (firstReturn) change("First name", "Updated");
    }
    cleanup();
    history.replaceState({}, "", "/signup");
    visit();
    expect(field("Email")).toHaveProperty("value", "");
    expect(field("First name")).toHaveProperty("value", "");
  } finally {
    history.replaceState({}, "", "/");
  }
});

test("a sign-in to signup handoff keeps edits on both history entries and leaves fresh visits empty", async () => {
  const email = "handoff@example.test";
  const address = () => screen.getByLabelText("Email", { exact: true });
  const visit = (path: "login" | "signup", entry: unknown) => {
    cleanup();
    history.replaceState(entry, "", "/" + path);
    render(path === "login" ? <LoginForm /> : <SignUpForm />);
  };
  try {
    history.replaceState({}, "", "/login");
    rememberEmailForSignup(email, null);
    const loginEntry = history.state;
    visit("signup", {});
    await waitFor(() => expect(address()).toHaveProperty("value", email));
    const signupEntry = history.state;
    fireEvent.change(address(), { target: { value: "edited@example.test" } });
    fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Reviewer" } });
    visit("login", loginEntry);
    await waitFor(() => expect(address()).toHaveProperty("value", email));
    fireEvent.change(address(), { target: { value: "" } });
    visit("signup", signupEntry);
    await waitFor(() => expect(address()).toHaveProperty("value", "edited@example.test"));
    expect(screen.getByLabelText("First name")).toHaveProperty("value", "Reviewer");
    visit("login", loginEntry);
    expect(address()).toHaveProperty("value", "");
    visit("signup", {});
    expect(address()).toHaveProperty("value", "");
    expect(screen.getByLabelText("First name")).toHaveProperty("value", "");
    expect(JSON.stringify([loginEntry, signupEntry])).not.toContain(email);
  } finally {
    history.replaceState({}, "", "/");
    sessionStorage.removeItem("zero-loss-login-email");
  }
});

test.each(["login", "signup"])("ending a shared demo preserves the private %s draft only within this tab and form", async kind => {
  history.replaceState({}, "", "/" + kind);
  const page = (wallet: string | null) => <>
    {wallet && <DemoAuthFormHandoff walletId={wallet} />}
    <main key={wallet ?? "registered"} id={kind === "login" ? "login-form" : undefined}>
      {kind === "login" ? <LoginForm /> : <SignUpForm />}
    </main>
  </>;
  const view = render(page("shared"));
  const field = (name: string) => view.container.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
  fireEvent.change(field("email"), { target: { value: "sample@example.test" } });
  if (kind === "signup") fireEvent.change(field("legal_first_name"), { target: { value: "Sample" } });
  fireEvent.change(field("password"), { target: { value: "fictional-test-value" } });
  view.rerender(page("own"));
  await waitFor(() => expect(field("email").value).toBe("sample@example.test"));
  if (kind === "signup") expect(field("legal_first_name").value).toBe("Sample");
  expect(field("password").value).toBe("");
  expect(JSON.stringify(history.state)).not.toContain("sample@example.test");
  view.rerender(page(null));
  expect(field("email").value).toBe("");
  expect(m.signInAction).not.toHaveBeenCalled();
  expect(m.signUpAction).not.toHaveBeenCalled();
  history.replaceState({}, "", "/");
});
