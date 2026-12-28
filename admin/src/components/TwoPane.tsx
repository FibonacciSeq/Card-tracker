import type { ReactNode } from "react";
import { useLocale } from "../state/localeContext";
import { Icon } from "./Icon";

/**
 * A list with the chosen item beside it. On a phone only one of the two shows,
 * so the item gets a way back to the list.
 */
export function TwoPane({
  kind,
  list,
  detail,
  detailLabel,
  opened,
  backLabel,
  onBack,
}: {
  kind: "today" | "holds" | "orders" | "stock" | "settings";
  list: ReactNode;
  detail: ReactNode;
  detailLabel: string;
  /** False when the shown item is only a suggestion for the empty space on a wide screen. */
  opened: boolean;
  backLabel: string;
  onBack: () => void;
}) {
  const { t } = useLocale();
  return (
    <div className={`two two--${kind}`} data-opened={opened}>
      <div className="two__list">{list}</div>
      <section className="two__detail" aria-label={detailLabel}>
        <button type="button" className="back" onClick={onBack} aria-label={t("Back to {page}", { page: backLabel })}>
          <Icon name="back" />
          {backLabel}
        </button>
        {detail}
      </section>
    </div>
  );
}
