import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PostEntryCrewToast } from "./PostEntryCrewToast";
import type { EntryRequest } from "@/lib/entries/request";

const mocks = vi.hoisted(() => ({ options: vi.fn(), share: vi.fn(), prize: vi.fn(), prizeGroups: vi.fn(), prepareLink: vi.fn(), win: vi.fn(), search: vi.fn(), invite: vi.fn(), phone: vi.fn(), email: vi.fn(), save: vi.fn(), item: vi.fn(), contact: vi.fn(), remove: vi.fn() }));
vi.mock("@/lib/crew/actions", () => ({ getCrewShareOptions: mocks.options, shareConfirmedEntryWithCrew: mocks.share, sharePrizeWithCrew: mocks.prize, sharePrizeWithCrewGroups: mocks.prizeGroups, shareWinWithCrew: mocks.win, searchCrewByName: mocks.search, inviteToCrewById: mocks.invite, inviteToCrewByPhone: mocks.phone, inviteToCrew: mocks.email, saveCrewGroup: mocks.save, saveCrewMemberContact: mocks.contact, removeCrewMember: mocks.remove }));
vi.mock("@/lib/sharing/receiving-actions", () => ({ prepareProductShareLink: mocks.prepareLink }));
vi.mock("@/lib/sharing/actions", () => ({ getProductShareItem: mocks.item }));
const request: EntryRequest = { requestId: "11111111-1111-4111-8111-111111111111", slug: "test-prize", title: "Test prize", quantity: 1, amountCents: 100, status: "accepted", duplicate: false, undoUntil: "2026-10-22T12:00:30Z", serverNow: "2026-10-22T12:01:00Z", href: "/account/entries" };
const groupId = "22222222-2222-4222-8222-222222222222";
const memberId = "33333333-3333-4333-8333-333333333333";
const options = { ok: true, message: "", memberCount: 1, members: [{ id: memberId, name: "Member" }], groups: [{ id: groupId, name: "Mom", memberCount: 1, memberIds: [memberId] }] };
beforeEach(() => {
  vi.stubGlobal("scrollTo", vi.fn());
  vi.resetAllMocks(); mocks.item.mockResolvedValue(null); mocks.options.mockResolvedValue(options);
  mocks.prepareLink.mockResolvedValue(null);
  Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.show = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});
afterEach(() => { cleanup(); vi.useRealTimers(); Reflect.deleteProperty(navigator, "contacts"); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function open() { render(<PostEntryCrewToast request={request} onClose={vi.fn()} />); }
async function audiences() { fireEvent.click(screen.getByRole("button", { name: "Share with Crew" })); await screen.findByRole("button", { name: "Send to my Crew" }); }
async function groups() { fireEvent.click(screen.getByRole("button", { name: "Choose a group" })); await screen.findByRole("checkbox", { name: "Share with Mom" }); }

test.each(["Share with Crew", "Share with group(s)", "Find & add someone"])("a demo visitor can leave %s for the selected public prize's sign-in", async action => {
  mocks.options.mockResolvedValue({ ...options, ok: false, requiresSignIn: true, message: "Sign in to share with your Crew.", members: [], groups: [] });
  open();
  fireEvent.click(screen.getByRole("button", { name: action }));
  const link = await screen.findByRole("link", { name: "Sign in to share with your Crew." });
  expect(link.getAttribute("href")).toBe("/login?next=%2Fitems%2Ftest-prize%23share-item&focus=email#login-form");
  expect(mocks.share).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /Back/ }));
  expect(screen.getByRole("button", { name: "Text" })).toBeTruthy();
});

test("a temporary Crew outage retries in the same share", async () => {
  mocks.options.mockResolvedValueOnce({ ...options, ok: false, message: "Crew is unavailable.", members: [], groups: [] });
  open();
  fireEvent.click(screen.getByRole("button", { name: "Share with Crew" }));
  await screen.findByText("Crew is unavailable.");
  fireEvent.click(screen.getByRole("button", { name: "Retry loading Crew" }));
  expect(await screen.findByRole("button", { name: "Send to my Crew" })).toBeTruthy();
});

test("name search offers the same public-prize return without copying the search into sign-in", async () => {
  mocks.search.mockResolvedValue({ ok: false, requiresSignIn: true, message: "Sign in to search for Crew members.", people: [] });
  const input = await finder();
  fireEvent.change(input, { target: { value: "Example" } });
  fireEvent.click(screen.getByRole("button", { name: "Search for a member" }));
  const link = await screen.findByRole("link", { name: "Sign in to search for Crew members." });
  expect(new URL((link as HTMLAnchorElement).href).searchParams.get("next")).toBe("/items/test-prize#share-item");
});

async function finder() {
  open(); await audiences();
  fireEvent.click(screen.getByRole("button", { name: "Add People to your crew" }));
  return screen.getByLabelText("Name, email address, or phone number");
}

