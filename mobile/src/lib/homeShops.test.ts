import { describe, expect, it } from "vitest";

import type { Reservation, ShopCardMatches } from "../api/types";
import type { WishlistCard } from "../state/wishlist";
import type { ReservationListItem } from "./accountMerge";
import { arrangeHome, cardsToCollect, holdHeadline, shopName, wishlistPlaces } from "./homeShops";

const NOW = Date.parse("2026-12-28T12:00:00Z");
const shop = (slug: string, brand_name: string | null = null) => ({ slug, name: slug.toUpperCase(), brand_name });
const SHOPS = [shop("alfa"), shop("bolt", "Bolt Shop"), shop("cedar"), shop("delta"), shop("echo")];

function hold(
  id: string,
  slug: string,
  status = "READY",
  expires_at = "2026-12-29T12:00:00Z",
): ReservationListItem {
  return {
    id,
    public_ref: id,
    status,
    expires_at,
    created_at: "2026-12-27T12:00:00Z",
    total: { amount_minor: 100, currency: "RSD" },
    shop: slug ? { slug, name: `Saved ${slug}` } : null,
  };
}

function card(cardId: string): WishlistCard {
  return { cardId, name: cardId, setCode: "", setName: "", collectorNumber: "", rarity: "", savedAt: "" };
}

function match(slug: string, ...ids: string[]): ShopCardMatches {
  return { slug, cards: ids.map((id) => ({ card_id: id, stock_id: `${slug}-${id}` })) };
}

function arrange(options: Partial<Parameters<typeof arrangeHome<(typeof SHOPS)[number]>>[0]> = {}) {
  return arrangeHome({
    shops: SHOPS,
    reservations: [],
    wishlist: [],
    matches: [],
    isFavorite: () => false,
    isDoneForToday: () => false,
    now: NOW,
    ...options,
  });
}

describe("home shops", () => {
  it("lists every shop the same on a first visit", () => {
    const home = arrange();
    expect(home).toEqual({ held: [], wanted: [], close: [], others: SHOPS, pastHolds: [], firstVisit: true });
  });

  it("puts each shop in one group, by the strongest reason", () => {
    const home = arrange({
      reservations: [hold("h1", "bolt"), hold("h2", "delta", "COMPLETED"), hold("h3", "alfa", "CANCELLED")],
      wishlist: [card("c1"), card("c2")],
      matches: [match("bolt", "c1"), match("alfa", "c2")],
      isFavorite: (slug) => ["alfa", "bolt", "echo"].includes(slug),
    });
    expect(home.held.map((row) => [row.slug, row.name])).toEqual([["bolt", "Bolt Shop"]]);
    expect(home.wanted).toEqual([{ shop: SHOPS[0], cards: [{ card: card("c2"), stockId: "alfa-c2" }] }]);
    expect(home.close.map((row) => [row.shop.slug, row.reason])).toEqual([
      ["echo", "favorite"],
      ["delta", "visited"],
    ]);
    expect(home.others.map((row) => row.slug)).toEqual(["cedar"]);
    expect(home.pastHolds.map((row) => row.id)).toEqual(["h2", "h3"]);
    expect(home.firstVisit).toBe(false);
  });

  it("shows the shop with most wanted cards first and skips cards no longer wanted", () => {
    const home = arrange({
      wishlist: [card("c1"), card("c2")],
      matches: [match("alfa", "c1"), match("cedar", "c1", "c2"), match("delta", "removed")],
    });
    expect(home.wanted.map((row) => row.shop.slug)).toEqual(["cedar", "alfa"]);
    expect(home.others.map((row) => row.slug)).toEqual(["bolt", "delta", "echo"]);
  });

  it("puts shops that are done for today last, unless they have something for the customer", () => {
    const home = arrange({
      reservations: [hold("h1", "bolt", "COMPLETED")],
      wishlist: [card("c1")],
      matches: [match("alfa", "c1")],
      isFavorite: (slug) => slug === "cedar",
      isDoneForToday: (row) => ["alfa", "cedar", "delta"].includes(row.slug),
    });
    expect(home.wanted.map((row) => row.shop.slug)).toEqual(["alfa"]);
    expect(home.close.map((row) => row.shop.slug)).toEqual(["bolt", "cedar"]);
    expect(home.others.map((row) => row.slug)).toEqual(["echo", "delta"]);
  });

  it("orders holds by what to collect first and groups them by shop", () => {
    const home = arrange({
      reservations: [
        hold("later", "bolt", "READY", "2026-12-31T12:00:00Z"),
        hold("asked", "cedar", "REQUESTED", "2026-12-28T11:00:00Z"),
        hold("sooner", "gone", "READY", "2026-12-29T12:00:00Z"),
        hold("second", "bolt", "CONFIRMED"),
        hold("unnamed", "", "CONFIRMED", "2026-12-30T12:00:00Z"),
        hold("lapsed", "alfa", "READY", "2026-12-28T12:00:00Z"),
      ],
    });
    expect(home.held.map((row) => [row.key, row.name, row.holds.map((entry) => entry.id)])).toEqual([
      ["gone", "Saved gone", ["sooner"]],
      ["bolt", "Bolt Shop", ["later", "second"]],
      ["unnamed", "Shop", ["unnamed"]],
      ["cedar", "CEDAR", ["asked"]],
    ]);
    expect(home.pastHolds.map((row) => row.id)).toEqual(["lapsed"]);
  });

  it("says where each wishlist card is, with those in stock first", () => {
    const places = wishlistPlaces(
      [card("c1"), card("c2"), card("c3")],
      SHOPS,
      [match("alfa", "c2"), match("bolt", "c2", "c3"), match("unlisted", "c1")],
    );
    expect(places.map((row) => [row.card.cardId, row.places.map((place) => place.shop.slug)])).toEqual([
      ["c2", ["alfa", "bolt"]],
      ["c3", ["bolt"]],
      ["c1", []],
    ]);
  });

  it("uses the shop's brand name when it has one", () => {
    expect([shopName(SHOPS[0]), shopName(SHOPS[1])]).toEqual(["ALFA", "Bolt Shop"]);
  });

  it("counts the copies still to collect", () => {
    const line = (quantity: number, completed_quantity = 0, cancelled_quantity = 0) =>
      ({ quantity, completed_quantity, cancelled_quantity }) as Reservation["lines"][number];
    expect(cardsToCollect([])).toBe(0);
    expect(cardsToCollect([line(2), line(3, 1, 1), line(1, 1)])).toBe(3);
  });

  it("says what the shop is doing with the cards", () => {
    expect(holdHeadline("REQUESTED", 2)).toBe("Waiting for the shop to confirm.");
    expect([0, 1, 3].map((count) => holdHeadline("READY", count))).toEqual([
      "Your cards are ready.",
      "Your card is ready.",
      "Your {count} cards are ready.",
    ]);
    expect([0, 1, 3].map((count) => holdHeadline("CONFIRMED", count))).toEqual([
      "Your cards are set aside.",
      "Your card is set aside.",
      "Your {count} cards are set aside.",
    ]);
  });
});
