import type { Shop } from "../api/types";

type OpeningHours = NonNullable<Shop["hours"]>;
type Translate = (key: string, params?: Record<string, string | number>) => string;
type FormatClock = (time: string) => string;

const WEEK = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
const SHORT_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** Times are "HH:MM" on the shop's clock. `opens` is null when no day has hours. */
export type ShopStatus =
  | { open: true; until: string }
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

function isSet(hours: Shop["hours"]): hours is OpeningHours {
  // Shops cached by an earlier version have {}, which said nothing either.
  return Boolean(hours) && Object.keys(hours as OpeningHours).length > 0;
}

/** Null when the shop has not set its hours. */
export function shopStatus(shop: Pick<Shop, "hours" | "timezone">, now: number): ShopStatus | null {
  const { hours } = shop;
  if (!isSet(hours)) return null;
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

/** Shut, and not opening again today. A shop without hours is not called closed. */
export function isDoneForToday(status: ShopStatus | null): boolean {
  return status !== null && !status.open && status.opens?.inDays !== 0;
}

export function describeStatus(status: ShopStatus, clock: FormatClock, t: Translate): string {
  if (status.open) return t("Open till {time}", { time: clock(status.until) });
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
  const { hours } = shop;
  if (!isSet(hours)) return [];
  const today = shopClock(now, shop.timezone).day;
  return WEEK.map((key, index) => {
    const day = hours[key];
    return {
      day: t(DAY_NAMES[index]),
      text: day
        ? t("{open} to {close}", { open: clock(day.open), close: clock(day.close) })
        : t("Closed"),
      today: index === today,
    };
  });
}
