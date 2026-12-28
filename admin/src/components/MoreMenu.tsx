import { useEffect, useRef, type ReactNode } from "react";
import { useLocale } from "../state/localeContext";

/** Rarely used actions behind one button. Any click elsewhere or on an action closes it. */
export function MoreMenu({ children }: { children: ReactNode }) {
  const { t } = useLocale();
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    function close(event: Event) {
      const menu = ref.current;
      if (!menu?.open) return;
      if (event instanceof KeyboardEvent) {
        if (event.key !== "Escape") return;
        menu.querySelector("summary")?.focus();
      } else if ((event.target as Element).closest("summary")?.parentElement === menu) return;
      menu.open = false;
    }
    document.addEventListener("click", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", close);
    };
  }, []);

  return (
    <details className="more" ref={ref}>
      <summary className="btn" data-testid="stock-more">
        {t("More")}
      </summary>
      <div className="more__menu">{children}</div>
    </details>
  );
}
