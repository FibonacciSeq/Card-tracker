import { useState } from "react";
import { useUpdateSettings } from "../api/queries";
import type { SettingsUpdate, StaffShop } from "../api/types";
import { useAuth } from "../auth/context";

/** Saves one part of the shop's settings; the other parts stay as they are. */
export function useSaveSettings() {
  const update = useUpdateSettings();
  const locked = useAuth().session?.me.role !== "owner";
  const [saved, setSaved] = useState<StaffShop | null>(null);
  return {
    /** Only the owner may change the shop. */
    locked,
    busy: update.isPending,
    error: update.error,
    saved,
    edited: () => setSaved(null),
    save: (patch: SettingsUpdate, done?: () => void) => {
      setSaved(null);
      update.mutate(patch, {
        onSuccess: (shop) => {
          setSaved(shop);
          done?.();
        },
      });
    },
  };
}
