import { beforeEach, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: vi.fn(), rpc: vi.fn(), device: vi.fn(), membership: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/preview/environment", () => ({ isPreviewDataEnvironment: () => true }));
vi.mock("@/lib/personal-demo/shopper", () => ({
  createClient: async () => ({ auth: { getUser: mocks.user }, rpc: mocks.rpc }),
}));
vi.mock("@/lib/personal-demo/server", () => ({
  deviceFromBrowser: mocks.device,
  demoCommand: mocks.membership,
}));

import { clearOwnDemoEntries, previewDemoEntryReset } from "./demo-entry-reset-actions";
import { previewAllDemoActivityReset, resetAllDemoActivity } from "./demo-activity-reset-actions";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.user.mockResolvedValue({ data: { user: {
    id: "shared-owner",
    email_confirmed_at: "2026-11-28T12:00:00Z",
    app_metadata: { personal_demo: true },
  } } });
  mocks.device.mockResolvedValue("demo-device");
});

test.each([
  { subject: "shared-owner", guest: true },
  { subject: "different-owner", guest: false },
  null,
])("requires owner membership for both reset review and confirmation (%j)", async (membership) => {
  mocks.membership.mockResolvedValue(membership);
  await expect(previewAllDemoActivityReset()).resolves.toMatchObject({ status: "error", message: expect.stringContaining("Only the demo owner") });
  await expect(resetAllDemoActivity(0, 0, "valid_request_key")).resolves.toMatchObject({ status: "error", message: expect.stringContaining("Only the demo owner") });
  await expect(previewDemoEntryReset()).resolves.toMatchObject({ status: "error", message: expect.stringContaining("Only the demo owner") });
  await expect(clearOwnDemoEntries(3, "valid_request_key", "a".repeat(64))).resolves.toMatchObject({ status: "error", message: expect.stringContaining("Only the demo owner") });
  expect(mocks.rpc).not.toHaveBeenCalled();
});
