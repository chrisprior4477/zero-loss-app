import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { readViewMessage } from "@/lib/personal-demo/shared-view";
import { DollarWall } from "./DollarWall";

afterEach(cleanup);

it("distinguishes looking at a tile from choosing it and restores both steps on another screen", () => {
  const host = render(<DollarWall />);
  const detail = () => document.querySelector<HTMLElement>("section[data-demo-page-detail]")!.dataset.demoPageDetail!;
  const tile = () => screen.getByRole("button", { name: /^Game Console,/ });
  const initial = detail();
  fireEvent.pointerEnter(tile(), { pointerType: "mouse" });
  expect(detail()).toBe(initial);
  fireEvent.pointerLeave(tile());
  fireEvent.click(tile());
  const revealed = detail();
  expect(revealed).toBe(initial + ":01");
  const packet = { url: "/", surface: "page", code: "0042", source: "00000000-0000-4000-8000-000000000001", mark: "", x: 0, y: 0 };
  expect(readViewMessage(JSON.stringify({ ...packet, detail: revealed }))?.detail).toBe(revealed);
  fireEvent.click(tile());
  const selected = detail();
  expect(selected).toMatch(/:01:0$/);
  host.unmount();

  render(<DollarWall />);
  const element = tile();
  const scroll = vi.fn();
  element.scrollIntoView = scroll;
  const bounds = new DOMRect(0, 2700, 60, 55);
  vi.spyOn(element, "getClientRects").mockReturnValue([bounds] as unknown as DOMRectList);
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue(bounds);
  const follow = (value: string) => fireEvent(window, new CustomEvent("zl-demo-follow-page-detail", { detail: value }));
  follow(revealed);
  expect(detail()).toBe(revealed);
  expect(tile().firstElementChild?.className).toContain("rotateY(180deg)");
  expect(screen.queryAllByRole("button", { name: "Remove Game Console" })).toHaveLength(0);
  expect(scroll).toHaveBeenCalled();
  follow(selected);
  expect(detail()).toBe(selected);
  expect(tile().getAttribute("aria-label")).toContain("selected");
});
