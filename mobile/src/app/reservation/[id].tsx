import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useQueryClient } from "@tanstack/react-query";

import {
  ApiError,
  cancelMyReservation,
  cancelReservation,
  deleteMyReservation,
  deleteReservation,
} from "../../api/client";
import {
  accountKeys,
  queryKeys,
  useGuestReservation,
  useMyReservation,
  useShop,
} from "../../api/queries";
import type { CancellationReason, Reservation, SavedReservation } from "../../api/types";
import { Columns } from "../../components/Columns";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { EmptyState } from "../../components/EmptyState";
import { LoadingState } from "../../components/LoadingState";
import { Notice } from "../../components/Notice";
import { OrderHero } from "../../components/OrderHero";
import { Page } from "../../components/Page";
import { Facts, Panel } from "../../components/Panel";
import { PrimaryButton } from "../../components/PrimaryButton";
import { RadioRow } from "../../components/RadioRow";
import { TextButton } from "../../components/TextButton";
import {
  CANCELLATION_REASONS,
  cancellationBody,
  cancellationIsValid,
  cancellationReasonLabel,
} from "../../lib/cancellation";
import { formatDateTime, formatMoney, formatRemaining } from "../../lib/format";
import { holdLine } from "../../lib/holdLines";
import { hasRunOut, holdEnd, isOpenHold } from "../../lib/holdTime";
import { copyText, printText } from "../../lib/stockText";
import { useNow } from "../../lib/useNow";
import { useLocale } from "../../state/locale";
import { usePreferences } from "../../state/preferences";
import { useAuth } from "../../state/auth";
import { useReservations } from "../../state/reservations";
import { useTheme } from "../../state/theme";
import { look, radii, spacing, type, type Colors } from "../../theme";

// UI-only copy of the backend RESERVATION_TERMINAL_STATUSES tuple; the API
// serializes status as a plain string.
const TERMINAL = new Set(["COMPLETED", "CANCELLED", "EXPIRED"]);

function shopInfo(
  reservation: SavedReservation | Reservation,
  t: ReturnType<typeof useLocale>["t"],
): {
  slug: string;
  name: string;
} {
  const shop = reservation.shop as { slug?: string; name?: string };
  return {
    slug: typeof shop.slug === "string" ? shop.slug : "",
    name: typeof shop.name === "string" ? shop.name : t("Shop"),
  };
}

