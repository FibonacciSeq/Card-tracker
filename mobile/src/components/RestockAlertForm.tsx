import { Ionicons } from "@expo/vector-icons";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import {
  createRestockAlert,
  deleteMyRestockAlert,
  unsubscribeRestockAlert,
} from "../api/client";
import { accountKeys, useMyRestockAlerts } from "../api/queries";
import type { RestockAlertCreate, StockItem } from "../api/types";
import {
  accountAlertToItem,
  guestAlertToItem,
  readShop,
  type AlertListItem,
} from "../lib/accountMerge";
import { useAuth } from "../state/auth";
import { useLocale } from "../state/locale";
import { useRestockAlerts } from "../state/restockAlerts";
import { Field } from "./Field";
import { PrimaryButton } from "./PrimaryButton";
import { useTheme } from "../state/theme";
import { radii, spacing, type, type Colors } from "../theme";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Props = {
  shopSlug: string;
  shopName: string;
  item: StockItem;
};

export function RestockAlertForm({ shopSlug, shopName, item }: Props) {
  const { colors, styles } = useTheme(createStyles);
  const queryClient = useQueryClient();
  const { t } = useLocale();
  const { customer, token } = useAuth();
  const { findForVariant, getToken, hydrated, remove, save } = useRestockAlerts();
  const accountAlerts = useMyRestockAlerts(token);
  const accountSaved = accountAlerts.data?.items.find((row) => {
    const shop = readShop(row.shop);
    return (
      shop.slug === shopSlug &&
      row.card_id === item.card.id &&
      row.finish === item.finish &&
      row.condition === item.condition &&
      row.language === item.language
    );
  });
  // The account list knows whether an alert was already sent; the copy on this
  // device does not, so it only counts until that list is loaded.
  const guestSaved = accountAlerts.data
    ? undefined
    : findForVariant(shopSlug, item.card.id, item.finish, item.condition, item.language);
  const saved: AlertListItem | null = accountSaved
    ? accountAlertToItem(accountSaved)
    : guestSaved
      ? guestAlertToItem(guestSaved)
      : null;

  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [unsubscribing, setUnsubscribing] = useState(false);

  async function subscribe() {
    if (!hydrated) return;
    const value = (token ? (customer?.email ?? "") : email).trim();
    if (!EMAIL.test(value)) {
      setEmailError(t("Enter a valid email address."));
      return;
    }
    setEmailError(null);
    setSubmitError(null);
    setSubmitting(true);
    try {
      const payload: RestockAlertCreate = {
        email: value,
        name: name.trim() || null,
        card_id: item.card.id,
        finish: item.finish as RestockAlertCreate["finish"],
        condition: item.condition as RestockAlertCreate["condition"],
        language: item.language,
      };
      const alert = await createRestockAlert(shopSlug, payload, token);
      await save(alert, {
        shopSlug,
        shopName,
        cardName: item.card.name,
        stockId: item.stock_id,
      });
      if (token) {
        await queryClient.invalidateQueries({ queryKey: accountKeys.restockAlerts });
      }
      setEmail("");
      setName("");
    } catch (error) {
      setSubmitError(t(error instanceof Error ? error.message : "Could not save this alert."));
    } finally {
      setSubmitting(false);
    }
  }

  async function unsubscribe() {
    if (!saved) return;
    setSubmitError(null);
    setUnsubscribing(true);
    try {
      if (saved.source === "account") {
        if (!token) throw new Error(t("Sign in again to remove this alert."));
        await deleteMyRestockAlert(saved.id, token);
        await queryClient.invalidateQueries({ queryKey: accountKeys.restockAlerts });
      } else {
        const guestToken = await getToken(saved.id);
        if (!guestToken) {
          throw new Error(
            t("This alert is missing its guest token. Add it again from this device."),
          );
        }
        await unsubscribeRestockAlert(shopSlug, saved.id, guestToken);
      }
      await remove(saved.id);
    } catch (error) {
      setSubmitError(t(error instanceof Error ? error.message : "Could not remove this alert."));
    } finally {
      setUnsubscribing(false);
    }
  }

  if (!hydrated || (token && accountAlerts.isLoading)) {
    return (
      <View style={styles.panel}>
        <Text style={styles.body}>{t("Loading your alerts…")}</Text>
      </View>
    );
  }

  return (
    <View style={styles.panel}>
      <View style={styles.headingRow}>
        <View style={styles.icon}>
          <Ionicons name="notifications-outline" size={19} color={colors.primary} />
        </View>
        <View style={styles.headingText}>
          <Text style={styles.title}>
            {saved ? t("You’re on the list") : t("Notify me")}
          </Text>
          <Text style={styles.body}>
            {saved
              ? saved.source === "account"
                ? t("We’ll notify you when this exact variant is back at {shop}.", {
                    shop: shopName,
                  })
                : t("Saved for {email}. Sign in with this email to get notified when it’s back.", {
                    email: saved.email,
                  })
              : token
                ? t("Get a notification when this variant is back in stock.")
                : t("Save this variant and we’ll notify you once you sign in with this email.")}
          </Text>
        </View>
      </View>

      {saved ? (
        <View style={styles.savedBox}>
          <Ionicons name="checkmark-circle-outline" size={18} color={colors.success} />
          <Text style={styles.savedText}>
            {saved.source === "account"
              ? t("Your alert is saved to your account.")
              : t("Your alert is saved on this device.")}
          </Text>
        </View>
      ) : (
        <View style={styles.form}>
          {token ? (
            <Field
              editable={false}
              label={t("Email")}
              onChangeText={() => undefined}
              value={customer?.email ?? ""}
            />
          ) : (
            <Field
              autoCapitalize="none"
              autoComplete="email"
              error={emailError}
              keyboardType="email-address"
              label={t("Email")}
              onChangeText={setEmail}
              placeholder={t("you@example.com")}
              textContentType="emailAddress"
              value={email}
            />
          )}
          <Field
            autoCapitalize="words"
            autoComplete="name"
            label={t("Name (optional)")}
            onChangeText={setName}
            placeholder={t("Your name")}
            textContentType="name"
            value={name}
          />
        </View>
      )}

      {submitError ? (
        <View style={styles.errorBox}>
          <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
          <Text style={styles.errorText}>{submitError}</Text>
        </View>
      ) : null}

      {saved ? (
        <PrimaryButton
          label={t("Remove this alert")}
          loading={unsubscribing}
          onPress={() => void unsubscribe()}
          variant="secondary"
        />
      ) : (
        <PrimaryButton
          label={token ? t("Notify me when it’s back") : t("Save this alert")}
          loading={submitting}
          onPress={() => void subscribe()}
        />
      )}

      <Text style={styles.note}>
        {t(
          "A single back-in-stock notification, not a newsletter. You can remove it at any time.",
        )}
      </Text>
    </View>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  panel: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.lg,
    padding: spacing.lg,
    gap: spacing.md,
  },
  headingRow: { flexDirection: "row", gap: spacing.md, alignItems: "center" },
  icon: {
    width: 38,
    height: 38,
    borderRadius: 13,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  headingText: { flex: 1, gap: 2 },
  title: { color: colors.ink, fontSize: type.heading, fontWeight: "900" },
  body: { color: colors.inkMuted, fontSize: type.small, lineHeight: 19 },
  form: { gap: spacing.md },
  savedBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.successSoft,
    borderRadius: radii.md,
    padding: spacing.md,
  },
  savedText: { flex: 1, color: colors.success, fontSize: type.small, fontWeight: "700" },
  errorBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    backgroundColor: colors.dangerSoft,
    borderRadius: radii.md,
    padding: spacing.md,
  },
  errorText: { flex: 1, color: colors.danger, fontSize: type.small, lineHeight: 19 },
  note: {
    color: colors.inkMuted,
    fontSize: type.tiny,
    lineHeight: 17,
    textAlign: "center",
  },
});
