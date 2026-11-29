import "server-only";
import { demoCommand, deviceFromBrowser } from "@/lib/personal-demo/server";
import { createClient } from "@/lib/personal-demo/shopper";
import { isPreviewDataEnvironment } from "@/lib/preview/environment";
import { parseWalletSnapshot } from "@/lib/wallet/snapshot";

export async function authorizedDemoWallet(kind: "balance" | "history") {
  if (!isPreviewDataEnvironment()) throw new Error(`Demo ${kind} reset is unavailable here.`);
  const db = await createClient();
  const { data: { user }, error: authError } = await db.auth.getUser();
  if (authError || !user?.email_confirmed_at) throw new Error("Sign in to your confirmed demo account.");
  if (user.app_metadata?.personal_demo === true) {
    const device = await deviceFromBrowser();
    const membership = device ? await demoCommand(device, "state") : null;
    if (membership?.guest !== false || membership.subject !== user.id) {
      throw new Error("Only the demo owner can reset the shared wallet or its history.");
    }
  }
  const { data, error } = await db.rpc("get_wallet_snapshot");
  if (error) throw new Error("Your wallet is temporarily unavailable.");
  const wallet = parseWalletSnapshot(data);
  if (wallet.scope !== "demo" || !wallet.fundingAvailable || wallet.walletAccountId === null) {
    throw new Error(`Demo ${kind} reset is unavailable for this wallet.`);
  }
  return { db, userId: user.id, balanceCents: wallet.balanceCents };
}