export default function ReservationScreen() {
  const { colors, styles } = useTheme(createStyles);
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { get, getToken, hydrated, remove, update } = useReservations();
  const { isAuthenticated, token: accountToken } = useAuth();
  const { t, locale } = useLocale();
  const { preferences } = usePreferences();
  const saved = get(id);
  const [token, setToken] = useState<string | null>(null);
  const [tokenLoaded, setTokenLoaded] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [cancelReason, setCancelReason] = useState<CancellationReason | "">("");
  const [cancelNote, setCancelNote] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const now = useNow();

  const accountQuery = useMyReservation(id, accountToken);
  const accountReservation = isAuthenticated ? accountQuery.data : undefined;
  const info = accountReservation
    ? shopInfo(accountReservation, t)
    : saved
      ? shopInfo(saved, t)
      : null;
  const shopQuery = useShop(info?.slug ?? "");
  const reservationQuery = useGuestReservation(id, info?.slug ?? "", token);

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
    if (!reservationQuery.data) return;
    const { access_token: _token, ...rest } = reservationQuery.data;
    update(id, rest);
  }, [id, reservationQuery.data, update]);

  if (!hydrated || !tokenLoaded || (accountToken && accountQuery.isLoading)) {
    return <LoadingState label={t("Loading reservation…")} />;
  }

  if (!saved && !accountReservation) {
    return (
      <EmptyState
        icon="receipt-outline"
        title={t("Reservation not found")}
        body={t("This hold is not stored on this device or linked to your signed-in email.")}
        actionLabel={t("Browse shops")}
        onAction={() => router.replace("/")}
      />
    );
  }

  const reservation = (accountReservation ?? reservationQuery.data ?? saved)!;
  const shop = shopQuery.data;
  const end = holdEnd(reservation);
  const expired = hasRunOut(reservation, now);
  const active = isOpenHold(reservation.status) && !expired;
  const terminal = TERMINAL.has(reservation.status);
  // The API decides whether this hold can still be cancelled; the shop may
  // opt into late cancellation, so status alone is not enough.
  const canCancel = reservation.can_cancel;
  const cancelReasonValid = cancellationIsValid(cancelReason, cancelNote);
  const payment = shop?.payment_instructions;
  const expiryText =
    reservation.status === "CANCELLED"
      ? t("This hold was cancelled")
      : reservation.status === "EXPIRED"
        ? // Only a request that was never confirmed ends without an end time.
          end
          ? t("This hold has expired")
          : t("This request ended without a confirmation")
        : reservation.status === "COMPLETED"
          ? t("This hold was completed")
          : expired
            ? t("This hold has expired")
            : end
              ? t("Collect within {remaining}", { remaining: formatRemaining(end, now, t) })
              : t("Your time to collect starts when the shop confirms");
  async function cancel() {
    if (!cancelReasonValid) {
      setActionError(t("Choose a reason before cancelling this hold."));
      return;
    }
    setCancelling(true);
    setActionError(null);
    const body = cancellationBody(cancelReason as CancellationReason, cancelNote);
    try {
      if (accountReservation && accountToken) {
        const updated = await cancelMyReservation(id, accountToken, body);
        queryClient.setQueryData(accountKeys.reservation(id), updated);
        await queryClient.invalidateQueries({ queryKey: accountKeys.reservations });
        if (saved) {
          const { access_token: _token, ...rest } = updated;
          update(id, rest);
        }
      } else {
        if (!token || !info) return;
        const updated = await cancelReservation(id, info.slug, token, body);
        const { access_token: _token, ...rest } = updated;
        update(id, rest);
        queryClient.setQueryData([...queryKeys.reservation(id), token], updated);
      }
      setConfirmingCancel(false);
      setCancelReason("");
      setCancelNote("");
    } catch (error) {
      setActionError(t(error instanceof Error ? error.message : "Could not cancel this hold."));
    } finally {
      setCancelling(false);
    }
  }

  async function removeHold() {
    setDeleting(true);
    setActionError(null);
    try {
      if (accountReservation && accountToken) {
        await deleteMyReservation(id, accountToken);
        queryClient.removeQueries({ queryKey: accountKeys.reservation(id) });
        await queryClient.invalidateQueries({ queryKey: accountKeys.reservations });
      } else if (token && info) {
        try {
          await deleteReservation(id, info.slug, token);
        } catch (caught) {
          // A stale device copy may already have been deleted elsewhere.
          if (!(caught instanceof ApiError && caught.status === 404)) throw caught;
        }
        queryClient.removeQueries({ queryKey: [...queryKeys.reservation(id), token] });
      }
      await remove(id);
      setConfirmingDelete(false);
      router.replace("/");
    } catch (error) {
      setActionError(t(error instanceof Error ? error.message : "Could not delete this hold."));
    } finally {
      setDeleting(false);
    }
  }

  async function share() {
    try {
      await Share.share({
        message: t("My Card Tracker hold at {shopName}: #{publicRef}", {
          shopName: info?.name ?? t("the shop"),
          publicRef: reservation.public_ref,
        }),
      });
    } catch {
      // Sharing is optional; a dismissed or unsupported share sheet is not an error.
    }
  }

  const when = (value: string) => formatDateTime(value, { locale, timeFormat: preferences.timeFormat });
  const showsSavedCopy =
    !accountReservation && (reservationQuery.isError || (accountToken && accountQuery.isError)) && saved;

  return (
    <>
      <Stack.Screen options={{ title: t("Your hold") }} />
      <Page>
        <Columns
          left={
            <>
              <OrderHero
                message={expiryText}
                reference={reservation.public_ref}
                shopName={info?.name ?? t("Shop")}
                status={reservation.status}
              >
                {reservation.status === "READY" && active ? (
                  <Text style={styles.body}>{t("Your cards are ready. Show this code at the shop.")}</Text>
                ) : active ? (
                  <Text style={styles.body}>{t("Show this code at the shop when you collect.")}</Text>
                ) : null}
                {showsSavedCopy ? (
                  <Text style={styles.small}>{t("Showing the copy saved on this device.")}</Text>
                ) : null}
              </OrderHero>

              {reservation.status === "CANCELLED" && (reservation.cancel_reason_code || reservation.cancel_note) ? (
                <Notice title={t("Cancellation reason")}>
                  {[cancellationReasonLabel(reservation.cancel_reason_code, t), reservation.cancel_note]
                    .filter(Boolean)
                    .join(": ")}
                </Notice>
              ) : null}
            </>
          }
          right={
            <>
              <Panel title={t("Your cards")}>
                {reservation.lines.map((line) => {
                  const { copies, takenOff, counts } = holdLine(line, reservation.lines);
                  return (
                    <View key={line.line_id} style={styles.line}>
                      <View style={styles.lineBody}>
                        <Text style={styles.label}>
                          {copies > 1 ? `${copies} × ` : ""}
                          {line.name}
                        </Text>
                        <Text style={styles.small}>
                          {[printText(line), copyText(line, t)].filter(Boolean).join(", ")}
                        </Text>
                        {takenOff > 0 ? (
                          <Text style={styles.takenOff}>
                            {counts
                              ? t("{count} {count|copy|copies} taken off this hold", { count: takenOff })
                              : t("Taken off this hold")}
                          </Text>
                        ) : null}
                      </View>
                      <Text style={counts ? styles.body : styles.struck}>
                        {formatMoney(
                          {
                            amount_minor: line.unit_price.amount_minor * copies,
                            currency: line.unit_price.currency,
                          },
                          locale,
                        )}
                      </Text>
                    </View>
                  );
                })}
                <View style={styles.total}>
                  <Text style={styles.note}>{t("Total")}</Text>
                  <Text style={styles.totalValue}>{formatMoney(reservation.total, locale)}</Text>
                </View>
                {payment ? <Text style={styles.note}>{payment}</Text> : null}
              </Panel>

              <Panel>
                <Facts
                  rows={[
                    { label: t("Placed"), value: when(reservation.created_at) },
                    active && reservation.confirm_by
                      ? { label: t("Waiting until"), value: when(reservation.confirm_by) }
                      : null,
                    active && end ? { label: t("Expires"), value: when(end) } : null,
                  ]}
                />
              </Panel>

              {active && !canCancel ? (
                <Notice title={t("Already confirmed")}>
                  {t("The shop has seen this order. Contact the shop to cancel it.")}
                </Notice>
              ) : null}

              {actionError && !confirmingCancel ? <Notice tone="danger">{actionError}</Notice> : null}

              <View style={styles.actions}>
                <PrimaryButton label={t("Share this code")} onPress={() => void share()} variant="secondary" />
                <PrimaryButton
                  label={t("Browse this shop")}
                  onPress={() => router.push(`/shop/${info?.slug ?? ""}`)}
                  variant="secondary"
                />
                {canCancel ? (
                  <TextButton
                    label={t("Cancel this hold")}
                    onPress={() => {
                      setCancelReason("");
                      setCancelNote("");
                      setActionError(null);
                      setConfirmingCancel(true);
                    }}
                    style={styles.centered}
                    tone="danger"
                  />
                ) : terminal ? (
                  <TextButton
                    disabled={deleting}
                    label={t("Delete this hold")}
                    onPress={() => setConfirmingDelete(true)}
                    style={styles.centered}
                    tone="danger"
                  />
                ) : null}
              </View>

              {!accountReservation && !token && !reservationQuery.isError ? (
                <Text style={[styles.small, styles.centeredText]}>
                  {t("This hold was saved without a guest token, so live updates are unavailable.")}
                </Text>
              ) : null}
            </>
          }
        />
      </Page>

      <ConfirmDialog
        visible={confirmingCancel}
        title={t("Cancel this hold?")}
        body={t("Tell the shop why, so it knows what happened.")}
        error={actionError}
        keepLabel={t("Keep my hold")}
        confirmLabel={t("Cancel hold")}
        busy={cancelling}
        disabled={!cancelReasonValid}
        onKeep={() => setConfirmingCancel(false)}
        onConfirm={() => void cancel()}
      >
        <ScrollView
          accessibilityRole="radiogroup"
          contentContainerStyle={styles.reasons}
          showsVerticalScrollIndicator={false}
          style={styles.reasonList}
        >
          {CANCELLATION_REASONS.map((item) => (
            <RadioRow
              key={item.value}
              label={t(item.label)}
              onPress={() => setCancelReason(item.value)}
              selected={cancelReason === item.value}
            />
          ))}
        </ScrollView>
        {cancelReason === "OTHER" ? (
          <TextInput
            accessibilityLabel={t("Cancellation note")}
            style={styles.noteInput}
            value={cancelNote}
            maxLength={200}
            placeholder={t("Tell us what happened")}
            placeholderTextColor={colors.inkMuted}
            onChangeText={setCancelNote}
          />
        ) : null}
      </ConfirmDialog>

      <ConfirmDialog
        visible={confirmingDelete}
        title={t("Delete this hold?")}
        body={t("It will be removed from your holds and this device. The shop keeps its reservation history.")}
        keepLabel={t("Keep this hold")}
        confirmLabel={t("Delete hold")}
        busy={deleting}
        onKeep={() => setConfirmingDelete(false)}
        onConfirm={() => {
          setConfirmingDelete(false);
          void removeHold();
        }}
      />
    </>
  );
}

const createStyles = (colors: Colors) => {
  const ui = look(colors);
  return StyleSheet.create({
    body: ui.body,
    note: ui.note,
    small: ui.small,
    takenOff: { ...ui.small, color: colors.accentText },
    struck: { ...ui.body, color: colors.inkMuted, textDecorationLine: "line-through" },
    label: ui.label,
    line: { flexDirection: "row", gap: spacing.md },
    lineBody: { flex: 1, minWidth: 0 },
    total: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      borderTopWidth: 1,
      borderTopColor: colors.line,
      paddingTop: spacing.md,
    },
    totalValue: ui.title,
    actions: { gap: spacing.sm },
    centered: { alignSelf: "center" },
    centeredText: { textAlign: "center" },
    // As tall as its reasons; scrolls only when the screen is too short.
    reasonList: { flexGrow: 0, flexShrink: 1, marginHorizontal: -spacing.sm },
    reasons: { gap: 2 },
    noteInput: {
      minHeight: 48,
      borderWidth: 1,
      borderColor: colors.line,
      borderRadius: radii.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      color: colors.ink,
      fontSize: type.body,
    },
  });
};
