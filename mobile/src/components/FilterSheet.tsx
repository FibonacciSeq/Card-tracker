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
  countActiveFilters,
  formatMinorAmount,
  parseDecimal,
  toMinorUnits,
} from "../lib/stockFilters";
import { useLocale } from "../state/locale";
import { useTheme } from "../state/theme";
import { look, radii, shadow, spacing, touch, type, type Colors } from "../theme";
import { Chip, ChipRow } from "./Chip";
import { Field } from "./Field";
import { KeyboardSpace } from "./KeyboardSpace";
import { PrimaryButton } from "./PrimaryButton";
import { TextButton } from "./TextButton";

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
  const [form, setForm] = useState(() => filterForm(filters));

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

  function clearAll() {
    setForm(filterForm({}));
    // Apply immediately: closing the drawer with X/back must not restore the
    // filters the user just cleared.
    onApply({});
  }

  function apply() {
    onApply(formFilters(form));
    closeSheet();
  }

  return (
    <Modal visible animationType="fade" transparent onRequestClose={closeSheet}>
      <KeyboardSpace inWindow style={styles.overlay}>
        <View style={styles.window}>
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
              <FilterFields currency={currency} facets={facets} form={form} onChange={setForm} />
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
      </KeyboardSpace>
    </Modal>
  );
}

/**
 * The filters beside the cards in a wide window. They apply as they are set, so
 * there is nothing to confirm.
 */
export function FilterPanel({
  facets,
  filters,
  currency,
  onApply,
}: {
  facets?: Facets;
  filters: StockFilters;
  currency: string;
  onApply: (filters: StockFilters) => void;
}) {
  const { styles } = useTheme(createStyles);
  const { t } = useLocale();
  const [form, setForm] = useState(() => filterForm(filters));
  const change = (next: FilterForm) => {
    setForm(next);
    onApply(formFilters(next));
  };
  return (
    <View style={styles.panel}>
      <View style={styles.panelTop}>
        <Text accessibilityRole="header" style={styles.panelTitle}>
          {t("Filters")}
        </Text>
        {countActiveFilters(filters) > 0 ? (
          <TextButton label={t("Clear all")} onPress={() => change(filterForm({}))} />
        ) : null}
      </View>
      <FilterFields chips currency={currency} facets={facets} form={form} onChange={change} />
    </View>
  );
}

/** What the fields hold while someone fills them in: numbers stay text until used. */
type FilterForm = Pick<StockFilters, "colors" | SingleKey> & {
  typeLine: string;
  minPrice: string;
  maxPrice: string;
  minCmc: string;
  maxCmc: string;
};

function filterForm(filters: StockFilters): FilterForm {
  const { colors, setCode, rarity, finish, condition, language } = filters;
  return {
    colors: colors ? [...colors] : undefined,
    setCode,
    rarity,
    finish,
    condition,
    language,
    typeLine: filters.typeLine ?? "",
    minPrice: formatMinorAmount(filters.minPriceMinor),
    maxPrice: formatMinorAmount(filters.maxPriceMinor),
    minCmc: filters.cmcMin === undefined ? "" : String(filters.cmcMin),
    maxCmc: filters.cmcMax === undefined ? "" : String(filters.cmcMax),
  };
}

function formFilters({ typeLine, minPrice, maxPrice, minCmc, maxCmc, ...chosen }: FilterForm): StockFilters {
  return {
    ...chosen,
    minPriceMinor: toMinorUnits(parseDecimal(minPrice)),
    maxPriceMinor: toMinorUnits(parseDecimal(maxPrice)),
    cmcMin: parseDecimal(minCmc),
    cmcMax: parseDecimal(maxCmc),
    typeLine: typeLine.trim() || undefined,
  };
}

