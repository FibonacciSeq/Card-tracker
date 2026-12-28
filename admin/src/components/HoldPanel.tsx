import { useState } from "react";
import { Link } from "react-router-dom";
import {
  useCompleteReservation,
  useCustomerReliability,
  useReservation,
  useSettings,
  useUpdateReservationStatus,
} from "../api/queries";
import type { CancellationReason, CustomerReliability, ReservationLine, StaffReservation } from "../api/types";
import { cardDetails } from "../lib/cardText";
import { formatMoney } from "../lib/format";
import { cancelRisk, collectedLines, copiesLeft, describeReliability, missingLines, shownCopies, summarize, type Picks } from "../lib/holds";
import { useLocale } from "../state/localeContext";
import { useDateText } from "../state/useDateText";
import { ContactButtons } from "./ContactButtons";
import { ErrorNote } from "./Notice";
import { StatusBadge } from "./StatusBadge";
import { Stepper } from "./Stepper";
import { Thumb } from "./Thumb";

const CANCEL_REASONS: { value: CancellationReason; label: string }[] = [
  { value: "CHANGED_MIND", label: "They changed their mind" },
  { value: "FOUND_ELSEWHERE", label: "They found the card elsewhere" },
  { value: "CANNOT_PICK_UP", label: "They cannot pick it up" },
  { value: "WRONG_ITEM", label: "Wrong card or number of copies" },
  { value: "DUPLICATE", label: "The same hold twice" },
  { value: "OTHER", label: "Another reason, in your words" },
];

type Props = {
  id: string;
  /** Called after every change, so a page can keep showing this hold. */
  onChanged?: () => void;
};

export function HoldPanel({ id, onChanged }: Props) {
  const { t } = useLocale();
  const { data, error } = useReservation(id);
  return (
    <div className="panel panel--wide" data-testid="hold-panel">
      <ErrorNote error={error} />
      {data ? <Hold key={data.id} hold={data} onChanged={onChanged} /> : null}
      {!data && !error ? <p className="muted">{t("Loading…")}</p> : null}
    </div>
  );
}

