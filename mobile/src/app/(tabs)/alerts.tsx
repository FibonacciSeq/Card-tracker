import { Ionicons } from "@expo/vector-icons";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { deleteMyRestockAlert, unsubscribeRestockAlert } from "../../api/client";
import { accountKeys, useMyRestockAlerts } from "../../api/queries";
import { EmptyState } from "../../components/EmptyState";
import { LoadingState } from "../../components/LoadingState";
import { PrimaryButton } from "../../components/PrimaryButton";
import { mergeRestockAlerts, type AlertListItem } from "../../lib/accountMerge";
import { formatDateTime, titleCase } from "../../lib/format";
import { useAuth } from "../../state/auth";
import { useLocale } from "../../state/locale";
import { usePreferences } from "../../state/preferences";
import { useRestockAlerts } from "../../state/restockAlerts";
import { useTheme } from "../../state/theme";
import { radii, spacing, type, type Colors } from "../../theme";

export default function AlertsScreen() {
  const { colors, styles } = useTheme(createStyles);
  const router = useRouter();
  const insets = useSafeAreaInsets();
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

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={{
          padding: spacing.lg,
          paddingBottom: insets.bottom + spacing.xxl,
          gap: spacing.lg,
        }}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.intro}>
          <Text style={styles.eyebrow}>{t("RESTOCK ALERTS")}</Text>
          <Text style={styles.title}>{t("We’ll tell you when it’s back.")}</Text>
          <Text style={styles.subtitle}>
            {t("One-off notifications for the exact card variant you asked about. No newsletter.")}
          </Text>
        </View>

        {error ? (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {allAlerts.length === 0 ? (
          <EmptyState
            icon="notifications-outline"
            title={t("No restock alerts")}
            body={t("Open a sold-out card at a shop and ask to be notified when it returns.")}
            actionLabel={t("Browse shops")}
            onAction={() => router.replace("/")}
          />
        ) : (
          <View style={styles.list}>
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
                  style={({ pressed }) => [styles.cardMain, pressed && styles.pressed]}
                >
                  <View style={styles.cardTop}>
                    <View style={styles.cardTitleWrap}>
                      <Text style={styles.shop}>{alert.shopName}</Text>
                      <Text numberOfLines={2} style={styles.cardName}>
                        {alert.cardName}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={colors.inkMuted} />
                  </View>
                  <Text style={styles.variant}>
                    {t(titleCase(alert.finish))} · {t(alert.condition)} ·{" "}
                    {alert.language.toUpperCase()}
                  </Text>
                  <Text style={styles.email}>{alert.email}</Text>
                  <Text style={styles.created}>{t("Added {date}", { date: formatDateTime(alert.createdAt, { locale, timeFormat: preferences.timeFormat }) })}</Text>
                </Pressable>

                <Pressable
                  accessibilityLabel={t("Remove restock alert for {card}", { card: alert.cardName })}
                  accessibilityRole="button"
                  onPress={() => {
                    setError(null);
                    setConfirming(alert);
                  }}
                  style={({ pressed }) => [styles.removeButton, pressed && styles.pressed]}
                >
                  <Ionicons name="trash-outline" size={16} color={colors.danger} />
                  <Text style={styles.removeLabel}>{t("Remove alert")}</Text>
                </Pressable>
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      <Modal
        animationType="fade"
        onRequestClose={() => setConfirming(null)}
        transparent
        visible={confirming !== null}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalIcon}>
              <Ionicons name="notifications-off-outline" size={24} color={colors.danger} />
            </View>
            <Text style={styles.modalTitle}>{t("Remove this alert?")}</Text>
            <Text style={styles.modalBody}>
              {confirming
                ? t("You will not be notified when {card} is back at {shop}.", {
                    card: confirming.cardName,
                    shop: confirming.shopName,
                  })
                : ""}
            </Text>
            {error ? <Text style={styles.modalError}>{error}</Text> : null}
            <PrimaryButton
              label={t("Keep alert")}
              onPress={() => setConfirming(null)}
              variant="secondary"
            />
            <PrimaryButton
              label={t("Remove alert")}
              loading={busyId === confirming?.id}
              onPress={() => {
                if (confirming) void unsubscribe(confirming);
              }}
              variant="danger"
            />
          </View>
        </View>
      </Modal>
    </View>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  intro: {
    backgroundColor: colors.primaryFill,
    borderRadius: radii.lg,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  eyebrow: {
    color: colors.onFillMuted,
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 1.4,
  },
  title: { color: colors.white, fontSize: type.title, fontWeight: "900", letterSpacing: -0.4 },
  subtitle: { color: colors.onFillMuted, fontSize: type.small, lineHeight: 19 },
  list: { gap: spacing.md },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.lg,
    overflow: "hidden",
  },
  cardMain: { padding: spacing.lg, gap: spacing.xs },
  cardTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  cardTitleWrap: { flex: 1, gap: 2 },
  shop: { color: colors.inkMuted, fontSize: type.tiny, fontWeight: "700" },
  cardName: { color: colors.ink, fontSize: type.body, fontWeight: "800", lineHeight: 20 },
  variant: { color: colors.inkMuted, fontSize: type.small },
  email: { color: colors.ink, fontSize: type.small, fontWeight: "700", marginTop: spacing.xs },
  created: { color: colors.inkMuted, fontSize: type.tiny },
  removeButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
    minHeight: 44,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    backgroundColor: colors.dangerSoft,
  },
  removeLabel: { color: colors.danger, fontSize: type.small, fontWeight: "800" },
  pressed: { opacity: 0.82 },
  errorBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    backgroundColor: colors.dangerSoft,
    borderRadius: radii.md,
    padding: spacing.md,
  },
  errorText: { flex: 1, color: colors.danger, fontSize: type.small, lineHeight: 19 },
  modalOverlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.xl,
  },
  modalCard: {
    width: "100%",
    maxWidth: 420,
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: spacing.xl,
    gap: spacing.md,
  },
  modalIcon: {
    width: 46,
    height: 46,
    borderRadius: 16,
    backgroundColor: colors.dangerSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  modalTitle: { color: colors.ink, fontSize: type.title, fontWeight: "900" },
  modalBody: {
    color: colors.inkMuted,
    fontSize: type.body,
    lineHeight: 22,
    marginBottom: spacing.sm,
  },
  modalError: { color: colors.danger, fontSize: type.small, lineHeight: 19 },
});
