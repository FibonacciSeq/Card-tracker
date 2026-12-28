import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text, View } from "react-native";

import type { Money } from "../api/types";
import { formatMoney } from "../lib/format";
import { useLocale } from "../state/locale";
import { useTheme } from "../state/theme";
import { usePageWidth, useWide } from "../state/wide";
import { radii, shadow, spacing, type, type Colors } from "../theme";

export function CartBar({
  count,
  total,
  bottomInset,
  onPress,
}: {
  count: number;
  total: Money | null;
  bottomInset: number;
  onPress: () => void;
}) {
  const { colors, styles } = useTheme(createStyles);
  const { t, locale } = useLocale();
  const wide = useWide();
  const maxWidth = usePageWidth();
  return (
    <View style={[styles.wrap, { maxWidth, paddingBottom: bottomInset + spacing.sm }]}>
      <Pressable
        accessibilityLabel={t("Review your hold, {count} {count|card|cards}", { count })}
        accessibilityRole="button"
        onPress={onPress}
        style={({ pressed }) => [styles.bar, wide && styles.barWide, pressed && styles.pressed]}
      >
        <View style={styles.left}>
          <View style={styles.count}>
            <Text style={styles.countText}>{count}</Text>
          </View>
          <View>
            <Text style={styles.label}>{t("Review your hold")}</Text>
            <Text style={styles.total}>{formatMoney(total, locale)}</Text>
          </View>
        </View>
        <Ionicons name="chevron-forward" size={20} color={colors.white} />
      </Pressable>
    </View>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  wrap: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    width: "100%",
    alignSelf: "center",
    backgroundColor: colors.background,
  },
  bar: {
    minHeight: 60,
    borderRadius: radii.pill,
    backgroundColor: colors.primaryFill,
    paddingHorizontal: spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    ...shadow.card,
  },
  barWide: { width: 380, alignSelf: "flex-end" },
  pressed: { opacity: 0.88 },
  left: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  count: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.primaryPressed,
    alignItems: "center",
    justifyContent: "center",
  },
  countText: {
    color: colors.white,
    fontSize: type.body,
    fontWeight: "600",
  },
  label: {
    color: colors.onFillMuted,
    fontSize: type.small,
    lineHeight: 20,
  },
  total: {
    color: colors.white,
    fontSize: type.strong,
    lineHeight: 22,
    fontWeight: "600",
  },
});
