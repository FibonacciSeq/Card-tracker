import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useStock, useShop, useFacets, useDebouncedValue } from "../../../api/queries";
import { formatClock } from "../../../lib/format";
import { describeStatus, shopStatus, weekRows } from "../../../lib/openingHours";
import { useNow } from "../../../lib/useNow";
import { goBackOrHome } from "../../../lib/navigation";
import type { StockFilters, StockItem, StockSort } from "../../../api/types";
import { HeaderBack } from "../../../components/HeaderBack";
import { CartBar } from "../../../components/CartBar";
import { EmptyState } from "../../../components/EmptyState";
import { ErrorState, LoadingState } from "../../../components/LoadingState";
import { FilterSheet } from "../../../components/FilterSheet";
import { SearchField } from "../../../components/SearchField";
import { SortBar } from "../../../components/SortBar";
import { StockCard } from "../../../components/StockCard";
import { countActiveFilters } from "../../../lib/stockFilters";
import { useCart } from "../../../state/cart";
import { useFavorites } from "../../../state/favorites";
import { useLocale } from "../../../state/locale";
import { usePreferences } from "../../../state/preferences";
import { useWishlist, wishlistCardFromStock } from "../../../state/wishlist";
import { useTheme } from "../../../state/theme";
import { radii, spacing, type, type Colors } from "../../../theme";

