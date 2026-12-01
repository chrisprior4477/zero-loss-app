"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { changedCrewEntryRules, crewUuid, isCrewVisibilityGroup, isCrewVisibilityRule, normalizeCrewContactPhone, type CrewDisplaySnapshot, type CrewPrivacyDraft, type CrewVisibilityGroup, type CrewVisibilityRule } from "./visibility";
import { crewMemberContacts, isCrewMemberContact, type CrewMemberContact } from "./member-contact";

type CrewActionResult = { ok: boolean; message: string; conflict?: boolean };
export type CrewSearchPerson = { memberId: string; name: string; avatarUrl: string | null };
type CrewSearchResult = CrewActionResult & { people: CrewSearchPerson[]; requiresSignIn?: true };
export type CrewSharedPick = { title: string; retailer: string; image: string; offeringSlug: string; sharedAt: string; shareKind?: "pick" | "win" };

export type CrewShareOptions = { ok: boolean; message: string; requiresSignIn?: true; ownerId?: string; memberCount: number; members: { id: string; name: string; phone?: string; email?: string }[]; groups: (CrewVisibilityGroup & { memberCount: number })[] };

export async function getCrewShareOptions(): Promise<CrewShareOptions> {
  const unavailable = { ok: false, message: "We couldn’t load your Crew. Please try again.", memberCount: 0, members: [], groups: [] };
  const { db, user, requiresSignIn } = await crewAccess();
  if (!user) return requiresSignIn ? { ...unavailable, requiresSignIn, message: "Sign in to share with your Crew." } : unavailable;
  const [members, settings] = await Promise.all([
    db.rpc("get_crew_member_profiles"),
    db.from("crew_visibility_settings").select("groups,member_contacts").eq("owner_id", user.id).maybeSingle(),
  ]);
  if (members.error || settings.error) return unavailable;
  const approved = new Set<string>((members.data ?? []).map((member: { member_id: string }) => member.member_id));
  const groups: unknown[] = Array.isArray(settings.data?.groups) ? settings.data.groups : [];
  const contacts = crewMemberContacts(settings.data?.member_contacts);
  return { ok: true, message: "", ownerId: user.id, memberCount: approved.size,
    members: (members.data ?? []).map((member: { member_id: string; name: string }) => contacts[member.member_id] ? { id: member.member_id, ...contacts[member.member_id] } : { id: member.member_id, name: member.name }),
    groups: groups.filter(isCrewVisibilityGroup).map(group => ({
    id: group.id, name: group.name, memberCount: group.memberIds.filter(id => approved.has(id)).length,
    memberIds: group.memberIds.filter(id => approved.has(id)), contacts: group.contacts ?? [],
  })) };
}

export async function saveCrewMemberContact(memberId: string, input: CrewMemberContact): Promise<CrewActionResult> {
  if (!crewUuid.test(memberId) || !isCrewMemberContact(input)) return { ok: false, message: "Add a name and check the phone number and email address." };
  const session = await signedInClient();
  if (!session) return { ok: false, message: "Sign in to save contact details." };
  const { error } = await session.db.rpc("save_crew_member_contact", { p_member_id: memberId, p_contact: { name: input.name.trim(), phone: normalizeCrewContactPhone(input.phone), email: input.email.trim() } });
  if (error) return { ok: false, message: "We couldn’t save this contact. Check that the person is still in your Crew, then try again." };
  refreshCrew();
  return { ok: true, message: "Contact saved to your Crew." };
}

export async function shareConfirmedEntryWithCrew(requestId: string, groupId: string | string[] | null): Promise<CrewActionResult> {
  if (!crewUuid.test(requestId) || (Array.isArray(groupId) ? !groupId.length || groupId.length > 500 || new Set(groupId).size !== groupId.length || !groupId.every(id => crewUuid.test(id)) : groupId !== null && !crewUuid.test(groupId))) return { ok: false, message: "Choose saved Crew groups." };
  const session = await signedInClient();
  if (!session) return { ok: false, message: "Sign in to share this entry." };
  const { data, error } = Array.isArray(groupId)
    ? await session.db.rpc("share_confirmed_entry_with_crew_groups", { p_request_id: requestId, p_group_ids: groupId })
    : await session.db.rpc("share_confirmed_entry_with_crew", { p_request_id: requestId, p_group_id: groupId });
  if (error || typeof data !== "number" || data < 1) return { ok: false, message: "We couldn’t share this entry. Make sure your selection includes a connected Crew member, then try again." };
  refreshCrew();
  return { ok: true, message: "Shared with the Crew members you selected. Your wallet and payment details stay private." };
}

