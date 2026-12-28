import { useSearchParams } from "react-router-dom";
import { useReservations } from "../api/queries";
import { Chips } from "../components/Chips";
import { HoldPanel } from "../components/HoldPanel";
import { Icon } from "../components/Icon";
import { LoadMore } from "../components/LoadMore";
import { ErrorNote } from "../components/Notice";
import { StatusBadge } from "../components/StatusBadge";
import { TwoPane } from "../components/TwoPane";
import { formatMoney } from "../lib/format";
import { useDebounced } from "../lib/useDebounced";
import { useLocale } from "../state/localeContext";
import { useDateText } from "../state/useDateText";
import { useOpenItem } from "../state/useOpenItem";

const FILTERS = [
  { value: "OPEN", label: "Open" },
  { value: "REQUESTED", label: "Waiting for you" },
  { value: "CONFIRMED", label: "Confirmed" },
  { value: "READY", label: "Ready" },
  { value: "FINISHED", label: "Finished" },
];

export function HoldsPage() {
  const { t, locale } = useLocale();
  const { when } = useDateText();
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useOpenItem();
  const asked = params.get("status");
  const filter = FILTERS.some((item) => item.value === asked) ? asked! : "OPEN";
  const find = params.get("find") ?? "";
  const query = useDebounced(find.trim());
  // Somebody at the counter may show an old code, so a search looks at every hold.
  const list = useReservations(query ? "ALL" : filter, query);
  const holds = list.data ?? [];
  const byCode = find ? holds.find((hold) => hold.public_ref.toLowerCase() === find.trim().toLowerCase()) : undefined;
  const shown = open ?? byCode?.id ?? holds[0]?.id ?? null;

  function setParam(name: string, value: string) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete("open");
        if (name === "status") next.delete("find");
        if (value) next.set(name, value);
        else next.delete(name);
        return next;
      },
      { replace: true },
    );
  }

  return (
    <TwoPane
      kind="holds"
      detailLabel={t("Chosen hold")}
      opened={open !== null || byCode !== undefined}
      backLabel={t("Holds")}
      onBack={() => (open === null ? setParam("find", "") : setOpen(null))}
      list={
        <div className="stack">
          <header className="heading">
            <div>
              <h1>{t("Holds")}</h1>
              <p>{t("Cards set aside for customers.")}</p>
            </div>
          </header>
          <div className="search">
            <Icon name="search" />
            <input
              type="search"
              aria-label={t("Find a hold")}
              placeholder={t("Name, email or hold code")}
              value={find}
              autoFocus={params.has("find") && !find}
              onChange={(event) => setParam("find", event.target.value)}
              data-testid="holds-search"
            />
          </div>
          <Chips
            label={t("Which holds")}
            options={FILTERS.map((item) => ({ ...item, label: t(item.label) }))}
            value={query ? "" : filter}
            onChange={(value) => setParam("status", value)}
          />
          <ErrorNote error={list.error} />
          <ul className="items" aria-label={t("Holds")} data-testid="holds-list">
            {holds.map((hold) => (
              <li key={hold.id}>
                <button
                  type="button"
                  className="item"
                  aria-current={hold.id === shown}
                  onClick={() => setOpen(hold.id)}
                >
                  <span className="grow">
                    <span className="item__name">{hold.customer_name}</span>
                    <span>
                      {t("{count} {count|card|cards}, {total}", {
                        count: hold.copy_count,
                        total: formatMoney(hold.total.amount_minor, hold.total.currency, locale),
                      })}
                    </span>
                  </span>
                  <span className="item__when">
                    <StatusBadge kind="hold" status={hold.status} />
                    <span className="item__time">
                      {(hold.status === "CONFIRMED" || hold.status === "READY") && hold.expires_at
                        ? t("Until {time}", { time: when(hold.expires_at) })
                        : when(hold.created_at)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {!list.isPending && holds.length === 0 ? (
            <div className="empty">
              <h2>{query ? t("No hold found") : t("No holds here")}</h2>
              <p>
                {query
                  ? t("Check the code, or search by the customer’s name.")
                  : t("When a customer reserves cards in the app, the hold appears here.")}
              </p>
            </div>
          ) : null}
          <LoadMore list={list} />
        </div>
      }
      detail={shown ? <HoldPanel key={shown} id={shown} onChanged={() => setOpen(shown)} /> : null}
    />
  );
}