export default function ShopScreen() {
  const { colors, styles } = useTheme(createStyles);
  const { slug, q } = useLocalSearchParams<{ slug: string; q?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t } = useLocale();
  const { preferences } = usePreferences();
  const [search, setSearch] = useState(typeof q === "string" ? q : "");
  const [sortOverride, setSortOverride] = useState<StockSort | null>(null);
  const [availableOnlyOverride, setAvailableOnlyOverride] = useState<boolean | null>(null);
  const [filters, setFilters] = useState<StockFilters>({});
  const [sheetOpen, setSheetOpen] = useState(false);
  const sort = sortOverride ?? preferences.shopSortDefault;
  const availableOnly = availableOnlyOverride ?? preferences.shopAvailableOnlyDefault;
  const debouncedSearch = useDebouncedValue(search);
  const activeFilterCount = countActiveFilters(filters);
  const hasSearchOrFilters = Boolean(search) || availableOnly || activeFilterCount > 0;

  const shopQuery = useShop(slug);
  const facetsQuery = useFacets(slug);
  const stockQuery = useStock(slug, debouncedSearch, sort, availableOnly, filters);
  const cart = useCart();
  const favorites = useFavorites();
  const wishlist = useWishlist();

  const shop = shopQuery.data;
  const isFavorite = Boolean(shop && favorites.isFavorite(slug));
  const items = stockQuery.data?.pages.flatMap((page) => page.items) ?? [];
  const cartLines = cart.linesFor(slug);
  const cartCount = cart.countFor(slug);
  const cartTotal = cart.totalFor(slug);

  const title = shop?.brand_name || shop?.name || t("Shop");

  return (
    <>
      <Stack.Screen
        options={{
          title,
          headerLeft: ({ tintColor }) => (
            <HeaderBack onPress={() => goBackOrHome(router)} tintColor={tintColor} />
          ),
          headerRight: () => (
            <View style={styles.headerActions}>
              {shop ? (
                <Pressable
                  accessibilityLabel={
                    isFavorite
                      ? t("Remove {name} from favorites", { name: title })
                      : t("Add {name} to favorites", { name: title })
                  }
                  accessibilityRole="button"
                  hitSlop={8}
                  onPress={() => favorites.toggleShop(shop)}
                  style={({ pressed }) => pressed && styles.headerPressed}
                >
                  <Ionicons
                    name={isFavorite ? "heart" : "heart-outline"}
                    size={22}
                    color={colors.primary}
                  />
                </Pressable>
              ) : null}
              <Pressable
                accessibilityLabel={t("Scan a shop or card code")}
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => router.push("/scan")}
                style={({ pressed }) => pressed && styles.headerPressed}
              >
                <Ionicons name="qr-code-outline" size={22} color={colors.primary} />
              </Pressable>
            </View>
          ),
        }}
      />
      <View style={styles.screen}>
        <FlatList
          data={items}
          keyExtractor={(item) => item.stock_id}
          contentContainerStyle={{ paddingBottom: spacing.xl }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          onEndReached={() => {
            if (stockQuery.hasNextPage && !stockQuery.isFetchingNextPage) {
              void stockQuery.fetchNextPage();
            }
          }}
          onEndReachedThreshold={0.35}
          refreshControl={
            <RefreshControl
              refreshing={stockQuery.isRefetching && !stockQuery.isFetchingNextPage}
              onRefresh={() => {
                void shopQuery.refetch();
                void stockQuery.refetch();
              }}
              tintColor={colors.primary}
            />
          }
          ListHeaderComponent={
            <View>
              {shop ? <ShopHero shop={shop} /> : shopQuery.isLoading ? <LoadingState label={t("Opening shop…")} /> : null}
              {shop?.allow_backorders ? (
                <View style={styles.specialOrderWrap}>
                  <Pressable
                    accessibilityHint={t("Opens the special-order request form for this shop")}
                    accessibilityLabel={t("Request a special order from {shopName}", { shopName: title })}
                    accessibilityRole="button"
                    onPress={() =>
                      router.push({
                        pathname: "/requests/new",
                        params: {
                          shopSlug: slug,
                          shopName: title,
                          ...(search.trim() ? { name: search.trim() } : {}),
                        },
                      })
                    }
                    style={({ pressed }) => [styles.specialOrder, pressed && styles.pressed]}
                  >
                    <View style={styles.specialOrderIcon}>
                      <Ionicons name="sparkles-outline" size={20} color={colors.accent} />
                    </View>
                    <View style={styles.specialOrderText}>
                      <Text style={styles.specialOrderTitle}>{t("Request a special order")}</Text>
                      <Text style={styles.specialOrderBody}>
                        {t("Ask {shopName} to source a card that is not on the shelf.", { shopName: title })}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={colors.inkMuted} />
                  </Pressable>
                </View>
              ) : null}
              {shopQuery.isError ? (
                <View style={styles.pad}>
                  <ErrorState
                    message={t("We could not load this shop.")}
                    onRetry={() => void shopQuery.refetch()}
                  />
                </View>
              ) : null}

              <View style={styles.controls}>
                <SearchField
                  value={search}
                  onChangeText={setSearch}
                  placeholder={t("Search cards by name, set, or number")}
                />
                <SortBar
                  value={sort}
                  onChange={setSortOverride}
                  availableOnly={availableOnly}
                  onToggleAvailable={() => setAvailableOnlyOverride(!availableOnly)}
                  activeFilterCount={activeFilterCount}
                  onPressFilters={() => setSheetOpen(true)}
                />
                <View style={styles.resultRow}>
                  <Text style={styles.resultLabel}>
                    {stockQuery.isLoading
                      ? t("Looking for cards…")
                      : stockQuery.hasNextPage
                        ? items.length === 1
                          ? t("{count}+ card", { count: items.length })
                          : t("{count}+ cards", { count: items.length })
                        : items.length === 1
                          ? t("{count} card", { count: items.length })
                          : t("{count} cards", { count: items.length })}
                  </Text>
                  {stockQuery.isFetching && !stockQuery.isLoading ? (
                    <ActivityIndicator size="small" color={colors.inkMuted} />
                  ) : null}
                </View>
              </View>
            </View>
          }
          renderItem={({ item }) => (
            <StockRow
              item={item}
              quantity={cartLines.find((line) => line.stockId === item.stock_id)?.quantity ?? 0}
              onOpen={() => router.push(`/shop/${encodeURIComponent(slug)}/card/${item.stock_id}`)}
              onAdd={() => cart.add(slug, item)}
              wishlisted={wishlist.isSaved(item.card.id)}
              onToggleWishlist={() => wishlist.toggleCard(wishlistCardFromStock(item))}
              onIncrease={() => {
                const line = cartLines.find((entry) => entry.stockId === item.stock_id);
                cart.setQuantity(slug, item.stock_id, (line?.quantity ?? 0) + 1);
              }}
              onDecrease={() => {
                const line = cartLines.find((entry) => entry.stockId === item.stock_id);
                cart.setQuantity(slug, item.stock_id, (line?.quantity ?? 0) - 1);
              }}
            />
          )}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          ListEmptyComponent={
            stockQuery.isLoading ? (
              <LoadingState label={t("Finding cards…")} />
            ) : stockQuery.isError ? (
              <ErrorState
                message={t(
                  stockQuery.error instanceof Error
                    ? stockQuery.error.message
                    : "We could not load this shop's stock.",
                )}
                onRetry={() => void stockQuery.refetch()}
              />
            ) : (
              <EmptyState
                icon="search-outline"
                title={t("No cards found")}
                body={
                  hasSearchOrFilters
                    ? t("Try another search, or clear the filters.")
                    : t("This shop has no cards listed right now.")
                }
                actionLabel={hasSearchOrFilters ? t("Clear filters") : undefined}
                onAction={() => {
                  setSearch("");
                  setFilters({});
                  setAvailableOnlyOverride(false);
                }}
              />
            )
          }
          ListFooterComponent={
            <View>
              {stockQuery.isFetchingNextPage ? (
                <ActivityIndicator color={colors.primary} style={styles.footerSpinner} />
              ) : null}
              {!stockQuery.hasNextPage && items.length > 0 ? (
                <Text style={styles.endLabel}>{t("That’s the whole shelf.")}</Text>
              ) : null}
            </View>
          }
        />

        {cartCount > 0 ? (
          <CartBar
            count={cartCount}
            total={cartTotal}
            bottomInset={insets.bottom}
            onPress={() => router.push(`/shop/${slug}/cart`)}
          />
        ) : null}
      </View>
      {sheetOpen ? (
        <FilterSheet
          facets={facetsQuery.data}
          filters={filters}
          currency={shop?.currency ?? ""}
          onApply={setFilters}
          onClose={() => setSheetOpen(false)}
        />
      ) : null}
    </>
  );
}

