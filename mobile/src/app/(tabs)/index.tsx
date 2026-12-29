import { Ionicons } from "@expo/vector-icons";
import { useQueryClient } from "@tanstack/react-query";
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { useCallback, useRef, useState, type ComponentRef } from "react";
import {
  RefreshControl,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  accountKeys,
  useDebouncedValue,
  useMyCardRequests,
  useGuestHoldUpdates,
  useMyReservations,
  useShopCardMatches,
  useShops,
} from "../../api/queries";
import type { ShopSearch } from "../../api/types";
import { AndroidAppRow } from "../../components/AndroidAppRow";
import { Columns } from "../../components/Columns";
import { EmptyState } from "../../components/EmptyState";
import { HoldCard } from "../../components/HoldCard";
import {
  EmptyShopTile,
  HeldShopTile,
  ShopTile,
  WantedShopTile,
  type ShopTileSize,
} from "../../components/HomeShopTiles";
import { LinkRow } from "../../components/LinkRow";
import { ErrorState, LoadingState } from "../../components/LoadingState";
import { MenuSearch } from "../../components/MenuSearch";
import { Notice } from "../../components/Notice";
import { PrimaryButton } from "../../components/PrimaryButton";
import { RequestCard } from "../../components/RequestCard";
import { SearchField } from "../../components/SearchField";
import { ShopCard } from "../../components/ShopCard";
import { TextButton } from "../../components/TextButton";
import { WishlistPanel } from "../../components/WishlistPanel";
import { mergeCardRequests, mergeReservations } from "../../lib/accountMerge";
import { API_BASE_URL, shopPath } from "../../lib/config";
import { arrangeHome, shopName, wishlistPlaces } from "../../lib/homeShops";
import { isDoneForToday, shopStatus } from "../../lib/openingHours";
import { useNow } from "../../lib/useNow";
import { useFavorites } from "../../state/favorites";
import { useLocale } from "../../state/locale";
import { useAuth } from "../../state/auth";
import { useReservations } from "../../state/reservations";
import { useShopHours } from "../../state/shopHours";
import { useSpecialOrders } from "../../state/specialOrders";
import { useTheme } from "../../state/theme";
import { usePageWidth, useWide } from "../../state/wide";
import { useWishlist } from "../../state/wishlist";
import { radii, spacing, type, type Colors } from "../../theme";

/** Rows shown before "Show all". */
const PREVIEW = 3;
const WISHLIST_PREVIEW = 4;

function shopAddress(shop: ShopSearch): string | undefined {
  const address = (shop.contact as { address?: unknown } | undefined)?.address;
  return typeof address === "string" && address ? address : undefined;
}

