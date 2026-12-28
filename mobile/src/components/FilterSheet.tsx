import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import {
  Animated,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { Facets, StockFilters } from "../api/types";
import {
  COLOR_LABELS,
  STOCK_COLORS,
  type StockColor,
  formatMinorAmount,
  parseDecimal,
  toMinorUnits,
} from "../lib/stockFilters";
import { useLocale } from "../state/locale";
import { useTheme } from "../state/theme";
import { look, radii, shadow, spacing, touch, type, type Colors } from "../theme";
import { Chip, ChipRow } from "./Chip";
import { Field } from "./Field";
import { PrimaryButton } from "./PrimaryButton";

type SingleKey = "setCode" | "rarity" | "finish" | "condition" | "language";

const DRAWER_MAX_WIDTH = 420;
const DRAWER_WIDTH_RATIO = 0.88;

type ChipOption = { value: string; label: string };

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
  const { colors, styles } = useTheme(createStyles);
  const { t } = useLocale();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const drawerWidth = Math.min(Math.round(width * DRAWER_WIDTH_RATIO), DRAWER_MAX_WIDTH);
  const [slide] = useState(() => new Animated.Value(-DRAWER_MAX_WIDTH));
  const [draft, setDraft] = useState<StockFilters>(() => ({
    ...filters,
    colors: filters.colors ? [...filters.colors] : undefined,
  }));
  const [minPrice, setMinPrice] = useState(() => formatMinorAmount(filters.minPriceMinor));
  const [maxPrice, setMaxPrice] = useState(() => formatMinorAmount(filters.maxPriceMinor));
  const [minCmc, setMinCmc] = useState(filters.cmcMin === undefined ? "" : String(filters.cmcMin));
  const [maxCmc, setMaxCmc] = useState(filters.cmcMax === undefined ? "" : String(filters.cmcMax));
  const [typeLine, setTypeLine] = useState(filters.typeLine ?? "");

  useEffect(() => {
    const animation = Animated.timing(slide, {
      toValue: 0,
      duration: 220,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [slide]);

  function closeSheet() {
    Animated.timing(slide, {
      toValue: -drawerWidth,
      duration: 180,
      useNativeDriver: true,
    }).start(onClose);
  }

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

  function selectSingle<K extends SingleKey>(key: K, value: StockFilters[K] | undefined) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function clearAll() {
    setDraft({});
    setMinPrice("");
    setMaxPrice("");
    setMinCmc("");
    setMaxCmc("");
    setTypeLine("");
    // Apply immediately: closing the drawer with X/back must not restore the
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
    closeSheet();
  }

  const priceLabel = currency ? t("Price from ({currency})", { currency }) : t("Price from");
  const setOptions: ChipOption[] = (facets?.sets ?? []).map((facet) => ({
    value: facet.value,
    label: facet.value.toUpperCase(),
  }));
  const rarityOptions: ChipOption[] = (facets?.rarities ?? []).map((facet) => ({
    value: facet.value,
    label: t(titleCase(facet.value)),
  }));
  const finishOptions: ChipOption[] = (facets?.finishes ?? []).map((facet) => ({
    value: facet.value,
    label: t(titleCase(facet.value)),
  }));
  const conditionOptions: ChipOption[] = (facets?.conditions ?? []).map((facet) => ({
    value: facet.value,
    label: facet.value,
  }));
  const languageOptions: ChipOption[] = (facets?.languages ?? []).map((facet) => ({
    value: facet.value,
    label: facet.value.toUpperCase(),
  }));

  return (
    <Modal visible animationType="fade" transparent onRequestClose={closeSheet}>
      <View style={styles.overlay}>
        <Pressable accessibilityLabel={t("Close filters")} onPress={closeSheet} style={styles.backdrop} />
        <Animated.View
          style={[
            styles.drawer,
            {
              width: drawerWidth,
              paddingTop: insets.top,
              paddingBottom: insets.bottom,
              transform: [{ translateX: slide }],
            },
          ]}
        >
          <View style={styles.header}>
            <Text style={styles.title}>{t("Filters")}</Text>
            <Pressable
              accessibilityLabel={t("Close filters")}
              accessibilityRole="button"
              onPress={closeSheet}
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
            <ChipRow label={t("Colors")}>
              {STOCK_COLORS.map((code) => (
                <Chip
                  key={code}
                  label={t(COLOR_LABELS[code])}
                  onPress={() => toggleColor(code)}
                  selected={draft.colors?.includes(code) ?? false}
                />
              ))}
            </ChipRow>
            <View style={styles.section}>
              <Field
                label={t("Card type")}
                value={typeLine}
                onChangeText={setTypeLine}
                placeholder={t("Creature, Instant, Legendary…")}
                autoCapitalize="none"
                maxLength={200}
              />
            </View>
            <View style={styles.section}>
              <View style={styles.fieldRow}>
                <View style={styles.field}>
                  <Field
                    label={t("Mana value from")}
                    value={minCmc}
                    onChangeText={setMinCmc}
                    keyboardType="decimal-pad"
                    placeholder="0"
                  />
                </View>
                <View style={styles.field}>
                  <Field
                    label={t("Up to")}
                    value={maxCmc}
                    onChangeText={setMaxCmc}
                    keyboardType="decimal-pad"
                    placeholder="10"
                  />
                </View>
              </View>
            </View>
            <View style={styles.section}>
              <View style={styles.fieldRow}>
                <View style={styles.field}>
                  <Field
                    label={priceLabel}
                    value={minPrice}
                    onChangeText={setMinPrice}
                    keyboardType="decimal-pad"
                    placeholder="0"
                  />
                </View>
                <View style={styles.field}>
                  <Field
                    label={t("Up to")}
                    value={maxPrice}
                    onChangeText={setMaxPrice}
                    keyboardType="decimal-pad"
                    placeholder="100"
                  />
                </View>
              </View>
            </View>
            <SelectField
              title={t("Set")}
              options={setOptions}
              value={draft.setCode}
              placeholder={t("Any set")}
              onSelect={(value) => selectSingle("setCode", value)}
            />
            <SelectField
              title={t("Rarity")}
              options={rarityOptions}
              value={draft.rarity}
              placeholder={t("Any rarity")}
              onSelect={(value) => selectSingle("rarity", value)}
            />
            <SelectField
              title={t("Finish")}
              options={finishOptions}
              value={draft.finish}
              placeholder={t("Any finish")}
              onSelect={(value) => selectSingle("finish", value as StockFilters["finish"])}
            />
            <SelectField
              title={t("Condition")}
              options={conditionOptions}
              value={draft.condition}
              placeholder={t("Any condition")}
              onSelect={(value) => selectSingle("condition", value as StockFilters["condition"])}
            />
            <SelectField
              title={t("Language")}
              options={languageOptions}
              value={draft.language}
              placeholder={t("Any language")}
              onSelect={(value) => selectSingle("language", value)}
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
        </Animated.View>
      </View>
    </Modal>
  );
}

function SelectField({
  title,
  options,
  value,
  placeholder,
  onSelect,
}: {
  title: string;
  options: ChipOption[];
  value?: string;
  placeholder: string;
  onSelect: (value: string | undefined) => void;
}) {
  const { colors, styles } = useTheme(createStyles);
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  if (options.length === 0) return null;

  const selected = options.find((option) => option.value === value);
  const needle = query.trim().toLowerCase();
  const visibleOptions = needle
    ? options.filter(
        (option) =>
          option.label.toLowerCase().includes(needle) ||
          option.value.toLowerCase().includes(needle),
      )
    : options;

  function choose(next: string | undefined) {
    onSelect(next);
    setOpen(false);
    setQuery("");
  }

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <Pressable
        accessibilityLabel={`${title}: ${selected ? selected.label : placeholder}`}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => {
          setOpen(!open);
          setQuery("");
        }}
        style={[styles.selectButton, open && styles.selectButtonOpen]}
      >
        <Text
          numberOfLines={1}
          style={[styles.selectValue, !selected && styles.selectPlaceholder]}
        >
          {selected ? selected.label : placeholder}
        </Text>
        <Ionicons
          name={open ? "chevron-up" : "chevron-down"}
          size={18}
          color={colors.inkMuted}
        />
      </Pressable>
      {open ? (
        <View style={styles.dropdown}>
          <TextInput
            accessibilityLabel={t("Search {title}", { title })}
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setQuery}
            placeholder={t("Search")}
            placeholderTextColor={colors.inkMuted}
            style={styles.dropdownSearch}
            value={query}
          />
          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator
            style={styles.dropdownList}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: value === undefined }}
              onPress={() => choose(undefined)}
              style={styles.dropdownOption}
            >
              <Text style={[styles.dropdownOptionLabel, value === undefined && styles.selectedOptionLabel]}>
                {t("Any")}
              </Text>
            </Pressable>
            {visibleOptions.map((option) => {
              const active = option.value === value;
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  key={option.value}
                  onPress={() => choose(option.value)}
                  style={[styles.dropdownOption, active && styles.activeDropdownOption]}
                >
                  <Text
                    numberOfLines={1}
                    style={[styles.dropdownOptionLabel, active && styles.selectedOptionLabel]}
                  >
                    {option.label}
                  </Text>
                  {active ? <Ionicons name="checkmark" size={16} color={colors.primary} /> : null}
                </Pressable>
              );
            })}
            {visibleOptions.length === 0 ? (
              <Text style={styles.noMatches}>{t("No matches")}</Text>
            ) : null}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
}