test.each([
  ["Al", "Enter at least 3 letters to search by name."],
  ["123", "Enter a complete phone number."],
  ["alex@", "Enter a complete email address."],
])("finder removes the previous results immediately for %s and explains how to finish the search", async (query, message) => {
  mocks.search.mockResolvedValue({ ok: true, message: "", people: [{ memberId: "new-member", name: "Christopher", avatarUrl: null }] });
  const input = await finder();
  fireEvent.change(input, { target: { value: "Chris" } });
  fireEvent.click(screen.getByRole("button", { name: "Search for a member" }));
  await screen.findByText("Christopher");
  fireEvent.change(input, { target: { value: query } });
  expect(screen.queryByText("Christopher")).toBeNull();
  expect(screen.queryByText("Member")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Search for a member" }));
  expect(screen.getByRole("alert").textContent).toBe(message);
  expect(mocks.search).toHaveBeenCalledTimes(1);
  expect(mocks.invite).not.toHaveBeenCalled();
});

test("Add more people discards a pending finder response and restores only existing Crew", async () => {
  let resolve!: (value: unknown) => void;
  mocks.search.mockImplementation(() => new Promise(done => { resolve = done; }));
  const input = await finder();
  fireEvent.change(input, { target: { value: "Chris" } });
  fireEvent.click(screen.getByRole("button", { name: "Search for a member" }));
  fireEvent.click(screen.getByRole("button", { name: "Add more people" }));
  await act(async () => resolve({ ok: true, message: "", people: [{ memberId: "new-member", name: "Christopher", avatarUrl: null }] }));
  expect(input).toHaveProperty("value", "");
  expect(screen.queryByText("Christopher")).toBeNull();
  expect(screen.getByText("Member")).toBeTruthy();
  expect(screen.queryByText("Searching…")).toBeNull();
});

test("finder keeps a newer search when an older response arrives last", async () => {
  let resolve!: (value: unknown) => void;
  mocks.search.mockImplementationOnce(() => new Promise(done => { resolve = done; }))
    .mockResolvedValue({ ok: true, message: "", people: [{ memberId: "new-member", name: "Alexandra", avatarUrl: null }] });
  const input = await finder();
  fireEvent.change(input, { target: { value: "Chris" } });
  fireEvent.click(screen.getByRole("button", { name: "Search for a member" }));
  fireEvent.change(input, { target: { value: "Alex" } });
  fireEvent.click(screen.getByRole("button", { name: "Search for a member" }));
  await screen.findByText("Alexandra");
  await act(async () => resolve({ ok: true, message: "", people: [{ memberId: "old-member", name: "Christopher", avatarUrl: null }] }));
  expect(screen.queryByText("Christopher")).toBeNull();
  expect(screen.getByText("Alexandra")).toBeTruthy();
});

test("perforated home exposes Text and Email directly with just one Copy link", () => {
  open();
  expect(screen.getByText("Or send directly")).toBeTruthy();
  for (const name of ["Text", "Email"]) {
    expect(screen.getByRole("button", { name }).closest("details")).toBeNull();
  }
  expect(screen.getAllByRole("button", { name: "Copy link" })).toHaveLength(1);
  expect(screen.queryByText("Messages & email shortcuts")).toBeNull();
});

test("email starts with three app choices and keeps advanced options collapsed", () => {
  open(); fireEvent.click(screen.getByRole("button", { name: "Email" }));
  expect(screen.getByRole("heading", { name: "Email this item" })).toBeTruthy();
  const apps = screen.getByRole("region", { name: "Email apps" });
  expect(apps.querySelectorAll("a")).toHaveLength(3);
  for (const link of apps.querySelectorAll("a")) expect(link.getAttribute("href")).toBeTruthy();
  expect(screen.getByText("Add recipient · optional").closest("details")).toHaveProperty("open", false);
  expect(screen.getByText("Preview & other email options").closest("details")).toHaveProperty("open", false);
  fireEvent.click(screen.getByText("Preview & other email options"));
  const work = new URL(screen.getByRole("link", { name: /Outlook for work or school/ }).getAttribute("href")!);
  expect(work.hostname).toBe("outlook.office.com");
  expect(work.search).not.toContain("+");
  expect(screen.getByLabelText("Message with item link")).toHaveProperty("value", expect.stringContaining("/items/test-prize"));
});

test.each([
  [/Gmail in browser/, "click"],
  [/Gmail in browser/, "Enter"],
  [/^Outlook in browser/, "Enter"],
  [/Use my default email app/, "Enter"],
  [/Outlook for work or school/, " "],
] as const)("an incomplete recipient keeps %s reachable and %s returns to the inline error", (label, activation) => {
  open(); fireEvent.click(screen.getByRole("button", { name: "Email" }));
  const recipient = screen.getByLabelText("Email address");
  const summary = screen.getByText("Add recipient · optional");
  fireEvent.click(summary);
  fireEvent.change(recipient, { target: { value: "alex@" } });
  fireEvent.click(summary);
  fireEvent.click(screen.getByText("Preview & other email options"));
  const link = screen.getByRole("link", { name: label });
  expect(link.tabIndex).toBe(0);
  expect(link.getAttribute("href")).toBeNull();
  link.focus();
  if (activation === "click") expect(fireEvent.click(link)).toBe(false);
  else expect(fireEvent.keyDown(link, { key: activation })).toBe(false);
  const error = screen.getByRole("alert");
  expect(error.textContent).toBe("Enter a complete email address or leave this blank.");
  expect(recipient.nextElementSibling).toBe(error);
  expect(recipient.getAttribute("aria-invalid")).toBe("true");
  expect(recipient.getAttribute("aria-describedby")).toBe(error.id);
  expect(recipient.closest("details")).toHaveProperty("open", true);
  expect(document.activeElement).toBe(recipient);
  fireEvent.change(recipient, { target: { value: "alex@example.test" } });
  expect(screen.queryByRole("alert")).toBeNull();
  expect(decodeURIComponent(link.getAttribute("href")!)).toContain("alex@example.test");
  fireEvent.change(recipient, { target: { value: "" } });
  expect(link.getAttribute("href")).toBeTruthy();
  expect(recipient.hasAttribute("aria-invalid")).toBe(false);
  expect(mocks.share).not.toHaveBeenCalled(); expect(mocks.prize).not.toHaveBeenCalled();
});

test.each([
  [/^Outlook in browser/, "outlook.live.com", "subject"],
  [/Outlook for work or school/, "outlook.office.com", "subject"],
  [/Gmail in browser/, "mail.google.com", "su"],
] as const)("%s opens a complete draft directly without clipboard or a paste screen", (label, host, subjectKey) => {
  const write = vi.fn();
  const writeText = vi.fn();
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { write, writeText } });
  open(); fireEvent.click(screen.getByRole("button", { name: "Email" }));
  fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "friend+gift@example.test" } });
  const link = screen.getByRole("link", { name: label });
  const draft = new URL(link.getAttribute("href")!);
  expect(draft.hostname).toBe(host);
  expect(draft.searchParams.get(subjectKey)).toBe(request.title);
  expect(draft.searchParams.get("to")).toBe("friend+gift@example.test");
  expect(draft.searchParams.get("body")).toBe(`Thought you might like Test prize on Zero Loss. Take a look:\n${location.origin}/items/test-prize`);
  expect(draft.search).not.toContain("+");
  expect(link.getAttribute("target")).toBe("_blank");
  expect(fireEvent.click(link)).toBe(true);
  expect(write).not.toHaveBeenCalled();
  expect(writeText).not.toHaveBeenCalled();
  expect(screen.getByRole("heading", { name: "Email this item" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Copy formatted/ })).toBeNull();
  expect(screen.getByRole("status").textContent).not.toMatch(/paste/i);
});

test.each(["Not now", "Close sharing toast"])("%s only dismisses; no sharing or membership write", label => {
  const close = vi.fn(); render(<PostEntryCrewToast request={request} onClose={close} />);
  expect(screen.getByRole("heading", { name: "Share this find" })).toBeTruthy();
  expect(screen.getByRole("dialog")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: label }));
  expect(close).toHaveBeenCalledOnce(); expect(mocks.share).not.toHaveBeenCalled(); expect(mocks.options).not.toHaveBeenCalled();
});

test("main Share calls native sharing directly with public listing, not account receipt", async () => {
  const share = vi.fn().mockResolvedValue(undefined); Object.defineProperty(navigator, "share", { configurable: true, value: share });
  open(); fireEvent.click(screen.getByRole("button", { name: "Share…" }));
  expect(share).toHaveBeenCalledWith({ title: request.title, text: expect.stringContaining(request.title), url: `${location.origin}/items/test-prize` });
  await waitFor(() => expect(screen.getByRole("button", { name: "Share…" }).hasAttribute("disabled")).toBe(false));
  expect(screen.queryByText(/Message sent/)).toBeNull(); expect(mocks.share).not.toHaveBeenCalled();
});

