import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { FaqExplorer } from "./FaqExplorer";
import { faqItems } from "@/lib/help/faq";
import { faqReturnKey } from "@/lib/help/faq-return";
import { PersonalDemoSession } from "@/components/layout/PersonalDemoSession";
beforeEach(() => { window.history.replaceState({ framework: "keep" }, "", "/faq"); vi.spyOn(window, "scrollTo").mockImplementation(() => {}); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); window.history.replaceState({}, "", "/"); });

test.each([true, false])("first-visit Help text follows only the newly created demo (%s)", async demo => {
  const show = (first: boolean) => <PersonalDemoSession key={String(first)} active={!first && demo}>
    <main data-first-demo-visit={first || undefined}><FaqExplorer signedIn={!first && !demo} /></main>
  </PersonalDemoSession>;
  const view = render(show(true));
  const search = screen.getByRole("searchbox");
  act(() => search.focus());
  fireEvent.input(search, { target: { value: "delete a saved card" } });
  history.replaceState({}, "");
  view.rerender(show(false));
  await waitFor(() => expect(screen.getByRole("searchbox")).toHaveProperty("value", demo ? "delete a saved card" : ""));
  if (demo) expect(document.activeElement).toBe(screen.getByRole("searchbox"));
});

test("the first wallet keeps the selected FAQ topic and the open answer", async () => {
  const show = (first: boolean) => <PersonalDemoSession key={String(first)} active={!first}>
    <main data-first-demo-visit={first || undefined}><FaqExplorer demoWallet={first ? undefined : "new-room"} /></main>
  </PersonalDemoSession>;
  const view = render(show(true));
  fireEvent.click(screen.getByRole("button", { name: "Wallet & funding" }));
  const answer = document.querySelector("#faq-results details") as HTMLDetailsElement;
  const id = answer.id;
  answer.open = true;
  fireEvent(answer, new Event("toggle"));
  history.replaceState({}, "");
  view.rerender(show(false));
  expect(screen.getByRole("button", { name: "Wallet & funding", pressed: true })).toBeTruthy();
  await waitFor(() => expect(document.getElementById(id)).toHaveProperty("open", true));
});

test("signed-in password changes point to the existing security control", () => {
  render(<FaqExplorer signedIn />);
  const search = screen.getByRole("searchbox");
  fireEvent.change(search, { target: { value: "change my login password" } });
  expect(screen.getByRole("link", { name: "Open Change password" }).getAttribute("href")).toBe("/account/security#change-password");
  fireEvent.change(search, { target: { value: "forgot my password" } });
  expect(screen.getByRole("link", { name: "Reset my password" }).getAttribute("href")).toBe("/forgot-password");
});

test("a fresh search survives remount and can widen an empty topic without clearing the query", () => {
  const first = render(<FaqExplorer />);
  fireEvent.click(screen.getByRole("button", { name: "Wallet & funding" }));
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "password" } });
  first.unmount();
  render(<FaqExplorer />);
  expect(screen.getByRole("searchbox")).toHaveProperty("value", "password");
  expect(screen.getByRole("button", { name: "Wallet & funding", pressed: true })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Search all topics" }));
  expect(screen.getByRole("searchbox")).toHaveProperty("value", "password");
  expect(screen.getByRole("link", { name: "Reset my password" })).toBeTruthy();
});

test("all questions begin collapsed and search shows matching answers without another click", () => {
  const { container } = render(<FaqExplorer />);
  expect(container.querySelectorAll("details")).toHaveLength(faqItems.length);
  expect(container.querySelector("details[open]")).toBeNull();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "kyc" } });
  expect(container.querySelectorAll("details")).toHaveLength(1);
  expect(container.querySelector("details")?.open).toBe(true);
  expect(screen.getByRole("status").textContent).toContain("1 answer");
  fireEvent.click(screen.getByRole("button", { name: "Clear" }));
  expect(container.querySelectorAll("details")).toHaveLength(faqItems.length);
  expect(container.querySelector("details[open]")).toBeNull();
});
test("a guest can narrow a shared search, widen it and return to the same answer", () => {
  const page = render(<FaqExplorer />);
  const freeEntry = faqItems.findIndex(item => item.id === "free-entry");
  const packed = btoa(String.fromCharCode(freeEntry | 128));
  act(() => { window.dispatchEvent(new CustomEvent("zl-demo-follow-page-detail", { detail: "faq:all:s:" + packed })); });
  fireEvent.click(screen.getByRole("button", { name: "Wallet & funding" }));
  expect(screen.getByRole("heading", { name: "No matches in this topic." })).toBeTruthy();
  expect(page.container.querySelector("[data-demo-page-detail]")?.getAttribute("data-demo-page-detail")).toBe("faq:wallet:a:" + packed);
  page.unmount();
  const returned = render(<FaqExplorer />);
  fireEvent.click(screen.getByRole("button", { name: "Search all topics" }));
  fireEvent.click(screen.getByRole("link", { name: "Read the free-entry instructions" }));
  returned.unmount();
  window.history.replaceState({}, "", "/faq#faq-free-entry");
  render(<FaqExplorer />);
  expect(screen.getByRole("status").textContent).toContain("1 answer in the shared search");
  expect(screen.getByRole("searchbox")).toHaveProperty("value", "");
});