function titleCase(value: string): string {
  return value ? value[0].toUpperCase() + value.slice(1).toLowerCase() : value;
}

const createStyles = (colors: Colors) => {
  const ui = look(colors);
  const box = { borderWidth: 1, borderColor: colors.line, borderRadius: radii.md };
  const row = {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  } as const;
  return StyleSheet.create({
    overlay: { flex: 1, backgroundColor: colors.overlay },
    backdrop: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 },
    drawer: {
      position: "absolute",
      top: 0,
      bottom: 0,
      left: 0,
      backgroundColor: colors.surface,
      borderTopRightRadius: 24,
      borderBottomRightRadius: 24,
      overflow: "hidden",
      ...shadow.card,
    },
    header: { ...row, paddingLeft: spacing.lg, paddingRight: spacing.sm, paddingVertical: spacing.sm },
    title: ui.title,
    closeButton: { width: touch, height: touch, alignItems: "center", justifyContent: "center" },
    scroll: { flexShrink: 1 },
    content: { gap: spacing.lg, paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
    section: { gap: 6 },
    sectionTitle: ui.label,
    selectButton: {
      ...box,
      ...row,
      minHeight: 48,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.md,
    },
    selectButtonOpen: { borderColor: colors.primary },
    selectValue: { ...ui.body, flex: 1 },
    selectPlaceholder: { color: colors.inkMuted },
    dropdown: { ...box, gap: spacing.xs, padding: spacing.sm },
    dropdownSearch: {
      ...box,
      minHeight: touch,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.md,
      color: colors.ink,
      fontSize: type.body,
    },
    dropdownList: { maxHeight: 240 },
    dropdownOption: { ...row, minHeight: touch, paddingHorizontal: spacing.sm, borderRadius: radii.sm },
    activeDropdownOption: { backgroundColor: colors.primarySoft },
    dropdownOptionLabel: { ...ui.body, flex: 1 },
    selectedOptionLabel: { color: colors.primary, fontWeight: "600" },
    noMatches: { ...ui.small, paddingHorizontal: spacing.sm, paddingVertical: spacing.md },
    fieldRow: { flexDirection: "row", gap: spacing.md },
    field: { flex: 1 },
    footer: { flexDirection: "row", gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
    footerButton: { flex: 1, paddingHorizontal: spacing.sm },
  });
};
