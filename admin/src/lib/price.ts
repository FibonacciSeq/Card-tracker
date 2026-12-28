/** The amount for a price field: "650", or "12.50" when there are decimals. */
export function toPriceText(minor: number): string {
  return minor % 100 === 0 ? String(minor / 100) : (minor / 100).toFixed(2);
}

/** Null when the field is empty or not a price. */
export function toMinor(text: string): number | null {
  const minor = Math.round(Number(text) * 100);
  return text.trim() !== "" && Number.isFinite(minor) && minor >= 0 ? minor : null;
}
