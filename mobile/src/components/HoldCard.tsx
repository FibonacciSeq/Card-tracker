import type { ReservationListItem } from "../lib/accountMerge";
import { formatMoney, formatRemaining } from "../lib/format";
import { holdEnd, isOpenHold } from "../lib/holdTime";
import { useLocale } from "../state/locale";
import { OrderCard } from "./OrderCard";

export function HoldCard({ reservation, onPress }: { reservation: ReservationListItem; onPress: () => void }) {
  const { t, locale } = useLocale();
  const shop = reservation.shop as { name?: string; slug?: string };
  const end = holdEnd(reservation);
  return (
    <OrderCard
      accessibilityHint={t("Opens the reservation details")}
      detail={
        isOpenHold(reservation.status)
          ? end
            ? formatRemaining(end, undefined, t)
            : t("Time starts when the shop confirms")
          : undefined
      }
      onPress={onPress}
      price={formatMoney(reservation.total, locale)}
      reference={reservation.public_ref}
      status={reservation.status}
      title={String(shop.name ?? shop.slug ?? t("Shop"))}
    />
  );
}
