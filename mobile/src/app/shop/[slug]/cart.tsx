import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";

import { createReservation } from "../../../api/client";
import { accountKeys, useShop } from "../../../api/queries";
import type { ReservationCreate } from "../../../api/types";
import { CardArt } from "../../../components/CardArt";
import { Columns } from "../../../components/Columns";
import { HeaderBack } from "../../../components/HeaderBack";
import { EmptyState } from "../../../components/EmptyState";
import { Field } from "../../../components/Field";
import { Notice } from "../../../components/Notice";
import { Page } from "../../../components/Page";
import { Panel } from "../../../components/Panel";
import { PrimaryButton } from "../../../components/PrimaryButton";
import { Stepper } from "../../../components/Stepper";
import { formatMoney } from "../../../lib/format";
import { REQUEST_ANSWER_DAYS } from "../../../lib/holdTime";
import { newIdempotencyKey } from "../../../lib/idempotency";
import { isValidPhone } from "../../../lib/phone";
import { goBackOrHome } from "../../../lib/navigation";
import { isAlwaysOpen } from "../../../lib/openingHours";
import { copyText, printText } from "../../../lib/stockText";
import { useAuth } from "../../../state/auth";
import { useLocale } from "../../../state/locale";
import { useCart } from "../../../state/cart";
import { useReservations } from "../../../state/reservations";
import { useTheme } from "../../../state/theme";
import { useWide } from "../../../state/wide";
import { look, spacing, type Colors } from "../../../theme";