test("only the original demo can recover its locally typed question when the group comes back", () => {
  const first = render(<FaqExplorer demoWallet="first" />);
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "delete a saved card" } });
  const detail = first.container.querySelector<HTMLElement>("[data-demo-page-detail]")!.dataset.demoPageDetail;
  const follow = () => act(() => { window.dispatchEvent(new CustomEvent("zl-demo-follow-page-detail", { detail })); });
  first.unmount();
  history.replaceState({}, "", "/faq");
  const returned = render(<FaqExplorer demoWallet="first" />);
  follow();
  expect(screen.getByRole("searchbox")).toHaveProperty("value", "delete a saved card");
  expect(screen.getByRole("status").textContent).toContain("matching your search");
  returned.unmount();
  history.replaceState({}, "", "/faq");
  render(<FaqExplorer demoWallet="another" />);
  follow();
  expect(screen.getByRole("searchbox")).toHaveProperty("value", "");
  expect(screen.getByRole("status").textContent).toContain("in the shared search");
});
test.each(["roller skate rental", "?!?"])("an empty shared result keeps the original visitor’s question (%s)", query => {
  render(<FaqExplorer demoWallet="empty-search-room" />);
  const input = screen.getByRole("searchbox");
  fireEvent.change(input, { target: { value: query } });
  act(() => { window.dispatchEvent(new CustomEvent("zl-demo-follow-page-detail", { detail: "faq:wallet:s:" })); });
  expect(input).toHaveProperty("value", query);
  expect(screen.getByRole("button", { name: "Wallet & funding", pressed: true })).toBeTruthy();
  expect(document.querySelectorAll("#faq-results details")).toHaveLength(0);
  expect(history.state[faqReturnKey].query).toBe(query);
});

test("a companion clearing the search retires the local question even when a later search finds the same answer", () => {
  const page = render(<FaqExplorer demoWallet="cleared-search-room" />);
  const detail = () => page.container.querySelector<HTMLElement>("[data-demo-page-detail]")!.dataset.demoPageDetail;
  const follow = (value: string | undefined) => act(() => {
    window.dispatchEvent(new CustomEvent("zl-demo-follow-page-detail", { detail: value }));
  });
  const allQuestions = detail();
  const input = screen.getByRole("searchbox");
  fireEvent.change(input, { target: { value: "kyc" } });
  const identityAnswer = detail();
  follow(allQuestions);
  follow(identityAnswer);
  expect(input).toHaveProperty("value", "");
  expect(screen.getByRole("status").textContent).toContain("1 answer in the shared search");
});

test("topics filter in place, zero results recover, and support always has a destination", () => {
  render(<FaqExplorer />);
  fireEvent.click(screen.getByRole("button", { name: "Wallet & funding" }));
  expect(screen.getByRole("button", { name: "Wallet & funding" }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "unmatched-phrase" } });
  expect(screen.getByRole("heading", { name: /No answers found for/ }).textContent).toContain("unmatched-phrase");
  expect(screen.getByRole("link", { name: "Contact Support" }).getAttribute("href")).toBe("/contact#message");
  fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
  expect(screen.getByRole("searchbox")).toHaveProperty("value", "");
  expect(document.activeElement).toBe(screen.getByRole("searchbox"));
  expect(screen.getByRole("button", { name: "Wallet & funding" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("status").textContent).toContain(`${faqItems.filter(item => item.category === "wallet").length} answers`);
});

test("refining search reopens a collapsed answer that still matches", () => {
  const { container } = render(<FaqExplorer />);
  const search = screen.getByRole("searchbox");
  fireEvent.change(search, { target: { value: "password" } });
  const answer = () => container.querySelector<HTMLDetailsElement>('[data-faq-id="password"]')!;
  expect(answer().open).toBe(true);
  answer().open = false;
  expect(answer().open).toBe(false);
  fireEvent.change(search, { target: { value: "reset password" } });
  expect(answer().open).toBe(true);
});

test("Back restores the funding topic, pending search, and open answers", async () => {
  const page = render(<FaqExplorer />);
  fireEvent.click(screen.getByRole("button", { name: "Wallet & funding" }));
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "pending" } });
  fireEvent.click(screen.getByRole("link", { name: "Check funds & history" }));
  expect(window.history.state).toMatchObject({ framework: "keep", [faqReturnKey]: { query: "pending", category: "wallet", answer: "funding-status" } });
  page.unmount();
  const returned = render(<FaqExplorer />);
  expect(screen.getByRole("searchbox")).toHaveProperty("value", "pending");
  expect(screen.getByRole("button", { name: "Wallet & funding" }).getAttribute("aria-pressed")).toBe("true");
  expect(returned.container.querySelector('[data-faq-id="funding-status"]')).toHaveProperty("open", true);
  await waitFor(() => expect(window.scrollTo).toHaveBeenCalled());
});

