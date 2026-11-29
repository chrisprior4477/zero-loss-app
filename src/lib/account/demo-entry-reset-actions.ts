"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/personal-demo/shopper";
import { demoCommand, deviceFromBrowser } from "@/lib/personal-demo/server";
import { isPreviewDataEnvironment } from "@/lib/preview/environment";
import { parseWalletSnapshot } from "@/lib/wallet/snapshot";

type Preview = { status: "ready"; entryCount: number; revision: string } | { status: "error"; message: string };
type Result = { status: "succeeded"; clearedCount: number } | { status: "error"; message: string; stale?: boolean };

async function authorizedDemoAccount() {
  if (!isPreviewDataEnvironment()) throw new Error("Demo entry reset is unavailable here.");
  const db = await createClient();
  const { data: { user }, error: authError } = await db.auth.getUser();
  if (authError || !user?.email_confirmed_at) throw new Error("Sign in to your confirmed demo account.");
  if (user.app_metadata?.personal_demo === true) {
    const device = await deviceFromBrowser();
    const membership = device ? await demoCommand(device, "state") : null;
    if (membership?.guest !== false || membership.subject !== user.id) {
      throw new Error("Only the demo owner can clear entries for everyone in this demo.");
    }
  }
  const { data, error } = await db.rpc("get_wallet_snapshot");
  if (error) throw new Error("Your demo wallet is temporarily unavailable.");
  const wallet = parseWalletSnapshot(data);
  if (wallet.scope !== "demo" || !wallet.fundingAvailable || wallet.walletAccountId === null) {
    throw new Error("Demo entry reset is unavailable for this account.");
  }
  return db;
}

export async function previewDemoEntryReset(): Promise<Preview> {
  try {
    const db = await authorizedDemoAccount();
    const { data, error } = await db.rpc("get_demo_entry_reset_preview");
    if (error) throw new Error("Your demo entries could not be checked. Please try again.");
    if (data?.pending === true) return { status: "error", message: "Wait for your pending entry countdown to finish, then try again." };
    const entryCount = Number(data?.entryCount);
    if (!Number.isSafeInteger(entryCount) || entryCount < 0) throw new Error("Your demo entry count could not be verified.");
    if (typeof data?.revision !== "string" || !/^[0-9a-f]{64}$/.test(data.revision)) throw new Error("Your demo entry list could not be verified.");
    return { status: "ready", entryCount, revision: data.revision };
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Unable to check demo entries." };
  }
}

export async function checkDemoEntryReset(requestKey: string): Promise<
  { status: "checked"; clearedCount: number | null; currentCount: number | null } | { status: "error"; message: string }
> {
  const unavailable = { status: "error", message: "We couldn’t verify this reset yet. Check again before clearing entries." } as const;
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(requestKey)) return unavailable;
  try {
    const db = await authorizedDemoAccount();
    const [receipt, current] = await Promise.all([
      db.from("demo_entry_reset_events").select("entry_count").eq("request_key", requestKey).maybeSingle(),
      db.rpc("get_demo_entry_reset_preview"),
    ]);
    if (receipt.error) return unavailable;
    const clearedCount = receipt.data?.entry_count ?? null;
    if (clearedCount !== null && (!Number.isSafeInteger(clearedCount) || clearedCount < 0)) return unavailable;
    const count = current.data?.entryCount;
    const currentCount = !current.error && Number.isSafeInteger(count) && count >= 0 ? count : null;
    return { status: "checked", clearedCount, currentCount };
  } catch { return unavailable; }
}

export async function clearOwnDemoEntries(expectedCount: number, requestKey: string, revision: string): Promise<Result> {
  if (!Number.isSafeInteger(expectedCount) || expectedCount < 1 || !/^[0-9a-f]{64}$/.test(revision) || !/^[A-Za-z0-9_-]{16,128}$/.test(requestKey)) {
    return { status: "error", message: "Invalid reset request. Please try again." };
  }
  try {
    const db = await authorizedDemoAccount();
    const { data, error } = await db.rpc("clear_own_demo_entries", {
      p_expected_count: expectedCount,
      p_request_key: requestKey,
      p_expected_revision: revision,
    });
    if (error) return { status: "error", stale: error.code === "40001", message: ["P0001", "40001"].includes(error.code)
      ? error.message
      : "Your demo entries could not be cleared. Refresh and try again." };
    const clearedCount = Number(data?.clearedCount);
    if (!Number.isSafeInteger(clearedCount) || clearedCount < 0) {
      return { status: "error", message: "The reset result could not be verified. Refresh My Activity." };
    }
    revalidatePath("/", "layout");
    return { status: "succeeded", clearedCount };
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Your demo entries could not be cleared." };
  }
}
