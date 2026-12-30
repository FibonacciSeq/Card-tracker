import { useState } from "react";
import type { StaffShop } from "../../api/types";
import { ConfirmPanel } from "../../components/ConfirmPanel";
import { SaveBar } from "../../components/SaveBar";
import { currencyName, isShopCurrency, SHOP_CURRENCIES } from "../../lib/currencies";
import { useLocale } from "../../state/localeContext";
import { useSaveSettings } from "../../state/useSaveSettings";

export function CurrencyTopic({ shop }: { shop: StaffShop }) {
  const { t } = useLocale();
  const settings = useSaveSettings();
  const [chosen, setChosen] = useState(shop.currency);
  const [asking, setAsking] = useState(false);
  const codes = Object.keys(SHOP_CURRENCIES);
  if (!codes.includes(shop.currency)) codes.unshift(shop.currency);

  if (asking) {
    return (
      <ConfirmPanel
        title={t("Change the currency to {currency}?", { currency: currencyName(chosen) })}
        yes={t("Change currency")}
        no={t("Keep {currency}", { currency: shop.currency })}
        busy={settings.busy}
        error={settings.error}
        onYes={() => {
          if (isShopCurrency(chosen)) settings.save({ currency: chosen }, () => setAsking(false));
        }}
        onNo={() => {
          setChosen(shop.currency);
          setAsking(false);
        }}
        testId="currency-confirm"
      >
        {t(
          "All your card prices are converted at today's exchange rate. Changing back later uses that day's rate, so prices may not return to exactly what they are now.",
        )}
      </ConfirmPanel>
    );
  }

  return (
    <form
      className="form"
      data-testid="settings-currency"
      onSubmit={(event) => {
        event.preventDefault();
        setAsking(true);
      }}
    >
      <header>
        <h2>{t("Currency")}</h2>
        <p className="muted">{t("The currency your shop sells in. Customers see it on every price.")}</p>
      </header>
      <fieldset className="form plain" disabled={settings.locked}>
        <div className="field">
          <label htmlFor="shop-currency">{t("Shop currency")}</label>
          <select
            id="shop-currency"
            value={chosen}
            onChange={(event) => {
              settings.edited();
              setChosen(event.target.value);
            }}
          >
            {codes.map((code) => (
              <option key={code} value={code}>
                {currencyName(code)}
              </option>
            ))}
          </select>
        </div>
        <p className="hint">
          {t("Holds and quotes you already made keep the currency and price they were agreed in.")}
        </p>
      </fieldset>
      <SaveBar
        label={t("Change currency")}
        disabled={settings.locked || chosen === shop.currency}
        busy={settings.busy}
        saved={settings.saved ? t("Saved. Your prices are now in {currency}.", { currency: shop.currency }) : null}
        error={null}
      />
    </form>
  );
}
