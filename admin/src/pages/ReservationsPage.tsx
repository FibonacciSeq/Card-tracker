import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ApiError } from "../api/client";
import {
  useCompleteReservation,
  useCustomerReliability,
  useReservation,
  useReservations,
  useUpdateReservationStatus,
} from "../api/queries";
import {
  NEXT_STATUS,
  type CancellationReason,
  type CompleteLine,
  type CustomerReliability,
  type StaffReservation,
} from "../api/types";
import { LoadMore } from "../components/LoadMore";
import { StatusBadge } from "../components/StatusBadge";
import { describeHold, formatDateTime, formatMoney } from "../lib/format";
import { useLocale } from "../state/localeContext";
import { usePreferences } from "../state/preferencesContext";

const FILTERS = ["ALL", "REQUESTED", "CONFIRMED", "READY", "COMPLETED", "CANCELLED", "EXPIRED"] as const;

const CANCEL_REASONS: { value: CancellationReason; label: string }[] = [
  { value: "CHANGED_MIND", label: "Changed their mind" },
  { value: "FOUND_ELSEWHERE", label: "Found the card elsewhere" },
  { value: "CANNOT_PICK_UP", label: "Cannot pick it up" },
  { value: "WRONG_ITEM", label: "Wrong item or quantity" },
  { value: "DUPLICATE", label: "Duplicate order" },
  { value: "OTHER", label: "Other" },
];

const RELIABILITY_LABELS: Record<string, { text: string; tone: string }> = {
  NEW: { text: "New customer", tone: "requested" },
  RELIABLE: { text: "Reliable", tone: "completed" },
  SOME_CANCELLATIONS: { text: "Some cancellations", tone: "quoted" },
  FREQUENT_CANCELLATIONS: { text: "Frequent cancellations", tone: "cancelled" },
};

function cancellationReasonLabel(code: CancellationReason | null | undefined, t: (text: string) => string) {
  if (!code) return "—";
  return t(CANCEL_REASONS.find((item) => item.value === code)?.label ?? code);
}

function reliabilityBadge(summary: CustomerReliability, t: (text: string) => string) {
  const config = RELIABILITY_LABELS[summary.label] ?? {
    text: summary.label,
    tone: "requested",
  };
  return <span className={`badge badge--${config.tone}`}>{t(config.text)}</span>;
}

