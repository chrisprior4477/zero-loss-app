import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { RewardClaimControl } from "./RewardClaimControl";

import { PersonalDemoSession } from "@/components/layout/PersonalDemoSession";

const mocks = vi.hoisted(() => ({ claimReward: vi.fn(), refresh: vi.fn(), begin: vi.fn(), skip: vi.fn() }));
vi.mock("@/lib/identity/demo-verification-actions", () => ({ beginDemoVerification: mocks.begin, skipDemoVerificationForPresentation: mocks.skip }));
vi.mock("@/lib/account/lifecycle-actions", () => ({ claimReward: mocks.claimReward }));
vi.mock("next/navigation", async importOriginal => ({ ...await importOriginal<typeof import('next/navigation')>(), useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock("@/components/identity/DemoVerificationDialog", () => ({
  DemoIdentityPreviewButton: () => <button>Preview identity check</button>,
  DemoVerificationDialog: () => <div role="dialog" aria-label="Sample identity check">Sample identity check</div>,
}));

beforeEach(() => {
  vi.resetAllMocks();
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  mocks.claimReward.mockImplementation(async () => ({ status: "verification_required", message: "Complete the demo identity check to claim your prize." }));
  mocks.begin.mockResolvedValue({ verification: { id: "verification-1", step: "start" } });
  mocks.skip.mockResolvedValue({ verification: { id: "verification-1", step: "demo_skipped" } });
});
afterEach(cleanup);

test("a first-time claim shows the explanation before the identity walkthrough", async () => {
  render(<RewardClaimControl rewardId="reward-1" />);
  fireEvent.submit(screen.getByRole("button", { name: "Claim reward" }).closest("form")!);

  expect(await screen.findByRole("dialog", { name: "Before you claim your reward" })).toBeTruthy();
  expect(screen.queryByRole("dialog", { name: "Sample identity check" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Continue to identity check" }));
  expect(await screen.findByRole("dialog", { name: "Sample identity check" })).toBeTruthy();
  expect(screen.queryByRole("dialog", { name: "Before you claim your reward" })).toBeNull();
});

test("a visitor with a personal demo claims the exact reward without opening the optional identity walkthrough", async () => {
  mocks.claimReward.mockResolvedValue({ status: "succeeded", message: "Reward claimed" });
  render(<PersonalDemoSession active><RewardClaimControl rewardId="reward-2" previewShown /></PersonalDemoSession>);
  expect(screen.getByRole("button", { name: "Preview identity check" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Claim demo reward" }));
  await screen.findByRole("button", { name: "Reward claimed" });
  expect(mocks.skip).toHaveBeenCalledWith("reward-2", "verification-1");
  expect(mocks.claimReward.mock.calls[0][1].get("rewardId")).toBe("reward-2");
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a personal demo cannot claim when its saved verification is unavailable", async () => {
  mocks.begin.mockResolvedValue({ error: "Could not verify this reward" });
  render(<PersonalDemoSession active><RewardClaimControl rewardId="reward-2" previewShown /></PersonalDemoSession>);
  fireEvent.click(screen.getByRole("button", { name: "Claim demo reward" }));
  expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Could not verify this reward");
  expect(mocks.claimReward).not.toHaveBeenCalled();
});

test("Not now leaves the existing claim available without starting the check", async () => {
  render(<RewardClaimControl rewardId="reward-1" />);
  fireEvent.submit(screen.getByRole("button", { name: "Claim reward" }).closest("form")!);
  fireEvent.click(await screen.findByRole("button", { name: "Not now" }));

  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("button", { name: "Claim reward" })).toBeTruthy();
  fireEvent.submit(screen.getByRole("button", { name: "Claim reward" }).closest("form")!);
  expect(await screen.findByRole("dialog", { name: "Before you claim your reward" })).toBeTruthy();
});

test("a visible demo preview does not imply the saved gift-card number is unlocked", () => {
  render(<RewardClaimControl rewardId="reward-1" previewShown />);
  expect(screen.getByText(/The sample above is for demonstration only/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Claim reward" })).toBeTruthy();
});

test("the MVP skip is persisted before retrying the real claim action", async () => {
  mocks.claimReward.mockResolvedValueOnce({ status: "verification_required", message: "Check required" }).mockResolvedValueOnce({ status: "succeeded", message: "Reward claimed" });
  render(<RewardClaimControl rewardId="reward-1" previewShown />);
  fireEvent.submit(screen.getByRole("button", { name: "Claim reward" }).closest("form")!);
  fireEvent.click(await screen.findByRole("button", { name: "Skip check & claim demo reward" }));
  expect(await screen.findByRole("button", { name: "Reward claimed" })).toBeTruthy();
  expect(mocks.begin).toHaveBeenCalledWith("reward-1");
  expect(mocks.skip).toHaveBeenCalledWith("reward-1", "verification-1");
  expect(mocks.claimReward).toHaveBeenCalledTimes(2);
  expect(mocks.refresh).toHaveBeenCalled();
});

test("a failed demo skip keeps the choice visible and cannot claim the reward", async () => {
  mocks.skip.mockResolvedValue({ error: "Demo skip unavailable" });
  render(<RewardClaimControl rewardId="reward-1" previewShown />);
  fireEvent.submit(screen.getByRole("button", { name: "Claim reward" }).closest("form")!);
  fireEvent.click(await screen.findByRole("button", { name: "Skip check & claim demo reward" }));
  expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Demo skip unavailable");
  expect(mocks.claimReward).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "Continue to identity check" })).toBeTruthy();
});

test('a dropped claim reply keeps the reward page and checks the exact saved reward before retrying',async()=>{
 mocks.claimReward.mockRejectedValueOnce(new Error('Connection lost'));
 const view=render(<RewardClaimControl rewardId="reward-1" previewShown/>);
 fireEvent.submit(screen.getByRole('button',{name:'Claim reward'}).closest('form')!);
 expect(await screen.findByRole('status')).toHaveProperty('textContent',expect.stringContaining('Check its saved status'));
 expect(screen.getByRole('button',{name:'Claim reward'})).toHaveProperty('disabled',true);
 expect(screen.getByRole('link',{name:'Check this reward →'})).toHaveProperty('href',expect.stringContaining('/account/wallet?rewardId=reward-1#reward-pass'));
 expect(screen.queryByRole('dialog')).toBeNull();expect(mocks.refresh).not.toHaveBeenCalled();
 expect(mocks.claimReward).toHaveBeenCalledOnce();
 view.unmount();mocks.claimReward.mockResolvedValueOnce({status:'succeeded',message:'Reward claimed'});
 render(<RewardClaimControl rewardId="reward-1" previewShown/>);
 fireEvent.submit(screen.getByRole('button',{name:'Claim reward'}).closest('form')!);
 await screen.findByRole('button',{name:'Reward claimed'});
 expect(mocks.claimReward.mock.calls[1][1].get('rewardId')).toBe('reward-1');
});

test('a confirmed server claim rejection stays retryable and keeps the identity step available',async()=>{
 mocks.claimReward.mockResolvedValueOnce({status:'error',message:'Please sign in again.'});
 render(<RewardClaimControl rewardId="reward-1"/>);
 fireEvent.submit(screen.getByRole('button',{name:'Claim reward'}).closest('form')!);
 await screen.findByText('Please sign in again.');expect(screen.getByRole('button',{name:'Claim reward'})).toHaveProperty('disabled',false);
 fireEvent.submit(screen.getByRole('button',{name:'Claim reward'}).closest('form')!);
 await screen.findByRole('dialog',{name:'Before you claim your reward'});
});
