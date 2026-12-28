import { formatMoney, formatRemaining } from "../lib/format";
import { useLocale } from "../state/locale";
import type { SavedCardRequest } from "../state/specialOrders";
import { OrderCard } from "./OrderCard";

export function RequestCard({ request, onPress }: { request: SavedCardRequest; onPress: () => void }) {
  const { t, locale } = useLocale();
  const price = request.quote_price ?? request.target_price;
  return (
    <OrderCard
      accessibilityHint={t("Opens the special-order details")}
      detail={
        request.status === "QUOTED" && request.quote_expires_at
          ? t("Answer the quote: {time}", { time: formatRemaining(request.quote_expires_at, undefined, t) })
          : request.quantity > 1
            ? t("{count} copies", { count: request.quantity })
            : undefined
      }
      onPress={onPress}
      price={price ? formatMoney(price, locale) : undefined}
      reference={request.public_ref}
      status={request.status}
      subtitle={request.shopName}
      title={request.requested_name}
    />
  );
}