function FilterFields({
  chips = false,
  facets,
  form,
  currency,
  onChange,
}: {
  /** Shows short lists as buttons instead of behind a menu. */
  chips?: boolean;
  facets?: Facets;
  form: FilterForm;
  currency: string;
  onChange: (form: FilterForm) => void;
}) {
  const { styles } = useTheme(createStyles);
  const { t } = useLocale();
  const set = (part: Partial<FilterForm>) => onChange({ ...form, ...part });
  const Single = chips ? ChipField : SelectField;

  function toggleColor(code: StockColor) {
    const selected = form.colors ?? [];
    set({ colors: selected.includes(code) ? selected.filter((value) => value !== code) : [...selected, code] });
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
    <>
      <ChipRow label={t("Colors")}>
        {STOCK_COLORS.map((code) => (
          <Chip
            key={code}
            label={t(COLOR_LABELS[code])}
            onPress={() => toggleColor(code)}
            selected={form.colors?.includes(code) ?? false}
          />
        ))}
      </ChipRow>
      <View style={styles.section}>
        <Field
          label={t("Card type")}
          value={form.typeLine}
          onChangeText={(typeLine) => set({ typeLine })}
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
              value={form.minCmc}
              onChangeText={(minCmc) => set({ minCmc })}
              keyboardType="decimal-pad"
              placeholder="0"
            />
          </View>
          <View style={styles.field}>
            <Field
              label={t("Up to")}
              value={form.maxCmc}
              onChangeText={(maxCmc) => set({ maxCmc })}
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
              value={form.minPrice}
              onChangeText={(minPrice) => set({ minPrice })}
              keyboardType="decimal-pad"
              placeholder="0"
            />
          </View>
          <View style={styles.field}>
            <Field
              label={t("Up to")}
              value={form.maxPrice}
              onChangeText={(maxPrice) => set({ maxPrice })}
              keyboardType="decimal-pad"
              placeholder="100"
            />
          </View>
        </View>
      </View>
      <SelectField
        title={t("Set")}
        options={setOptions}
        value={form.setCode}
        placeholder={t("Any set")}
        onSelect={(setCode) => set({ setCode })}
      />
      <Single
        title={t("Rarity")}
        options={rarityOptions}
        value={form.rarity}
        placeholder={t("Any rarity")}
        onSelect={(rarity) => set({ rarity })}
      />
      <Single
        title={t("Finish")}
        options={finishOptions}
        value={form.finish}
        placeholder={t("Any finish")}
        onSelect={(value) => set({ finish: value as StockFilters["finish"] })}
      />
      <Single
        title={t("Condition")}
        options={conditionOptions}
        value={form.condition}
        placeholder={t("Any condition")}
        onSelect={(value) => set({ condition: value as StockFilters["condition"] })}
      />
      <Single
        title={t("Language")}
        options={languageOptions}
        value={form.language}
        placeholder={t("Any language")}
        onSelect={(language) => set({ language })}
      />
    </>
  );
}

type SelectFieldProps = {
  title: string;
  options: ChipOption[];
  value?: string;
  placeholder: string;
  onSelect: (value: string | undefined) => void;
};

/** One tap to choose, and another on the same button to undo it. */
function ChipField({ title, options, value, onSelect }: SelectFieldProps) {
  if (options.length === 0) return null;
  return (
    <ChipRow label={title}>
      {options.map((option) => (
        <Chip
          key={option.value}
          label={option.label}
          onPress={() => onSelect(option.value === value ? undefined : option.value)}
          selected={option.value === value}
        />
      ))}
    </ChipRow>
  );
}

function SelectField({ title, options, value, placeholder, onSelect }: SelectFieldProps) {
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
    panel: { ...ui.panel, gap: spacing.lg },
    panelTop: { ...row, minHeight: touch, marginVertical: -spacing.sm },
    panelTitle: ui.heading,
    overlay: { flex: 1, backgroundColor: colors.overlay },
    window: { flex: 1 },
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
    // A label that needs two lines must not push its field out of the row.
    fieldRow: { flexDirection: "row", gap: spacing.md, alignItems: "flex-end" },
    field: { flex: 1 },
    footer: { flexDirection: "row", gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
    footerButton: { flex: 1, paddingHorizontal: spacing.sm },
  });
};