async function queueCrewDelivery(
  recipients: string[],
  deliver: (batch: string[]) => PromiseLike<{ data: unknown; error: unknown }>,
) {
  let queued = 0, alreadyShared = 0, completed = 0;
  // Keep one server operation alive through dialog dismissal. The RPC
  // deduplicates each audience member on retry.
  for (let offset = 0; offset < recipients.length; offset += 20) {
    const batch = recipients.slice(offset, offset + 20);
    try {
      const { data, error } = await deliver(batch);
      const counts = data as { queued?: unknown; alreadyShared?: unknown } | null;
      if (error || !counts || typeof counts.queued !== "number" || typeof counts.alreadyShared !== "number") break;
      queued += counts.queued;
      alreadyShared += counts.alreadyShared;
      completed += batch.length;
    } catch {
      break;
    }
  }
  return { queued, alreadyShared, completed };
}

export async function sharePrizeWithCrew(offeringSlug: string, recipientIds: string[], groupId: string | null = null): Promise<CrewActionResult & { queued?: number; alreadyShared?: number }> {
  if (!/^[a-z0-9-]{2,100}$/.test(offeringSlug) || !Array.isArray(recipientIds) || recipientIds.length < 1
    || new Set(recipientIds).size !== recipientIds.length || !recipientIds.every(id => crewUuid.test(id)) || (groupId !== null && !crewUuid.test(groupId))) {
    return { ok: false, message: "Choose connected Crew members before sharing this prize." };
  }
  const session = await signedInClient();
  if (!session) return { ok: false, message: "Sign in before sharing this prize with your Crew." };
  const { queued, alreadyShared, completed } = await queueCrewDelivery(recipientIds, batch => session.db.rpc("share_prize_with_crew", {
    p_offering_slug: offeringSlug, p_recipient_ids: batch, ...(groupId ? { p_group_id: groupId } : {}),
  }));
  if (completed !== recipientIds.length) return {
    ok: false, queued, alreadyShared,
    message: `${completed ? `Shares confirmed for ${completed} of ${recipientIds.length} selected people. ` : ""}We couldn’t confirm the rest. Check that everyone is still connected, then retry the same selection.`,
  };
  return { ok: true, queued, alreadyShared,
    message: queued ? `Saved for email delivery to ${queued} connected Crew ${queued === 1 ? "member" : "members"}.` : "This prize was already shared with the selected Crew members." };
}

export async function sharePrizeWithCrewGroups(offeringSlug: string, groups: { id: string; memberIds: string[] }[]): Promise<CrewActionResult & { groupCount?: number }> {
  if (!/^[a-z0-9-]{2,100}$/.test(offeringSlug) || !Array.isArray(groups) || !groups.length || groups.length > 500
    || !groups.every(group => group && crewUuid.test(group.id) && Array.isArray(group.memberIds) && group.memberIds.every(id => crewUuid.test(id)))
    || new Set(groups.map(group => group.id)).size !== groups.length) {
    return { ok: false, message: "Choose saved Crew groups before sharing this prize." };
  }
  const session = await signedInClient();
  if (!session) return { ok: false, message: "Sign in before sharing this prize with your Crew." };
  const { data, error } = await session.db.rpc("share_prize_with_crew_groups", {
    p_offering_slug: offeringSlug,
    p_groups: Object.fromEntries(groups.map(group => [group.id, group.memberIds])),
  });
  if (error?.code === "PT409") {
    return { ok: false, message: "These groups changed or can’t receive this share. Reopen the group chooser and review your selection." };
  }
  if (error || !data || typeof data.groupCount !== "number" || data.groupCount < 1) {
    return { ok: false, message: "We couldn’t save this group share. Try again in a moment." };
  }
  return {
    ok: true,
    groupCount: data.groupCount,
    message: data.partial
      ? "Share saved. Some selected people or groups could not receive it."
      : "Share saved for the connected people in your selected groups.",
  };
}

export async function getOwnWinShareRecipients(rewardId: string): Promise<string[] | null> {
  if (!crewUuid.test(rewardId)) return null;
  try {
    const session = await signedInClient();
    if (!session) return null;
    const { data, error } = await session.db.rpc("get_crew_win_share_recipients", { p_reward_id: rewardId });
    return !error && Array.isArray(data) ? data.filter((id): id is string => typeof id === "string" && crewUuid.test(id)) : null;
  } catch { return null; }
}

