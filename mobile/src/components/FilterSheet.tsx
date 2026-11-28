import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { Facets, StockFilters } from "../api/types";
import {
  STOCK_COLORS,
  type StockColor,
  formatMinorAmount,
  parseDecimal,
  toMinorUnits,
} from "../lib/stockFilters";
import { useLocale } from "../state/locale";
import { colors, radii, spacing, type } from "../theme";
import { Field } from "./Field";
import { PrimaryButton } from "./PrimaryButton";

type SingleKey = "setCode" | "rarity" | "finish" | "condition" | "language";

const COLOR_LABELS: Record<StockColor, string> = {
  W: "White",
  U: "Blue",
  B: "Black",
  R: "Red",
  G: "Green",
  C: "Colorless",
};

type ChipOption = { value: string; label: string; count?: number };

export function FilterSheet({
  facets,
  filters,
  currency,
  onApply,
  onClose,
}: {
  facets?: Facets;
  filters: StockFilters;
  currency: string;
  onApply: (filters: StockFilters) => void;
  onClose: () => void;
}) {
  const { t } = useLocale();
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState<StockFilters>(() => ({
    ...filters,
    colors: filters.colors ? [...filters.colors] : undefined,
  }));
  const [minPrice, setMinPrice] = useState(() => formatMinorAmount(filters.minPriceMinor));
  const [maxPrice, setMaxPrice] = useState(() => formatMinorAmount(filters.maxPriceMinor));
  const [minCmc, setMinCmc] = useState(filters.cmcMin === undefined ? "" : String(filters.cmcMin));
  const [maxCmc, setMaxCmc] = useState(filters.cmcMax === undefined ? "" : String(filters.cmcMax));
  const [typeLine, setTypeLine] = useState(filters.typeLine ?? "");

  function toggleColor(code: StockColor) {
    setDraft((current) => {
      const selected = current.colors ?? [];
      return {
        ...current,
        colors: selected.includes(code)
          ? selected.filter((value) => value !== code)
          : [...selected, code],
      };
    });
  }

  function toggleSingle<K extends SingleKey>(key: K, value: StockFilters[K]) {
    setDraft((current) => ({ ...current, [key]: current[key] === value ? undefined : value }));
  }

  function clearAll() {
    setDraft({});
    setMinPrice("");
    setMaxPrice("");
    setMinCmc("");
    setMaxCmc("");
    setTypeLine("");
    // Apply immediately: closing the sheet with X/back must not restore the
    // filters the user just cleared.
    onApply({});
  }

  function apply() {
    onApply({
      ...draft,
      minPriceMinor: toMinorUnits(parseDecimal(minPrice)),
      maxPriceMinor: toMinorUnits(parseDecimal(maxPrice)),
      cmcMin: parseDecimal(minCmc),
      cmcMax: parseDecimal(maxCmc),
      typeLine: typeLine.trim() || undefined,
    });
  }

  const priceLabel = currency ? t("Price ({currency})", { currency }) : t("Price");
  const setOptions: ChipOption[] = (facets?.sets ?? []).map((facet) => ({
    value: facet.value,
    label: facet.value.toUpperCase(),
    count: facet.count,
  }));
  const rarityOptions: ChipOption[] = (facets?.rarities ?? []).map((facet) => ({
    value: facet.value,
    label: t(titleCase(facet.value)),
    count: facet.count,
  }));
  const finishOptions: ChipOption[] = (facets?.finishes ?? []).map((facet) => ({
    value: facet.value,
    label: t(titleCase(facet.value)),
    count: facet.count,
  }));
  const conditionOptions: ChipOption[] = (facets?.conditions ?? []).map((facet) => ({
    value: facet.value,
    label: facet.value,
    count: facet.count,
  }));
  const languageOptions: ChipOption[] = (facets?.languages ?? []).map((facet) => ({
    value: facet.value,
    label: facet.value.toUpperCase(),
    count: facet.count,
  }));

  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable accessibilityLabel={t("Close filters")} onPress={onClose} style={styles.backdrop} />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <Text style={styles.title}>{t("Filters")}</Text>
            <Pressable
              accessibilityLabel={t("Close filters")}
              accessibilityRole="button"
              hitSlop={8}
              onPress={onClose}
              style={styles.closeButton}
            >
              <Ionicons name="close" size={22} color={colors.inkMuted} />
            </Pressable>
          </View>
          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            style={styles.scroll}
          >
            <ChipGroup
              title={t("Colors")}
              options={STOCK_COLORS.map((code) => ({
                value: code,
                label: t(COLOR_LABELS[code]),
              }))}
              isSelected={(value) => draft.colors?.includes(value) ?? false}
              onToggle={(value) => toggleColor(value as StockColor)}
            />
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>{t("Card type")}</Text>
              <Field
                label={t("Type line contains")}
                value={typeLine}
                onChangeText={setTypeLine}
                placeholder={t("Creature, Instant, Legendary…")}
                autoCapitalize="none"
                maxLength={200}
              />
            </View>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>{t("Mana value")}</Text>
              <View style={styles.fieldRow}>
                <View style={styles.field}>
                  <Field
                    label={t("Minimum")}
                    value={minCmc}
                    onChangeText={setMinCmc}
                    keyboardType="decimal-pad"
                    placeholder="0"
                  />
                </View>
                <View style={styles.field}>
                  <Field
                    label={t("Maximum")}
                    value={maxCmc}
                    onChangeText={setMaxCmc}
                    keyboardType="decimal-pad"
                    placeholder="10"
                  />
                </View>
              </View>
            </View>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>{priceLabel}</Text>
              <View style={styles.fieldRow}>
                <View style={styles.field}>
                  <Field
                    label={t("Minimum")}
                    value={minPrice}
                    onChangeText={setMinPrice}
                    keyboardType="decimal-pad"
                    placeholder="0"
                  />
                </View>
                <View style={styles.field}>
                  <Field
                    label={t("Maximum")}
                    value={maxPrice}
                    onChangeText={setMaxPrice}
                    keyboardType="decimal-pad"
                    placeholder="100"
                  />
                </View>
              </View>
            </View>
            <ChipGroup
              title={t("Set")}
              options={setOptions}
              isSelected={(value) => draft.setCode === value}
              onToggle={(value) => toggleSingle("setCode", value)}
            />
            <ChipGroup
              title={t("Rarity")}
              options={rarityOptions}
              isSelected={(value) => draft.rarity === value}
              onToggle={(value) => toggleSingle("rarity", value)}
            />
            <ChipGroup
              title={t("Finish")}
              options={finishOptions}
              isSelected={(value) => draft.finish === value}
              onToggle={(value) => toggleSingle("finish", value as StockFilters["finish"])}
            />
            <ChipGroup
              title={t("Condition")}
              options={conditionOptions}
              isSelected={(value) => draft.condition === value}
              onToggle={(value) => toggleSingle("condition", value as StockFilters["condition"])}
            />
            <ChipGroup
              title={t("Language")}
              options={languageOptions}
              isSelected={(value) => draft.language === value}
              onToggle={(value) => toggleSingle("language", value)}
            />
          </ScrollView>
          <View style={styles.footer}>
            <PrimaryButton
              label={t("Clear all")}
              variant="secondary"
              onPress={clearAll}
              style={styles.footerButton}
            />
            <PrimaryButton label={t("Show results")} onPress={apply} style={styles.footerButton} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

function ChipGroup({
  title,
  options,
  isSelected,
  onToggle,
}: {
  title: string;
  options: ChipOption[];
  isSelected: (value: string) => boolean;
  onToggle: (value: string) => void;
}) {
  if (options.length === 0) return null;
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.chips}>
        {options.map((option) => {
          const active = isSelected(option.value);
          return (
            <Pressable
              accessibilityLabel={`${option.label}${option.count === undefined ? "" : `, ${option.count}`}`}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              key={option.value}
              onPress={() => onToggle(option.value)}
              style={[styles.chip, active && styles.activeChip]}
            >
              <Text style={[styles.chipLabel, active && styles.activeChipLabel]}>
                {option.label}
                {option.count === undefined ? "" : ` (${option.count})`}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function titleCase(value: string): string {
  return value ? value[0].toUpperCase() + value.slice(1).toLowerCase() : value;
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: colors.overlay,
  },
  backdrop: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  sheet: {
    maxHeight: "88%",
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
    paddingTop: spacing.sm,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.line,
    alignSelf: "center",
    marginBottom: spacing.sm,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  title: {
    color: colors.ink,
    fontSize: type.heading,
    fontWeight: "900",
  },
  closeButton: { padding: spacing.sm },
  content: {
    gap: spacing.lg,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
  },
  scroll: { flexShrink: 1 },
  section: { gap: spacing.sm },
  sectionTitle: {
    color: colors.ink,
    fontSize: type.small,
    fontWeight: "800",
  },
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  chip: {
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
  },
  activeChip: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chipLabel: {
    color: colors.inkMuted,
    fontSize: type.small,
    fontWeight: "700",
  },
  activeChipLabel: { color: colors.white },
  fieldRow: { flexDirection: "row", gap: spacing.md },
  field: { flex: 1 },
  footer: {
    flexDirection: "row",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  footerButton: { flex: 1 },
});
