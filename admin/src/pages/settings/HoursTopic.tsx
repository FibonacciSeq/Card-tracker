import { useState } from "react";
import type { StaffShop } from "../../api/types";
import { Icon } from "../../components/Icon";
import { SaveBar } from "../../components/SaveBar";
import {
  closesAfterMidnight,
  copyToOpenDays,
  DAY_LABELS,
  DAYS,
  dayProblem,
  dayToCopy,
  hoursValid,
  toHours,
  toHoursForm,
  type Day,
  type DayForm,
  type HoursForm,
} from "../../lib/openingHours";
import { describeShopStatus, weekRows } from "../../lib/shopStatus";
import { useLocale } from "../../state/localeContext";
import { useDateText } from "../../state/useDateText";
import { useNow } from "../../state/useNow";
import { useSaveSettings } from "../../state/useSaveSettings";

export function HoursTopic({ shop }: { shop: StaffShop }) {
  const { t } = useLocale();
  const settings = useSaveSettings();
  const [form, setForm] = useState(() => toHoursForm(shop.hours));
  const valid = hoursValid(form);
  const copyFrom = dayToCopy(form);

  function edit(next: HoursForm) {
    settings.edited();
    setForm(next);
  }

  function editDay(day: Day, next: Partial<DayForm>) {
    edit({ ...form, days: { ...form.days, [day]: { ...form.days[day], ...next } } });
  }

  return (
    <div className="with-preview">
      <form
        className="form"
        data-testid="opening-hours"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid) settings.save({ hours: toHours(form) });
        }}
      >
        <header>
          <h2>{t("Opening hours")}</h2>
          <p className="muted">
            {t("Customers see these times on your shop page. A hold never ends while you are closed.")}
          </p>
        </header>
        <fieldset className="form plain" disabled={settings.locked}>
          <label className="switch">
            <input
              type="checkbox"
              checked={form.shown}
              onChange={(event) => edit({ ...form, shown: event.target.checked })}
            />
            {t("Show opening hours to customers")}
          </label>
          {form.shown ? (
            <ul className="hours rule">
              {DAYS.map((day) => (
                <DayRow key={day} day={day} value={form.days[day]} onChange={(next) => editDay(day, next)} />
              ))}
            </ul>
          ) : null}
        </fieldset>
        <SaveBar
          label={t("Save hours")}
          disabled={settings.locked || !valid}
          busy={settings.busy}
          saved={settings.saved ? t("Saved.") : null}
          error={settings.error}
        >
          {form.shown && copyFrom && !settings.locked ? (
            <button type="button" className="btn btn--plain" onClick={() => edit(copyToOpenDays(form, copyFrom))}>
              {t("Copy {day} to all open days", { day: t(DAY_LABELS[copyFrom]) })}
            </button>
          ) : null}
        </SaveBar>
      </form>
      <Preview shop={shop} form={form} />
    </div>
  );
}

function DayRow({ day, value, onChange }: { day: Day; value: DayForm; onChange: (next: Partial<DayForm>) => void }) {
  const { t } = useLocale();
  const name = t(DAY_LABELS[day]);
  const problem = dayProblem(value);
  const note =
    problem === "missing"
      ? t("Enter both times, or switch the day off.")
      : problem === "same"
        ? t("Opening and closing time must differ.")
        : closesAfterMidnight(value)
          ? t("Closes after midnight.")
          : null;
  const noteId = note ? `hours-${day}-note` : undefined;

  return (
    <li>
      <label className="switch switch--end">
        {name}
        <input
          type="checkbox"
          checked={value.isOpen}
          onChange={(event) => onChange({ isOpen: event.target.checked })}
        />
      </label>
      {value.isOpen ? (
        <div className="hours__times">
          <input
            type="time"
            aria-label={t("{day} opens at", { day: name })}
            aria-describedby={noteId}
            value={value.open}
            onChange={(event) => onChange({ open: event.target.value })}
          />
          <span className="muted">{t("to")}</span>
          <input
            type="time"
            aria-label={t("{day} closes at", { day: name })}
            aria-describedby={noteId}
            value={value.close}
            onChange={(event) => onChange({ close: event.target.value })}
          />
        </div>
      ) : (
        <span className="muted">{t("Closed")}</span>
      )}
      {note ? (
        <small id={noteId} className="hint hours__note">
          {note}
        </small>
      ) : null}
    </li>
  );
}

function Preview({ shop, form }: { shop: StaffShop; form: HoursForm }) {
  const { t } = useLocale();
  const { clock } = useDateText();
  const now = useNow();
  if (!hoursValid(form)) return null;
  const hours = toHours(form);
  const status = describeShopStatus(hours, shop.timezone, now, clock, t);

  return (
    <aside className="quiet-box stack" aria-label={t("What customers see")} data-testid="hours-preview">
      <p className="muted small">{t("What customers see")}</p>
      <h3 className="lead">{shop.brand_name ?? shop.name}</h3>
      {status ? (
        <>
          <p className="row">
            <Icon name="clock" size={18} />
            <strong>{status}</strong>
          </p>
          <ul className="muted small">
            {weekRows(hours, clock, t).map((row) => (
              <li key={row.day}>
                {row.day}, {row.text}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="muted">{t("Nothing about opening hours.")}</p>
      )}
    </aside>
  );
}
