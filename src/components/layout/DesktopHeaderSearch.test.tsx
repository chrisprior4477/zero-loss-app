import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { DesktopHeaderSearch, DesktopHeaderSearchFallback, SharedHeaderSearchDraft } from "./DesktopHeaderSearch";
import { PersonalDemoSession } from "./PersonalDemoSession";
import { searchExamples } from "@/lib/navigation/search-examples";

const navigation = vi.hoisted(() => ({ path: "/browse", query: "q=coffee", push: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => navigation.path, useSearchParams: () => new URLSearchParams(navigation.query), useRouter: () => ({ push: navigation.push }) }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

test.each(["shared", "standalone"])("header search keeps the draft and allows a new submit when a %s demo reconnects", mode => {
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const navigate = vi.fn();
  const onSubmitted = vi.fn();
  try {
    render(<PersonalDemoSession active={mode === "standalone"}>
      {mode === "shared" && <div data-shared-demo />}
      <DesktopHeaderSearchFallback navigate={navigate} onSubmitted={onSubmitted} />
    </PersonalDemoSession>);
    const search = screen.getByRole("search");
    const field = screen.getByRole("searchbox");
    field.focus();
    fireEvent.change(field, { target: { value: "Coffee" } });
    fireEvent.submit(search);
    expect(navigate).not.toHaveBeenCalled();
    expect(field).toHaveProperty("value", "Coffee");
    if (mode === "shared") {
      expect(document.activeElement).toBe(field);
      expect(onSubmitted).not.toHaveBeenCalled();
      // Clicking a submit button can move focus away before the form event.
      screen.getByRole("button", { name: "Search catalog" }).focus();
      fireEvent.submit(search);
      expect(document.activeElement).toBe(field);
    } else expect(document.activeElement).not.toBe(field);

    online.mockReturnValue(true);
    fireEvent.submit(search);
    expect(navigate).toHaveBeenCalledExactlyOnceWith("/browse?q=Coffee#search-results");
    expect(document.activeElement).not.toBe(field);
  } finally { online.mockRestore(); }
});

test("shared drafts reset for a new committed search or page, but survive unrelated filter changes", () => {
  const header = () => <SharedHeaderSearchDraft><header data-testid="header-shell"><DesktopHeaderSearch inputId="desktop" /><DesktopHeaderSearch inputId="mobile" /></header></SharedHeaderSearchDraft>;
  const view = render(header());
  const shell = screen.getByTestId("header-shell");
  const expectBoth = (value: string) => screen.getAllByRole("searchbox").forEach(input => expect(input).toHaveProperty("value", value));
  expectBoth("coffee");
  fireEvent.change(screen.getAllByRole("searchbox")[0], { target: { value: "unsent draft" } });
  navigation.query = "q=coffee&category=groceries";
  view.rerender(header());
  expectBoth("unsent draft");
  navigation.query = "q=camping";
  view.rerender(header());
  expectBoth("camping");
  navigation.query = "q=coffee";
  view.rerender(header());
  expectBoth("coffee");
  navigation.path = "/items/sony-wh-1000xm5-headphones";
  view.rerender(header());
  expectBoth("");
  expect(screen.getByTestId("header-shell")).toBe(shell);
});

test("a filter change gives the carried draft its own browser history bookmark", () => {
  vi.useFakeTimers();
  const originalUrl = location.href;
  const originalState = history.state;
  navigation.path = "/browse";
  navigation.query = "q=Sony&maxValue=500";
  history.replaceState({}, "", "/browse?" + navigation.query);
  const header = <SharedHeaderSearchDraft><DesktopHeaderSearch /></SharedHeaderSearchDraft>;
  const view = render(header);
  try {
    act(() => vi.advanceTimersByTime(32));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Sony wireless headphones" } });
    navigation.query = "q=Sony";
    history.pushState({}, "", "/browse?" + navigation.query);
    view.rerender(<SharedHeaderSearchDraft><DesktopHeaderSearch /></SharedHeaderSearchDraft>);
    act(() => vi.advanceTimersByTime(32));

    const bookmark = history.state;
    expect(bookmark.zeroLossHeaderSearchDraft).toEqual({ routeKey: "/browse?q=Sony", value: "Sony wireless headphones" });
    view.unmount();
    history.replaceState(bookmark, "", "/browse?q=Sony");
    render(header);
    act(() => vi.advanceTimersByTime(32));
    expect(screen.getByRole("searchbox")).toHaveProperty("value", "Sony wireless headphones");
  } finally {
    history.replaceState(originalState, "", originalUrl);
    vi.useRealTimers();
  }
});

describe("header search submit cue", () => {
  test("names its all-prizes scope and submits the same unrestricted query as the catalog search", () => {
    const navigate = vi.fn();
    render(<DesktopHeaderSearchFallback navigate={navigate} />);
    const input = screen.getByRole("searchbox", { name: "Search all prizes" });
    expect(input.getAttribute("placeholder")).toBe("Search all prizes");
    fireEvent.change(input, { target: { value: "PlayStation" } });
    fireEvent.submit(input.closest("form")!);
    expect(navigate).toHaveBeenCalledWith("/browse?q=PlayStation#search-results");
  });
  test("keeps the microphone available alongside Go when a query is entered", () => {
    render(<DesktopHeaderSearchFallback />);
    expect(screen.getByRole("button", { name: "Start voice search" })).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "paper towels" } });
    expect(screen.getByRole("button", { name: "Go to search results" }).textContent).toBe("Go");
    expect(screen.getByRole("button", { name: "Start voice search" })).toBeTruthy();
  });
});

