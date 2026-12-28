import { ScrollView, StyleSheet } from "react-native";

import type { StockSort } from "../api/types";
import { useLocale } from "../state/locale";
import { useTheme } from "../state/theme";
import { spacing } from "../theme";
import { Chip } from "./Chip";

const SORTS: { value: StockSort; label: string }[] = [
  { value: "relevance", label: "Best match" },
  { value: "name", label: "Name" },
  { value: "price_asc", label: "Lowest price" },
  { value: "price_desc", label: "Highest price" },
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
  /** Left out where the filters are on the page already. */
  onPressFilters?: () => void;
}) {
  const { styles } = useTheme(createStyles);
  const { t } = useLocale();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.content}
      style={styles.bar}
    >
      {onPressFilters ? (
        <Chip
          accessibilityLabel={t("Filters")}
          icon="options-outline"
          label={activeFilterCount > 0 ? t("Filters ({count})", { count: activeFilterCount }) : t("Filters")}
          onPress={onPressFilters}
          selected={activeFilterCount > 0}
        />
      ) : null}
      <Chip
        icon={availableOnly ? "checkmark" : undefined}
        label={t("In stock only")}
        onPress={onToggleAvailable}
        selected={availableOnly}
      />
      {SORTS.map((option) => (
        <Chip
          key={option.value}
          label={t(option.label)}
          onPress={() => onChange(option.value)}
          selected={value === option.value}
        />
      ))}
    </ScrollView>
  );
}

const createStyles = () =>
  StyleSheet.create({
    // Runs to the edges of the screen, so it is clear that there is more to the side.
    bar: { marginHorizontal: -spacing.lg },
    content: { gap: spacing.sm, paddingHorizontal: spacing.lg },
  });
