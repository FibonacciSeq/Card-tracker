import { Pressable, StyleSheet, Text, View } from "react-native";

import type { ShopSearch } from "../api/types";
import { formatMoney } from "../lib/format";
import { useLocale } from "../state/locale";
import { useTheme } from "../state/theme";
import { look, spacing, touch, type Colors } from "../theme";
import { HeartButton } from "./HeartButton";

export function ShopCard({
  shop,
  onPress,
  favorite,
  onToggleFavorite,
}: {
  shop: ShopSearch;
  onPress: () => void;
  favorite: boolean;
  onToggleFavorite: () => void;
}) {
  const { styles } = useTheme(createStyles);
  const { t, locale } = useLocale();
  const name = shop.brand_name || shop.name;
  const contact = shop.contact as { address?: unknown } | undefined;
  const address = typeof contact?.address === "string" ? contact.address : "";
  const matchingVariants = shop.product_variant_count ?? 0;
  const available = shop.product_available ?? 0;
  const hasProduct = matchingVariants > 0;
  const soldOut = available <= 0;
  const canOrderSoldOut = soldOut && shop.allow_backorders;
  // How much a shop has is its own business; customers see whether it has any.
  const statusText = soldOut
    ? canOrderSoldOut
      ? t("Out of stock · order available")
      : t("Out of stock")
    : available === 1
      ? t("Last one")
      : t("In stock");
  const priceText = shop.product_from_price ? formatMoney(shop.product_from_price, locale) : null;
  return (
    <View style={styles.card}>
      <Pressable
        accessibilityHint={t("Opens this shop's storefront")}
        accessibilityLabel={
          hasProduct
            ? soldOut
              ? canOrderSoldOut
                ? t("{name}, out of stock, order available", { name })
                : t("{name}, out of stock", { name })
              : `${name}, ${statusText}`
            : name
        }
        accessibilityRole="button"
        onPress={onPress}
        style={({ pressed }) => [styles.open, pressed && styles.pressed]}
      >
        <Text numberOfLines={2} style={styles.name}>
          {name}
        </Text>
        {hasProduct ? (
          <View style={styles.stock}>
            <Text style={[styles.status, soldOut && styles.soldOut]}>{statusText}</Text>
            {priceText ? (
              <Text style={styles.price}>{soldOut ? priceText : t("from {price}", { price: priceText })}</Text>
            ) : null}
          </View>
        ) : null}
        {address ? (
          <Text numberOfLines={1} style={styles.address}>
            {address}
          </Text>
        ) : null}
      </Pressable>
      <HeartButton
        saved={favorite}
        label={favorite ? t("Remove {name} from favorites", { name }) : t("Add {name} to favorites", { name })}
        onPress={onToggleFavorite}
      />
    </View>
  );
}

const createStyles = (colors: Colors) => {
  const ui = look(colors);
  return StyleSheet.create({
    card: { ...ui.panel, flexDirection: "row", alignItems: "center", gap: spacing.xs, paddingVertical: spacing.md, paddingRight: 6 },
    open: { flex: 1, minWidth: 0, minHeight: touch, justifyContent: "center" },
    pressed: ui.pressed,
    name: { ...ui.heading },
    stock: { flexDirection: "row", flexWrap: "wrap", columnGap: spacing.sm },
    status: { ...ui.label, color: colors.success },
    soldOut: { color: colors.inkMuted },
    price: ui.body,
    address: ui.small,
  });
};