function Hold({ hold, onChanged }: { hold: StaffReservation; onChanged?: () => void }) {
  const { t, locale } = useLocale();
  const { when } = useDateText();
  const { data: shop } = useSettings();
  const reliability = useCustomerReliability(hold.id);
  const update = useUpdateReservationStatus();
  const complete = useCompleteReservation();
  const [picks, setPicks] = useState<Picks>({});
  const [changing, setChanging] = useState(false);
  const [keepRest, setKeepRest] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  const { copies, picked, unchecked, totalMinor } = summarize(hold.lines, picks);
  const waiting = hold.status === "REQUESTED";
  const active = waiting || hold.status === "CONFIRMED" || hold.status === "READY";
  const counting = active && !waiting && changing;
  const busy = update.isPending || complete.isPending;
  const missing = missingLines(hold.lines, picks);
  const noneLeft = picked + unchecked === 0;
  const name = hold.customer_name.trim().split(/\s+/)[0] ?? hold.customer_name;
  const money = (minor: number) => formatMoney(minor, hold.total.currency, locale);

  async function run(action: () => Promise<unknown>) {
    try {
      await action();
      setChanging(false);
      setCancelling(false);
      setPicks({});
      onChanged?.();
    } catch {
      // The failed call keeps its error, which shows above the buttons.
    }
  }

  /** Cards that are not there are released first, so the customer never waits for them. */
  const moveOn = (status: "CONFIRMED" | "READY") =>
    run(async () => {
      if (missing.length > 0) await complete.mutateAsync({ id: hold.id, body: { lines: missing } });
      if (!noneLeft) await update.mutateAsync({ id: hold.id, status });
    });

  const collect = () =>
    run(() =>
      complete.mutateAsync({ id: hold.id, body: { lines: collectedLines(hold.lines, picks, keepRest) } }),
    );

  const summary: Record<string, string> = {
    REQUESTED: t("Wants {count} {count|card|cards}. Which ones do you have?", { count: copies }),
    CONFIRMED: t("Put {count} {count|card|cards} aside.", { count: copies }),
    READY: t("{count} {count|card is|cards are} ready to collect.", { count: copies }),
    COMPLETED: t("Paid and collected."),
    CANCELLED:
      hold.cancel_source === "CUSTOMER"
        ? t("Cancelled by the customer.")
        : hold.cancel_source === "STAFF"
          ? t("Cancelled by the shop.")
          : t("Cancelled."),
    // Only a request that nobody confirmed ends without an end time.
    EXPIRED:
      hold.confirmed_at || hold.expires_at
        ? t("Not collected in time. The cards are back in stock.")
        : t("Nobody answered this request in time. The cards are back in stock."),
  };
  const reason = CANCEL_REASONS.find((item) => item.value === hold.cancel_reason_code);

  const next: Record<string, string> = {
    REQUESTED: t("{name} sees your answer in the app and has {hours} hours to collect. The hold code is {ref}.", {
      name,
      hours: shop?.hold_hours ?? 48,
      ref: hold.public_ref,
    }),
    CONFIRMED: t("{name} sees in the app that the cards are ready. The hold code is {ref}.", {
      name,
      ref: hold.public_ref,
    }),
    READY: t("{name} shows the code {ref} and pays you. The cards then leave your stock.", {
      name,
      ref: hold.public_ref,
    }),
  };

  return (
    <div className="stack hold">
      <header className="person">
        <div className="grow">
          <h2>{hold.customer_name}</h2>
          <p className="lead">{summary[hold.status] ?? hold.status}</p>
        </div>
        <ContactButtons name={hold.customer_name} email={hold.customer_email} phone={hold.customer_phone} />
      </header>

      <p className="row muted">
        <StatusBadge kind="hold" status={hold.status} />
        <span data-testid="hold-ref">{hold.public_ref}</span>
        {waiting ? <span>{t("Asked {time}", { time: when(hold.created_at) })}</span> : null}
        {active && hold.expires_at ? <span>{t("Held until {time}", { time: when(hold.expires_at) })}</span> : null}
      </p>
      {hold.note ? <p className="quiet-box">“{hold.note}”</p> : null}
      {reason || hold.cancel_note ? (
        <p className="quiet-box">{[reason ? t(reason.label) : "", hold.cancel_note].filter(Boolean).join(": ")}</p>
      ) : null}

      {active && reliability.data ? <CancelRisk summary={reliability.data} name={name} /> : null}
      {active ? <ErrorNote error={reliability.error} /> : null}

      <ul className="lines">
        {hold.lines.map((line) => (
          <HoldLine
            key={line.line_id}
            line={line}
            shown={shownCopies(line, hold.lines)}
            pick={picks[line.line_id]}
            mode={waiting ? "check" : counting ? "count" : "show"}
            disabled={busy}
            onPick={(pick) => setPicks((current) => ({ ...current, [line.line_id]: pick }))}
          />
        ))}
      </ul>

      {active && !waiting ? (
        <div className="row">
          <button
            type="button"
            className="btn"
            aria-pressed={changing}
            disabled={busy}
            onClick={() => {
              setChanging(!changing);
              setPicks({});
              setKeepRest(false);
            }}
          >
            {t("Change the cards")}
          </button>
          {hold.status === "CONFIRMED" ? (
            <button type="button" className="btn" disabled={busy || noneLeft} onClick={() => void collect()}>
              {t("Paid and collected")}
            </button>
          ) : null}
        </div>
      ) : null}
      {counting && missing.length > 0 ? (
        <label className="switch">
          <input type="checkbox" checked={keepRest} onChange={(event) => setKeepRest(event.target.checked)} />
          {t("Keep the rest on hold for another day")}
        </label>
      ) : null}
      {waiting && missing.length > 0 ? (
        <p className="alert" data-testid="missing-hint">
          {t("Missing cards are taken off the hold but stay in your stock.")}{" "}
          <Link to={`/stock?query=${encodeURIComponent(firstMissing(hold.lines, picks))}`}>
            {t("Correct the count")}
          </Link>
        </p>
      ) : null}

      <ErrorNote error={update.error ?? complete.error} />

      {active && cancelling ? (
        <CancelForm
          name={name}
          declining={waiting}
          busy={busy}
          onKeep={() => setCancelling(false)}
          onCancel={(reasonCode, note) =>
            void run(() =>
              update.mutateAsync({ id: hold.id, status: "CANCELLED", reason_code: reasonCode, note: note || undefined }),
            )
          }
        />
      ) : null}

      {active && !cancelling ? (
        <>
          <div className="finish finish--fixed rule">
            <p>
              <span className="finish__total">{money(totalMinor)}</span>
              {waiting ? (
                <span className="muted small" aria-live="polite">
                  {unchecked > 0
                    ? t("{count} left to check", { count: unchecked })
                    : t("All cards checked")}
                </span>
              ) : null}
            </p>
            <div className="finish__buttons">
              <button
                type="button"
                className="btn btn--plain btn--calm"
                disabled={busy}
                onClick={() => setCancelling(true)}
              >
                {waiting ? t("Decline") : t("Cancel hold")}
              </button>
              {waiting ? (
                <button
                  type="button"
                  className="btn btn--primary btn--large"
                  disabled={busy || unchecked > 0}
                  onClick={() => void moveOn("CONFIRMED")}
                  data-testid="hold-confirm"
                >
                  {noneLeft
                    ? t("None found, close the hold")
                    : t("Confirm {count} {count|card|cards}", { count: unchecked > 0 ? copies : picked })}
                </button>
              ) : null}
              {hold.status === "CONFIRMED" ? (
                <button
                  type="button"
                  className="btn btn--primary btn--large"
                  disabled={busy || noneLeft}
                  onClick={() => void moveOn("READY")}
                >
                  {t("Ready to collect")}
                </button>
              ) : null}
              {hold.status === "READY" ? (
                <button
                  type="button"
                  className="btn btn--primary btn--large"
                  disabled={busy || noneLeft}
                  onClick={() => void collect()}
                >
                  {t("Paid and collected")}
                </button>
              ) : null}
            </div>
          </div>
          <div className="quiet-box">
            <h3>{t("What happens next")}</h3>
            <p className="muted">{next[hold.status]}</p>
          </div>
        </>
      ) : null}

      {!active ? (
        <p className="finish rule">
          <span className="finish__total">{money(hold.total.amount_minor)}</span>
        </p>
      ) : null}
    </div>
  );
}

