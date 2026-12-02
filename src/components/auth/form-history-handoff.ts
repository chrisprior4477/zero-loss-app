const key = "zeroLossAuthFormReturn";
const loginEmailKey = "zero-loss-login-email";
const recoveryEntryKey = "zeroLossRecoverySignInEntry";
type FormKind = "login" | "signup";
type FormValues = { email: string; firstName?: string; lastName?: string };
type LoginEmailDraft = { email: string; destination: string | null; expires: number; href?: string; entry?: string };
const drafts = new Map<FormKind, { token: string; expires: number; values: FormValues; revisit: boolean }>();

export function signupContactFields(form: HTMLFormElement): FormValues {
  const read = (name: string) => {
    const field = form.elements.namedItem(name);
    return field instanceof HTMLInputElement ? field.value : "";
  };
  return { email: read("email"), firstName: read("legal_first_name"), lastName: read("legal_last_name") };
}

export function rememberAuthForm(kind: FormKind, values: FormValues, { revisit = false } = {}) {
  try {
    const token = crypto.randomUUID();
    history.replaceState({ ...history.state, [key]: { kind, token, href: location.href } }, "");
    drafts.set(kind, { token, values, expires: Date.now() + 300_000, revisit });
  } catch { /* The form and its navigation also work without a history marker. */ }
}

function currentAuthDraft(kind: FormKind) {
  const marker = history.state?.[key];
  const draft = drafts.get(kind);
  if (marker?.kind !== kind || marker.href !== location.href || !draft || draft.token !== marker.token) return null;
  if (draft.expires >= Date.now()) return draft;
  drafts.delete(kind);
  return null;
}

export function takeAuthForm(kind: FormKind) {
  const draft = currentAuthDraft(kind);
  if (draft && !draft.revisit) drafts.delete(kind);
  return draft?.values ?? null;
}

export function updateSignupDraft(form: HTMLFormElement | null) {
  const draft = currentAuthDraft("signup");
  if (!draft?.revisit) return;
  if (!form) drafts.delete("signup");
  else draft.values = signupContactFields(form);
}

export function rememberSignInEmail(email: string, destination: string | null, href: string, currentEntry = false) {
  try {
    sessionStorage.removeItem(loginEmailKey);
    if (!email || email.length > 254) return;
    const draft: LoginEmailDraft = { email, destination, expires: Date.now() + 300_000, href: new URL(href, location.href).href };
    if (currentEntry) {
      draft.entry = crypto.randomUUID();
      history.replaceState({ ...history.state, [recoveryEntryKey]: draft.entry }, "");
    }
    sessionStorage.setItem(loginEmailKey, JSON.stringify(draft));
  } catch { /* The visitor can enter their email on the sign-in page. */ }
}

export function restoreLoginEmail(destination: string | null) {
  try {
    const draft = readLoginEmail();
    if (!draft) return;
    if (!Number.isFinite(draft.expires) || draft.expires < Date.now() || typeof draft.email !== "string" || draft.email.length > 254) {
      sessionStorage.removeItem(loginEmailKey);
      return;
    }
    if (!draft.href) {
      // Earlier releases supply a one-time handoff.
      sessionStorage.removeItem(loginEmailKey);
      return draft.destination === destination ? draft.email : undefined;
    }
    if (draft.destination !== destination || draft.href !== location.href) return;
    if (draft.entry) return history.state?.[recoveryEntryKey] === draft.entry ? draft.email : undefined;
    // Only an opaque marker goes into browser history. The email stays in this tab's draft storage.
    const entry = crypto.randomUUID();
    sessionStorage.setItem(loginEmailKey, JSON.stringify({ ...draft, entry }));
    history.replaceState({ ...history.state, [recoveryEntryKey]: entry }, "");
    return draft.email;
  } catch { /* The visitor can enter their email directly. */ }
}

export function updateSignInEmail(email: string | null) {
  const current = currentAuthDraft("login");
  if (current?.revisit) {
    if (email === null) drafts.delete("login");
    else current.values = { email };
  }
  try {
    const entry = history.state?.[recoveryEntryKey];
    if (!entry) return;
    const draft = readLoginEmail();
    if (!draft || draft.entry !== entry || draft.href !== location.href) return;
    if (email === null || email.length > 254 || draft.expires < Date.now()) sessionStorage.removeItem(loginEmailKey);
    else sessionStorage.setItem(loginEmailKey, JSON.stringify({ ...draft, email }));
  } catch { /* Editing and submitting the form still work without storage. */ }
}

function readLoginEmail(): LoginEmailDraft | null {
  return JSON.parse(sessionStorage.getItem(loginEmailKey) ?? "null");
}
