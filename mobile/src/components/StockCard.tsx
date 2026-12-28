import { Image } from "expo-image";
import { useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";

import type { StockItem } from "../api/types";
import { formatMoney } from "../lib/format";
import { copyText, printText, stockText } from "../lib/stockText";
import { useLocale } from "../state/locale";
import { useTheme } from "../state/theme";
import { look, radii, spacing, type Colors } from "../theme";
import { CardArt } from "./CardArt";
import { HeartButton } from "./HeartButton";
import { Stepper } from "./Stepper";

type StockCardProps = {
  item: StockItem;
  quantity: number;
  onAdd: () => void;
  onChangeQuantity: (quantity: number) => void;
  onPress: () => void;
  wishlisted: boolean;
  onToggleWishlist: () => void;
};

export function StockCard({
  item,
  quantity,
  onAdd,
  onChangeQuantity,
  onPress,
  wishlisted,
  onToggleWishlist,
}: StockCardProps) {
  const { styles } = useTheme(createStyles);
  const { t } = useLocale();
  const [previewOpen, setPreviewOpen] = useState(false);
  const name = item.card.name;
  const previewUri = item.card.image_normal ?? item.card.image_small;
  const art = <CardArt uri={item.card.image_small} width={76} />;
  return (
    <View style={styles.card}>
      {previewUri ? (
        <Pressable
          accessibilityHint={t("Shows a larger card image")}
          accessibilityLabel={t("Preview {name}", { name })}
          accessibilityRole="button"
          onPress={() => setPreviewOpen(true)}
          style={({ pressed }) => pressed && styles.pressed}
        >
          {art}
        </Pressable>
      ) : (
        art
      )}
      <Modal animationType="fade" transparent visible={previewOpen} onRequestClose={() => setPreviewOpen(false)}>
        <Pressable
          accessibilityLabel={t("Close image preview")}
          accessibilityRole="button"
          onPress={() => setPreviewOpen(false)}
          style={styles.previewBackdrop}
        >
          {previewUri ? (
            <Image
              accessibilityLabel={name}
              contentFit="contain"
              source={{ uri: previewUri }}
              style={styles.previewImage}
            />
          ) : null}
        </Pressable>
      </Modal>
      <View style={styles.body}>
        <View style={styles.top}>
          <Pressable
            accessibilityLabel={t("View details for {name}", { name })}
            accessibilityRole="button"
            onPress={onPress}
            style={({ pressed }) => [styles.summary, pressed && styles.pressed]}
          >
            <Text numberOfLines={2} style={styles.name}>
              {name}
            </Text>
            <Text numberOfLines={1} style={styles.small}>
              {printText(item.card)}
            </Text>
            <Text style={styles.small}>{copyText(item, t)}</Text>
          </Pressable>
          <HeartButton
            saved={wishlisted}
            label={
              wishlisted
                ? t("Remove {name} from wishlist", { name })
                : t("Add {name} to wishlist", { name })
            }
            onPress={onToggleWishlist}
          />
        </View>
        <View style={styles.bottom}>
          <Price item={item} />
          <HoldControl item={item} onAdd={onAdd} onChangeQuantity={onChangeQuantity} onPress={onPress} quantity={quantity} />
        </View>
      </View>
    </View>
  );
}

/** The same card in the grid of a wide window, where the picture leads. */
export function StockTile({
  item,
  quantity,
  onAdd,
  onChangeQuantity,
  onPress,
  width,
  wishlisted,
  onToggleWishlist,
}: StockCardProps & { width: number }) {
  const { styles } = useTheme(createStyles);
  const { t } = useLocale();
  const name = item.card.name;
  return (
    <View style={[styles.tile, { width }]}>
      <Pressable
        accessibilityLabel={t("View details for {name}", { name })}
        accessibilityRole="button"
        onPress={onPress}
        style={({ pressed }) => [styles.tileOpen, pressed && styles.pressed]}
      >
        <CardArt uri={item.card.image_normal ?? item.card.image_small} width={width - 2 * TILE_PADDING} />
        <View style={styles.tileText}>
          <Text numberOfLines={2} style={styles.tileName}>
            {name}
          </Text>
          <Text numberOfLines={1} style={styles.small}>
            {printText(item.card)}
          </Text>
          <Text numberOfLines={1} style={styles.small}>
            {copyText(item, t)}
          </Text>
        </View>
      </Pressable>
      <View style={styles.tileOffer}>
        <Price item={item} />
        <HeartButton
          saved={wishlisted}
          label={
            wishlisted ? t("Remove {name} from wishlist", { name }) : t("Add {name} to wishlist", { name })
          }
          onPress={onToggleWishlist}
        />
      </View>
      <HoldControl item={item} onAdd={onAdd} onChangeQuantity={onChangeQuantity} onPress={onPress} quantity={quantity} stretch />
    </View>
  );
}

function Price({ item }: { item: StockItem }) {
  const { styles } = useTheme(createStyles);
  const { t, locale } = useLocale();
  return (
    <View style={styles.offer}>
      <Text style={styles.price}>{formatMoney(item.price, locale)}</Text>
      <Text style={[styles.stock, item.available <= 0 && styles.soldOut]}>{stockText(item.available, t)}</Text>
    </View>
  );
}

/** Adds the card to the hold, and then changes how many. Sold out, it leads to the restock alert on the card's page. */
function HoldControl({
  item,
  quantity,
  onAdd,
  onChangeQuantity,
  onPress,
  stretch = false,
}: Pick<StockCardProps, "item" | "quantity" | "onAdd" | "onChangeQuantity" | "onPress"> & { stretch?: boolean }) {
  const { styles } = useTheme(createStyles);
  const { t } = useLocale();
  const name = item.card.name;
  if (item.available <= 0) {
    return (
      <Pressable
        accessibilityLabel={t("Tell me when {name} is back", { name })}
        accessibilityRole="button"
        onPress={onPress}
        style={({ pressed }) => [styles.add, pressed && styles.pressed]}
      >
        <Text style={styles.addLabel}>{t("Notify me")}</Text>
      </Pressable>
    );
  }
  if (quantity > 0) {
    return (
      <Stepper
        addLabel={t("Add another {name}", { name })}
        max={item.available}
        onChange={onChangeQuantity}
        removeLabel={t("Remove one {name}", { name })}
        stretch={stretch}
        value={quantity}
      />
    );
  }
  return (
    <Pressable
      accessibilityLabel={t("Add {name} to your hold", { name })}
      accessibilityRole="button"
      onPress={onAdd}
      style={({ pressed }) => [styles.add, pressed && styles.pressed]}
    >
      <Text style={styles.addLabel}>{t("Add")}</Text>
    </Pressable>
  );
}

const TILE_PADDING = 12;

const createStyles = (colors: Colors) => {
  const ui = look(colors);
  return StyleSheet.create({
    card: { ...ui.panel, flexDirection: "row", gap: 14, padding: 14, paddingRight: 6 },
    tile: { ...ui.panel, gap: spacing.sm, padding: TILE_PADDING },
    // Takes up the slack, so the prices and buttons of a row line up.
    tileOpen: { flexGrow: 1, gap: spacing.md },
    tileText: { paddingHorizontal: 2 },
    tileName: ui.label,
    tileOffer: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingLeft: 2 },
    body: { flex: 1, minWidth: 0, justifyContent: "space-between", gap: 6 },
    top: { flexDirection: "row", alignItems: "flex-start" },
    summary: { flex: 1, minWidth: 0 },
    name: ui.strong,
    small: ui.small,
    bottom: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", gap: spacing.sm, paddingRight: spacing.sm },
    offer: { flexShrink: 0 },
    price: ui.label,
    stock: { ...ui.small, color: colors.success },
    soldOut: { color: colors.inkMuted },
    add: {
      ...ui.plainButton,
      alignItems: "center",
      minWidth: 72,
      borderRadius: radii.pill,
      paddingHorizontal: spacing.lg,
      backgroundColor: colors.primarySoft,
    },
    addLabel: { ...ui.label, color: colors.primary },
    pressed: ui.pressed,
    previewBackdrop: {
      flex: 1,
      backgroundColor: "rgba(0, 0, 0, 0.82)",
      alignItems: "center",
      justifyContent: "center",
      padding: spacing.lg,
    },
    previewImage: { width: "88%", maxWidth: 360, aspectRatio: 63 / 88 },
  });
};
