import { afterEach, beforeEach, expect, test, vi } from "vitest";
const mocks = vi.hoisted(() => ({ getUser: vi.fn(), from: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn(), snapshot: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({
  auth: { getUser: mocks.getUser }, from: mocks.from, rpc: mocks.rpc,
  storage: { from: () => ({ getPublicUrl: (path: string) => ({ data: { publicUrl: `/saved/${path}` } }) }) },
}) }));
vi.mock("@/lib/wallet/balance", () => ({ getWalletSnapshot: mocks.snapshot }));
import { getAccountContext } from "./context";
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("APP_DATA_ENVIRONMENT", "development-test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://ocgdfnvvjvutevgqzzgj.supabase.co");
  vi.stubEnv("VERCEL_ENV", "preview");
  mocks.getUser.mockResolvedValue({ data: { user: { id: "own-account", email: "Case@example.test", email_confirmed_at: "2026-09-14", created_at: "2025-03-14T10:00:00Z", last_sign_in_at: "2026-09-16T14:24:00Z", phone: "+15551234821" } } });
  mocks.rpc.mockImplementation(async (name: string) => name === "ensure_preview_customer"
    ? { data: { walletAccountId: "99999999-9999-4999-8999-999999999999", scope: "demo", fundingAvailable: true } }
    : { data: [] });
  mocks.from.mockReturnValue({ select: () => ({ eq: mocks.eq }) });
  mocks.eq.mockReturnValue({ maybeSingle: mocks.maybeSingle });
  mocks.maybeSingle.mockResolvedValue({ data: { display_name: "McDonald", legal_first_name: "lowercase", legal_last_name: "de la Cruz", date_of_birth: "1990-01-01", preferred_locale: "en-US", timezone: "America/New_York", avatar_reference: "photo.webp", show_photo_in_menu: false, show_photo_to_crew: true, phone_number: "(910) 555-0147", address_line_1: "125 Market Street", address_line_2: "Unit 4", city: "Wilmington", region: "NC", postal_code: "28401", country: "United States", extra_entry_explainer_acknowledged_at: "2026-09-18T15:00:00Z" } });
  mocks.snapshot.mockResolvedValue({ balanceCents: 0, transactionCount: 0, scope: "demo", fundingAvailable: true });
});
afterEach(() => vi.unstubAllEnvs());
test("reads only own profile and snapshot; normal permission never receives fixtures", async () => {
  const account = await getAccountContext();
  expect(mocks.rpc).toHaveBeenCalledWith("ensure_preview_customer");
  expect(mocks.from).toHaveBeenCalledWith("customer_profiles");
  expect(mocks.eq).toHaveBeenCalledWith("customer_id", "own-account");
  expect(mocks.snapshot).toHaveBeenCalledWith("own-account");
  expect(mocks.rpc).toHaveBeenCalledWith("get_account_activity");
  expect(mocks.rpc).toHaveBeenCalledWith("get_account_orders");
  expect(account).toMatchObject({ displayName: "McDonald", legalFirstName: "lowercase", legalLastName: "de la Cruz", dateOfBirth: "1990-01-01", email: "Case@example.test", memberSince: "2025-03-14T10:00:00Z", lastSignInAt: "2026-09-16T14:24:00Z", phone: "(910) 555-0147", addressLine1: "125 Market Street", city: "Wilmington", region: "NC", postalCode: "28401", country: "United States", extraEntryExplainerAcknowledged: true, avatarUrl: "/saved/photo.webp", showPhotoInMenu: false, showPhotoToCrew: true, balanceLabel: "$0.00", fundingEnabled: true, activity: { activity: [], activeCount: 0, isPreview: true, source: "customer-empty" }, orders: { source: "customer-empty", orders: [] } });
});
test("ordinary account context never substitutes hardcoded activity for ledger data", async () => {
  mocks.snapshot.mockResolvedValue({ balanceCents: 2500, transactionCount: 1, scope: "demo" });
  const account = await getAccountContext();
  expect(account?.activity).toMatchObject({ activity: [], activeCount: 0, isPreview: true, source: "customer-empty" });
  expect(account?.wallet?.scope).toBe("demo");
  expect(account?.balanceLabel).toBe("$25");
  // Mock client intentionally has no rpc(), insert(), update() or delete().
  // The context cannot enroll the user or write any wallet/activity records.
});
test("snapshot failure stays unavailable and never receives visual examples", async () => {
  mocks.snapshot.mockRejectedValue(new Error("database offline"));
  const account = await getAccountContext();
  expect(account?.wallet).toBeNull();
  expect(account?.balanceLabel).toBe("Unavailable");
});
test("a failed profile read does not masquerade as saved fields or hide the signed-in wallet", async () => {
  mocks.maybeSingle
    .mockResolvedValueOnce({ data: null, error: { code: "503" } })
    .mockRejectedValueOnce(new Error("Connection interrupted"))
    .mockResolvedValueOnce({ data: null, error: null });
  for (let attempt = 0; attempt < 3; attempt++) {
    const account = await getAccountContext();
    expect(account?.profileSavedFields).toBeUndefined();
    expect(account?.extraEntryExplainerAcknowledged).toBeUndefined();
    expect(account?.userId).toBe("own-account");
    expect(account?.balanceLabel).toBe("$0.00");
  }
  mocks.maybeSingle.mockResolvedValueOnce({ data: { display_name: "Jamie", city: null }, error: null });
  expect((await getAccountContext())?.profileSavedFields).toMatchObject({ display_name: "Jamie", city: null });
});
test("provisioning failure stays unavailable and never reports zero", async () => {
  mocks.rpc.mockResolvedValue({ error: { code: "XX000", message: "database unavailable" } });
  const account = await getAccountContext();
  expect(account?.wallet).toBeNull();
  expect(account?.balanceLabel).toBe("Unavailable");
  expect(mocks.snapshot).not.toHaveBeenCalled();
});
test("invalid authentication stops before any profile, balance or capability read", async () => {
  mocks.getUser.mockResolvedValue({ error: new Error("expired"), data: { user: null } });
  expect(await getAccountContext()).toBeNull();
  expect(mocks.from).not.toHaveBeenCalled();
  expect(mocks.snapshot).not.toHaveBeenCalled();
});

test("a saved UAE address without a postal code keeps its local zone after reload", async () => {
  mocks.maybeSingle.mockResolvedValueOnce({data:{address_line_1:"1 Example Street",city:null,region:"Dubai",postal_code:null,country:"United Arab Emirates",timezone:"Asia/Dubai"}});
  expect((await getAccountContext())?.timezone).toBe("Asia/Dubai");
});

test("loads each saved screen-size preference independently, with Classic wider-screen defaults", async () => {
  mocks.maybeSingle.mockResolvedValueOnce({ data: { menu_layout: "home-ending-search", mobile_logo_size: 25 } });
  expect(await getAccountContext()).toMatchObject({ menuLayout: "home-ending-search", tabletMenuLayout: "classic", desktopMenuLayout: "classic", mobileLogoSize: 25 });
  mocks.maybeSingle.mockResolvedValueOnce({ data: { menu_layout: "ending-search", tablet_menu_layout: "search-down", desktop_menu_layout: "search-over" } });
  expect(await getAccountContext()).toMatchObject({ menuLayout: "ending-search", tabletMenuLayout: "search-down", desktopMenuLayout: "search-over" });
});
