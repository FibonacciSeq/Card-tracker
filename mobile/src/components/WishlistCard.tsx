import { Pressable, StyleSheet, Text, View } from "react-native";

import { useLocale } from "../state/locale";
import { useTheme } from "../state/theme";
import type { WishlistCard as WishlistCardItem } from "../state/wishlist";
import { look, spacing, type Colors } from "../theme";
import { CardArt } from "./CardArt";
import { HeartButton } from "./HeartButton";

export function WishlistCard({
  item,
  onPress,
  onRemove,
}: {
  item: WishlistCardItem;
  onPress: () => void;
  onRemove: () => void;
}) {
  const { styles } = useTheme(createStyles);
  const { t } = useLocale();
  const print = [item.setCode.toUpperCase(), item.collectorNumber ? `#${item.collectorNumber}` : ""]
    .filter(Boolean)
    .join(" ");

  return (
    <View style={styles.card}>
      <Pressable
        accessibilityHint={t("Searches shops for this card")}
        accessibilityLabel={item.name}
        accessibilityRole="button"
        onPress={onPress}
        style={({ pressed }) => [styles.open, pressed && styles.pressed]}
      >
        <CardArt uri={item.imageSmall} width={56} />
        <View style={styles.text}>
          <Text numberOfLines={2} style={styles.name}>
            {item.name}
          </Text>
          {item.setName ? (
            <Text numberOfLines={1} style={styles.small}>
              {item.setName}
            </Text>
          ) : null}
          {print ? <Text style={styles.small}>{print}</Text> : null}
        </View>
      </Pressable>
      <HeartButton saved label={t("Remove {name} from wishlist", { name: item.name })} onPress={onRemove} />
    </View>
  );
}

const createStyles = (colors: Colors) => {
  const ui = look(colors);
  return StyleSheet.create({
    card: { ...ui.panel, flexDirection: "row", alignItems: "center", gap: spacing.xs, padding: spacing.md, paddingRight: 6 },
    open: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 14 },
    text: { flex: 1, minWidth: 0 },
    name: ui.strong,
    small: ui.small,
    pressed: ui.pressed,
  });
};
