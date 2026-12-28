import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { RefreshControl, Share, StyleSheet, Text, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";

import {
  acceptCardRequest,
  acceptMyCardRequest,
  cancelCardRequest,
  cancelMyCardRequest,
} from "../../api/client";
import {
  accountKeys,
  queryKeys,
  useGuestCardRequest,
  useMyCardRequest,
} from "../../api/queries";
import type { AccountCardRequest, CardRequest } from "../../api/types";
import { Columns } from "../../components/Columns";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { EmptyState } from "../../components/EmptyState";
import { LoadingState } from "../../components/LoadingState";
import { Notice } from "../../components/Notice";
import { OrderHero } from "../../components/OrderHero";
import { Page } from "../../components/Page";
import { Facts, Panel } from "../../components/Panel";
import { PrimaryButton } from "../../components/PrimaryButton";
import { TextButton } from "../../components/TextButton";
import { readShop } from "../../lib/accountMerge";
import { formatDateTime, formatMoney, formatRemaining } from "../../lib/format";
import { copyText, printText } from "../../lib/stockText";
import { useNow } from "../../lib/useNow";
import { useLocale } from "../../state/locale";
import { usePreferences } from "../../state/preferences";
import { useAuth } from "../../state/auth";
import { useSpecialOrders } from "../../state/specialOrders";
import { useTheme } from "../../state/theme";
import { look, spacing, type Colors } from "../../theme";

// UI-only copy of the backend CARD_REQUEST_ACTIVE_STATUSES tuple; the API
// serializes status as a plain string.
const ACTIVE = new Set(["REQUESTED", "QUOTED", "ACCEPTED"]);

export default function RequestScreen() {
  const { colors, styles } = useTheme(createStyles);
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { get, getToken, hydrated, update } = useSpecialOrders();
  const { isAuthenticated, token: accountToken } = useAuth();
  const { t, locale } = useLocale();
  const { preferences } = usePreferences();
  const saved = get(id);
  const [token, setToken] = useState<string | null>(null);
  const [tokenLoaded, setTokenLoaded] = useState(false);
  const [acting, setActing] = useState(false);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const now = useNow();

  const accountQuery = useMyCardRequest(id, accountToken);
  const accountRequest = isAuthenticated ? accountQuery.data : undefined;
  const requestQuery = useGuestCardRequest(id, saved?.shopSlug ?? "", token);
  const accountShop = accountRequest ? readShop(accountRequest.shop) : null;
  const shopName = accountShop?.name ?? saved?.shopName ?? t("Shop");
  const shopSlug = accountShop?.slug ?? saved?.shopSlug ?? "";

  useEffect(() => {
    let active = true;
    getToken(id)
      .then((value) => {
        if (active) setToken(value);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setTokenLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [getToken, id]);

  useEffect(() => {
    if (!requestQuery.data) return;
    const { access_token: _accessToken, ...rest } = requestQuery.data;
    update(id, rest);
  }, [id, requestQuery.data, update]);

  if (!hydrated || !tokenLoaded || (accountToken && accountQuery.isLoading)) {
    return <LoadingState label={t("Loading special order…")} />;
  }

  if (!saved && !accountRequest) {
    return (
      <EmptyState
        icon="sparkles-outline"
        title={t("Request not found")}
        body={t("This special order is not stored on this device or linked to your signed-in email.")}
        actionLabel={t("My requests")}
        onAction={() => router.replace("/requests")}
      />
    );
  }

  const request: CardRequest | AccountCardRequest =
    accountRequest ?? requestQuery.data ?? saved!;
  const quoteExpiresAt = request.quote_expires_at
    ? new Date(request.quote_expires_at).getTime()
    : null;
  const quoteExpired = quoteExpiresAt !== null && quoteExpiresAt <= now;
  const canAccept = request.status === "QUOTED" && !quoteExpired;
  const canCancel = ACTIVE.has(request.status);

  async function accept() {
    setActing(true);
    setActionError(null);
    try {
      if (accountRequest && accountToken) {
        const updated = await acceptMyCardRequest(id, accountToken);
        queryClient.setQueryData(accountKeys.cardRequest(id), updated);
        await queryClient.invalidateQueries({ queryKey: accountKeys.cardRequests });
        if (saved) {
          const { access_token: _accessToken, ...rest } = updated;
          update(id, rest);
        }
      } else {
        if (!token || !saved) return;
        const updated = await acceptCardRequest(id, saved.shopSlug, token);
        const { access_token: _accessToken, ...rest } = updated;
        update(id, rest);
        queryClient.setQueryData([...queryKeys.cardRequest(id), token], updated);
      }
    } catch (error) {
      setActionError(t(error instanceof Error ? error.message : "Could not accept this quote."));
      void (accountRequest ? accountQuery.refetch() : requestQuery.refetch());
    } finally {
      setActing(false);
    }
  }

  async function cancel() {
    setActing(true);
    setActionError(null);
    try {
      if (accountRequest && accountToken) {
        const updated = await cancelMyCardRequest(id, accountToken);
        queryClient.setQueryData(accountKeys.cardRequest(id), updated);
        await queryClient.invalidateQueries({ queryKey: accountKeys.cardRequests });
        if (saved) {
          const { access_token: _accessToken, ...rest } = updated;
          update(id, rest);
        }
      } else {
        if (!token || !saved) return;
        const updated = await cancelCardRequest(id, saved.shopSlug, token);
        const { access_token: _accessToken, ...rest } = updated;
        update(id, rest);
        queryClient.setQueryData([...queryKeys.cardRequest(id), token], updated);
      }
      setConfirmingCancel(false);
    } catch (error) {
      setActionError(
        t(error instanceof Error ? error.message : "Could not cancel this request."),
      );
      void (accountRequest ? accountQuery.refetch() : requestQuery.refetch());
    } finally {
      setActing(false);
    }
  }

  async function share() {
    try {
      await Share.share({
        message: t("My Card Tracker special order at {shopName}: #{publicRef}", {
          shopName,
          publicRef: request.public_ref,
        }),
      });
    } catch {
      // A dismissed or unsupported share sheet is not an error.
    }
  }

  const when = (value: string) => formatDateTime(value, { locale, timeFormat: preferences.timeFormat });
  const canAct = Boolean(token || accountRequest);
  const showsSavedCopy =
    !accountRequest && (requestQuery.isError || (accountToken && accountQuery.isError)) && saved;

  return (
    <>
      <Stack.Screen options={{ title: t("Special order") }} />
      <Page
        refreshControl={
          <RefreshControl
            onRefresh={() => void (accountRequest ? accountQuery.refetch() : requestQuery.refetch())}
            refreshing={accountRequest ? accountQuery.isRefetching : requestQuery.isRefetching}
            tintColor={colors.primary}
          />
        }
      >
        <Columns
          left={
            <>
              <OrderHero
                message={statusMessage(request.status, quoteExpired, t)}
                reference={request.public_ref}
                shopName={shopName}
                status={request.status}
              >
                {request.status === "ACCEPTED" ? (
                  <Text style={styles.body}>
                    {t("It will reserve the card at its current shelf price and let you know when it is ready.")}
                  </Text>
                ) : null}
                {request.status === "CONVERTED" ? (
                  <Text style={styles.body}>
                    {request.reservation_ref
                      ? t("Your card is reserved under #{reservationRef}. Show that reference at the shop when you collect it.", {
                          reservationRef: request.reservation_ref,
                        })
                      : t("Show the hold's code at the shop when you collect it.")}
                  </Text>
                ) : null}
                {showsSavedCopy ? (
                  <Text style={styles.small}>{t("Showing the copy saved on this device.")}</Text>
                ) : null}
              </OrderHero>

              {request.status === "QUOTED" && request.quote_price ? (
                <Panel tone={quoteExpired ? "plain" : "answer"} title={t("The shop's quote")}>
                  <View>
                    <Text style={styles.price}>{formatMoney(request.quote_price, locale)}</Text>
                    {request.quote_expires_at ? (
                      <Text style={styles.label}>
                        {quoteExpired
                          ? t("This quote has expired")
                          : t("Accept within {remaining}", {
                              remaining: formatRemaining(request.quote_expires_at, now, t),
                            })}
                      </Text>
                    ) : null}
                  </View>
                  {request.vendor_note ? <Text style={styles.body}>{request.vendor_note}</Text> : null}
                  {canAccept && canAct ? (
                    <PrimaryButton label={t("Accept this quote")} loading={acting} onPress={() => void accept()} />
                  ) : null}
                  <Text style={[styles.small, styles.onTone]}>
                    {t("The final price can differ: your hold uses the card's shelf price when the shop reserves it.")}
                  </Text>
                </Panel>
              ) : null}
            </>
          }
          right={
            <>
              <Panel title={t("What you asked for")}>
                <View>
                  <Text style={styles.label}>
                    {request.quantity > 1 ? `${request.quantity} × ` : ""}
                    {request.requested_name}
                  </Text>
                  <Text style={styles.small}>
                    {[printText(request) || t("Any set"), copyText(request, t)].join(", ")}
                  </Text>
                </View>
                {request.vendor_note && request.status !== "QUOTED" ? (
                  <Notice title={t("Note from the shop")}>{request.vendor_note}</Notice>
                ) : null}
                <Facts
                  rows={[
                    request.target_price
                      ? { label: t("Your target price"), value: formatMoney(request.target_price, locale) }
                      : null,
                    { label: t("Requested"), value: when(request.created_at) },
                    { label: t("Updated"), value: when(request.updated_at) },
                  ]}
                />
              </Panel>

              {actionError && !confirmingCancel ? <Notice tone="danger">{actionError}</Notice> : null}

              <View style={styles.actions}>
                <PrimaryButton label={t("Share this code")} onPress={() => void share()} variant="secondary" />
                {ACTIVE.has(request.status) ? null : (
                  <PrimaryButton
                    label={t("Browse this shop")}
                    onPress={() => router.push(`/shop/${shopSlug}`)}
                    variant="secondary"
                  />
                )}
                {canCancel && canAct ? (
                  <TextButton
                    label={t("Cancel this request")}
                    onPress={() => {
                      setActionError(null);
                      setConfirmingCancel(true);
                    }}
                    style={styles.centered}
                    tone="danger"
                  />
                ) : null}
              </View>

              {canAct ? null : (
                <Text style={[styles.small, styles.centeredText]}>
                  {t("This request was saved without a guest token, so live updates are unavailable.")}
                </Text>
              )}
            </>
          }
        />
      </Page>

      <ConfirmDialog
        visible={confirmingCancel}
        title={t("Cancel this request?")}
        body={t("The shop will stop looking for this card. You can send a new request later.")}
        error={actionError}
        keepLabel={t("Keep request")}
        confirmLabel={t("Cancel request")}
        busy={acting}
        onKeep={() => setConfirmingCancel(false)}
        onConfirm={() => void cancel()}
      />
    </>
  );
}

function statusMessage(
  status: string,
  quoteExpired: boolean,
  t: ReturnType<typeof useLocale>["t"],
): string {
  switch (status) {
    case "REQUESTED":
      return t("The shop is checking whether it can source this card.");
    case "QUOTED":
      return quoteExpired
        ? t("The quote expired. Ask the shop for a fresh one.")
        : t("The shop found it. Review the quote below.");
    case "ACCEPTED":
      return t("The shop is preparing your card.");
    case "CONVERTED":
      return t("Your card is in and reserved.");
    case "DECLINED":
      return t("The shop could not source this card this time.");
    case "EXPIRED":
      return t("This request expired.");
    case "CANCELLED":
      return t("You cancelled this request.");
    default:
      return "";
  }
}

const createStyles = (colors: Colors) => {
  const ui = look(colors);
  return StyleSheet.create({
    body: ui.body,
    small: ui.small,
    label: ui.label,
    onTone: { color: colors.ink },
    price: ui.display,
    actions: { gap: spacing.sm },
    centered: { alignSelf: "center" },
    centeredText: { textAlign: "center" },
  });
};