export function ReservationsPage() {
  const { t, locale } = useLocale();
  const { preferences } = usePreferences();
  const [params, setParams] = useSearchParams();
  const status = params.get("status") ?? preferences.reservationsDefaultStatus;
  const [selected, setSelected] = useState<string | null>(null);
  const list = useReservations(status);
  const { data, isPending, error, refetch, isFetching } = list;

  const reservations = data ?? [];
  const filterLabels: Record<string, string> = {
    ALL: t("All"),
    REQUESTED: t("Requested"),
    CONFIRMED: t("Confirmed"),
    READY: t("Ready"),
    COMPLETED: t("Completed"),
    CANCELLED: t("Cancelled"),
    EXPIRED: t("Expired"),
  };
  const statusLabel = filterLabels[status] ?? status.toLowerCase();

  return (
    <div className="page">
      <header className="page__header">
        <div>
          <h1>{t("Reservations")}</h1>
          <p className="muted">{t("Cards are set aside when a customer sends a request. The hold time starts when you confirm it. A request you do not answer is released after 3 days.")}</p>
        </div>
        <button type="button" className="btn btn--ghost" onClick={() => void refetch()} disabled={isFetching}>
          {isFetching ? t("Refreshing…") : t("Refresh")}
        </button>
      </header>

      <div className="tabs" role="tablist" aria-label={t("Filter by status")}>
        {FILTERS.map((filter) => (
          <button
            key={filter}
            type="button"
            role="tab"
            aria-selected={status === filter}
            className={`tab${status === filter ? " tab--active" : ""}`}
            onClick={() => {
              setSelected(null);
              // "ALL" stays in the address: without it the saved default applies.
              setParams({ status: filter }, { replace: true });
            }}
          >
            {filterLabels[filter]}
          </button>
        ))}
      </div>

      {error ? (
        <p className="alert alert--error" role="alert">
          {t(error.message)}
        </p>
      ) : null}

      <div className={`split${selected ? " split--detail" : ""}`}>
        <div className="table-wrap">
          <table className="table table--actions" data-testid="reservations-table">
            <caption className="sr-only">{t("Reservation queue")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("Reference")}</th>
                <th scope="col">{t("Customer")}</th>
                <th scope="col">{t("Status")}</th>
                <th scope="col">{t("Items")}</th>
                <th scope="col">{t("Total")}</th>
                <th scope="col">{t("Hold")}</th>
                <th scope="col">
                  <span className="sr-only">{t("Open")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {reservations.map((item) => {
                const remaining = describeHold(item, t);
                const active = ["REQUESTED", "CONFIRMED", "READY"].includes(item.status);
                return (
                  <tr key={item.id} className={selected === item.id ? "row--selected" : undefined}>
                    <td>
                      <span className="mono">{item.public_ref}</span>
                      <div className="muted small">{formatDateTime(item.created_at, { locale, timeFormat: preferences.timeFormat })}</div>
                    </td>
                    <td>{item.customer_name}</td>
                    <td>
                      <StatusBadge status={item.status} />
                    </td>
                    <td className="num">{item.line_count}</td>
                    <td className="num">{formatMoney(item.total.amount_minor, item.total.currency, locale)}</td>
                    <td className={active && remaining.overdue ? "tone--danger small" : "small muted"}>
                      {active ? remaining.label : "—"}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn--small"
                        onClick={() => setSelected(selected === item.id ? null : item.id)}
                        aria-expanded={selected === item.id}
                      >
                        {selected === item.id ? t("Close") : t("Open")}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {!isPending && reservations.length === 0 ? (
            <div className="empty">
              <h2>{t("Nothing here")}</h2>
              <p className="muted">
                {status === "ALL"
                  ? t("No reservations yet. New customer holds appear here immediately.")
                  : t("No {status} reservations.", { status: statusLabel })}
              </p>
            </div>
          ) : null}
          <LoadMore list={list} />
        </div>

        {selected ? (
          <ReservationDetail id={selected} onClose={() => setSelected(null)} />
        ) : null}
      </div>
    </div>
  );
}

function ReservationDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { t } = useLocale();
  const { data, isPending, error } = useReservation(id);

  return (
    <aside className="detail" aria-label={t("Reservation details")} data-testid="reservation-detail">
      <div className="detail__header">
        <h2>{t("Reservation")}</h2>
        <button type="button" className="btn btn--ghost btn--small" onClick={onClose}>
          {t("Close")}
        </button>
      </div>

      {error ? (
        <p className="alert alert--error" role="alert">
          {t(error.message)}
        </p>
      ) : null}
      {isPending ? <p className="muted">{t("Loading…")}</p> : null}
      {data ? <ReservationBody key={data.id} reservation={data} /> : null}
    </aside>
  );
}

function ReservationBody({ reservation }: { reservation: StaffReservation }) {
  const { t, locale } = useLocale();
  const { preferences } = usePreferences();
  const updateStatus = useUpdateReservationStatus();
  const complete = useCompleteReservation();
  const reliability = useCustomerReliability(reservation.id);
  const [reasonCode, setReasonCode] = useState<CancellationReason | "">("");
  const [note, setNote] = useState("");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [quantities, setQuantities] = useState<Record<string, { complete: string; cancel: string }>>(() =>
    Object.fromEntries(
      reservation.lines.map((line) => {
        const remaining = line.quantity - line.completed_quantity - line.cancelled_quantity;
        return [line.line_id, { complete: String(Math.max(remaining, 0)), cancel: "0" }];
      }),
    ),
  );

  const remaining = describeHold(reservation, t);
  const allowed = NEXT_STATUS[reservation.status] ?? [];
  const active = ["REQUESTED", "CONFIRMED", "READY"].includes(reservation.status);
  const cancelReasonValid = reasonCode !== "" && (reasonCode !== "OTHER" || note.trim().length > 0);
  const busy = updateStatus.isPending || complete.isPending;
  const failure = updateStatus.error ?? complete.error;

  const lines: CompleteLine[] = reservation.lines.flatMap((line) => {
    const entry = quantities[line.line_id] ?? { complete: "0", cancel: "0" };
    const completeQty = Math.max(0, Number(entry.complete) || 0);
    const cancelQty = Math.max(0, Number(entry.cancel) || 0);
    if (completeQty === 0 && cancelQty === 0) return [];
    return [{ line_id: line.line_id, complete_quantity: completeQty, cancel_quantity: cancelQty }];
  });

  const totalSelected = lines.reduce(
    (sum, line) => sum + (line.complete_quantity ?? 0) + (line.cancel_quantity ?? 0),
    0,
  );

  function setQuantity(lineId: string, field: "complete" | "cancel", value: string) {
    setQuantities((current) => ({
      ...current,
      [lineId]: { ...(current[lineId] ?? { complete: "0", cancel: "0" }), [field]: value },
    }));
  }

  function markNotFound(lineId: string, remaining: number, notFound: boolean) {
    setQuantities((current) => ({
      ...current,
      [lineId]: notFound
        ? { complete: "0", cancel: String(Math.max(remaining, 0)) }
        : { complete: String(Math.max(remaining, 0)), cancel: "0" },
    }));
  }

  return (
    <div className="detail__body">
      <div className="detail__meta">
        <div>
          <span className="muted small">{t("Reference")}</span>
          <div className="mono">{reservation.public_ref}</div>
        </div>
        <div>
          <span className="muted small">{t("Status")}</span>
          <div>
            <StatusBadge status={reservation.status} />
          </div>
        </div>
        <div>
          <span className="muted small">{t("Total")}</span>
          <div>
            {formatMoney(reservation.total.amount_minor, reservation.total.currency, locale)}
          </div>
        </div>
        <div>
          <span className="muted small">{active ? t("Hold") : t("Expiry")}</span>
          <div className={active && remaining.overdue ? "tone--danger" : undefined}>
            {active
              ? remaining.label
              : reservation.expires_at
                ? formatDateTime(reservation.expires_at, { locale, timeFormat: preferences.timeFormat })
                : "—"}
          </div>
        </div>
      </div>

      <section aria-labelledby="customer-title">
        <h3 id="customer-title">{t("Customer")}</h3>
        <p>
          <strong>{reservation.customer_name}</strong>
        </p>
        <p className="small">
          <a href={`mailto:${reservation.customer_email}`}>{reservation.customer_email}</a>
          {reservation.customer_phone ? (
            <>
              {" · "}
              <a href={`tel:${reservation.customer_phone}`}>{reservation.customer_phone}</a>
            </>
          ) : null}
        </p>
        {reservation.note ? <p className="note">“{reservation.note}”</p> : null}
      </section>

      <section aria-labelledby="reliability-title">
        <h3 id="reliability-title">{t("Customer signals")}</h3>
        <p className="muted small">
          {t("Internal only. Derived from the last 30 days in this shop. Never shown to customers.")}
        </p>
        {reliability.data ? (
          <>
            <div>{reliabilityBadge(reliability.data, t)}</div>
            <div className="facts">
              <div>
                <span className="muted small">{t("Reservations")}</span>
                <div>{reliability.data.total}</div>
              </div>
              <div>
                <span className="muted small">{t("Collected")}</span>
                <div>{reliability.data.completed}</div>
              </div>
              <div>
                <span className="muted small">{t("Customer cancellations")}</span>
                <div>{reliability.data.customer_cancelled}</div>
              </div>
              <div>
                <span className="muted small">{t("Late expiries")}</span>
                <div>{reliability.data.confirmed_then_expired}</div>
              </div>
              <div>
                <span className="muted small">{t("Shop cancellations")}</span>
                <div>{reliability.data.staff_cancelled}</div>
              </div>
              <div>
                <span className="muted small">{t("Expired before confirmation")}</span>
                <div>{reliability.data.expired_before_confirm}</div>
              </div>
            </div>
          </>
        ) : reliability.error ? (
          <p className="alert alert--error" role="alert">
            {t(reliability.error.message)}
          </p>
        ) : (
          <p className="muted">{t("Loading signals…")}</p>
        )}
      </section>

      {reservation.status === "CANCELLED" ? (
        <section aria-labelledby="cancellation-title">
          <h3 id="cancellation-title">{t("Cancellation")}</h3>
          <div className="facts">
            <div>
              <span className="muted small">{t("Reason")}</span>
              <div>{cancellationReasonLabel(reservation.cancel_reason_code, t)}</div>
            </div>
            <div>
              <span className="muted small">{t("Started by")}</span>
              <div>
                {reservation.cancel_source === "CUSTOMER"
                  ? t("Customer")
                  : reservation.cancel_source === "STAFF"
                    ? t("Shop")
                    : reservation.cancel_source === "SYSTEM"
                      ? t("System")
                      : "—"}
              </div>
            </div>
          </div>
          {reservation.cancel_note ? <p className="note">“{reservation.cancel_note}”</p> : null}
        </section>
      ) : null}

      <section aria-labelledby="lines-title">
        <h3 id="lines-title">{t("Cards")}</h3>
        <table className="table table--tight">
          <thead>
            <tr>
              <th scope="col">{t("Card")}</th>
              <th scope="col" className="num">
                {t("Qty")}
              </th>
              <th scope="col" className="num">
                {t("Unit")}
              </th>
              <th scope="col" className="num">
                {t("Done")}
              </th>
              <th scope="col" className="num">
                {t("Cancelled / not found")}
              </th>
            </tr>
          </thead>
          <tbody>
            {reservation.lines.map((line) => (
              <tr key={line.line_id}>
                <td>
                  <div className="card-cell">
                    {line.image_small ? (
                      <img
                        className="card-cell__thumb"
                        src={line.image_small}
                        alt=""
                        width={40}
                        height={56}
                        loading="lazy"
                      />
                    ) : (
                      <span className="card-cell__thumb card-cell__thumb--placeholder" aria-hidden="true" />
                    )}
                    <div>
                      <div>{line.name}</div>
                      <div className="muted small">
                        {line.set_code.toUpperCase()} #{line.collector_number} · {line.condition} · {line.finish}
                      </div>
                    </div>
                  </div>
                </td>
                <td className="num">{line.quantity}</td>
                <td className="num">{formatMoney(line.unit_price.amount_minor, line.unit_price.currency, locale)}</td>
                <td className="num">{line.completed_quantity}</td>
                <td className="num">{line.cancelled_quantity}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {failure ? (
        <p className="alert alert--error" role="alert">
          {failure instanceof ApiError ? t(failure.message) : String(failure)}
        </p>
      ) : null}

      {active ? (
        <>
          <section aria-labelledby="actions-title">
            <h3 id="actions-title">{t("Next step")}</h3>
            <div className="button-row">
              {allowed
                .filter((next) => next !== "CANCELLED")
                .map((next) => (
                  <button
                    key={next}
                    type="button"
                    className={`btn ${next === "READY" ? "btn--primary" : ""}`}
                    disabled={busy}
                    onClick={() => updateStatus.mutate({ id: reservation.id, status: next })}
                  >
                    {next === "CONFIRMED" ? t("Confirm request") : t("Mark ready for pickup")}
                  </button>
                ))}
              <button
                type="button"
                className="btn btn--danger"
                disabled={busy}
                onClick={() => setConfirmCancel((open) => !open)}
              >
                {t("Cancel reservation")}
              </button>
            </div>

            {confirmCancel ? (
              <div className="confirm">
                <div className="field">
                  <label htmlFor="cancel-reason">{t("Reason")}</label>
                  <select
                    id="cancel-reason"
                    value={reasonCode}
                    onChange={(event) => setReasonCode(event.target.value as CancellationReason | "")}
                  >
                    <option value="">{t("Choose a reason…")}</option>
                    {CANCEL_REASONS.map((item) => (
                      <option key={item.value} value={item.value}>
                        {t(item.label)}
                      </option>
                    ))}
                  </select>
                </div>
                {reasonCode === "OTHER" ? (
                  <div className="field">
                    <label htmlFor="cancel-note">{t("Tell us more")}</label>
                    <input
                      id="cancel-note"
                      value={note}
                      maxLength={200}
                      onChange={(event) => setNote(event.target.value)}
                      placeholder={t("Short internal note")}
                    />
                  </div>
                ) : null}
                <div className="button-row">
                  <button
                    type="button"
                    className="btn btn--danger"
                    disabled={busy || !cancelReasonValid}
                    onClick={() =>
                      updateStatus.mutate(
                        {
                          id: reservation.id,
                          status: "CANCELLED",
                          reason_code: reasonCode || undefined,
                          note: note.trim() || undefined,
                        },
                        { onSuccess: () => setConfirmCancel(false) },
                      )
                    }
                  >
                    {t("Confirm cancellation")}
                  </button>
                  <button type="button" className="btn btn--ghost" onClick={() => setConfirmCancel(false)}>
                    {t("Keep reservation")}
                  </button>
                </div>
                <p className="hint">
                  {t("Cancelling releases the held stock immediately. The reason is stored for the shop only.")}
                </p>
              </div>
            ) : null}
          </section>

          <section aria-labelledby="complete-title">
            <h3 id="complete-title">{t("Complete at the counter")}</h3>
            <p className="muted small">
              {t(
                "Adjust quantities if the customer takes fewer cards. Tick Not found when a card cannot be located; those copies return to stock while the rest of the order completes.",
              )}
            </p>
            <table className="table table--tight">
              <thead>
                <tr>
                  <th scope="col">{t("Card")}</th>
                  <th scope="col">{t("Not found")}</th>
                  <th scope="col">{t("Complete")}</th>
                  <th scope="col">{t("Cancel")}</th>
                </tr>
              </thead>
              <tbody>
                {reservation.lines.map((line) => {
                  const left = line.quantity - line.completed_quantity - line.cancelled_quantity;
                  const entry = quantities[line.line_id] ?? { complete: "0", cancel: "0" };
                  const notFound =
                    left > 0 &&
                    Math.max(0, Number(entry.complete) || 0) === 0 &&
                    Math.max(0, Number(entry.cancel) || 0) === left;
                  return (
                    <tr key={line.line_id}>
                      <td>
                        <div className="card-cell">
                          {line.image_small ? (
                            <img
                              className="card-cell__thumb"
                              src={line.image_small}
                              alt=""
                              width={40}
                              height={56}
                              loading="lazy"
                            />
                          ) : (
                            <span
                              className="card-cell__thumb card-cell__thumb--placeholder"
                              aria-hidden="true"
                            />
                          )}
                          <div>
                            {line.name}
                            <div className="muted small">{t("{count} still held", { count: left })}</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <input
                          aria-label={t("Mark {name} as not found", { name: line.name })}
                          type="checkbox"
                          checked={notFound}
                          disabled={left === 0 || busy}
                          onChange={(event) => markNotFound(line.line_id, left, event.target.checked)}
                        />
                      </td>
                      <td>
                        <input
                          aria-label={t("Copies of {name} to complete", { name: line.name })}
                          type="number"
                          min={0}
                          max={left}
                          value={entry.complete}
                          disabled={left === 0 || busy}
                          onChange={(event) => setQuantity(line.line_id, "complete", event.target.value)}
                        />
                      </td>
                      <td>
                        <input
                          aria-label={t("Copies of {name} to cancel", { name: line.name })}
                          type="number"
                          min={0}
                          max={left}
                          value={entry.cancel}
                          disabled={left === 0 || busy}
                          onChange={(event) => setQuantity(line.line_id, "cancel", event.target.value)}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="button-row">
              <button
                type="button"
                className="btn btn--primary"
                disabled={busy || totalSelected === 0}
                onClick={() => complete.mutate({ id: reservation.id, body: { lines } })}
              >
                {busy ? t("Saving…") : t("Complete reservation")}
              </button>
              <span className="muted small">
                {totalSelected === 1
                  ? t("{count} copy selected", { count: totalSelected })
                  : t("{count} copies selected", { count: totalSelected })}
              </span>
            </div>
          </section>
        </>
      ) : (
        <p className="muted">{t("This reservation is closed. Stock effects are already applied.")}</p>
      )}
    </div>
  );
}
