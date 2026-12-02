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

import { addWishlistCards, getMyWishlist, removeWishlistCard } from "../api/client";
import type { StockItem } from "../api/types";
import { useAuth } from "./auth";

const STORAGE_KEY = "cardtracker.wishlist.v1";

export type WishlistCardInput = {
  cardId: string;
  name: string;
  setCode: string;
  setName: string;
  collectorNumber: string;
  rarity: string;
  imageSmall?: string | null;
};

export type WishlistCard = WishlistCardInput & {
  savedAt: string;
};

type WishlistContextValue = {
  hydrated: boolean;
  items: WishlistCard[];
  isSaved: (cardId: string) => boolean;
  addCard: (card: WishlistCardInput) => void;
  removeCard: (cardId: string) => void;
  toggleCard: (card: WishlistCardInput) => void;
};

const WishlistContext = createContext<WishlistContextValue | null>(null);

export function wishlistCardFromStock(item: StockItem): WishlistCardInput {
  return {
    cardId: item.card.id,
    name: item.card.name,
    setCode: item.card.set_code,
    setName: item.card.set_name,
    collectorNumber: item.card.collector_number,
    rarity: item.card.rarity,
    imageSmall: item.card.image_small ?? null,
  };
}

function parseWishlist(value: string | null): WishlistCard[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];

    const byCard = new Map<string, WishlistCard>();
    for (const entry of parsed) {
      if (!entry || typeof entry !== "object") continue;
      const row = entry as Partial<WishlistCard>;
      if (typeof row.cardId !== "string" || !row.cardId) continue;
      if (typeof row.name !== "string" || !row.name) continue;
      if (byCard.has(row.cardId)) continue;
      byCard.set(row.cardId, {
        cardId: row.cardId,
        name: row.name,
        setCode: typeof row.setCode === "string" ? row.setCode : "",
        setName: typeof row.setName === "string" ? row.setName : "",
        collectorNumber: typeof row.collectorNumber === "string" ? row.collectorNumber : "",
        rarity: typeof row.rarity === "string" ? row.rarity : "",
        imageSmall: typeof row.imageSmall === "string" ? row.imageSmall : null,
        savedAt: typeof row.savedAt === "string" ? row.savedAt : new Date(0).toISOString(),
      });
    }
    return [...byCard.values()].sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  } catch {
    return [];
  }
}

function mergeWishlist(remote: WishlistCard[], local: WishlistCard[]): WishlistCard[] {
  const byCard = new Map(local.map((item) => [item.cardId, item]));
  for (const item of remote) {
    const existing = byCard.get(item.cardId);
    byCard.set(item.cardId, existing ? { ...item, savedAt: existing.savedAt } : item);
  }
  return [...byCard.values()].sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

export function WishlistProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<WishlistCard[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const { token } = useAuth();
  const itemsRef = useRef(items);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((value) => {
        if (active) setItems(parseWishlist(value));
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
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(items)).catch(() => undefined);
  }, [items, hydrated]);

  // Device storage is the local-first copy. Signed-in customers also sync the
  // list to the account so stock-arrival notices follow them across devices.
  useEffect(() => {
    if (!hydrated || !token) return;
    let active = true;
    const local = itemsRef.current;
    void (async () => {
      try {
        if (local.length > 0) {
          await addWishlistCards(token, local.map((item) => item.cardId));
        }
      } catch {
        // Keep the local copy; a later token rotation retries the sync.
      }
      try {
        const remote = await getMyWishlist(token);
        if (!active) return;
        const next = mergeWishlist(
          remote.items.map((item) => ({
            cardId: item.card_id,
            name: item.name,
            setCode: item.set_code,
            setName: item.set_name,
            collectorNumber: item.collector_number,
            rarity: item.rarity,
            imageSmall: item.image_small ?? null,
            savedAt: item.created_at,
          })),
          itemsRef.current,
        );
        itemsRef.current = next;
        setItems(next);
      } catch {
        // Offline or a transient API failure: the local copy remains usable.
      }
    })();
    return () => {
      active = false;
    };
  }, [hydrated, token]);

  const isSaved = useCallback(
    (cardId: string) => items.some((item) => item.cardId === cardId),
    [items],
  );

  const addCard = useCallback(
    (card: WishlistCardInput) => {
      const cardId = card.cardId.trim();
      if (!cardId) return;
      if (itemsRef.current.some((item) => item.cardId === cardId)) return;
      if (token) void addWishlistCards(token, [cardId]).catch(() => undefined);
      const next = [{ ...card, cardId, savedAt: new Date().toISOString() }, ...itemsRef.current];
      itemsRef.current = next;
      setItems(next);
    },
    [token],
  );

  const removeCard = useCallback(
    (cardId: string) => {
      if (token) void removeWishlistCard(token, cardId).catch(() => undefined);
      const next = itemsRef.current.filter((item) => item.cardId !== cardId);
      itemsRef.current = next;
      setItems(next);
    },
    [token],
  );

  const toggleCard = useCallback(
    (card: WishlistCardInput) => {
      const cardId = card.cardId.trim();
      if (!cardId) return;
      const removing = itemsRef.current.some((item) => item.cardId === cardId);
      if (token) {
        if (removing) void removeWishlistCard(token, cardId).catch(() => undefined);
        else void addWishlistCards(token, [cardId]).catch(() => undefined);
      }
      const next = removing
        ? itemsRef.current.filter((item) => item.cardId !== cardId)
        : [{ ...card, cardId, savedAt: new Date().toISOString() }, ...itemsRef.current];
      itemsRef.current = next;
      setItems(next);
    },
    [token],
  );

  const value = useMemo(
    () => ({ hydrated, items, isSaved, addCard, removeCard, toggleCard }),
    [addCard, hydrated, isSaved, items, removeCard, toggleCard],
  );

  return <WishlistContext.Provider value={value}>{children}</WishlistContext.Provider>;
}

export function useWishlist(): WishlistContextValue {
  const context = useContext(WishlistContext);
  if (!context) throw new Error("useWishlist must be used inside WishlistProvider");
  return context;
}
