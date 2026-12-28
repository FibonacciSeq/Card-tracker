import { useCallback, useEffect, useState } from "react";

export type ToastState = { text: string; failed: boolean } | null;

const SHOWN_FOR_MS = 6_000;

/** One short message at the bottom of the screen about what just happened. */
export function useToast(): { toast: ToastState; say: (text: string, failed?: boolean) => void } {
  const [toast, setToast] = useState<ToastState>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), SHOWN_FOR_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  const say = useCallback((text: string, failed = false) => setToast({ text, failed }), []);
  return { toast, say };
}
