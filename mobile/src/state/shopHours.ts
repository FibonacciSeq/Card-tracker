import { formatClock } from "../lib/format";
import { describeStatus, shopStatus } from "../lib/openingHours";
import { useNow } from "../lib/useNow";
import { useLocale } from "./locale";
import { usePreferences } from "./preferences";

/** "Open till 20:00" or "Open 24/7" for a shop, or nothing while the shop is not known. */
export function useShopHours() {
  const now = useNow();
  const { t, locale } = useLocale();
  const { preferences } = usePreferences();
  return (shop?: Parameters<typeof shopStatus>[0]) => {
    if (!shop) return undefined;
    const clock = (time: string) => formatClock(time, { locale, timeFormat: preferences.timeFormat });
    return describeStatus(shopStatus(shop, now), clock, t);
  };
}
