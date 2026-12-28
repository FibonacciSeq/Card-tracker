type Line = { quantity: number; cancelled_quantity: number };

/**
 * How many copies a line stands for, and how many the shop took off the hold.
 * `counts` is false for a card taken off while others stayed, as the total
 * leaves it out. When nothing stayed, the hold shows what was asked for.
 */
export function holdLine(line: Line, lines: Line[]): { copies: number; takenOff: number; counts: boolean } {
  if (lines.every((other) => other.quantity === other.cancelled_quantity)) {
    return { copies: line.quantity, takenOff: 0, counts: true };
  }
  const kept = line.quantity - line.cancelled_quantity;
  return { copies: kept || line.quantity, takenOff: line.cancelled_quantity, counts: kept > 0 };
}
