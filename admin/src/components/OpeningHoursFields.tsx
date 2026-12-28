import {
  closesAfterMidnight,
  copyToOpenDays,
  DAY_LABELS,
  DAYS,
  dayProblem,
  dayToCopy,
  type Day,
  type DayForm,
  type HoursForm,
} from "../lib/openingHours";
import { useLocale } from "../state/localeContext";

/** The shop's usual week, part of the settings form. */
export function OpeningHoursFields({
  value,
  timezone,
  onChange,
}: {
  value: HoursForm;
  timezone: string;
  onChange: (next: HoursForm) => void;
}) {
  const { t } = useLocale();
  const copyFrom = dayToCopy(value);

  function patchDay(day: Day, next: Partial<DayForm>) {
    onChange({ ...value, days: { ...value.days, [day]: { ...value.days[day], ...next } } });
  }

  return (
    <fieldset data-testid="opening-hours">
      <legend>{t("Opening hours")}</legend>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={value.shown}
          onChange={(event) => onChange({ ...value, shown: event.target.checked })}
        />
        {t("Show opening hours to customers")}
      </label>
      <p className="hint">
        {t("Customers see when you are open or open next. Times are in your shop's time zone, {timezone}.", {
          timezone: timezone.replace(/_/g, " "),
        })}
      </p>
      {value.shown ? (
        <>
          <ul className="hours">
            {DAYS.map((day) => {
              const row = value.days[day];
              const name = t(DAY_LABELS[day]);
              const problem = dayProblem(row);
              const note =
                problem === "missing"
                  ? t("Enter both times, or untick the day if you are closed.")
                  : problem === "same"
                    ? t("Opening and closing time must differ.")
                    : closesAfterMidnight(row)
                      ? t("Closes after midnight.")
                      : null;
              return (
                <li key={day} className="hours__day">
                  <label className="checkbox">
                    <input
                      type="checkbox"
                      checked={row.isOpen}
                      onChange={(event) => patchDay(day, { isOpen: event.target.checked })}
                    />
                    {name}
                  </label>
                  {row.isOpen ? (
                    <div className="hours__times">
                      <input
                        type="time"
                        aria-label={t("{day} opens at", { day: name })}
                        aria-describedby={note ? `hours-${day}-note` : undefined}
                        value={row.open}
                        onChange={(event) => patchDay(day, { open: event.target.value })}
                      />
                      <span className="muted">{t("to")}</span>
                      <input
                        type="time"
                        aria-label={t("{day} closes at", { day: name })}
                        aria-describedby={note ? `hours-${day}-note` : undefined}
                        value={row.close}
                        onChange={(event) => patchDay(day, { close: event.target.value })}
                      />
                    </div>
                  ) : (
                    <span className="muted">{t("Closed")}</span>
                  )}
                  {note ? (
                    <small id={`hours-${day}-note`} className="hint hours__note">
                      {note}
                    </small>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <div className="field">
            <button
              type="button"
              className="btn"
              disabled={copyFrom === null}
              onClick={() => copyFrom && onChange(copyToOpenDays(value, copyFrom))}
            >
              {copyFrom
                ? t("Use {day}'s times for every open day", { day: t(DAY_LABELS[copyFrom]) })
                : t("Use the same times for every open day")}
            </button>
          </div>
        </>
      ) : null}
    </fieldset>
  );
}
