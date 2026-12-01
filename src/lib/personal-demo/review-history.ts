type EntryNavigation = EventTarget & { currentEntry?: { key: string } };

/** Keep an open review on its original Back step when a room refresh replaces router state. */
export function rememberDemoReview(marker: string, field: string, draft: object) {
  const step = history.state?.[marker];
  if (!step) return;
  const href = location.href;
  const navigation = (window as Window & { navigation?: EntryNavigation }).navigation;
  const entryKey = navigation?.currentEntry?.key;
  const length = history.length;
  let released = false;
  function write() {
    history.replaceState({ ...history.state, [marker]: step, [field]: draft }, "");
  }
  function preserve(event: Event) {
    const type = (event as Event & { navigationType?: string }).navigationType;
    if (released || (type && type !== "replace") || href !== location.href ||
        (entryKey ? navigation?.currentEntry?.key !== entryKey : history.length !== length)) return;
    const state = history.state;
    if (state?.[marker] === step) return;
    // Sharing navigation can intentionally release the marker, leaving the draft in place.
    if (state?.[marker] || state?.[field]) { released = true; return; }
    write();
  }
  write();
  navigation?.addEventListener("currententrychange", preserve);
  window.addEventListener("pagehide", preserve);
  return () => {
    navigation?.removeEventListener("currententrychange", preserve);
    window.removeEventListener("pagehide", preserve);
  };
}
