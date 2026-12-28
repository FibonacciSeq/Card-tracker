import { useRouter } from "expo-router";

import { Grid } from "../../components/Columns";
import { EmptyState } from "../../components/EmptyState";
import { LinkRow } from "../../components/LinkRow";
import { LoadingState } from "../../components/LoadingState";
import { Page } from "../../components/Page";
import { WishlistCard } from "../../components/WishlistCard";
import { useAuth } from "../../state/auth";
import { useLocale } from "../../state/locale";
import { useWishlist } from "../../state/wishlist";

export default function WishlistScreen() {
  const router = useRouter();
  const { t } = useLocale();
  const signedIn = Boolean(useAuth().token);
  const { hydrated, items, removeCard } = useWishlist();

  return (
    <Page>
      {!hydrated ? (
        <LoadingState label={t("Loading wishlist…")} />
      ) : items.length === 0 ? (
        <EmptyState
          icon="bookmark-outline"
          title={t("No wishlist cards yet")}
          body={
            signedIn
              ? t("Tap the heart on any card. We'll notify you when a shop adds it to stock.")
              : t("Tap the heart on any card to save it here. Sign in to get an in-stock alert.")
          }
          actionLabel={t("Browse shops")}
          onAction={() => router.push("/")}
        />
      ) : (
        <>
          <Grid>
            {items.map((item) => (
              <WishlistCard
                key={item.cardId}
                item={item}
                onPress={() => router.push({ pathname: "/", params: { q: item.name } })}
                onRemove={() => removeCard(item.cardId)}
              />
            ))}
          </Grid>
          <LinkRow
            icon={signedIn ? "notifications-outline" : "log-in-outline"}
            title={signedIn ? t("In-stock alerts are on") : t("Sign in for in-stock alerts")}
            body={
              signedIn
                ? t("You get a notification here when any shop adds one of these cards.")
                : t("Your wishlist is saved on this device.")
            }
            accessibilityHint={t("Opens account notification settings")}
            onPress={() => router.push("/account")}
          />
        </>
      )}
    </Page>
  );
}
