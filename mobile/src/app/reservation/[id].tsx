import { Ionicons } from "@expo/vector-icons";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  Modal,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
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
import { EmptyState } from "../../components/EmptyState";
import { LoadingState } from "../../components/LoadingState";
import { PrimaryButton } from "../../components/PrimaryButton";
import { StatusPill } from "../../components/StatusPill";
import {
  CANCELLATION_REASONS,
  cancellationBody,
  cancellationIsValid,
  cancellationReasonLabel,
} from "../../lib/cancellation";
import { formatDateTime, formatMoney, formatRemaining, titleCase } from "../../lib/format";
import { hasRunOut, holdEnd, isOpenHold } from "../../lib/holdTime";
import { useNow } from "../../lib/useNow";
import { useLocale } from "../../state/locale";
import { usePreferences } from "../../state/preferences";
import { useAuth } from "../../state/auth";
import { useReservations } from "../../state/reservations";
import { useTheme } from "../../state/theme";
import { radii, spacing, type, type Colors } from "../../theme";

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
  const insets = useSafeAreaInsets();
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
  const ended = reservation.status === "CANCELLED" || expired;
  const expiryIcon =
    reservation.status === "COMPLETED"
      ? "checkmark-circle-outline"
      : ended
        ? "alert-circle-outline"
        : "time-outline";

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

  return (
    <>
      <Stack.Screen options={{ title: `#${reservation.public_ref}` }} />
      <ScrollView
        contentContainerStyle={{
          padding: spacing.lg,
          paddingBottom: insets.bottom + spacing.xxl,
          gap: spacing.lg,
        }}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.statusCard}>
          <View style={styles.statusTop}>
            <View style={styles.statusTitle}>
              <Text style={styles.eyebrow}>{t("RESERVATION")}</Text>
              <Text style={styles.shopName}>{info?.name}</Text>
            </View>
            <StatusPill status={reservation.status} />
          </View>
          <Text style={styles.reference}>#{reservation.public_ref}</Text>
          <View style={styles.expiryRow}>
            <Ionicons name={expiryIcon} size={17} color={ended ? colors.onFillDanger : colors.onFillMuted} />
            <Text style={[styles.expiry, ended && styles.expired]}>
              {expiryText}
            </Text>
          </View>
          {!accountReservation &&
          (reservationQuery.isError || (accountToken && accountQuery.isError)) &&
          saved ? (
            <Text style={styles.syncNote}>{t("Showing the copy saved on this device.")}</Text>
          ) : null}
        </View>

        {active ? (
          <View style={styles.showCard}>
            <Ionicons name="storefront-outline" size={22} color={colors.primary} />
            <View style={styles.showText}>
              <Text style={styles.showTitle}>{t("Show this reference at the shop")}</Text>
              <Text style={styles.showBody}>
                {t("The shop will match your hold and prepare the cards for pickup.")}
              </Text>
            </View>
          </View>
        ) : null}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t("Your cards")}</Text>
          <View style={styles.lines}>
            {reservation.lines.map((line) => (
              <View key={line.line_id} style={styles.line}>
                <View style={styles.lineBody}>
                  <Text style={styles.lineName}>{line.name}</Text>
                  <Text style={styles.lineMeta}>
                    {line.set_code.toUpperCase()} · #{line.collector_number} ·{" "}
                    {t(titleCase(line.finish))} · {t(line.condition)} ·{" "}
                    {line.language.toUpperCase()}
                  </Text>
                </View>
                <View style={styles.lineNumbers}>
                  <Text style={styles.quantity}>×{line.quantity}</Text>
                  <Text style={styles.linePrice}>
                    {formatMoney({
                      amount_minor: line.unit_price.amount_minor * line.quantity,
                      currency: line.unit_price.currency,
                    })}
                  </Text>
                </View>
              </View>
            ))}
          </View>
          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>{t("Total")}</Text>
            <Text style={styles.total}>{formatMoney(reservation.total, locale)}</Text>
          </View>
        </View>

        {payment ? (
          <View style={styles.infoCard}>
            <Ionicons name="card-outline" size={19} color={colors.accent} />
            <View style={styles.infoText}>
              <Text style={styles.infoTitle}>{t("Payment")}</Text>
              <Text style={styles.infoBody}>{payment}</Text>
            </View>
          </View>
        ) : null}

        <View style={styles.infoGrid}>
          <Info label={t("Placed")} value={formatDateTime(reservation.created_at, { locale, timeFormat: preferences.timeFormat })} />
          {reservation.confirm_by ? (
            <Info
              label={t("Waiting until")}
              value={formatDateTime(reservation.confirm_by, { locale, timeFormat: preferences.timeFormat })}
            />
          ) : null}
          {end ? (
            <Info label={t("Expires")} value={formatDateTime(end, { locale, timeFormat: preferences.timeFormat })} />
          ) : null}
        </View>

        {reservation.status === "READY" ? (
          <View style={styles.readyCard}>
            <Ionicons name="checkmark-circle-outline" size={22} color={colors.success} />
            <Text style={styles.readyText}>{t("Your cards are ready. Head to the shop.")}</Text>
          </View>
        ) : null}

        {reservation.status === "CANCELLED" &&
        (reservation.cancel_reason_code || reservation.cancel_note) ? (
          <View style={styles.infoCard}>
            <Ionicons name="information-circle-outline" size={19} color={colors.accent} />
            <View style={styles.infoText}>
              <Text style={styles.infoTitle}>{t("Cancellation reason")}</Text>
              <Text style={styles.infoBody}>
                {cancellationReasonLabel(reservation.cancel_reason_code, t)}
                {reservation.cancel_note ? ` — ${reservation.cancel_note}` : ""}
              </Text>
            </View>
          </View>
        ) : null}

        {active && !canCancel ? (
          <View style={styles.infoCard}>
            <Ionicons name="information-circle-outline" size={19} color={colors.accent} />
            <View style={styles.infoText}>
              <Text style={styles.infoTitle}>{t("Already confirmed")}</Text>
              <Text style={styles.infoBody}>
                {t("The shop has seen this order. Contact the shop to cancel it.")}
              </Text>
            </View>
          </View>
        ) : null}

        {actionError ? (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
            <Text style={styles.errorText}>{actionError}</Text>
          </View>
        ) : null}

        <View style={styles.actions}>
          <PrimaryButton label={t("Share reference")} onPress={() => void share()} variant="secondary" />
          {canCancel ? (
            <PrimaryButton
              label={t("Cancel this hold")}
              loading={cancelling}
              onPress={() => {
                setCancelReason("");
                setCancelNote("");
                setActionError(null);
                setConfirmingCancel(true);
              }}
              variant="danger"
            />
          ) : (
            <>
              {terminal ? (
                <PrimaryButton
                  label={t("Delete this hold")}
                  loading={deleting}
                  onPress={() => setConfirmingDelete(true)}
                  variant="danger"
                />
              ) : null}
              <PrimaryButton
                label={t("Browse this shop")}
                onPress={() => router.push(`/shop/${info?.slug ?? ""}`)}
                variant="secondary"
              />
            </>
          )}
        </View>

        {!accountReservation && !token && !reservationQuery.isError ? (
          <Text style={styles.disclaimer}>
            {t("This hold was saved without a guest token, so live updates are unavailable.")}
          </Text>
        ) : null}
      </ScrollView>

      <Modal
        animationType="fade"
        onRequestClose={() => setConfirmingCancel(false)}
        transparent
        visible={confirmingCancel}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalIcon}>
              <Ionicons name="alert-circle-outline" size={24} color={colors.danger} />
            </View>
            <Text style={styles.modalTitle}>{t("Cancel this hold?")}</Text>
            <Text style={styles.modalBody}>
              {t("Choose why you are cancelling. The shop sees the reason so it can improve pickup reliability.")}
            </Text>
            <ScrollView
              style={styles.reasonList}
              contentContainerStyle={{ gap: spacing.sm }}
              showsVerticalScrollIndicator={false}
            >
              {CANCELLATION_REASONS.map((item) => (
                <PrimaryButton
                  key={item.value}
                  label={t(item.label)}
                  variant="secondary"
                  onPress={() => setCancelReason(item.value)}
                  style={
                    cancelReason === item.value
                      ? styles.reasonSelected
                      : undefined
                  }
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
            <PrimaryButton
              label={t("Keep my hold")}
              onPress={() => setConfirmingCancel(false)}
              variant="secondary"
            />
            <PrimaryButton
              label={t("Cancel hold")}
              loading={cancelling}
              disabled={!cancelReasonValid}
              onPress={() => void cancel()}
              variant="danger"
            />
          </View>
        </View>
      </Modal>

      <Modal
        animationType="fade"
        onRequestClose={() => setConfirmingDelete(false)}
        transparent
        visible={confirmingDelete}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalIcon}>
              <Ionicons name="trash-outline" size={24} color={colors.danger} />
            </View>
            <Text style={styles.modalTitle}>{t("Delete this hold?")}</Text>
            <Text style={styles.modalBody}>
              {t("It will be removed from your holds and this device. The shop keeps its reservation history.")}
            </Text>
            <PrimaryButton
              label={t("Keep this hold")}
              onPress={() => setConfirmingDelete(false)}
              variant="secondary"
            />
            <PrimaryButton
              label={t("Delete hold")}
              loading={deleting}
              onPress={() => {
                setConfirmingDelete(false);
                void removeHold();
              }}
              variant="danger"
            />
          </View>
        </View>
      </Modal>
    </>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  const { styles } = useTheme(createStyles);
  return (
    <View style={styles.infoCell}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value}</Text>
    </View>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  statusCard: {
    backgroundColor: colors.primaryFill,
    borderRadius: radii.lg,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  statusTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  statusTitle: { flex: 1, gap: 3 },
  eyebrow: {
    color: colors.onFillMuted,
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 1.4,
  },
  shopName: {
    color: colors.white,
    fontSize: type.title,
    fontWeight: "900",
    letterSpacing: -0.4,
  },
  reference: {
    color: colors.white,
    fontSize: 30,
    fontWeight: "900",
    letterSpacing: 1.2,
    marginTop: spacing.sm,
  },
  expiryRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 },
  expiry: { color: colors.onFillMuted, fontSize: type.small, fontWeight: "700" },
  expired: { color: colors.onFillDanger },
  syncNote: { color: colors.onFillMuted, fontSize: type.tiny, fontStyle: "italic" },
  showCard: {
    flexDirection: "row",
    gap: spacing.md,
    alignItems: "center",
    backgroundColor: colors.primarySoft,
    borderRadius: radii.md,
    padding: spacing.md,
  },
  showText: { flex: 1, gap: 2 },
  showTitle: { color: colors.primary, fontSize: type.small, fontWeight: "800" },
  showBody: { color: colors.primary, fontSize: type.tiny, lineHeight: 17 },
  section: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.lg,
    gap: spacing.md,
  },
  sectionTitle: { color: colors.ink, fontSize: type.heading, fontWeight: "900" },
  lines: { gap: spacing.md },
  line: {
    flexDirection: "row",
    gap: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingTop: spacing.md,
  },
  lineBody: { flex: 1, gap: 2 },
  lineName: { color: colors.ink, fontSize: type.body, fontWeight: "800" },
  lineMeta: { color: colors.inkMuted, fontSize: type.tiny, lineHeight: 16 },
  lineNumbers: { alignItems: "flex-end", gap: 2 },
  quantity: { color: colors.inkMuted, fontSize: type.small, fontWeight: "700" },
  linePrice: { color: colors.ink, fontSize: type.small, fontWeight: "800" },
  totalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingTop: spacing.md,
  },
  totalLabel: { color: colors.inkMuted, fontSize: type.body, fontWeight: "700" },
  total: { color: colors.ink, fontSize: type.title, fontWeight: "900" },
  infoCard: {
    flexDirection: "row",
    gap: spacing.md,
    alignItems: "flex-start",
    backgroundColor: colors.accentSoft,
    borderRadius: radii.md,
    padding: spacing.md,
  },
  infoText: { flex: 1, gap: 2 },
  infoTitle: { color: colors.accent, fontSize: type.small, fontWeight: "800" },
  infoBody: { color: colors.ink, fontSize: type.small, lineHeight: 19 },
  infoGrid: { flexDirection: "row", gap: spacing.md },
  infoCell: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.md,
    gap: 3,
  },
  infoLabel: {
    color: colors.inkMuted,
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },
  infoValue: { color: colors.ink, fontSize: type.small, fontWeight: "700", lineHeight: 18 },
  readyCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.successSoft,
    borderRadius: radii.md,
    padding: spacing.md,
  },
  readyText: { flex: 1, color: colors.success, fontSize: type.small, fontWeight: "700" },
  errorBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    backgroundColor: colors.dangerSoft,
    borderRadius: radii.md,
    padding: spacing.md,
  },
  errorText: { flex: 1, color: colors.danger, fontSize: type.small, lineHeight: 19 },
  actions: { gap: spacing.sm },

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
    maxHeight: "100%",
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
  modalTitle: {
    color: colors.ink,
    fontSize: type.title,
    fontWeight: "900",
  },
  modalBody: {
    color: colors.inkMuted,
    fontSize: type.body,
    lineHeight: 22,
    marginBottom: spacing.sm,
  },
  // As tall as its reasons; scrolls only when the screen is too short.
  reasonList: { flexGrow: 0, flexShrink: 1 },
  reasonSelected: { borderColor: colors.primary, borderWidth: 2 },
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
  disclaimer: {
    color: colors.inkMuted,
    fontSize: type.tiny,
    lineHeight: 17,
    textAlign: "center",
  },
});
