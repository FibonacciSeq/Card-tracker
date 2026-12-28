import type { StockFilters } from "../api/types";

export const STOCK_COLORS = ["W", "U", "B", "R", "G", "C"] as const;
export type StockColor = (typeof STOCK_COLORS)[number];

export const COLOR_LABELS: Record<StockColor, string> = {
  W: "White",
  U: "Blue",
  B: "Black",
  R: "Red",
  G: "Green",
  C: "Colorless",
};

/** Count chips shown in the Filters button. Each selected color counts as one. */
export function countActiveFilters(filters: StockFilters): number {
  const { colors, ...single } = filters;
  return Object.values(single).filter((value) => value !== undefined && value !== "").length + (colors?.length ?? 0);
}

/**
 * Return a fresh filter object with a stable property order and sorted colors.
 * TanStack Query hashes object keys by JSON serialization, so this keeps the
 * same search from fragmenting the cache when chips are pressed in any order.
 */
export function normalizeStockFilters(filters: StockFilters): StockFilters {
  const {
    setCode,
    rarity,
    finish,
    condition,
    language,
    colors,
    cmcMin,
    cmcMax,
    typeLine,
    minPriceMinor,
    maxPriceMinor,
  } = filters;
  return {
    setCode: setCode || undefined,
    rarity: rarity || undefined,
    finish: finish || undefined,
    condition: condition || undefined,
    language: language || undefined,
    colors: colors?.length ? [...new Set(colors)].sort() : undefined,
    cmcMin: cmcMin ?? undefined,
    cmcMax: cmcMax ?? undefined,
    typeLine: typeLine || undefined,
    minPriceMinor: minPriceMinor ?? undefined,
    maxPriceMinor: maxPriceMinor ?? undefined,
  };
}

/** Accept both "1.5" and "1,5" from numeric text inputs. */
export function parseDecimal(value: string): number | undefined {
  const normalized = value.trim().replace(",", ".");
  if (!normalized) return undefined;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

export function toMinorUnits(value: number | undefined): number | undefined {
  return value === undefined ? undefined : Math.round(value * 100);
}

export function formatMinorAmount(value: number | undefined): string {
  return value === undefined ? "" : String(value / 100);
}
