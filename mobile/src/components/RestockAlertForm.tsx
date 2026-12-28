import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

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
import { Notice } from "./Notice";
import { Panel } from "./Panel";
import { PrimaryButton } from "./PrimaryButton";
import { TextButton } from "./TextButton";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Props = {
  shopSlug: string;
  shopName: string;
  item: StockItem;
};

export function RestockAlertForm({ shopSlug, shopName, item }: Props) {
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
    return <Panel note={t("Loading your alerts…")} />;
  }

  return (
    <Panel
      tone="soft"
      title={saved ? t("You’re on the list") : t("Hear when it’s back")}
      note={
        saved
          ? saved.source === "account"
            ? t("We’ll notify you when this exact copy is back at {shop}.", { shop: shopName })
            : t("Saved for {email}. Sign in with this email to get notified when it’s back.", {
                email: saved.email,
              })
          : token
            ? t("You get one notification when this copy is back, and nothing else.")
            : t("Save this copy and we’ll notify you once you sign in with this email.")
      }
    >
      {saved || token ? null : (
        <>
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
          <Field
            autoCapitalize="words"
            autoComplete="name"
            label={t("Name (optional)")}
            onChangeText={setName}
            placeholder={t("Your name")}
            textContentType="name"
            value={name}
          />
        </>
      )}

      {/* A signed-in customer has no email field, so show its problem here. */}
      {submitError || (token && emailError) ? (
        <Notice tone="danger">{submitError ?? emailError ?? ""}</Notice>
      ) : null}

      {saved ? (
        <TextButton
          align="start"
          disabled={unsubscribing}
          label={t("Remove this alert")}
          onPress={() => void unsubscribe()}
          tone="danger"
        />
      ) : (
        <PrimaryButton
          label={token ? t("Notify me when it’s back") : t("Save this alert")}
          loading={submitting}
          onPress={() => void subscribe()}
        />
      )}
    </Panel>
  );
}
