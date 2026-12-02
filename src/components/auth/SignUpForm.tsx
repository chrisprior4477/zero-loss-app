"use client";

import Link from "next/link";
import { authNavigationHref, signInReturnPath } from "@/lib/auth/entry-return";
import { useActionState, useEffect, useRef, useState } from "react";
import { rememberAuthForm, takeAuthForm, updateSignupDraft } from "./form-history-handoff";
import { policyHref } from "@/lib/auth/registration-policy";
import { usePersonalDemoSession } from "@/components/layout/PersonalDemoSession";
import { takeSignupEmail } from "./signup-email-handoff";
import { formText, recoverAuthForm } from "./recover-auth-form";
import {
  signUpAction,
  type AuthActionState,
} from "@/lib/auth/actions";
import { DateOfBirthSelects } from "@/components/auth/DateOfBirthSelects";
import { ResendVerificationForm } from "@/components/auth/ResendVerificationForm";
import { EmailDeliveryHint } from "@/components/auth/EmailDeliveryHint";
import {
  MIN_PASSWORD_LENGTH,
  isPasswordValid,
} from "@/lib/auth/validation";

const initialState: AuthActionState = {
  ok: false,
  message: null,
};

const PASSWORD_MISMATCH = "Passwords do not match.";

const signUp = recoverAuthForm<AuthActionState>(signUpAction, data => ({
  ok: false,
  message: "We couldn’t confirm whether your account was created. Check your email for a verification link before trying again.",
  values: {
    legal_first_name: formText(data, "legal_first_name"),
    legal_last_name: formText(data, "legal_last_name"),
    date_of_birth: formText(data, "date_of_birth"),
    email: formText(data, "email"),
  },
}));

