import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text, View } from "react-native";

import type { ReservationListItem } from "../lib/accountMerge";
import { formatMoney, formatRemaining } from "../lib/format";
import { holdEnd } from "../lib/holdTime";
import { useLocale } from "../state/locale";
import { useTheme } from "../state/theme";
import { radii, spacing, type, type Colors } from "../theme";
import { StatusPill } from "./StatusPill";

const WAITING = new Set(["REQUESTED", "CONFIRMED", "READY"]);

export function HoldCard({
  reservation,
  onPress,
}: {
  reservation: ReservationListItem;
  onPress: () => void;
}) {
  const { colors, styles } = useTheme(createStyles);
  const { t, locale } = useLocale();
  const shop = reservation.shop as { name?: string; slug?: string };
  const end = holdEnd(reservation);
  return (
    <Pressable
      accessibilityHint={t("Opens the reservation details")}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <View style={styles.top}>
        <View style={styles.titleWrap}>
          <Text style={styles.shop}>{String(shop.name ?? shop.slug ?? t("Shop"))}</Text>
          <Text style={styles.ref}>#{reservation.public_ref}</Text>
        </View>
        <StatusPill status={reservation.status} />
      </View>
      <View style={styles.bottom}>
        <View style={styles.meta}>
          {WAITING.has(reservation.status) ? (
            <>
              <Ionicons name="time-outline" size={14} color={colors.inkMuted} />
              <Text style={styles.metaText}>
                {end ? formatRemaining(end, undefined, t) : t("Time starts when the shop confirms")}
              </Text>
            </>
          ) : null}
        </View>
        <Text style={styles.total}>{formatMoney(reservation.total, locale)}</Text>
      </View>
    </Pressable>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.md,
    gap: spacing.md,
  },
  pressed: { opacity: 0.82 },
  top: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  titleWrap: { flex: 1, gap: 2 },
  shop: {
    color: colors.ink,
    fontSize: type.body,
    fontWeight: "800",
  },
  ref: {
    color: colors.inkMuted,
    fontSize: type.tiny,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  bottom: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  meta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  metaText: {
    color: colors.inkMuted,
    fontSize: type.small,
  },
  total: {
    color: colors.ink,
    fontSize: type.body,
    fontWeight: "800",
  },
});
