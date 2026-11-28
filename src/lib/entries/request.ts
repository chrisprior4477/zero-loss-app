import { isEntryQuantity } from "./quantity";

/** Delayed HTML or a slow response must not give a customer a fresh Undo window. */
export function remainingEntryUndoMilliseconds(serverNow: string, undoUntil: string, receivedAt: number): number {
  const issued = Date.parse(serverNow);
  const deadline = Date.parse(undoUntil);
  // A clock set to a different date cannot measure network transit.
  const reference = Math.abs(receivedAt - issued) < 12 * 60 * 60_000 ? Math.max(issued, receivedAt) : issued;
  return Math.max(0, deadline - reference);
}

export type EntryRequest = {
  requestId: string;
  slug: string;
  title: string;
  quantity: number;
  amountCents: number;
  status: "pending" | "accepted" | "cancelled" | "rejected";
  duplicate: boolean;
  undoUntil: string;
  serverNow: string;
  href: string | null;
  entryId?: string | null;
};

export const ENTRY_REQUEST_EVENT = "zero-loss-entry-request";
export const ENTRY_REQUEST_CREATED_EVENT = "zero-loss-entry-request-created-here";
export const ENTRY_REQUEST_ROUTED_EVENT = "zero-loss-entry-request-routed-in-activity";
export const RECENT_ENTRY_STORAGE_KEY = "zero-loss:recent-entry";
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function entryCountdownMessage(receipt: Pick<EntryRequest, "quantity" | "amountCents">) {
  const amount = (receipt.amountCents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
  const subject = receipt.quantity === 1 ? "Your " + amount + " entry" : "Your " + receipt.quantity + " entries (" + amount + ")";
  return subject + " will confirm when the timer ends.";
}

export function undoEntryLabel(quantity: number): string {
  return quantity === 1 ? "Undo entry" : `Undo all ${quantity.toLocaleString("en-US")} entries`;
}

export function entryReceiptHref(data: Record<string, unknown>, slug: string): string {
  const entryId = typeof data.entryId === "string" && /^ent_[0-9a-f]+$/.test(data.entryId) ? data.entryId : null;
  const rewardId = typeof data.rewardId === "string" && uuid.test(data.rewardId) ? data.rewardId : null;
  return data.status === "winner"
    ? rewardId ? `/account/wallet?${new URLSearchParams({ reward: slug, rewardId, landing: "win" })}` : "/account/wallet"
    : data.status === "not_selected"
      ? `/account/entries?${new URLSearchParams({ filter: "completion", ...(entryId ? { item: slug, entry: entryId } : {}) })}`
      : entryId ? `/account/entries?${new URLSearchParams({ filter: "active", item: slug, entry: entryId })}` : "/account/entries?filter=active";
}

export function parseEntryRequest(value: unknown): EntryRequest {
  if (!value || typeof value !== "object") throw new Error("Invalid entry request receipt");
  const r = value as Record<string, unknown>;
  if (typeof r.requestId !== "string" || !uuid.test(r.requestId) ||
    typeof r.slug !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(r.slug) ||
    typeof r.title !== "string" || !isEntryQuantity(r.quantity) ||
    typeof r.amountCents !== "number" || !Number.isSafeInteger(r.amountCents) || r.amountCents <= 0 ||
    !["pending", "accepted", "cancelled", "rejected"].includes(String(r.status)) ||
    typeof r.undoUntil !== "string" || !Number.isFinite(Date.parse(r.undoUntil)) ||
    typeof r.serverNow !== "string" || !Number.isFinite(Date.parse(r.serverNow))) throw new Error("Invalid entry request receipt");
  if (r.duplicate !== undefined && typeof r.duplicate !== "boolean") throw new Error("Invalid entry request receipt");
  if (r.status === "accepted" && (!r.receipt || typeof r.receipt !== "object" ||
    !["active", "winner", "not_selected"].includes(String((r.receipt as Record<string, unknown>).status)))) throw new Error("Missing entry result");
  return {
    requestId: r.requestId, slug: r.slug, title: r.title, quantity: r.quantity, amountCents: r.amountCents,
    status: r.status as EntryRequest["status"], duplicate: r.duplicate === true, undoUntil: r.undoUntil, serverNow: r.serverNow,
    href: r.status === "accepted" ? entryReceiptHref(r.receipt as Record<string, unknown>, r.slug) : null,
    entryId: r.status === "accepted" && typeof (r.receipt as Record<string, unknown>).entryId === "string"
      && /^ent_[0-9a-f]+$/.test((r.receipt as Record<string, unknown>).entryId as string)
      ? (r.receipt as Record<string, unknown>).entryId as string : null,
  };
}
