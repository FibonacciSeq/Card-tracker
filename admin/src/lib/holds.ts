import type { CompleteLine, CustomerReliability, ReservationLine } from "../api/types";

type Translate = (key: string, params?: Record<string, string | number>) => string;

/** How many copies of each line were found or handed over. A line without a number is still to be checked. */
export type Picks = Record<string, number | undefined>;

export function copiesLeft(line: ReservationLine): number {
  return Math.max(line.quantity - line.completed_quantity - line.cancelled_quantity, 0);
}

/**
 * The copies a line stands for: those still open, or else those that stayed on the hold.
 * `counts` is false for a card taken off while others stayed, as the total leaves it out.
 */
export function shownCopies(line: ReservationLine, lines: ReservationLine[]): { copies: number; counts: boolean } {
  const kept = line.quantity - line.cancelled_quantity;
  if (kept > 0) return { copies: copiesLeft(line) || kept, counts: true };
  return { copies: line.quantity, counts: lines.every((other) => other.quantity === other.cancelled_quantity) };
}

export function summarize(lines: ReservationLine[], picks: Picks) {
  let copies = 0;
  let picked = 0;
  let unchecked = 0;
  let totalMinor = 0;
  for (const line of lines) {
    const left = copiesLeft(line);
    if (left === 0) continue;
    const pick = picks[line.line_id];
    copies += left;
    if (pick === undefined) unchecked += 1;
    else picked += pick;
    totalMinor += (pick ?? left) * line.unit_price.amount_minor;
  }
  return { copies, picked, unchecked, totalMinor };
}

/**
 * What to release when some cards could not be found, or nothing when all were.
 * Every open line is named: the server takes a line left out as handed over.
 */
export function missingLines(lines: ReservationLine[], picks: Picks): CompleteLine[] {
  const open = openLines(lines, picks, (left, found) => ({
    complete_quantity: 0,
    cancel_quantity: left - found,
  }));
  return open.some((line) => line.cancel_quantity > 0) ? open : [];
}

/** What was paid for; the rest goes back to stock, or stays on hold for another day. */
export function collectedLines(lines: ReservationLine[], picks: Picks, keepRest: boolean): CompleteLine[] {
  return openLines(lines, picks, (left, taken) => ({
    complete_quantity: taken,
    cancel_quantity: keepRest ? 0 : left - taken,
  }));
}

function openLines(
  lines: ReservationLine[],
  picks: Picks,
  split: (left: number, picked: number) => Omit<CompleteLine, "line_id">,
) {
  return lines
    .filter((line) => copiesLeft(line) > 0)
    .map((line) => {
      const left = copiesLeft(line);
      return { line_id: line.line_id, ...split(left, picks[line.line_id] ?? left) };
    });
}

function finishedHolds(summary: CustomerReliability): number {
  return summary.completed + summary.customer_cancelled + summary.confirmed_then_expired;
}

const RISKS: Record<string, { label: string; tone: "good" | "plain" | "risk" }> = {
  RELIABLE: { label: "Low", tone: "good" },
  SOME_CANCELLATIONS: { label: "Medium", tone: "plain" },
  FREQUENT_CANCELLATIONS: { label: "High", tone: "risk" },
};

/** How likely a hold ends without a sale, from the server's label. Always shown with the counts. */
export function cancelRisk(summary: CustomerReliability): { label: string; tone: "good" | "plain" | "risk" } {
  const known = finishedHolds(summary) > 0 ? RISKS[summary.label] : undefined;
  return known ?? { label: "Not known yet", tone: "plain" };
}

/** One plain sentence or two about earlier holds here. Only ever shown to the team. */
export function describeReliability(summary: CustomerReliability, name: string, t: Translate): string {
  // This hold itself is counted too, unless nobody proved to be its customer.
  if (summary.total === 0) return t("{name} has no account, so earlier holds can’t be shown.", { name });
  const past = finishedHolds(summary);
  if (past === 0) return t("{name} has no finished holds here in the last 30 days.", { name });
  const parts = [
    t("In the last 30 days {name} collected {completed} of {past} finished {past|hold|holds}.", {
      name,
      completed: summary.completed,
      past,
    }),
  ];
  if (summary.customer_cancelled > 0) parts.push(t("Cancelled: {count}.", { count: summary.customer_cancelled }));
  if (summary.confirmed_then_expired > 0) {
    parts.push(t("Not collected in time: {count}.", { count: summary.confirmed_then_expired }));
  }
  return parts.join(" ");
}
