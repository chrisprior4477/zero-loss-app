import { render, screen, cleanup } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { FooterPolicyLinks } from "./FooterPolicyLinks";
import { PersonalDemoSession } from "./PersonalDemoSession";
import { footerLinkGroups } from "@/lib/navigation";

const route = vi.hoisted(() => ({ path: "/", query: new URLSearchParams() }));
vi.mock("next/navigation", () => ({ usePathname: () => route.path, useSearchParams: () => route.query }));
afterEach(cleanup);

test.each([
  [true, "/signup", "", true],
  [true, "/privacy", "from=signup", true],
  [true, "/terms", "", false],
  [true, "/free-entry", "from=signup&origin=terms", true],
  [true, "/free-entry", "origin=terms", false],
  [true, "/browse", "from=signup", false],
  [false, "/signup", "", false],
] as const)("legal footer follows the reader's context (demo %s, %s?%s)", (demo, path, query, isPrivate) => {
  route.path = path;
  route.query = new URLSearchParams(query);
  const links = footerLinkGroups.find(group => group.title === "Legal")!.links;
  render(<PersonalDemoSession active={demo}><ul><FooterPolicyLinks links={links} className="policy" /></ul></PersonalDemoSession>);
  for (const { label, href } of links) {
    const link = screen.getByRole("link", { name: label });
    expect(link.getAttribute("href")).toBe(href + (isPrivate ? "?from=signup" : ""));
    expect(link.hasAttribute("data-footer-return")).toBe(true);
  }
});
