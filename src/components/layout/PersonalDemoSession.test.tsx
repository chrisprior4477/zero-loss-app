import { cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import Link from "next/link";
import { afterEach, expect, test, vi } from "vitest";
import { PersonalDemoSession } from "./PersonalDemoSession";

afterEach(cleanup);

test("offline storefront clicks keep an active room open and work again online", () => {
  const original = location.href;
  const originalState = history.state;
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const observed = vi.fn();
  try {
    history.replaceState(null, "", "/browse?q=Coffee");
    render(<PersonalDemoSession active>
      <div data-shared-demo onClick={event => {
        observed(event.defaultPrevented);
        event.preventDefault();
      }}>
        <Link href="/items/coffee-maker"><span>Open prize</span></Link>
        <Link href="/browse?sort=ending-soon#search-results">Ending Soon</Link>
        <Link href="/browse?q=Coffee#search-results">On this page</Link>
        <Link href="/items/coffee-maker" target="_blank">New tab</Link>
        <Link href="/items/coffee-maker" download>Download</Link>
        <a href="https://example.com/browse">External</a>
        <Link href="/how-it-works">How It Works</Link>
      </div>
    </PersonalDemoSession>);

    const click = (name: string, options?: MouseEventInit) => {
      const target = screen.getByText(name);
      const event = createEvent.click(target, options);
      fireEvent(target, event);
      return event;
    };
    for (const label of ["Open prize", "Ending Soon"]) expect(click(label).defaultPrevented).toBe(true);
    expect(observed).not.toHaveBeenCalled();
    for (const label of ["On this page", "New tab", "Download", "External", "How It Works"]) click(label);
    click("Open prize", { ctrlKey: true });
    online.mockReturnValue(true);
    click("Open prize");
    expect(observed).toHaveBeenCalledTimes(7);
    expect(observed.mock.calls.every(([prevented]) => !prevented)).toBe(true);
  } finally {
    online.mockRestore();
    history.replaceState(originalState, "", original);
  }
});
