type Choice = "photo" | "extra-entries" | "crew-note" | "crew-options" | `info:${string}`;

// Creating the first numbered wallet remounts the account shell. Only these
// public product choices can be carried through that initial, same-tab change.
let pending: { href: string; expires: number; choices: Map<Choice, number> } | undefined;

export function rememberFirstProductChoice(key: Choice, value: number | null) {
  if (!location.pathname.startsWith("/items/") || !document.querySelector("[data-demo-wallet-starting]")) return;
  if (!pending || pending.href !== location.href || pending.expires < Date.now()) {
    pending = { href: location.href, expires: 0, choices: new Map() };
  }
  pending.expires = Date.now() + 60_000;
  if (value === null) pending.choices.delete(key);
  else pending.choices.set(key, value);
}

export function takeFirstProductChoice(key: Choice) {
  if (!pending || pending.href !== location.href || pending.expires < Date.now()) return undefined;
  const value = pending.choices.get(key);
  pending.choices.delete(key);
  return value;
}
