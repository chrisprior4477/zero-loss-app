/** Listen briefly for the browser to finish a Back navigation after a dialog closes. */
export function onHistoryReturn(restore: () => void) {
  // The delayed cleanup must use the original window even after page teardown.
  const target = window;
  function cancel() {
    target.clearTimeout(timer);
    target.removeEventListener("popstate", handleReturn);
  }
  function handleReturn() {
    cancel();
    restore();
  }
  const timer = target.setTimeout(cancel, 650);
  target.addEventListener("popstate", handleReturn, { once: true });
  return cancel;
}
