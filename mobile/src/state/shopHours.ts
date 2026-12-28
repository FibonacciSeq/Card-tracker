import { formatClock } from "../lib/format";
import { describeStatus, shopStatus } from "../lib/openingHours";
import { useNow } from "../lib/useNow";
import { useLocale } from "./locale";
import { usePreferences } from "./preferences";

/** "Open till 20:00" for a shop, or nothing when it has not set its hours. */
export function useShopHours() {
  const now = useNow();
  const { t, locale } = useLocale();
  const { preferences } = usePreferences();
  return (shop?: Parameters<typeof shopStatus>[0]) => {
    const status = shop && shopStatus(shop, now);
    const clock = (time: string) => formatClock(time, { locale, timeFormat: preferences.timeFormat });
    return status ? describeStatus(status, clock, t) : undefined;
  };
}
