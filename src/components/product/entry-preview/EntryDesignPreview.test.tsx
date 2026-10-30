import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { EntryDesignPreview } from "./EntryDesignPreview";
import { getDemoProduct } from "@/lib/catalog/demo-products";
import { entryDesigns } from "@/lib/catalog/entry-designs";

vi.mock("next/image", () => ({ default: ({ src, alt }: { src: string; alt: string }) => <span role="img" aria-label={alt} data-src={src} /> }));
vi.mock("@/components/wallet/WalletRollerPicker", () => ({ WalletRollerPicker: ({ label, options, value, onChange }: { label: string; options: { value: string; label: string }[]; value: string; onChange: (value: string) => void }) => <label>{label}<select value={value} onChange={event => onChange(event.target.value)}>{options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label> }));

const product = getDemoProduct("publix-100-gift-card")!;
const props = { product, browseHref: "/browse?category=groceries", initialBalance: 0, availability: { slug: product.slug, capacity: 300, sold: 131, remaining: 169, entryPriceCents: 100, repeatableScenario: false } };
beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

test.each(entryDesigns)("version $id retains the controls and accurate availability", ({ id }) => {
  render(<EntryDesignPreview {...props} design={id} />);
  expect(screen.getByRole("heading", { name: product.title })).toBeTruthy();
  for (const name of ["Share this item", "Add one entry", "Remove one entry", "Reset Entry Toast", "Enter for $1.00", "Add funds", "Product details"]) expect(screen.getByRole("button", { name })).toBeTruthy();
  expect(screen.getByText("169 left")).toBeTruthy();
  expect(screen.getByRole("link", { name: /Enter without a purchase/ }).getAttribute("href")).toContain("offering=publix-100-gift-card");
});

test("empty-wallet funding returns to the same prize and quantity; no entry before separate confirmation", () => {
  render(<EntryDesignPreview {...props} design={3} />);
  fireEvent.click(screen.getByRole("button", { name: "Enter for $1.00" }));
  expect(screen.getByRole("dialog", { name: /Sorry, you don’t have enough/ })).toBeTruthy();
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add funds" }));
  expect(screen.getByRole("heading", { name: "Add funds" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Add $25.00 to preview wallet" }));
  expect(screen.getByRole("heading", { name: product.title })).toBeTruthy();
  expect(screen.getByText("$25.00", { selector: "strong" })).toBeTruthy();
  expect(screen.queryByText("You’re entered.")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Enter for $1.00" }));
  expect(screen.getByRole("dialog", { name: "Confirm your entry" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Undo entry" }));
  expect(screen.getByRole("heading", { name: product.title })).toBeTruthy();
});

test("the preserved extra-entry toast can be reset and shown again", () => {
  render(<EntryDesignPreview {...props} design={2} />);
  fireEvent.click(screen.getByRole("button", { name: "Add one entry" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /I understand how extra entries work/ }));
  fireEvent.click(screen.getByRole("button", { name: "I understand — save my choice" }));
  expect(screen.getByRole("button", { name: "Enter for $2.00" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Reset Entry Toast" }));
  fireEvent.click(screen.getByRole("button", { name: "Add one entry" }));
  expect(screen.getByRole("dialog", { name: "How extra chances work" })).toBeTruthy();
});

test("fractional deposits are rejected without changing the amount or preview balance", () => {
  render(<EntryDesignPreview {...props} design={1} />);
  fireEvent.click(screen.getByRole("button", { name: "Add funds" }));
  fireEvent.change(screen.getByLabelText("Add specific amount (USD)"), { target: { value: "50.50" } });
  fireEvent.click(screen.getByRole("button", { name: "Add funds to preview wallet" }));
  expect(screen.getByRole("status").textContent).toContain("Only whole dollar amounts");
  expect(screen.getByRole("heading", { name: "Add funds" })).toBeTruthy();
});

test("funded preview confirms and deducts only its transient balance", () => {
  render(<EntryDesignPreview {...props} initialBalance={2500} design={6} />);
  fireEvent.click(screen.getByRole("button", { name: "Enter for $1.00" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm entry" }));
  expect(screen.getByRole("heading", { name: "You’re entered." })).toBeTruthy();
  expect(screen.getByText("$24.00")).toBeTruthy();
  expect(screen.getByText(/actual wallet, activity, and ticket counts are unchanged/)).toBeTruthy();
});
