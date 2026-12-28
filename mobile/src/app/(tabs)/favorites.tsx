import { useRouter } from "expo-router";

import { useShops } from "../../api/queries";
import { Grid } from "../../components/Columns";
import { EmptyState } from "../../components/EmptyState";
import { ShopTile } from "../../components/HomeShopTiles";
import { LinkRow } from "../../components/LinkRow";
import { LoadingState } from "../../components/LoadingState";
import { Page } from "../../components/Page";
import { shopPath } from "../../lib/config";
import { useAuth } from "../../state/auth";
import { useFavorites } from "../../state/favorites";
import { useLocale } from "../../state/locale";
import { useShopHours } from "../../state/shopHours";

export default function FavoritesScreen() {
  const router = useRouter();
  const { t } = useLocale();
  const signedIn = Boolean(useAuth().token);
  const { hydrated, favorites, removeShop } = useFavorites();
  const directory = useShops("");
  const hoursOf = useShopHours();

  return (
    <Page>
      {!hydrated ? (
        <LoadingState label={t("Loading favorites…")} />
      ) : favorites.length === 0 ? (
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
        <>
          <Grid>
            {favorites.map((shop) => {
              const contact = shop.contact as { address?: unknown } | undefined;
              return (
                <ShopTile
                  key={shop.slug}
                  name={shop.brand_name || shop.name}
                  detail={typeof contact?.address === "string" ? contact.address : undefined}
                  hours={hoursOf(directory.data?.find((row) => row.slug === shop.slug))}
                  size="wide"
                  favorite
                  onPress={() => router.push(shopPath(shop.slug) as never)}
                  onToggleFavorite={() => removeShop(shop.slug)}
                />
              );
            })}
          </Grid>
          <LinkRow
            icon={signedIn ? "notifications-outline" : "log-in-outline"}
            title={signedIn ? t("New-stock alerts are on") : t("Sign in for new-stock alerts")}
            body={
              signedIn
                ? t("You get a notification here when one of these shops adds cards.")
                : t("Your favorites are saved on this device.")
            }
            accessibilityHint={t("Opens account notification settings")}
            onPress={() => router.push("/account")}
          />
        </>
      )}
    </Page>
  );
}
