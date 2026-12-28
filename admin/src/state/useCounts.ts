import { useCallback, useEffect, useRef, useState } from "react";
import { useUpdateStock } from "../api/queries";
import type { StaffStock } from "../api/types";

const SAVE_AFTER_MS = 700;

/** `from` is the count the server last had; it refuses the save if a sale changed it since. */
type Entry = { value: number; from: number; saving: boolean; timer?: ReturnType<typeof setTimeout> };

/**
 * Counts being changed with − and +. A burst of presses is saved once, shortly
 * after the last one, and each card's saves wait for one another.
 */
export function useCounts({
  onSaved,
  onError,
}: {
  onSaved: (row: StaffStock) => void;
  onError: (cause: unknown) => void;
}) {
  const { mutateAsync } = useUpdateStock();
  const entries = useRef(new Map<string, Entry>());
  const [shown, setShown] = useState<Record<string, number>>({});
  const callbacks = useRef({ onSaved, onError });
  useEffect(() => {
    callbacks.current = { onSaved, onError };
  });

  const forget = useCallback((id: string) => {
    entries.current.delete(id);
    setShown((current) => Object.fromEntries(Object.entries(current).filter(([key]) => key !== id)));
  }, []);

  const save = useCallback(
    async (id: string) => {
      const entry = entries.current.get(id);
      if (!entry || entry.saving) return;
      clearTimeout(entry.timer);
      entry.saving = true;
      try {
        while (entry.value !== entry.from) {
          const quantity = entry.value;
          const row = await mutateAsync({ id, patch: { quantity, expected_quantity: entry.from } });
          entry.from = quantity;
          if (entry.value === quantity) callbacks.current.onSaved(row);
        }
      } catch (cause) {
        callbacks.current.onError(cause);
      }
      forget(id);
    },
    [forget, mutateAsync],
  );

  const change = useCallback(
    (item: StaffStock, value: number) => {
      const entry = entries.current.get(item.stock_id) ?? { value, from: item.on_hand, saving: false };
      clearTimeout(entry.timer);
      entry.value = value;
      entry.timer = setTimeout(() => void save(item.stock_id), SAVE_AFTER_MS);
      entries.current.set(item.stock_id, entry);
      setShown((current) => ({ ...current, [item.stock_id]: value }));
    },
    [save],
  );

  // Leaving the page must not lose the last presses.
  useEffect(() => {
    const pending = entries.current;
    return () => [...pending.keys()].forEach((id) => void save(id));
  }, [save]);

  return { count: (item: StaffStock) => shown[item.stock_id] ?? item.on_hand, change };
}
