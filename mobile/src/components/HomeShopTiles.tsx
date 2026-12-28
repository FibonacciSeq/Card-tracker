import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useMyReservation } from "../api/queries";
import type { Reservation } from "../api/types";
import { formatDeadline } from "../lib/format";
import { holdEnd } from "../lib/holdTime";
import { cardsToCollect, holdHeadline, type HeldShop, type WantedCard } from "../lib/homeShops";
import { useAuth } from "../state/auth";
import { useLocale } from "../state/locale";
import { usePreferences } from "../state/preferences";
import { useTheme } from "../state/theme";
import { radii, shadow, spacing, type, type Colors } from "../theme";
import { PrimaryButton } from "./PrimaryButton";

/** Wanted cards shown before "Show all". */
const WANTED_PREVIEW = 2;

function CardArt({ uri, width }: { uri?: string | null; width: number }) {
  const { colors, styles } = useTheme(createStyles);
  return (
    <View style={[styles.art, { width, height: Math.round(width * 1.4) }]}>
      {uri ? (
        <Image source={{ uri }} style={styles.artImage} contentFit="cover" transition={120} />
      ) : (
        <Ionicons name="albums-outline" size={Math.round(width / 2.4)} color={colors.inkMuted} />
      )}
    </View>
  );
}

/** The largest tile: a shop that is keeping cards for this customer. */
export function HeldShopTile({
  held,
  hours,
  savedLines,
  onOpenHold,
  onBrowse,
}: {
  held: HeldShop;
  /** "Open till 20:00" or "Open 24/7", once the shop is loaded. */
  hours?: string;
  /** A guest's hold is saved whole on the device; an account's is loaded here. */
  savedLines?: Reservation["lines"];
  onOpenHold: (id: string) => void;
  onBrowse?: () => void;
}) {
  const { colors, styles } = useTheme(createStyles);
  const { t, locale } = useLocale();
  const { preferences } = usePreferences();
  const { isAuthenticated, token } = useAuth();
  const [hold, ...more] = held.holds;
  const detail = useMyReservation(hold.id, token);
  const lines = (isAuthenticated ? detail.data?.lines : savedLines) ?? [];
  const ready = hold.status === "READY";
  const count = cardsToCollect(lines);
  const end = holdEnd(hold);
  const deadline = end
    ? formatDeadline(end, undefined, { locale, timeFormat: preferences.timeFormat })
    : null;

  return (
    <View style={styles.held}>
      <View style={styles.heldTop}>
        <View style={styles.flex}>
          <Text accessibilityRole="header" numberOfLines={2} style={styles.heldName}>
            {held.name}
          </Text>
          <Text style={styles.heldHeadline}>{t(holdHeadline(hold.status, count), { count })}</Text>
          <Text style={styles.heldDeadline}>
            {deadline === null
              ? t("Your time to collect starts then.")
              : ready
                ? t("Collect by {deadline}.", { deadline })
                : t("Held until {deadline}.", { deadline })}
          </Text>
          {hours ? <Text style={styles.heldHours}>{hours}</Text> : null}
        </View>
        {lines.length > 0 ? (
          <View aria-hidden style={styles.fan}>
            {lines.slice(0, 3).map((line, index, shown) => {
              const turn = index - (shown.length - 1) / 2;
              return (
                <View
                  key={line.line_id}
                  style={{
                    marginLeft: index === 0 ? 0 : -22,
                    transform: [{ translateY: Math.abs(turn) * 5 }, { rotate: `${turn * 10}deg` }],
                  }}
                >
                  <CardArt uri={line.image_small} width={46} />
                </View>
              );
            })}
          </View>
        ) : null}
      </View>
      <View style={styles.heldActions}>
        <PrimaryButton
          label={ready ? t("Show my code") : t("See my hold")}
          onPress={() => onOpenHold(hold.id)}
        />
        {onBrowse ? (
          <Pressable
            accessibilityLabel={t("Browse shop: {name}", { name: held.name })}
            accessibilityRole="button"
            onPress={onBrowse}
            style={({ pressed }) => [styles.textButton, pressed && styles.pressed]}
          >
            <Text style={styles.textButtonLabel}>{t("Browse shop")}</Text>
          </Pressable>
        ) : null}
      </View>
      {more.map((other) => (
        <Pressable
          key={other.id}
          accessibilityHint={t("Opens the reservation details")}
          accessibilityRole="button"
          onPress={() => onOpenHold(other.id)}
          style={({ pressed }) => [styles.moreHold, pressed && styles.pressed]}
        >
          <View style={styles.flex}>
            <Text style={styles.moreHoldLabel}>{t("Another hold, #{ref}", { ref: other.public_ref })}</Text>
            <Text style={styles.moreHoldStatus}>{t(holdHeadline(other.status, 0))}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.primary} />
        </Pressable>
      ))}
    </View>
  );
}

