type TimeFormatPreference = "auto" | "12h" | "24h";

type DateTimeFormatOptions = {
  locale?: string;
  timeFormat?: TimeFormatPreference;
};

function hourCycleFor(timeFormat: TimeFormatPreference | undefined): "h12" | "h23" | undefined {
  if (timeFormat === "12h") return "h12";
  if (timeFormat === "24h") return "h23";
  return undefined;
}

export function formatMoney(amountMinor: number, currency: string, locale?: string): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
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

type Translator = (key: string, params?: Record<string, string | number>) => string;

/** English interpolation for callers without a locale translator. */
export const interpolateEnglish: Translator = (key, params) =>
  params ? key.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? `{${name}}`)) : key;

const english: Translator = interpolateEnglish;

/** What the clock on a reservation means: time to answer a request, or time left on a confirmed hold. */
export function describeHold(
  hold: { expires_at?: string | null; confirm_by?: string | null },
  t: Translator = english,
): { label: string; overdue: boolean } {
  if (hold.expires_at) return describeRemaining(hold.expires_at, t);
  if (!hold.confirm_by) return { label: "—", overdue: false };
  const { label, overdue } = describeRemaining(hold.confirm_by, t);
  return { label: overdue ? label : t("{time} to confirm", { time: label }), overdue };
}

/** Human countdown used on reservation holds. Negative values mean overdue. */
export function describeRemaining(expiresAt: string, t: Translator = english): { label: string; overdue: boolean } {
  const ms = new Date(expiresAt).getTime() - Date.now();
  const overdue = ms <= 0;
  const minutes = Math.round(Math.abs(ms) / 60_000);
  const hours = Math.floor(minutes / 60);
  const label =
    hours >= 1
      ? t("{hours}h {minutes}m", { hours, minutes: minutes % 60 })
      : t("{count}m", { count: Math.max(minutes, 1) });
  return { label: overdue ? t("expired {time} ago", { time: label }) : t("{time} left", { time: label }), overdue };
}

export function percent(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.round((part / whole) * 100);
}
