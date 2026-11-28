export type ProductShareItem = { slug: string; title: string; image?: string; retailer?: string; value?: number; recipientId?: string; win?: { rewardId: string; demo: boolean } };
export const PRODUCT_SHARE_EVENT = "zero-loss-open-product-share";
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isProductShareItem(value: unknown): value is ProductShareItem {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<ProductShareItem>;
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  return (item.recipientId === undefined || typeof item.recipientId === "string" && uuid.test(item.recipientId))
    && typeof item.slug === "string" && item.slug.length <= 150 && slugPattern.test(item.slug)
    && typeof item.title === "string" && item.title.length > 0 && item.title.length <= 300
    && (item.win === undefined || (typeof item.win === "object" && item.win !== null && typeof item.win.demo === "boolean"
      && typeof item.win.rewardId === "string" && uuid.test(item.win.rewardId)));
}

/** Share only the public listing, never the current account/entry URL or query. */
export function productShareUrl(origin: string, slug: string, token?: string | null): string {
  if (!slugPattern.test(slug)) throw new Error("Invalid product");
  const site = new URL(origin);
  if (!["https:", "http:"].includes(site.protocol)) throw new Error("Invalid site");
  const url = new URL(`/items/${slug}`, site.origin);
  if (token && /^[0-9a-f-]{36}$/i.test(token)) url.searchParams.set("share", token);
  return url.href;
}

export function productShareText(title: string, item?: ProductShareItem): string {
  if (item?.win) {
    const value = typeof item.value === "number" ? new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(item.value).replace(/\.00$/, "") : "";
    const reward = [value, item.retailer, "gift card"].filter(Boolean).join(" ");
    return item.win.demo ? `I won a sample ${reward} in the Zero Loss demo. Here’s the prize I tried:` : `I won a ${reward} on Zero Loss! Take a look:`;
  }
  return `Thought you might like ${title} on Zero Loss. Take a look:`;
}

/** Windows targets can drop the separate URL field. Keep it in the text too. */
export function nativeProductShareData(item: ProductShareItem, origin: string, userAgent: string, token?: string | null): ShareData {
  const url = productShareUrl(origin, item.slug, token);
  const text = productShareText(item.title, item);
  return { title: item.title, text: /Windows NT/i.test(userAgent) ? `${text}\n${url}` : text, url };
}

export function isAppleMobile(userAgent: string, platform: string, maxTouchPoints: number): boolean {
  return /iPhone|iPad|iPod/i.test(userAgent) || (platform === "MacIntel" && maxTouchPoints > 1);
}

export function isCompleteSharePhone(phone: string): boolean {
  const clean = phone.trim();
  return /^\+?[\d ()\-.]+$/.test(clean) && /^\d{10,15}$/.test(clean.replace(/\D/g, ""));
}

export function messageHref(phone: string, body: string, appleMobile: boolean): string {
  const clean = phone.trim();
  if (clean && !isCompleteSharePhone(clean)) throw new Error("Enter a complete phone number, or leave this blank.");
  const recipient = clean.replace(/[^+\d]/g, "");
  // iOS uses &body; Android SMS handlers use the standard ?body query.
  return `sms:${recipient}${appleMobile ? "&" : "?"}body=${encodeURIComponent(body)}`;
}

function emailRecipient(email: string): string {
  const recipient = email.trim();
  if (recipient && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient) || /[\r\n?&#;,]/.test(recipient))) throw new Error("Enter a valid email address.");
  return recipient;
}

export function emailHref(email: string, title: string, body: string): string {
  const recipient = emailRecipient(email);
  return `mailto:${encodeURIComponent(recipient)}?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
}

export type WebmailProvider = "outlook" | "gmail" | "outlook-work";
export function webmailHref(provider: WebmailProvider, email: string, title: string, body: string): string {
  const recipient = emailRecipient(email);
  const url = new URL(provider === "gmail" ? "https://mail.google.com/mail/"
    : provider === "outlook-work" ? "https://outlook.office.com/mail/deeplink/compose"
      : "https://outlook.live.com/mail/0/deeplink/compose");
  url.search = new URLSearchParams(provider === "gmail"
    ? { view: "cm", fs: "1", to: recipient, su: title, body }
    : { to: recipient, subject: title, body }).toString().replace(/\+/g, "%20");
  // Outlook compose treats form-encoded spaces (+) as literal text. Real plus
  // signs are already %2B, so replacing only raw + preserves addresses and copy.
  return url.href;
}

export function crewLookupKind(query: string): "email" | "phone" | "name" {
  if (query.includes("@")) return "email";
  return /^[+\d ()\-.]+$/.test(query.trim()) && /\d/.test(query) ? "phone" : "name";
}

/** UI-only dismissal of one receipt. Legacy per-prize v1 keys must not hide new entries. */
export function shareDismissalKey(accountId: string, requestId: string): string {
  return `zero-loss:share-dismissed:v2:${accountId}:${requestId}`;
}
