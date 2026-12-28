import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useStock, useShop, useFacets, useDebouncedValue } from "../../../api/queries";
import { formatClock } from "../../../lib/format";
import { describeStatus, shopStatus, weekRows } from "../../../lib/openingHours";
import { useNow } from "../../../lib/useNow";
import { goBackOrHome } from "../../../lib/navigation";
import type { StockFilters, StockSort } from "../../../api/types";
import { HeartButton } from "../../../components/HeartButton";
import { TextButton } from "../../../components/TextButton";
import { HeaderBack } from "../../../components/HeaderBack";
import { CartBar } from "../../../components/CartBar";
import { EmptyState } from "../../../components/EmptyState";
import { ErrorState, LoadingState } from "../../../components/LoadingState";
import { FilterPanel, FilterSheet } from "../../../components/FilterSheet";
import { MenuSearch } from "../../../components/MenuSearch";
import { SearchField } from "../../../components/SearchField";
import { SortBar } from "../../../components/SortBar";
import { StockCard, StockTile } from "../../../components/StockCard";
import { countActiveFilters } from "../../../lib/stockFilters";
import { useCart } from "../../../state/cart";
import { useFavorites } from "../../../state/favorites";
import { useLocale } from "../../../state/locale";
import { usePreferences } from "../../../state/preferences";
import { useWishlist, wishlistCardFromStock } from "../../../state/wishlist";
import { useTheme } from "../../../state/theme";
import { useBarInset, usePageWidth, useWide } from "../../../state/wide";
import { look, menuHeight, radii, spacing, touch, type Colors } from "../../../theme";

