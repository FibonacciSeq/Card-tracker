import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { RefreshControl, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useShop, useStockItem } from "../../../../api/queries";
import type { StockItem } from "../../../../api/types";
import { Columns, Grid } from "../../../../components/Columns";
import { HeaderBack, type HeaderTint } from "../../../../components/HeaderBack";
import { CardArt } from "../../../../components/CardArt";
import { CartBar } from "../../../../components/CartBar";
import { EmptyState } from "../../../../components/EmptyState";
import { KeyboardSpace } from "../../../../components/KeyboardSpace";
import { LinkRow } from "../../../../components/LinkRow";
import { LoadingState } from "../../../../components/LoadingState";
import { Notice } from "../../../../components/Notice";
import { Facts, Panel } from "../../../../components/Panel";
import { PrimaryButton } from "../../../../components/PrimaryButton";
import { RestockAlertForm } from "../../../../components/RestockAlertForm";
import { Stepper } from "../../../../components/Stepper";
import { TextButton } from "../../../../components/TextButton";
import { COLOR_LABELS, type StockColor } from "../../../../lib/stockFilters";
import { copyText, printText, stockText } from "../../../../lib/stockText";
import { formatDateTime, formatMoney, titleCase } from "../../../../lib/format";
import { shopPath } from "../../../../lib/config";
import { goBackOrHome } from "../../../../lib/navigation";
import { isAlwaysOpen } from "../../../../lib/openingHours";
import { useAuth } from "../../../../state/auth";
import { useCart } from "../../../../state/cart";
import { useLocale } from "../../../../state/locale";
import { usePreferences } from "../../../../state/preferences";
import { useWishlist, wishlistCardFromStock } from "../../../../state/wishlist";
import { useTheme } from "../../../../state/theme";
import { usePageWidth, useWide } from "../../../../state/wide";
import { look, menuHeight, spacing, type Colors } from "../../../../theme";

/** How much wider the details are than the picture, in a wide window. */
const RIGHT_SHARE = 1.6;

