import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EmptyState } from "../../components/EmptyState";
import { FavoriteShopCard } from "../../components/FavoriteShopCard";
import { LoadingState } from "../../components/LoadingState";
import { shopPath } from "../../lib/config";
import { useAuth } from "../../state/auth";
import { useFavorites } from "../../state/favorites";
import { useLocale } from "../../state/locale";
import { useTheme } from "../../state/theme";
import { radii, spacing, type, type Colors } from "../../theme";

export default function FavoritesScreen() {
  const { colors, styles } = useTheme(createStyles);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t } = useLocale();
  const { token } = useAuth();
  const favorites = useFavorites();
  const { hydrated, favorites: savedShops, removeShop } = favorites;
  const signedIn = Boolean(token);

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + spacing.xxl },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        {!hydrated ? (
          <LoadingState label={t("Loading favorites…")} />
        ) : savedShops.length === 0 ? (
          <EmptyState
            icon="heart-outline"
            title={t("No favorite shops yet")}
            body={
              signedIn
                ? t("Tap the heart on a shop to save it here. We'll notify you when it adds new stock.")
                : t("Tap the heart on a shop to keep it here for quick access. Sign in to get new-stock alerts.")
            }
            actionLabel={t("Browse shops")}
            onAction={() => router.push("/")}
          />
        ) : (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>{t("favorites")}</Text>
              <Text style={styles.sectionCount}>{savedShops.length}</Text>
            </View>
            <Pressable
              accessibilityHint={t("Opens account notification settings")}
              accessibilityRole="button"
              onPress={() => router.push("/account")}
              style={({ pressed }) => [styles.alertCard, pressed && styles.pressed]}
            >
              <View style={styles.alertIcon}>
                <Ionicons
                  name={signedIn ? "notifications-outline" : "log-in-outline"}
                  size={18}
                  color={colors.primary}
                />
              </View>
              <View style={styles.alertBody}>
                <Text style={styles.alertTitle}>
                  {signedIn ? t("New-stock alerts are on") : t("Sign in for new-stock alerts")}
                </Text>
                <Text style={styles.hint}>
                  {signedIn
                    ? t("We'll send an in-app notification when a favorite shop adds new stock. Enable push on Account to also get it on this device.")
                    : t("Favorites are saved on this device. Sign in to get notified when a favorite shop adds new stock.")}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.inkMuted} />
            </Pressable>
            <View style={styles.list}>
              {savedShops.map((shop) => (
                <FavoriteShopCard
                  key={shop.slug}
                  shop={shop}
                  notificationsEnabled={signedIn}
                  onPress={() => router.push(shopPath(shop.slug))}
                  onRemove={() => removeShop(shop.slug)}
                />
              ))}
            </View>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg },
  section: { gap: spacing.md },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionTitle: { color: colors.ink, fontSize: type.heading, fontWeight: "900" },
  sectionCount: { color: colors.inkMuted, fontSize: type.small, fontWeight: "700" },
  hint: { color: colors.inkMuted, fontSize: type.tiny, lineHeight: 16 },
  pressed: { opacity: 0.82 },
  alertCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.primarySoft,
    borderRadius: radii.lg,
    padding: spacing.md,
  },
  alertIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  alertBody: { flex: 1, gap: 2 },
  alertTitle: { color: colors.ink, fontSize: type.small, fontWeight: "800" },
  list: { gap: spacing.md },
});
