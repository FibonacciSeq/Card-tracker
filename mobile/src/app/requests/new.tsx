import { Ionicons } from "@expo/vector-icons";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQueryClient } from "@tanstack/react-query";

import { createCardRequest, searchCards } from "../../api/client";
import { accountKeys } from "../../api/queries";
import type { Card, CardRequestCreate, Condition, Finish } from "../../api/types";
import { HeaderBack, type HeaderTint } from "../../components/HeaderBack";
import { EmptyState } from "../../components/EmptyState";
import { Field } from "../../components/Field";
import { PrimaryButton } from "../../components/PrimaryButton";
import { goBackOrHome } from "../../lib/navigation";
import { isValidPhone } from "../../lib/phone";
import { useAuth } from "../../state/auth";
import { useLocale } from "../../state/locale";
import { useSpecialOrders } from "../../state/specialOrders";
import { useTheme } from "../../state/theme";
import { radii, spacing, type, type Colors } from "../../theme";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Errors = {
  customerName?: string;
  email?: string;
  phone?: string;
  cardName?: string;
  quantity?: string;
};

export default function NewRequestScreen() {
  const { colors, styles } = useTheme(createStyles);
  const params = useLocalSearchParams<{
    shopSlug?: string;
    shopName?: string;
    cardId?: string;
    name?: string;
    setCode?: string;
    collectorNumber?: string;
    finish?: string;
    condition?: string;
    language?: string;
  }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { customer, token } = useAuth();
  const { t } = useLocale();
  const { hydrated, save } = useSpecialOrders();

  const finishes: { value: Finish; label: string }[] = [
    { value: "nonfoil", label: t("Nonfoil") },
    { value: "foil", label: t("Foil") },
    { value: "etched", label: t("Etched") },
  ];
  const conditions: { value: Condition; label: string }[] = [
    { value: "NM", label: t("NM") },
    { value: "LP", label: t("LP") },
    { value: "MP", label: t("MP") },
    { value: "HP", label: t("HP") },
    { value: "DMG", label: t("DMG") },
  ];
  const languageOptions = [
    { value: "en", label: "English (EN)" },
    { value: "de", label: "Deutsch (DE)" },
    { value: "fr", label: "Français (FR)" },
    { value: "es", label: "Español (ES)" },
    { value: "it", label: "Italiano (IT)" },
    { value: "pt", label: "Português (PT)" },
    { value: "ja", label: "日本語 (JA)" },
    { value: "ko", label: "한국어 (KO)" },
    { value: "ru", label: "Русский (RU)" },
    { value: "zhs", label: "简体中文 (ZHS)" },
    { value: "zht", label: "繁體中文 (ZHT)" },
  ];

  const [customerName, setCustomerName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [cardName, setCardName] = useState(params.name ?? "");
  const [selectedCardId, setSelectedCardId] = useState<string | null>(params.cardId ?? null);
  const [setCode, setSetCode] = useState(params.setCode ?? "");
  const [collectorNumber, setCollectorNumber] = useState(params.collectorNumber ?? "");
  const [finish, setFinish] = useState<Finish>(
    params.finish === "foil" || params.finish === "etched" ? params.finish : "nonfoil",
  );
  const [condition, setCondition] = useState<Condition>(
    conditions.some((item) => item.value === params.condition)
      ? (params.condition as Condition)
      : "NM",
  );
  const [language, setLanguage] = useState(params.language ?? "en");
  const [quantity, setQuantity] = useState("1");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [apiError, setApiError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [nameSuggestions, setNameSuggestions] = useState<Card[]>([]);
  const [nameLoading, setNameLoading] = useState(false);
  const [showNameSuggestions, setShowNameSuggestions] = useState(false);
  const [printings, setPrintings] = useState<Card[]>([]);
  const [printingsLoading, setPrintingsLoading] = useState(Boolean((params.name ?? "").trim()));
  const [showSetOptions, setShowSetOptions] = useState(false);
  const [showLanguageOptions, setShowLanguageOptions] = useState(false);
  const nameRequest = useRef(0);
  const printingsRequest = useRef(0);
  const selectedNameRef = useRef((params.name ?? "").trim().toLowerCase());

  const activeShopSlug = params.shopSlug ?? "";
  const shopName = params.shopName || t("the shop");

  useEffect(() => {
    const q = cardName.trim();
    if (q.length < 2 || q.toLowerCase() === selectedNameRef.current) {
      setNameSuggestions([]);
      setNameLoading(false);
      return;
    }
    const requestId = ++nameRequest.current;
    setNameLoading(true);
    const timer = setTimeout(() => {
      void searchCards({ query: q, limit: 20 })
        .then((cards) => {
          if (nameRequest.current !== requestId) return;
          const seen = new Set<string>();
          const unique: Card[] = [];
          for (const card of cards) {
            const key = card.name.trim().toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            unique.push(card);
          }
          setNameSuggestions(unique);
        })
        .catch(() => {
          if (nameRequest.current !== requestId) return;
          setNameSuggestions([]);
        })
        .finally(() => {
          if (nameRequest.current === requestId) setNameLoading(false);
        });
    }, 250);
    return () => clearTimeout(timer);
  }, [cardName]);

  async function loadPrintings(name: string, opts?: { prefillSetCode?: string; prefillCollectorNumber?: string }) {
    const trimmed = name.trim();
    if (!trimmed) {
      setPrintings([]);
      return;
    }
    const requestId = ++printingsRequest.current;
    setPrintingsLoading(true);
    try {
      const cards = await searchCards({ name: trimmed, limit: 50 });
      if (printingsRequest.current !== requestId) return;
      setPrintings(cards);

      const wantedSet = (opts?.prefillSetCode ?? "").trim().toLowerCase();
      const wantedCollector = (opts?.prefillCollectorNumber ?? "").trim();
      if (wantedSet) {
        const match = cards.find(
          (c) =>
            c.set_code.toLowerCase() === wantedSet &&
            (!wantedCollector || c.collector_number === wantedCollector),
        );
        if (match) {
          setSelectedCardId(match.id);
          setSetCode(match.set_code);
          setCollectorNumber(match.collector_number);
          return;
        }
      }

      if (cards.length === 1) {
        setSelectedCardId(cards[0].id);
        setSetCode(cards[0].set_code.toUpperCase());
        setCollectorNumber(cards[0].collector_number);
      }
    } catch {
      if (printingsRequest.current === requestId) setPrintings([]);
    } finally {
      if (printingsRequest.current === requestId) setPrintingsLoading(false);
    }
  }

  useEffect(() => {
    const initial = (params.name ?? "").trim();
    if (!initial) return;
    selectedNameRef.current = initial.toLowerCase();
    const requestId = ++printingsRequest.current;
    let cancelled = false;
    void (async () => {
      try {
        const cards = await searchCards({ name: initial, limit: 50 });
        if (cancelled || printingsRequest.current !== requestId) return;
        setPrintings(cards);
        const wantedSet = (params.setCode ?? "").trim().toLowerCase();
        const wantedCollector = (params.collectorNumber ?? "").trim();
        if (wantedSet) {
          const match = cards.find(
            (c) =>
              c.set_code.toLowerCase() === wantedSet &&
              (!wantedCollector || c.collector_number === wantedCollector),
          );
          if (match) {
            setSelectedCardId(match.id);
            setSetCode(match.set_code);
            setCollectorNumber(match.collector_number);
            return;
          }
        }
        if (cards.length === 1) {
          setSelectedCardId(cards[0].id);
          setSetCode(cards[0].set_code.toUpperCase());
          setCollectorNumber(cards[0].collector_number);
        }
      } catch {
        if (!cancelled && printingsRequest.current === requestId) setPrintings([]);
      } finally {
        if (!cancelled && printingsRequest.current === requestId) setPrintingsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function selectCardName(name: string) {
    setCardName(name);
    selectedNameRef.current = name.trim().toLowerCase();
    setShowNameSuggestions(false);
    setNameSuggestions([]);
    setSetCode("");
    setCollectorNumber("");
    setSelectedCardId(null);
    setPrintings([]);
    void loadPrintings(name);
  }

  const setOptions = (() => {
    const seen = new Set<string>();
    const options: { code: string; label: string }[] = [];
    for (const card of printings) {
      const code = card.set_code.toUpperCase();
      if (seen.has(code)) continue;
      seen.add(code);
      options.push({ code, label: `${card.set_name} (${code})` });
    }
    return options;
  })();

  const selectedPrinting = selectedCardId ? printings.find((p) => p.id === selectedCardId) ?? null : null;
  const availableFinishKey =
    selectedPrinting?.finishes && selectedPrinting.finishes.length > 0
      ? selectedPrinting.finishes.join("|")
      : "all";
  const availableFinishes: Finish[] = (() => {
    const raw = availableFinishKey === "all" ? ["nonfoil", "foil", "etched"] : availableFinishKey.split("|");
    const allowed = raw.filter((f): f is Finish => f === "nonfoil" || f === "foil" || f === "etched");
    return allowed.length > 0 ? allowed : ["nonfoil"];
  })();
  const effectiveFinish = availableFinishes.includes(finish) ? finish : (availableFinishes[0] ?? "nonfoil");

  function selectSet(code: string) {
    const normalized = code.toUpperCase();
    setSetCode(normalized);
    setShowSetOptions(false);
    const matches = printings.filter((c) => c.set_code.toUpperCase() === normalized);
    if (matches.length > 0) {
      const pick = matches[0];
      setCollectorNumber(pick.collector_number);
      setSelectedCardId(pick.id);
    } else {
      setCollectorNumber("");
      setSelectedCardId(null);
    }
  }

  async function submit() {
    if (!hydrated) return;
    const contactEmail = token ? (customer?.email ?? "") : email.trim();
    const trimmedPhone = phone.trim();
    const next: Errors = {};
    if (!customerName.trim()) next.customerName = t("Enter your name.");
    if (!token && !EMAIL.test(contactEmail)) next.email = t("Enter a valid email address.");
    if (!trimmedPhone) {
      next.phone = t("Enter a phone number.");
    } else if (!isValidPhone(trimmedPhone)) {
      next.phone = t("Enter a valid phone number.");
    }
    if (!cardName.trim()) next.cardName = t("Which card are you looking for?");
    const parsedQuantity = Number.parseInt(quantity, 10);
    if (!Number.isFinite(parsedQuantity) || parsedQuantity < 1 || parsedQuantity > 999) {
      next.quantity = t("Choose a quantity between 1 and 999.");
    }
    setErrors(next);
    setApiError(null);
    if (Object.keys(next).length > 0) return;

    const payload: CardRequestCreate = {
      customer: {
        name: customerName.trim(),
        email: contactEmail,
        phone: trimmedPhone,
      },
      card_id: selectedCardId,
      requested_name: cardName.trim(),
      set_code: setCode.trim(),
      collector_number: collectorNumber.trim(),
      finish: effectiveFinish,
      condition,
      language: language.trim() || "en",
      quantity: parsedQuantity,
      target_price_minor: null,
      note: note.trim(),
    };

    setSubmitting(true);
    try {
      const request = await createCardRequest(activeShopSlug, payload, token);
      await save(request, { shopSlug: activeShopSlug, shopName });
      if (token) {
        await queryClient.invalidateQueries({ queryKey: accountKeys.cardRequests });
      }
      router.replace(`/requests/${request.id}`);
    } catch (error) {
      setApiError(t(error instanceof Error ? error.message : "Could not send this request."));
    } finally {
      setSubmitting(false);
    }
  }

  const backButton = ({ tintColor }: HeaderTint) => (
    <HeaderBack onPress={() => goBackOrHome(router)} tintColor={tintColor} />
  );

  if (!activeShopSlug) {
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ headerLeft: backButton }} />
        <EmptyState
          icon="help-circle-outline"
          title={t("Choose a shop first")}
          body={t("Special orders are sent to a specific shop. Pick a shop, then send your request from there.")}
          actionLabel={t("Browse shops")}
          onAction={() => router.replace("/")}
        />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={styles.screen}
    >
      <Stack.Screen options={{ headerLeft: backButton }} />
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
            <Ionicons name="sparkles-outline" size={20} color={colors.accent} />
          </View>
          <View style={styles.introText}>
            <Text style={styles.introTitle}>{t("Ask {shopName} to source a card", { shopName })}</Text>
            <Text style={styles.introBody}>
              {t("No account needed. The shop will confirm the quote before you commit.")}
            </Text>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t("The card")}</Text>
          <Field
            autoCapitalize="words"
            error={errors.cardName}
            label={t("Card name")}
            onChangeText={(value) => {
              setCardName(value);
              setShowNameSuggestions(true);
              if (value.trim().toLowerCase() !== selectedNameRef.current) {
                setSelectedCardId(null);
                setSetCode("");
                setCollectorNumber("");
                setPrintings([]);
              }
            }}
            onFocus={() => setShowNameSuggestions(true)}
            onBlur={() => {
              setTimeout(() => setShowNameSuggestions(false), 150);
              const trimmed = cardName.trim();
              if (trimmed && trimmed.toLowerCase() !== selectedNameRef.current) {
                selectedNameRef.current = trimmed.toLowerCase();
                setSelectedCardId(null);
                setSetCode("");
                setCollectorNumber("");
                void loadPrintings(trimmed);
              }
            }}
            placeholder={t("e.g. Lightning Bolt")}
            value={cardName}
          />
          {showNameSuggestions && (nameLoading || nameSuggestions.length > 0) ? (
            <View style={styles.suggestions}>
              {nameLoading ? (
                <View style={styles.suggestionLoading}>
                  <ActivityIndicator color={colors.primary} size="small" />
                  <Text style={styles.suggestionMeta}>{t("Searching cards…")}</Text>
                </View>
              ) : null}
              {nameSuggestions.map((card) => (
                <Pressable
                  key={card.id}
                  accessibilityRole="button"
                  onPress={() => selectCardName(card.name)}
                  style={({ pressed }) => [styles.suggestionRow, pressed && styles.suggestionRowPressed]}
                >
                  <Text style={styles.suggestionName}>{card.name}</Text>
                  <Text numberOfLines={1} style={styles.suggestionMeta}>
                    {card.set_name}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}

          <View style={styles.row}>
            <View style={styles.half}>
              {setOptions.length > 0 ? (
                <>
                  <Text style={styles.choiceLabel}>{t("Set (optional)")}</Text>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setShowSetOptions((v) => !v)}
                    style={styles.selectField}
                  >
                    <Text
                      numberOfLines={1}
                      style={[styles.selectValue, !setCode && styles.selectPlaceholder]}
                    >
                      {setCode
                        ? setOptions.find((o) => o.code === setCode.toUpperCase())?.label ?? setCode.toUpperCase()
                        : t("Select a set")}
                    </Text>
                    {printingsLoading ? (
                      <ActivityIndicator color={colors.primary} size="small" />
                    ) : (
                      <Ionicons
                        name={showSetOptions ? "chevron-up" : "chevron-down"}
                        size={18}
                        color={colors.inkMuted}
                      />
                    )}
                  </Pressable>
                  {showSetOptions ? (
                    <View style={styles.suggestions}>
                      {setOptions.map((option) => (
                        <Pressable
                          key={option.code}
                          accessibilityRole="button"
                          onPress={() => selectSet(option.code)}
                          style={({ pressed }) => [styles.suggestionRow, pressed && styles.suggestionRowPressed]}
                        >
                          <Text style={styles.suggestionName}>{option.label}</Text>
                        </Pressable>
                      ))}
                    </View>
                  ) : null}
                </>
              ) : (
                <Field
                  autoCapitalize="characters"
                  label={t("Set (optional)")}
                  onChangeText={(value) => {
                    setSetCode(value);
                    setCollectorNumber("");
                    setSelectedCardId(null);
                  }}
                  placeholder={printingsLoading ? t("Loading sets…") : t("Select a card name first")}
                  value={setCode}
                />
              )}
            </View>
            <View style={styles.half}>
              <Field
                autoCapitalize="none"
                editable={false}
                label={t("Collector # (optional)")}
                onChangeText={setCollectorNumber}
                placeholder={t("Auto")}
                value={collectorNumber}
              />
            </View>
          </View>

          <View style={styles.row}>
            <View style={styles.half}>
              <Field
                keyboardType="number-pad"
                label={t("Quantity")}
                onChangeText={setQuantity}
                value={quantity}
              />
            </View>
            <View style={styles.half}>
              <Text style={styles.choiceLabel}>{t("Language")}</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setShowLanguageOptions((v) => !v)}
                style={styles.selectField}
              >
                <Text style={styles.selectValue}>
                  {languageOptions.find((o) => o.value === language)?.label ?? language.toUpperCase()}
                </Text>
                <Ionicons
                  name={showLanguageOptions ? "chevron-up" : "chevron-down"}
                  size={18}
                  color={colors.inkMuted}
                />
              </Pressable>
              {showLanguageOptions ? (
                <View style={styles.suggestions}>
                  {languageOptions.map((option) => (
                    <Pressable
                      key={option.value}
                      accessibilityRole="button"
                      onPress={() => {
                        setLanguage(option.value);
                        setShowLanguageOptions(false);
                      }}
                      style={({ pressed }) => [styles.suggestionRow, pressed && styles.suggestionRowPressed]}
                    >
                      <Text style={styles.suggestionName}>{option.label}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </View>
          </View>
          <Choice
            label={t("Finish")}
            onChange={setFinish}
            options={finishes.filter((f) => availableFinishes.includes(f.value))}
            value={effectiveFinish}
          />
          <Choice
            label={t("Condition")}
            onChange={setCondition}
            options={conditions}
            value={condition}
          />
          <Field
            label={t("Note (optional)")}
            maxLength={2000}
            multiline
            numberOfLines={3}
            onChangeText={setNote}
            placeholder={t("Edition, art, or anything else that matters")}
            value={note}
          />
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t("Your contact details")}</Text>
          <Field
            autoCapitalize="words"
            autoComplete="name"
            error={errors.customerName}
            label={t("Name")}
            onChangeText={setCustomerName}
            placeholder={t("Your name")}
            textContentType="name"
            value={customerName}
          />
          <Field
            autoCapitalize="none"
            autoComplete="email"
            editable={!token}
            error={token ? null : errors.email}
            keyboardType="email-address"
            label={t("Email")}
            onChangeText={setEmail}
            placeholder={t("you@example.com")}
            textContentType="emailAddress"
            value={token ? (customer?.email ?? "") : email}
          />
          <Field
            autoCapitalize="none"
            autoComplete="tel"
            error={errors.phone}
            keyboardType="phone-pad"
            label={t("Phone")}
            onChangeText={setPhone}
            placeholder={t("For quote questions")}
            textContentType="telephoneNumber"
            value={phone}
          />
        </View>

        {apiError ? (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
            <Text style={styles.errorText}>{apiError}</Text>
          </View>
        ) : null}

        <PrimaryButton
          label={
            shopName === t("the shop")
              ? t("Send request")
              : t("Send request to {shopName}", { shopName })
          }
          loading={submitting || !hydrated}
          onPress={() => void submit()}
        />
        <Text style={styles.disclaimer}>
          {t("No payment is taken. The shop may decline if it cannot source the card.")}
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const { styles } = useTheme(createStyles);
  return (
    <View style={styles.choiceWrap}>
      <Text style={styles.choiceLabel}>{label}</Text>
      <View style={styles.choiceRow}>
        {options.map((option) => {
          const active = option.value === value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => onChange(option.value)}
              style={[styles.choice, active && styles.choiceActive]}
            >
              <Text style={[styles.choiceText, active && styles.choiceTextActive]}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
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
  selectedShop: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.background,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.md,
  },
  selectedShopIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  selectedShopText: { flex: 1, gap: 2 },
  selectedShopName: { color: colors.ink, fontSize: type.body, fontWeight: "800" },
  selectedShopSlug: { color: colors.primary, fontSize: type.small, fontWeight: "700" },
  row: { flexDirection: "row", gap: spacing.md, alignItems: "flex-start" },
  half: { flex: 1 },
  choiceWrap: { gap: 6 },
  choiceLabel: { color: colors.ink, fontSize: type.small, fontWeight: "700" },
  choiceRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  choice: {
    minHeight: 40,
    minWidth: 58,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.background,
    paddingHorizontal: spacing.md,
  },
  choiceActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  choiceText: { color: colors.inkMuted, fontSize: type.small, fontWeight: "700" },
  choiceTextActive: { color: colors.primary },
  errorBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    backgroundColor: colors.dangerSoft,
    borderRadius: radii.md,
    padding: spacing.md,
  },
  errorText: { flex: 1, color: colors.danger, fontSize: type.small, lineHeight: 19 },
  disclaimer: {
    color: colors.inkMuted,
    fontSize: type.tiny,
    lineHeight: 17,
    textAlign: "center",
  },
  suggestions: {
    marginTop: -4,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    overflow: "hidden",
  },
  suggestionRow: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    gap: 2,
  },
  suggestionRowPressed: { backgroundColor: colors.primarySoft },
  suggestionName: { color: colors.ink, fontSize: type.small, fontWeight: "700" },
  suggestionMeta: { color: colors.inkMuted, fontSize: type.tiny },
  suggestionLoading: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  selectField: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  selectFieldDisabled: { backgroundColor: colors.background },
  selectValue: { flex: 1, color: colors.ink, fontSize: type.small, fontWeight: "600" },
  selectPlaceholder: { color: colors.inkMuted, fontWeight: "500" },
});