export default function CardDetailScreen() {
  const { colors, styles } = useTheme(createStyles);
  const { slug, stockId } = useLocalSearchParams<{ slug: string; stockId: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const cart = useCart();
  const { t, locale } = useLocale();
  const { token } = useAuth();
  const wishlist = useWishlist();
  const signedIn = Boolean(token);
  const wide = useWide();
  const pageWidth = usePageWidth();
  const window = useWindowDimensions();
  // As large as its column allows while the whole card still fits on the screen.
  const artWidth = wide
    ? Math.floor(
        Math.min(
          (Math.min(window.width, pageWidth) - 2 * spacing.lg - spacing.xl) / (1 + RIGHT_SHARE),
          Math.max(280, (window.height - menuHeight - 90) / 1.4),
        ),
      )
    : 236;

  const shopQuery = useShop(slug);
  const itemQuery = useStockItem(slug, stockId);
  const item = itemQuery.data;
  const shop = shopQuery.data;
  const shopName = shop?.brand_name || shop?.name || t("Shop");

  const quantity =
    cart.linesFor(slug).find((line) => line.stockId === stockId)?.quantity ?? 0;
  const cartCount = cart.countFor(slug);
  const cartTotal = cart.totalFor(slug);
  const backButton = ({ tintColor }: HeaderTint) => (
    <HeaderBack onPress={() => goBackOrHome(router)} tintColor={tintColor} />
  );

  if (itemQuery.isLoading) {
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ title: t("Card"), headerShown: !wide, headerLeft: backButton }} />
        <LoadingState label={t("Looking up this card…")} />
      </View>
    );
  }

  if (!item) {
    const notFound = (itemQuery.error as { status?: number } | null)?.status === 404;
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ title: t("Card"), headerShown: !wide, headerLeft: backButton }} />
        <EmptyState
          icon="albums-outline"
          title={notFound ? t("Card not listed") : t("Could not load this card")}
          body={
            notFound
              ? t("The shop may have sold or removed this variant. Scan the code again if it just went back on the shelf.")
              : t("Check your connection and try again.")
          }
          actionLabel={notFound ? t("Browse {shopName}", { shopName }) : t("Try again")}
          onAction={() => {
            if (notFound) router.replace(shopPath(slug));
            else void itemQuery.refetch();
          }}
        />
      </View>
    );
  }

  const soldOut = item.available <= 0;
  const wishlisted = wishlist.isSaved(item.card.id);
  const image = item.card.image_large ?? item.card.image_normal ?? item.card.image_small ?? null;

  return (
    <KeyboardSpace style={styles.screen}>
      <Stack.Screen options={{ title: item.card.name, headerShown: !wide, headerTitle: "", headerLeft: backButton }} />
      <ScrollView
        contentContainerStyle={[styles.content, { maxWidth: pageWidth }, wide && styles.contentWide, { paddingBottom: insets.bottom + spacing.xxl }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={itemQuery.isRefetching}
            onRefresh={() => {
              void itemQuery.refetch();
              void shopQuery.refetch();
            }}
            tintColor={colors.primary}
          />
        }
      >
        {wide ? (
          <TextButton
            align="start"
            icon="arrow-back"
            label={shopName}
            onPress={() => router.dismissTo(shopPath(slug))}
          />
        ) : null}
        <Columns
          rightShare={RIGHT_SHARE}
          left={
            <View style={styles.art}>
              <CardArt uri={image} width={artWidth} />
            </View>
          }
          right={
            <>
              <View style={styles.heading}>
                <Text accessibilityRole="header" style={styles.cardName}>
                  {item.card.name}
                </Text>
                <Text style={styles.setLine}>
                  {item.card.set_name}, {printText(item.card)}
                </Text>
              </View>

              {itemQuery.isError ? (
                <Notice>
                  {t("Showing the copy saved on this device. Pull to refresh when you are back online.")}
                </Notice>
              ) : null}

              <Panel tone={soldOut ? "plain" : "soft"}>
                <View style={styles.offer}>
                  <View style={styles.flex}>
                    <Text style={styles.price}>{formatMoney(item.price, locale)}</Text>
                    <Text style={styles.copy}>{copyText(item, t)}</Text>
                  </View>
                  <Text style={[styles.stock, soldOut && styles.soldOut]}>{stockText(item.available, t)}</Text>
                </View>
                <Text style={styles.offerBody}>
                  {soldOut
                    ? t("This card is not on the shelf at {shopName} right now.", { shopName })
                    : t(
                        shop && !isAlwaysOpen(shop)
                          ? "Reserve it now and collect it at {shopName}. The shop keeps it aside for at least {count} {count|hour|hours} after it confirms."
                          : "Reserve it now and collect it at {shopName}. The shop keeps it aside for {count} {count|hour|hours} after it confirms.",
                        { shopName, count: shop?.hold_hours ?? 24 },
                      )}
                </Text>
                {soldOut ? null : quantity > 0 ? (
                  <View style={styles.stepperRow}>
                    <Stepper
                      addLabel={t("Add another {cardName}", { cardName: item.card.name })}
                      max={item.available}
                      onChange={(next) => cart.setQuantity(slug, item.stock_id, next)}
                      removeLabel={t("Remove one {cardName}", { cardName: item.card.name })}
                      value={quantity}
                    />
                    <Text style={styles.stepHint}>
                      {quantity >= item.available ? t("That is every copy this shop has listed.") : t("In your hold")}
                    </Text>
                  </View>
                ) : (
                  <PrimaryButton
                    accessibilityLabel={t("Add {cardName} to your hold", { cardName: item.card.name })}
                    label={t("Add to hold")}
                    onPress={() => cart.add(slug, item)}
                  />
                )}
              </Panel>

              {soldOut ? <RestockAlertForm shopSlug={slug} shopName={shopName} item={item} /> : null}

              <Grid>
                <LinkRow
                  accessibilityLabel={
                    wishlisted
                      ? t("Remove {name} from wishlist", { name: item.card.name })
                      : t("Add {name} to wishlist", { name: item.card.name })
                  }
                  icon={wishlisted ? "heart" : "heart-outline"}
                  title={wishlisted ? t("In your wishlist") : t("Add to wishlist")}
                  body={
                    wishlisted
                      ? signedIn
                        ? t("We'll notify you when any shop gets this card in stock.")
                        : t("Sign in to get an alert when any shop gets this card in stock.")
                      : t("Save this card and hear when any shop adds it to stock.")
                  }
                  opensPage={false}
                  onPress={() => wishlist.toggleCard(wishlistCardFromStock(item))}
                />

                {shop?.allow_backorders ? (
                  <LinkRow
                    accessibilityHint={t("Opens the special-order request form")}
                    accessibilityLabel={t("Ask {shopName} to source this card", { shopName })}
                    icon="sparkles-outline"
                    title={t("Need a different copy?")}
                    body={t("Ask {shopName} to find one for you.", { shopName })}
                    onPress={() =>
                      router.push({
                        pathname: "/requests/new",
                        params: {
                          shopSlug: slug,
                          shopName,
                          cardId: item.card.id,
                          name: item.card.name,
                          setCode: item.card.set_code,
                          collectorNumber: item.card.collector_number,
                          finish: item.finish,
                          condition: item.condition,
                          language: item.language,
                        },
                      })
                    }
                  />
                ) : null}
              </Grid>

              {wide ? null : (
                <LinkRow
                  icon="storefront-outline"
                  title={t("See everything at {shopName}", { shopName })}
                  onPress={() => router.push(shopPath(slug))}
                />
              )}

              <Details item={item} />
            </>
          }
        />
      </ScrollView>

      {cartCount > 0 ? (
        <CartBar
          count={cartCount}
          total={cartTotal}
          bottomInset={insets.bottom}
          onPress={() => router.push(`/shop/${slug}/cart`)}
        />
      ) : null}
    </KeyboardSpace>
  );
}

