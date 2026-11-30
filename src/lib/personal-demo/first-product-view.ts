type Choice = "photo" | "entry-quantity" | "editing-quantity" | "extra-entries" | "crew-note" | "crew-options" | `info:${string}`;

// Creating the first numbered wallet remounts the account shell. Only these
// public product choices can be carried through that initial, same-tab change.
type PublicChoice = { value: number; historyLength: number; entryKey?: string };
type NavigationEntry = { key: string; index: number };
function navigationHistory() {
  return (window as Window & { navigation?: {
    currentEntry?: NavigationEntry; entries(): NavigationEntry[];
  } }).navigation;
}
let pending: { href: string; expires: number; choices: Map<Choice, PublicChoice> } | undefined;

export function rememberFirstProductChoice(key: Choice, value: number | null) {
  if (!location.pathname.startsWith("/items/") || !document.querySelector("[data-first-demo-visit]")) return;
  if (!pending || pending.href !== location.href || pending.expires < Date.now()) {
    pending = { href: location.href, expires: 0, choices: new Map() };
  }
  pending.expires = Date.now() + 60_000;
  if (value === null) pending.choices.delete(key);
  else pending.choices.set(key, { value, historyLength: history.length, entryKey: navigationHistory()?.currentEntry?.key });
}

export function takeFirstProductChoice(key: Choice, dialogScope?: string) {
  if (!pending || pending.href !== location.href || pending.expires < Date.now()) return undefined;
  const choice = pending.choices.get(key);
  pending.choices.delete(key);
  if (!choice) return undefined;
  if (dialogScope) {
    const navigation = navigationHistory();
    const index = navigation?.currentEntry?.index;
    const onOriginalDialogStep = choice.entryKey && index !== undefined
      ? navigation?.entries()[index - 1]?.key === choice.entryKey
      : history.length === choice.historyLength + 1;
    // The wallet refresh can strip React's dialog marker while leaving its Back
    // step in place. Let the reopened dialog reuse that step instead of adding one.
    const marker = "zeroLossDialog-" + dialogScope;
    if (onOriginalDialogStep && !history.state?.[marker]) {
      history.replaceState({ ...history.state, [marker]: crypto.randomUUID() }, "");
    }
  }
  return choice.value;
}