/** Shown before the cards, so the shop knows it when it decides. */
function CancelRisk({ summary, name }: { summary: CustomerReliability; name: string }) {
  const { t } = useLocale();
  const risk = cancelRisk(summary);
  return (
    <section className="quiet-box" aria-label={t("Risk of cancelling")} data-testid="cancel-risk">
      <p className="row">
        <strong>{t("Risk of cancelling")}</strong>
        <span className={`pill pill--${risk.tone}`}>{t(risk.label)}</span>
      </p>
      <p className="muted">
        {describeReliability(summary, name, t)} {t("Only your team sees this.")}
      </p>
    </section>
  );
}

function firstMissing(lines: ReservationLine[], picks: Picks): string {
  return lines.find((line) => (picks[line.line_id] ?? copiesLeft(line)) < copiesLeft(line))?.name ?? "";
}

function HoldLine({
  line,
  shown,
  pick,
  mode,
  disabled,
  onPick,
}: {
  line: ReservationLine;
  shown: { copies: number; counts: boolean };
  pick: number | undefined;
  mode: "check" | "count" | "show";
  disabled: boolean;
  onPick: (pick: number) => void;
}) {
  const { t, locale } = useLocale();
  const left = copiesLeft(line);
  const price = formatMoney(line.unit_price.amount_minor * shown.copies, line.unit_price.currency, locale);
  const notes = [
    shown.copies > 1 ? t("{count} copies", { count: shown.copies }) : "",
    line.completed_quantity > 0 ? t("{count} collected", { count: line.completed_quantity }) : "",
    line.cancelled_quantity > 0 ? t("{count} taken off", { count: line.cancelled_quantity }) : "",
  ].filter(Boolean);

  return (
    <li data-testid="hold-line">
      <Thumb name={line.name} src={line.image_small} large={line.image_normal} width={62} />
      <div className="line__body">
        <div className="line__name">
          <strong>{line.name}</strong>
          <span className="muted small">{cardDetails(line)}</span>
          {notes.length > 0 ? <span className="line__notes">{notes.join(", ")}</span> : null}
        </div>
        {shown.counts ? <strong>{price}</strong> : <s className="muted">{price}</s>}
        {left > 0 && mode === "check" ? (
          <div className="row" role="group" aria-label={line.name}>
            {left > 1 && pick !== undefined ? (
              <Stepper
                label={t("Copies of {name} you have", { name: line.name })}
                value={pick}
                max={left}
                disabled={disabled}
                onChange={onPick}
              />
            ) : null}
            <button type="button" className="btn" aria-pressed={pick === left} disabled={disabled} onClick={() => onPick(left)}>
              {t("Found")}
            </button>
            <button
              type="button"
              className="btn btn--missing"
              aria-pressed={pick === 0}
              disabled={disabled}
              onClick={() => onPick(0)}
            >
              {t("Missing")}
            </button>
          </div>
        ) : null}
        {left > 0 && mode === "count" ? (
          <Stepper
            label={t("Copies of {name}", { name: line.name })}
            value={pick ?? left}
            max={left}
            disabled={disabled}
            onChange={onPick}
          />
        ) : null}
      </div>
    </li>
  );
}

