import { Ionicons } from "@expo/vector-icons";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { deleteMyRestockAlert, unsubscribeRestockAlert } from "../../api/client";
import { accountKeys, useMyRestockAlerts } from "../../api/queries";
import { Grid } from "../../components/Columns";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState, LoadingState } from "../../components/LoadingState";
import { Page, PageIntro } from "../../components/Page";
import { TextButton } from "../../components/TextButton";
import { mergeRestockAlerts, type AlertListItem } from "../../lib/accountMerge";
import { formatDateTime } from "../../lib/format";
import { copyText } from "../../lib/stockText";
import { useAuth } from "../../state/auth";
import { useLocale } from "../../state/locale";
import { usePreferences } from "../../state/preferences";
import { useRestockAlerts } from "../../state/restockAlerts";
import { useTheme } from "../../state/theme";
import { look, spacing, type Colors } from "../../theme";

export default function AlertsScreen() {
  const { colors, styles } = useTheme(createStyles);
  const router = useRouter();
  const queryClient = useQueryClient();
  const { t, locale } = useLocale();
  const { preferences } = usePreferences();
  const { isAuthenticated, token } = useAuth();
  const { alerts, getToken, hydrated, remove } = useRestockAlerts();
  const accountAlerts = useMyRestockAlerts(token);
  const allAlerts = mergeRestockAlerts(
    isAuthenticated ? (accountAlerts.data?.items ?? []) : [],
    isAuthenticated ? [] : alerts,
  );
  const [confirming, setConfirming] = useState<AlertListItem | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function unsubscribe(alert: AlertListItem) {
    setError(null);
    setBusyId(alert.id);
    try {
      if (alert.source === "account") {
        if (!token) throw new Error(t("Sign in again to remove this alert."));
        await deleteMyRestockAlert(alert.id, token);
        await queryClient.invalidateQueries({ queryKey: accountKeys.restockAlerts });
      } else {
        const guestToken = await getToken(alert.id);
        if (!guestToken) {
          throw new Error(t("This alert is missing its guest token. Add it again from a card page."));
        }
        await unsubscribeRestockAlert(alert.shopSlug, alert.id, guestToken);
      }
      await remove(alert.id);
      setConfirming(null);
    } catch (caught) {
      setError(t(caught instanceof Error ? caught.message : "Could not remove this alert."));
    } finally {
      setBusyId(null);
    }
  }

  if (!hydrated || (token && accountAlerts.isLoading)) {
    return <LoadingState label={t("Loading alerts…")} />;
  }

  // An empty page would say that there are none.
  if (isAuthenticated && accountAlerts.isError && !accountAlerts.data) {
    return (
      <ErrorState
        message={t("We could not load your restock alerts. Check your connection and try again.")}
        onRetry={() => void accountAlerts.refetch()}
      />
    );
  }

  return (
    <>
      <Page>
        {allAlerts.length === 0 ? (
          <EmptyState
            icon="notifications-outline"
            title={t("No restock alerts")}
            body={t("Open a sold-out card at a shop and ask to be notified when it returns.")}
            actionLabel={t("Browse shops")}
            onAction={() => router.replace("/")}
          />
        ) : (
          <>
            <PageIntro>{t("We'll tell you once when each of these cards is back at its shop.")}</PageIntro>
            <Grid>
              {allAlerts.map((alert) => (
                <View key={alert.id} style={styles.card}>
                  <Pressable
                    accessibilityHint={t("Opens the card in the shop")}
                    accessibilityRole="button"
                    onPress={() =>
                      router.push(
                        alert.stockId
                          ? `/shop/${alert.shopSlug}/card/${alert.stockId}`
                          : `/shop/${alert.shopSlug}`,
                      )
                    }
                    style={({ pressed }) => [styles.open, pressed && styles.pressed]}
                  >
                    <View style={styles.text}>
                      <Text numberOfLines={2} style={styles.name}>
                        {alert.cardName}
                      </Text>
                      <Text style={styles.small}>{alert.shopName}</Text>
                      <Text style={styles.small}>{copyText(alert, t)}</Text>
                      {/* A guest can use a different email for every alert. */}
                      {alert.source === "account" ? null : <Text style={styles.small}>{alert.email}</Text>}
                      <Text style={styles.small}>
                        {t("Added {date}", {
                          date: formatDateTime(alert.createdAt, { locale, timeFormat: preferences.timeFormat }),
                        })}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={colors.inkMuted} />
                  </Pressable>
                  <TextButton
                    accessibilityLabel={t("Remove restock alert for {card}", { card: alert.cardName })}
                    align="start"
                    label={t("Remove alert")}
                    onPress={() => {
                      setError(null);
                      setConfirming(alert);
                    }}
                    style={styles.remove}
                    tone="danger"
                  />
                </View>
              ))}
            </Grid>
          </>
        )}
      </Page>

      <ConfirmDialog
        visible={confirming !== null}
        title={t("Remove this alert?")}
        body={
          confirming
            ? t("You will not be notified when {card} is back at {shop}.", {
                card: confirming.cardName,
                shop: confirming.shopName,
              })
            : ""
        }
        error={error}
        keepLabel={t("Keep alert")}
        confirmLabel={t("Remove alert")}
        busy={busyId !== null}
        onKeep={() => setConfirming(null)}
        onConfirm={() => {
          if (confirming) void unsubscribe(confirming);
        }}
      />
    </>
  );
}

const createStyles = (colors: Colors) => {
  const ui = look(colors);
  return StyleSheet.create({
    card: { ...ui.panel, gap: 0, paddingBottom: spacing.xs },
    open: { flexDirection: "row", alignItems: "center", gap: spacing.md },
    text: { flex: 1, minWidth: 0 },
    name: ui.strong,
    small: ui.small,
    remove: { marginLeft: -spacing.xs },
    pressed: ui.pressed,
  });
};
