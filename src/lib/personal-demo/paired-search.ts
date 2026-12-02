import { sharedDestination, type DemoView } from "./shared-view";

type PairingSearch = {
  code: string;
  from: string;
  view: Pick<DemoView, "seq" | "source"> | null;
  expires: number;
  destination?: string;
};

// The account shell is keyed by wallet. Keep a submitted search in this tab
// while that shell remounts with the newly approved demo.
let pending: PairingSearch | null = null;

function activePairing() {
  if (pending && pending.expires < Date.now()) pending = null;
  return pending;
}

export function startPairedSearchHandoff(code: string, view: DemoView | null) {
  const from = sharedDestination(location.pathname + location.search + location.hash);
  pending = from ? { code, from, view: view && { seq: view.seq, source: view.source }, expires: Date.now() + 15_000 } : null;
}

export function clearPairedSearch() {
  pending = null;
}

export function isPairedSearchPending(code: string) {
  return activePairing()?.code === code;
}

export function deferPairedSearch(href: string) {
  const pairing = activePairing();
  if (!pairing) return false;
  const from = sharedDestination(location.pathname + location.search + location.hash);
  const destination = sharedDestination(href);
  if (pairing.from !== from || !destination?.startsWith("/browse?") ||
      !new URL(destination, location.origin).searchParams.has("q")) return false;
  pairing.destination = destination;
  return true;
}

export function takePairedSearch(code: string, url: string, view: DemoView | null) {
  const pairing = activePairing();
  if (!pairing || pairing.code !== code) return null;
  pending = null;
  const sameView = pairing.view?.seq === view?.seq && pairing.view?.source === view?.source;
  const destination = pairing.destination && sameView && (url === pairing.from || url === pairing.destination) ? pairing.destination : null;
  return { destination };
}
