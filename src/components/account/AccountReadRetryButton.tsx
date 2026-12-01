"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

export function AccountReadRetryButton({ label, className, id }: { label: string; className?: string; id?: string }) {
  const router = useRouter();
  const [retrying, startTransition] = useTransition();

  return <button type="button" id={id} className={className} aria-disabled={retrying || undefined} onClick={() => {
    if (!retrying) startTransition(() => router.refresh());
  }}>
    {retrying ? "Trying again…" : label}
  </button>;
}
