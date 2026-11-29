import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { addFavoriteShops, removeFavoriteShop } from "../api/client";
import { useAuth } from "./auth";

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

function parseFavorites(value: string | null): FavoriteShop[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];

    const bySlug = new Map<string, FavoriteShop>();
    for (const entry of parsed) {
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
    return [...bySlug.values()].sort((a, b) => b.favorited_at.localeCompare(a.favorited_at));
  } catch {
    return [];
  }
}

export function FavoritesProvider({ children }: { children: ReactNode }) {
  const [favorites, setFavorites] = useState<FavoriteShop[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const { token } = useAuth();
  const favoritesRef = useRef(favorites);

  useEffect(() => {
    favoritesRef.current = favorites;
  }, [favorites]);

  // Device storage owns the visible list. When a customer signs in (or the
  // access token rotates), share the existing favorites as account
  // subscriptions so stock arrivals can be delivered through the outbox.
  useEffect(() => {
    if (!hydrated || !token) return;
    const slugs = favoritesRef.current.map((favorite) => favorite.slug);
    if (slugs.length === 0) return;
    void addFavoriteShops(token, slugs).catch(() => undefined);
  }, [hydrated, token]);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((value) => {
        if (active) setFavorites(parseFavorites(value));
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setHydrated(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(favorites)).catch(() => undefined);
  }, [favorites, hydrated]);

  const isFavorite = useCallback(
    (slug: string) => favorites.some((favorite) => favorite.slug === slug),
    [favorites],
  );

  const addShop = useCallback(
    (shop: FavoriteShopInput) => {
      const slug = shop.slug.trim();
      if (!slug) return;
      if (token && !favoritesRef.current.some((favorite) => favorite.slug === slug)) {
        void addFavoriteShops(token, [slug]).catch(() => undefined);
      }
      setFavorites((current) => {
        if (current.some((favorite) => favorite.slug === slug)) return current;
        return [
          { ...shop, slug, favorited_at: new Date().toISOString() },
          ...current,
        ];
      });
    },
    [token],
  );

  const removeShop = useCallback(
    (slug: string) => {
      if (token) void removeFavoriteShop(token, slug).catch(() => undefined);
      setFavorites((current) => current.filter((favorite) => favorite.slug !== slug));
    },
    [token],
  );

  const toggleShop = useCallback(
    (shop: FavoriteShopInput) => {
      const slug = shop.slug.trim();
      if (!slug) return;
      const removing = favoritesRef.current.some((favorite) => favorite.slug === slug);
      if (token) {
        if (removing) void removeFavoriteShop(token, slug).catch(() => undefined);
        else void addFavoriteShops(token, [slug]).catch(() => undefined);
      }
      setFavorites((current) => {
        if (current.some((favorite) => favorite.slug === slug)) {
          return current.filter((favorite) => favorite.slug !== slug);
        }
        return [
          { ...shop, slug, favorited_at: new Date().toISOString() },
          ...current,
        ];
      });
    },
    [token],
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
