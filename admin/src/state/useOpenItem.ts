import { useCallback, useEffect } from "react";
import { useSearchParams } from "react-router-dom";

/**
 * The opened item of a two-column page, kept in the address. On a phone the item
 * takes the whole screen, so the browser's back button must return to the list.
 */
export function useOpenItem(): [string | null, (id: string | null) => void] {
  const [params, setParams] = useSearchParams();
  const open = params.get("open");

  const setOpen = useCallback(
    (id: string | null) =>
      setParams((current) => {
        const next = new URLSearchParams(current);
        if (id === null) next.delete("open");
        else next.set("open", id);
        return next;
      }),
    [setParams],
  );

  useEffect(() => {
    if (open !== null && window.matchMedia("(max-width: 999px)").matches) window.scrollTo(0, 0);
  }, [open]);

  return [open, setOpen];
}
