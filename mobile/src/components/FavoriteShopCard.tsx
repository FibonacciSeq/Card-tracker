import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { Pressable, StyleSheet, Text, View } from "react-native";

import type { FavoriteShop } from "../state/favorites";
import { useLocale } from "../state/locale";
import { useTheme } from "../state/theme";
import { radii, shadow, spacing, type, type Colors } from "../theme";

export function FavoriteShopCard({
  shop,
  notificationsEnabled = false,
  onPress,
  onRemove,
}: {
  shop: FavoriteShop;
  notificationsEnabled?: boolean;
  onPress: () => void;
  onRemove: () => void;
}) {
  const { colors, styles } = useTheme(createStyles);
  const { t } = useLocale();
  const name = shop.brand_name || shop.name;
  const contact = shop.contact as { address?: unknown } | undefined;
  const address = typeof contact?.address === "string" ? contact.address : shop.timezone.replace(/_/g, " ");

  return (
    <View style={styles.card}>
      <Pressable
        accessibilityHint={t("Opens this favorite shop's storefront")}
        accessibilityLabel={name}
        accessibilityRole="button"
        onPress={onPress}
        style={({ pressed }) => [styles.openArea, pressed && styles.pressed]}
      >
        <View style={styles.logo}>
          {shop.logo_url ? (
            <Image source={{ uri: shop.logo_url }} style={styles.logoImage} contentFit="cover" />
          ) : (
            <Text style={styles.logoLetter}>{name.slice(0, 1).toUpperCase()}</Text>
          )}
        </View>
        <View style={styles.body}>
          <Text numberOfLines={1} style={styles.name}>
            {name}
          </Text>
          <Text style={styles.slug}>@{shop.slug}</Text>
          <View style={styles.metaRow}>
            <Ionicons name="time-outline" size={13} color={colors.inkMuted} />
            <Text style={styles.meta}>{t("{count}h holds", { count: shop.hold_hours })}</Text>
            <Ionicons name="location-outline" size={13} color={colors.inkMuted} />
            <Text numberOfLines={1} style={styles.meta}>
              {address}
            </Text>
          </View>
          {notificationsEnabled ? (
            <View style={styles.alertRow}>
              <Ionicons name="notifications-outline" size={12} color={colors.primary} />
              <Text style={styles.alertText}>{t("New-stock alerts on")}</Text>
            </View>
          ) : null}
        </View>
      </Pressable>
      <Pressable
        accessibilityLabel={t("Remove {name} from favorites", { name })}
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
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.md,
    ...shadow.card,
  },
  openArea: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  pressed: { opacity: 0.82 },
  logo: {
    width: 54,
    height: 54,
    borderRadius: 16,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  logoImage: { width: "100%", height: "100%" },
  logoLetter: { color: colors.primary, fontSize: 24, fontWeight: "900" },
  body: { flex: 1, gap: 2 },
  name: { color: colors.ink, fontSize: type.heading, fontWeight: "800" },
  slug: { color: colors.primary, fontSize: type.small, fontWeight: "700" },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 3 },
  meta: { color: colors.inkMuted, fontSize: type.tiny, marginRight: spacing.sm },
  alertRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 4 },
  alertText: { color: colors.primary, fontSize: type.tiny, fontWeight: "700" },
  removeButton: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
});
