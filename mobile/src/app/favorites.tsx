import { useRouter } from "expo-router";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EmptyState } from "../components/EmptyState";
import { FavoriteShopCard } from "../components/FavoriteShopCard";
import { LoadingState } from "../components/LoadingState";
import { shopPath } from "../lib/config";
import { useFavorites } from "../state/favorites";
import { useLocale } from "../state/locale";
import { colors, spacing, type } from "../theme";

export default function FavoritesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t } = useLocale();
  const favorites = useFavorites();
  const { hydrated, favorites: savedShops, removeShop } = favorites;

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
            body={t("Tap the heart on a shop to keep it here for quick access.")}
            actionLabel={t("Browse shops")}
            onAction={() => router.push("/")}
          />
        ) : (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>{t("favorites")}</Text>
              <Text style={styles.sectionCount}>{savedShops.length}</Text>
            </View>
            <Text style={styles.hint}>{t("Saved on this device for guest and signed-in use.")}</Text>
            <View style={styles.list}>
              {savedShops.map((shop) => (
                <FavoriteShopCard
                  key={shop.slug}
                  shop={shop}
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

const styles = StyleSheet.create({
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
  list: { gap: spacing.md },
});
