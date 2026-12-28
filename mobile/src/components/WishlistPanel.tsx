import { Pressable, StyleSheet, Text, View } from "react-native";

import { shopName, type WishlistPlace } from "../lib/homeShops";
import { useLocale } from "../state/locale";
import { useTheme } from "../state/theme";
import { look, spacing, type Colors } from "../theme";
import { CardArt } from "./CardArt";

type Shop = { slug: string; name: string; brand_name?: string | null };

/** The wishlist in short: which shop has each card right now. */
export function WishlistPanel({
  rows,
  onOpenCard,
  onFindCard,
}: {
  rows: WishlistPlace<Shop>[];
  onOpenCard: (slug: string, stockId: string) => void;
  /** For a card that several shops have, or none. */
  onFindCard: (name: string) => void;
}) {
  const { styles } = useTheme(createStyles);
  const { t } = useLocale();
  return (
    <View style={styles.panel}>
      {rows.map(({ card, places }) => (
        <Pressable
          key={card.cardId}
          accessibilityRole="button"
          onPress={() =>
            places.length === 1 ? onOpenCard(places[0].shop.slug, places[0].stockId) : onFindCard(card.name)
          }
          style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        >
          <CardArt uri={card.imageSmall} width={38} />
          <View style={styles.text}>
            <Text numberOfLines={2} style={styles.name}>
              {card.name}
            </Text>
            <Text numberOfLines={1} style={[styles.place, places.length > 0 && styles.inStock]}>
              {places.length === 0
                ? t("Not in stock right now")
                : places.length === 1
                  ? t("At {shopName}", { shopName: shopName(places[0].shop) })
                  : t("At {count} shops", { count: places.length })}
            </Text>
          </View>
        </Pressable>
      ))}
    </View>
  );
}

const createStyles = (colors: Colors) => {
  const ui = look(colors);
  return StyleSheet.create({
    panel: { ...ui.panel, gap: spacing.sm },
    row: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 56 },
    text: { flex: 1, minWidth: 0 },
    name: ui.label,
    place: ui.small,
    inStock: { color: colors.success },
    pressed: ui.pressed,
  });
};
