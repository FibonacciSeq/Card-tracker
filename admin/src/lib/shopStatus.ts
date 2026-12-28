import type { StaffShop } from "../api/types";
import { DAYS, DAY_LABELS, isAlwaysOpen } from "./openingHours";

type Hours = StaffShop["hours"];
type Translate = (key: string, params?: Record<string, string | number>) => string;
type Clock = (time: string) => string;

/** The weekday (Monday is 0) and time at the shop, wherever this device is. */
function shopClock(now: number, timeZone: string): { day: number; time: string } {
  const read = (zone?: string) =>
    new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      weekday: "long",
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
    day: DAYS.findIndex((day) => text.includes(DAY_LABELS[day])),
    time: text.replace(/^.*?(\d\d:\d\d).*$/, "$1"),
  };
}

/** The same words customers read. Null hours read as open 24/7. */
export function describeShopStatus(
  hours: Hours,
  timeZone: string,
  now: number,
  clock: Clock,
  t: Translate,
): string {
  if (!hours || isAlwaysOpen(hours)) return t("Open 24/7");
  const { day, time } = shopClock(now, timeZone);
  const at = (inDays: number) => DAYS[(day + inDays + 7) % 7]!;
  const openTill = (close: string) => t("Open till {time}", { time: clock(close) });

  const yesterday = hours[at(-1)];
  if (yesterday && yesterday.close < yesterday.open && time < yesterday.close) return openTill(yesterday.close);
  const today = hours[at(0)];
  if (today && time >= today.open && (time < today.close || today.close < today.open)) return openTill(today.close);

  for (let inDays = 0; inDays <= 7; inDays += 1) {
    const next = hours[at(inDays)];
    if (!next || (inDays === 0 && time >= next.open)) continue;
    const params = { time: clock(next.open), day: t(DAY_LABELS[at(inDays)]) };
    if (inDays === 0) return t("Opens at {time}", params);
    if (inDays === 1) return t("Opens tomorrow at {time}", params);
    return t("Opens {day} at {time}", params);
  }
  return t("Closed for now");
}

/** The usual week, Monday first. */
export function weekRows(hours: Hours, clock: Clock, t: Translate): { day: string; text: string }[] {
  const always = isAlwaysOpen(hours);
  return DAYS.map((key) => {
    const day = hours?.[key];
    return {
      day: t(DAY_LABELS[key]),
      text: always ? t("Open 24 hours") : day ? t("{open} to {close}", { open: clock(day.open), close: clock(day.close) }) : t("Closed"),
    };
  });
}
