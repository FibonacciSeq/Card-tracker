import type { ReservationSummary, StaffCardRequest } from "../api/types";

type Translate = (key: string, params?: Record<string, string | number>) => string;

export type Job = {
  /** "hold:<id>" or "order:<id>", also used in the address of the open job. */
  key: string;
  name: string;
  task: string;
  /** Since when the customer waits, or until when the cards are held. */
  since?: string;
  until?: string;
};

const byTime = (a: string, b: string) => new Date(a).getTime() - new Date(b).getTime();

/**
 * Everything the shop can act on, most urgent first: answers people wait for,
 * then cards to put aside. Ready holds are listed apart; the next move there is
 * the customer's.
 */
export function todayJobs(
  holds: ReservationSummary[],
  orders: StaffCardRequest[],
  t: Translate,
): { now: Job[]; collecting: Job[] } {
  const answers: Job[] = [
    ...holds
      .filter((hold) => hold.status === "REQUESTED")
      .map((hold) => ({
        key: `hold:${hold.id}`,
        name: hold.customer_name,
        task: t("Wants {count} {count|card|cards}", { count: hold.copy_count }),
        since: hold.created_at,
      })),
    ...orders
      .filter((order) => order.status === "REQUESTED" || order.status === "ACCEPTED")
      .map((order) => ({
        key: `order:${order.id}`,
        name: order.customer_name,
        task: order.status === "REQUESTED" ? t("Special order to price") : t("Accepted your price"),
        since: order.status === "REQUESTED" ? order.created_at : order.updated_at,
      })),
  ].sort((a, b) => byTime(a.since, b.since));

  const held = (status: string, task: (count: number) => string): Job[] =>
    holds
      .filter((hold) => hold.status === status)
      .sort((a, b) => byTime(a.expires_at ?? a.created_at, b.expires_at ?? b.created_at))
      .map((hold) => ({
        key: `hold:${hold.id}`,
        name: hold.customer_name,
        task: task(hold.copy_count),
        until: hold.expires_at ?? undefined,
      }));

  return {
    now: [...answers, ...held("CONFIRMED", (count) => t("Put {count} {count|card|cards} aside", { count }))],
    collecting: held("READY", (count) => t("Collects {count} {count|card|cards}", { count })),
  };
}
