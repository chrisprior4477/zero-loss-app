import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ProductGallery } from "./ProductGallery";
import { PersonalDemoSession } from "@/components/layout/PersonalDemoSession";
import { ProductInfoDialog } from "./ProductInfoDialog";
import { ProductEntrySelection, useEntrySelection } from "./ProductEntrySelection";
import { entrySelectionMark } from "@/lib/personal-demo/shared-view";
import Link from "next/link";

const favorite = vi.hoisted(() => vi.fn());
vi.mock("@/components/favorites/FavoritesProvider", () => ({ useFavorites: () => ({ slugs: [], isSignedIn: true, busySlugs: [], toggle: favorite }) }));

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event("close")); };
});
afterEach(() => { cleanup(); vi.clearAllMocks(); Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal"); Reflect.deleteProperty(HTMLDialogElement.prototype, "close"); });

const props = { title: "PlayStation", slug: "playstation-5-slim", gallery: [{ src: "/ps5.png", alt: "PlayStation photo" }, { src: "/ps5-back.png", alt: "PlayStation rear photo" }] };

test("the photo selected on another phone survives a round trip to free-entry instructions", () => {
  const path = "/items/" + props.slug;
  history.replaceState({ retained: true }, "", path);
  const gallery = <PersonalDemoSession active><ProductGallery {...props} /></PersonalDemoSession>;
  try {
    const before = render(gallery);
    fireEvent(window, new CustomEvent("zl-demo-follow-page-detail", { detail: "photo:1" }));
    expect(screen.getByAltText("PlayStation rear photo")).toBeTruthy();
    const productVisit = history.state;
    before.unmount();
    history.replaceState({}, "", "/free-entry");
    history.replaceState(productVisit, "", path);
    render(gallery);
    expect(screen.getByAltText("PlayStation rear photo")).toBeTruthy();
    expect(history.state.retained).toBe(true);
  } finally { history.replaceState({}, "", "/"); }
});

test("Back from rewards restores the photo and quantity a guest saw, even without a personal quantity edit", async () => {
  function Quantity() {
    const [quantity] = useEntrySelection(1);
    return <output data-demo-page-detail={entrySelectionMark(quantity, 100 * quantity)}>{quantity} entries</output>;
  }
  const product = (initialQuantity: number) => <PersonalDemoSession active>
    <ProductEntrySelection slug={props.slug} initialQuantity={initialQuantity} remaining={4}>
      <section id="product-entry-card">
        <ProductGallery {...props} />
        <Quantity />
        <ProductInfoDialog title="What you receive" label="Prize details">
          <Link href="/account/wallet" onClick={event => event.preventDefault()}>Gift Cards &amp; Rewards</Link>
        </ProductInfoDialog>
      </section>
    </ProductEntrySelection>
  </PersonalDemoSession>;
  const page = "/items/" + props.slug + "?from=%2Fbrowse";
  history.replaceState({}, "", page);
  try {
    const before = render(product(3));
    fireEvent.click(screen.getByRole("button", { name: "Show image 2 of 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Prize details" }));
    fireEvent.click(screen.getByRole("link", { name: "Gift Cards & Rewards" }));
    expect(history.state.freeEntryDraft).toBeUndefined();
    const saved = history.state;
    before.unmount();
    history.replaceState(saved, "", page);
    const after = render(product(1));
    await screen.findByRole("dialog", { name: "What you receive" });
    expect(screen.getByText("3 entries")).toBeTruthy();
    expect(screen.getByAltText("PlayStation rear photo")).toBeTruthy();
    after.unmount();
    history.replaceState(saved, "", "/items/other-prize");
    render(product(1));
    expect(screen.getByText("1 entries")).toBeTruthy();
    expect(screen.getByAltText("PlayStation photo")).toBeTruthy();
  } finally { history.replaceState({}, "", "/"); }
});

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
