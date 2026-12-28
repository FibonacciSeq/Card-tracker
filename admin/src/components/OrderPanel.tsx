import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  useConvertCardRequest,
  useDeclineCardRequest,
  useQuoteCardRequest,
  useSettings,
  useStock,
} from "../api/queries";
import type { StaffCardRequest, StaffStock } from "../api/types";
import { cardDetails } from "../lib/cardText";
import { formatMoney } from "../lib/format";
import { toMinor, toPriceText } from "../lib/price";
import { useDebounced } from "../lib/useDebounced";
import { useLocale } from "../state/localeContext";
import { useDateText } from "../state/useDateText";
import { ContactButtons } from "./ContactButtons";
import { MoneyInput } from "./MoneyInput";
import { ErrorNote } from "./Notice";
import { StatusBadge } from "./StatusBadge";
import { Stepper } from "./Stepper";
import { Thumb } from "./Thumb";

/** One special order with the step it waits for: a price, the customer's answer, or the card itself. */
export function OrderPanel({
  order,
  onChanged,
}: {
  order: StaffCardRequest;
  onChanged?: (order: StaffCardRequest) => void;
}) {
  const [mode, setMode] = useState<"view" | "price" | "decline">("view");
  const name = order.customer_name.trim().split(/\s+/)[0] ?? order.customer_name;
  const pricing = order.status === "REQUESTED" || (order.status === "QUOTED" && mode === "price");
  const step = {
    order,
    name,
    onDone: (next: StaffCardRequest) => {
      setMode("view");
      onChanged?.(next);
    },
    onDecline: () => setMode("decline"),
  };

  return (
    <div className="panel panel--wide" data-testid="order-panel">
      {mode === "decline" ? (
        <DeclineForm {...step} onKeep={() => setMode("view")} />
      ) : pricing ? (
        <PriceForm {...step} />
      ) : order.status === "ACCEPTED" ? (
        <ConvertForm {...step} />
      ) : (
        <Answered {...step} onChangePrice={() => setMode("price")} />
      )}
    </div>
  );
}

type Step = {
  order: StaffCardRequest;
  name: string;
  onDone: (order: StaffCardRequest) => void;
  onDecline: () => void;
};

/** The card, who wants it, and the fields of the current step beside the picture. */
function OrderTop({ order, children }: { order: StaffCardRequest; children?: ReactNode }) {
  const { t, locale } = useLocale();
  const { when } = useDateText();
  return (
    <div className="order">
      <Thumb name={order.requested_name} src={order.image_normal ?? order.image_small} width={210} />
      <div className="order__head stack">
        <header>
          <h2>{order.requested_name}</h2>
          <p className="muted">{cardDetails(order)}</p>
        </header>
        <div>
          <p className="lead">
            <strong>{order.customer_name}</strong> {t("wants {count} {count|copy|copies}.", { count: order.quantity })}
          </p>
          {order.target_price ? (
            <p className="muted">
              {t("Would pay up to {price} for each.", {
                price: formatMoney(order.target_price.amount_minor, order.target_price.currency, locale),
              })}
            </p>
          ) : null}
        </div>
      </div>
      <div className="order__body stack">
        <p className="row muted">
          <StatusBadge kind="order" status={order.status} />
          <span>{order.public_ref}</span>
          <span>{t("Asked {time}", { time: when(order.created_at) })}</span>
        </p>
        {order.customer_note ? <p className="quiet-box">“{order.customer_note}”</p> : null}
        <ContactButtons name={order.customer_name} email={order.customer_email} phone={order.customer_phone} />
        {children}
      </div>
    </div>
  );
}

function Answered({ order, name, onDecline, onChangePrice }: Step & { onChangePrice: () => void }) {
  const { t } = useLocale();
  return (
    <div className="stack">
      <OrderTop order={order}>
        <Offer order={order} />
      </OrderTop>
      {order.status === "QUOTED" ? (
        <div className="finish rule">
          <p className="muted grow">{t("{name} can accept or decline. You will see the answer here.", { name })}</p>
          <div className="finish__buttons">
            <button type="button" className="btn btn--plain btn--calm" onClick={onDecline}>
              {t("Can’t get it")}
            </button>
            <button type="button" className="btn" onClick={onChangePrice}>
              {t("Change price")}
            </button>
          </div>
        </div>
      ) : null}
      {order.reservation_id ? (
        <div className="finish rule">
          <p className="muted grow">{t("The card is on hold for {name}.", { name })}</p>
          <Link className="btn btn--primary" to={`/reservations?open=${order.reservation_id}`}>
            {t("Open the hold")}
          </Link>
        </div>
      ) : null}
    </div>
  );
}

