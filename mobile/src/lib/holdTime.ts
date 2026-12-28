const OPEN = new Set(["REQUESTED", "CONFIRMED", "READY"]);

/** A request nobody confirms is released after this long. The API decides; this is for the text. */
export const REQUEST_ANSWER_DAYS = 3;

/** The shop still keeps the cards, so its next step matters to the customer. */
export function isOpenHold(status: string): boolean {
  return OPEN.has(status);
}

/**
 * When a hold ends, or null while it waits for the shop: the time starts when the
 * shop confirms. Requests saved by an earlier version still carry an end time.
 */
export function holdEnd(hold: { status: string; expires_at?: string | null }): string | null {
  return hold.status === "REQUESTED" ? null : (hold.expires_at ?? null);
}

export function hasRunOut(hold: { status: string; expires_at?: string | null }, now: number): boolean {
  const end = holdEnd(hold);
  return end !== null && new Date(end).getTime() <= now;
}
