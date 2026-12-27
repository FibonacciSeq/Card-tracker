import { Ionicons } from "@expo/vector-icons";
import { Pressable, ScrollView, StyleSheet, Text } from "react-native";

import type { StockSort } from "../api/types";
import { useLocale } from "../state/locale";
import { useTheme } from "../state/theme";
import { radii, spacing, type, type Colors } from "../theme";

const SORTS: { value: StockSort; label: string }[] = [
  { value: "relevance", label: "Best match" },
  { value: "name", label: "Name" },
  { value: "price_asc", label: "Price ↑" },
  { value: "price_desc", label: "Price ↓" },
  { value: "newest", label: "Newest" },
];

export function SortBar({
  value,
  onChange,
  availableOnly,
  onToggleAvailable,
  activeFilterCount,
  onPressFilters,
}: {
  value: StockSort;
  onChange: (sort: StockSort) => void;
  availableOnly: boolean;
  onToggleAvailable: () => void;
  activeFilterCount: number;
  onPressFilters: () => void;
}) {
  const { colors, styles } = useTheme(createStyles);
  const { t } = useLocale();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.content}
    >
      <Pressable
        accessibilityLabel={t("Filters")}
        accessibilityRole="button"
        accessibilityState={{ selected: activeFilterCount > 0 }}
        onPress={onPressFilters}
        style={[styles.chip, activeFilterCount > 0 && styles.activeChip]}
      >
        <Ionicons
          name="options-outline"
          size={14}
          color={activeFilterCount > 0 ? colors.white : colors.inkMuted}
        />
        <Text style={[styles.label, activeFilterCount > 0 && styles.activeLabel]}>
          {t("Filters")}
          {activeFilterCount > 0 ? ` · ${activeFilterCount}` : ""}
        </Text>
      </Pressable>
      {SORTS.map((option) => (
        <Pressable
          accessibilityRole="button"
          key={option.value}
          onPress={() => onChange(option.value)}
          style={[styles.chip, value === option.value && styles.activeChip]}
        >
          <Text style={[styles.label, value === option.value && styles.activeLabel]}>
            {t(option.label)}
          </Text>
        </Pressable>
      ))}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected: availableOnly }}
        onPress={onToggleAvailable}
        style={[styles.chip, availableOnly && styles.activeChip]}
      >
        <Ionicons
          name={availableOnly ? "checkmark-circle" : "ellipse-outline"}
          size={14}
          color={availableOnly ? colors.white : colors.inkMuted}
        />
        <Text style={[styles.label, availableOnly && styles.activeLabel]}>{t("Available")}</Text>
      </Pressable>
    </ScrollView>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  content: {
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
  },
  activeChip: {
    backgroundColor: colors.primaryFill,
    borderColor: colors.primary,
  },
  label: {
    color: colors.inkMuted,
    fontSize: type.small,
    fontWeight: "700",
  },
  activeLabel: { color: colors.white },
});
