import { cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import Link from "next/link";
import { afterEach, expect, test, vi } from "vitest";
import { DemoAccountLinks } from "@/components/auth/DemoAccountLinks";
import { FreeEntryLink } from "@/components/product/ProductEntrySelection";
import { authNavigationHref } from "@/lib/auth/entry-return";
import { popularRewardsReturnHref } from "@/lib/catalog/popular-rewards";
import { footerLinkGroups } from "@/lib/navigation";
import { FooterHelpLink } from "./FooterHelpLink";
import { PersonalDemoSession } from "./PersonalDemoSession";

afterEach(cleanup);

test("offline information links keep the shared demo open until connectivity returns", () => {
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const reachedLink = vi.fn();
  const labels = ["About Us", "Support", "Contact Us", "FAQ", "Legal Center", "Terms of Service", "Privacy Policy", "Responsible Play"];
  const links = footerLinkGroups.flatMap(group => group.links).filter(link => labels.includes(link.label));
  const routes = [...labels, "Help Center", "free-entry page", "Prefer to enter without a purchase?", "Suggest a product", "Forgot your password?"];
  try {
    render(<PersonalDemoSession active>
      <div data-shared-demo onClick={event => { reachedLink(); event.preventDefault(); }}>
        <FooterHelpLink className="" />
        {links.map(link => <Link key={link.label} href={link.href}>{link.label}</Link>)}
        <Link href="/free-entry">free-entry page</Link>
        <FreeEntryLink slug="coffee-maker" className="">Prefer to enter without a purchase?</FreeEntryLink>
        <Link href="/contact/product-request?origin=faq#requested-item">Suggest a product</Link>
        <Link href={authNavigationHref("/forgot-password", "/browse?q=Sony#search-results")}>Forgot your password?</Link>
      </div>
    </PersonalDemoSession>);

    for (const label of routes) fireEvent.click(screen.getByRole("link", { name: label }));
    expect(reachedLink).not.toHaveBeenCalled();

    online.mockReturnValue(true);
    for (const label of routes) fireEvent.click(screen.getByRole("link", { name: label }));
    expect(reachedLink).toHaveBeenCalledTimes(routes.length);
  } finally {
    online.mockRestore();
  }
});

test("offline navigation keeps the shared demo open and preserves local controls", () => {
  const original = location.href;
  const originalState = history.state;
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const observed = vi.fn();
  try {
    history.replaceState(null, "", "/browse?q=Coffee");
    const page = (sharing: boolean, active = true) => <PersonalDemoSession active={active}>
      <div data-shared-demo={sharing || undefined} onClick={event => {
        observed(event.defaultPrevented);
        event.preventDefault();
      }}>
        <Link href="/items/coffee-maker"><span>Open prize</span></Link>
        <Link href="/browse?sort=ending-soon#search-results">Ending Soon</Link>
        <Link href="/">Home</Link>
        <Link href="/" aria-label="ZeroLoss home"><span>ZeroLoss home</span></Link>
        <Link href="/account/wallet?view=history#balance">Wallet</Link>
        <Link href="/account/entries">My Activity</Link>
        <DemoAccountLinks onNavigate={() => {}} />
        <Link href="/browse?q=Coffee#search-results">On this page</Link>
        <Link href="/account/wallet?view=history#transactions">View transactions</Link>
        <Link href="/#ending-soon">In-page home section</Link>
        <Link href="/items/coffee-maker" target="_blank">New tab</Link>
        <Link href="/items/coffee-maker" download>Download</Link>
        <a href="https://example.com/browse">External</a>
        <Link href="/how-it-works">How It Works</Link>
      </div>
    </PersonalDemoSession>;
    const mounted = render(page(true));

    const click = (name: string, options?: MouseEventInit) => {
      const target = screen.getByText(name);
      const event = createEvent.click(target, options);
      fireEvent(target, event);
      return event;
    };
    const routes = ["Open prize", "Ending Soon", "Home", "ZeroLoss home", "Wallet", "My Activity", "Sign in", "Sign up"];
    for (const label of routes) expect(click(label).defaultPrevented).toBe(true);
    expect(observed).not.toHaveBeenCalled();
    for (const label of ["On this page", "New tab", "Download", "External", "How It Works"]) click(label);
    click("Open prize", { ctrlKey: true });
    history.replaceState(null, "", "/account/wallet?view=history#balance");
    click("View transactions");
    history.replaceState(null, "", "/");
    click("In-page home section");
    online.mockReturnValue(true);
    for (const label of routes) click(label);
    online.mockReturnValue(false);
    mounted.rerender(page(false, false));
    click("Open prize");
    expect(observed).toHaveBeenCalledTimes(17);
    expect(observed.mock.calls.every(([prevented]) => !prevented)).toBe(true);
  } finally {
    online.mockRestore();
    history.replaceState(originalState, "", original);
  }
});

test("offline shopping and account links keep a standalone demo open without affecting regular visitors", () => {
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const reachedLink = vi.fn();
  const routes = ["Sign in", "Sign up", "Ending Soon", "Wallet", "Request a product", "Amazon", "Back to Popular Rewards", "Reset your password",
    "Browse the marketplace", "Back to Ending Soon", "Back to Dollar Choices", "Back to Upgrades"];
  const page = (active: boolean) => <PersonalDemoSession active={active}>
    <div onClick={event => { reachedLink(); event.preventDefault(); }}>
      <DemoAccountLinks onNavigate={() => {}} />
      <Link href="/browse?sort=ending-soon">Ending Soon</Link>
      <Link href="/account/wallet">Wallet</Link>
      <Link href="/contact/product-request?product=Sony#product-request">Request a product</Link>
      <Link href="/rewards/amazon">Amazon</Link>
      <Link href={popularRewardsReturnHref("amazon")}>Back to Popular Rewards</Link>
      <Link href="/?marketplace-prize=coffee-maker#marketplace-mosaic-title">Browse the marketplace</Link>
      <Link href="/?ending-prize=coffee-maker#ending-soon">Back to Ending Soon</Link>
      <Link href="/?choice-prize=coffee-maker#dollar-choice-title">Back to Dollar Choices</Link>
      <Link href="/?upgrade-prize=coffee-maker#dollar-choice-light-title">Back to Upgrades</Link>
      <Link href={authNavigationHref("/forgot-password", "/contact#message")}>Reset your password</Link>
    </div>
  </PersonalDemoSession>;
  const clickLinks = () => routes.forEach(name => fireEvent.click(screen.getByRole("link", { name })));
  try {
    const rendered = render(page(true));
    clickLinks();
    expect(reachedLink).not.toHaveBeenCalled();

    online.mockReturnValue(true);
    clickLinks();
    expect(reachedLink).toHaveBeenCalledTimes(routes.length);

    online.mockReturnValue(false);
    rendered.rerender(page(false));
    clickLinks();
    expect(reachedLink).toHaveBeenCalledTimes(routes.length * 2);
  } finally {
    online.mockRestore();
  }
});
