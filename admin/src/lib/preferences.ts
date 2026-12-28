export type ThemePreference = "system" | "light" | "dark";
export type TimeFormatPreference = "auto" | "12h" | "24h";

export type AdminPreferences = {
  theme: ThemePreference;
  timeFormat: TimeFormatPreference;
  stockOnlyOnline: boolean;
};

export const DEFAULT_ADMIN_PREFERENCES: AdminPreferences = {
  theme: "system",
  timeFormat: "auto",
  stockOnlyOnline: false,
};

export const THEME_OPTIONS: { value: ThemePreference; labelKey: string }[] = [
  { value: "system", labelKey: "System" },
  { value: "light", labelKey: "Light" },
  { value: "dark", labelKey: "Dark" },
];

export const TIME_FORMAT_OPTIONS: { value: TimeFormatPreference; labelKey: string }[] = [
  { value: "auto", labelKey: "Automatic" },
  { value: "12h", labelKey: "12-hour" },
  { value: "24h", labelKey: "24-hour" },
];

function isTheme(value: unknown): value is ThemePreference {
  return value === "system" || value === "light" || value === "dark";
}

function isTimeFormat(value: unknown): value is TimeFormatPreference {
  return value === "auto" || value === "12h" || value === "24h";
}

export function normalizeAdminPreferences(
  value: Partial<AdminPreferences> | null | undefined,
): AdminPreferences {
  const raw = value ?? {};
  return {
    theme: isTheme(raw.theme) ? raw.theme : DEFAULT_ADMIN_PREFERENCES.theme,
    timeFormat: isTimeFormat(raw.timeFormat) ? raw.timeFormat : DEFAULT_ADMIN_PREFERENCES.timeFormat,
    stockOnlyOnline:
      typeof raw.stockOnlyOnline === "boolean" ? raw.stockOnlyOnline : DEFAULT_ADMIN_PREFERENCES.stockOnlyOnline,
  };
}
