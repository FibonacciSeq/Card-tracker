import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Stack, useRouter } from "expo-router";
import { useMutation } from "@tanstack/react-query";
import * as DocumentPicker from "expo-document-picker";

import { getWantListAvailability, matchWantList } from "../api/client";
import type { WantListAvailability, WantListCandidate, WantListMatchRow } from "../api/types";
import { Columns } from "../components/Columns";
import { HeaderBack, type HeaderTint } from "../components/HeaderBack";
import { Field } from "../components/Field";
import { Notice } from "../components/Notice";
import { Page, PageIntro } from "../components/Page";
import { Facts, Panel } from "../components/Panel";
import { PrimaryButton } from "../components/PrimaryButton";
import { RadioRow } from "../components/RadioRow";
import { formatMoney } from "../lib/format";
import { copyText } from "../lib/stockText";
import { useLocale } from "../state/locale";
import { useTheme } from "../state/theme";
import { useWide } from "../state/wide";
import { look, radii, spacing, type, type Colors } from "../theme";

type CardPrint = WantListCandidate["card"];
type RowState = WantListMatchRow & { anyVersion?: boolean; selectedCardId?: string | null };

const SHOPS_SHOWN = 4;

const printLabel = (card: CardPrint) => `${card.set_code.toUpperCase()} #${card.collector_number}`;

/** Matches a row to its result: by print, or by name when any version will do. */
const resultKey = (card: CardPrint, anyVersion: boolean) =>
  anyVersion ? `name:${card.name.toLowerCase()}` : card.id;

function statusColor(status: string, colors: Colors): string {
  if (status === "matched") return colors.success;
  if (status === "ambiguous") return colors.accentText;
  return colors.danger;
}

function statusLabel(status: string): string {
  if (status === "matched") return "Matched";
  if (status === "ambiguous") return "Needs choice";
  if (status === "invalid") return "Invalid";
  return "Not found";
}

export default function WantListScreen() {
  const wide = useWide();
  const { colors, styles } = useTheme(createStyles);
  const { t, locale } = useLocale();
  const router = useRouter();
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
    <Page>
      <Stack.Screen options={{ title: t("Search by list"), headerLeft: backButton }} />
      <PageIntro title={t("Find your whole list")}>
        {t("Paste your cards and see which shops have them.")}
      </PageIntro>

      <Columns leftShare={2} rightShare={3}
        left={
          <>
            <Panel>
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
                {t("One card per line, for example 2x Lightning Bolt. A CSV file with name, set and collector number works too.")}
              </Text>
              <View style={styles.actions}>
                <PrimaryButton
                  label={t("Import a file")}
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
              {failure ? <Notice tone="danger">{failure}</Notice> : null}
            </Panel>
          </>
        }
        right={
          <>
            {summary ? (
              <Panel title={t("Match results")}>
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
                          <RadioRow
                            hint={t("Shows every print that shops have")}
                            label={t("Any version")}
                            onPress={() => selectCard(row.line, selected ?? choices[0], true)}
                            selected={Boolean(row.anyVersion)}
                          />
                          {choices.map((card) => (
                            <RadioRow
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
                              <Text style={styles.link}>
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
                                : t("Not in stock")} · {avail.shop_count === 1 ? t("1 shop") : t("{count} shops", { count: avail.shop_count })}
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
                              <View style={styles.shopTop}>
                                <Text style={styles.shopName}>{shopStock.shop.name}</Text>
                                <Text style={styles.price}>{formatMoney(shopStock.price, locale)}</Text>
                              </View>
                              <Text style={styles.printText}>
                                {shopStock.card.set_name} ({printLabel(shopStock.card)})
                              </Text>
                              <Text style={styles.hint}>
                                {copyText(shopStock, t)}
                              </Text>
                            </Pressable>
                          ))}
                          {shops.length > shownShops.length ? (
                            <Pressable
                              accessibilityRole="button"
                              onPress={() => setExpanded((lines) => new Set(lines).add(row.line))}
                              style={styles.showAll}
                            >
                              <Text style={styles.link}>{t("Show all {count}", { count: shops.length })}</Text>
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
              </Panel>
            ) : wide ? (
              <Text style={styles.waiting}>{t("Shops that have your cards will show here.")}</Text>
            ) : null}

            {availability ? (
              <Panel title={t("Availability summary")}>
                <Facts
                  rows={[
                    { label: t("Available now"), value: String(availability.summary.available_now ?? 0) },
                    { label: t("Partial"), value: String(availability.summary.partial ?? 0) },
                    { label: t("Not in stock"), value: String(availability.summary.unavailable ?? 0) },
                  ]}
                />
              </Panel>
            ) : null}
          </>
        }
      />
    </Page>
  );
}

const createStyles = (colors: Colors) => {
  const ui = look(colors);
  return StyleSheet.create({
    hint: ui.small,
    waiting: { ...ui.small, padding: spacing.xl, textAlign: "center" },
    actions: { flexDirection: "row", gap: spacing.sm },
    importButton: { flex: 1, paddingHorizontal: spacing.md },
    checkButton: { flex: 1, paddingHorizontal: spacing.md },
    row: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: spacing.md, gap: spacing.xs },
    rowTop: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
    rowName: { ...ui.strong, flex: 1 },
    badge: { fontSize: type.small, lineHeight: 22, fontWeight: "600" },
    errorText: { ...ui.small, color: colors.danger },
    candidates: { marginHorizontal: -spacing.sm },
    candidate: { ...ui.plainButton, paddingHorizontal: spacing.sm },
    link: { ...ui.label, color: colors.primary },
    availBox: { gap: spacing.xs, marginTop: spacing.xs },
    availText: ui.label,
    shopRow: { ...ui.plainButton, borderRadius: radii.md, backgroundColor: colors.surfaceMuted, padding: spacing.md },
    shopTop: { flexDirection: "row", justifyContent: "space-between", gap: spacing.md },
    shopName: { ...ui.label, flex: 1 },
    price: ui.label,
    printText: ui.small,
    showAll: ui.plainButton,
  });
};
