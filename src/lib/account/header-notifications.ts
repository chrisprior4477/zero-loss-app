import { openEntriesHref } from "./activity";
import type { AccountNotification, DirectAlertKey } from "./notifications";
export type BannerMessage = { label: string; count: number; color: "green" | "orange" | "blue" | "purple" | "teal"; category?: HeaderCategory };
export type HeaderCategory = "wins" | "options" | "entries" | "support" | "shared" | "saved";
export type ResultCategory = "wins" | "options" | "entries" | "support";
export const resultTypes = {
  wins: { headline: "You won!", action: "Claim your prize", destination: "my prize", pref: "direct_wins" },
  options: { headline: "Purchase option ready", action: "Review purchase option", destination: "my purchase option", pref: "direct_options" },
  entries: { headline: "Your open entry", action: "View my entry", destination: "my open entries", pref: "direct_entries" },
  support: { headline: "Support update", action: "View support ticket", destination: "my support ticket", pref: "direct_support" },
} as const satisfies Record<ResultCategory, { headline: string; action: string; destination: string; pref: DirectAlertKey }>;
export function isResultCategory(value: string | null): value is ResultCategory {
  return value !== null && Object.prototype.hasOwnProperty.call(resultTypes, value);
}
export const headerDestinations = {
  wins: "/account/entries?filter=prize#my-activity-filters",
  options: "/account/entries?filter=completion#my-activity-filters",
  entries: openEntriesHref,
} as const;
export const headerCategories: { key: HeaderCategory; label: string; color: BannerMessage["color"] }[] = [
  { key: "wins", label: "You won", color: "green" },
  { key: "options", label: "Purchase options", color: "orange" },
  { key: "entries", label: "See open entries", color: "blue" },
  { key: "shared", label: "Shared with You", color: "blue" },
  { key: "support", label: "Support tickets", color: "purple" },
  { key: "saved", label: "Saved items", color: "teal" },
];
export function headerCategory(n: AccountNotification): HeaderCategory | null {
  if (n.resolved) return null;
  if (n.id.startsWith("support-")) return "support";
  if (n.id.startsWith("shared-") || n.crewRequestId) return "shared";
  // Wallet bookkeeping belongs to transaction history, not the header inbox.
  if (n.tone === "wallet" || n.tone === "account") return null;
  if (n.rewardSource === "purchase") return null;
  if (n.tone === "reward") return "wins";
  if (n.tone === "completion") return "options";
  if (n.tone === "active") return "entries";
  return null;
}
function distinctCount(items: AccountNotification[]) {
  // A reward and its deadline are one reward, not two wins.
  return new Set(items.map(n => n.href)).size;
}
export function headerCategoryIds(items: AccountNotification[], category: HeaderCategory) {
  return items.filter(n => headerCategory(n) === category).map(n => n.id);
}
export function headerCounts(items: AccountNotification[]) {
  return Object.fromEntries(headerCategories.map(({ key }) => [key, distinctCount(items.filter(n => headerCategory(n) === key))])) as Record<HeaderCategory, number>;
}
export function notificationMessages(notifications: AccountNotification[]): BannerMessage[] {
  const counts = headerCounts(notifications);
  const priority = headerCategories.filter(c => c.key !== "entries" && c.key !== "saved" && counts[c.key] > 0);
  if (!priority.length && counts.entries) {
    return [{ label: counts.entries === 1 ? "Open entry" : "Open entries", count: counts.entries, color: "blue", category: "entries" }];
  }
  return priority.map(c => ({ label: c.label === "You won" ? "You won!" : c.label, count: counts[c.key], color: c.color, category: c.key }));
}
export type HeaderEntryGroup = { slug: string; title: string; image?: string; count: number; href: string; targetId?: string };
function productKey(n: AccountNotification) {
  // The same gift card can have multiple offerings (for example Ending Soon).
  // Combine their display totals without merging the underlying ticket records.
  return n.itemTitle ? `${n.visualLabel ?? ""}:${n.itemTitle}`.toLowerCase() : n.itemSlug ?? n.id;
}
export function headerGroupIds(items: AccountNotification[], category: HeaderCategory, group: string) {
  return items.filter(item => headerCategory(item) === category && productKey(item) === group).map(item => item.id);
}
export function groupedActivityUpdates(all: AccountNotification[], unread: AccountNotification[], category: "wins" | "options" | "entries"): HeaderEntryGroup[] {
  const targets = new Map<string, AccountNotification>();
  for (const notice of unread) {
    if (headerCategory(notice) === category && !targets.has(productKey(notice))) targets.set(productKey(notice), notice);
  }
  const groups = new Map<string, HeaderEntryGroup>();
  const seen = new Set<string>();
  for (const n of all) {
    if (headerCategory(n) !== category || seen.has(n.href)) continue;
    seen.add(n.href);
    const slug = productKey(n);
    const target = targets.get(slug);
    if (!target) continue;
    const group = groups.get(slug);
    if (group) group.count++;
    else groups.set(slug, { slug, title: n.itemTitle ?? n.title.replace(/ is still open$/, ""), image: n.image, count: 1,
      targetId: target.id,
      href: target.entryId ? headerDestinations[category].replace("#", `&viewed=${encodeURIComponent(target.entryId)}#`) : headerDestinations[category].replace("#", "&grouped=1#") });
  }
  return [...groups.values()];
}
export function groupedOpenEntries(all: AccountNotification[], unread: AccountNotification[]) {
  return groupedActivityUpdates(all, unread, "entries");
}
export function notificationDestination(href: string, category?: HeaderCategory): string {
  if (!href.startsWith("/") || href.startsWith("//")) return "/account/notifications";
  const url = new URL(href, "https://local.invalid");
  url.searchParams.set("fromUpdates", "1");
  if (category && isResultCategory(category)) url.searchParams.set("updateCategory", category);
  return `${url.pathname}${url.search}${url.hash}`;
}

export function isTicketAlertCategory(category: unknown): category is "wins" | "entries" | "options" {
  return category === "entries" || category === "options" || category === "wins";
}

export function ticketAlertDestination(href: string, fromUpdates: unknown, category: unknown): string {
  if (fromUpdates !== "1") return href;
  return notificationDestination(href, isTicketAlertCategory(category) ? category : undefined);
}