export default function ShopScreen() {
  const { colors, styles } = useTheme(createStyles);
  const { slug, q } = useLocalSearchParams<{ slug: string; q?: string }>();
  const router = useRouter();
  const barInset = useBarInset();
  const insets = useSafeAreaInsets();
  const wide = useWide();
  const pageWidth = usePageWidth();
  const window = useWindowDimensions();
  const { t } = useLocale();
  const { preferences } = usePreferences();
  const [search, setSearch] = useState(typeof q === "string" ? q : "");
  const [sortOverride, setSortOverride] = useState<StockSort | null>(null);
  const [availableOnlyOverride, setAvailableOnlyOverride] = useState<boolean | null>(null);
  const [filters, setFilters] = useState<StockFilters>({});
  const [sheetOpen, setSheetOpen] = useState(false);
  /** Counts how often the page itself cleared the filters, to empty the panel too. */
  const [clears, setClears] = useState(0);
  const sort = sortOverride ?? preferences.shopSortDefault;
  const availableOnly = availableOnlyOverride ?? preferences.shopAvailableOnlyDefault;
  const debouncedSearch = useDebouncedValue(search);
  const activeFilterCount = countActiveFilters(filters);
  const hasSearchOrFilters = Boolean(search) || availableOnly || activeFilterCount > 0;

  const shopQuery = useShop(slug);
  const facetsQuery = useFacets(slug);
  // The panel applies while someone types a price, so it waits for a pause.
  const settledFilters = useDebouncedValue(filters);
  const stockQuery = useStock(slug, debouncedSearch, sort, availableOnly, wide ? settledFilters : filters);
  const cart = useCart();
  const favorites = useFavorites();
  const wishlist = useWishlist();

  const shop = shopQuery.data;
  const isFavorite = Boolean(shop && favorites.isFavorite(slug));
  const items = stockQuery.data?.pages.flatMap((page) => page.items) ?? [];
  const cartLines = cart.linesFor(slug);
  const cartCount = cart.countFor(slug);
  const cartTotal = cart.totalFor(slug);

  // Beside the shop's column, tiles of at least 200 share the rest of the page.
  const gridWidth = Math.min(window.width, pageWidth) - 2 * spacing.lg - SIDE_WIDTH - SIDE_GAP;
  const columns = wide ? Math.max(1, Math.floor((gridWidth + TILE_GAP) / (200 + TILE_GAP))) : 1;
  const tileWidth = (gridWidth - (columns - 1) * TILE_GAP) / columns;
  const viewHeight = window.height - menuHeight;

  const title = shop?.brand_name || shop?.name || t("Shop");

  const heartLabel = isFavorite ? t("Remove {name} from favorites", { name: title }) : t("Add {name} to favorites", { name: title });

  const about = (
    <>
    {shop ? (
        <ShopHero
          shop={shop}
          heart={
            wide ? (
              <HeartButton saved={isFavorite} label={heartLabel} onPress={() => favorites.toggleShop(shop)} />
            ) : null
          }
        />
      ) : shopQuery.isLoading ? <LoadingState label={t("Opening shop…")} /> : null}
    {shopQuery.isError ? (
      <ErrorState
        message={t("We could not load this shop.")}
        onRetry={() => void shopQuery.refetch()}
      />
    ) : null}
    </>
  );
  const specialOrder = shop?.allow_backorders ? (
      <TextButton
        accessibilityHint={t("Opens the special-order request form for this shop")}
        accessibilityLabel={t("Request a special order from {shopName}", { shopName: title })}
        align="start"
        icon="sparkles-outline"
        label={t("Not here? Request a special order")}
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
      />
    ) : null;

  return (
    <>
      <Stack.Screen
        options={{
          title,
          // In a wide window the menu is above, and the page has the heart itself.
          headerShown: !wide,
          // The page shows the name itself, much larger.
          headerTitle: "",
          headerLeft: ({ tintColor }) => (
            <HeaderBack onPress={() => goBackOrHome(router)} tintColor={tintColor} />
          ),
          headerRight: () => (
            <View style={[styles.headerActions, { marginRight: barInset + spacing.sm }]}>
              {shop ? (
                <HeartButton
                  saved={isFavorite}
                  label={heartLabel}
                  onPress={() => favorites.toggleShop(shop)}
                />
              ) : null}
              <Pressable
                accessibilityLabel={t("Scan a shop or card code")}
                accessibilityRole="button"
                onPress={() => router.push("/scan")}
                style={({ pressed }) => [styles.headerButton, pressed && styles.pressed]}
              >
                <Ionicons name="qr-code-outline" size={22} color={colors.primary} />
              </Pressable>
            </View>
          ),
        }}
      />
      <View style={styles.screen}>
        <FlatList
          // A list cannot change its number of columns, only start over.
          key={columns}
          data={items}
          numColumns={columns}
          columnWrapperStyle={columns > 1 ? styles.tileRow : undefined}
          keyExtractor={(item) => item.stock_id}
          contentContainerStyle={[
            styles.content,
            { maxWidth: pageWidth },
            wide && [styles.contentWide, { minHeight: viewHeight }],
          ]}
          ListHeaderComponentStyle={wide ? styles.headerWide : undefined}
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
            <View style={[styles.top, wide && styles.headerWide]}>
              {wide ? (
                <View style={styles.sideTrack}>
                  <View
                    style={[styles.side, STICKY, { maxHeight: viewHeight - (cartCount > 0 ? CART_BAR_HEIGHT : 0) }]}
                  >
                    {about}
                    {specialOrder}
                    <FilterPanel
                      key={clears}
                      facets={facetsQuery.data}
                      filters={filters}
                      currency={shop?.currency ?? ""}
                      onApply={setFilters}
                    />
                  </View>
                </View>
              ) : (
                about
              )}

              <View style={styles.controls}>
                <MenuSearch>
                  <SearchField
                    value={search}
                    onChangeText={setSearch}
                    placeholder={t("Search this shop")}
                  />
                </MenuSearch>
                {wide ? null : specialOrder}
                <SortBar
                  value={sort}
                  onChange={setSortOverride}
                  availableOnly={availableOnly}
                  onToggleAvailable={() => setAvailableOnlyOverride(!availableOnly)}
                  activeFilterCount={activeFilterCount}
                  onPressFilters={wide ? undefined : () => setSheetOpen(true)}
                />
                <View style={styles.resultRow}>
                  <Text style={styles.resultLabel}>
                    {stockQuery.isLoading
                      ? t("Looking for cards…")
                      : search.trim() && !stockQuery.hasNextPage
                        ? t("{count} {count|card|cards} found", { count: items.length })
                        : t("Cards in this shop")}
                  </Text>
                  {stockQuery.isFetching && !stockQuery.isLoading ? (
                    <ActivityIndicator size="small" color={colors.inkMuted} />
                  ) : null}
                </View>
              </View>
            </View>
          }
          renderItem={({ item }) => {
            const card = {
              item,
              quantity: cartLines.find((line) => line.stockId === item.stock_id)?.quantity ?? 0,
              onPress: () => router.push(`/shop/${encodeURIComponent(slug)}/card/${item.stock_id}`),
              onAdd: () => cart.add(slug, item),
              onChangeQuantity: (quantity: number) => cart.setQuantity(slug, item.stock_id, quantity),
              wishlisted: wishlist.isSaved(item.card.id),
              onToggleWishlist: () => wishlist.toggleCard(wishlistCardFromStock(item)),
            };
            return wide ? <StockTile {...card} width={tileWidth} /> : <StockCard {...card} />;
          }}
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
                  setClears(clears + 1);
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
      {sheetOpen && !wide ? (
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

function ShopHero({
  shop,
  heart,
}: {
  shop: NonNullable<ReturnType<typeof useShop>["data"]>;
  heart: ReactNode;
}) {
  const { styles } = useTheme(createStyles);
  const contact = (shop.contact ?? {}) as { email?: string; phone?: string; address?: string };
  const name = shop.brand_name || shop.name;
  return (
    <View style={styles.hero}>
      <View style={styles.nameRow}>
        <Text accessibilityRole="header" style={styles.shopName}>
          {name}
        </Text>
        {shop.logo_url ? <Image source={{ uri: shop.logo_url }} style={styles.logo} contentFit="cover" /> : null}
        {heart}
      </View>
      <ShopHours shop={shop} />
      {contact.address ? <Contact icon="location-outline" text={contact.address} /> : null}
      {contact.phone ? <Contact icon="call-outline" text={contact.phone} /> : null}
      {contact.email ? <Contact icon="mail-outline" text={contact.email} /> : null}
      {shop.payment_instructions ? <Contact icon="card-outline" text={shop.payment_instructions} /> : null}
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
        style={({ pressed }) => [styles.hoursToggle, pressed && styles.pressed]}
      >
        <Ionicons name="time-outline" size={18} color={colors.primary} />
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

function Contact({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  const { colors, styles } = useTheme(createStyles);
  return (
    <View style={styles.contact}>
      <Ionicons name={icon} size={18} color={colors.inkMuted} style={styles.contactIcon} />
      <Text selectable style={styles.contactText}>
        {text}
      </Text>
    </View>
  );
}

const SIDE_WIDTH = 270;
const SIDE_GAP = 24;
const TILE_GAP = 12;
const CART_BAR_HEIGHT = 76;

/** Browser only: the shop's column stays in view, and scrolls by itself if it is taller. */
const STICKY = { position: "sticky", top: 0, overflowY: "auto", scrollbarWidth: "thin" } as unknown as ViewStyle;

const createStyles = (colors: Colors) => {
  const ui = look(colors);
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    headerActions: { flexDirection: "row", alignItems: "center" },
    headerButton: { width: touch, height: touch, alignItems: "center", justifyContent: "center" },
    pressed: ui.pressed,
    content: {
      width: "100%",
      alignSelf: "center",
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.xl,
    },
    contentWide: { paddingTop: spacing.lg, paddingLeft: spacing.lg + SIDE_WIDTH + SIDE_GAP },
    // Lets the shop's column measure itself against the whole list, not this header.
    headerWide: { position: "static" },
    sideTrack: { position: "absolute", top: 0, bottom: 0, left: 0, width: spacing.lg + SIDE_WIDTH + SIDE_GAP / 2 },
    side: { gap: spacing.md, paddingLeft: spacing.lg, paddingRight: SIDE_GAP / 2, paddingVertical: spacing.lg },
    tileRow: { gap: TILE_GAP, alignItems: "stretch" },
    top: { gap: spacing.lg, paddingBottom: spacing.sm },
    hero: { marginHorizontal: 4, gap: 2 },
    nameRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
    shopName: { ...ui.display, flex: 1 },
    logo: { width: 56, height: 56, borderRadius: radii.md },
    contact: { flexDirection: "row", gap: spacing.sm, paddingVertical: 3 },
    contactIcon: { marginTop: 2 },
    contactText: { ...ui.body, flex: 1 },
    hoursToggle: {
      ...ui.plainButton,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "flex-start",
      alignSelf: "flex-start",
      gap: spacing.sm,
    },
    hoursStatus: ui.label,
    hoursRow: { flexDirection: "row", justifyContent: "space-between", maxWidth: 320, paddingVertical: 3, paddingLeft: 26 },
    hoursText: ui.note,
    hoursToday: { color: colors.ink, fontWeight: "600" },
    controls: { gap: spacing.sm },
    resultRow: {
      minHeight: 20,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginHorizontal: 4,
    },
    resultLabel: ui.small,
    separator: { height: 10 },
    footerSpinner: { paddingVertical: spacing.xl },
    endLabel: { ...ui.small, textAlign: "center", paddingVertical: spacing.xl },
  });
};