function Offer({ order }: { order: StaffCardRequest }) {
  const { t, locale } = useLocale();
  const { when } = useDateText();
  if (!order.quote_price) return null;
  const price = formatMoney(order.quote_price.amount_minor, order.quote_price.currency, locale);
  return (
    <div className="quiet-box">
      <h3>{t("Your price: {price} for each", { price })}</h3>
      {order.vendor_note ? <p>“{order.vendor_note}”</p> : null}
      {order.status === "QUOTED" && order.quote_expires_at ? (
        <p className="muted">{t("Valid until {time}", { time: when(order.quote_expires_at) })}</p>
      ) : null}
    </div>
  );
}

function PriceForm({ order, name, onDone, onDecline }: Step) {
  const { t, locale } = useLocale();
  const { data: shop } = useSettings();
  const quote = useQuoteCardRequest();
  const first = order.quote_price ?? order.target_price;
  const [price, setPrice] = useState(first ? toPriceText(first.amount_minor) : "");
  const [message, setMessage] = useState(order.vendor_note);
  const [expires, setExpires] = useState("");
  const currency = first?.currency ?? shop?.currency ?? "";
  const minor = toMinor(price);

  return (
    <form
      className="form"
      onSubmit={(event) => {
        event.preventDefault();
        if (minor === null) return;
        quote.mutate(
          {
            id: order.id,
            body: {
              quote_price_minor: minor,
              quote_expires_at: expires ? new Date(expires).toISOString() : null,
              vendor_note: message.trim(),
            },
          },
          { onSuccess: onDone },
        );
      }}
    >
      <OrderTop order={order}>
        <div className="field">
          <label htmlFor="quote-price">{t("Your price for one copy")}</label>
          <div className="row">
            <MoneyInput id="quote-price" currency={currency} value={price} onChange={setPrice} testId="quote-price" />
            {minor !== null && order.quantity > 1 && currency ? (
              <span className="muted">
                {t("{total} for all {count}", {
                  total: formatMoney(minor * order.quantity, currency, locale),
                  count: order.quantity,
                })}
              </span>
            ) : null}
          </div>
        </div>
        <div className="fields">
          <div className="field">
            <label htmlFor="quote-message">{t("Message, if you like")}</label>
            <input
              id="quote-message"
              value={message}
              maxLength={2000}
              onChange={(event) => setMessage(event.target.value)}
              placeholder={t("For example, when it could arrive")}
            />
          </div>
          <div className="field">
            <label htmlFor="quote-expires">{t("Valid until, if you like")}</label>
            <input
              id="quote-expires"
              type="datetime-local"
              value={expires}
              onChange={(event) => setExpires(event.target.value)}
            />
          </div>
        </div>
        <ErrorNote error={quote.error} />
      </OrderTop>
      <div className="finish finish--fixed rule">
        <p className="muted grow">
          {t("{name} can accept or decline. Nothing is set aside until the card is in stock.", { name })}
        </p>
        <div className="finish__buttons">
          <button type="button" className="btn btn--plain btn--calm" disabled={quote.isPending} onClick={onDecline}>
            {t("Can’t get it")}
          </button>
          <button
            type="submit"
            className="btn btn--primary btn--large"
            disabled={minor === null || quote.isPending}
            data-testid="quote-submit"
          >
            {t("Send price")}
          </button>
        </div>
      </div>
    </form>
  );
}

function DeclineForm({ order, name, onDone, onKeep }: Step & { onKeep: () => void }) {
  const { t } = useLocale();
  const decline = useDeclineCardRequest();
  const [message, setMessage] = useState("");

  return (
    <form
      className="form"
      onSubmit={(event) => {
        event.preventDefault();
        decline.mutate({ id: order.id, body: { vendor_note: message.trim() } }, { onSuccess: onDone });
      }}
    >
      <OrderTop order={order} />
      <div className="rule">
        <h3>{t("Tell {name} you can’t get this card?", { name })}</h3>
        <p className="muted">{t("This closes the special order.")}</p>
      </div>
      <div className="field">
        <label htmlFor="decline-message">{t("Message, if you like")}</label>
        <input
          id="decline-message"
          value={message}
          maxLength={2000}
          autoFocus
          onChange={(event) => setMessage(event.target.value)}
        />
      </div>
      <ErrorNote error={decline.error} />
      <div className="row">
        <button type="submit" className="btn btn--danger" disabled={decline.isPending} data-testid="decline-submit">
          {t("Close the order")}
        </button>
        <button type="button" className="btn btn--plain" onClick={onKeep}>
          {t("Keep it open")}
        </button>
      </div>
    </form>
  );
}