export async function shareWinWithCrew(rewardId: string, recipientIds: string[]): Promise<CrewActionResult & { queued?: number; alreadyShared?: number }> {
  if (!crewUuid.test(rewardId) || !Array.isArray(recipientIds) || recipientIds.length < 1
    || new Set(recipientIds).size !== recipientIds.length || !recipientIds.every(id => crewUuid.test(id))) {
    return { ok: false, message: "Choose connected Crew members before sharing this win." };
  }
  const session = await signedInClient();
  if (!session) return { ok: false, message: "Sign in before sharing this win with your Crew." };
  const { queued, alreadyShared, completed } = await queueCrewDelivery(recipientIds, batch => session.db.rpc("share_win_with_crew", {
    p_reward_id: rewardId, p_recipient_ids: batch,
  }));
  if (completed !== recipientIds.length) return {
    ok: false, queued, alreadyShared,
    message: `${completed ? `Shares confirmed for ${completed} of ${recipientIds.length} selected people. ` : ""}We couldn’t confirm the rest. Check that everyone is still connected, then retry the same selection.`,
  };
  return { ok: true, queued, alreadyShared,
    message: queued ? `Win update shared with ${queued} connected Crew ${queued === 1 ? "member" : "members"}. Email goes only to members who allow win updates.` : "This win was already shared with the selected Crew members." };
}

export async function setCrewWinEmailPreference(enabled: boolean): Promise<CrewActionResult> {
  if (typeof enabled !== "boolean") return { ok: false, message: "Choose whether to receive Crew win emails." };
  const session = await signedInClient();
  if (!session) return { ok: false, message: "Sign in before changing Crew email preferences." };
  const { error } = await session.db.rpc("set_crew_win_email_enabled", { p_enabled: enabled });
  if (error) return { ok: false, message: "We couldn’t save your Crew win email preference." };
  revalidatePath("/account/notifications");
  return { ok: true, message: enabled ? "Crew win emails are on." : "Crew win emails are off. Your Crew connections are unchanged." };
}

async function crewAccess() {
  const db = await createClient();
  const { data: { user }, error } = await db.auth.getUser();
  return { db, user: error ? null : user, requiresSignIn: !user && (!error || error.name === "AuthSessionMissingError") };
}

async function signedInClient() {
  const { db, user } = await crewAccess();
  return user ? { db, user } : null;
}

function refreshCrew() {
  revalidatePath("/account/crew");
  revalidatePath("/account/crew/display");
  revalidatePath("/account/notifications");
}

function groupForSave(group: CrewVisibilityGroup) {
  return {
    id: group.id,
    name: group.name.trim(),
    memberIds: group.memberIds,
    contacts: (group.contacts ?? []).map(contact => ({ ...contact, phone: normalizeCrewContactPhone(contact.phone) })),
  };
}

export async function saveCrewDisplaySettings(input: {
  discoverable: boolean;
  discovery?: { real: boolean; email: boolean; phone: boolean };
  defaultRule: CrewVisibilityRule;
  entryRules: Record<string, CrewVisibilityRule>;
  expected: CrewPrivacyDraft;
}): Promise<CrewActionResult & { settings?: CrewDisplaySnapshot }> {
  const session = await signedInClient();
  if (!session) return { ok: false, message: "Sign in to save your Crew sharing settings." };
  const baseline = input?.expected;
  if (!input || !baseline || typeof baseline.discoverable !== "boolean" || !baseline.discovery || !isCrewVisibilityRule(baseline.defaultRule)
    || !baseline.entryRules || typeof baseline.entryRules !== "object" || Array.isArray(baseline.entryRules)) {
    return { ok: false, message: "Refresh this page before saving your Crew settings." };
  }
  const discovery = input.discovery ?? { real: true, email: true, phone: true };
  if (![discovery.real, discovery.email, discovery.phone, baseline.discovery.real, baseline.discovery.email, baseline.discovery.phone].every(value => typeof value === "boolean")
    || typeof input.discoverable !== "boolean" || !isCrewVisibilityRule(input.defaultRule)
    || !input.entryRules || typeof input.entryRules !== "object" || Array.isArray(input.entryRules)) {
    return { ok: false, message: "Review the audience and group details before saving." };
  }
  const { before, after } = changedCrewEntryRules(baseline.entryRules, input.entryRules);
  if (new Set([...Object.keys(before), ...Object.keys(after)]).size > 500) {
    return { ok: false, message: "Save up to 500 changed pick audiences at a time." };
  }
  if (![...Object.entries(before), ...Object.entries(after)].every(([id, rule]) => crewUuid.test(id) && isCrewVisibilityRule(rule))) {
    return { ok: false, message: "Review the audience and group details before saving." };
  }
  const { data, error } = await session.db.rpc("patch_crew_display_preferences", {
    p_expected: { discoverable: baseline.discoverable, discovery: baseline.discovery, defaultRule: baseline.defaultRule, entryRules: before },
    p_desired: {
      discoverable: input.discoverable,
      discovery,
      defaultRule: input.defaultRule,
      entryRules: after,
    },
  });
  if (error?.code === "PT409" || error?.code === "40001") return { ok: false, conflict: true, message: "These settings changed in another tab. Review the latest choices before saving. Your draft is still here." };
  if (error) return { ok: false, message: "We couldn’t save those settings. Check that each person is still in your Crew, then try again." };
  refreshCrew();
  return { ok: true, message: "Saved to your profile. Your search visibility and pick audiences are updated.", settings: data as CrewDisplaySnapshot };
}

