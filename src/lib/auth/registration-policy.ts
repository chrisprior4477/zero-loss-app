export type PolicyPageQuery = { searchParams: Promise<{ from?: string | string[] }> };

/** A policy opened from a private sign-up form stays readable while the shared room moves. */
export function policyHref(path: string, fromSignup: boolean) {
  return fromSignup ? path + "?from=signup" : path;
}
