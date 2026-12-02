import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
const mocks = vi.hoisted(() => ({ account: vi.fn(), from: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/account/context", () => ({ getAccountContext: mocks.account }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from: mocks.from, rpc: mocks.rpc }) }));
vi.mock("@/components/support/SupportForm", () => ({ SupportForm: ({ caseId, transactionId, rewardId, deposit, staff }: { caseId?: string; transactionId?: string; rewardId?: string; deposit?: { key: string }; staff?: boolean }) => <div data-testid="support-form" data-case={caseId} data-transaction={transactionId} data-reward={rewardId} data-deposit={deposit?.key} data-staff={String(staff ?? false)}>Message form</div> }));
import SupportPage from "./page";
const caseId = "11111111-1111-4111-8111-111111111111";
const own = "22222222-2222-4222-8222-222222222222";
function query(data: unknown, error: unknown = null, count: number | null = null) {
  const result = { data, error, count };
  const chain = { select: vi.fn(), eq: vi.fn(), neq: vi.fn(), lte: vi.fn(), order: vi.fn(), limit: vi.fn(), range: vi.fn(), maybeSingle: vi.fn(), then: (resolve: (r: unknown) => unknown) => Promise.resolve(result).then(resolve) };
  [chain.select, chain.eq, chain.neq, chain.lte, chain.order, chain.limit, chain.range].forEach(fn => fn.mockReturnValue(chain));
  chain.maybeSingle.mockResolvedValue(result);
  return chain;
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("APP_DATA_ENVIRONMENT", "development-test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://ocgdfnvvjvutevgqzzgj.supabase.co");
  vi.stubEnv("VERCEL_ENV", "preview");
  mocks.account.mockResolvedValue({ userId: own, wallet: { scope: "demo" } });
  mocks.rpc.mockResolvedValue({ data: false });
  mocks.from.mockReturnValue(query([]));
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); });

test("cases waiting for a customer appear first with their last staff reply and exact conversation link", async () => {
  const latestReply = "2026-11-09T17:00:00Z";
  const history = query([
    { id: own, case_number: "DEMO-104", subject: "Newer case", status: "open", updated_at: "2026-11-10T17:00:00Z" },
    { id: caseId, case_number: "DEMO-102", subject: "Missing wallet deposit", status: "awaiting_customer", updated_at: latestReply,
      latest_reply: [{ created_at: latestReply }] },
  ]);
  mocks.from.mockReturnValueOnce(history);
  render(await SupportPage({ searchParams: Promise.resolve({}) }));
  const list = screen.getByRole("heading", { name: "Your support cases" }).parentElement!;
  const links = within(list).getAllByRole("link");
  expect(links[0].textContent).toContain("Missing wallet deposit");
  expect(links[0].getAttribute("href")).toBe(`/support?case=${caseId}#conversation`);
  expect(links[0].querySelector("time")?.dateTime).toBe(latestReply);
  expect(links[0].textContent).toContain("Last Support reply Nov 9, 2026");
  expect(links[1].textContent).toContain("Newer case");
  expect(within(list).getByRole("heading", { name: "Waiting for you" })).toBeTruthy();
  expect(history.eq.mock.calls).toEqual([
    ["customer_id", own], ["latest_reply.event_name", "support.case.staff_replied"],
  ]);
  expect(history.range).toHaveBeenCalledWith(0, 249);
});

test("later pages keep their place in history after accounting for waiting cases", async () => {
  const history = query([
    { id: caseId, case_number: "DEMO-102", subject: "Missing wallet deposit", status: "open", updated_at: "2026-11-08T00:00:00Z" },
    ...Array.from({ length: 50 }, (_, i) => ({ id: `case-${i}`, case_number: `DEMO-${i}`, subject: `Question ${i}`,
      status: i < 3 ? "awaiting_customer" : "open", updated_at: "2026-11-09T00:00:00Z" })),
  ]);
  mocks.from.mockReturnValueOnce(history);
  render(await SupportPage({ searchParams: Promise.resolve({ page: "2" }) }));
  expect(screen.queryByRole("heading", { name: "Waiting for you" })).toBeNull();
  expect(screen.getByRole("link", { name: /Missing wallet deposit.*Open — awaiting review/ })).toBeTruthy();
  expect(history.range).toHaveBeenCalledWith(0, 249);
});

test("sign-in preserves a selected wallet transaction", async () => {
  mocks.account.mockResolvedValue(null);
  render(await SupportPage({ searchParams: Promise.resolve({ transaction: caseId }) }));
  expect(screen.getByRole("link", { name: "Sign in to get help" }).getAttribute("href")).toBe(`/login?next=${encodeURIComponent(`/support?transaction=${caseId}#report-problem`)}`);
  expect(mocks.from).not.toHaveBeenCalled();
});

test.each([
  [{ transaction: caseId, from: "wallet", walletView: "1" }, "#report-problem"],
  [{ deposit: caseId, depositList: "1" }, "#report-problem"],
  [{ rewardId: caseId }, "#report-problem"],
  [{ case: caseId, messages: "2" }, "#conversation"],
] as const)("an unavailable session can retry the exact Support selection (%o)", async (query, hash) => {
  mocks.account.mockResolvedValue("unavailable");
  render(await SupportPage({ searchParams: Promise.resolve(query) }));
  const retry = screen.getByRole("link", { name: "Check account again" }) as HTMLAnchorElement;
  const address = new URL(retry.href);
  expect(address.pathname).toBe("/support");
  expect(Object.fromEntries(address.searchParams)).toEqual(query);
  expect(address.hash).toBe(hash);
  expect(retry.closest("[data-account-session-retry]")?.id).toBe(hash.slice(1));
  expect(screen.queryByRole("link", { name: "Sign in to get help" })).toBeNull();
  expect(mocks.account).toHaveBeenCalledExactlyOnceWith("report");
  expect(mocks.from).not.toHaveBeenCalled();
});

test("a verified session can reach the general form when the linked transaction is unavailable", async () => {
  mocks.from.mockReturnValueOnce(query(null));
  render(await SupportPage({ searchParams: Promise.resolve({ transaction: caseId }) }));
  const recovery = screen.getByRole("link", { name: "Get general support" });
  expect(recovery.getAttribute("href")).toBe("/support#report-problem");
  expect(screen.queryByTestId("support-form")).toBeNull();
});

test.each(["transaction", "rewardId"] as const)("a temporary %s read failure keeps the exact retry", async key => {
  const table = key === "transaction" ? "ledger_entries" : "customer_rewards";
  mocks.from.mockImplementation(name => name === table ? query(null, { code: "57014" }) : query([]));
  render(await SupportPage({ searchParams: Promise.resolve({ [key]: caseId }) }));
  expect(screen.getByRole("alert").textContent).toContain("right now");
  expect(screen.getByRole("link", { name: "Check this record again" }).getAttribute("href")).toBe(`/support?${key}=${caseId}#report-problem`);
  expect(screen.queryByTestId("support-form")).toBeNull();
});

test.each(["account", "reward"])("sign-in keeps the %s help topic", async topic => {
  mocks.account.mockResolvedValue(null);
  render(await SupportPage({ searchParams: Promise.resolve({ topic }) }));
  expect(screen.getByRole("link", { name: "Sign in to get help" }).getAttribute("href"))
    .toBe(`/login?next=${encodeURIComponent(`/support?topic=${topic}#report-problem`)}`);
});

test('sign-in preserves an exact reward support handoff',async()=>{
 mocks.account.mockResolvedValue(null);
 render(await SupportPage({searchParams:Promise.resolve({rewardId:caseId})}));
 expect(screen.getByRole('link',{name:'Sign in to get help'}).getAttribute('href')).toBe(`/login?next=${encodeURIComponent(`/support?rewardId=${caseId}#report-problem`)}`);
 expect(mocks.from).not.toHaveBeenCalled();
});

test.each([
  ["rewardId", "reward"],
  ["deposit", "wallet"],
  ["transaction", "wallet"],
] as const)("signing in from a demo %s opens the matching help form without that wallet's receipt", async (key, topic) => {
  mocks.account.mockResolvedValue({ userId: own, personalDemo: true, wallet: { scope: "demo" } });
  mocks.from.mockImplementation(table => table === "customer_rewards" ? query({ id: caseId }) :
    table === "ledger_entries" ? query({ id: caseId, amount: 1100, entry_type: "DEPOSIT", created_at: "2026-11-30T22:00:00Z" }) : query([]));
  const receipt = { id: own, idempotencyKey: caseId, amount: 1100, currency: "USD", status: "succeeded", reconciliation: "reconciled", created_at: "2026-11-30T22:00:00Z" };
  mocks.rpc.mockImplementation(async name => ({ data: name === "get_demo_funding_requests" ? [receipt] : false }));
  render(await SupportPage({ searchParams: Promise.resolve({ [key]: caseId }) }));
  expect(screen.getByRole("complementary", { name: "This is about" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Sign in to get help" }).getAttribute("href"))
    .toBe("/login?next=" + encodeURIComponent("/support?topic=" + topic + "#report-problem"));
});

test("a demo visitor returns from private reward help to the same fulfillment and shopping search", async () => {
  const shopping = "/browse?q=Dunkin#prize-dunkin-card";
  mocks.account.mockResolvedValue({ userId: own, personalDemo: true, wallet: { scope: "demo" } });
  mocks.from.mockImplementation(table => table === "customer_rewards" ? query({ id: caseId }) : query([]));
  render(await SupportPage({ searchParams: Promise.resolve({ rewardId: caseId, from: "order", details: "1", orderFilter: "fulfilled", rewardBrowse: shopping }) }));
  const back = new URL((screen.getByRole("link", { name: "Back to this reward" }) as HTMLAnchorElement).href);
  expect(back.pathname).toBe("/account/orders");
  expect(Object.fromEntries(back.searchParams)).toEqual({ rewardId: caseId, filter: "fulfilled", details: "1", rewardBrowse: shopping });
  expect(screen.getByRole("link", { name: "Sign in to get help" }).getAttribute("href"))
    .toBe(`/login?next=${encodeURIComponent("/support?topic=reward#report-problem")}`);
});

test('reward prefill authorizes ownership and never uses a wallet transaction',async()=>{
 const reward=query({id:caseId});mocks.from.mockImplementation(table=>table==='customer_rewards'?reward:query([]));
 render(await SupportPage({searchParams:Promise.resolve({rewardId:caseId})}));
 expect(reward.select).toHaveBeenCalledWith('id,created_at');expect(reward.eq.mock.calls).toEqual([['id',caseId],['customer_id',own]]);
 expect(screen.getByTestId('support-form').getAttribute('data-reward')).toBe(caseId);
 expect(screen.getByTestId('support-form').getAttribute('data-transaction')).toBeNull();
 expect(screen.getByText(`Reward reference: ${caseId}`)).toBeTruthy();
 expect(screen.getByRole('link',{name:'Back to this reward'}).getAttribute('href')).toBe(`/account/wallet?rewardId=${caseId}#reward-pass`);
 expect(mocks.from).not.toHaveBeenCalledWith('ledger_entries');
});

test.each([null,{data:null,error:{message:'Unavailable'}}])('a foreign or unavailable reward has no support form (%s)',async failure=>{
 mocks.from.mockImplementation(table=>table==='customer_rewards'?query(null,failure):query([]));
 render(await SupportPage({searchParams:Promise.resolve({rewardId:caseId})}));
 expect(screen.queryByTestId('support-form')).toBeNull();expect(screen.getByRole('alert').textContent).toContain(failure ? 'check this reward right now' : 'reward is unavailable');
 expect(screen.queryByRole('link',{name:'Back to this reward'})).toBeNull();
});

test('a reward cannot silently attach an unrelated transaction',async()=>{
 render(await SupportPage({searchParams:Promise.resolve({rewardId:caseId,transaction:own})}));
 expect(screen.queryByTestId('support-form')).toBeNull();expect(mocks.from).not.toHaveBeenCalled();
});

test("a saved reward receipt shows the exact item's photo, status and date", async () => {
  const title = "Nintendo Switch – OLED Model";
  mocks.account.mockResolvedValue({
    userId: own, wallet: { scope: "demo" }, timezone: "America/New_York",
    activity: { activity: [{ rewardId: caseId, title, image: "/catalog/nintendo-switch-oled.jpg", priceCents: 40000, rewardStatus: "ready", rewardClaimedAt: "2026-11-13T14:00:00Z" }] },
  });
  mocks.from.mockImplementation(table => table === "customer_rewards" ? query({ id: caseId, created_at: "2026-11-12T17:00:00Z" }) : query([]));
  render(await SupportPage({ searchParams: Promise.resolve({ rewardId: caseId, orderFilter: "fulfilled" }) }));
  const receipt = screen.getByRole("complementary", { name: "This is about" });
  expect(receipt.querySelector("img")?.getAttribute("src")).toContain("nintendo-switch-oled.jpg");
  expect(screen.getByRole("heading", { name: title })).toBeTruthy();
  expect(screen.getByText("Ready to use")).toBeTruthy();
  expect(screen.getByText("Nov 12, 2026, 12:00 PM EST")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Back to this reward" }).getAttribute("href")).toBe(`/account/wallet?rewardId=${caseId}&orderFilter=fulfilled#reward-pass`);
});

test("a deposit report uses the account's exact receipt and keeps a direct wallet return", async () => {
  const deposit = { id: own, idempotencyKey: caseId, amount: 7300, currency: "USD", status: "processing", reconciliation: "discrepancy", created_at: "2026-11-12T12:00:00Z" };
  mocks.rpc.mockImplementation(async name => ({ data: name === "get_demo_funding_requests" ? [deposit] : false }));
  render(await SupportPage({ searchParams: Promise.resolve({ deposit: caseId }) }));
  expect(screen.getByTestId("support-form").getAttribute("data-deposit")).toBe(caseId);
  expect(screen.getByText("$73 USD")).toBeTruthy();
  expect(screen.getByText("Needs review")).toBeTruthy();
  expect(screen.getByText(`Deposit reference: ${own}`)).toBeTruthy();
  expect(screen.getByRole("link", { name: "Back to this deposit" }).getAttribute("href")).toBe(`/account/wallet?view=history&deposit=${caseId}#purchase-deposit`);
});

test("Support returns a verified checkout deposit to the original offer and selection", async () => {
  const deposit = { id: own, idempotencyKey: caseId, amount: 7300, currency: "USD", status: "processing", reconciliation: "discrepancy", created_at: "2026-11-12T12:00:00Z" };
  const entry = "ent_11111111111111111111111111111111";
  const checkoutReturn = `/account/purchase-options/playstation-5-slim?option=${entry}&resume=wallet&choice=${own}`;
  mocks.rpc.mockImplementation(async name => ({ data: name === "get_demo_funding_requests" ? [deposit] : false }));
  render(await SupportPage({ searchParams: Promise.resolve({ deposit: caseId, checkoutReturn }) }));
  expect(screen.getByRole("link", { name: "Back to this deposit" }).getAttribute("href"))
    .toBe(`/account/wallet?view=history&from=playstation-5-slim&entry=${entry}&choice=${own}&deposit=${caseId}#purchase-deposit`);
});

test("a receipt missing from the signed-in account cannot open a linked deposit report", async () => {
  mocks.rpc.mockImplementation(async name => ({ data: name === "get_demo_funding_requests" ? [] : false }));
  render(await SupportPage({ searchParams: Promise.resolve({ deposit: caseId }) }));
  expect(screen.getByRole("alert").textContent).toContain("couldn’t verify that deposit");
  expect(screen.queryByTestId("support-form")).toBeNull();
  expect(screen.queryByRole("link", { name: "Back to this deposit" })).toBeNull();
});

test("sign-in preserves the deposit report destination", async () => {
  mocks.account.mockResolvedValue(null);
  render(await SupportPage({ searchParams: Promise.resolve({ deposit: caseId }) }));
  expect(screen.getByRole("link", { name: "Sign in to get help" }).getAttribute("href")).toBe(`/login?next=${encodeURIComponent(`/support?deposit=${caseId}#report-problem`)}`);
});
test("an ordinary customer cannot open the private inbox", async () => {
  render(await SupportPage({ searchParams: Promise.resolve({ view: "inbox" }) }));
  expect(screen.getByRole("alert").textContent).toContain("not available");
  expect(mocks.from).not.toHaveBeenCalled();
});
test("foreign transaction fails closed instead of rendering a misleading linked form", async () => {
  const ledger = query(null);
  mocks.from.mockImplementation(table => table === "ledger_entries" ? ledger : query([]));
  render(await SupportPage({ searchParams: Promise.resolve({ transaction: caseId }) }));
  expect(ledger.eq).toHaveBeenCalledWith("customer_id", own);
  expect(ledger.eq).not.toHaveBeenCalledWith("wallet_scope", expect.anything());
  expect(screen.queryByTestId("support-form")).toBeNull();
  expect(mocks.from).not.toHaveBeenCalledWith("customer_orders");
  expect(screen.getByRole("alert").textContent).toContain("transaction is unavailable");
});
test("authorized Ledger read uses only customer-readable columns and renders the linked form", async () => {
  const ledger = query({ id: caseId, amount: 100, created_at: "2026-09-21T12:00:00Z", entry_type: "DEPOSIT", source_event: "funding-event" });
  mocks.from.mockImplementation(table => table === "ledger_entries" ? ledger : query([]));
  render(await SupportPage({ searchParams: Promise.resolve({ transaction: caseId }) }));
  expect(ledger.select).toHaveBeenCalledWith("id,amount,created_at,entry_type,source_event,related_pool_id,related_entry_id");
  expect(ledger.eq.mock.calls).toEqual([["id", caseId], ["customer_id", own]]);
  expect(screen.getByTestId("support-form").getAttribute("data-transaction")).toBe(caseId);
  expect(screen.getByRole("complementary", { name: "This is about" }).textContent).toContain("+$1");
  expect(screen.getByRole("heading", { name: "Funds added" })).toBeTruthy();
  expect(screen.getByText("Posted")).toBeTruthy();
  expect(mocks.from).not.toHaveBeenCalledWith("customer_orders");
  expect(screen.queryByRole("link", { name: "Back to this order" })).toBeNull();
});

test("a reservation receipt uses the exact owner-scoped entry request for the product photo", async () => {
  const ledger = query({ id: caseId, amount: -100, created_at: "2026-11-06T17:46:00Z", entry_type: "ENTRY_HOLD", source_event: `entry_request_${caseId}_ENTRY_HOLD` });
  const request = query({ offering_slug: "nintendo-switch" });
  mocks.from.mockImplementation(table => table === "ledger_entries" ? ledger : table === "entry_requests" ? request : query([]));
  render(await SupportPage({ searchParams: Promise.resolve({ transaction: caseId }) }));
  expect(request.eq.mock.calls).toEqual([["id", caseId], ["customer_id", own]]);
  const receipt = screen.getByRole("complementary", { name: "This is about" });
  expect(receipt.querySelector("img")?.getAttribute("src")).toContain("nintendo-switch-oled.jpg");
  expect(screen.getByText("Entry reservation")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Back to this transaction" }).getAttribute("href")).toBe(`/account/wallet?view=history&transaction=${caseId}#transaction-${caseId}`);
});

test("a wallet report carries the return marker without exposing the search or dates", async () => {
  const ledger = query({ id: caseId, amount: 100, created_at: "2026-09-21T12:00:00Z", entry_type: "DEPOSIT", source_event: "funding-event" });
  mocks.from.mockImplementation(table => table === "ledger_entries" ? ledger : query([]));
  render(await SupportPage({ searchParams: Promise.resolve({ transaction: caseId, walletView: "1" }) }));
  expect(screen.getByRole("link", { name: "Back to this transaction" }).getAttribute("href"))
    .toBe(`/account/wallet?view=history&transaction=${caseId}&walletView=1#transaction-${caseId}`);
});

test.each(["matched", "archived", "unavailable"] as const)("a purchase report keeps the exact charge when its order is %s", async state => {
  const title = "Nintendo Switch – OLED Model";
  const orders = ["ord_first", "ord_second"].map((orderNumber, index) => ({ orderNumber, rewardId: index ? own : caseId, title, image: "/catalog/nintendo-switch-oled.jpg", status: "fulfilled" }));
  mocks.account.mockResolvedValue({ userId: own, wallet: { scope: "demo" }, timezone: "America/New_York", orders: { orders } });
  const ledger = query({ id: caseId, amount: -39900, created_at: "2026-11-06T17:46:00Z", entry_type: "PURCHASE_DEBIT", source_event: "second-checkout" });
  const order = query(state === "unavailable" ? null : { order_number: state === "matched" ? "ord_second" : "ord_archived" },
    state === "unavailable" ? { message: "Unavailable" } : null);
  mocks.from.mockImplementation(table => table === "ledger_entries" ? ledger : table === "customer_orders" ? order : query([]));
  render(await SupportPage({ searchParams: Promise.resolve({ transaction: caseId }) }));
  expect(order.eq.mock.calls).toEqual([["customer_id", own], ["provider_event_id", "second-checkout"]]);
  expect(screen.getByTestId("support-form").getAttribute("data-transaction")).toBe(caseId);
  expect(screen.getByText(/-\$399/)).toBeTruthy();
  expect(screen.getByText(/Nov 6, 2026, 12:46 PM EST/)).toBeTruthy();
  const back = screen.queryByRole("link", { name: "Back to this order" });
  if (state === "matched") {
    expect(screen.getByText(title)).toBeTruthy();
    expect(screen.getByText("Card issued")).toBeTruthy();
    expect(document.querySelector("#report-problem img")?.getAttribute("width")).toBe("36");
    expect(back?.getAttribute("href")).toBe("/account/orders?order=ord_second#order-ord_second");
    expect(back?.hasAttribute("data-demo-return-order-reward")).toBe(false);
    cleanup();
    render(await SupportPage({ searchParams: Promise.resolve({ transaction: caseId, from: "order", details: "1" }) }));
    expect(screen.getByRole("link", { name: "Back to this order" }).getAttribute("data-demo-return-order-reward")).toBe(own);
    cleanup();
    render(await SupportPage({ searchParams: Promise.resolve({ transaction: caseId, from: "wallet" }) }));
    expect(screen.getByText(title)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to this transaction" }).getAttribute("href"))
      .toBe(`/account/wallet?view=history&transaction=${caseId}#transaction-${caseId}`);
  } else {
    expect(screen.queryByText(title)).toBeNull();
    expect(back).toBeNull();
  }
});

test.each([
  ["2026-01-15T17:00:00Z", "12:00 PM EST"],
  ["2026-07-15T16:00:00Z", "12:00 PM EDT"],
])("support transaction dates use the account zone and daylight-saving label for %s", async (created_at, expected) => {
  mocks.account.mockResolvedValue({ userId: own, wallet: { scope: "demo" }, timezone: "America/New_York" });
  mocks.from.mockImplementation(table => table === "ledger_entries" ? query({ id: caseId, amount: -100, created_at }) : query([]));
  render(await SupportPage({ searchParams: Promise.resolve({ transaction: caseId }) }));
  expect(screen.getByRole("complementary", { name: "This is about" }).textContent).toContain(expected);
  expect(screen.queryByText(/America\/New_York/)).toBeNull();
});

test("a reopened support case uses its saved filter and exact checkout to return to the order", async () => {
  const order = { orderNumber: "ord_second" };
  const savedCase = { id: caseId, case_number: "sup_test", subject: "Purchase question", status: "open", customer_id: own, ledger_entry_id: caseId };
  const opening = { body: "Transaction opened from: order:payment\n\nMy checkout question" };
  mocks.account.mockResolvedValue({ userId: own, wallet: { scope: "demo" }, timezone: "America/New_York", orders: { orders: [order] } });
  mocks.rpc.mockImplementation(async name => ({ data: name === "get_support_case_transaction"
    ? { id: caseId, entry_type: "PURCHASE_DEBIT", amount: -39900, created_at: "2026-11-06T17:46:00Z" } : false }));
  const ledger = query({ source_event: "second-checkout" });
  const orderRead = query({ order_number: order.orderNumber });
  const events = query([]);
  events.maybeSingle.mockResolvedValue({ data: opening });
  mocks.from.mockImplementation(table => table === "support_cases" ? query(savedCase)
    : table === "ledger_entries" ? ledger : table === "customer_orders" ? orderRead
    : events);
  render(await SupportPage({ searchParams: Promise.resolve({ case: caseId }) }));
  expect(ledger.eq.mock.calls).toEqual([["customer_id", own], ["id", caseId]]);
  expect(orderRead.eq.mock.calls).toEqual([["customer_id", own], ["provider_event_id", "second-checkout"]]);
  expect(screen.getByRole("link", { name: "Back to this order" }).getAttribute("href"))
    .toBe("/account/orders?order=ord_second&filter=payment#order-ord_second");
  expect(screen.queryByRole("link", { name: "Back to this transaction" })).toBeNull();
});
test("a non-demo or unavailable wallet cannot prefill a demo support transaction", async () => {
  mocks.account.mockResolvedValue({ userId: own, wallet: { scope: "production" } });
  render(await SupportPage({ searchParams: Promise.resolve({ transaction: caseId }) }));
  expect(mocks.from).not.toHaveBeenCalledWith("ledger_entries");
  expect(screen.queryByTestId("support-form")).toBeNull();
});
test("case list always has an explicit owner filter outside the staff inbox", async () => {
  mocks.rpc.mockResolvedValue({ data: true });
  const cases = query(Array.from({ length: 51 }, (_, i) => ({ id: `case-${i}`, case_number: `sup_${i}`, subject: `Question ${i}`, status: "open", updated_at: new Date(1794000000000 - i * 1000).toISOString() })));
  mocks.from.mockReturnValueOnce(cases).mockReturnValueOnce(query([], null, 0));
  render(await SupportPage({ searchParams: Promise.resolve({}) }));
  expect(cases.eq).toHaveBeenCalledWith("customer_id", own);
  expect(cases.range).toHaveBeenCalledWith(0, 249);
  expect(screen.getByRole("link", { name: "Older cases →" }).getAttribute("href")).toBe("/support?page=2#case-list");
  expect(screen.queryByText("Question 50")).toBeNull();
  expect(screen.getByRole("link", { name: "My support cases" }).getAttribute("href")).toBe("/support#case-list");
  expect(document.getElementById("case-list")).not.toBeNull();
  expect(screen.getByRole("link", { name: "Wallet history" }).getAttribute("href")).toBe("/account/wallet?view=history&panel=transactions#transactions");
  expect(screen.getByRole("link", { name: "Quick answers" }).getAttribute("href")).toBe("/faq#faq-intro");
});
test("the latest conversation page loads newest messages then displays them chronologically", async () => {
  const events = query([
    { id: "newer", actor_kind: "staff", body: "Newest support answer", created_at: "2026-09-21T12:01:00Z" },
    { id: "older", actor_kind: "customer", body: "Original customer message", created_at: "2026-09-21T12:00:00Z" },
  ]);
  mocks.from.mockImplementation(table => table === "support_cases" ? query({ id: caseId, case_number: "sup_test", subject: "Funding question", status: "awaiting_customer", customer_id: own }) : events);
  render(await SupportPage({ searchParams: Promise.resolve({ case: caseId }) }));
  expect(events.order).toHaveBeenCalledWith("created_at", { ascending: false });
  expect(screen.getAllByRole("listitem")[0].textContent).toContain("Original customer message");
  expect(screen.getAllByRole("listitem")[1].textContent).toContain("Newest support answer");
  expect(screen.getByTestId("support-form").getAttribute("data-staff")).toBe("false");
});

test("conversation dates retain an international account's time zone without technical region labels", async () => {
  mocks.account.mockResolvedValue({ userId: own, wallet: { scope: "demo" }, timezone: "Asia/Tokyo" });
  mocks.from.mockImplementation(table => table === "support_cases"
    ? query({ id: caseId, case_number: "sup_test", subject: "Funding question", status: "open", customer_id: own })
    : query([{ id: "message", actor_kind: "customer", body: "My question", created_at: "2026-01-15T17:00:00Z" }]));
  render(await SupportPage({ searchParams: Promise.resolve({ case: caseId }) }));
  expect(screen.getAllByRole("listitem")[0].textContent).toContain("Jan 16, 2026, 2:00 AM GMT+9");
  expect(screen.queryByText(/Asia\/Tokyo/)).toBeNull();
});
test("older conversation pages can navigate back without hiding the latest reply behind a limit", async () => {
  const events = query([{ id: "older-reply", actor_kind: "staff", body: "Previous update", status: "open", created_at: "2026-11-19T12:00:00Z" }]);
  mocks.from.mockImplementation(table => table === "support_cases" ? query({ id: caseId, case_number: "sup_test", subject: "Funding question", status: "open", customer_id: own }) : events);
  render(await SupportPage({ searchParams: Promise.resolve({ case: caseId, messages: "2" }) }));
  expect(events.range).toHaveBeenCalledWith(50, 100);
  expect(screen.getByRole("link", { name: /Return to the latest messages/ }).getAttribute("href")).toBe(`/support?case=${caseId}#conversation`);
});
test("an obsolete empty conversation page returns to the latest replies", async () => {
  const events = query([]);
  mocks.from.mockImplementation(table => table === "support_cases" ? query({ id: caseId, case_number: "sup_test", subject: "Funding question", status: "open", customer_id: own }) : events);
  await expect(SupportPage({ searchParams: Promise.resolve({ case: caseId, messages: "99" }) }))
    .rejects.toMatchObject({ digest: expect.stringContaining(`/support?case=${caseId}#conversation`) });
});

test("a missing or unauthorized case never produces a reply form", async () => {
  mocks.from.mockReturnValue(query(null));
  render(await SupportPage({ searchParams: Promise.resolve({ case: caseId }) }));
  expect(screen.getByRole("alert").textContent).toContain("case is unavailable");
  expect(screen.queryByTestId("support-form")).toBeNull();
});
