import { useRouter } from "expo-router";
import { RefreshControl, StyleSheet, Text, View } from "react-native";

import { useMyNotifications, useMyPushTokens } from "../api/queries";
import type { AccountNotification, PushToken } from "../api/types";
import { Columns } from "../components/Columns";
import { EmptyState } from "../components/EmptyState";
import { ErrorState, LoadingState } from "../components/LoadingState";
import { Notice } from "../components/Notice";
import { Page, PageIntro } from "../components/Page";
import { Panel } from "../components/Panel";
import { PrimaryButton } from "../components/PrimaryButton";
import { formatDateTime } from "../lib/format";
import { useAuth } from "../state/auth";
import { useLocale } from "../state/locale";
import { usePreferences } from "../state/preferences";
import { useTheme } from "../state/theme";
import { look, spacing, type Colors } from "../theme";

type Translate = ReturnType<typeof useLocale>["t"];

const statusColors = (colors: Colors): Record<AccountNotification["status"], string> => ({
  pending: colors.inkMuted,
  retrying: colors.accentText,
  sent: colors.success,
  skipped: colors.inkMuted,
  failed: colors.danger,
});

function getStatusLabels(t: Translate): Record<AccountNotification["status"], string> {
  return {
    pending: t("Queued"),
    retrying: t("Retrying"),
    sent: t("Sent"),
    skipped: t("Skipped"),
    failed: t("Failed"),
  };
}

function shopName(item: AccountNotification, t: Translate): string {
  const name = item.shop.name;
  const slug = item.shop.slug;
  return typeof name === "string" ? name : typeof slug === "string" ? slug : t("Shop");
}

function channelLabel(channel: string, t: Translate): string {
  if (channel === "in_app") return t("In-app");
  if (channel === "email") return t("Email");
  if (channel === "push") return t("Push");
  return channel;
}

function deviceLabel(token: PushToken, t: Translate): string {
  if (token.platform === "ios") return t("iOS device");
  if (token.platform === "android") return t("Android device");
  return token.platform;
}

export default function NotificationsScreen() {
  const { colors, styles } = useTheme(createStyles);
  const router = useRouter();
  const { t, locale } = useLocale();
  const { preferences } = usePreferences();
  const statusLabels = getStatusLabels(t);
  const { token } = useAuth();
  const notifications = useMyNotifications(token);
  const pushTokens = useMyPushTokens(token);
  const items = notifications.data?.pages.flatMap((page) => page.items) ?? [];
  const devices = pushTokens.data?.items ?? [];
  const activeDevices = devices.filter((device) => !device.revoked_at).length;
  const pushUnavailable = pushTokens.isError && devices.length === 0;
  const refreshing = notifications.isRefetching || pushTokens.isRefetching;

  function refresh() {
    void notifications.refetch();
    void pushTokens.refetch();
  }

  if (!token) {
    return (
      <View style={styles.screen}>
        <EmptyState
          actionLabel={t("Sign in")}
          body={t("Sign in with your email to see delivery status for holds, requests, restock alerts, favorite-shop stock updates, and wishlist cards.")}
          icon="log-in-outline"
          onAction={() => router.replace("/account")}
          title={t("Sign in to view notifications")}
        />
      </View>
    );
  }

  if (notifications.isLoading || pushTokens.isLoading) {
    return <LoadingState label={t("Loading notification delivery…")} />;
  }

  if (notifications.error) {
    return (
      <ErrorState
        message={t(
          notifications.error instanceof Error
            ? notifications.error.message
            : "Could not load your notification delivery log.",
        )}
        onRetry={() => void notifications.refetch()}
      />
    );
  }

  const when = (value: string) => formatDateTime(value, { locale, timeFormat: preferences.timeFormat });

  return (
    <Page refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
      <PageIntro>{t("What we sent you, and whether it reached you.")}</PageIntro>

      <Columns rightShare={2}
        left={
          <>
            <Panel
              title={t("Your devices")}
              note={
                pushUnavailable || devices.length > 0
                  ? undefined
                  : t("No device gets push notifications yet. Turn them on from your account on the phone you use.")
              }
            >
              {pushUnavailable ? (
                <Notice tone="danger">{t("Could not load push-device status.")}</Notice>
              ) : (
                devices.map((device) => (
                  <View key={device.id}>
                    <View style={styles.top}>
                      <Text style={styles.label}>{deviceLabel(device, t)}</Text>
                      <Text style={[styles.status, device.revoked_at ? styles.quiet : styles.good]}>
                        {device.revoked_at ? t("Turned off") : t("Active")}
                      </Text>
                    </View>
                    <Text style={styles.small}>{t("Added {date}", { date: when(device.created_at) })}</Text>
                    {device.failure_count > 0 ? (
                      <Text style={styles.problem}>
                        {t("{count} failed {count|attempt|attempts}", { count: device.failure_count })}
                        {device.last_failure_at ? `, ${t("last {date}", { date: when(device.last_failure_at) })}` : ""}
                      </Text>
                    ) : null}
                  </View>
                ))
              )}
              <PrimaryButton
                label={activeDevices > 0 ? t("Manage push settings") : t("Enable push notifications")}
                onPress={() => router.push("/account")}
                variant="secondary"
              />
            </Panel>
          </>
        }
        right={
          <>
            {items.length === 0 ? (
              <EmptyState
                body={t("When a hold is ready, a special order is quoted, a restock alert is sent, or a favorite shop adds stock, its delivery status will appear here.")}
                icon="notifications-outline"
                title={t("No notification activity yet")}
              />
            ) : (
              <>
                <Text accessibilityRole="header" style={styles.heading}>
                  {t("Recent notifications")}
                </Text>
                {items.map((item) => (
                  <Panel key={`${item.id}`}>
                    <View>
                      <View style={styles.top}>
                        <Text numberOfLines={2} style={styles.label}>
                          {item.title}
                        </Text>
                        <Text style={[styles.status, { color: statusColors(colors)[item.status] }]}>
                          {statusLabels[item.status]}
                        </Text>
                      </View>
                      <Text style={styles.small}>
                        {shopName(item, t)}, {channelLabel(item.channel, t)}
                      </Text>
                      <Text style={styles.small}>
                        {when(item.created_at)}
                        {item.attempts > 1 ? `, ${t("{count} attempts", { count: item.attempts })}` : ""}
                      </Text>
                      {item.error && item.status !== "sent" ? (
                        <Text style={styles.problem}>{t(item.error)}</Text>
                      ) : null}
                    </View>
                  </Panel>
                ))}
              </>
            )}

            {notifications.hasNextPage ? (
              <PrimaryButton
                label={t("Load older notifications")}
                loading={notifications.isFetchingNextPage}
                onPress={() => void notifications.fetchNextPage()}
                variant="secondary"
              />
            ) : null}

            {items.some((item) => item.status === "skipped") ? (
              <Text style={styles.footnote}>
                {t("Skipped means notifications were off for your account or device at that time.")}
              </Text>
            ) : null}
          </>
        }
      />
    </Page>
  );
}

const createStyles = (colors: Colors) => {
  const ui = look(colors);
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    heading: { ...ui.heading, marginHorizontal: 4 },
    top: { flexDirection: "row", justifyContent: "space-between", gap: spacing.md },
    label: { ...ui.label, flex: 1 },
    small: ui.small,
    status: { ...ui.small, fontWeight: "600" },
    good: { color: colors.success },
    quiet: { color: colors.inkMuted },
    problem: { ...ui.small, color: colors.danger },
    footnote: { ...ui.small, marginHorizontal: 4 },
  });
};