function ShopHero({ shop }: { shop: NonNullable<ReturnType<typeof useShop>["data"]> }) {
  const { colors, styles } = useTheme(createStyles);
  const { t } = useLocale();
  const contact = (shop.contact ?? {}) as { email?: string; phone?: string; address?: string };
  const name = shop.brand_name || shop.name;
  return (
    <View style={styles.hero}>
      <View style={styles.heroTop}>
        <View style={styles.shopLogo}>
          {shop.logo_url ? (
            <Image source={{ uri: shop.logo_url }} style={styles.shopLogoImage} contentFit="cover" />
          ) : (
            <Text style={styles.shopLogoLetter}>{name.slice(0, 1).toUpperCase()}</Text>
          )}
        </View>
        <View style={styles.heroText}>
          <Text style={styles.kicker}>{t("LOCAL CARD SHOP")}</Text>
          <Text style={styles.shopName}>{name}</Text>
          <Text style={styles.shopSlug}>@{shop.slug}</Text>
        </View>
      </View>
      <View style={styles.heroMeta}>
        <Meta icon="time-outline" text={t("{count}h holds", { count: shop.hold_hours })} />
        <Meta icon="pricetag-outline" text={shop.currency} />
        {contact.address ? <Meta icon="location-outline" text={contact.address} /> : null}
        {contact.email ? <Meta icon="mail-outline" text={contact.email} /> : null}
      </View>
      <ShopHours shop={shop} />
      {shop.payment_instructions ? (
        <View style={styles.payment}>
          <Ionicons name="card-outline" size={15} color={colors.primary} />
          <Text style={styles.paymentText}>{shop.payment_instructions}</Text>
        </View>
      ) : null}
    </View>
  );
}

/** Whether the shop is open now; the whole week opens below it. */
function ShopHours({ shop }: { shop: NonNullable<ReturnType<typeof useShop>["data"]> }) {
  const { colors, styles } = useTheme(createStyles);
  const { t, locale } = useLocale();
  const { preferences } = usePreferences();
  const now = useNow();
  const [showWeek, setShowWeek] = useState(false);
  const status = shopStatus(shop, now);
  if (!status) return null;
  const clock = (time: string) => formatClock(time, { locale, timeFormat: preferences.timeFormat });
  return (
    <View>
      <Pressable
        accessibilityHint={t("Shows the opening hours for the week")}
        accessibilityRole="button"
        accessibilityState={{ expanded: showWeek }}
        onPress={() => setShowWeek(!showWeek)}
        style={({ pressed }) => [styles.hoursToggle, pressed && styles.headerPressed]}
      >
        <Ionicons name="storefront-outline" size={16} color={colors.primary} />
        <Text style={styles.hoursStatus}>{describeStatus(status, clock, t)}</Text>
        <Ionicons name={showWeek ? "chevron-up" : "chevron-down"} size={16} color={colors.primary} />
      </Pressable>
      {showWeek
        ? weekRows(shop, now, clock, t).map((row) => (
            <View key={row.day} style={styles.hoursRow}>
              <Text style={[styles.hoursText, row.today && styles.hoursToday]}>{row.day}</Text>
              <Text style={[styles.hoursText, row.today && styles.hoursToday]}>{row.text}</Text>
            </View>
          ))
        : null}
    </View>
  );
}

