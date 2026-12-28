import { THEME_OPTIONS, TIME_FORMAT_OPTIONS, type ThemePreference, type TimeFormatPreference } from "../../lib/preferences";
import { useLocale } from "../../state/localeContext";
import { usePreferences } from "../../state/preferencesContext";

export function DeviceTopic() {
  const { t } = useLocale();
  const { preferences, updatePreferences } = usePreferences();
  return (
    <div className="form" data-testid="settings-device">
      <header>
        <h2>{t("This device")}</h2>
        <p className="muted">{t("Saved straight away, and only for you on this device.")}</p>
      </header>
      <div className="fields">
        <div className="field">
          <label htmlFor="pref-theme">{t("Colours")}</label>
          <select
            id="pref-theme"
            value={preferences.theme}
            onChange={(event) => updatePreferences({ theme: event.target.value as ThemePreference })}
          >
            {THEME_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {t(option.labelKey)}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="pref-time-format">{t("Time")}</label>
          <select
            id="pref-time-format"
            value={preferences.timeFormat}
            onChange={(event) => updatePreferences({ timeFormat: event.target.value as TimeFormatPreference })}
          >
            {TIME_FORMAT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {t(option.labelKey)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <label className="switch rule">
        <input
          type="checkbox"
          checked={preferences.stockOnlyOnline}
          onChange={(event) => updatePreferences({ stockOnlyOnline: event.target.checked })}
        />
        {t("Open Stock with only the cards shown in the app")}
      </label>
    </div>
  );
}
