/** Keep application state while letting the App Router adopt a new address. */
export function replaceHistoryUrl(url: string, state: object | null = window.history.state) {
  const next: Record<string, unknown> | null = state && { ...state };
  // Next restores its own markers. Supplying them makes it treat this as an
  // internal commit, so a later data refresh can bring the old address back.
  if (next) {
    delete next.__NA;
    delete next._N;
  }
  window.history.replaceState(next, "", url);
}