export default function HomeScreen() {
  const { colors, styles } = useTheme(createStyles);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { t } = useLocale();
  const wide = useWide();
  const maxWidth = usePageWidth();
  const now = useNow();
  const hoursOf = useShopHours();
  const { q } = useLocalSearchParams<{ q?: string }>();
  const routeSearch = typeof q === "string" ? q : "";
  const [searchEdit, setSearchEdit] = useState<{ value: string; routeSearch: string } | null>(
    null,
  );
  const [showPast, setShowPast] = useState(false);
  const searchInput = useRef<ComponentRef<typeof TextInput>>(null);
  const search = searchEdit?.routeSearch === routeSearch ? searchEdit.value : routeSearch;
  const typed = useRef<string | null>(null);
  const setSearch = (value: string) => {
    typed.current = value;
    setSearchEdit({ value, routeSearch });
  };
  const navigation = useNavigation();
  // The address takes over what was typed, so that a search started on another
  // page always shows here, even when it is the same as the one before.
  useFocusEffect(
    useCallback(
      () => () => {
        if (typed.current === null) return;
        navigation.setParams({ q: typed.current || undefined } as never);
        typed.current = null;
        setSearchEdit(null);
      },
      [navigation],
    ),
  );
  const debouncedSearch = useDebouncedValue(search);
  const searching = Boolean(debouncedSearch.trim());
  const shops = useShops(debouncedSearch);
  const { hydrated: authHydrated, isAuthenticated, token } = useAuth();
  const { getToken, hydrated, reservations, update } = useReservations();
  const { hydrated: requestsHydrated, requests } = useSpecialOrders();
  const favorites = useFavorites();
  const wishlist = useWishlist();
  const matches = useShopCardMatches(wishlist.items.map((card) => card.cardId));
  const accountReservations = useMyReservations(token);
  const accountRequests = useMyCardRequests(token);

  // Never render cached account rows while the session is absent. The query
  // cache can hold the last signed-in account across a restart; the guest
  // stores are the only rows that belong to a signed-out device.
  const accountReservationRows = isAuthenticated
    ? (accountReservations.data?.items ?? [])
    : [];
  const accountRequestRows = isAuthenticated ? (accountRequests.data?.items ?? []) : [];
  // Device-local guest rows are claimed by the backend on login and then
  // returned by the account endpoints. Showing them again under a different
  // signed-in identity would leak the previous account's data.
  const guestReservations = isAuthenticated ? [] : reservations;
  useGuestHoldUpdates(authHydrated ? guestReservations : [], getToken, update);
  const guestRequests = isAuthenticated ? [] : requests;
  const allRequests = mergeCardRequests(accountRequestRows, guestRequests);

  const home = arrangeHome({
    shops: searching ? [] : (shops.data ?? []),
    reservations: mergeReservations(accountReservationRows, guestReservations),
    wishlist: wishlist.items,
    matches: matches.data ?? [],
    isFavorite: favorites.isFavorite,
    isDoneForToday: (shop) => isDoneForToday(shopStatus(shop, now)),
    now,
  });
  const accountReady = authHydrated && hydrated && requestsHydrated && !accountReservations.isLoading;
  // Shops change size by what they have for the customer, so they wait for all
  // of it instead of jumping around. Anything that fails is simply left out.
  const shopsReady =
    accountReady && wishlist.hydrated && favorites.hydrated && !shops.isLoading && !matches.isLoading;
  // A failed request is not proof that the customer is new.
  const firstVisit = home.firstVisit && !accountReservations.isError;
  const holdsMissing = isAuthenticated && accountReservations.isError && !accountReservations.data;
  const requestsMissing = isAuthenticated && accountRequests.isError && !accountRequests.data;
  const hasYours = home.held.length + home.wanted.length + home.close.length > 0;
  // Rows as wide as the page would be mostly empty in a wide window.
  const othersSize = hasYours && !firstVisit && !wide ? "row" : "half";
  const nothingWantedInStock = wishlist.items.length > 0 && matches.isSuccess && home.wanted.length === 0;

  async function refresh() {
    await Promise.all([
      shops.refetch(),
      queryClient.invalidateQueries({ queryKey: accountKeys.all }),
    ]);
  }

  const openHold = (id: string) => router.push(`/reservation/${id}`);
  const openCard = (slug: string, stockId: string) =>
    router.push({ pathname: "/shop/[slug]/card/[stockId]", params: { slug, stockId } });
  const openShop = (slug: string) => router.push(shopPath(slug) as never);
  const tile = (shop: ShopSearch, size: ShopTileSize, detail?: string) => (
    <ShopTile
      key={shop.slug}
      name={shopName(shop)}
      detail={detail}
      hours={hoursOf(shop)}
      size={size}
      favorite={favorites.isFavorite(shop.slug)}
      onPress={() => openShop(shop.slug)}
      onToggleFavorite={size === "medium" ? undefined : () => favorites.toggleShop(shop)}
    />
  );

  return (
    <View style={styles.screen}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          { maxWidth, paddingTop: insets.top + 20, paddingBottom: insets.bottom + spacing.xxl },
        ]}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={shops.isRefetching || accountReservations.isRefetching || accountRequests.isRefetching}
            onRefresh={() => void refresh()}
            tintColor={colors.primary}
          />
        }
      >
        {/* Stays during a search, so the field does not move while typing. */}
        <AndroidAppRow />

        <View style={wide && styles.inMenu}>
          <View style={styles.searchRow}>
            <View style={styles.flex}>
              <MenuSearch>
                <SearchField
                  inputRef={searchInput}
                  value={search}
                  onChangeText={setSearch}
                  placeholder={t("Find a card")}
                />
              </MenuSearch>
            </View>
            <Pressable
              accessibilityHint={t("Opens the camera to scan a QR code at a shop")}
              accessibilityLabel={t("Scan a shop code")}
              accessibilityRole="button"
              onPress={() => router.push("/scan")}
              style={({ pressed }) => [styles.scanButton, pressed && styles.pressed]}
            >
              <Ionicons name="qr-code-outline" size={21} color={colors.ink} />
            </Pressable>
          </View>
          <Pressable
            accessibilityHint={t("Paste or import a list of cards to check shop availability")}
            accessibilityRole="button"
            onPress={() => router.push("/want-list" as never)}
            style={({ pressed }) => [styles.listButton, pressed && styles.pressed]}
          >
            <Ionicons name="list-outline" size={18} color={colors.primary} />
            <Text style={styles.linkLabel}>{t("Search by list")}</Text>
          </Pressable>
        </View>

        <Columns
          gap={spacing.xl}
          leftShare={2}
          left={
            searching ? (
              <SearchResults
                search={debouncedSearch}
                shops={shops}
                hint={
                  wishlist.hydrated && wishlist.items.length === 0
                    ? t("Open a shop and tap the heart on the card to add it to your wishlist.")
                    : undefined
                }
                onClear={() => setSearch("")}
              />
            ) : (
              <>
                {accountReady && (holdsMissing || requestsMissing) ? (
                  <View style={styles.missing}>
                    <Notice tone="danger">
                      {holdsMissing
                        ? t("We could not load your holds. Check your connection and try again.")
                        : t("We could not load your special orders. Check your connection and try again.")}
                    </Notice>
                    <TextButton
                      align="start"
                      icon="refresh"
                      label={t("Try again")}
                      onPress={() => void queryClient.invalidateQueries({ queryKey: accountKeys.all })}
                    />
                  </View>
                ) : null}

                {accountReady && !firstVisit && home.held.length > 0 ? (
                  <View style={styles.tiles}>
                    <Text accessibilityRole="header" style={styles.heading}>{t("Your shops")}</Text>
                    {home.held.map((held) => (
                      <HeldShopTile
                        key={held.key}
                        held={held}
                        hours={hoursOf(shops.data?.find((shop) => shop.slug === held.slug))}
                        savedLines={guestReservations.find((row) => row.id === held.holds[0].id)?.lines}
                        onOpenHold={openHold}
                        onBrowse={held.slug ? () => openShop(held.slug) : undefined}
                      />
                    ))}
                  </View>
                ) : null}

                {shopsReady && firstVisit ? (
                  <View style={styles.welcome}>
                    <Text accessibilityRole="header" style={styles.welcomeTitle}>
                      {t("Looking for certain cards?")}
                    </Text>
                    <Text style={styles.welcomeBody}>
                      {t("Add them to your wishlist. Shops that have them will move to the top.")}
                    </Text>
                    <PrimaryButton
                      label={t("Start a wishlist")}
                      onPress={() => searchInput.current?.focus()}
                      style={styles.welcomeButton}
                    />
                  </View>
                ) : null}

                {!shopsReady ? <LoadingState label={t("Finding shops…")} /> : null}

                {shopsReady && shops.isError && !shops.data ? (
                  <ErrorState
                    message={
                      t("We could not load the shops. Check your connection and try again.")
                    }
                    onRetry={() => void shops.refetch()}
                  />
                ) : null}

                {shopsReady && shops.data?.length === 0 && home.held.length === 0 ? (
                  <EmptyState
                    icon="storefront-outline"
                    title={t("No shops yet")}
                    body={t("There are no shops to show right now. Please check back later.")}
                    actionLabel={t("Try again")}
                    onAction={() => void shops.refetch()}
                  />
                ) : null}

                {shopsReady && home.wanted.length + home.close.length > 0 && !firstVisit ? (
                  <View style={[styles.tiles, home.held.length > 0 && styles.tilesJoined]}>
                    {home.held.length === 0 ? (
                      <Text accessibilityRole="header" style={styles.heading}>{t("Your shops")}</Text>
                    ) : null}
                    {home.wanted.map(({ shop, cards }) => (
                      <WantedShopTile
                        key={shop.slug}
                        name={shopName(shop)}
                        hours={hoursOf(shop)}
                        cards={cards}
                        onOpenCard={(stockId) => openCard(shop.slug, stockId)}
                        onBrowse={() => openShop(shop.slug)}
                      />
                    ))}
                    <View style={styles.grid}>
                      {home.close.map(({ shop, reason }) =>
                        tile(
                          shop,
                          "medium",
                          reason === "favorite" ? t("In your favorites") : t("You've reserved here"),
                        ),
                      )}
                    </View>
                  </View>
                ) : null}

                {shopsReady && (home.others.length > 0 || (firstVisit && home.close.length > 0)) ? (
                  <View style={styles.tiles}>
                    <View>
                      <Text accessibilityRole="header" style={styles.heading}>
                        {hasYours && !firstVisit ? t("More shops") : t("All shops")}
                      </Text>
                      {nothingWantedInStock ? (
                        <Text style={styles.headingNote}>
                          {t("None of your wishlist cards are in stock right now.")}
                        </Text>
                      ) : favorites.favorites.length === 0 ? (
                        <Text style={styles.headingNote}>{t("Tap the heart to keep a shop close.")}</Text>
                      ) : null}
                    </View>
                    <View style={styles.grid}>
                      {firstVisit
                        ? home.close.map(({ shop }) => tile(shop, "wide", t("In your favorites")))
                        : null}
                      {home.others.map((shop) => tile(shop, othersSize, shopAddress(shop)))}
                      {othersSize === "half" && home.others.length % 2 === 1 ? <EmptyShopTile /> : null}
                    </View>
                  </View>
                ) : null}

              </>
            )
          }
          right={
            searching && !wide ? null : (
              <>
                {wide && wishlist.items.length > 0 ? (
                  <View style={styles.tiles}>
                    <Text accessibilityRole="header" style={styles.heading}>{t("Your wishlist")}</Text>
                    <WishlistPanel
                      rows={wishlistPlaces(wishlist.items, shops.data ?? [], matches.data ?? []).slice(0, WISHLIST_PREVIEW)}
                      onOpenCard={openCard}
                      onFindCard={setSearch}
                    />
                    {wishlist.items.length > WISHLIST_PREVIEW ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => router.navigate("/wishlist")}
                        style={({ pressed }) => [styles.link, pressed && styles.pressed]}
                      >
                        <Text style={styles.linkLabel}>
                          {t("See all {count} wishlist cards", { count: wishlist.items.length })}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}

                {accountReady && allRequests.length > 0 ? (
                  <View style={styles.tiles}>
                    <Text accessibilityRole="header" style={styles.heading}>{t("Your special orders")}</Text>
                    {allRequests.slice(0, PREVIEW).map((request) => (
                      <RequestCard
                        key={request.id}
                        request={request}
                        onPress={() => router.push(`/requests/${request.id}`)}
                      />
                    ))}
                    {allRequests.length > PREVIEW ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => router.push("/requests")}
                        style={({ pressed }) => [styles.link, pressed && styles.pressed]}
                      >
                        <Text style={styles.linkLabel}>
                          {t("See all {count} requests", { count: allRequests.length })}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}

                {wide ? (
                  <LinkRow
                    icon="list-outline"
                    title={t("Search by list")}
                    body={t("Paste your cards and see which shops have them.")}
                    onPress={() => router.push("/want-list" as never)}
                  />
                ) : null}

                {accountReady && home.pastHolds.length > 0 ? (
                  <View style={styles.tiles}>
                    <Text accessibilityRole="header" style={styles.heading}>{t("Past holds")}</Text>
                    {(showPast ? home.pastHolds : home.pastHolds.slice(0, PREVIEW)).map((reservation) => (
                      <HoldCard
                        key={reservation.id}
                        reservation={reservation}
                        onPress={() => openHold(reservation.id)}
                      />
                    ))}
                    {home.pastHolds.length > PREVIEW ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityState={{ expanded: showPast }}
                        onPress={() => setShowPast(!showPast)}
                        style={({ pressed }) => [styles.link, pressed && styles.pressed]}
                      >
                        <Text style={styles.linkLabel}>
                          {showPast
                            ? t("Show fewer")
                            : t("Show all {count} past holds", { count: home.pastHolds.length })}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}

                {shopsReady && firstVisit ? (
                  <View style={styles.howItWorks}>
                    <Text accessibilityRole="header" style={styles.howTitle}>{t("How holds work")}</Text>
                    <View style={styles.steps}>
                      <Step icon="search-outline" label={t("Find your card")} />
                      <Step icon="bag-handle-outline" label={t("Request a hold")} />
                      <Step icon="storefront-outline" label={t("Pick up in store")} />
                    </View>
                  </View>
                ) : null}
              </>
            )
          }
        />

        {__DEV__ ? <Text style={styles.devHint}>{t("API:")} {API_BASE_URL}</Text> : null}
      </ScrollView>
    </View>
  );
}

function SearchResults({
  search,
  shops,
  hint,
  onClear,
}: {
  search: string;
  shops: ReturnType<typeof useShops>;
  hint?: string;
  onClear: () => void;
}) {
  const { styles } = useTheme(createStyles);
  const { t } = useLocale();
  const router = useRouter();
  const favorites = useFavorites();
  const results = shops.data ?? [];
  return (
    <View style={styles.tiles}>
      <View>
        <Text accessibilityRole="header" style={styles.heading}>{t("Shops with this card")}</Text>
        {shops.isSuccess && results.length > 0 ? (
          <Text style={styles.headingNote}>
            {t("{count} {count|shop carries|shops carry} this card.", { count: results.length })}
            {hint ? ` ${hint}` : ""}
          </Text>
        ) : null}
      </View>
      {shops.isLoading ? <LoadingState label={t("Finding shops…")} /> : null}
      {shops.isError ? (
        <ErrorState
          message={
            t("We could not load the shops. Check your connection and try again.")
          }
          onRetry={() => void shops.refetch()}
        />
      ) : null}
      {shops.isSuccess && results.length === 0 ? (
        <EmptyState
          icon="storefront-outline"
          title={t("No shop carries this card")}
          body={t("Try another card name, set, or collector number. Sold-out shops stay in the results.")}
          actionLabel={t("Clear search")}
          onAction={onClear}
        />
      ) : null}
      {results.map((shop) => (
        <ShopCard
          key={shop.slug}
          shop={shop}
          favorite={favorites.isFavorite(shop.slug)}
          onToggleFavorite={() => favorites.toggleShop(shop)}
          onPress={() =>
            router.push({ pathname: "/shop/[slug]", params: { slug: shop.slug, q: search } })
          }
        />
      ))}
    </View>
  );
}

function Step({ icon, label }: { icon: keyof typeof Ionicons.glyphMap; label: string }) {
  const { colors, styles } = useTheme(createStyles);
  return (
    <View style={styles.step}>
      <View style={styles.stepIcon}>
        <Ionicons name={icon} size={18} color={colors.primary} />
      </View>
      <Text style={styles.stepLabel}>{label}</Text>
    </View>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.82 },
  content: {
    width: "100%",
    alignSelf: "center",
    paddingHorizontal: spacing.lg,
    gap: spacing.xl,
  },
  /** The field shows in the top menu, which has the scan button too. */
  inMenu: { display: "none" },
  searchRow: { flexDirection: "row", gap: 10 },
  scanButton: {
    width: 52,
    height: 52,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  listButton: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 44,
    marginTop: spacing.xs,
    marginBottom: -spacing.md,
    paddingHorizontal: spacing.sm,
  },
  link: { alignSelf: "flex-start", justifyContent: "center", minHeight: 44, paddingHorizontal: spacing.xs },
  linkLabel: { color: colors.primary, fontSize: type.body, fontWeight: "600" },

  missing: { gap: spacing.xs },

  tiles: { gap: 10 },
  /** Continues the group above instead of starting a new one. */
  tilesJoined: { marginTop: 10 - spacing.xl },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  heading: { color: colors.ink, fontSize: 20, lineHeight: 26, fontWeight: "600", marginHorizontal: 4 },
  headingNote: { color: colors.inkMuted, fontSize: type.body, lineHeight: 21, marginHorizontal: 4 },

  welcome: { borderRadius: 24, padding: 20, backgroundColor: colors.primarySoft },
  welcomeTitle: { color: colors.ink, fontSize: 25, lineHeight: 30, fontWeight: "600" },
  welcomeBody: { color: colors.ink, fontSize: 16, lineHeight: 23, marginTop: 6, marginBottom: 16 },
  welcomeButton: { alignSelf: "flex-start" },

  howItWorks: { borderRadius: radii.lg, backgroundColor: colors.surface, padding: spacing.lg },
  howTitle: { color: colors.ink, fontSize: 16, fontWeight: "600", marginBottom: spacing.md },
  steps: { flexDirection: "row", gap: spacing.sm },
  step: { flex: 1, gap: 6 },
  stepIcon: {
    width: 34,
    height: 34,
    borderRadius: 12,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  stepLabel: { color: colors.ink, fontSize: type.small, fontWeight: "600", lineHeight: 17 },
  devHint: { color: colors.inkMuted, fontSize: type.small, textAlign: "center" },
});
