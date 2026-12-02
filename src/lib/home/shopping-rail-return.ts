export const homeRailReturns: Record<string, { hash: string; param: string } | undefined> = {
  "popular-rewards": { hash: "#popular-rewards", param: "reward-brand" },
  "ending-soon": { hash: "#ending-soon", param: "ending-prize" },
  marketplace: { hash: "#marketplace-mosaic-title", param: "marketplace-prize" },
  "dollar-choice": { hash: "#dollar-choice-title", param: "choice-prize" },
  "everyday-upgrade": { hash: "#dollar-choice-light-title", param: "upgrade-prize" },
};

const anchors = new Set(["#recent-winners", ...Object.values(homeRailReturns).map(row => row?.hash)]);

export function homeShoppingReturnHash(hash: string) {
  const repeat = hash.indexOf("#", 1);
  if (repeat < 0) return hash;
  const first = hash.slice(0, repeat);
  return anchors.has(first) && hash.split(first).every(part => part === "") ? first : hash;
}
