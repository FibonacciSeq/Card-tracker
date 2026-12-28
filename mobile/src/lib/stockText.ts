import { titleCase } from "./format";
import type { TranslationParams } from "./locale";

type Translate = (key: string, params?: TranslationParams) => string;

/** How much a shop has is its own business; customers see whether it has any. */
export function stockText(available: number, t: Translate): string {
  if (available <= 0) return t("Sold out");
  return available === 1 ? t("Last one") : t("In stock");
}

/** Which copy it is, for example "Foil, NM, EN". */
export function copyText(copy: { finish: string; condition: string; language: string }, t: Translate): string {
  return [t(titleCase(copy.finish)), t(copy.condition), copy.language.toUpperCase()].join(", ");
}

/** Which print it is, for example "FRA #40". Either part can be missing. */
export function printText(card: { set_code?: string | null; collector_number?: string | null }): string {
  return [card.set_code?.toUpperCase(), card.collector_number ? `#${card.collector_number}` : ""]
    .filter(Boolean)
    .join(" ");
}
