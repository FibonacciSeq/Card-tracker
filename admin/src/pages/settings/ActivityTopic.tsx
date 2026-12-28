import { useState } from "react";
import { useAudit, useCleanupAuditLog } from "../../api/queries";
import type { StaffShop } from "../../api/types";
import { Chips } from "../../components/Chips";
import { LoadMore } from "../../components/LoadMore";
import { ErrorNote } from "../../components/Notice";
import { SaveBar } from "../../components/SaveBar";
import { wholeNumber } from "../../lib/wholeNumber";
import { useLocale } from "../../state/localeContext";
import { useDateText } from "../../state/useDateText";
import { useSaveSettings } from "../../state/useSaveSettings";

const FILTERS = [
  { value: "", label: "Everything" },
  { value: "stock", label: "Stock" },
  { value: "reservation", label: "Holds" },
  { value: "card_request", label: "Special orders" },
  { value: "settings", label: "Settings" },
  { value: "staff", label: "Team" },
];

const LABELS: Record<string, string> = {
  "stock.create": "Card added",
  "stock.update": "Stock changed",
  "stock.adjust": "Stock changed",
  "stock.confirm": "Card counted",
  "stock.confirm_all": "Cards counted",
  "stock.sell": "Sold at the counter",
  "stock.import": "List imported",
  "stock.import_pricing.update": "Import prices changed",
  "stock.reprice": "Prices updated",
  "stock.archive": "Card archived",
  "stock.archive_all": "All cards archived",
  "stock.restore": "Card back in stock",
  "stock.delete": "Archived card deleted",
  "stock.delete_all": "Archive emptied",
  "stock.delete_expired": "Old archived cards deleted",
  "audit.cleanup": "Old activity deleted",
  "reservation.status": "Hold changed",
  "reservation.missing": "Cards missing from a hold",
  "reservation.complete": "Hold collected",
  "reservation.deleted_for_customer": "Hold removed by the customer",
  "card_request.quote": "Price sent",
  "card_request.decline": "Special order declined",
  "card_request.convert": "Special order put on hold",
  "settings.update": "Settings changed",
  "staff.create": "Person added",
  "staff.update": "Person changed",
  "staff.signup": "Shop created",
  "staff.password_reset": "Password changed",
};

export function ActivityTopic({ shop }: { shop: StaffShop }) {
  const { t } = useLocale();
  const { when, full } = useDateText();
  const [filter, setFilter] = useState("");
  const list = useAudit(filter);

  return (
    <div className="form" data-testid="activity">
      <header>
        <h2>{t("Activity")}</h2>
        <p className="muted">{t("Who changed what, newest first.")}</p>
      </header>
      <Chips
        label={t("Which activity")}
        options={FILTERS.map((item) => ({ ...item, label: t(item.label) }))}
        value={filter}
        onChange={setFilter}
      />
      <ErrorNote error={list.error} />
      {list.isPending ? <p className="muted">{t("Loading…")}</p> : null}
      {list.data?.length === 0 ? <p className="muted">{t("Nothing here yet.")}</p> : null}
      <ul className="log" aria-label={t("Activity")} data-testid="activity-list">
        {list.data?.map((event) => (
          <li key={event.id}>
            <div className="grow">
              <strong>{t(LABELS[event.action] ?? event.action)}</strong>
              <p>{event.summary}</p>
            </div>
            <p className="muted small">
              {event.actor_email ? `${event.actor_email}, ` : null}
              <time dateTime={event.created_at} title={full(event.created_at)}>
                {when(event.created_at)}
              </time>
            </p>
          </li>
        ))}
      </ul>
      <LoadMore list={list} />
      <KeepFor shop={shop} />
    </div>
  );
}

function KeepFor({ shop }: { shop: StaffShop }) {
  const { t } = useLocale();
  const settings = useSaveSettings();
  const cleanup = useCleanupAuditLog();
  const [text, setText] = useState(String(shop.audit_log_retention_days));
  const days = wholeNumber(text, 0, 3650);
  if (settings.locked) return null;

  return (
    <form
      className="form rule"
      data-testid="settings-activity"
      onSubmit={(event) => {
        event.preventDefault();
        if (days !== null) settings.save({ audit_log_retention_days: days });
      }}
    >
      <div>
        <div className="setting-row">
          <label htmlFor="activity-days">
            <strong>{t("Keep activity for, in days")}</strong>
          </label>
          <input
            id="activity-days"
            type="number"
            min={0}
            max={3650}
            value={text}
            aria-invalid={days === null}
            onChange={(event) => {
              settings.edited();
              setText(event.target.value);
            }}
          />
        </div>
        <p className="hint">{t("Older activity is deleted by itself. 0 keeps everything.")}</p>
      </div>
      <ErrorNote error={cleanup.error} />
      <SaveBar
        label={t("Save")}
        disabled={days === null}
        busy={settings.busy}
        saved={settings.saved ? t("Saved.") : null}
        error={settings.error}
      >
        <button
          type="button"
          className="btn btn--plain"
          disabled={cleanup.isPending || shop.audit_log_retention_days === 0}
          onClick={() => cleanup.mutate()}
          data-testid="audit-cleanup"
        >
          {t("Delete old activity now")}
        </button>
        <span className="good" role="status" data-testid="audit-cleanup-result">
          {cleanup.data
            ? t("{count} old {count|entry|entries} deleted.", { count: cleanup.data.deleted })
            : null}
        </span>
      </SaveBar>
    </form>
  );
}
