import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  type ReactNode,
} from "react";

import {
  addFavoriteShops,
  getMyFavoriteShops,
  getShop,
  removeFavoriteShop,
} from "../api/client";
import { useAccountList, type AccountListConfig } from "./useAccountList";

const STORAGE_KEY = "cardtracker.favorite-shops.v1";

export type FavoriteShopInput = {
  slug: string;
  name: string;
  brand_name?: string | null;
  logo_url?: string | null;
  hold_hours: number;
  timezone: string;
  contact?: unknown;
};

export type FavoriteShop = FavoriteShopInput & {
  favorited_at: string;
};

type FavoritesContextValue = {
  hydrated: boolean;
  favorites: FavoriteShop[];
  isFavorite: (slug: string) => boolean;
  addShop: (shop: FavoriteShopInput) => void;
  removeShop: (slug: string) => void;
  toggleShop: (shop: FavoriteShopInput) => void;
};

const FavoritesContext = createContext<FavoritesContextValue | null>(null);

function byFavoritedAt(shops: FavoriteShop[]): FavoriteShop[] {
  return shops.sort((a, b) => b.favorited_at.localeCompare(a.favorited_at));
}

function parseFavorites(entries: unknown[]): FavoriteShop[] {
  const bySlug = new Map<string, FavoriteShop>();
  for (const entry of entries) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Partial<FavoriteShop>;
    if (typeof row.slug !== "string" || !row.slug) continue;
    if (typeof row.name !== "string" || !row.name) continue;
    if (bySlug.has(row.slug)) continue;
    bySlug.set(row.slug, {
      slug: row.slug,
      name: row.name,
      brand_name: typeof row.brand_name === "string" ? row.brand_name : null,
      logo_url: typeof row.logo_url === "string" ? row.logo_url : null,
      hold_hours: typeof row.hold_hours === "number" ? row.hold_hours : 24,
      timezone: typeof row.timezone === "string" ? row.timezone : "",
      contact: row.contact,
      favorited_at:
        typeof row.favorited_at === "string" ? row.favorited_at : new Date(0).toISOString(),
    });
  }
  return byFavoritedAt([...bySlug.values()]);
}

/** The account stores only which shops are followed; details come from the shop. */
async function loadFavorites(token: string, known: FavoriteShop[]): Promise<FavoriteShop[]> {
  const onDevice = new Map(known.map((shop) => [shop.slug, shop]));
  const remote = await getMyFavoriteShops(token);
  const shops = await Promise.all(
    remote.items.map(async ({ slug, created_at }): Promise<FavoriteShop | null> => {
      const saved = onDevice.get(slug);
      if (saved) return saved;
      try {
        const shop = await getShop(slug);
        return {
          slug,
          name: shop.name,
          brand_name: shop.brand_name,
          logo_url: shop.logo_url,
          hold_hours: shop.hold_hours,
          timezone: shop.timezone,
          contact: shop.contact,
          favorited_at: created_at,
        };
      } catch {
        // Closed or unreachable right now; the next sync tries again.
        return null;
      }
    }),
  );
  return byFavoritedAt(shops.filter((shop) => shop !== null));
}

const FAVORITES: AccountListConfig<FavoriteShop> = {
  storageKey: STORAGE_KEY,
  keyOf: (shop) => shop.slug,
  parseItems: parseFavorites,
  add: addFavoriteShops,
  remove: removeFavoriteShop,
  load: loadFavorites,
};

export function FavoritesProvider({ children }: { children: ReactNode }) {
  const {
    hydrated,
    items: favorites,
    has: isFavorite,
    add,
    remove: removeShop,
  } = useAccountList(FAVORITES);

  const addShop = useCallback(
    (shop: FavoriteShopInput) => {
      const slug = shop.slug.trim();
      if (slug) add({ ...shop, slug, favorited_at: new Date().toISOString() });
    },
    [add],
  );

  const toggleShop = useCallback(
    (shop: FavoriteShopInput) => {
      const slug = shop.slug.trim();
      if (isFavorite(slug)) removeShop(slug);
      else addShop(shop);
    },
    [addShop, isFavorite, removeShop],
  );

  const value = useMemo(
    () => ({ hydrated, favorites, isFavorite, addShop, removeShop, toggleShop }),
    [addShop, favorites, hydrated, isFavorite, removeShop, toggleShop],
  );

  return <FavoritesContext.Provider value={value}>{children}</FavoritesContext.Provider>;
}

export function useFavorites(): FavoritesContextValue {
  const context = useContext(FavoritesContext);
  if (!context) throw new Error("useFavorites must be used inside FavoritesProvider");
  return context;
}
