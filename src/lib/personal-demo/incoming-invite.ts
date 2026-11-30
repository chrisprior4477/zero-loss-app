const incomingKey = "zl-incoming-demo-invite";
const validInvite = /^[a-f0-9]{64}\.[a-f0-9]{64}$/;

export function linkInAddress() {
  return new URLSearchParams(location.hash.slice(1)).get("demo-invite") ?? "";
}

export function rememberIncoming(token: string) {
  try {
    if (validInvite.test(token)) {
      sessionStorage.setItem(incomingKey, JSON.stringify({ token, path: location.pathname, until: Date.now() + 120000 }));
    } else sessionStorage.removeItem(incomingKey);
  } catch { /* The open invitation can still be read from its address. */ }
}

export function resumeIncoming() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(incomingKey) || "null");
    if (saved?.path === location.pathname && saved.until > Date.now() && validInvite.test(saved.token)) return String(saved.token);
  } catch { /* Storage is optional. */ }
  return "";
}

// A phone can open a text while the first wallet is still loading. The router
// may restore the public address before the account-specific controls mount.
export function watchIncomingInvitations() {
  const capture = (event?: Event) => {
    const token = linkInAddress();
    if (token) rememberIncoming(token);
    else if (event?.isTrusted && (event.type === "popstate" || event instanceof HashChangeEvent && event.oldURL.includes("#demo-invite="))) {
      rememberIncoming("");
    }
  };
  if (linkInAddress()) capture();
  else {
    const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    if (navigation?.type === "navigate" && resumeIncoming()) rememberIncoming("");
  }
  window.addEventListener("popstate", capture, true);
  window.addEventListener("hashchange", capture, true);
  return () => {
    window.removeEventListener("popstate", capture, true);
    window.removeEventListener("hashchange", capture, true);
  };
}
