import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { isPreviewDataEnvironment } from "@/lib/preview/environment";
import { parseAvailabilityReport } from "./availability";

// Counts are public for every shopper, including while a demo wallet reconnects.
// The RPC is an uncached POST; React deduplicates it only inside this request.
export const getOfferingAvailabilityReport = cache(async () => {
  if (!isPreviewDataEnvironment()) return parseAvailabilityReport(null);
  try {
    const db = await createClient();
    const { data, error } = await db.rpc("get_preview_offering_availability");
    return parseAvailabilityReport(error ? null : data);
  } catch {
    return parseAvailabilityReport(null);
  }
});

export const getOfferingAvailability = cache(async () => (await getOfferingAvailabilityReport()).snapshot);
