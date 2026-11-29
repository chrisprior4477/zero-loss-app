// This snapshot describes editable choices only. Confirmation and payment state
// always belong to the browser that opened the purchase review.
export const PURCHASE_CHOICE_EDITED = "zl-demo-purchase-choice-edited";
export const FOLLOW_PURCHASE_CHOICE = "zl-demo-follow-purchase-choice";
export const READ_PURCHASE_CHOICE = "zl-demo-read-purchase-choice";
export const purchaseReviewDetail = "pc1:review";
export const purchaseDetailLimit = 1024 * 1024;
const offerKey = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
const line = /^([a-f\d-]{36})\.(0|[1-9]\d{0,14})$/i;
type Offer = { completionOptionId?: string | null; remainingCents: number };

export function validPurchaseDetail(value: string) {
  if (value === purchaseReviewDetail) return true;
  if (value.length > purchaseDetailLimit || !/^pc1:[kd]:/.test(value)) return false;
  const groups = value.slice(6).split("/");
  if (groups.length !== 2 || !groups[0]) return false;
  const seen = new Set<string>();
  for (const group of groups) {
    if (!group) continue;
    for (const record of group.split(",")) {
      const match = line.exec(record);
      if (!match || !offerKey.test(match[1]) || seen.has(match[1])) return false;
      seen.add(match[1]);
    }
  }
  return true;
}

export function purchaseDetail(offers: Offer[], selected: string[], decline: boolean, needsReview: boolean) {
  if (needsReview || !selected.length) return purchaseReviewDetail;
  const remaining = new Map(offers.map(o => [o.completionOptionId, o.remainingCents]));
  const chosen = new Set(selected);
  const record = (id: string) => id + "." + remaining.get(id);
  const other = offers.flatMap(o => o.completionOptionId && !chosen.has(o.completionOptionId) ? [record(o.completionOptionId)] : []);
  const value = "pc1:" + (decline ? "d:" : "k:") + selected.map(record).join(",") + "/" + other.join(",");
  return validPurchaseDetail(value) ? value : purchaseReviewDetail;
}

export function matchingPurchaseChoice(value: string, offers: Offer[]) {
  if (!validPurchaseDetail(value) || value === purchaseReviewDetail) return null;
  const [buy, other] = value.slice(6).split("/");
  const records = [...buy.split(","), ...(other ? other.split(",") : [])];
  const current = new Set(offers.map(o => o.completionOptionId + "." + o.remainingCents));
  if (records.length !== current.size || records.some(record => !current.has(record))) return null;
  return { selected: buy.split(",").map(record => record.split(".")[0]), decline: value.startsWith("pc1:d:"), needsReview: false };
}
