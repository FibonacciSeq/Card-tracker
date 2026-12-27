import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { Pressable, StyleSheet, Text, View } from "react-native";

import type { WishlistCard as WishlistCardItem } from "../state/wishlist";
import { useLocale } from "../state/locale";
import { useTheme } from "../state/theme";
import { radii, shadow, spacing, type, type Colors } from "../theme";

export function WishlistCard({
  item,
  notificationsEnabled = false,
  onPress,
  onRemove,
}: {
  item: WishlistCardItem;
  notificationsEnabled?: boolean;
  onPress: () => void;
  onRemove: () => void;
}) {
  const { colors, styles } = useTheme(createStyles);
  const { t } = useLocale();
  const setLine = [item.setCode.toUpperCase(), item.collectorNumber ? `#${item.collectorNumber}` : ""]
    .filter(Boolean)
    .join(" · ");

  return (
    <View style={styles.card}>
      <Pressable
        accessibilityHint={t("Searches shops for this card")}
        accessibilityLabel={item.name}
        accessibilityRole="button"
        onPress={onPress}
        style={({ pressed }) => [styles.open, pressed && styles.pressed]}
      >
        <View style={styles.imageWrap}>
          {item.imageSmall ? (
            <Image
              source={{ uri: item.imageSmall }}
              style={styles.image}
              contentFit="cover"
              transition={120}
            />
          ) : (
            <View style={styles.imageFallback}>
              <Ionicons name="albums-outline" size={24} color={colors.inkMuted} />
            </View>
          )}
        </View>
        <View style={styles.body}>
          <Text numberOfLines={2} style={styles.name}>
            {item.name}
          </Text>
          {setLine ? <Text style={styles.setLine}>{setLine}</Text> : null}
          {item.setName ? (
            <Text numberOfLines={1} style={styles.setName}>
              {item.setName}
            </Text>
          ) : null}
          <View style={styles.statusRow}>
            <Ionicons
              name={notificationsEnabled ? "notifications-outline" : "log-in-outline"}
              size={14}
              color={notificationsEnabled ? colors.success : colors.inkMuted}
            />
            <Text style={styles.statusText}>
              {notificationsEnabled
                ? t("We'll alert you when any shop gets it")
                : t("Sign in to get in-stock alerts")}
            </Text>
          </View>
        </View>
      </Pressable>
      <Pressable
        accessibilityLabel={t("Remove {name} from wishlist", { name: item.name })}
        accessibilityRole="button"
        hitSlop={8}
        onPress={onRemove}
        style={({ pressed }) => [styles.removeButton, pressed && styles.pressed]}
      >
        <Ionicons name="heart" size={20} color={colors.primary} />
      </Pressable>
    </View>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.md,
    ...shadow.card,
  },
  open: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  imageWrap: {
    width: 68,
    height: 94,
    borderRadius: radii.md,
    overflow: "hidden",
    backgroundColor: colors.surfaceMuted,
  },
  image: { width: "100%", height: "100%" },
  imageFallback: { flex: 1, alignItems: "center", justifyContent: "center" },
  body: { flex: 1, gap: 3 },
  name: { color: colors.ink, fontSize: type.body, fontWeight: "800", lineHeight: 20 },
  setLine: {
    color: colors.inkMuted,
    fontSize: type.tiny,
    fontWeight: "700",
    textTransform: "uppercase",
  },
  setName: { color: colors.inkMuted, fontSize: type.tiny },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: spacing.xs,
  },
  statusText: { flex: 1, color: colors.inkMuted, fontSize: 10, fontWeight: "700" },
  removeButton: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.primarySoft,
  },
  pressed: { opacity: 0.8 },
});
