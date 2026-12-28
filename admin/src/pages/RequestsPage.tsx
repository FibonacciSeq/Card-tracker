import { useSearchParams } from "react-router-dom";
import { useCardRequests } from "../api/queries";
import type { StaffCardRequest } from "../api/types";
import { Chips } from "../components/Chips";
import { LoadMore } from "../components/LoadMore";
import { ErrorNote } from "../components/Notice";
import { OrderPanel } from "../components/OrderPanel";
import { StatusBadge } from "../components/StatusBadge";
import { Thumb } from "../components/Thumb";
import { TwoPane } from "../components/TwoPane";
import { useLocale } from "../state/localeContext";
import { useOpenItem } from "../state/useOpenItem";

/** Orders that wait for the shop come before those that wait for the customer. */
function byTurn(orders: StaffCardRequest[]): StaffCardRequest[] {
  const theirs = (order: StaffCardRequest) => Number(order.status === "QUOTED");
  return [...orders].sort((a, b) => theirs(a) - theirs(b));
}

export function RequestsPage() {
  const { t } = useLocale();
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useOpenItem();
  const filter = params.get("status") === "FINISHED" ? "FINISHED" : "OPEN";
  const list = useCardRequests(filter);
  const orders = filter === "OPEN" ? byTurn(list.data ?? []) : (list.data ?? []);
  const shown = open ? orders.find((order) => order.id === open) : orders[0];

  return (
    <TwoPane
      kind="orders"
      detailLabel={t("Chosen special order")}
      opened={open !== null}
      backLabel={t("Special orders")}
      onBack={() => setOpen(null)}
      list={
        <div className="stack">
          <header className="heading">
            <div>
              <h1>{t("Special orders")}</h1>
              <p>{t("Cards customers asked you to find.")}</p>
            </div>
          </header>
          <Chips
            label={t("Which special orders")}
            value={filter}
            onChange={(value) => setParams({ status: value }, { replace: true })}
            options={[
              { value: "OPEN", label: t("Open") },
              { value: "FINISHED", label: t("Finished") },
            ]}
          />
          <ErrorNote error={list.error} />
          <ul className="items" aria-label={t("Special orders")} data-testid="orders-list">
            {orders.map((order) => (
              <li key={order.id}>
                <button
                  type="button"
                  className="item"
                  aria-current={order.id === shown?.id}
                  onClick={() => setOpen(order.id)}
                  data-testid={`order-${order.public_ref}`}
                >
                  <Thumb
                    name={order.requested_name}
                    src={order.image_small}
                    large={order.image_normal}
                    width={44}
                    inButton
                  />
                  <span className="grow">
                    <span className="item__name">{order.requested_name}</span>
                    <span>
                      {t("{name}, {count} {count|copy|copies}", {
                        name: order.customer_name,
                        count: order.quantity,
                      })}
                    </span>
                  </span>
                  <StatusBadge kind="order" status={order.status} />
                </button>
              </li>
            ))}
          </ul>
          {!list.isPending && orders.length === 0 ? (
            <div className="empty">
              <h2>{filter === "OPEN" ? t("No open special orders") : t("Nothing finished yet")}</h2>
              <p>
                {filter === "OPEN"
                  ? t("When a customer asks for a card you don’t have, it appears here.")
                  : t("Special orders you close or turn into holds are kept here.")}
              </p>
            </div>
          ) : null}
          <LoadMore list={list} />
        </div>
      }
      detail={
        shown ? (
          <OrderPanel
            key={shown.id}
            order={shown}
            onChanged={(next) => {
              // An order that is done leaves this list.
              setOpen(next.status === "QUOTED" ? next.id : null);
            }}
          />
        ) : open !== null && !list.isPending ? (
          <p className="panel muted">{t("This special order is not in the list any more.")}</p>
        ) : null
      }
    />
  );
}