type Errors = {
  name?: string;
  email?: string;
  phone?: string;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function CartScreen() {
  const wide = useWide();
  const { styles } = useTheme(createStyles);
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { customer, token } = useAuth();
  const { t, locale } = useLocale();
  const shopQuery = useShop(slug);
  const cart = useCart();
  const { save } = useReservations();
  const lines = cart.linesFor(slug);
  const total = cart.totalFor(slug);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [submitting, setSubmitting] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const idempotencyKey = useRef(newIdempotencyKey());

  const shop = shopQuery.data;

  async function submit() {
    const accountEmail = customer?.email ?? "";
    const contactEmail = token ? accountEmail : email.trim();
    const trimmedPhone = phone.trim();
    const nextErrors: Errors = {};
    if (!name.trim()) nextErrors.name = t("Enter the name for the hold.");
    if (!token && !EMAIL.test(contactEmail)) {
      nextErrors.email = t("Enter a valid email address.");
    }
    if (!trimmedPhone) {
      nextErrors.phone = t("Enter a phone number.");
    } else if (!isValidPhone(trimmedPhone)) {
      nextErrors.phone = t("Enter a valid phone number.");
    }
    setErrors(nextErrors);
    setApiError(null);
    if (Object.keys(nextErrors).length > 0) return;

    const payload: ReservationCreate = {
      customer: {
        name: name.trim(),
        email: contactEmail,
        phone: trimmedPhone,
      },
      note: note.trim(),
      items: lines.map((line) => ({
        stock_id: line.stockId,
        quantity: line.quantity,
      })),
    };

    setSubmitting(true);
    try {
      const reservation = await createReservation(
        slug,
        payload,
        idempotencyKey.current,
        token,
      );
      await save(reservation, reservation.access_token ?? "");
      if (token) {
        await queryClient.invalidateQueries({ queryKey: accountKeys.reservations });
      }
      cart.clear(slug);
      idempotencyKey.current = newIdempotencyKey();
      router.replace(`/reservation/${reservation.id}`);
    } catch (error) {
      setApiError(t(error instanceof Error ? error.message : "Could not create the hold."));
    } finally {
      setSubmitting(false);
    }
  }

  if (lines.length === 0) {
    return (
      <View style={styles.screen}>
        <Stack.Screen
          options={{
            headerLeft: ({ tintColor }) => (
            <HeaderBack onPress={() => goBackOrHome(router)} tintColor={tintColor} />
          ),
          }}
        />
        <EmptyState
          icon="bag-handle-outline"
          title={t("Your hold is empty")}
          body={t("Add a few cards from the shop shelf and come back here.")}
          actionLabel={t("Back to the shop")}
          onAction={() => goBackOrHome(router)}
        />
      </View>
    );
  }

  const shopName = shop?.brand_name || shop?.name || t("this shop");
  const cardCount = lines.reduce((sum, line) => sum + line.quantity, 0);
  const whatNext = (
    <Panel title={t("What happens next")} tone="soft">
      <Text style={styles.policy}>
        {t("The shop holds your cards for {count} {count|hour|hours} after it confirms your request.", { count: shop?.hold_hours ?? 24 })}
        {shop && !isAlwaysOpen(shop)
          ? ` ${t("If that time ends while it is closed, you have until closing time on the next open day.")}`
          : null}
      </Text>
      <Text style={styles.policy}>
        {t("If it does not confirm within {count} days, the request ends and the cards are released.", { count: REQUEST_ANSWER_DAYS })}
      </Text>
      <Text style={styles.policy}>
        {t("You can cancel here until the shop confirms. After that, contact the shop.")}
      </Text>
      <Text style={styles.policy}>{t("You pay the shop directly. No payment is taken in the app.")}</Text>
    </Panel>
  );
  return (
    <Page>
      <Stack.Screen
        options={{
          headerLeft: ({ tintColor }) => (
            <HeaderBack onPress={() => goBackOrHome(router)} tintColor={tintColor} />
          ),
        }}
      />
      <Columns
        left={
          <>
            <Panel title={t("{count} {count|card|cards} from {shopName}", { count: cardCount, shopName })}>
              {lines.map((line) => (
                <View key={line.stockId} style={styles.line}>
                  <CardArt uri={line.item.card.image_small} width={56} />
                  <View style={styles.lineBody}>
                    <Text numberOfLines={2} style={styles.lineName}>
                      {line.item.card.name}
                    </Text>
                    <Text style={styles.small}>
                      {[printText(line.item.card), copyText(line.item, t)].filter(Boolean).join(", ")}
                    </Text>
                    <View style={styles.lineBottom}>
                      <Text style={styles.price}>
                        {line.quantity > 1
                          ? t("{price} each", { price: formatMoney(line.item.price, locale) })
                          : formatMoney(line.item.price, locale)}
                      </Text>
                      <Stepper
                        addLabel={t("Add one {cardName}", { cardName: line.item.card.name })}
                        max={line.item.available}
                        onChange={(quantity) => cart.setQuantity(slug, line.stockId, quantity)}
                        removeLabel={t("Remove one {cardName}", { cardName: line.item.card.name })}
                        value={line.quantity}
                      />
                    </View>
                  </View>
                </View>
              ))}
              <View style={styles.total}>
                <Text style={styles.totalLabel}>{t("Total")}</Text>
                <Text style={styles.totalValue}>{formatMoney(total, locale)}</Text>
              </View>
            </Panel>
            {wide ? whatNext : null}
          </>
        }
        right={
          <>
            <Panel title={t("Your contact details")} note={t("The shop uses these to prepare and hold your cards.")}>
              <Field
                autoCapitalize="words"
                autoComplete="name"
                error={errors.name}
                label={t("Name")}
                onChangeText={setName}
                placeholder={t("Your name")}
                returnKeyType="next"
                textContentType="name"
                value={name}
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
                returnKeyType="next"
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
                placeholder={t("For pickup questions")}
                returnKeyType="next"
                textContentType="telephoneNumber"
                value={phone}
              />
              <Field
                label={t("Note (optional)")}
                maxLength={2000}
                multiline
                numberOfLines={3}
                onChangeText={setNote}
                placeholder={t("Anything the shop should know?")}
                value={note}
              />
            </Panel>

            {wide ? null : whatNext}

            {apiError ? <Notice tone="danger">{apiError}</Notice> : null}

            <PrimaryButton label={t("Request this hold")} loading={submitting} onPress={() => void submit()} />
          </>
        }
      />
    </Page>
  );
}

const createStyles = (colors: Colors) => {
  const ui = look(colors);
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    line: { flexDirection: "row", gap: spacing.md },
    lineBody: { flex: 1, minWidth: 0 },
    lineBottom: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
    lineName: ui.label,
    price: ui.body,
    small: ui.small,
    total: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      borderTopWidth: 1,
      borderTopColor: colors.line,
      paddingTop: spacing.md,
    },
    totalLabel: ui.note,
    totalValue: ui.title,
    policy: ui.body,
  });
};