export function SignUpForm({ idPrefix = "", compact = false, returnTo = null }: { idPrefix?: string; compact?: boolean; returnTo?: string | null } = {}) {
  const personalDemo = usePersonalDemoSession();
  const safeReturnTo = signInReturnPath(returnTo);
  const [state, formAction, pending] = useActionState(
    signUp,
    initialState
  );
  const [clientConfirmError, setClientConfirmError] = useState<string | null>(
    null
  );
  const [email, setEmail] = useState(state.values?.email ?? "");
  const [editingAfter, setEditingAfter] = useState<AuthActionState | null>(null);
  const signupForm = useRef<HTMLFormElement>(null);
  const emailField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (compact) return;
    const frame = requestAnimationFrame(() => {
      const remembered = takeSignupEmail(safeReturnTo);
      const returned = takeAuthForm("signup");
      if (returned) {
        const first = signupForm.current?.elements.namedItem("legal_first_name");
        const last = signupForm.current?.elements.namedItem("legal_last_name");
        if (first instanceof HTMLInputElement && !first.value) first.value = returned.firstName ?? "";
        if (last instanceof HTMLInputElement && !last.value) last.value = returned.lastName ?? "";
      }
      if (!returned && remembered) rememberAuthForm("signup", { email: remembered }, { revisit: true });
      const address = returned?.email ?? remembered;
      if (address) setEmail(current => current || address);
    });
    return () => cancelAnimationFrame(frame);
  }, [compact, safeReturnTo]);

  const confirmError =
    clientConfirmError ?? state.confirmPasswordError ?? null;
  const id = (name: string) => `${idPrefix}${name}`;

  const formKey = [
    state.values?.legal_first_name ?? "",
    state.values?.legal_last_name ?? "",
    state.values?.date_of_birth ?? "",
    state.values?.email ?? "",
    state.confirmPasswordError ?? "",
    state.message ?? "",
  ].join("|");

  if (state.accountMayExist && editingAfter !== state) {
    const accountEmail = state.values?.email ?? "your email";

    return (
      <div className="rounded-2xl border border-cyan-300/25 bg-cyan-300/8 p-5 sm:p-6">
        <p className="text-xs font-black uppercase tracking-[0.16em] text-cyan-300">
          Continue with your account
        </p>
        <h3 className="mt-3 text-2xl font-black text-white">You may already be registered.</h3>
        <p className="mt-3 break-words text-sm leading-6 text-white/65">
          An account is associated with <strong className="text-white">{accountEmail}</strong>, or that address is waiting for verification.
        </p>
        <Link
          href={authNavigationHref("/login", safeReturnTo)}
          className="mt-5 inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-[#00b9ff] px-5 text-base font-black text-[#00132e] transition hover:bg-cyan-200"
        >
          Sign in
        </Link>
        <ResendVerificationForm email={state.values?.email ?? ""} returnTo={safeReturnTo} />
        <button
          type="button"
          onClick={() => {
            setEditingAfter(state);
            setEmail("");
            setClientConfirmError(null);
            requestAnimationFrame(() => emailField.current?.focus());
          }}
          className="mt-4 w-full text-center text-sm font-bold text-white/55 underline-offset-4 hover:text-white hover:underline"
        >
          Use a different email
        </button>
      </div>
    );
  }

  if (state.ok && state.pendingVerification) {
    return (
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8">
        <p className="text-sm font-medium uppercase tracking-[0.14em] text-[var(--accent)]">
          Verify your email
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[var(--foreground)] sm:text-3xl">
          Check your email to verify
        </h1>
        <p className="mt-4 text-sm leading-relaxed text-[var(--muted)]">
          We sent a confirmation link
          {state.email ? (
            <>
              {" "}
              to <span className="text-[var(--foreground)]">{state.email}</span>
            </>
          ) : null}
          . Open that email and confirm your address before signing in.
        </p>
        <p className="mt-3 text-sm leading-relaxed text-[var(--muted)]">
          After you verify, you can sign in with your email and password.
        </p>
        <EmailDeliveryHint className="mt-4" />
        {state.email ? <ResendVerificationForm email={state.email} returnTo={safeReturnTo} /> : null}
        <Link
          href={authNavigationHref("/login", safeReturnTo)}
          className="mt-6 inline-flex rounded-md bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-[var(--accent-foreground)]"
        >
          Go to sign in
        </Link>
      </div>
    );
  }

  function syncConfirmValidity(form: HTMLFormElement) {
    const password = form.elements.namedItem("password");
    const confirm = form.elements.namedItem("confirm_password");
    if (
      !(password instanceof HTMLInputElement) ||
      !(confirm instanceof HTMLInputElement)
    ) {
      return;
    }

    if (confirm.value && confirm.value !== password.value) {
      confirm.setCustomValidity(PASSWORD_MISMATCH);
      setClientConfirmError(PASSWORD_MISMATCH);
    } else {
      confirm.setCustomValidity("");
      setClientConfirmError(null);
    }
  }

  return (
    <>
    <form
      key={formKey}
      ref={signupForm}
      action={formAction}
      inert={pending || undefined}
      onInvalidCapture={event => {
        const field = event.target;
        if (!(field instanceof HTMLElement) || event.currentTarget.querySelector(":invalid") !== field) return;
        requestAnimationFrame(() => requestAnimationFrame(() => {
          if (!field.isConnected || !field.matches(":invalid")) return;
          const active = document.activeElement;
          if (active !== field && active !== document.body) return;
          field.focus({ preventScroll: true });
          field.scrollIntoView?.({ block: "center", behavior: "instant" });
        }));
      }}
      className={compact ? "space-y-4" : "space-y-5"}
      onChange={event => {
        const field = event.target;
        if (!compact && field instanceof HTMLInputElement && ["legal_first_name", "legal_last_name", "email"].includes(field.name)) {
          updateSignupDraft(event.currentTarget);
        }
      }}
      onSubmit={(event) => {
        const form = event.currentTarget;
        const password = form.elements.namedItem("password");
        const confirm = form.elements.namedItem("confirm_password");

        if (
          password instanceof HTMLInputElement &&
          confirm instanceof HTMLInputElement &&
          password.value !== confirm.value
        ) {
          event.preventDefault();
          confirm.setCustomValidity(PASSWORD_MISMATCH);
          setClientConfirmError(PASSWORD_MISMATCH);
          confirm.focus();
          confirm.reportValidity();
          return;
        }

        if (!compact) updateSignupDraft(null);
        setClientConfirmError(null);
        if (confirm instanceof HTMLInputElement) {
          confirm.setCustomValidity("");
        }
      }}
    >
      {safeReturnTo ? <input type="hidden" name="returnTo" value={safeReturnTo} /> : null}
      <div className={`grid gap-4 ${compact ? "" : "sm:grid-cols-2"}`}>
        <div>
          <label
            htmlFor={id("legal_first_name")}
            className="block text-sm font-medium text-[var(--foreground)]"
          >
            First name
          </label>
          <input
            id={id("legal_first_name")}
            name="legal_first_name"
            type="text"
            autoComplete="given-name"
            required
            defaultValue={state.values?.legal_first_name ?? ""}
            className="mt-1.5 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)] outline-none focus:border-[var(--accent)]"
          />
        </div>
        <div>
          <label
            htmlFor={id("legal_last_name")}
            className="block text-sm font-medium text-[var(--foreground)]"
          >
            Last name
          </label>
          <input
            id={id("legal_last_name")}
            name="legal_last_name"
            type="text"
            autoComplete="family-name"
            required
            defaultValue={state.values?.legal_last_name ?? ""}
            className="mt-1.5 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)] outline-none focus:border-[var(--accent)]"
          />
        </div>
      </div>

      <DateOfBirthSelects defaultValue={state.values?.date_of_birth ?? ""} idPrefix={idPrefix} />

      <div>
        <label
          htmlFor={id("email")}
          className="block text-sm font-medium text-[var(--foreground)]"
        >
          Email
        </label>
        <input
          id={id("email")}
          ref={emailField}
          name="email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className="mt-1.5 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)] outline-none focus:border-[var(--accent)]"
        />
      </div>

      <div>
        <label
          htmlFor={id("password")}
          className="block text-sm font-medium text-[var(--foreground)]"
        >
          Password
        </label>
        <input
          id={id("password")}
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={MIN_PASSWORD_LENGTH}
          onChange={(event) => {
            if (!isPasswordValid(event.target.value)) {
              event.target.setCustomValidity(
                `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`
              );
            } else {
              event.target.setCustomValidity("");
            }

            if (event.currentTarget.form) {
              syncConfirmValidity(event.currentTarget.form);
            }
          }}
          className="mt-1.5 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)] outline-none focus:border-[var(--accent)]"
        />
        <p className="mt-1 text-xs text-[var(--muted)]">
          Minimum {MIN_PASSWORD_LENGTH} characters.
        </p>
        {confirmError ? (
          <p className="mt-1 text-sm text-red-400" role="status">
            Please re-enter your password.
          </p>
        ) : null}
      </div>

      <div>
        <label
          htmlFor={id("confirm_password")}
          className="block text-sm font-medium text-[var(--foreground)]"
        >
          Confirm password
        </label>
        <input
          id={id("confirm_password")}
          name="confirm_password"
          type="password"
          autoComplete="new-password"
          required
          minLength={MIN_PASSWORD_LENGTH}
          onChange={(event) => {
            if (event.currentTarget.form) {
              syncConfirmValidity(event.currentTarget.form);
            }
          }}
          className="mt-1.5 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)] outline-none focus:border-[var(--accent)]"
          aria-invalid={confirmError ? true : undefined}
          aria-describedby={confirmError ? id("confirm_password_error") : undefined}
        />
        {confirmError ? (
          <p
            id={id("confirm_password_error")}
            role="alert"
            className="mt-1 text-sm text-red-400"
          >
            {confirmError}
          </p>
        ) : null}
      </div>

      <label className="flex items-start gap-3 text-sm text-[var(--muted)]">
        <input
          type="checkbox"
          name="accepted_terms"
          required
          className="mt-1 h-4 w-4 rounded border-[var(--border)]"
        />
        <span>
          I agree to the{" "}
          <Link
            href={policyHref("/terms", personalDemo)}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[var(--foreground)] underline-offset-2 hover:underline"
          >
            Terms of Service (new tab)
          </Link>{" "}
          and{" "}
          <Link
            href={policyHref("/privacy", personalDemo)}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[var(--foreground)] underline-offset-2 hover:underline"
          >
            Privacy Policy (new tab)
          </Link>
          .
        </span>
      </label>

      {state.message && editingAfter !== state ? (
        <p
          role="alert"
          className="rounded-md border border-[var(--border)] bg-[var(--surface-elevated)] px-3 py-2 text-sm text-[var(--foreground)]"
        >
          {state.message}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={pending}
        className="inline-flex w-full items-center justify-center rounded-md bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-[#00132e] disabled:opacity-60"
      >
        {pending ? "Creating account…" : "Create account"}
      </button>
    </form>
    <ResendVerificationForm email={email} returnTo={safeReturnTo} emailFieldId={id("email")} />
    </>
  );
}
