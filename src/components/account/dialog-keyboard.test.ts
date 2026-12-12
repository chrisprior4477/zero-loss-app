import { afterEach, expect, test, vi } from "vitest";
import { restoreDialogTrigger } from "./dialog-keyboard";

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  document.body.replaceChildren();
});

test("delayed focus checks leave a closed page alone", () => {
  vi.useFakeTimers();
  const trigger = document.body.appendChild(document.createElement("button"));
  restoreDialogTrigger(trigger);
  expect(document.activeElement).toBe(trigger);
  trigger.remove();
  const readFocus = vi.spyOn(document, "activeElement", "get");
  vi.advanceTimersByTime(150);
  expect(readFocus).not.toHaveBeenCalled();
});

test("recover lost focus without taking it back from another control", () => {
  vi.useFakeTimers();
  const trigger = document.body.appendChild(document.createElement("button"));
  const other = document.body.appendChild(document.createElement("button"));
  restoreDialogTrigger(trigger);
  trigger.blur();
  vi.advanceTimersByTime(25);
  expect(document.activeElement).toBe(trigger);
  other.focus();
  vi.advanceTimersByTime(125);
  expect(document.activeElement).toBe(other);
});
