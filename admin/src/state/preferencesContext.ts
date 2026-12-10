import { createContext, useContext } from "react";

import type { AdminPreferences } from "../lib/preferences";

export type PreferencesContextValue = {
  preferences: AdminPreferences;
  updatePreferences: (patch: Partial<AdminPreferences>) => void;
};

export const PreferencesContext = createContext<PreferencesContextValue | null>(null);

export function usePreferences(): PreferencesContextValue {
  const context = useContext(PreferencesContext);
  if (!context) throw new Error("usePreferences must be used inside PreferencesProvider");
  return context;
}
