import { formatClock, formatDateTime, formatWhen } from "../lib/format";
import { useLocale } from "./localeContext";
import { usePreferences } from "./preferencesContext";

/** Date and time texts in the clock style chosen on this device. */
export function useDateText() {
  const { locale } = useLocale();
  const { timeFormat } = usePreferences().preferences;
  const options = { locale, timeFormat };
  return {
    when: (value: string) => formatWhen(value, options),
    full: (value: string) => formatDateTime(value, options),
    clock: (time: string) => formatClock(time, options),
  };
}
