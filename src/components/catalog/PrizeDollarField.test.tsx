import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PrizeDollarField } from "./PrizeDollarField";

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});
afterEach(() => {
  history.replaceState(null, "");
  cleanup();
  vi.restoreAllMocks();
});

test("Done uses the value a companion selected while the phone wheel was open", async () => {
  const onChange = vi.fn();
  const field = (value: string) => <PrizeDollarField name="maxValue" value={value} onChange={onChange} onActivate={() => {}} />;
  const view = render(field("100"));
  fireEvent.click(screen.getByRole("button", { name: /To \(\$\)/ }));
  const dialogStep = history.state;
  view.rerender(field("175"));
  expect(within(screen.getByRole("listbox")).getByRole("option", { selected: true }).textContent).toBe("$175");
  expect(history.state).toEqual(dialogStep);
  const returned = new Promise<void>(resolve => window.addEventListener("popstate", () => resolve(), { once: true }));
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  await act(() => returned);
  expect(onChange).toHaveBeenCalledWith("175");
});

test("Forward restores the starting amount when the shopper scrolled away and back", () => {
  render(<PrizeDollarField name="minValue" value="100" onChange={() => {}} onActivate={() => {}} />);
  const trigger = screen.getByRole("button", { name: /From \(\$\)/ });
  vi.spyOn(trigger, "getClientRects").mockReturnValue([new DOMRect(0, 0, 120, 44)] as unknown as DOMRectList);
  const previous = history.state;
  fireEvent.click(trigger);
  const opened = history.state;
  const wheel = screen.getByRole("listbox");
  const original = wheel.scrollTop;
  fireEvent.scroll(wheel, { target: { scrollTop: original + 5 * 48 } });
  fireEvent.scroll(wheel, { target: { scrollTop: original } });
  history.replaceState(previous, "");
  fireEvent.popState(window, { state: previous });
  expect(screen.queryByRole("listbox")).toBeNull();
  history.replaceState(opened, "");
  fireEvent.popState(window, { state: opened });
  expect(within(screen.getByRole("listbox")).getByRole("option", { selected: true }).textContent).toBe("$100");
});
