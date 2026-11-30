"use client";

import { Component } from "react";
import { rememberAuthForm } from "./form-history-handoff";

type Props = { walletId: string };
type Draft = {
  kind: "login" | "signup";
  href: string;
  values: Parameters<typeof rememberAuthForm>[1];
};

/** A guest's private form can stay open when the host ends sharing and the wallet subtree remounts. */
export class DemoAuthFormHandoff extends Component<Props, unknown, Draft | null> {
  getSnapshotBeforeUpdate(previous: Props): Draft | null {
    if (previous.walletId === this.props.walletId) return null;
    const kind = location.pathname === "/login" ? "login" : location.pathname === "/signup" ? "signup" : null;
    if (!kind) return null;
    const selector = kind === "login" ? '#login-form input[name="email"]' : 'main input[name="legal_first_name"]';
    const form = document.querySelector<HTMLInputElement>(selector)?.form;
    if (!form || form.querySelector('button[type="submit"]:disabled')) return null;
    const read = (name: string) => {
      const field = form.elements.namedItem(name);
      return field instanceof HTMLInputElement ? field.value : "";
    };
    const values = kind === "login" ? { email: read("email") } :
      { email: read("email"), firstName: read("legal_first_name"), lastName: read("legal_last_name") };
    return Object.values(values).some(Boolean) ? { kind, href: location.href, values } : null;
  }

  componentDidUpdate(_previous: Props, _state: unknown, draft?: Draft | null) {
    if (draft && draft.href === location.href) {
      try { rememberAuthForm(draft.kind, draft.values); } catch { /* Continue the wallet switch if history is unavailable. */ }
    }
  }

  render() { return null; }
}