/** Save just one group, leaving other visibility edits for the main Save to profile action. */
export async function saveCrewGroup(input: { group: CrewVisibilityGroup; remove: boolean; expected: CrewVisibilityGroup | null }): Promise<CrewActionResult> {
  if (!input || !isCrewVisibilityGroup(input.group) || typeof input.remove !== "boolean") {
    return { ok: false, message: "Review the group name and people before saving." };
  }
  if (input.expected !== null && (!isCrewVisibilityGroup(input.expected) || input.expected.id !== input.group.id)
    || input.remove && input.expected === null) {
    return { ok: false, conflict: true, message: "Reopen this group to review the latest saved version." };
  }
  const group = groupForSave(input.group);
  const expected = input.expected;
  const session = await signedInClient();
  if (!session) return { ok: false, message: "Sign in to save your Crew group." };
  const { error } = await session.db.rpc("save_crew_group_checked", {
    p_group: group,
    p_remove: input.remove,
    p_expected: expected === null ? null : { id: expected.id, name: expected.name, memberIds: expected.memberIds, contacts: expected.contacts ?? [] },
  });
  if (error?.code === "PT409" || error?.code === "40001") return { ok: false, conflict: true, message: "This group changed or was removed in another tab. Review the saved version before trying again." };
  if (error) return { ok: false, message: "We couldn’t save that group. Check that everyone is still in your Crew, then try again." };
  refreshCrew();
  return { ok: true, message: input.remove ? "Group removed from your profile." : `${group.name} saved to your profile.` };
}

export async function inviteToCrew(email: string): Promise<CrewActionResult> {
  const session = await signedInClient();
  if (!session) return { ok: false, message: "Sign in to add someone to your Crew." };
  const cleanEmail = email.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 254) {
    return { ok: false, message: "Enter a valid email address." };
  }
  if (session.user.email?.toLowerCase() === cleanEmail.toLowerCase()) {
    return { ok: false, message: "That’s the email for your current account. Choose someone else to add to your Crew; no invitation was sent." };
  }
  const { error } = await session.db.rpc("request_crew_invitation", { p_email: cleanEmail });
  if (error) return { ok: false, message: error.code === "P0001" ? "You’ve reached today’s Crew connection limit." : "We couldn’t save that connection. Please try again." };
  refreshCrew();
  return { ok: true, message: "Added where a matching account allows connections. They can leave at any time. Existing connections and opt-outs are unchanged." };
}

export async function inviteToCrewByPhone(phone: string): Promise<CrewActionResult> {
  const session = await signedInClient();
  if (!session) return { ok: false, message: "Sign in to add someone to your Crew." };
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 15) return { ok: false, message: "Enter a phone number with its country code." };
  const { error } = await session.db.rpc("request_crew_invitation_by_phone", { p_phone: phone });
  if (error) return { ok: false, message: error.code === "P0001" ? "You’ve reached today’s Crew connection limit." : "We couldn’t save that connection. Please try again." };
  refreshCrew();
  return { ok: true, message: "Added where a matching account allows connections. They can leave at any time. Existing connections and opt-outs are unchanged." };
}

