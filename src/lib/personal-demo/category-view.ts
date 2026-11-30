// The two pickers use the same public directory. Send positions in the result
// order so the other person sees the same choices without sharing typed text.
type Category = { id: string };
const positions = /^(?:[0-9a-z]{1,2}(?:-[0-9a-z]{1,2})*)?$/;

export function categoryPositions<T extends Category>(directory: readonly T[], matches: readonly T[]) {
  return matches.map(item => directory.findIndex(category => category.id === item.id).toString(36)).join("-");
}

export function categoriesAt<T extends Category>(directory: readonly T[], value: string): T[] {
  return value ? value.split("-").map(position => directory[parseInt(position, 36)]).filter(Boolean) : [];
}

export function readCategoryView(value: string | null) {
  if (!value?.startsWith("cats:") || value.length > 150) return null;
  const [, preview, prizes, retailers, extra] = value.split(":");
  if (extra !== undefined || retailers === undefined || !/^[a-z0-9-]{0,40}$/.test(preview) ||
      !positions.test(prizes) || !positions.test(retailers)) return null;
  return { preview: preview === "all-categories" ? "" : preview || null, prizes, retailers };
}
