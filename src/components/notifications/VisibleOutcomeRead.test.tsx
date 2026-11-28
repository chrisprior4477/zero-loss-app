import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { VisibleOutcomeRead } from "./VisibleOutcomeRead";

const markRead = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("./NotificationProvider", () => ({
  useNotifications: () => ({ unread: [{ id: "reward-a" }, { id: "reward-b" }], markRead }),
}));
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); markRead.mockClear(); });

test("only the visible exact reward is acknowledged, after the covering dialog closes", () => {
  let intersect = () => {};
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback: () => void) { intersect = callback; }
    observe() {}
    disconnect() {}
  });
  const { getByRole } = render(<><h1 id="prize">Your reward</h1><button>Close overlay</button><VisibleOutcomeRead id="reward-b" heading="prize" /></>);
  const heading = getByRole("heading");
  vi.spyOn(heading, "getBoundingClientRect").mockReturnValue(new DOMRect(15, 120, 200, 40));
  const hit = vi.fn().mockReturnValue(getByRole("button"));
  Object.defineProperty(document, "elementFromPoint", { configurable: true, value: hit });
  try {
    intersect();
    expect(markRead).not.toHaveBeenCalled();
    hit.mockReturnValue(heading);
    document.dispatchEvent(new Event("close"));
    expect(markRead).toHaveBeenCalledExactlyOnceWith(["reward-b"]);
  } finally { Reflect.deleteProperty(document, "elementFromPoint"); }
});