function Meta({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  const { colors, styles } = useTheme(createStyles);
  return (
    <View style={styles.meta}>
      <Ionicons name={icon} size={13} color={colors.inkMuted} />
      <Text numberOfLines={1} style={styles.metaText}>
        {text}
      </Text>
    </View>
  );
}

function StockRow({
  item,
  quantity,
  onAdd,
  onOpen,
  onIncrease,
  onDecrease,
  wishlisted,
  onToggleWishlist,
}: {
  item: StockItem;
  quantity: number;
  onAdd: () => void;
  onOpen: () => void;
  onIncrease: () => void;
  onDecrease: () => void;
  wishlisted: boolean;
  onToggleWishlist: () => void;
}) {
  const { styles } = useTheme(createStyles);
  return (
    <View style={styles.row}>
      <StockCard
        item={item}
        quantity={quantity}
        onAdd={onAdd}
        onPress={onOpen}
        onIncrease={onIncrease}
        onDecrease={onDecrease}
        wishlisted={wishlisted}
        onToggleWishlist={onToggleWishlist}
      />
    </View>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    marginRight: spacing.lg,
  },
  headerPressed: { opacity: 0.6 },
  hero: {
    margin: spacing.lg,
    marginBottom: spacing.md,
    borderRadius: radii.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.lg,
    gap: spacing.md,
  },
  heroTop: { flexDirection: "row", gap: spacing.md, alignItems: "center" },
  shopLogo: {
    width: 64,
    height: 64,
    borderRadius: 18,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  shopLogoImage: { width: "100%", height: "100%" },
  shopLogoLetter: { color: colors.primary, fontSize: 28, fontWeight: "900" },
  heroText: { flex: 1, gap: 2 },
  kicker: {
    color: colors.accent,
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 1.2,
  },
  shopName: {
    color: colors.ink,
    fontSize: type.title,
    fontWeight: "900",
    letterSpacing: -0.4,
  },
  shopSlug: { color: colors.primary, fontSize: type.small, fontWeight: "700" },
  heroMeta: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  meta: { flexDirection: "row", alignItems: "center", gap: 4, maxWidth: "100%" },
  metaText: { color: colors.inkMuted, fontSize: type.tiny },
  hoursToggle: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: spacing.sm, minHeight: 44 },
  hoursStatus: { color: colors.ink, fontSize: type.body, fontWeight: "600" },
  hoursRow: { flexDirection: "row", justifyContent: "space-between", maxWidth: 320, paddingVertical: 3 },
  hoursText: { color: colors.inkMuted, fontSize: type.body },
  hoursToday: { color: colors.ink, fontWeight: "600" },
  payment: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    backgroundColor: colors.primarySoft,
    borderRadius: radii.md,
    padding: spacing.md,
  },
  paymentText: { flex: 1, color: colors.primary, fontSize: type.small, lineHeight: 18 },
  pad: { paddingHorizontal: spacing.lg },
  specialOrderWrap: { paddingHorizontal: spacing.lg, marginBottom: spacing.md },
  specialOrder: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.accentSoft,
    borderRadius: radii.lg,
    padding: spacing.lg,
  },
  specialOrderIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  specialOrderText: { flex: 1, gap: 2 },
  specialOrderTitle: { color: colors.accent, fontSize: type.body, fontWeight: "900" },
  specialOrderBody: { color: colors.ink, fontSize: type.small, lineHeight: 18 },
  pressed: { opacity: 0.85 },
  controls: { paddingHorizontal: spacing.lg, gap: spacing.sm },
  resultRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  resultLabel: { color: colors.inkMuted, fontSize: type.small, fontWeight: "700" },
  row: { paddingHorizontal: spacing.lg },
  separator: { height: spacing.md },
  footerSpinner: { paddingVertical: spacing.xl },
  endLabel: {
    color: colors.inkMuted,
    fontSize: type.small,
    textAlign: "center",
    paddingVertical: spacing.xl,
  },
});