test("a friend's Back from saved cards lands at the selected public question without copying the search", async () => {
  const host = render(<FaqExplorer demoWallet="shared-room" />);
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "deposit" } });
  fireEvent.click(screen.getByRole("button", { name: "Wallet & funding" }));
  fireEvent.click(screen.getByRole("link", { name: "Manage saved cards" }));
  expect(location.hash).toBe("#faq-delete-card");
  expect(location.search).toBe("");
  expect(history.state[faqReturnKey]).toMatchObject({ href: location.href, query: "deposit", category: "wallet" });
  host.unmount();
  history.replaceState({}, "", location.href);
  const friend = render(<FaqExplorer demoWallet="shared-room" />);
  const answer = friend.container.querySelector("[data-faq-id='delete-card']");
  expect(answer).toHaveProperty("open", true);
  const question = answer!.querySelector("summary")!;
  vi.spyOn(question, "getClientRects").mockReturnValue([new DOMRect(0, 120, 320, 48)] as unknown as DOMRectList);
  await waitFor(() => expect(document.activeElement).toBe(question));
  expect(screen.getByRole("searchbox")).toHaveProperty("value", "");
});

test("a different FAQ history entry ignores a previous search bookmark", () => {
  window.history.replaceState({ [faqReturnKey]: { href: "https://other.test/faq", query: "pending", category: "wallet", expanded: [], scrollY: 100, answer: null, answerTop: 0 } }, "");
  render(<FaqExplorer />);
  expect(screen.getByRole("searchbox")).toHaveProperty("value", "");
  expect(screen.getByRole("button", { name: "All questions" }).getAttribute("aria-pressed")).toBe("true");
});

test("a duplicated explicit Free Entry return opens its answer even if an old bookmark had it closed", () => {
  const href = new URL("/faq#faq-free-entry", window.location.origin).href;
  const saved = { href, query: "", category: "all", expanded: [], scrollY: 0, answer: "free-entry", answerTop: 0,
    answerLink: "/free-entry?origin=faq#free-entry-intro" };
  sessionStorage.setItem("zero-loss-faq-free-entry-return", JSON.stringify({ [faqReturnKey]: saved }));
  window.history.replaceState({}, "", "/faq#faq-free-entry#faq-free-entry");
  const view = render(<FaqExplorer />);
  expect(window.location.hash).toBe("#faq-free-entry");
  const answer = view.container.querySelector('[data-faq-id="free-entry"]');
  expect(answer).toHaveProperty("open", true);
  expect(answer?.querySelector("a")?.getAttribute("href")).toBe(saved.answerLink);
});

test("the explicit return from Free Entry restores its FAQ search and answer", () => {
  const page = render(<FaqExplorer />);
  fireEvent.click(screen.getByRole("button", { name: "Entries & purchases" }));
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "free entry" } });
  fireEvent.click(screen.getByRole("link", { name: "Read the free-entry instructions" }));
  page.unmount();
  window.history.replaceState({}, "", "/faq#faq-free-entry");
  const returned = render(<FaqExplorer />);
  expect(screen.getByRole("searchbox")).toHaveProperty("value", "free entry");
  expect(screen.getByRole("button", { name: "Entries & purchases", pressed: true })).toBeTruthy();
  expect(returned.container.querySelector('[data-faq-id="free-entry"]')).toHaveProperty("open", true);
});


test('search and topic changes after Back survive reload without restoring the old answer', () => {
  let page = render(<FaqExplorer />);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'pending' } });
  fireEvent.click(screen.getByRole('link', { name: 'Check funds & history' }));
  page.unmount(); page = render(<FaqExplorer />);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'password' } });
  expect(window.history.state[faqReturnKey]).toMatchObject({ query: 'password', answer: null });
  page.unmount(); page = render(<FaqExplorer />);
  expect(screen.getByRole('searchbox')).toHaveProperty('value', 'password');
  expect(screen.getByRole('link', { name: 'Reset my password' })).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Check funds & history' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  fireEvent.click(screen.getByRole('button', { name: 'Wallet & funding' }));
  page.unmount(); render(<FaqExplorer />);
  expect(screen.getByRole('searchbox')).toHaveProperty('value', '');
  expect(screen.getByRole('button', { name: 'Wallet & funding' }).getAttribute('aria-pressed')).toBe('true');
});