function CancelForm({
  name,
  declining,
  busy,
  onKeep,
  onCancel,
}: {
  name: string;
  declining: boolean;
  busy: boolean;
  onKeep: () => void;
  onCancel: (reason: CancellationReason, note: string) => void;
}) {
  const { t } = useLocale();
  const [reason, setReason] = useState<CancellationReason | "">("");
  const [note, setNote] = useState("");
  const valid = reason !== "" && (reason !== "OTHER" || note.trim() !== "");

  return (
    <form
      className="form rule"
      onSubmit={(event) => {
        event.preventDefault();
        if (reason !== "" && valid) onCancel(reason, note.trim());
      }}
    >
      <div>
        <h3>{declining ? t("Decline this request?") : t("Cancel this hold?")}</h3>
        <p className="muted">{t("The cards go back to your stock straight away, and {name} sees the reason in the app.", { name })}</p>
      </div>
      <div className="fields">
        <div className="field">
          <label htmlFor="cancel-reason">{t("Reason")}</label>
          <select
            id="cancel-reason"
            value={reason}
            autoFocus
            onChange={(event) => setReason(event.target.value as CancellationReason | "")}
          >
            <option value="">{t("Choose a reason")}</option>
            {CANCEL_REASONS.map((item) => (
              <option key={item.value} value={item.value}>
                {t(item.label)}
              </option>
            ))}
          </select>
        </div>
        {reason === "OTHER" ? (
          <div className="field">
            <label htmlFor="cancel-note">{t("What should {name} know?", { name })}</label>
            <input id="cancel-note" value={note} maxLength={200} onChange={(event) => setNote(event.target.value)} />
          </div>
        ) : null}
      </div>
      <div className="row">
        <button type="submit" className="btn btn--danger" disabled={busy || !valid}>
          {declining ? t("Decline request") : t("Cancel hold")}
        </button>
        <button type="button" className="btn btn--plain" onClick={onKeep}>
          {t("Keep it")}
        </button>
      </div>
    </form>
  );
}
