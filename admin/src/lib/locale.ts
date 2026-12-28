export const DEFAULT_LOCALE = "en" as const;
export const SUPPORTED_LOCALES = ["en"] as const;
export type AppLocale = (typeof SUPPORTED_LOCALES)[number];
export type TranslationKey = string;
export type TranslationParams = Record<string, string | number>;

/** English-only build: translations removed, keys/English text are returned as-is. */
export const translationMap: Record<AppLocale, Record<TranslationKey, string>> = {
  en: {
    english: "English",
    language: "Language",
  },
};

export function normalizeLocale(_value: string | null | undefined): AppLocale {
  return DEFAULT_LOCALE;
}

/** Fills in `{name}`, and picks a word by count: `{count} {count|card|cards}`. */
export function getText(
  _locale: AppLocale,
  key: TranslationKey,
  params?: TranslationParams,
): string {
  const template = translationMap.en[key] ?? key;
  if (!params) return template;
  return template
    .replace(/\{(\w+)\|([^|{}]*)\|([^|{}]*)\}/g, (_, name: string, one: string, many: string) =>
      Number(params[name]) === 1 ? one : many,
    )
    .replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? `{${name}}`));
}
