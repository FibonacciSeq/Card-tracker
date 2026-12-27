import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  type ReactNode,
} from "react";

import { addWishlistCards, getMyWishlist, removeWishlistCard } from "../api/client";
import type { StockItem } from "../api/types";
import { useAccountList, type AccountListConfig } from "./useAccountList";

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

function bySavedAt(cards: WishlistCard[]): WishlistCard[] {
  return cards.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

function parseWishlist(entries: unknown[]): WishlistCard[] {
  const byCard = new Map<string, WishlistCard>();
  for (const entry of entries) {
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
  return bySavedAt([...byCard.values()]);
}

const WISHLIST: AccountListConfig<WishlistCard> = {
  storageKey: STORAGE_KEY,
  keyOf: (card) => card.cardId,
  parseItems: parseWishlist,
  add: addWishlistCards,
  remove: removeWishlistCard,
  load: async (token, known) => {
    const savedAt = new Map(known.map((card) => [card.cardId, card.savedAt]));
    const remote = await getMyWishlist(token);
    return bySavedAt(
      remote.items.map((item) => ({
        cardId: item.card_id,
        name: item.name,
        setCode: item.set_code,
        setName: item.set_name,
        collectorNumber: item.collector_number,
        rarity: item.rarity,
        imageSmall: item.image_small ?? null,
        savedAt: savedAt.get(item.card_id) ?? item.created_at,
      })),
    );
  },
};

export function WishlistProvider({ children }: { children: ReactNode }) {
  const { hydrated, items, has: isSaved, add, remove: removeCard } = useAccountList(WISHLIST);

  const addCard = useCallback(
    (card: WishlistCardInput) => {
      const cardId = card.cardId.trim();
      if (cardId) add({ ...card, cardId, savedAt: new Date().toISOString() });
    },
    [add],
  );

  const toggleCard = useCallback(
    (card: WishlistCardInput) => {
      const cardId = card.cardId.trim();
      if (isSaved(cardId)) removeCard(cardId);
      else addCard(card);
    },
    [addCard, isSaved, removeCard],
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