function Details({ item }: { item: StockItem }) {
  const { t, locale } = useLocale();
  const { preferences } = usePreferences();
  const colors = item.card.colors ?? [];
  return (
    <Panel title={t("About this card")}>
      <Facts
        rows={[
          item.card.type_line ? { label: t("Type"), value: item.card.type_line } : null,
          { label: t("Rarity"), value: t(titleCase(item.card.rarity)) },
          { label: t("Mana value"), value: String(item.card.cmc ?? 0) },
          { label: t("Colors"), value: colors.length
              ? colors.map((code) => t(COLOR_LABELS[code as StockColor] ?? code)).join(", ")
              : t("Colorless") },
          {
            label: t("Last updated by the shop"),
            value: formatDateTime(item.updated_at, { locale, timeFormat: preferences.timeFormat }),
          },
        ]}
      />
    </Panel>
  );
}

const createStyles = (colors: Colors) => {
  const ui = look(colors);
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    flex: { flex: 1, minWidth: 0 },
    content: {
      width: "100%",
      alignSelf: "center",
      paddingHorizontal: spacing.lg,
      gap: spacing.lg,
    },
    contentWide: { paddingTop: spacing.md, gap: spacing.sm },
    art: { alignItems: "center" },
    heading: { marginHorizontal: 4 },
    cardName: { ...ui.display, fontSize: 30, lineHeight: 35 },
    setLine: ui.note,
    offer: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
    price: ui.title,
    copy: ui.body,
    stock: { ...ui.label, color: colors.success, marginTop: 5 },
    soldOut: { color: colors.inkMuted },
    offerBody: ui.body,
    stepperRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
    stepHint: { ...ui.body, flex: 1 },
  });
};
