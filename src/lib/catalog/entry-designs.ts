/** Isolated presentation trials. Never used by account or payment writers. */
export const entryDesigns = [
  { id: 1, name: "Clean classic", note: "A smaller picture and one quiet entry area." },
  { id: 2, name: "Side by side", note: "Picture and title share a row; controls get the space." },
  { id: 3, name: "One ticket", note: "Everything lives together on one white ticket." },
  { id: 4, name: "Picture window", note: "A wide picture with a compact blue control panel." },
  { id: 5, name: "Entry first", note: "Choose your quantity and enter near the top." },
  { id: 6, name: "Split ticket", note: "A small prize stub above a light-blue entry ticket." },
] as const;

export type EntryDesign = (typeof entryDesigns)[number]["id"];

export function parseEntryDesign(value: unknown): EntryDesign | null {
  return typeof value === "string" && /^[1-6]$/.test(value) ? Number(value) as EntryDesign : null;
}

export function entryDesignHref(slug: string, design: EntryDesign, from = "/browse?category=groceries", wallet = "empty") {
  return `/items/${slug}/entry-preview?${new URLSearchParams({ design: String(design), from, wallet })}`;
}
