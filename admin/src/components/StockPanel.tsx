import { useState } from "react";
import {
  useArchiveStock,
  useConfirmStock,
  useDeleteArchivedStock,
  useRestoreStock,
  useSellStock,
  useSettings,
  useUpdateStock,
} from "../api/queries";
import type { StaffStock } from "../api/types";
import { useAuth } from "../auth/context";
import { cardDetails } from "../lib/cardText";
import { toMinor, toPriceText } from "../lib/price";
import { useLocale } from "../state/localeContext";
import { useDateText } from "../state/useDateText";
import { MoneyInput } from "./MoneyInput";
import { ErrorNote } from "./Notice";
import { Stepper } from "./Stepper";
import { Thumb } from "./Thumb";

function CardTop({ item }: { item: StaffStock }) {
  const { t } = useLocale();
  return (
    <div className="card-top">
      <Thumb name={item.card.name} src={item.card.image_normal ?? item.card.image_small} width={148} />
      <div className="stack">
        <header>
          <h2>{item.card.name}</h2>
          <p className="muted small">{item.card.set_name}</p>
          <p className="muted small">{cardDetails({ ...item.card, ...item })}</p>
        </header>
        {item.sold_30d > 0 ? <p>{t("{count} sold in 30 days", { count: item.sold_30d })}</p> : null}
        {item.restock_waiting > 0 ? (
          <p className="good" data-testid="restock-waiting">
            {t("{count} {count|person is|people are} waiting for more", { count: item.restock_waiting })}
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function StockPanel({
  item,
  count,
  onCount,
  onArchived,
  say,
}: {
  item: StaffStock;
  /** The count on screen, which may still be on its way to the server. */
  count: number;
  onCount: (value: number) => void;
  onArchived: () => void;
  say: (text: string) => void;
}) {
  const { t } = useLocale();
  const followsScryfall = useSettings().data?.scryfall_pricing_enabled === true;
  const update = useUpdateStock();
  const sell = useSellStock();
  const confirm = useConfirmStock();
  const archive = useArchiveStock();
  const [price, setPrice] = useState(toPriceText(item.price.amount_minor));
  const [selling, setSelling] = useState(false);
  const [sold, setSold] = useState(1);

  const name = item.card.name;
  const minor = toMinor(price);
  const busy = update.isPending || sell.isPending || confirm.isPending || archive.isPending;
  const saving = count !== item.on_hand;
  const free = Math.max(count - item.reserved, 0);

  return (
    <section className="panel stack" aria-label={name} data-testid="stock-panel">
      <CardTop item={item} />
      <div className="setting-row">
        <div>
          <strong>{t("Copies")}</strong>
          <p className="muted small">
            {item.reserved > 0
              ? t("{held} on hold, {free} free to sell", { held: item.reserved, free })
              : t("All free to sell")}
          </p>
        </div>
        <Stepper
          label={t("Copies of {name}", { name })}
          value={count}
          min={item.reserved}
          onChange={onCount}
          testId="stock-copies"
        />
      </div>
      <form
        className="setting-row"
        onSubmit={(event) => {
          event.preventDefault();
          if (minor === null) return;
          update.mutate(
            { id: item.stock_id, patch: { price_minor: minor } },
            {
              onSuccess: (row) =>
                say(row.keep_price && !item.keep_price ? t("Price saved. It stays until you change it.") : t("Price saved.")),
            },
          );
        }}
      >
        <label htmlFor="stock-price">
          <strong>{t("Price")}</strong>
        </label>
        <div className="row">
          <MoneyInput id="stock-price" currency={item.price.currency} value={price} onChange={setPrice} />
          <button
            type="submit"
            className="btn"
            disabled={busy || minor === null || minor === item.price.amount_minor}
          >
            {t("Save")}
          </button>
        </div>
      </form>
      {followsScryfall ? (
        <label className="switch switch--end">
          <span>
            {t("Keep my price")}
            <br />
            <span className="muted small" style={{ fontWeight: 400 }}>
              {item.keep_price ? t("Scryfall does not change it") : t("Follows Scryfall every night")}
            </span>
          </span>
          <input
            type="checkbox"
            checked={item.keep_price}
            disabled={busy}
            onChange={(event) => {
              const keep = event.target.checked;
              update.mutate(
                { id: item.stock_id, patch: { keep_price: keep } },
                {
                  onSuccess: () =>
                    say(keep ? t("This price stays until you change it.") : t("This price follows Scryfall again from the next update.")),
                },
              );
            }}
          />
        </label>
      ) : null}
      <label className="switch switch--end">
        {t("Shown in the app")}
        <input
          type="checkbox"
          checked={item.is_online}
          disabled={busy}
          onChange={(event) => {
            const shown = event.target.checked;
            update.mutate(
              { id: item.stock_id, patch: { is_online: shown } },
              {
                onSuccess: () =>
                  say(shown ? t("Customers can see this card now.") : t("This card is hidden from the app.")),
              },
            );
          }}
        />
      </label>

      <div className="setting-row rule">
        <div>
          <strong>{t("Sold at the counter")}</strong>
          <p className="muted small">{t("Takes copies out of stock")}</p>
        </div>
        {selling ? null : (
          <button type="button" className="btn" disabled={busy || free === 0} onClick={() => setSelling(true)}>
            {t("Record a sale")}
          </button>
        )}
      </div>
      {selling ? (
        <div className="setting-row">
          <Stepper label={t("Copies sold")} value={Math.min(sold, Math.max(free, 1))} min={1} max={free} onChange={setSold} />
          <div className="row">
            <button type="button" className="btn btn--plain btn--calm" onClick={() => setSelling(false)}>
              {t("Cancel")}
            </button>
            <button
              type="button"
              className="btn btn--primary"
              disabled={busy || saving || free === 0}
              onClick={() =>
                sell.mutate(
                  { id: item.stock_id, quantity: Math.min(sold, free) },
                  {
                    onSuccess: (row) => {
                      setSelling(false);
                      setSold(1);
                      say(t("Sale saved."));
                      if (row.archived_at) onArchived();
                    },
                  },
                )
              }
            >
              {t("Sold {count}", { count: Math.min(sold, free) })}
            </button>
          </div>
        </div>
      ) : null}
      <ErrorNote error={update.error ?? sell.error ?? confirm.error ?? archive.error} />
      <div className="row row--apart">
        <button
          type="button"
          className="btn btn--plain"
          disabled={busy || saving}
          onClick={() =>
            confirm.mutate(item.stock_id, { onSuccess: () => say(t("{name} is counted.", { name })) })
          }
          data-testid="stock-confirm"
        >
          {t("The count is correct")}
        </button>
        <button
          type="button"
          className="btn btn--plain btn--calm"
          disabled={busy || saving}
          onClick={() =>
            archive.mutate(item.stock_id, {
              onSuccess: () => {
                say(t("{name} is in the archive.", { name }));
                onArchived();
              },
            })
          }
          data-testid="stock-archive"
        >
          {t("Archive card")}
        </button>
      </div>
    </section>
  );
}

/** A card out of sale: it can come back, or go for good. */
export function ArchivedPanel({
  item,
  onDone,
  say,
}: {
  item: StaffStock;
  onDone: () => void;
  say: (text: string) => void;
}) {
  const { t } = useLocale();
  const { when } = useDateText();
  const isOwner = useAuth().session?.me.role === "owner";
  const restore = useRestoreStock();
  const remove = useDeleteArchivedStock();
  const [copies, setCopies] = useState(Math.max(item.on_hand, 1));
  const [deleting, setDeleting] = useState(false);
  const name = item.card.name;
  const busy = restore.isPending || remove.isPending;

  return (
    <section className="panel stack" aria-label={name} data-testid="archived-panel">
      <CardTop item={item} />
      {item.archived_at ? (
        <p className="muted">{t("In the archive since {time}. Customers can’t see it.", { time: when(item.archived_at) })}</p>
      ) : null}
      <div className="setting-row">
        <strong>{t("Copies")}</strong>
        <Stepper
          label={t("Copies of {name}", { name })}
          value={copies}
          min={Math.max(item.reserved, 1)}
          disabled={busy}
          onChange={setCopies}
        />
      </div>
      <ErrorNote error={restore.error ?? remove.error} />
      <button
        type="button"
        className="btn btn--primary btn--large"
        disabled={busy}
        onClick={() =>
          restore.mutate(
            { id: item.stock_id, quantity: copies === item.on_hand ? undefined : copies },
            {
              onSuccess: () => {
                say(t("{name} is back in stock.", { name }));
                onDone();
              },
            },
          )
        }
        data-testid="stock-restore"
      >
        {t("Put back in stock")}
      </button>
      {isOwner && !deleting ? (
        <button
          type="button"
          className="btn btn--plain btn--calm"
          disabled={busy}
          onClick={() => setDeleting(true)}
          data-testid="stock-delete"
        >
          {t("Delete for good")}
        </button>
      ) : null}
      {deleting ? (
        <div className="stack rule">
          <p>{t("Delete this card for good? It can’t be undone. Past holds keep their record.")}</p>
          <div className="row">
            <button
              type="button"
              className="btn btn--danger"
              disabled={busy}
              onClick={() =>
                remove.mutate(item.stock_id, {
                  onSuccess: () => {
                    say(t("{name} is deleted.", { name }));
                    onDone();
                  },
                })
              }
              data-testid="stock-delete-yes"
            >
              {t("Delete for good")}
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => setDeleting(false)}>
              {t("Keep it")}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
