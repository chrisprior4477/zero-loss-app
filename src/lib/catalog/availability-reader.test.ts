import { expect, test, vi } from "vitest";
import { getOfferingAvailabilityReport } from "./availability-reader";

const clients = vi.hoisted(() => ({ rpc: vi.fn(), shopper: vi.fn() }));
vi.mock("@/lib/preview/environment", () => ({ isPreviewDataEnvironment: () => true }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc: clients.rpc }) }));
vi.mock("@/lib/personal-demo/shopper", () => ({ createClient: clients.shopper }));

test("public prize counts stay available while the demo wallet is reconnecting", async () => {
  clients.shopper.mockRejectedValue(new Error("Demo session unavailable"));
  const row = { slug: "sony-card", capacity: 300, sold: 75, remaining: 225, entryPriceCents: 100, repeatableScenario: false };
  clients.rpc.mockResolvedValue({ data: [row], error: null });
  expect((await getOfferingAvailabilityReport()).snapshot?.[row.slug]).toEqual(row);
  expect(clients.rpc).toHaveBeenCalledWith("get_preview_offering_availability");
  expect(clients.shopper).not.toHaveBeenCalled();
});
