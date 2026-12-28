type TimeFormatPreference = "auto" | "12h" | "24h";

type DateTimeFormatOptions = {
  locale?: string;
  timeFormat?: TimeFormatPreference;
};

function hourCycleFor(timeFormat: TimeFormatPreference | undefined): "h12" | "h23" {
  if (timeFormat === "12h") return "h12";
  if (timeFormat === "24h") return "h23";
  // The texts are in English everywhere, but the clock follows this device.
  const own = new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions().hourCycle;
  return own === "h12" || own === "h11" ? "h12" : "h23";
}

/** Whole amounts go without decimals, as in the customer app: "RSD 90". */
export function formatMoney(amountMinor: number, currency: string, locale?: string): string {
  const digits = amountMinor % 100 === 0 ? 0 : 2;
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amountMinor / 100);
}

export function formatDateTime(value: string | Date, options: DateTimeFormatOptions = {}): string {
  const date = typeof value === "string" ? new Date(value) : value;
  return new Intl.DateTimeFormat(options.locale, {
    dateStyle: "medium",
    timeStyle: "short",
    hourCycle: hourCycleFor(options.timeFormat),
  }).format(date);
}

const DAY_MS = 86_400_000;

/** As short as stays clear: "10:30" today, "Mon 10:30" this week, else "24 Dec, 10:30". */
export function formatWhen(value: string | Date, options: DateTimeFormatOptions = {}, now = new Date()): string {
  const date = typeof value === "string" ? new Date(value) : value;
  const show = (format: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(options.locale, format).format(date);
  const time = show({ timeStyle: "short", hourCycle: hourCycleFor(options.timeFormat) });
  if (date.toDateString() === now.toDateString()) return time;
  if (Math.abs(date.getTime() - now.getTime()) < 6 * DAY_MS) return `${show({ weekday: "short" })} ${time}`;
  return `${show({ day: "numeric", month: "short" })}, ${time}`;
}

/** A "HH:MM" time on the shop's clock, in the chosen 12-hour or 24-hour style. */
export function formatClock(time: string, options: DateTimeFormatOptions = {}): string {
  const [hours, minutes] = time.split(":").map(Number);
  return new Intl.DateTimeFormat(options.locale, {
    timeStyle: "short",
    hourCycle: hourCycleFor(options.timeFormat),
  }).format(new Date(2000, 0, 1, hours, minutes));
}
