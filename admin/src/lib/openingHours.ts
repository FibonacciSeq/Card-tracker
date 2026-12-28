import type { StaffShop } from "../api/types";

export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Day = (typeof DAYS)[number];

export const DAY_LABELS: Record<Day, string> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
};

export type DayForm = { isOpen: boolean; open: string; close: string };
export type HoursForm = { alwaysOpen: boolean; days: Record<Day, DayForm> };

type Hours = StaffShop["hours"];
type Week = NonNullable<Hours>;

const WHOLE_DAY = { open: "00:00", close: "24:00" };

/** Open 24/7. Customers also read that for a shop that has not set its hours. */
export function isAlwaysOpen(hours: Hours): boolean {
  return !hours || hours.mon?.close === WHOLE_DAY.close;
}

function eachDay<T>(value: (day: Day) => T): Record<Day, T> {
  return Object.fromEntries(DAYS.map((day) => [day, value(day)])) as Record<Day, T>;
}

/** Times stay empty until the owner enters them: a guess could be saved unnoticed. */
export function toHoursForm(hours: Hours): HoursForm {
  const week = isAlwaysOpen(hours) ? null : hours;
  return {
    alwaysOpen: Boolean(hours) && !week,
    days: eachDay((day) => {
      const saved = week?.[day];
      return {
        isOpen: week ? Boolean(saved) : day !== "sun",
        open: saved?.open ?? "",
        close: saved?.close ?? "",
      };
    }),
  };
}

export function toHours(form: HoursForm): Week {
  return eachDay((day) => {
    if (form.alwaysOpen) return WHOLE_DAY;
    const { isOpen, open, close } = form.days[day];
    return isOpen ? { open, close } : null;
  });
}

export type DayProblem = "missing" | "same" | null;

export function dayProblem(day: DayForm): DayProblem {
  if (!day.isOpen) return null;
  if (!day.open || !day.close) return "missing";
  return day.open === day.close ? "same" : null;
}

export function hoursValid(form: HoursForm): boolean {
  return form.alwaysOpen || DAYS.every((day) => dayProblem(form.days[day]) === null);
}

export function closesAfterMidnight(day: DayForm): boolean {
  return day.isOpen && dayProblem(day) === null && day.close < day.open;
}

/** The first open day with both times, which the other open days can copy. */
export function dayToCopy(form: HoursForm): Day | null {
  return DAYS.find((day) => form.days[day].isOpen && dayProblem(form.days[day]) === null) ?? null;
}

export function copyToOpenDays(form: HoursForm, from: Day): HoursForm {
  const { open, close } = form.days[from];
  return {
    ...form,
    days: eachDay((day) => (form.days[day].isOpen ? { isOpen: true, open, close } : form.days[day])),
  };
}
