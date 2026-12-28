import { useState } from "react";
import type { StaffShop } from "../../api/types";
import { SaveBar } from "../../components/SaveBar";
import { isAlwaysOpen } from "../../lib/openingHours";
import { wholeNumber } from "../../lib/wholeNumber";
import { useLocale } from "../../state/localeContext";
import { useSaveSettings } from "../../state/useSaveSettings";

export function HoldsTopic({ shop }: { shop: StaffShop }) {
  const { t } = useLocale();
  const settings = useSaveSettings();
  const [hoursText, setHoursText] = useState(String(shop.hold_hours));
  const [orders, setOrders] = useState(shop.allow_backorders);
  const [cancel, setCancel] = useState(shop.allow_customer_cancel_after_confirm);
  const hours = wholeNumber(hoursText, 1, 720);

  return (
    <form
      className="form"
      data-testid="settings-holds"
      onSubmit={(event) => {
        event.preventDefault();
        if (hours === null) return;
        settings.save({
          hold_hours: hours,
          allow_backorders: orders,
          allow_customer_cancel_after_confirm: cancel,
        });
      }}
    >
      <header>
        <h2>{t("Holds and orders")}</h2>
        <p className="muted">{t("How long you keep cards aside, and what customers can ask for.")}</p>
      </header>
      <fieldset className="form plain" disabled={settings.locked}>
        <div>
          <div className="setting-row">
            <label htmlFor="hold-hours">
              <strong>{t("Hours to collect")}</strong>
            </label>
            <input
              id="hold-hours"
              type="number"
              min={1}
              max={720}
              value={hoursText}
              aria-invalid={hours === null}
              onChange={(event) => {
                settings.edited();
                setHoursText(event.target.value);
              }}
            />
          </div>
          <p className="hint">
            {t("The time starts when you confirm the hold. A request without an answer is released after 3 days.")}{" "}
            {!isAlwaysOpen(shop.hours)
              ? t("A hold that would end while you are closed lasts until closing time on your next open day.")
              : null}
          </p>
        </div>
        <div className="rule">
          <label className="switch switch--end">
            {t("Take special orders")}
            <input
              type="checkbox"
              checked={orders}
              onChange={(event) => {
                settings.edited();
                setOrders(event.target.checked);
              }}
            />
          </label>
          <p className="hint">{t("Customers can ask you to find a card you don’t have. You answer with a price.")}</p>
        </div>
        <div className="rule">
          <label className="switch switch--end">
            {t("Let customers cancel a confirmed hold")}
            <input
              type="checkbox"
              checked={cancel}
              onChange={(event) => {
                settings.edited();
                setCancel(event.target.checked);
              }}
            />
          </label>
          <p className="hint">{t("When this is off, they have to contact you after you confirm.")}</p>
        </div>
      </fieldset>
      <SaveBar
        label={t("Save")}
        disabled={settings.locked || hours === null}
        busy={settings.busy}
        saved={settings.saved ? t("Saved.") : null}
        error={settings.error}
      />
    </form>
  );
}