export async function searchCrewByName(name: string): Promise<CrewSearchResult> {
  const { db, user, requiresSignIn } = await crewAccess();
  if (!user) return requiresSignIn ? { ok: false, requiresSignIn, message: "Sign in to search for Crew members.", people: [] }
    : { ok: false, message: "Search is unavailable right now.", people: [] };
  const query = name.trim();
  if (query.length < 3 || query.length > 60) return { ok: false, message: "Enter at least 3 characters of a name.", people: [] };
  const { data, error } = await db.rpc("search_crew_people", { p_name: query });
  if (error) return { ok: false, message: error.code === "P0001" ? "You’ve reached the Crew search limit. Try again later." : "Search is unavailable right now.", people: [] };
  const people = (data ?? []).map((person: { member_id: string; name: string; avatar_reference: string | null }) => ({
    memberId: person.member_id,
    name: person.name,
    avatarUrl: person.avatar_reference ? db.storage.from("profile-photos").getPublicUrl(person.avatar_reference).data.publicUrl : null,
  }));
  return { ok: true, message: people.length ? "Choose someone to add to your Crew." : "No discoverable members match that name. You can add someone by email or verified phone.", people };
}

export async function getCrewSharedPicks(memberId: string): Promise<{ ok: boolean; picks: CrewSharedPick[] }> {
  const session = await signedInClient();
  if (!session || !/^[0-9a-f-]{36}$/i.test(memberId)) return { ok: false, picks: [] };
  // The database function checks that this member is connected
  // and returns only entries they explicitly chose to share.
  const { data, error } = await session.db.rpc("get_crew_shared_picks", { p_member_id: memberId });
  if (error) return { ok: false, picks: [] };
  return { ok: true, picks: (data ?? []) as CrewSharedPick[] };
}

export async function inviteToCrewById(memberId: string): Promise<CrewActionResult> {
  const session = await signedInClient();
  if (!session) return { ok: false, message: "Sign in to add someone to your Crew." };
  if (!/^[0-9a-f-]{36}$/i.test(memberId)) return { ok: false, message: "That Crew member is invalid." };
  const { data, error } = await session.db.rpc("request_crew_invitation_by_id", { p_member_id: memberId });
  if (error) return { ok: false, message: error.code === "P0001" ? "You’ve reached today’s Crew connection limit." : "We couldn’t save that connection. Please try again." };
  refreshCrew();
  if (data !== "connected") return { ok: false, message: "This connection is unavailable. Their privacy or opt-out settings are unchanged." };
  return { ok: true, message: "Added to your Crew. They can receive your shared finds and leave at any time. Their own picks stay private until they share back." };
}

export async function readCrewInviteLinkStatus(token: string): Promise<"joined" | "available" | "unavailable"> {
  if (!crewUuid.test(token)) return "unavailable";
  const session = await signedInClient();
  if (!session) return "unavailable";
  const { data, error } = await session.db.rpc("crew_invite_link_status", { p_token: token });
  return !error && (data === "joined" || data === "available") ? data : "unavailable";
}

export async function requestCrewInvitationFromLink(token: string): Promise<CrewActionResult> {
  const session = await signedInClient();
  if (!session) return { ok: false, message: "Sign in to join this Crew." };
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(token)) return { ok: false, message: "This Crew invite link is invalid." };
  const { data, error } = await session.db.rpc("request_crew_invitation_from_link", { p_token: token });
  if (error) return { ok: false, message: error.code === "P0001" ? "You’ve reached today’s Crew connection limit." : "We couldn’t make the Crew connection. Please try again." };
  if (data === "invalid") return { ok: false, message: "This Crew invite link is no longer available." };
  if (data === "self") return { ok: false, message: "This is your own Crew invite link." };
  if (data === "unavailable") return { ok: false, message: "Your account can’t make this Crew connection right now." };
  if (data !== "connected") return { ok: false, message: "This connection is unavailable. Existing privacy and opt-out settings are unchanged." };
  refreshCrew();
  return { ok: true, message: "You’re connected. You can leave through Manage at any time. Your own picks stay private until you choose to share back." };
}

