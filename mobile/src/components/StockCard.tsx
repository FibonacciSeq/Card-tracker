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
  const { t, locale } = useLocale();
  const [previewOpen, setPreviewOpen] = useState(false);
  const name = item.card.name;
  const soldOut = item.available <= 0;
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
          <View style={styles.offer}>
            <Text style={styles.price}>{formatMoney(item.price, locale)}</Text>
            <Text style={[styles.stock, soldOut && styles.soldOut]}>{stockText(item.available, t)}</Text>
          </View>
          {soldOut ? null : quantity > 0 ? (
            <Stepper
              addLabel={t("Add another {name}", { name })}
              max={item.available}
              onChange={onChangeQuantity}
              removeLabel={t("Remove one {name}", { name })}
              value={quantity}
            />
          ) : (
            <Pressable
              accessibilityLabel={t("Add {name} to your hold", { name })}
              accessibilityRole="button"
              onPress={onAdd}
              style={({ pressed }) => [styles.add, pressed && styles.pressed]}
            >
              <Text style={styles.addLabel}>{t("Add")}</Text>
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}

const createStyles = (colors: Colors) => {
  const ui = look(colors);
  return StyleSheet.create({
    card: { ...ui.panel, flexDirection: "row", gap: 14, padding: 14, paddingRight: 6 },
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