function ConvertForm({ order, name, onDone, onDecline }: Step) {
  const { t } = useLocale();
  const convert = useConvertCardRequest();
  const [quantity, setQuantity] = useState(order.quantity);
  // The customer typed a name instead of choosing a card, so the shop says which one it is.
  const typedName = !order.card_id;
  const [picked, setPicked] = useState<StaffStock | null>(null);

  return (
    <div className="stack">
      <OrderTop order={order}>
        <Offer order={order} />
      </OrderTop>
      <div className="setting-row">
        <p className="grow">
          <strong>{t("Once the card is in your stock, put it on hold for {name}.", { name })}</strong>
          <br />
          <span className="muted">{t("The hold uses the price in your stock, so check that it matches.")}</span>
        </p>
        <Link className="btn" to={`/stock?query=${encodeURIComponent(order.requested_name)}`}>
          {t("See it in stock")}
        </Link>
      </div>
      {typedName ? <StockPick order={order} name={name} picked={picked} onPick={setPicked} /> : null}
      {order.quantity > 1 ? (
        <div className="setting-row">
          <strong>{t("Copies to hold")}</strong>
          <Stepper
            label={t("Copies to hold")}
            value={quantity}
            min={1}
            max={order.quantity}
            disabled={convert.isPending}
            onChange={setQuantity}
          />
        </div>
      ) : null}
      <ErrorNote error={convert.error} />
      <div className="finish finish--fixed rule">
        <div className="finish__buttons">
          <button type="button" className="btn btn--plain btn--calm" disabled={convert.isPending} onClick={onDecline}>
            {t("Can’t get it")}
          </button>
          <button
            type="button"
            className="btn btn--primary btn--large"
            disabled={convert.isPending || (typedName && !picked)}
            onClick={() =>
              convert.mutate(
                { id: order.id, body: { quantity, stock_id: picked?.stock_id } },
                { onSuccess: onDone },
              )
            }
            data-testid="convert-submit"
          >
            {t("Put on hold for {name}", { name })}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Finds the ordered card in the shop's stock, in the finish, condition and language asked for. */
function StockPick({
  order,
  name,
  picked,
  onPick,
}: {
  order: StaffCardRequest;
  name: string;
  picked: StaffStock | null;
  onPick: (item: StaffStock | null) => void;
}) {
  const { t, locale } = useLocale();
  const [search, setSearch] = useState(order.requested_name);
  const stock = useStock(useDebounced(search.trim()), false);
  const matches = (stock.data ?? []).filter(
    (item) =>
      item.finish === order.finish &&
      item.condition === order.condition &&
      item.language === order.language &&
      item.available > 0,
  );

  if (picked) {
    return (
      <div className="setting-row" data-testid="order-picked">
        <div className="row grow">
          <Thumb name={picked.card.name} src={picked.card.image_small} large={picked.card.image_normal} width={62} />
          <p>
            <strong>{picked.card.name}</strong>
            <br />
            <span className="muted">
              {cardDetails({ ...picked.card, ...picked })},{" "}
              {formatMoney(picked.price.amount_minor, picked.price.currency, locale)}
            </span>
          </p>
        </div>
        <button type="button" className="btn btn--plain" onClick={() => onPick(null)}>
          {t("Another card")}
        </button>
      </div>
    );
  }
  return (
    <div className="stack">
      <div className="field">
        <label htmlFor="order-card">{t("{name} typed this card’s name. Which card in your stock is it?", { name })}</label>
        <input id="order-card" type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
      </div>
      <ErrorNote error={stock.error} />
      {stock.isSuccess && matches.length === 0 ? (
        <p className="muted" role="status">
          {t("Nothing free in your stock matches ({details}). Add the card first, or search for another name.", {
            details: cardDetails({ ...order, set_code: "", collector_number: "" }),
          })}
        </p>
      ) : null}
      {matches.length > 0 ? (
        <ul className="results">
          {matches.map((item) => (
            <li key={item.stock_id}>
              <button type="button" onClick={() => onPick(item)} data-testid="order-stock-result">
                <Thumb name={item.card.name} src={item.card.image_small} large={item.card.image_normal} width={36} inButton />
                <span>
                  <strong>{item.card.name}</strong>
                  <small className="muted">
                    {cardDetails({ ...item.card, ...item })},{" "}
                    {formatMoney(item.price.amount_minor, item.price.currency, locale)}
                  </small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
