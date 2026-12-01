import "server-only";
import { bannerStyleOrDefault, bannerSpeedOrDefault, bannerDisplaySecondsOrDefault, notificationPopupStyleOrDefault } from "./banner-style";
import { cache } from "react";
import { accountSession } from "./session";
import { getWalletSnapshot } from "@/lib/wallet/balance";
import { formatUsdFromCents } from "@/lib/wallet/money";
import { customerDisplayName, customerInitials } from "./profile-name";
import { drawerState } from "./drawer-state";
import { demoFundingAllowed } from "@/lib/payments/demo-access";
import { ensurePreviewCustomer } from "@/lib/preview/provisioning";
import { isPreviewDataEnvironment } from "@/lib/preview/environment";
import { getStoredAccountActivity } from "./activity-reader";
import { getAccountOrders } from "./orders";
import { menuLayoutOrClassic } from "@/lib/navigation/menu-layout";
import { mobileLogoSizeOrOriginal } from "@/lib/navigation/mobile-logo-size";
import { addressTimeZone } from "./address-timezone";
import { DEFAULT_TIME_ZONE, safeTimeZone } from "./timezone";
import { completeMailingAddress } from "./address-requirements";
import { profileFields, type ProfileSavedFields } from "./profile-edit";

/** Request-scoped reader shared by pages, header and drawer. No writes. */
const readAccountContext = cache(async () => {
  const session = await accountSession();
  if (session.status === "unavailable") return "unavailable" as const;
  if (session.status !== "signed_in") return null;
  const { db: supabase, user } = session;
  let provisioningAvailable = true;
  if (isPreviewDataEnvironment()) {
    try {
      await ensurePreviewCustomer(supabase, user);
    } catch {
      console.warn("[account-load] Preview setup unavailable");
      provisioningAvailable = false;
    }
  }
  const [profile, wallet] = await Promise.all([
    supabase.from("customer_profiles").select("display_name, legal_first_name, legal_last_name, date_of_birth, preferred_locale, timezone, avatar_reference, show_photo_in_menu, show_photo_to_crew, menu_layout, tablet_menu_layout, desktop_menu_layout, mobile_logo_size, notification_banner_style, notification_banner_speed, notification_banner_display_seconds, notification_popup_style, header_notifications_enabled, phone_number, address_line_1, address_line_2, city, region, postal_code, country, extra_entry_explainer_acknowledged_at").eq("customer_id", user.id).maybeSingle()
      .then(({ data, error }) => error ? null : data, () => null),
    provisioningAvailable ? getWalletSnapshot(user.id).catch(() => { console.warn("[account-load] Verified wallet snapshot unavailable"); return null; }) : Promise.resolve(null),
  ]);
  const [activity, orders] = await Promise.all([
    getStoredAccountActivity(supabase).catch(() => drawerState(false)),
    getAccountOrders(supabase).catch(() => ({ source: "unavailable" as const, orders: [] })),
  ]);
  const personalDemo = user.app_metadata?.personal_demo === true;
  const displayName = personalDemo ? "Demo visitor" : customerDisplayName(profile);
  return {
    personalDemo,
    userId: user.id,
    email: personalDemo ? null : user.email ?? null,
    emailConfirmed: Boolean(user.email_confirmed_at),
    memberSince: user.created_at ?? null,
    lastSignInAt: user.last_sign_in_at ?? null,
    legalFirstName: personalDemo ? null : profile?.legal_first_name ?? null,
    legalLastName: personalDemo ? null : profile?.legal_last_name ?? null,
    dateOfBirth: personalDemo ? null : profile?.date_of_birth ?? null,
    preferredLocale: profile?.preferred_locale ?? null,
    timezone: profile && completeMailingAddress({ street: profile.address_line_1 ?? "", city: profile.city ?? "", region: profile.region ?? "", postalCode: profile.postal_code ?? "", country: profile.country ?? "" })
      ? safeTimeZone(addressTimeZone(profile.country, profile.region, profile.postal_code) ?? profile.timezone)
      : DEFAULT_TIME_ZONE,
    phone: profile?.phone_number ?? user.phone ?? null,
    addressLine1: profile?.address_line_1 ?? null,
    addressLine2: profile?.address_line_2 ?? null,
    city: profile?.city ?? null,
    region: profile?.region ?? null,
    postalCode: profile?.postal_code ?? null,
    country: profile?.country ?? null,
    extraEntryExplainerAcknowledged: profile ? Boolean(profile.extra_entry_explainer_acknowledged_at) : undefined,
    displayName,
    profileSavedFields: profile && !personalDemo ? Object.fromEntries(profileFields.map(key => [key, profile[key] ?? null])) as ProfileSavedFields : undefined,
    initials: customerInitials(displayName),
    avatarUrl: profile?.avatar_reference ? supabase.storage.from("profile-photos").getPublicUrl(profile.avatar_reference).data.publicUrl : null,
    showPhotoInMenu: profile?.show_photo_in_menu ?? true,
    showPhotoToCrew: profile?.show_photo_to_crew ?? true,
    menuLayout: menuLayoutOrClassic(profile?.menu_layout),
    tabletMenuLayout: menuLayoutOrClassic(profile?.tablet_menu_layout),
    desktopMenuLayout: menuLayoutOrClassic(profile?.desktop_menu_layout),
    mobileLogoSize: mobileLogoSizeOrOriginal(profile?.mobile_logo_size),
    headerNotificationsEnabled: profile?.header_notifications_enabled ?? true,
    notificationBannerStyle: bannerStyleOrDefault(profile?.notification_banner_style),
    notificationBannerSpeed: bannerSpeedOrDefault(profile?.notification_banner_speed),
    notificationPopupStyle: notificationPopupStyleOrDefault(profile?.notification_popup_style),
    notificationBannerDisplaySeconds: bannerDisplaySecondsOrDefault(profile?.notification_banner_display_seconds),
    wallet,
    balanceLabel: wallet ? (wallet.balanceCents === 0 ? "$0.00" : formatUsdFromCents(wallet.balanceCents)) : "Unavailable",
    fundingEnabled: demoFundingAllowed(wallet, Boolean(user.email_confirmed_at)),
    activity,
    orders,
  };
});

type AccountContext = Exclude<Awaited<ReturnType<typeof readAccountContext>>, "unavailable">;
export function getAccountContext(): Promise<AccountContext>;
export function getAccountContext(status: "report"): Promise<AccountContext | "unavailable">;
export async function getAccountContext(status?: "report") {
  const result = await readAccountContext();
  return result === "unavailable" && status !== "report" ? null : result;
}
