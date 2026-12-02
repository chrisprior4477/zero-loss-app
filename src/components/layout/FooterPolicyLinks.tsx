"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { policyHref } from "@/lib/auth/registration-policy";
import type { NavLink } from "@/lib/navigation";
import { rememberAuthForm, signupContactFields } from "@/components/auth/form-history-handoff";
import { usePersonalDemoSession } from "./PersonalDemoSession";

type Props = { links: NavLink[]; className: string };

function PolicyLinks({ links, className, privateReading = false, onNavigate }: Props & { privateReading?: boolean; onNavigate?: () => void }) {
  return links.map(({ href, label }) => (
    <li key={href}><Link href={policyHref(href, privateReading)} data-footer-return className={className} onNavigate={onNavigate}>{label}</Link></li>
  ));
}

function DemoPolicyLinks(props: Props) {
  const path = usePathname();
  const query = useSearchParams();
  const privateReading = path === "/signup" ||
    (query.get("from") === "signup" && (path === "/free-entry" || props.links.some(link => link.href === path)));
  function rememberSignup() {
    const form = document.querySelector<HTMLInputElement>('main input[name="legal_first_name"]')?.form;
    if (!form) return;
    try { rememberAuthForm("signup", signupContactFields(form), { revisit: true }); } catch { /* The policy remains available without browser history. */ }
  }
  return <PolicyLinks {...props} privateReading={privateReading} onNavigate={path === "/signup" ? rememberSignup : undefined} />;
}

export function FooterPolicyLinks(props: Props) {
  const personalDemo = usePersonalDemoSession();
  const publicLinks = <PolicyLinks {...props} />;
  return personalDemo ? <Suspense fallback={publicLinks}><DemoPolicyLinks {...props} /></Suspense> : publicLinks;
}