export async function setCrewDiscoverable(enabled: boolean): Promise<CrewActionResult> {
  const session = await signedInClient();
  if (!session) return { ok: false, message: "Sign in to change your Crew settings." };
  const { error } = await session.db.rpc("set_crew_discoverable", { p_enabled: enabled });
  if (error) return { ok: false, message: "We couldn’t update your discoverability. Please try again." };
  refreshCrew();
  return { ok: true, message: enabled ? "People can now find your display name in Crew search. Your picks remain private unless shared." : "You no longer appear in name search. Existing Crew connections are unchanged." };
}

export async function respondToCrewRequest(id: string, accept: boolean): Promise<CrewActionResult> {
  const session = await signedInClient();
  if (!session) return { ok: false, message: "Sign in to respond to this request." };
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, message: "That request is invalid." };
  const { error } = await session.db.rpc("respond_crew_invitation", { p_invitation_id: id, p_accept: accept });
  if (error) return { ok: false, message: "This Crew request is no longer available. Refresh and try again." };
  refreshCrew();
  return { ok: true, message: accept ? "You’re connected. Only picks each of you chooses to share are visible." : "Request declined." };
}

export async function getCrewRequestStatus(id: string): Promise<"pending" | "accepted" | "declined" | "unavailable" | null> {
  if (typeof id !== "string" || !crewUuid.test(id)) return "unavailable";
  const session = await signedInClient();
  if (!session) return null;
  const { data, error } = await session.db.from("crew_invitations").select("status")
    .eq("id", id).eq("recipient_id", session.user.id).maybeSingle();
  if (error) return null;
  const status = data?.status;
  return status === "pending" || status === "accepted" || status === "declined" ? status : "unavailable";
}

export async function removeCrewConnection(id: string): Promise<CrewActionResult> {
  const session = await signedInClient();
  if (!session) return { ok: false, message: "Sign in to manage your Crew." };
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, message: "That connection is invalid." };
  const { error } = await session.db.rpc("remove_crew_connection", { p_invitation_id: id });
  if (error) return { ok: false, message: "We couldn’t remove this connection. Please try again." };
  refreshCrew();
  return { ok: true, message: "Connection removed. You can no longer see each other’s shared picks." };
}

export async function removeCrewMember(memberId: string): Promise<CrewActionResult> {
  if (!crewUuid.test(memberId)) return { ok: false, message: "Choose someone in your Crew." };
  const session = await signedInClient();
  if (!session) return { ok: false, message: "Sign in to manage your Crew." };
  const { data, error } = await session.db.from("crew_invitations").select("id").eq("status", "accepted")
    .or(`and(requester_id.eq.${session.user.id},recipient_id.eq.${memberId}),and(recipient_id.eq.${session.user.id},requester_id.eq.${memberId})`).limit(1).maybeSingle();
  if (error || !data) return { ok: false, message: "This person is no longer available in your Crew. Refresh and try again." };
  const removed = await session.db.rpc("remove_crew_connection", { p_invitation_id: data.id });
  if (removed.error) return { ok: false, message: "We couldn’t remove this person. Please try again." };
  refreshCrew();
  return { ok: true, message: "Removed from your Crew." };
}

export async function setEntryCrewSharing(entryId: string, share: boolean): Promise<CrewActionResult> {
  const session = await signedInClient();
  if (!session) return { ok: false, message: "Sign in to change sharing." };
  if (!/^[0-9a-f-]{36}$/i.test(entryId)) return { ok: false, message: "That entry is invalid." };
  const { error } = share
    ? await session.db.from("crew_entry_shares").insert({ entry_id: entryId, owner_id: session.user.id })
    : await session.db.from("crew_entry_shares").delete().eq("entry_id", entryId).eq("owner_id", session.user.id);
  if (error) return { ok: false, message: "We couldn’t change this pick’s visibility. Please try again." };
  refreshCrew();
  return { ok: true, message: share ? "This pick is visible to your connected Crew members." : "This pick is private now." };
}

export async function setCrewShareBack(id: string, enabled: boolean): Promise<CrewActionResult> {
  if (!crewUuid.test(id) || typeof enabled !== "boolean") return { ok: false, message: "Choose a Crew connection." };
  const session = await signedInClient();
  if (!session) return { ok: false, message: "Sign in to change sharing." };
  const { error } = await session.db.rpc("set_crew_share_back", { p_invitation_id: id, p_enabled: enabled });
  if (error) return { ok: false, message: "We couldn’t save that sharing choice. Please try again." };
  refreshCrew();
  return { ok: true, message: enabled ? "Sharing back is allowed. Only picks you mark as shared, for this audience, are visible." : "Sharing back is off for this person." };
}
