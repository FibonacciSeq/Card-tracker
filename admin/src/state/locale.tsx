import { useMemo, type ReactNode } from "react";

import { DEFAULT_LOCALE, getText, type TranslationKey, type TranslationParams } from "../lib/locale";
import { LocaleContext, type LocaleContextValue } from "./localeContext";

export function LocaleProvider({ children }: { children: ReactNode }) {
  const value = useMemo<LocaleContextValue>(
    () => ({
      locale: DEFAULT_LOCALE,
      setLocale: () => {},
      t: (key: TranslationKey, params?: TranslationParams) => getText(DEFAULT_LOCALE, key, params),
    }),
    [],
  );

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}
