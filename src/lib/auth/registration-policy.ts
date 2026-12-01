export type PolicyPageQuery = { searchParams: Promise<{ from?: string | string[] }> };

/** A policy opened from a private sign-up form stays readable while the shared room moves. */
export function policyHref(path: string, fromSignup: boolean) {
  if (!fromSignup) return path;
  const url = new URL(path, "https://zeroloss.local");
  url.searchParams.set("from", "signup");
  return url.pathname + url.search + url.hash;
}
