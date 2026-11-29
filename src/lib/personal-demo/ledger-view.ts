import type { LedgerFilter } from "../wallet/ledger-return";
import { shareUuid } from "../sharing/saved-shares";

export function readLedgerView(value: string) {
  if (value.length > 1048576) return null;
  const [prefix, key, from = "", through = "", matches, ...extra] = value.split(":");
  if (prefix !== "ledger" || !["all", "funding", "entries", "purchases", "refunds"].includes(key) || extra.length) return null;
  const validDate = (date: string) => date === "" || /^\d{4}-\d{2}-\d{2}$/.test(date);
  if (!validDate(from) || !validDate(through) || (from && through && from > through)) return null;
  const ids = matches === undefined || matches === "*" ? null : matches === "" ? [] : matches.split(",");
  if (ids?.some(id => !shareUuid.test(id))) return null;
  return { filter: key as LedgerFilter, from, through, ids };
}
