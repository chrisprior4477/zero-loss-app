import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ProductGallery } from "./ProductGallery";
import { PersonalDemoSession } from "@/components/layout/PersonalDemoSession";

const favorite = vi.hoisted(() => vi.fn());
vi.mock("@/components/favorites/FavoritesProvider", () => ({ useFavorites: () => ({ slugs: [], isSignedIn: true, busySlugs: [], toggle: favorite }) }));

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event("close")); };
});
afterEach(() => { cleanup(); vi.clearAllMocks(); Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal"); Reflect.deleteProperty(HTMLDialogElement.prototype, "close"); });

const props = { title: "PlayStation", slug: "playstation-5-slim", gallery: [{ src: "/ps5.png", alt: "PlayStation photo" }, { src: "/ps5-back.png", alt: "PlayStation rear photo" }] };

test("a visitor's chosen photo and open product details survive creation of their first demo", async () => {
  history.replaceState({}, "", "/items/playstation-5-slim");
  const show = (active: boolean) => <PersonalDemoSession key={String(active)} active={active}>
    {active ? null : <main data-first-demo-visit />}
    <ProductGallery {...props} compact productInfo={<p>Product information.</p>} />
  </PersonalDemoSession>;
  try {
    const page = render(show(false));
    fireEvent.click(screen.getByRole("button", { name: "Show image 2 of 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Product info for PlayStation" }));
    const steps = history.length;
    history.replaceState({ unrelated: "retained" }, "");
    page.rerender(show(true));
    await screen.findByRole("dialog", { name: "Product info" });
    expect(screen.getByAltText("PlayStation rear photo")).toBeTruthy();
    expect(history.length).toBe(steps);
    expect(history.state.unrelated).toBe("retained");
    fireEvent.click(screen.getByRole("button", { name: "Close product info" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  } finally { history.replaceState({}, "", "/"); }
});

test.each(["picture", "Product info label"])("the %s opens the same product information and restores focus when closed", target => {
  render(<ProductGallery {...props} compact productInfo={<p>All of this prize’s product information.</p>} />);
  const trigger = screen.getByRole("button", { name: "Product info for PlayStation" });
  fireEvent.click(target === "picture" ? screen.getByAltText("PlayStation photo") : within(trigger).getByText("Product info", { exact: true }));
  expect(screen.getByRole("dialog", { name: "Product info" })).toBeTruthy();
  expect(screen.getByText("All of this prize’s product information.")).toBeTruthy();
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Close product info" }));
  expect(screen.queryByRole("dialog", { name: "Product info" })).toBeNull();
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(trigger);
});

test("gallery selection and favoriting remain independent from the product information trigger", () => {
  render(<ProductGallery {...props} compact productInfo={<p>Product information.</p>} />);
  fireEvent.click(screen.getByRole("button", { name: "Show image 2 of 2" }));
  expect(screen.getByAltText("PlayStation rear photo")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Add PlayStation to favorites" }));
  expect(favorite).toHaveBeenCalledWith("playstation-5-slim");
  expect(screen.queryByRole("dialog", { name: "Product info" })).toBeNull();
  fireEvent.click(screen.getByAltText("PlayStation rear photo"));
  expect(screen.getByRole("dialog", { name: "Product info" })).toBeTruthy();
});