test.each(searchExamples)("suggestion %s fills search without navigating until Go", example => {
  const navigate = vi.fn();
  render(<DesktopHeaderSearchFallback navigate={navigate} />);
  fireEvent.focus(screen.getByRole("searchbox"));
  expect(screen.getByRole("group", { name: "Try a search" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: example }));
  expect(screen.getByDisplayValue(example)).toBeTruthy();
  expect(navigate).not.toHaveBeenCalled();
  expect(screen.queryByRole("group", { name: "Try a search" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Go to search results" }));
  expect(navigate).toHaveBeenCalledWith(`/browse?q=${encodeURIComponent(example).replaceAll("%20", "+")}#search-results`);
});

test("outside tap and Escape close suggestions, while typing remains available", () => {
  render(<DesktopHeaderSearchFallback />);
  const input = screen.getByRole("searchbox");
  fireEvent.focus(input); fireEvent.pointerDown(document.body);
  expect(screen.queryByRole("group", { name: "Try a search" })).toBeNull();
  fireEvent.click(input); fireEvent.keyDown(input, { key: "Escape" });
  expect(screen.queryByRole("group", { name: "Try a search" })).toBeNull();
  fireEvent.change(input, { target: { value: "other search" } });
  expect(screen.getByDisplayValue("other search")).toBeTruthy();
});

test("Stop fills the search with the delayed transcript and waits for Go", async () => {
  class Speech {
    onresult: ((event: { results: { transcript: string }[][] }) => void) | null = null;
    onerror = null; onend = null;
    start() {}
    stop() { queueMicrotask(() => this.onresult?.({ results: [[{ transcript: "Nintendo Switch" }]] })); }
    abort() {}
  }
  vi.stubGlobal("SpeechRecognition", Speech);
  const navigate = vi.fn();
  render(<DesktopHeaderSearchFallback navigate={navigate} />);
  fireEvent.click(screen.getByRole("button", { name: "Start voice search" }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Stop voice search" })));
  expect(screen.getByRole("searchbox")).toHaveProperty("value", "Nintendo Switch");
  expect(navigate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Go to search results" }));
  expect(navigate).toHaveBeenCalledExactlyOnceWith("/browse?q=Nintendo+Switch#search-results");
});

test("closing search cancels recognition and ignores a delayed result", () => {
  class Speech {
    static instances: Speech[] = [];
    onresult: ((event: { results: { transcript: string }[][] }) => void) | null = null;
    onerror = null; onend = null;
    constructor() { Speech.instances.push(this); }
    start() {} stop() {} abort = vi.fn();
  }
  vi.stubGlobal("SpeechRecognition", Speech);
  const dismiss = vi.fn();
  render(<DesktopHeaderSearchFallback onDismiss={dismiss} />);
  fireEvent.click(screen.getByRole("button", { name: "Start voice search" }));
  const speech = Speech.instances[0];
  const lateResult = speech.onresult!;
  fireEvent.click(screen.getByRole("button", { name: "Close search" }));
  act(() => lateResult({ results: [[{ transcript: "Cancelled" }]] }));
  expect(dismiss).toHaveBeenCalledOnce();
  expect(speech.abort).toHaveBeenCalledOnce();
  expect(screen.getByRole("searchbox")).toHaveProperty("value", "");
});

test.each(["type", "clear", "suggestion"])("%s supersedes the final transcript after Stop", mode => {
  class Speech {
    static last: Speech;
    onresult: ((event: { results: { transcript: string }[][] }) => void) | null = null;
    onerror = null; onend = null;
    constructor() { Speech.last = this; }
    start() {} stop() {} abort = vi.fn();
  }
  vi.stubGlobal("SpeechRecognition", Speech);
  render(<DesktopHeaderSearchFallback />);
  fireEvent.click(screen.getByRole("button", { name: "Start voice search" }));
  const late = Speech.last.onresult!;
  fireEvent.click(screen.getByRole("button", { name: "Stop voice search" }));
  const input = screen.getByRole("searchbox");
  let expected = "Walmart $100";
  if (mode === "suggestion") {
    fireEvent.focus(input);
    expected = searchExamples[0];
    fireEvent.click(screen.getByRole("button", { name: expected }));
  } else {
    fireEvent.change(input, { target: { value: expected } });
    if (mode === "clear") {
      fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
      expected = "";
    }
  }
  act(() => late({ results: [[{ transcript: "Old spoken search" }]] }));
  expect(input).toHaveProperty("value", expected);
  expect(Speech.last.abort).toHaveBeenCalledOnce();
});
