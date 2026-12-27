import { Ionicons } from "@expo/vector-icons";
import { useMemo, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Stack, useRouter } from "expo-router";
import { useMutation } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as DocumentPicker from "expo-document-picker";

import { getWantListAvailability, matchWantList } from "../api/client";
import type { WantListAvailability, WantListCandidate, WantListMatchRow } from "../api/types";
import { HeaderBack, type HeaderTint } from "../components/HeaderBack";
import { Field } from "../components/Field";
import { PrimaryButton } from "../components/PrimaryButton";
import { formatMoney, titleCase } from "../lib/format";
import { useLocale } from "../state/locale";
import { useTheme } from "../state/theme";
import { radii, spacing, type, type Colors } from "../theme";

type CardPrint = WantListCandidate["card"];
type RowState = WantListMatchRow & { anyVersion?: boolean; selectedCardId?: string | null };

const SHOPS_SHOWN = 4;

const printLabel = (card: CardPrint) => `${card.set_code.toUpperCase()} #${card.collector_number}`;

/** Matches a row to its result: by print, or by name when any version will do. */
const resultKey = (card: CardPrint, anyVersion: boolean) =>
  anyVersion ? `name:${card.name.toLowerCase()}` : card.id;

function statusColor(status: string, colors: Colors): string {
  if (status === "matched") return colors.success;
  if (status === "ambiguous") return colors.accent;
  return colors.danger;
}

function statusLabel(status: string): string {
  if (status === "matched") return "Matched";
  if (status === "ambiguous") return "Needs choice";
  if (status === "invalid") return "Invalid";
  return "Not found";
}

