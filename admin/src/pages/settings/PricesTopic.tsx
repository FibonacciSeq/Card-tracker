import { useState } from "react";
import { useRefreshScryfallPrices } from "../../api/queries";
import type { StaffShop } from "../../api/types";
import { MoneyInput } from "../../components/MoneyInput";
import { ErrorNote } from "../../components/Notice";
import { SaveBar } from "../../components/SaveBar";
import { toMinor, toPriceText } from "../../lib/price";
import { wholeNumber } from "../../lib/wholeNumber";
import { useLocale } from "../../state/localeContext";
import { useSaveSettings } from "../../state/useSaveSettings";

const LARGEST_MINOR = 2_147_483_647;

export function PricesTopic({ shop }: { shop: StaffShop }) {
  const { t } = useLocale();
  const settings = useSaveSettings();
  const refresh = useRefreshScryfallPrices();
  const [form, setForm] = useState({
    follow: shop.scryfall_pricing_enabled,
    minimum: toPriceText(shop.scryfall_min_price_minor),
    markup: String(shop.scryfall_markup_percent),
    rounding: String(shop.scryfall_rounding_increment),
    archiveDays: String(shop.archive_retention_days),
  });
  const minimum = toMinor(form.minimum);
  const markup = wholeNumber(form.markup, 0, 10_000);
  const rounding = wholeNumber(form.rounding, 1, 21_474_836);
  const archiveDays = wholeNumber(form.archiveDays, 0, 3650);
  const valid =
    minimum !== null && minimum <= LARGEST_MINOR && markup !== null && rounding !== null && archiveDays !== null;

  function edit(next: Partial<typeof form>) {
    settings.edited();
    setForm((current) => ({ ...current, ...next }));
  }

  const repriced = settings.saved?.repriced_stock;

  return (
    <div className="stack">
      <form
        className="form"
        data-testid="settings-prices"
        onSubmit={(event) => {
          event.preventDefault();
          if (!valid) return;
          settings.save({
            scryfall_pricing_enabled: form.follow,
            scryfall_min_price_minor: minimum,
            scryfall_markup_percent: markup,
            scryfall_rounding_increment: rounding,
            archive_retention_days: archiveDays,
          });
        }}
      >
        <header>
          <h2>{t("Prices and archive")}</h2>
          <p className="muted">{t("Set prices yourself, or let them follow the market.")}</p>
        </header>
        <fieldset className="form plain" disabled={settings.locked}>
          <div>
            <label className="switch switch--end">
              {t("Follow Scryfall market prices")}
              <input type="checkbox" checked={form.follow} onChange={(e) => edit({ follow: e.target.checked })} />
            </label>
            <p className="hint">
              {t("Prices update every night. Cards without a market price keep the price they have.")}
            </p>
          </div>
          {form.follow ? (
            <div className="stack">
              <div className="setting-row">
                <label htmlFor="price-minimum">
                  <strong>{t("Lowest price")}</strong>
                </label>
                <MoneyInput
                  id="price-minimum"
                  currency={shop.currency}
                  value={form.minimum}
                  onChange={(value) => edit({ minimum: value })}
                />
              </div>
              <div className="setting-row">
                <label htmlFor="price-markup">
                  <strong>{t("Add to the market price, in %")}</strong>
                </label>
                <input
                  id="price-markup"
                  type="number"
                  min={0}
                  max={10_000}
                  value={form.markup}
                  aria-invalid={markup === null}
                  onChange={(e) => edit({ markup: e.target.value })}
                />
              </div>
              <div className="setting-row">
                <label htmlFor="price-rounding">
                  <strong>{t("Round up to a multiple of")}</strong>
                </label>
                <input
                  id="price-rounding"
                  type="number"
                  min={1}
                  max={21_474_836}
                  value={form.rounding}
                  aria-invalid={rounding === null}
                  onChange={(e) => edit({ rounding: e.target.value })}
                />
              </div>
            </div>
          ) : null}
          <div className="rule">
            <div className="setting-row">
              <label htmlFor="archive-days">
                <strong>{t("Delete archived cards after, in days")}</strong>
              </label>
              <input
                id="archive-days"
                type="number"
                min={0}
                max={3650}
                value={form.archiveDays}
                aria-invalid={archiveDays === null}
                onChange={(e) => edit({ archiveDays: e.target.value })}
              />
            </div>
            <p className="hint">{t("0 keeps them forever. Cards on hold for a customer are never deleted.")}</p>
          </div>
        </fieldset>
        <SaveBar
          label={t("Save")}
          disabled={settings.locked || !valid}
          busy={settings.busy}
          saved={
            settings.saved
              ? typeof repriced === "number"
                ? t("Saved. {count} {count|price|prices} changed.", { count: repriced })
                : t("Saved.")
              : null
          }
          error={settings.error}
        />
      </form>

      {shop.scryfall_pricing_enabled && !settings.locked ? (
        <div className="rule stack">
          <div className="setting-row">
            <div className="grow">
              <strong>{t("Update prices now")}</strong>
              <p className="hint">{t("Uses the saved rules. It can take a minute.")}</p>
            </div>
            <button
              type="button"
              className="btn"
              disabled={refresh.isPending || settings.busy}
              onClick={() => refresh.mutate()}
              data-testid="scryfall-refresh"
            >
              {refresh.isPending ? t("Updating…") : t("Update prices")}
            </button>
          </div>
          <ErrorNote error={refresh.error} />
          <p className="good" role="status" data-testid="scryfall-refresh-result">
            {refresh.data
              ? t("{count} {count|price|prices} changed.", { count: refresh.data.repriced_stock }) +
                (refresh.data.stock_without_scryfall_prices > 0
                  ? ` ${t("{count} {count|card has|cards have} no market price and stayed the same.", {
                      count: refresh.data.stock_without_scryfall_prices,
                    })}`
                  : "")
              : null}
          </p>
        </div>
      ) : null}
    </div>
  );
}
