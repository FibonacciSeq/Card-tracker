import type { Reservation, ShopCardMatches } from "../api/types";
import type { WishlistCard } from "../state/wishlist";
import { readShop, type ReservationListItem } from "./accountMerge";
import { hasRunOut, holdEnd, isOpenHold } from "./holdTime";

/** The API accepts at most this many cards per request. */
export const MAX_MATCHED_CARDS = 200;

type DirectoryShop = { slug: string; name: string; brand_name?: string | null };

export type HeldShop = { key: string; slug: string; name: string; holds: ReservationListItem[] };
export type WantedCard = { card: WishlistCard; stockId: string };
export type WantedShop<S> = { shop: S; cards: WantedCard[] };
export type CloseShop<S> = { shop: S; reason: "favorite" | "visited" };

/**
 * The home screen, arranged by what each shop has for this customer and never
 * by how big or busy the shop is. Every shop is in exactly one group. Shops done
 * for today come last in the groups where nothing is waiting for the customer.
 */
export type HomeShops<S> = {
  /** Largest: the shop is keeping cards for the customer. */
  held: HeldShop[];
  /** Large: it has cards from the wishlist. */
  wanted: WantedShop<S>[];
  /** Medium: a favorite, or a shop the customer has reserved at. */
  close: CloseShop<S>[];
  /** Small: every other shop, in directory order. */
  others: S[];
  pastHolds: ReservationListItem[];
  /** Nothing saved or reserved yet, so the screen explains how to start. */
  firstVisit: boolean;
};

export function shopName(shop: DirectoryShop): string {
  return shop.brand_name || shop.name;
}

function isActive(hold: ReservationListItem, now: number): boolean {
  return isOpenHold(hold.status) && !hasRunOut(hold, now);
}

function endTime(hold: ReservationListItem): number {
  const end = holdEnd(hold);
  return end ? new Date(end).getTime() : Number.MAX_SAFE_INTEGER;
}

/** Ready cards first, then the hold that runs out soonest, then those with no end yet. */
function byUrgency(a: ReservationListItem, b: ReservationListItem): number {
  return (
    Number(b.status === "READY") - Number(a.status === "READY") ||
    endTime(a) - endTime(b)
  );
}

export function arrangeHome<S extends DirectoryShop>({
  shops,
  reservations,
  wishlist,
  matches,
  isFavorite,
  isDoneForToday,
  now,
}: {
  shops: S[];
  reservations: ReservationListItem[];
  wishlist: WishlistCard[];
  matches: ShopCardMatches[];
  isFavorite: (slug: string) => boolean;
  isDoneForToday: (shop: S) => boolean;
  now: number;
}): HomeShops<S> {
  const directory = new Map(shops.map((shop) => [shop.slug, shop]));
  const active = reservations.filter((hold) => isActive(hold, now)).sort(byUrgency);

  // A shop can leave the directory while it still keeps cards, so these are
  // built from the holds and only named from the directory.
  const held = new Map<string, HeldShop>();
  for (const hold of active) {
    const saved = readShop(hold.shop);
    const key = saved.slug || hold.id;
    const entry = held.get(key);
    if (entry) {
      entry.holds.push(hold);
      continue;
    }
    const listed = directory.get(saved.slug);
    held.set(key, { key, slug: saved.slug, name: listed ? shopName(listed) : saved.name, holds: [hold] });
  }

  const cards = new Map(wishlist.map((card) => [card.cardId, card]));
  const matched = new Map(matches.map((match) => [match.slug, match.cards]));
  const visited = new Set(reservations.map((hold) => readShop(hold.shop).slug));

  const wanted: WantedShop<S>[] = [];
  const favorites: CloseShop<S>[] = [];
  const reservedAt: CloseShop<S>[] = [];
  const others: S[] = [];
  for (const shop of shops) {
    if (held.has(shop.slug)) continue;
    // An answer for an older wishlist can still be on screen while it reloads.
    const found = (matched.get(shop.slug) ?? []).flatMap(({ card_id, stock_id }) => {
      const card = cards.get(card_id);
      return card ? [{ card, stockId: stock_id }] : [];
    });
    if (found.length > 0) wanted.push({ shop, cards: found });
    else if (isFavorite(shop.slug)) favorites.push({ shop, reason: "favorite" });
    else if (visited.has(shop.slug)) reservedAt.push({ shop, reason: "visited" });
    else others.push(shop);
  }

  const openFirst = (a: S, b: S) => Number(isDoneForToday(a)) - Number(isDoneForToday(b));
  return {
    held: [...held.values()],
    wanted: wanted.sort((a, b) => b.cards.length - a.cards.length),
    close: [...favorites, ...reservedAt].sort((a, b) => openFirst(a.shop, b.shop)),
    others: others.sort(openFirst),
    pastHolds: reservations.filter((hold) => !isActive(hold, now)),
    firstVisit: wishlist.length === 0 && reservations.length === 0,
  };
}

export type WishlistPlace<S> = {
  card: WishlistCard;
  /** Every shop that has the card now, with the copy to open there. */
  places: { shop: S; stockId: string }[];
};

/** Where each wishlist card can be found now; those in stock come first. */
export function wishlistPlaces<S extends DirectoryShop>(
  wishlist: WishlistCard[],
  shops: S[],
  matches: ShopCardMatches[],
): WishlistPlace<S>[] {
  const directory = new Map(shops.map((shop) => [shop.slug, shop]));
  return wishlist
    .map((card) => ({
      card,
      places: matches.flatMap((match) => {
        const shop = directory.get(match.slug);
        const copy = match.cards.find((entry) => entry.card_id === card.cardId);
        return shop && copy ? [{ shop, stockId: copy.stock_id }] : [];
      }),
    }))
    .sort((a, b) => Number(b.places.length > 0) - Number(a.places.length > 0));
}

/** Copies still to collect. */
export function cardsToCollect(lines: Reservation["lines"]): number {
  return lines.reduce(
    (sum, line) => sum + Math.max(0, line.quantity - line.completed_quantity - line.cancelled_quantity),
    0,
  );
}

/** What the shop is doing with the cards. The count is 0 until it is loaded. */
export function holdHeadline(status: string, count: number): string {
  if (status === "REQUESTED") return "Waiting for the shop to confirm.";
  const ready = status === "READY";
  if (count === 1) return ready ? "Your card is ready." : "Your card is set aside.";
  if (count === 0) return ready ? "Your cards are ready." : "Your cards are set aside.";
  return ready ? "Your {count} cards are ready." : "Your {count} cards are set aside.";
}