test("native cancellation is quiet; failure and unsupported browsers get three compact shortcuts", async () => {
  const share = vi.fn().mockRejectedValueOnce({ name: "AbortError" }).mockRejectedValueOnce(new Error("blocked"));
  Object.defineProperty(navigator, "share", { configurable: true, value: share }); open();
  fireEvent.click(screen.getByRole("button", { name: "Share…" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Share…" }).hasAttribute("disabled")).toBe(false));
  expect(screen.getByRole("heading", { name: "Share this find" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Share…" }));
  expect(await screen.findByRole("heading", { name: "Send to anyone" })).toBeTruthy();
  for (const name of ["Text", "Email", "Copy link"]) expect(screen.getByRole("button", { name })).toBeTruthy();
});

test("Text and Email provide optional recipients and real encoded app links", () => {
  open(); fireEvent.click(screen.getByRole("button", { name: "Text" }));
  fireEvent.change(screen.getByLabelText(/Phone number/), { target: { value: "+1 (202) 555-0123" } });
  const sms = screen.getByRole("link", { name: /Send text/ }).getAttribute("href")!;
  expect(sms).toContain("sms:+12025550123?"); expect(decodeURIComponent(sms)).toContain(`${location.origin}/items/test-prize`);
  expect(screen.getByAltText("Test prize sharing picture").getAttribute("src")).toBe("/items/test-prize/opengraph-image");
  fireEvent.click(screen.getByRole("button", { name: /Back/ })); fireEvent.click(screen.getByRole("button", { name: "Email" }));
  fireEvent.click(screen.getByText("Add recipient · optional"));
  fireEvent.change(screen.getByLabelText(/Email address/), { target: { value: "friend@example.test" } });
  expect(screen.getByRole("link", { name: /Use my default email app/ }).getAttribute("href")).toMatch(/^mailto:friend%40example.test\?subject=/);
  for (const name of [/Outlook in browser/, /Gmail in browser/]) {
    const url = new URL(screen.getByRole("link", { name }).getAttribute("href")!);
    expect(url.searchParams.get("to")).toBe("friend@example.test");
    expect(url.searchParams.get("subject") ?? url.searchParams.get("su")).toBe(request.title);
    expect(url.searchParams.get("body")).toContain(`${location.origin}/items/test-prize`);
  }
});

test("copy denial exposes a selectable public link instead of claiming success", async () => {
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) } });
  open(); fireEvent.click(screen.getAllByRole("button", { name: "Copy link" })[0]);
  expect(await screen.findByLabelText("Product link")).toHaveProperty("value", `${location.origin}/items/test-prize`);
  expect(screen.queryByText(/Link copied/)).toBeNull();
});

test("group audience shares only on explicit confirmation", async () => {
  mocks.share.mockResolvedValue({ ok: true, message: "Shared with the Crew members you selected." }); open(); await audiences();
  await groups();
  fireEvent.click(screen.getByRole("checkbox", { name: "Share with Mom" })); expect(mocks.share).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Send to Mom" }));
  await waitFor(() => expect(mocks.share).toHaveBeenCalledWith(request.requestId, groupId));
  expect(await screen.findByRole("button", { name: "Done" })).toBeTruthy();
});

test("the group name selects the audience while Edit and Add people stay separate", async () => {
  open(); await audiences(); await groups();
  fireEvent.click(screen.getByText("Mom", { exact: true }));
  expect(screen.getByRole("checkbox", { name: "Share with Mom" })).toHaveProperty("checked", true);
  expect(screen.getByRole("heading", { name: "Share with my groups" })).toBeTruthy();
  expect(screen.queryByLabelText("Group name")).toBeNull();
  expect(screen.getByRole("button", { name: "Send to Mom" })).toHaveProperty("disabled", false);
  expect(mocks.share).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Edit Mom" }));
  expect(screen.getByLabelText("Group name")).toHaveProperty("value", "Mom");
});

test("several selected groups stay checked and confirmed entries share with every chosen group", async () => {
  const second = "44444444-4444-4444-8444-444444444444";
  mocks.options.mockResolvedValue({ ...options, groups: [...options.groups, { id: second, name: "Friends", memberIds: [memberId], memberCount: 1 }] });
  mocks.share.mockResolvedValue({ ok: true, message: "Shared." });
  open(); await audiences(); await groups();
  fireEvent.click(screen.getByRole("checkbox", { name: "Share with Mom" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Share with Friends" }));
  expect(screen.getByRole("checkbox", { name: "Share with Mom" })).toHaveProperty("checked", true);
  expect(screen.getByRole("checkbox", { name: "Share with Friends" })).toHaveProperty("checked", true);
  fireEvent.click(screen.getByRole("button", { name: "Send to 2 groups" }));
  await waitFor(() => expect(mocks.share).toHaveBeenCalledWith(request.requestId, [groupId, second]));
  expect(await screen.findByRole("heading", { name: "Shared with 2 groups" })).toBeTruthy();
});

test("item sharing sends one request with the exact audience of every selected group", async () => {
  const second = "44444444-4444-4444-8444-444444444444";
  mocks.options.mockResolvedValue({ ...options, groups: [...options.groups, { id: second, name: "Friends", memberIds: [memberId], memberCount: 1 }] });
  mocks.prizeGroups.mockResolvedValue({ ok: true, message: "Saved.", groupCount: 2 });
  render(<PostEntryCrewToast product={{ slug: request.slug, title: request.title }} onClose={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Share with group(s)" }));
  await screen.findByRole("checkbox", { name: "Share with Mom" });
  fireEvent.click(screen.getByRole("checkbox", { name: "Share with Mom" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Share with Friends" }));
  fireEvent.click(screen.getByRole("button", { name: "Send to 2 groups" }));
  await waitFor(() => expect(mocks.prizeGroups).toHaveBeenCalledExactlyOnceWith(request.slug, [
    { id: groupId, memberIds: [memberId] },
    { id: second, memberIds: [memberId] },
  ]));
  expect(mocks.prize).not.toHaveBeenCalled();
  expect(await screen.findByRole("heading", { name: "Shared with 2 groups" })).toBeTruthy();
});

test("copy waits for the newly selected audience link", async () => {
  const groupToken = "55555555-5555-4555-8555-555555555555";
  const crewToken = "66666666-6666-4666-8666-666666666666";
  let finishLink!: (token: string) => void;
  mocks.prepareLink.mockResolvedValueOnce(crewToken).mockResolvedValueOnce(groupToken)
    .mockReturnValueOnce(new Promise<string>(resolve => { finishLink = resolve; }));
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  open();
  fireEvent.click(screen.getByRole("button", { name: "Share with group(s)" }));
  const checkbox = await screen.findByRole("checkbox", { name: "Share with Mom" });
  await act(async () => fireEvent.click(checkbox));
  fireEvent.click(screen.getByRole("button", { name: "← Back" }));
  fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
  await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(`${window.location.origin}/items/${request.slug}?share=${groupToken}`));

  fireEvent.click(screen.getByRole("button", { name: "Share with group(s)" }));
  await waitFor(() => expect(screen.getByRole("checkbox", { name: "Share with Mom" })).toHaveProperty("disabled", false));
  fireEvent.click(screen.getByRole("button", { name: "← Back" }));
  fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
  expect(screen.getByRole("button", { name: "Copy link" })).toHaveProperty("disabled", true);
  expect(writeText).toHaveBeenCalledTimes(1);
  await act(async () => finishLink(crewToken));
  fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
  await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(`${window.location.origin}/items/${request.slug}?share=${crewToken}`));
});

test.each([["Email", "Email this item"], ["Text", "Send a text"]])("browser Back from %s restores the previous step and trigger", (channel, heading) => {
  window.history.replaceState(null, "", "/items/test-prize");
  const close = vi.fn();
  render(<PostEntryCrewToast product={{ slug: request.slug, title: request.title }} onClose={close} focusOnOpen />);
  fireEvent.click(screen.getByRole("button", { name: channel }));
  expect(screen.getByRole("heading", { name: heading })).toBeTruthy();

  const back = () => act(() => {
    window.history.replaceState(null, "");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  back();
  expect(screen.getByRole("heading", { name: "Share this find" })).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: channel }));
  expect(close).not.toHaveBeenCalled();
  back();
  expect(close).toHaveBeenCalledOnce();
});

test("larger audiences send the entire selection through one delivery operation", async () => {
  const people = Array.from({ length: 21 }, (_, i) => ({ id: `50000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`, name: `Member ${i + 1}` }));
  mocks.options.mockResolvedValue({ ...options, memberCount: 21, members: people, groups: [{ ...options.groups[0], memberCount: 21, memberIds: people.map(person => person.id) }] });
  mocks.prize.mockResolvedValue({ ok: true, message: "Saved." });
  render(<PostEntryCrewToast product={{ slug: request.slug, title: request.title }} onClose={vi.fn()} />);
  await audiences();
  fireEvent.click(screen.getByRole("button", { name: "Send to my Crew" }));
  await waitFor(() => expect(mocks.prize).toHaveBeenCalledExactlyOnceWith(request.slug, people.map(person => person.id), null));
});

test("reopening Crew sharing reports a delivery that finished after closing", async () => {
  let settle!: (result: { ok: boolean; message: string }) => void;
  mocks.options.mockResolvedValue({ ...options, ownerId: "repeat-share-owner" });
  mocks.prize.mockReturnValue(new Promise(resolve => { settle = resolve; }));
  const original = render(<PostEntryCrewToast product={{ slug: request.slug, title: request.title }} onClose={vi.fn()} />);
  await audiences();
  fireEvent.click(screen.getByRole("button", { name: "Send to my Crew" }));
  original.unmount();
  render(<PostEntryCrewToast product={{ slug: request.slug, title: request.title }} onClose={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Share with Crew" }));
  settle({ ok: true, message: "Your picks reached your Crew." });
  expect(await screen.findByText("Your picks reached your Crew.")).toBeTruthy();
  expect(mocks.prize).toHaveBeenCalledOnce();
});

test("an empty selected group becomes sendable after explicitly adding a Crew member", async () => {
  mocks.options.mockResolvedValue({ ...options, groups: [{ ...options.groups[0], memberCount: 0, memberIds: [] }] });
  mocks.save.mockResolvedValue({ ok: true, message: "Saved." });
  mocks.share.mockResolvedValue({ ok: true, message: "Shared." });
  open(); await audiences(); await groups();
  fireEvent.click(screen.getByText("Mom", { exact: true }));
  expect(screen.getByText("Add people to Mom to send this item.")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Send to Mom" })).toHaveProperty("disabled", true);
  fireEvent.click(screen.getByRole("button", { name: "Add People to Mom" }));
  fireEvent.click(screen.getByRole("button", { name: "Add to group" }));
  await screen.findByText("Member added to your Crew and Mom.");
  fireEvent.click(screen.getByRole("button", { name: "Done · back to sharing" }));
  fireEvent.click(screen.getByRole("button", { name: "Send to Mom" }));
  await waitFor(() => expect(mocks.share).toHaveBeenCalledWith(request.requestId, groupId));
});

test("manual win sharing uses the existing owner-checked win action for the selected Crew", async () => {
  mocks.win.mockResolvedValue({ ok: true, message: "Win update shared." });
  render(<PostEntryCrewToast product={{ slug: request.slug, title: request.title, image: "/test.png", retailer: "Best Buy", value: 400, win: { rewardId: request.requestId, demo: true } }} onClose={vi.fn()} />);
  expect(screen.getByRole("heading", { name: "Share your win" })).toBeTruthy();
  expect(mocks.win).not.toHaveBeenCalled();
  await audiences();
  await groups();
  fireEvent.click(screen.getByRole("checkbox", { name: "Share with Mom" }));
  fireEvent.click(screen.getByRole("button", { name: "Send to Mom" }));
  await waitFor(() => expect(mocks.win).toHaveBeenCalledWith(request.requestId, [memberId]));
  expect(mocks.prize).not.toHaveBeenCalled();
});

test("empty groups cannot expose an entry and offer real creation", async () => {
  mocks.options.mockResolvedValue({ ...options, memberCount: 0, members: [], groups: [{ ...options.groups[0], memberCount: 0, memberIds: [] }] }); open(); await audiences();
  expect(screen.getByRole("button", { name: "Send to my Crew" }).hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Add People to your crew" }));
  expect(screen.getByRole("heading", { name: "Add people" })).toBeTruthy();
});

test("saving a group puts its checked row first in a long list with its Send button ready", async () => {
  const olderGroups = Array.from({ length: 6 }, (_, index) => ({
    ...options.groups[0], id: `55555555-5555-4555-8555-00000000000${index}`, name: `Group ${index + 1}`,
  }));
  mocks.options.mockResolvedValue({ ...options, groups: [...options.groups, ...olderGroups] });
  mocks.save.mockResolvedValue({ ok: true, message: "Group saved." }); open(); await audiences();
  await groups();
  fireEvent.click(screen.getByRole("button", { name: /Create a new group/ }));
  fireEvent.click(screen.getByText("More group options"));
  expect(screen.getByRole("link", { name: /Manage groups and saved contacts/ }).getAttribute("href")).toBe("/account/crew?tab=groups#crew-groups");
  fireEvent.change(screen.getByLabelText("Group name"), { target: { value: "Family" } }); fireEvent.click(screen.getByLabelText("Member"));
  fireEvent.click(screen.getByRole("button", { name: "Save group" }));
  await waitFor(() => expect(mocks.save).toHaveBeenCalledWith({ group: { id: expect.any(String), name: "Family", memberIds: [memberId], contacts: [] }, remove: false, expected: null }));
  const savedGroup = await screen.findByRole("checkbox", { name: "Share with Family" });
  expect(savedGroup).toHaveProperty("checked", true);
  expect(screen.getAllByRole("checkbox", { name: /^Share with / })[0]).toBe(savedGroup);
  expect(screen.getByRole("button", { name: "Send to Family" })).toHaveProperty("disabled", false);
  expect(mocks.share).not.toHaveBeenCalled();
});

test("editing the existing group does not erase saved contacts", async () => {
  const contacts = [{ id: request.requestId, name: "Saved contact", email: "saved@example.test", phone: "" }];
  mocks.options.mockResolvedValue({ ...options, groups: [{ ...options.groups[0], contacts }] });
  mocks.save.mockResolvedValue({ ok: true, message: "Mom saved." }); open(); await audiences();
  await groups();
  fireEvent.click(screen.getByRole("button", { name: "Edit Mom" }));
  expect(screen.getByLabelText("Group name")).toHaveProperty("value", "Mom");
  expect(screen.getByLabelText("Member")).toHaveProperty("checked", true);
  fireEvent.click(screen.getByLabelText("Member"));
  fireEvent.click(screen.getByRole("button", { name: "Save group" }));
  await waitFor(() => expect(mocks.save).toHaveBeenCalledWith({ group: { id: groupId, name: "Mom", memberIds: [], contacts }, remove: false, expected: { ...options.groups[0], contacts } }));
  expect(await screen.findByRole("checkbox", { name: "Share with Mom" })).toHaveProperty("checked", false);
  expect(screen.getByRole("button", { name: "Send to my groups" })).toHaveProperty("disabled", true);
  expect(mocks.share).not.toHaveBeenCalled();
});

test("a stale group editor keeps the draft until the user loads the saved group", async () => {
  mocks.save.mockResolvedValue({ ok: false, conflict: true, message: "This group changed in another tab." });
  open(); await audiences(); await groups();
  fireEvent.click(screen.getByRole("button", { name: "Edit Mom" }));
  fireEvent.change(screen.getByLabelText("Group name"), { target: { value: "Unfinished name" } });
  fireEvent.click(screen.getByRole("button", { name: "Save group" }));
  const review = await screen.findByRole("button", { name: "Load saved group and discard draft" });
  expect(screen.getByLabelText("Group name")).toHaveProperty("value", "Unfinished name");
  expect(screen.getByRole("button", { name: "Save group" })).toHaveProperty("disabled", true);
  expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ expected: options.groups[0] }));
  mocks.options.mockResolvedValue({ ...options, groups: [{ ...options.groups[0], name: "Latest name" }] });
  fireEvent.click(review);
  await waitFor(() => expect(screen.getByLabelText("Group name")).toHaveProperty("value", "Latest name"));
  expect(screen.getByRole("button", { name: "Save group" })).toHaveProperty("disabled", false);
});

test("empty groups stay editable and Crew Add People opens private discovery", async () => {
  mocks.options.mockResolvedValue({ ...options, memberCount: 0, members: [], groups: [{ ...options.groups[0], memberCount: 0, memberIds: [] }] });
  open(); await audiences(); await groups(); fireEvent.click(screen.getByRole("button", { name: "Edit Mom" }));
  expect(screen.getByRole("heading", { name: "Edit your group" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Find someone to add to my Crew" }));
  expect(screen.getByRole("heading", { name: "Add people" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Back/ }));
  expect(screen.getByLabelText("Group name")).toHaveProperty("value", "Mom");
  fireEvent.click(screen.getByRole("button", { name: /Back/ }));
  fireEvent.click(screen.getByRole("button", { name: /Back/ }));
  fireEvent.click(screen.getByRole("button", { name: "Add People to your crew" }));
  expect(screen.getByRole("heading", { name: "Add people" })).toBeTruthy();
});

test.each([false, true])("sharing uses a modal and restores scroll/focus at either breakpoint (desktop: %s)", desktop => {
  vi.stubGlobal("matchMedia", () => ({ matches: desktop, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const showModal = vi.spyOn(HTMLDialogElement.prototype, "showModal");
  const show = vi.spyOn(HTMLDialogElement.prototype, "show");
  const trigger = document.createElement("button"); document.body.append(trigger); trigger.focus();
  const { unmount } = render(<PostEntryCrewToast request={request} onClose={vi.fn()} />);
  expect(showModal).toHaveBeenCalledOnce();
  expect(show).not.toHaveBeenCalled();
  expect(document.body.style.overflow).toBe("hidden");
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Share this find" }));
  unmount(); expect(document.body.style.overflow).not.toBe("hidden"); expect(document.activeElement).toBe(trigger); trigger.remove();
});

test("Not now remains after every sharing option in the home action order", () => {
  open();
  expect(screen.getAllByRole("button").map(button => button.textContent)).toEqual([
    "×", "Share…", "Copy link", "Share with Crew", "Share with group(s)", "Find & add someone", "Text", "Email", "Not now",
  ]);
});

test("private email lookup does not enumerate accounts or send until Add to Crew", async () => {
  mocks.email.mockResolvedValue({ ok: true, message: "Added where a matching account allows connections." });
  open(); fireEvent.click(screen.getByRole("button", { name: "Find & add someone" })); await screen.findByText("Member");
  fireEvent.change(screen.getByLabelText("Name, email address, or phone number"), { target: { value: "friend@example.test" } });
  fireEvent.click(screen.getByRole("button", { name: "Search for a member" })); expect(mocks.search).not.toHaveBeenCalled(); expect(mocks.email).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Add to Crew" }));
  await waitFor(() => expect(mocks.email).toHaveBeenCalledWith("friend@example.test"));
  expect(mocks.share).not.toHaveBeenCalled(); expect(await screen.findByText(/Lookup saved/)).toBeTruthy();
});

test("manual item sharing uses approved recipient ids without creating an entry", async () => {
  mocks.prize.mockResolvedValue({ ok: true, message: "Saved for email delivery." });
  render(<PostEntryCrewToast product={{ slug: request.slug, title: request.title }} onClose={vi.fn()} />); await audiences();
  fireEvent.click(screen.getByRole("button", { name: "Send to my Crew" }));
  await waitFor(() => expect(mocks.prize).toHaveBeenCalledWith(request.slug, [memberId], null)); expect(mocks.share).not.toHaveBeenCalled();
});

test("the phone row adds through the real Crew action only on a separate tap", async () => {
  mocks.phone.mockResolvedValue({ ok: true, message: "Added where a matching account allows connections." });
  open(); fireEvent.click(screen.getByRole("button", { name: "Text" }));
  expect(screen.queryByText("Texting from a Windows PC?")).toBeNull();
  expect(screen.queryByText("Copy the message instead")).toBeNull();
  const input = screen.getByLabelText(/Phone number/);
  fireEvent.change(input, { target: { value: "+1 (202) 555-0123" } });
  expect(mocks.phone).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Add to Crew" }));
  await waitFor(() => expect(mocks.phone).toHaveBeenCalledWith("+1 (202) 555-0123"));
  expect(await screen.findByRole("button", { name: "Added" })).toHaveProperty("disabled", true);
  expect(screen.getByRole("link", { name: /See your Crew/ }).getAttribute("href")).toBe("/account/crew#crew-intro");
  fireEvent.change(input, { target: { value: "12025550123" } });
  expect(screen.getByRole("button", { name: "Added" })).toHaveProperty("disabled", true);
  expect(mocks.share).not.toHaveBeenCalled(); expect(mocks.prize).not.toHaveBeenCalled();
});

test("contacts require an explicit picker tap and selecting a number does not add or share it", async () => {
  const select = vi.fn().mockResolvedValue([{ name: ["Chosen friend"], tel: ["+12025550123"] }]);
  Object.defineProperty(navigator, "contacts", { configurable: true, value: { select } });
  open(); fireEvent.click(screen.getByRole("button", { name: "Text" }));
  fireEvent.click(screen.getByRole("button", { name: "Add people from your phone" }));
  expect(select).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Choose from phone contacts" }));
  await waitFor(() => expect(screen.getByLabelText(/Phone number/)).toHaveProperty("value", "+12025550123"));
  expect(select).toHaveBeenCalledWith(["name", "tel", "email"], { multiple: false });
  expect(mocks.phone).not.toHaveBeenCalled(); expect(mocks.share).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Add to Crew" })).toHaveProperty("disabled", false);
});

test("unsupported contact browsers offer manual entry without claiming access", async () => {
  open(); fireEvent.click(screen.getByRole("button", { name: "Text" }));
  fireEvent.click(screen.getByRole("button", { name: "Add people from your phone" }));
  fireEvent.click(screen.getByRole("button", { name: "Choose from phone contacts" }));
  expect(await screen.findByRole("status")).toHaveProperty("textContent", expect.stringContaining("doesn’t offer phone contacts"));
  fireEvent.click(screen.getByRole("button", { name: "Enter details instead" }));
  expect(screen.getByLabelText(/Phone number/)).toHaveProperty("value", "");
  expect(mocks.phone).not.toHaveBeenCalled();
});

test("named members show an added confirmation; a failed add remains retryable", async () => {
  mocks.options.mockResolvedValue({ ...options, members: [], memberCount: 0 });
  mocks.search.mockResolvedValue({ ok: true, message: "Choose someone.", people: [{ memberId, name: "Alex", avatarUrl: null }] });
  mocks.invite.mockResolvedValueOnce({ ok: false, message: "This connection is unavailable." }).mockResolvedValueOnce({ ok: true, message: "Added to your Crew." });
  open(); fireEvent.click(screen.getByRole("button", { name: "Find & add someone" }));
  fireEvent.change(screen.getByLabelText("Name, email address, or phone number"), { target: { value: "Alex" } });
  fireEvent.click(screen.getByRole("button", { name: "Search for a member" }));
  fireEvent.click(await screen.findByRole("button", { name: "Add to Crew" }));
  expect(await screen.findByRole("alert")).toHaveProperty("textContent", "This connection is unavailable.");
  expect(screen.queryByRole("button", { name: "Added" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Add to Crew" }));
  expect(await screen.findByText("Alex added to your Crew.")).toBeTruthy();
  expect(screen.getByRole("button", { name: "✓ Added" })).toHaveProperty("disabled", true);
});

test("groups have to be selected before sending and success returns to the underlying page", async () => {
  const close = vi.fn();
  mocks.share.mockResolvedValue({ ok: true, message: "Shared with your selected Crew members." });
  render(<PostEntryCrewToast request={request} onClose={close} />);
  fireEvent.click(screen.getByRole("button", { name: "Share with group(s)" }));
  await screen.findByRole("checkbox", { name: "Share with Mom" });
  expect(screen.getByRole("button", { name: "Send to my groups" })).toHaveProperty("disabled", true);
  expect(screen.queryByLabelText(/Everyone in my Crew/)).toBeNull();
  fireEvent.click(screen.getByRole("checkbox", { name: "Share with Mom" }));
  expect(mocks.share).not.toHaveBeenCalled();
  vi.useFakeTimers();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Send to Mom" })); });
  expect(mocks.share).toHaveBeenCalledWith(request.requestId, groupId);
  expect(screen.getByRole("heading", { name: "Shared with Mom" })).toBeTruthy();
  expect(screen.getByRole("status").textContent).toContain("Your share is saved");
  expect(close).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(2500));
  expect(close).toHaveBeenCalledOnce();
});

test("manual group shares keep their group identity in the recipient link", async () => {
  mocks.prize.mockResolvedValue({ ok: true, message: "Saved for email delivery." });
  render(<PostEntryCrewToast product={{ slug: request.slug, title: request.title }} onClose={vi.fn()} />);
  await audiences();
  await groups();
  fireEvent.click(screen.getByRole("checkbox", { name: "Share with Mom" }));
  fireEvent.click(screen.getByRole("button", { name: "Send to Mom" }));
  await waitFor(() => expect(mocks.prize).toHaveBeenCalledWith(request.slug, [memberId], groupId));
});

test("the Crew send uses all Crew members without selecting a group", async () => {
  mocks.share.mockResolvedValue({ ok: true, message: "Shared." }); open(); await audiences();
  const crewSend = screen.getByRole("button", { name: "Send to my Crew" });
  expect(screen.queryByRole("checkbox", { name: "Share with Mom" })).toBeNull();
  fireEvent.click(crewSend);
  await waitFor(() => expect(mocks.share).toHaveBeenCalledWith(request.requestId, null));
});

test("home opens group sharing directly without selecting everyone", async () => {
  open(); fireEvent.click(screen.getByRole("button", { name: "Share with group(s)" }));
  await screen.findByRole("checkbox", { name: "Share with Mom" });
  expect(screen.queryByRole("button", { name: "Send to my Crew" })).toBeNull();
  expect(screen.getByRole("button", { name: "Send to my groups" })).toHaveProperty("disabled", true);
  expect(mocks.share).not.toHaveBeenCalled();
});

test("saving a chosen phone contact requires a group and preserves its existing people and contacts", async () => {
  const existing = { id: request.requestId, name: "Existing", phone: "", email: "existing@example.test" };
  mocks.options.mockResolvedValue({ ...options, groups: [{ ...options.groups[0], contacts: [existing] }] });
  mocks.save.mockResolvedValueOnce({ ok: false, message: "Please try again." }).mockResolvedValue({ ok: true, message: "Saved." });
  const select = vi.fn().mockResolvedValue([{ name: ["Chosen friend"], tel: ["+12025550123"] }]);
  Object.defineProperty(navigator, "contacts", { configurable: true, value: { select } });
  open(); fireEvent.click(screen.getByRole("button", { name: "Text" }));
  fireEvent.click(screen.getByRole("button", { name: "Add people from your phone" }));
  fireEvent.click(screen.getByRole("button", { name: "Choose from phone contacts" }));
  fireEvent.click(await screen.findByRole("button", { name: "Save Chosen friend to a group" }));
  await screen.findByRole("radio", { name: "Mom" });
  expect(screen.getByRole("link", { name: /See your groups/ }).getAttribute("href")).toBe("/account/crew?tab=groups#crew-groups");
  expect(mocks.save).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Save contact to group" })).toHaveProperty("disabled", true);
  fireEvent.click(screen.getByRole("radio", { name: "Mom" }));
  fireEvent.click(screen.getByRole("button", { name: "Save contact to group" }));
  expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Please try again.");
  expect(screen.queryByText(/is now saved in Mom/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Save contact to group" }));
  expect(await screen.findByText("Chosen friend is now saved in Mom. No message was sent.")).toBeTruthy();
  expect(mocks.save).toHaveBeenLastCalledWith({ group: { id: groupId, name: "Mom", memberIds: [memberId], contacts: [existing, { id: expect.any(String), name: "Chosen friend", phone: "+12025550123", email: "" }] }, remove: false, expected: expect.objectContaining({ id: groupId, contacts: [existing] }) });
  expect(mocks.phone).not.toHaveBeenCalled(); expect(mocks.share).not.toHaveBeenCalled(); expect(mocks.prize).not.toHaveBeenCalled();
});

test("server failure remains retryable without claiming success", async () => {
  mocks.share.mockRejectedValue(new Error("offline")); open(); await audiences();
  fireEvent.click(screen.getByRole("button", { name: "Send to my Crew" })); expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Done" })).toBeNull(); expect(screen.getByRole("button", { name: "Send to my Crew" }).hasAttribute("disabled")).toBe(false);
});

test("typing a name shows suggestions without Search and keeps the result after adding", async () => {
  const newId = "44444444-4444-4444-8444-444444444444";
  mocks.search.mockResolvedValue({ ok: true, message: "", people: [{ memberId: newId, name: "Test Customer 4", avatarUrl: null }] });
  mocks.invite.mockResolvedValue({ ok: true, message: "Added." });
  mocks.options.mockResolvedValueOnce(options).mockResolvedValue({ ...options, memberCount: 2, members: [...options.members, { id: newId, name: "Test Customer 4" }] });
  open(); fireEvent.click(screen.getByRole("button", { name: "Find & add someone" }));
  await screen.findByText("Member");
  fireEvent.change(screen.getByLabelText("Name, email address, or phone number"), { target: { value: "Test" } });
  fireEvent.click(await screen.findByRole("button", { name: "Add to Crew" }));
  expect(await screen.findByText("Test Customer 4 added to your Crew.")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Save this contact" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.getByLabelText("Name, email address, or phone number")).toHaveProperty("value", "");
  expect(screen.getByRole("button", { name: "✓ Added" })).toHaveProperty("disabled", true);
  expect(screen.getAllByTitle("Sample portrait").length).toBeGreaterThan(0);
  expect(mocks.invite).toHaveBeenCalledWith(newId);
});

test("adding an existing Crew member to a group saves its members and preserves contacts", async () => {
  const contacts = [{ id: request.requestId, name: "Saved", phone: "", email: "saved@example.test" }];
  mocks.options.mockResolvedValue({ ...options, groups: [{ ...options.groups[0], memberCount: 0, memberIds: [], contacts }] });
  mocks.save.mockResolvedValue({ ok: true, message: "Saved." });
  open(); await audiences(); await groups();
  fireEvent.click(screen.getByRole("button", { name: "Add People to Mom" }));
  fireEvent.click(screen.getByRole("button", { name: "Add to group" }));
  expect(await screen.findByText("Member added to your Crew and Mom.")).toBeTruthy();
  expect(mocks.invite).not.toHaveBeenCalled();
  expect(mocks.save).toHaveBeenCalledWith({ group: { id: groupId, name: "Mom", memberIds: [memberId], contacts }, remove: false, expected: expect.objectContaining({ id: groupId, memberIds: [], contacts }) });
  fireEvent.click(screen.getByRole("button", { name: "Done · back to sharing" }));
  expect(screen.getByRole("button", { name: "Send to Mom" })).toHaveProperty("disabled", false);
});

test("group finder puts Crew members outside the group first, including people from other groups", async () => {
  const otherId = "44444444-4444-4444-8444-444444444444";
  mocks.options.mockResolvedValue({ ...options, memberCount: 2, members: [...options.members, { id: otherId, name: "Other group member" }], groups: [...options.groups, { id: "55555555-5555-4555-8555-555555555555", name: "Friends", memberCount: 1, memberIds: [otherId] }] });
  open(); await audiences(); await groups();
  fireEvent.click(screen.getByRole("button", { name: "Add People to Mom" }));
  const results = screen.getByRole("region", { name: "People you can add" });
  expect([...results.querySelectorAll("strong")].map(value => value.textContent)).toEqual(["Other group member", "Member"]);
  expect(results.firstElementChild?.textContent).toContain("In your Crew");
  expect(results.lastElementChild?.textContent).toContain("In this group");
  expect(screen.getByRole("button", { name: "Edit Other group member" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Edit Member" })).toBeTruthy();
  expect(mocks.invite).not.toHaveBeenCalled(); expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.share).not.toHaveBeenCalled();
});

test("name suggestions put unadded people first and keep connected people editable", async () => {
  const newId = "44444444-4444-4444-8444-444444444444";
  mocks.search.mockResolvedValue({ ok: true, message: "", people: [{ memberId, name: "Public profile name", avatarUrl: null }, { memberId: newId, name: "New member", avatarUrl: null }] });
  open(); fireEvent.click(screen.getByRole("button", { name: "Find & add someone" }));
  await screen.findByText("Member");
  fireEvent.change(screen.getByLabelText("Name, email address, or phone number"), { target: { value: "member" } });
  await screen.findByText("New member");
  const results = screen.getByRole("region", { name: "People you can add" });
  expect([...results.querySelectorAll("strong")].map(value => value.textContent)).toEqual(["New member", "Member"]);
  expect(screen.getByRole("button", { name: "Edit Member" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Edit New member" })).toBeNull();
  expect(mocks.invite).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Done · back to sharing" }));
  fireEvent.click(screen.getByRole("button", { name: "Add People to your crew" }));
  expect(screen.getByRole("region", { name: "People you can add" }).querySelector("strong")?.textContent).toBe("Member");
  expect(screen.queryByText("New member", { exact: true })).toBeNull();
});

test("editing in a group finder returns there without changing its audience or membership", async () => {
  mocks.contact.mockResolvedValue({ ok: true, message: "Saved." });
  open(); await audiences(); await groups();
  fireEvent.click(screen.getByRole("button", { name: "Add People to Mom" }));
  fireEvent.click(screen.getByRole("button", { name: "Done · back to sharing" }));
  const audience = screen.getByRole("checkbox", { name: "Share with Mom" });
  expect(audience).toHaveProperty("checked", false);
  fireEvent.click(audience);
  fireEvent.click(screen.getByRole("button", { name: "Add People to Mom" }));
  fireEvent.click(screen.getByRole("button", { name: "Edit Member" }));
  fireEvent.change(screen.getByLabelText("Name for your Crew"), { target: { value: "Family friend" } });
  fireEvent.change(screen.getByLabelText(/Phone number/), { target: { value: "1111111111" } });
  fireEvent.change(screen.getByLabelText(/Email address/), { target: { value: "friend@example.test" } });
  fireEvent.click(screen.getByRole("button", { name: "Save contact" }));
  expect(await screen.findByRole("heading", { name: "Add people to Mom" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Edit Family friend" })).toBeTruthy();
  expect(mocks.contact).toHaveBeenCalledWith(memberId, { name: "Family friend", phone: "1111111111", email: "friend@example.test" });
  expect(screen.getByRole("button", { name: "✓ Added" })).toHaveProperty("disabled", true);
  fireEvent.click(screen.getByRole("button", { name: "Done · back to sharing" }));
  expect(screen.getByRole("checkbox", { name: "Share with Mom" })).toHaveProperty("checked", true);
  expect(screen.getByRole("button", { name: "Send to Mom" })).toHaveProperty("disabled", false);
  expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.invite).not.toHaveBeenCalled(); expect(mocks.share).not.toHaveBeenCalled();
});

test("Crew list has a direct send action and saves edited contact details with retry", async () => {
  mocks.contact.mockResolvedValueOnce({ ok: false, message: "Please try again." }).mockResolvedValue({ ok: true, message: "Saved." });
  open(); await audiences(); fireEvent.click(screen.getByRole("button", { name: "See & Edit your Crew" }));
  expect(screen.getByRole("button", { name: "Send to my Crew" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Back to sharing" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Edit Member" }));
  fireEvent.change(screen.getByLabelText("Name for your Crew"), { target: { value: "Mom" } });
  fireEvent.change(screen.getByLabelText(/Phone number/), { target: { value: "1111111111" } });
  fireEvent.change(screen.getByLabelText(/Email address/), { target: { value: "mom@example.test" } });
  fireEvent.click(screen.getByRole("button", { name: "Save contact" }));
  expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Please try again.");
  fireEvent.click(screen.getByRole("button", { name: "Save contact" }));
  expect(await screen.findByText("Mom saved to your Crew.")).toBeTruthy();
  expect(mocks.contact).toHaveBeenLastCalledWith(memberId, { name: "Mom", phone: "1111111111", email: "mom@example.test" });
  fireEvent.click(screen.getByRole("button", { name: "Edit Mom" }));
  expect(screen.getByLabelText(/Phone number/)).toHaveProperty("value", "1111111111");
  expect(screen.getByLabelText(/Email address/)).toHaveProperty("value", "mom@example.test");
  expect(mocks.invite).not.toHaveBeenCalled(); expect(mocks.share).not.toHaveBeenCalled();
});

test("contact deletion requires confirmation and removes the exact Crew member", async () => {
  mocks.remove.mockResolvedValue({ ok: true, message: "Removed." });
  open(); await audiences(); fireEvent.click(screen.getByRole("button", { name: "See & Edit your Crew" }));
  fireEvent.click(screen.getByRole("button", { name: "Delete Member" }));
  expect(mocks.remove).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Yes, delete contact" }));
  expect(await screen.findByText("Member removed from your Crew.")).toBeTruthy();
  expect(mocks.remove).toHaveBeenCalledWith(memberId);
  expect(screen.queryByRole("button", { name: "Edit Member" })).toBeNull();
  expect(screen.getByRole("button", { name: "Send to my Crew" })).toHaveProperty("disabled", true);
});

test("group deletion can be cancelled and deletes only the saved group after confirmation", async () => {
  mocks.save.mockResolvedValue({ ok: true, message: "Removed." });
  open(); await audiences(); await groups(); fireEvent.click(screen.getByRole("button", { name: "Edit Mom" }));
  fireEvent.click(screen.getByRole("button", { name: "Delete this group" }));
  expect(mocks.save).not.toHaveBeenCalled();
  expect(screen.getByRole("timer").getAttribute("aria-label")).toContain("30 seconds");
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  expect(screen.queryByRole("button", { name: "Confirm removal" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Delete this group" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm removal" }));
  expect(await screen.findByText("Mom deleted. The people are still in your Crew.")).toBeTruthy();
  expect(mocks.save).toHaveBeenCalledWith({ group: options.groups[0], remove: true, expected: options.groups[0] });
  expect(mocks.remove).not.toHaveBeenCalled();
});


test("keyboard Go uses the same SMS composer as the adjacent Send Text link", () => {
  open(); fireEvent.click(screen.getByRole("button", { name: "Text" }));
  const input = screen.getByLabelText(/Phone number/);
  fireEvent.change(input, { target: { value: "2025550123" } });
  expect(input.getAttribute("enterkeyhint")).toBe("go");
  const link = screen.getByRole("link", { name: "Send text" });
  const click = vi.spyOn(link as HTMLAnchorElement, "click").mockImplementation(() => {});
  fireEvent.submit(input.closest("form")!);
  expect(click).toHaveBeenCalledOnce();
  expect(link.getAttribute("href")).toContain("sms:2025550123?");
  expect(mocks.phone).not.toHaveBeenCalled();
  expect(link.parentElement).toBe(input.parentElement);
  expect(screen.getByRole("button", { name: "Add to Crew" }).parentElement).toBe(input.parentElement);
});

test.each(["1", "12345", "123456", "1234567", "12345678", "123456789", "words2025550123"])("incomplete number %s keeps Send Text keyboard-accessible and explains how to correct it", phone => {
  open(); fireEvent.click(screen.getByRole("button", { name: "Text" }));
  const input = screen.getByLabelText(/Phone number/);
  fireEvent.change(input, { target: { value: phone } });
  const send = screen.getByRole("link", { name: "Send text" });
  expect(send.tabIndex).toBe(0);
  expect(send.getAttribute("href")).toBeNull();
  expect(screen.getByRole("button", { name: "Add to Crew" })).toHaveProperty("disabled", true);
  fireEvent.keyDown(send, { key: "Enter" });
  expect(screen.getByRole("alert").textContent).toBe("Please enter a complete phone number, or leave this blank.");
  expect(input.getAttribute("aria-invalid")).toBe("true");
  expect(input.getAttribute("aria-describedby")).toBe(screen.getByRole("alert").id);
  fireEvent.change(input, { target: { value: "2025550123" } });
  expect(screen.queryByRole("alert")).toBeNull();
  expect(send.getAttribute("href")).toContain("sms:2025550123?");
  expect(screen.getByRole("button", { name: "Add to Crew" })).toHaveProperty("disabled", false);
  fireEvent.change(input, { target: { value: "" } });
  expect(send.getAttribute("href")).toContain("sms:?");
});

test("closing sharing restores its original scroll rather than the browser's focus jump", () => {
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  vi.spyOn(window, "scrollY", "get").mockReturnValue(168);
  const { unmount } = render(<PostEntryCrewToast request={request} onClose={vi.fn()} />);
  unmount();
  expect(scroll).toHaveBeenLastCalledWith({ top:168, left:0, behavior:"instant" });
});


test("sharing from Entry Details returns to its heading even when Share was lower down", () => {
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  vi.spyOn(window, "scrollY", "get").mockReturnValue(180);
  const header = document.createElement("header"); header.className="sticky";
  header.getBoundingClientRect = () => new DOMRect(0,0,390,91);
  const intro = document.createElement("div"); intro.id="entry-details-intro";
  intro.getBoundingClientRect = () => new DOMRect(0,-30,390,100);
  document.body.append(header, intro);
  const { unmount } = render(<PostEntryCrewToast request={request} onClose={vi.fn()} />);
  unmount();
  expect(scroll).toHaveBeenLastCalledWith({ top:47, left:0, behavior:"instant" });
  header.remove(); intro.remove();
});
