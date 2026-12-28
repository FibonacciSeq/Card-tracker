import type { Shop } from "../api/types";

type OpeningHours = NonNullable<Shop["hours"]>;
type Translate = (key: string, params?: Record<string, string | number>) => string;
type FormatClock = (time: string) => string;

const WEEK = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
const SHORT_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/**
 * Times are "HH:MM" on the shop's clock. `until` is null when the shop is open
 * 24/7, and `opens` is null when no day has hours.
 */
export type ShopStatus =
  | { open: true; until: string | null }
  | { open: false; opens: { inDays: number; day: number; time: string } | null };

/** The weekday (Monday is 0) and time at the shop, wherever the customer is. */
function shopClock(now: number, timeZone: string): { day: number; time: string } {
  const read = (zone?: string) =>
    new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date(now));
  let text: string;
  try {
    text = read(timeZone);
  } catch {
    // A zone this device does not know: its own clock is the best guess.
    text = read();
  }
  return {
    day: SHORT_NAMES.findIndex((name) => text.includes(name)),
    time: text.replace(/^.*?(\d\d:\d\d).*$/, "$1"),
  };
}

/** The week of a shop that closes, or null for one open 24/7: it says so, or has not set its hours. */
function closingWeek(hours: Shop["hours"]): OpeningHours | null {
  // Shops cached by an earlier version have {} when their hours are not set.
  if (!hours || Object.keys(hours).length === 0) return null;
  return hours.mon?.close === "24:00" ? null : hours;
}

export function isAlwaysOpen(shop: Pick<Shop, "hours">): boolean {
  return closingWeek(shop.hours) === null;
}

export function shopStatus(shop: Pick<Shop, "hours" | "timezone">, now: number): ShopStatus {
  const hours = closingWeek(shop.hours);
  if (!hours) return { open: true, until: null };
  const { day, time } = shopClock(now, shop.timezone);
  const on = (inDays: number) => hours[WEEK[(day + inDays + 7) % 7]];

  const yesterday = on(-1);
  if (yesterday && yesterday.close < yesterday.open && time < yesterday.close) {
    return { open: true, until: yesterday.close };
  }
  const today = on(0);
  if (today && time >= today.open && (time < today.close || today.close < today.open)) {
    return { open: true, until: today.close };
  }
  for (let inDays = 0; inDays <= 7; inDays += 1) {
    const next = on(inDays);
    if (next && (inDays > 0 || time < next.open)) {
      return { open: false, opens: { inDays, day: (day + inDays) % 7, time: next.open } };
    }
  }
  return { open: false, opens: null };
}

/** Shut, and not opening again today. */
export function isDoneForToday(status: ShopStatus): boolean {
  return !status.open && status.opens?.inDays !== 0;
}

export function describeStatus(status: ShopStatus, clock: FormatClock, t: Translate): string {
  if (status.open) {
    return status.until === null ? t("Open 24/7") : t("Open till {time}", { time: clock(status.until) });
  }
  if (!status.opens) return t("Closed for now");
  const { inDays, day, time } = status.opens;
  if (inDays === 0) return t("Opens at {time}", { time: clock(time) });
  if (inDays === 1) return t("Opens tomorrow at {time}", { time: clock(time) });
  return t("Opens {day} at {time}", { day: t(SHORT_NAMES[day]), time: clock(time) });
}

/** The usual week, Monday first. */
export function weekRows(
  shop: Pick<Shop, "hours" | "timezone">,
  now: number,
  clock: FormatClock,
  t: Translate,
): { day: string; text: string; today: boolean }[] {
  const hours = closingWeek(shop.hours);
  const today = shopClock(now, shop.timezone).day;
  return WEEK.map((key, index) => {
    const day = hours?.[key];
    return {
      day: t(DAY_NAMES[index]),
      text: !hours
        ? t("Open 24 hours")
        : day
          ? t("{open} to {close}", { open: clock(day.open), close: clock(day.close) })
          : t("Closed"),
      today: index === today,
    };
  });
}