export default function WantListScreen() {
  const { colors, styles } = useTheme(createStyles);
  const { t, locale } = useLocale();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState("");
  const [rows, setRows] = useState<RowState[]>([]);
  const [summary, setSummary] = useState<Record<string, number> | null>(null);
  const [availability, setAvailability] = useState<WantListAvailability | null>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(new Set());

  const [failure, setFailure] = useState<string | null>(null);

  // Shown on the page: native alerts do not exist in browsers.
  function fail(title: string, error: unknown) {
    const reason = error instanceof Error ? t(error.message) : t("Please try again.");
    setFailure(`${t(title)}: ${reason}`);
  }

  const matchMutation = useMutation({
    mutationFn: async () => {
      const trimmed = text.trim();
      if (!trimmed) throw new Error(t("Paste a list first."));
      return matchWantList({ text: trimmed });
    },
    onMutate: () => setFailure(null),
    onSuccess: (data) => {
      setAvailability(null);
      setSummary(data.summary);
      setRows(
        data.rows.map((row) => {
          const first = row.candidates?.[0]?.card.id;
          // Without a set in the list, any version is what the customer asked for.
          return row.any_version && first
            ? { ...row, anyVersion: true, selectedCardId: first, status: "matched" }
            : { ...row, selectedCardId: row.selected_card_id };
        }),
      );
    },
    onError: (error) => {
      fail("Could not check list", error);
    },
  });

  const availabilityMutation = useMutation({
    mutationFn: async () => {
      const items = rows
        .filter((row) => row.status === "matched" && row.selectedCardId)
        .map((row) => ({
          card_id: row.selectedCardId as string,
          any_version: Boolean(row.anyVersion),
          quantity: row.quantity,
        }));
      if (items.length === 0) throw new Error(t("No matched cards to check yet."));
      return getWantListAvailability({ items });
    },
    onMutate: () => setFailure(null),
    onSuccess: (data) => {
      setExpanded(new Set());
      setAvailability(data);
    },
    onError: (error) => {
      fail("Could not check availability", error);
    },
  });

  const matchedCount = rows.filter((r) => r.status === "matched" && r.selectedCardId).length;
  const needsReview = rows.filter(
    (r) => r.status === "ambiguous" || r.status === "not_found" || r.status === "invalid",
  ).length;

  async function importFile() {
    setFailure(null);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ["text/plain", "text/csv", "text/comma-separated-values", "application/csv", "*/*"],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      const response = await fetch(asset.uri);
      const content = await response.text();
      setText(content);
      setRows([]);
      setSummary(null);
      setAvailability(null);
    } catch (error) {
      fail("Could not read file", error);
    }
  }

  function selectCard(line: number, card: CardPrint, anyVersion: boolean) {
    setRows((current) =>
      current.map((row) =>
        row.line === line
          ? { ...row, anyVersion, selectedCardId: card.id, status: "matched" as const }
          : row,
      ),
    );
    setAvailability(null);
  }

  const availabilityByCard = useMemo(() => {
    const map = new Map<string, WantListAvailability["items"][number]>();
    for (const item of availability?.items ?? []) {
      map.set(resultKey(item.card, item.any_version), item);
    }
    return map;
  }, [availability]);

  const backButton = ({ tintColor }: HeaderTint) => (
    <HeaderBack onPress={() => router.navigate("/")} tintColor={tintColor} />
  );

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: t("Search by list"), headerLeft: backButton }} />
      <ScrollView
        contentContainerStyle={{
          padding: spacing.lg,
          paddingBottom: insets.bottom + spacing.xxl,
          gap: spacing.xl,
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.intro}>
          <View style={styles.introIcon}>
            <Ionicons name="list-outline" size={20} color={colors.primary} />
          </View>
          <View style={styles.introText}>
            <Text style={styles.introTitle}>{t("Find your want list in local shops")}</Text>
            <Text style={styles.introBody}>
              {t("Paste or import a TXT/CSV list to see which shops have the cards you want.")}
            </Text>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t("Your list")}</Text>
          <Field
            autoCapitalize="none"
            autoCorrect={false}
            label={t("Paste or import your list")}
            multiline
            numberOfLines={7}
            onChangeText={setText}
            placeholder={"2 Lightning Bolt\n1x Sol Ring\nname,set_code,collector_number\nOpt,DOM,60"}
            value={text}
          />
          <Text style={styles.hint}>
            {t("One card per line, or CSV with name/set/collector columns. Example: 2x Lightning Bolt")}
          </Text>
          <View style={styles.actions}>
            <PrimaryButton
              label={t("Import .txt/.csv")}
              onPress={() => void importFile()}
              variant="secondary"
              style={styles.importButton}
            />
            <PrimaryButton
              label={t("Check list")}
              loading={matchMutation.isPending}
              onPress={() => matchMutation.mutate()}
              style={styles.checkButton}
            />
          </View>
          {failure ? (
            <Text accessibilityLiveRegion="assertive" role="alert" style={styles.failure}>
              {failure}
            </Text>
          ) : null}
        </View>

        {summary ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{t("Match results")}</Text>
            <Text style={styles.hint}>
              {t("Found {matched}/{total} cards", { matched: matchedCount, total: summary.total ?? 0 })} · {t("{count} need review", { count: needsReview })}
            </Text>
            {rows.map((row) => {
              const candidates = (row.candidates ?? []).map((candidate) => candidate.card);
              const selected = candidates.find((card) => card.id === row.selectedCardId);
              // Suggestions are different cards, so only the chosen one has versions to pick from.
              const choices =
                row.status === "not_found"
                  ? []
                  : candidates.filter((card) => card.name === (selected ?? candidates[0]).name);
              const avail = selected
                ? availabilityByCard.get(resultKey(selected, Boolean(row.anyVersion)))
                : undefined;
              const shops = avail?.shops ?? [];
              const shownShops = expanded.has(row.line) ? shops : shops.slice(0, SHOPS_SHOWN);
              return (
                <View key={`${row.line}-${row.raw}`} style={styles.row}>
                  <View style={styles.rowTop}>
                    <Text style={styles.rowName} numberOfLines={2}>
                      {row.quantity}x {row.raw.replace(/^\s*\d+\s*x?\s+/i, "") || t("Unknown line")}
                    </Text>
                    <Text style={[styles.badge, { color: statusColor(row.status, colors) }]}>
                      {statusLabel(row.status)}
                    </Text>
                  </View>
                  {row.error ? <Text style={styles.errorText}>{row.error}</Text> : null}
                  {selected ? (
                    <Text style={styles.hint}>
                      {row.anyVersion
                        ? `${selected.name} · ${t("Any version")}`
                        : `${selected.name} · ${selected.set_name} (${printLabel(selected)})`}
                    </Text>
                  ) : null}
                  {choices.length > 0 ? (
                    <View accessibilityLabel={t("Version")} accessibilityRole="radiogroup" style={styles.candidates}>
                      <Choice
                        hint={t("Shows every print that shops have")}
                        label={t("Any version")}
                        onPress={() => selectCard(row.line, selected ?? choices[0], true)}
                        selected={Boolean(row.anyVersion)}
                      />
                      {choices.map((card) => (
                        <Choice
                          key={card.id}
                          label={`${card.name} · ${printLabel(card)}`}
                          onPress={() => selectCard(row.line, card, false)}
                          selected={!row.anyVersion && row.selectedCardId === card.id}
                        />
                      ))}
                    </View>
                  ) : null}
                  {row.status === "not_found" && candidates.length > 0 ? (
                    <View style={styles.candidates}>
                      <Text style={styles.hint}>{t("Suggestions:")}</Text>
                      {candidates.map((card) => (
                        <Pressable
                          accessibilityRole="button"
                          key={card.id}
                          style={styles.candidate}
                          onPress={() => selectCard(row.line, card, false)}
                        >
                          <Text style={styles.candidateText}>
                            {t("Use")}: {card.name} · {printLabel(card)}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  ) : null}
                  {avail ? (
                    <View style={styles.availBox}>
                      <Text style={styles.availText}>
                        {avail.total_available >= avail.requested_quantity
                          ? t("Available now")
                          : avail.total_available > 0
                            ? t("Partially available")
                            : t("Not in stock")} · {avail.shop_count === 1 ? t("1 shop") : t("{count} shops", { count: avail.shop_count })} · {t("total {count}", { count: avail.total_available })}
                      </Text>
                      {avail.min_price ? (
                        <Text style={styles.hint}>{t("From")} {formatMoney(avail.min_price, locale)}</Text>
                      ) : null}
                      {shownShops.map((shopStock) => (
                        <Pressable
                          accessibilityRole="link"
                          key={shopStock.stock_id}
                          style={styles.shopRow}
                          onPress={() => router.push(`/shop/${shopStock.shop.slug}/card/${shopStock.stock_id}` as never)}
                        >
                          <Text style={styles.shopName}>{shopStock.shop.name}</Text>
                          <Text style={styles.printText}>
                            {shopStock.card.set_name} ({printLabel(shopStock.card)})
                          </Text>
                          <Text style={styles.hint}>
                            {t(titleCase(shopStock.finish))} · {shopStock.condition} · {shopStock.language.toUpperCase()} · {shopStock.available} {t("available")} · {formatMoney(shopStock.price, locale)}
                          </Text>
                        </Pressable>
                      ))}
                      {shops.length > shownShops.length ? (
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => setExpanded((lines) => new Set(lines).add(row.line))}
                          style={styles.showAll}
                        >
                          <Text style={styles.shopName}>{t("Show all {count}", { count: shops.length })}</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              );
            })}

            <PrimaryButton
              disabled={matchedCount === 0}
              label={t("Check shop availability")}
              loading={availabilityMutation.isPending}
              onPress={() => availabilityMutation.mutate()}
            />
          </View>
        ) : null}

        {availability ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{t("Availability summary")}</Text>
            <Text style={styles.hint}>
              {t("Available now")}: {availability.summary.available_now ?? 0} · {t("Partial")}: {availability.summary.partial ?? 0} · {t("Not in stock")}: {availability.summary.unavailable ?? 0}
            </Text>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

function Choice({
  hint,
  label,
  onPress,
  selected,
}: {
  hint?: string;
  label: string;
  onPress: () => void;
  selected: boolean;
}) {
  const { colors, styles } = useTheme(createStyles);
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      aria-checked={selected}
      onPress={onPress}
      style={[styles.candidate, styles.choice, selected && styles.candidateSelected]}
    >
      <Ionicons
        color={selected ? colors.primary : colors.inkMuted}
        name={selected ? "radio-button-on" : "radio-button-off"}
        size={18}
      />
      <View style={styles.choiceText}>
        <Text style={styles.candidateText}>{label}</Text>
        {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      </View>
    </Pressable>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  failure: { color: colors.danger, fontSize: type.small, lineHeight: 18 },
  screen: { flex: 1, backgroundColor: colors.background },
  pressed: { opacity: 0.7 },
  intro: {
    flexDirection: "row",
    gap: spacing.md,
    alignItems: "center",
    backgroundColor: colors.accentSoft,
    borderRadius: radii.lg,
    padding: spacing.lg,
  },
  introIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  introText: { flex: 1, gap: 1 },
  introTitle: { color: colors.ink, fontSize: type.heading, fontWeight: "900" },
  introBody: { color: colors.inkMuted, fontSize: type.small, lineHeight: 19 },
  section: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.lg,
    gap: spacing.md,
  },
  sectionTitle: { color: colors.ink, fontSize: type.heading, fontWeight: "900" },
  hint: { fontSize: type.small, color: colors.inkMuted, lineHeight: 19 },
  actions: { flexDirection: "row", gap: spacing.md },
  importButton: { flex: 1 },
  checkButton: { flex: 1 },
  row: {
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingTop: spacing.md,
    gap: spacing.sm,
  },
  rowTop: { flexDirection: "row", justifyContent: "space-between", gap: spacing.md, alignItems: "flex-start" },
  rowName: { fontSize: type.body, fontWeight: "700", color: colors.ink, flex: 1 },
  badge: { fontSize: type.small, fontWeight: "800" },
  errorText: { fontSize: type.small, color: colors.danger },
  candidates: { gap: spacing.sm },
  candidate: {
    padding: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.background,
  },
  choice: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  choiceText: { flex: 1 },
  candidateSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  candidateText: { fontSize: type.small, fontWeight: "700", color: colors.ink },
  availBox: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radii.md,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.line,
  },
  availText: { fontSize: 13, fontWeight: "700", color: colors.ink },
  shopRow: { paddingVertical: spacing.sm, borderTopWidth: 1, borderTopColor: colors.line },
  printText: { fontSize: type.small, color: colors.ink, lineHeight: 19 },
  showAll: { paddingVertical: spacing.md, borderTopWidth: 1, borderTopColor: colors.line },
  shopName: { fontSize: type.small, fontWeight: "800", color: colors.primary },
});
