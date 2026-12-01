// A short-lived navigation draft only. Checkout rechecks every offer and amount.
const prefix = "zero-loss-purchase-handoff:";
const maxAge = 24 * 60 * 60 * 1000;
export const purchaseChoicePattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}(?:\.[0-9a-f]{32})?$/i;

// Two browsers that actually displayed the same demo choice can remember it
// independently. The link carries only a reference, never a payment decision.
export async function demoPurchaseChoiceId(ownerId: string, slug: string, publicChoice: string) {
  const bytes = new TextEncoder().encode(JSON.stringify(["demo-purchase-choice-v1", ownerId, slug, publicChoice]));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)).subarray(0, 16);
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

export function savePurchaseHandoff(draft: { ownerId: string; slug: string; available: string[]; selected: string[]; decline: boolean; needsReview: boolean; publicChoice?: string }, editableId?: string): string {
  const id = editableId?.toLowerCase() ?? crypto.randomUUID();
  try {
    // Expired drafts are disposable; no account or transaction records live here.
    for (let index = localStorage.length - 1; index >= 0; index--) {
      const key = localStorage.key(index);
      if (!key?.startsWith(prefix)) continue;
      try {
        const saved = JSON.parse(localStorage.getItem(key) ?? "null");
        if (!saved || typeof saved.savedAt !== "number" || Date.now() - saved.savedAt >= maxAge) localStorage.removeItem(key);
      } catch { localStorage.removeItem(key); }
    }
    localStorage.setItem(prefix + id, JSON.stringify({ ...draft, savedAt: Date.now() }));
  } catch { /* The destination asks for review if this browser cannot keep the draft. */ }
  return id;
}

export function readPurchaseHandoff(id: string): string | null {
  if (!purchaseChoicePattern.test(id)) return null;
  try {
    const [browserId, sharedChoice] = id.toLowerCase().split(".");
    const raw = localStorage.getItem(prefix + (sharedChoice ?? browserId));
    const saved = JSON.parse(raw ?? "null");
    if (!saved || typeof saved.savedAt !== "number" || !Number.isFinite(saved.savedAt)
      || saved.savedAt > Date.now() || Date.now() - saved.savedAt >= maxAge) return null;
    return raw;
  } catch { return null; }
}