/** A large tile: a shop that has cards from the customer's wishlist. */
export function WantedShopTile({
  name,
  hours,
  cards,
  onOpenCard,
  onBrowse,
}: {
  name: string;
  hours?: string;
  cards: WantedCard[];
  onOpenCard: (stockId: string) => void;
  onBrowse: () => void;
}) {
  const { styles } = useTheme(createStyles);
  const { t } = useLocale();
  const [showAll, setShowAll] = useState(false);

  return (
    <View style={styles.wanted}>
      <View style={styles.wantedTop}>
        <View style={styles.flex}>
          <Text accessibilityRole="header" numberOfLines={2} style={styles.wantedName}>
            {name}
          </Text>
          <Text style={styles.reason}>{t("Has cards you want")}</Text>
          {hours ? <Text style={styles.tileDetail}>{hours}</Text> : null}
        </View>
        <Pressable
          accessibilityLabel={t("Browse shop: {name}", { name })}
          accessibilityRole="button"
          onPress={onBrowse}
          style={({ pressed }) => [styles.softButton, pressed && styles.pressed]}
        >
          <Text style={styles.softButtonLabel}>{t("Browse shop")}</Text>
        </Pressable>
      </View>
      <View style={styles.wantedCards}>
        {(showAll ? cards : cards.slice(0, WANTED_PREVIEW)).map(({ card, stockId }) => (
          <Pressable
            key={card.cardId}
            accessibilityHint={t("Opens this card at {name}", { name })}
            accessibilityLabel={card.name}
            accessibilityRole="button"
            onPress={() => onOpenCard(stockId)}
            style={({ pressed }) => [styles.wantedCard, pressed && styles.pressed]}
          >
            <CardArt uri={card.imageSmall} width={32} />
            <Text numberOfLines={2} style={styles.wantedCardName}>
              {card.name}
            </Text>
          </Pressable>
        ))}
      </View>
      {cards.length > WANTED_PREVIEW ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: showAll }}
          onPress={() => setShowAll(!showAll)}
          style={({ pressed }) => [styles.textButton, styles.showAll, pressed && styles.pressed]}
        >
          <Text style={styles.textButtonLabel}>
            {showAll ? t("Show fewer") : t("Show all {count} cards you want", { count: cards.length })}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export type ShopTileSize = "wide" | "medium" | "half" | "row";

/** Favorites and shops the customer knows are larger than the rest. */
export function ShopTile({
  name,
  detail,
  hours,
  size,
  favorite = false,
  onPress,
  onToggleFavorite,
}: {
  name: string;
  detail?: string;
  hours?: string;
  size: ShopTileSize;
  favorite?: boolean;
  onPress: () => void;
  /** Leave out where the heart would crowd out the name. */
  onToggleFavorite?: () => void;
}) {
  const { colors, styles } = useTheme(createStyles);
  const { t } = useLocale();
  return (
    <View style={[styles.tile, styles[size]]}>
      <Pressable
        accessibilityHint={t("Opens this shop's storefront")}
        accessibilityLabel={[name, detail, hours].filter(Boolean).join(", ")}
        accessibilityRole="button"
        onPress={onPress}
        style={({ pressed }) => [styles.tileOpen, pressed && styles.pressed]}
      >
        <Text numberOfLines={2} style={[styles.tileName, styles[`${size}Name`]]}>
          {name}
        </Text>
        {detail ? (
          <Text numberOfLines={2} style={styles.tileDetail}>
            {detail}
          </Text>
        ) : null}
        {hours ? (
          <Text style={styles.tileDetail}>
            {hours}
          </Text>
        ) : null}
      </Pressable>
      {onToggleFavorite ? (
        <Pressable
          accessibilityLabel={
            favorite ? t("Remove {name} from favorites", { name }) : t("Add {name} to favorites", { name })
          }
          accessibilityRole="button"
          onPress={onToggleFavorite}
          style={({ pressed }) => [styles.heart, pressed && styles.pressed]}
        >
          <Ionicons name={favorite ? "heart" : "heart-outline"} size={22} color={colors.primary} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Stands in for a missing last tile, so an odd one is as wide as the others. */
export function EmptyShopTile() {
  const { styles } = useTheme(createStyles);
  return <View aria-hidden style={[styles.empty, styles.half]} />;
}

const createStyles = (colors: Colors) => StyleSheet.create({
  empty: { paddingLeft: spacing.lg, paddingRight: 6 },
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.82 },
  art: {
    borderRadius: 5,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.surface,
  },
  artImage: { width: "100%", height: "100%" },

  held: { borderRadius: 24, padding: 20, backgroundColor: colors.primarySoft },
  heldTop: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  heldName: { color: colors.ink, fontSize: 34, lineHeight: 38, fontWeight: "600", letterSpacing: -0.4 },
  heldHeadline: { color: colors.ink, fontSize: 16, lineHeight: 23, fontWeight: "600", marginTop: 6 },
  heldDeadline: { color: colors.ink, fontSize: 16, lineHeight: 23 },
  heldHours: { color: colors.ink, fontSize: 14, lineHeight: 20, marginTop: 2 },
  fan: { flexDirection: "row", paddingBottom: 5 },
  heldActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: spacing.sm,
    marginTop: spacing.lg,
  },
  moreHold: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    minHeight: 44,
    marginTop: spacing.sm,
  },
  moreHoldLabel: { color: colors.ink, fontSize: type.body, lineHeight: 21, fontWeight: "600" },
  moreHoldStatus: { color: colors.ink, fontSize: 14, lineHeight: 20 },

  textButton: { minHeight: 44, justifyContent: "center", paddingHorizontal: spacing.md },
  textButtonLabel: { color: colors.primary, fontSize: type.body, fontWeight: "600" },
  softButton: {
    minHeight: 44,
    justifyContent: "center",
    borderRadius: radii.pill,
    paddingHorizontal: 16,
    backgroundColor: colors.surfaceMuted,
  },
  softButtonLabel: { color: colors.ink, fontSize: type.body, fontWeight: "600" },

  wanted: {
    borderRadius: radii.lg,
    paddingHorizontal: 20,
    paddingVertical: spacing.lg,
    backgroundColor: colors.surface,
    ...shadow.card,
  },
  wantedTop: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  wantedName: { color: colors.ink, fontSize: 30, lineHeight: 34, fontWeight: "600", letterSpacing: -0.3 },
  reason: { color: colors.inkMuted, fontSize: type.body, marginTop: 3 },
  wantedCards: { flexDirection: "row", flexWrap: "wrap", columnGap: spacing.md, rowGap: spacing.sm, marginTop: spacing.md },
  wantedCard: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: "42%",
    minWidth: 130,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  wantedCardName: { flex: 1, color: colors.ink, fontSize: type.body, lineHeight: 19, fontWeight: "600" },
  showAll: { alignSelf: "flex-start", marginTop: spacing.xs, marginBottom: -spacing.sm, paddingHorizontal: 0 },

  tile: {
    flexDirection: "row",
    alignItems: "center",
    minWidth: 0,
    borderRadius: radii.lg,
    paddingLeft: spacing.lg,
    paddingRight: 6,
    backgroundColor: colors.surface,
    ...shadow.card,
  },
  tileOpen: { flex: 1, minWidth: 0, alignSelf: "stretch", justifyContent: "center", paddingVertical: spacing.sm },
  tileName: { color: colors.ink, fontWeight: "600" },
  tileDetail: { color: colors.inkMuted, fontSize: 14, lineHeight: 20 },
  heart: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },

  wide: { width: "100%", minHeight: 88 },
  medium: { flexGrow: 1, flexShrink: 1, flexBasis: "42%", minHeight: 80, paddingRight: spacing.lg },
  half: { flexGrow: 1, flexShrink: 1, flexBasis: "42%", minHeight: 76 },
  row: { width: "100%", minHeight: 56 },
  wideName: { fontSize: 24, lineHeight: 29 },
  mediumName: { fontSize: 22, lineHeight: 26 },
  halfName: { fontSize: 18, lineHeight: 22 },
  rowName: { fontSize: 17, lineHeight: 21 },
});
