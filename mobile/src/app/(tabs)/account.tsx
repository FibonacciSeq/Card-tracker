import { useQueryClient } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import { Redirect, Tabs, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { accountKeys, useMyCardRequests, useMyReservations, useMyRestockAlerts } from "../../api/queries";
import type { ClaimedCounts, CustomerAccount, CustomerProfileUpdate } from "../../api/types";
import { Chip, ChipRow } from "../../components/Chip";
import { Columns } from "../../components/Columns";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { HeaderBack } from "../../components/HeaderBack";
import { Field } from "../../components/Field";
import { LinkRow } from "../../components/LinkRow";
import { LoadingState } from "../../components/LoadingState";
import { Notice } from "../../components/Notice";
import { Page } from "../../components/Page";
import { Facts, Panel } from "../../components/Panel";
import { PrimaryButton } from "../../components/PrimaryButton";
import { TextButton } from "../../components/TextButton";
import { formatDateTime } from "../../lib/format";
import { isValidPhone } from "../../lib/phone";
import {
  APPEARANCE_OPTIONS,
  SORT_OPTIONS,
  TIME_FORMAT_OPTIONS,
  type AppearancePreference,
  type TimeFormatPreference,
} from "../../lib/preferences";
import { useLocale } from "../../state/locale";
import { usePreferences } from "../../state/preferences";
import { useAuth } from "../../state/auth";
import { usePush, type PushStatus } from "../../state/push";
import { useTheme } from "../../state/theme";
import { useWide } from "../../state/wide";
import { look, radii, spacing, touch, type Colors } from "../../theme";

type EmailChangeStep = "idle" | "code";
type AccountAction = "delete" | "sign-out" | "sign-out-all" | null;

export default function AccountScreen() {
  const wide = useWide();
  const { styles } = useTheme(createStyles);
  const queryClient = useQueryClient();
  const { t, locale } = useLocale();
  const { preferences } = usePreferences();
  const {
    changePassword,
    customer,
    deleteAccount,
    hydrated,
    isAuthenticated,
    lastClaimed,
    refreshCustomer,
    requestEmailChange,
    signOut,
    signOutEverywhere,
    token,
    updateProfile,
    verifyEmailChange,
  } = useAuth();
  const push = usePush();
  const router = useRouter();

  const [emailStep, setEmailStep] = useState<EmailChangeStep>("idle");
  const [newEmail, setNewEmail] = useState("");
  const [emailCode, setEmailCode] = useState("");
  const [emailDebugCode, setEmailDebugCode] = useState<string | null>(null);
  const [emailResendIn, setEmailResendIn] = useState(0);
  const [changingEmail, setChangingEmail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [accountAction, setAccountAction] = useState<AccountAction>(null);
  const [accountActionError, setAccountActionError] = useState<string | null>(null);

  const reservations = useMyReservations(token);
  const requests = useMyCardRequests(token);
  const alerts = useMyRestockAlerts(token);

  useEffect(() => {
    if (emailResendIn <= 0) return;
    const timer = setInterval(() => setEmailResendIn((value) => Math.max(0, value - 1)), 1000);
    return () => clearInterval(timer);
  }, [emailResendIn]);

  if (hydrated && !isAuthenticated) {
    return <Redirect href={{ pathname: "/login", params: { next: "/account" } }} />;
  }

  async function saveProfile(values: CustomerProfileUpdate) {
    setError(null);
    setNotice(null);
    try {
      await updateProfile(values);
      setNotice(t("Profile updated."));
    } catch (caught) {
      setError(t(caught instanceof Error ? caught.message : "Could not update your profile."));
    }
  }

  function openAccountAction(action: Exclude<AccountAction, null>) {
    setError(null);
    setNotice(null);
    setAccountActionError(null);
    setAccountAction(action);
  }

  function resetEmailChangeForm() {
    setEmailStep("idle");
    setNewEmail("");
    setEmailCode("");
    setEmailDebugCode(null);
    setEmailResendIn(0);
  }

  async function performAccountAction() {
    if (!accountAction) return;
    setError(null);
    setNotice(null);
    setAccountActionError(null);
    setBusy(true);
    try {
      if (accountAction === "delete") {
        await deleteAccount();
        setNotice(
          t("Your account is closed and every device is signed out. Guest items saved on this device remain available."),
        );
      } else if (accountAction === "sign-out-all") {
        await signOutEverywhere();
        resetEmailChangeForm();
        setNotice(t("Signed out on every device that was using this account."));
      } else {
        await signOut();
        resetEmailChangeForm();
        setNotice(t("Signed out on this device. Other devices stay signed in."));
      }
      setAccountAction(null);
    } catch (caught) {
      setAccountActionError(
        t(
          caught instanceof Error
            ? caught.message
            : accountAction === "delete"
              ? "Could not delete your account."
              : accountAction === "sign-out-all"
                ? "Could not sign out every device."
                : "Could not sign out this device.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  async function sendEmailChangeCode() {
    setError(null);
    setNotice(null);
    setChangingEmail(true);
    try {
      const result = await requestEmailChange(newEmail);
      setEmailStep("code");
      setEmailCode("");
      setEmailDebugCode(result.debug_code ?? null);
      setEmailResendIn(result.resend_after);
      setNotice(
        t("We sent a confirmation code to {email}.", { email: newEmail.trim().toLowerCase() }),
      );
    } catch (caught) {
      setError(
        t(caught instanceof Error ? caught.message : "Could not send a confirmation code."),
      );
    } finally {
      setChangingEmail(false);
    }
  }

  async function confirmEmailChange() {
    setError(null);
    setNotice(null);
    setChangingEmail(true);
    try {
      const result = await verifyEmailChange(newEmail, emailCode);
      setEmailStep("idle");
      setNewEmail("");
      setEmailCode("");
      setEmailDebugCode(null);
      setEmailResendIn(0);
      setNotice(emailChangeMessage(result.claimed, t));
      await queryClient.invalidateQueries({ queryKey: accountKeys.all });
    } catch (caught) {
      setError(
        t(caught instanceof Error ? caught.message : "Could not confirm the new email."),
      );
    } finally {
      setChangingEmail(false);
    }
  }

  function cancelEmailChange() {
    setEmailStep("idle");
    setNewEmail("");
    setEmailCode("");
    setEmailDebugCode(null);
    setEmailResendIn(0);
  }

  async function savePassword(currentPassword: string | null, newPassword: string) {
    setError(null);
    setNotice(null);
    try {
      const hadPassword = customer?.has_password ?? false;
      await changePassword(currentPassword, newPassword);
      setNotice(hadPassword ? t("passwordUpdated") : t("passwordSet"));
    } catch (caught) {
      setError(
        t(caught instanceof Error ? caught.message : "Could not update your password."),
      );
    }
  }

  async function refresh() {
    setRefreshing(true);
    setError(null);
    try {
      await refreshCustomer();
      await queryClient.invalidateQueries({ queryKey: accountKeys.all });
    } catch (caught) {
      setError(
        t(caught instanceof Error ? caught.message : "Could not refresh your account."),
      );
    } finally {
      setRefreshing(false);
    }
  }

  if (!hydrated || !isAuthenticated || !customer) {
    return <LoadingState label={t("Loading your account…")} />;
  }

  if (isAuthenticated && customer) {
    // A dash while a number is not known: a zero would say that there are none.
    const counts = {
      reservations: reservations.data?.items.length ?? "–",
      requests: requests.data?.items.length ?? "–",
      alerts: alerts.data?.items.length ?? "–",
    };
    const linkedCount = lastClaimed ? totalClaimed(lastClaimed) : 0;
    return (
      <>
        <Tabs.Screen
          options={{
            headerLeft: wide
              ? undefined
              : ({ tintColor }) => <HeaderBack onPress={() => router.navigate("/")} tintColor={tintColor} />,
          }}
        />
        <Page>
          <Columns
            left={
              <>
                <Panel tone="soft">
                  <View style={styles.identity}>
                    <Text accessibilityRole="header" style={styles.email}>
                      {customer.email}
                    </Text>
                    <Text style={styles.body}>{t("signedInBody")}</Text>
                  </View>
                </Panel>

                {notice ? <Notice tone="success">{notice}</Notice> : null}
                {error ? <Notice tone="danger">{error}</Notice> : null}
                {linkedCount > 0 ? (
                  <Notice>
                    {t("Linked {count} earlier {count|item|items} with this email.", { count: linkedCount })}
                  </Notice>
                ) : null}

                <Panel>
                  <Facts
                    rows={[
                      { label: t("holds"), value: String(counts.reservations) },
                      { label: t("requests"), value: String(counts.requests) },
                      { label: t("alerts"), value: String(counts.alerts) },
                      customer.created_at
                        ? {
                            label: t("Account created"),
                            value: formatDateTime(customer.created_at, { locale, timeFormat: preferences.timeFormat }),
                          }
                        : null,
                    ]}
                  />
                </Panel>

                <ProfileCard customer={customer} onSave={saveProfile} />
              </>
            }
            right={
              <>
                <AppPreferencesCard />

                <Panel title={t("turnOnPush")} note={pushMessage(push.status, t)}>
                  {push.error ? <Notice tone="danger">{t(push.error)}</Notice> : null}
                  {push.status === "enabled" ? (
                    <PrimaryButton
                      label={t("Turn off push notifications")}
                      onPress={() => void push.disable()}
                      variant="secondary"
                    />
                  ) : push.status === "denied" ? (
                    <PrimaryButton
                      label={t("Open settings")}
                      onPress={() => void Linking.openSettings()}
                      variant="secondary"
                    />
                  ) : push.status === "unsupported" ? null : (
                    <PrimaryButton
                      disabled={push.status === "enabling"}
                      label={t("Enable push notifications")}
                      loading={push.status === "enabling"}
                      onPress={() => void push.enable()}
                      variant="secondary"
                    />
                  )}
                </Panel>

                <LinkRow
                  icon="list-outline"
                  title={t("View notification log")}
                  body={t("See which updates were sent to you, and to which device.")}
                  onPress={() => router.push("/notifications")}
                />

                <PasswordCard hasPassword={customer.has_password ?? false} onSave={savePassword} />

                <Panel
                  title={t("Email address")}
                  note={t("Changing your email signs out other devices and links guest items that use the new address. We send a confirmation code before applying the change.")}
                >
                  {emailStep === "idle" ? (
                    <>
                      <Field
                        autoCapitalize="none"
                        autoComplete="email"
                        keyboardType="email-address"
                        label={t("New email")}
                        onChangeText={setNewEmail}
                        placeholder={t("new@example.com")}
                        textContentType="emailAddress"
                        value={newEmail}
                      />
                      <PrimaryButton
                        disabled={
                          changingEmail ||
                          newEmail.trim().length === 0 ||
                          newEmail.trim().toLowerCase() === customer.email.toLowerCase()
                        }
                        label={t("Send confirmation code")}
                        loading={changingEmail}
                        onPress={() => void sendEmailChangeCode()}
                        variant="secondary"
                      />
                    </>
                  ) : (
                    <>
                      <Text style={styles.note}>
                        {t("Enter the 6-digit code sent to {email}.", { email: newEmail.trim().toLowerCase() })}
                      </Text>
                      <Field
                        autoCapitalize="none"
                        keyboardType="number-pad"
                        label={t("Confirmation code")}
                        maxLength={6}
                        onChangeText={(value) => setEmailCode(value.replace(/\D/g, "").slice(0, 6))}
                        placeholder={t("000000")}
                        returnKeyType="done"
                        textContentType="oneTimeCode"
                        value={emailCode}
                      />
                      <PrimaryButton
                        disabled={changingEmail || emailCode.length !== 6}
                        label={t("Confirm new email")}
                        loading={changingEmail}
                        onPress={() => void confirmEmailChange()}
                      />
                      <TextButton
                        disabled={changingEmail || emailResendIn > 0}
                        label={
                          emailResendIn > 0
                            ? t("Send a new code in {count}s", { count: emailResendIn })
                            : t("Send a new code")
                        }
                        onPress={() => void sendEmailChangeCode()}
                      />
                      {__DEV__ && emailDebugCode ? (
                        <Notice title={t("Development code")}>{emailDebugCode}</Notice>
                      ) : null}
                      <TextButton
                        disabled={changingEmail}
                        label={t("Cancel email change")}
                        onPress={cancelEmailChange}
                      />
                    </>
                  )}
                </Panel>

                <Panel
                  title={t("This account")}
                  note={t("Guest holds saved on this device stay here after you sign out or delete the account.")}
                >
                  <PrimaryButton
                    label={t("Refresh account data")}
                    loading={refreshing}
                    onPress={() => void refresh()}
                    variant="secondary"
                  />
                  <PrimaryButton
                    label={t("Sign out")}
                    onPress={() => openAccountAction("sign-out")}
                    variant="secondary"
                  />
                  <TextButton
                    label={t("Sign out all devices")}
                    onPress={() => openAccountAction("sign-out-all")}
                  />
                  <TextButton
                    label={t("Delete account")}
                    onPress={() => openAccountAction("delete")}
                    tone="danger"
                  />
                </Panel>
              </>
            }
          />
        </Page>
        <ConfirmDialog
          visible={accountAction !== null}
          title={accountActionTitle(accountAction, t)}
          body={accountActionBody(accountAction, t)}
          error={accountActionError}
          keepLabel={accountActionCancelLabel(accountAction, t)}
          confirmLabel={accountActionConfirmLabel(accountAction, t)}
          busy={busy}
          onKeep={() => setAccountAction(null)}
          onConfirm={() => void performAccountAction()}
        />
      </>
    );
  }

  return <LoadingState label={t("Redirecting to sign in…")} />;
}

function PasswordCard({
  hasPassword,
  onSave,
}: {
  hasPassword: boolean;
  onSave: (currentPassword: string | null, newPassword: string) => Promise<void>;
}) {
  const { styles } = useTheme(createStyles);
  const { t } = useLocale();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  async function save() {
    setLocalError(null);
    if (newPassword.length < 8) {
      setLocalError(t("passwordHint"));
      return;
    }
    if (newPassword !== confirmPassword) {
      setLocalError(t("passwordsDoNotMatch"));
      return;
    }
    setSaving(true);
    try {
      await onSave(hasPassword ? currentPassword : null, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Panel title={t("accountPasswordTitle")} note={t("accountPasswordBody")}>
      {hasPassword ? (
        <Field
          autoCapitalize="none"
          autoComplete="current-password"
          autoCorrect={false}
          label={t("currentPasswordLabel")}
          onChangeText={setCurrentPassword}
          placeholder={t("••••••••")}
          secureTextEntry
          textContentType="password"
          value={currentPassword}
        />
      ) : null}
      <Field
        autoCapitalize="none"
        autoComplete="new-password"
        autoCorrect={false}
        label={t("newPasswordLabel")}
        onChangeText={setNewPassword}
        placeholder={t("••••••••")}
        secureTextEntry
        textContentType="newPassword"
        value={newPassword}
      />
      <Field
        autoCapitalize="none"
        autoComplete="new-password"
        autoCorrect={false}
        label={t("confirmPasswordLabel")}
        onChangeText={setConfirmPassword}
        placeholder={t("••••••••")}
        secureTextEntry
        textContentType="newPassword"
        value={confirmPassword}
      />
      <Text style={styles.small}>{t("passwordHint")}</Text>
      {localError ? <Notice tone="danger">{localError}</Notice> : null}
      <PrimaryButton
        disabled={
          newPassword.length < 8 ||
          confirmPassword.length === 0 ||
          (hasPassword && currentPassword.length === 0)
        }
        label={hasPassword ? t("changePassword") : t("setPassword")}
        loading={saving}
        onPress={() => void save()}
        variant="secondary"
      />
    </Panel>
  );
}

type Translate = ReturnType<typeof useLocale>["t"];

function pushMessage(status: PushStatus, t: Translate): string {
  if (status === "enabled") {
    return t("This device gets a notification when a hold is ready, a special order is quoted, a favorite shop adds new stock, or a wishlist card returns.");
  }
  if (status === "denied") {
    return t("Notifications are blocked for Card Tracker. Allow them in your device settings, then try again.");
  }
  if (status === "unsupported") {
    return t("This device cannot show notifications from Card Tracker. Open the notification log to see your messages.");
  }
  if (status === "enabling") return t("Requesting notification permission…");
  if (status === "error") return t("Notifications could not be enabled. Check your connection and try again.");
  return t("Get a notification when a hold is ready, a special order is quoted, a favorite shop adds new stock, or a wishlist card returns.");
}

function totalClaimed(claimed: ClaimedCounts): number {
  return claimed.reservations + claimed.restock_alerts + claimed.card_requests;
}

function emailChangeMessage(claimed: ClaimedCounts, t: Translate): string {
  const total = totalClaimed(claimed);
  if (total === 0) return t("Email updated. Other devices were signed out.");
  return total === 1
    ? t("Email updated and linked {count} earlier item. Other devices were signed out.", {
        count: total,
      })
    : t("Email updated and linked {count} earlier items. Other devices were signed out.", {
        count: total,
      });
}

function accountActionTitle(action: AccountAction, t: Translate): string {
  if (action === "delete") return t("Delete this account?");
  if (action === "sign-out-all") return t("Sign out on every device?");
  return t("Sign out on this device?");
}

function accountActionBody(action: AccountAction, t: Translate): string {
  if (action === "delete") {
    return t("This closes your account and stops sign-in with this email. Every device is signed out. Your shop history is kept, and guest data saved on this device is not removed.");
  }
  if (action === "sign-out-all") {
    return t("Every device using this account is signed out and can no longer refresh its session. Guest items saved on this device remain available.");
  }
  return t("This device's session is revoked. Other devices stay signed in. Guest items saved on this device remain available.");
}

function accountActionCancelLabel(action: AccountAction, t: Translate): string {
  return action === "delete" ? t("Keep my account") : t("Stay signed in");
}

function accountActionConfirmLabel(action: AccountAction, t: Translate): string {
  if (action === "delete") return t("Delete account");
  if (action === "sign-out-all") return t("Sign out everywhere");
  return t("Sign out");
}

function ProfileCard({
  customer,
  onSave,
}: {
  customer: CustomerAccount;
  onSave: (values: CustomerProfileUpdate) => Promise<void>;
}) {
  const { t } = useLocale();
  const [displayName, setDisplayName] = useState(customer.display_name ?? "");
  const [phone, setPhone] = useState(customer.phone ?? "");
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [pushEnabled, setPushEnabled] = useState(customer.push_notifications_enabled ?? true);
  const [quietHoursEnabled, setQuietHoursEnabled] = useState(customer.quiet_hours_enabled ?? false);
  const [notificationsOptOut, setNotificationsOptOut] = useState(
    customer.notifications_opt_out ?? false,
  );
  const [saving, setSaving] = useState(false);

  async function save() {
    const trimmedPhone = phone.trim();
    if (!trimmedPhone) {
      setPhoneError(t("Enter a phone number."));
      return;
    }
    if (!isValidPhone(trimmedPhone)) {
      setPhoneError(t("Enter a valid phone number."));
      return;
    }
    setPhoneError(null);
    setSaving(true);
    try {
      await onSave({
        display_name: displayName.trim() || null,
        phone: trimmedPhone,
        push_notifications_enabled: pushEnabled,
        quiet_hours_enabled: quietHoursEnabled,
        notifications_opt_out: notificationsOptOut,
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Panel title={t("Profile")}>
      <Field
        label={t("Display name")}
        onChangeText={setDisplayName}
        placeholder={t("Your name")}
        value={displayName}
      />
      <Field
        autoComplete="tel"
        error={phoneError}
        keyboardType="phone-pad"
        label={t("Phone")}
        onChangeText={(value) => {
          setPhone(value);
          if (phoneError) setPhoneError(null);
        }}
        placeholder={t("+381600000000")}
        textContentType="telephoneNumber"
        value={phone}
      />
      <SettingToggle
        label={t("Push notifications")}
        value={pushEnabled}
        onValueChange={setPushEnabled}
      />
      <SettingToggle
        label={t("Quiet hours")}
        value={quietHoursEnabled}
        onValueChange={setQuietHoursEnabled}
      />
      <SettingToggle
        label={t("Opt out of all notifications")}
        value={notificationsOptOut}
        onValueChange={setNotificationsOptOut}
      />
      <PrimaryButton
        label={t("Save profile")}
        loading={saving}
        onPress={() => void save()}
        variant="secondary"
      />
    </Panel>
  );
}

function SettingToggle({
  label,
  value,
  onValueChange,
}: {
  label: string;
  value: boolean;
  onValueChange: (next: boolean) => void;
}) {
  const { styles } = useTheme(createStyles);
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      aria-checked={value}
      onPress={() => onValueChange(!value)}
      style={({ pressed }) => [styles.toggleRow, pressed && styles.pressed]}
    >
      <Text style={styles.toggleLabel}>{label}</Text>
      <View style={[styles.switch, value && styles.switchOn]}>
        <View style={[styles.switchThumb, value && styles.switchThumbOn]} />
      </View>
    </Pressable>
  );
}

function AppPreferencesCard() {
  const { t } = useLocale();
  const { preferences, updatePreferences } = usePreferences();

  return (
    <Panel title={t("appPreferences")} note={t("appPreferencesHint")}>
      <ChipRow label={t("appearance")}>
        {APPEARANCE_OPTIONS.map((option) => (
          <Chip
            key={option.value}
            label={t(option.value === "system" ? "system" : option.value === "light" ? "light" : "dark")}
            selected={preferences.appearance === option.value}
            onPress={() => updatePreferences({ appearance: option.value as AppearancePreference })}
          />
        ))}
      </ChipRow>
      <ChipRow label={t("timeFormat")}>
        {TIME_FORMAT_OPTIONS.map((option) => (
          <Chip
            key={option.value}
            label={t(option.value === "auto" ? "automatic" : option.value === "12h" ? "hour12" : "hour24")}
            selected={preferences.timeFormat === option.value}
            onPress={() => updatePreferences({ timeFormat: option.value as TimeFormatPreference })}
          />
        ))}
      </ChipRow>
      <ChipRow label={t("When you open a shop, sort cards by")}>
        {SORT_OPTIONS.map((option) => (
          <Chip
            key={option.value}
            label={t(
              option.value === "relevance"
                ? "sortRelevance"
                : option.value === "name"
                  ? "sortName"
                  : option.value === "price_asc"
                    ? "sortPriceAsc"
                    : option.value === "price_desc"
                      ? "sortPriceDesc"
                      : "sortNewest",
            )}
            selected={preferences.shopSortDefault === option.value}
            onPress={() => updatePreferences({ shopSortDefault: option.value })}
          />
        ))}
      </ChipRow>
      <SettingToggle
        label={t("defaultAvailableOnly")}
        value={preferences.shopAvailableOnlyDefault}
        onValueChange={(next) => updatePreferences({ shopAvailableOnlyDefault: next })}
      />
    </Panel>
  );
}

const createStyles = (colors: Colors) => {
  const ui = look(colors);
  return StyleSheet.create({
    identity: { gap: 2 },
    email: ui.heading,
    body: ui.body,
    note: ui.note,
    small: ui.small,
    toggleRow: {
      minHeight: touch,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: spacing.md,
    },
    toggleLabel: { ...ui.body, flex: 1 },
    pressed: ui.pressed,
    switch: { width: 48, height: 28, borderRadius: radii.pill, padding: 3, backgroundColor: colors.inkMuted },
    switchOn: { backgroundColor: colors.primaryFill },
    switchThumb: { width: 22, height: 22, borderRadius: 11, backgroundColor: colors.surface },
    switchThumbOn: { alignSelf: "flex-end", backgroundColor: colors.white },
  });
};
