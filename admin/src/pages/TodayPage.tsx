import { useState } from "react";
import { Link } from "react-router-dom";
import { useDashboard, useOpenWork, useSettings } from "../api/queries";
import { HoldPanel } from "../components/HoldPanel";
import { ErrorNote } from "../components/Notice";
import { OrderPanel } from "../components/OrderPanel";
import { TwoPane } from "../components/TwoPane";
import { formatMoney } from "../lib/format";
import { describeShopStatus } from "../lib/shopStatus";
import { todayJobs, type Job } from "../lib/today";
import { useLocale } from "../state/localeContext";
import { useDateText } from "../state/useDateText";
import { useNow } from "../state/useNow";
import { useOpenItem } from "../state/useOpenItem";

export function TodayPage() {
  const { t } = useLocale();
  const { holds, orders } = useOpenWork();
  const [open, setOpen] = useOpenItem();
  const [kept, setKept] = useState<string | null>(null);

  const jobs = todayJobs(holds.data ?? [], orders.data ?? [], t);
  const all = [...jobs.now, ...jobs.collecting];
  const loading = holds.isPending || orders.isPending;
  // After an answer the list changes its order; the person being helped stays on screen.
  const shown = open ?? (all.some((job) => job.key === kept) ? kept : null) ?? all[0]?.key ?? null;
  const order = orders.data?.find((item) => `order:${item.id}` === shown);

  const list = (
    <div className="stack">
      <header className="heading">
        <div>
          <h1>
            {loading
              ? t("Today")
              : jobs.now.length > 0
                ? t("{count} {count|person|people} to help", { count: jobs.now.length })
                : t("You’re all caught up")}
          </h1>
          {!loading ? (
            <p>
              {jobs.now.length > 1
                ? t("Start at the top. The longest wait comes first.")
                : jobs.now.length === 0
                  ? t("New holds and special orders appear here as they come in.")
                  : null}
            </p>
          ) : null}
        </div>
      </header>
      <ErrorNote error={holds.error ?? orders.error} />
      <Jobs label={t("People to help")} jobs={jobs.now} shown={shown} onOpen={setOpen} large />
      {jobs.collecting.length > 0 ? (
        <>
          <h2 className="section-title">{t("Ready to collect")}</h2>
          <Jobs label={t("Ready to collect")} jobs={jobs.collecting} shown={shown} onOpen={setOpen} />
        </>
      ) : null}
      <ShopToday />
    </div>
  );

  return (
    <TwoPane
      kind="today"
      list={list}
      detailLabel={t("Chosen customer")}
      opened={open !== null}
      backLabel={t("Today")}
      onBack={() => setOpen(null)}
      detail={
        shown?.startsWith("hold:") ? (
          <HoldPanel key={shown} id={shown.slice("hold:".length)} onChanged={() => setKept(shown)} />
        ) : order ? (
          <OrderPanel
            key={shown}
            order={order}
            onChanged={(next) => {
              if (next.reservation_id) setOpen(`hold:${next.reservation_id}`);
              else if (next.status === "DECLINED") setOpen(null);
              else setKept(shown);
            }}
          />
        ) : (
          <div className="panel empty">
            {loading ? (
              <p>{t("Loading…")}</p>
            ) : (
              <>
                <h2>{t("Nobody is waiting")}</h2>
                <p>{t("A good moment to count a few cards or add new ones.")}</p>
                <Link className="btn" to="/stock">
                  {t("Open stock")}
                </Link>
              </>
            )}
          </div>
        )
      }
    />
  );
}

function Jobs({
  label,
  jobs,
  shown,
  onOpen,
  large = false,
}: {
  label: string;
  jobs: Job[];
  shown: string | null;
  onOpen: (key: string) => void;
  large?: boolean;
}) {
  const { t } = useLocale();
  const { when } = useDateText();
  if (jobs.length === 0) return null;
  return (
    <ul className={`items${large ? " items--jobs" : ""}`} aria-label={label}>
      {jobs.map((job) => (
        <li key={job.key}>
          <button type="button" className="item" aria-current={job.key === shown} onClick={() => onOpen(job.key)}>
            <span className="grow">
              <span className="item__name">{job.name}</span>
              <span>{job.task}</span>
            </span>
            <span className="item__when">
              {job.since ? t("Since {time}", { time: when(job.since) }) : null}
              {job.until ? t("Until {time}", { time: when(job.until) }) : null}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function ShopToday() {
  const { t, locale } = useLocale();
  const { clock } = useDateText();
  const now = useNow();
  const { data: shop } = useSettings();
  const { data } = useDashboard();
  if (!shop || !data) return null;
  const status = shop.hours ? describeShopStatus(shop.hours, shop.timezone, now, clock, t) : null;

  return (
    <section aria-labelledby="shop-today" className="stack">
      <h2 id="shop-today" className="section-title">
        {t("Your shop today")}
      </h2>
      <ul className="panel panel--facts facts">
        <li>
          <span>{status ?? t("No opening hours yet")}</span>
          <Link className="good" to="/settings?topic=hours">
            {status ? t("Change") : t("Add them")}
          </Link>
        </li>
        <li>
          <span>{t("Sold today")}</span>
          <strong data-testid="sold-today">
            {data.today_sales_minor === 0
              ? t("Nothing yet")
              : t("{count} {count|card|cards}, {total}", {
                  count: data.today_sales_minor,
                  total: formatMoney(data.today_sales_total_minor, data.currency, locale),
                })}
          </strong>
        </li>
        {data.stale_stock > 0 ? (
          <li>
            <span>{t("{count} {count|card needs|cards need} a new count", { count: data.stale_stock })}</span>
            <Link className="good" to="/stock?stale=1">
              {t("Count")}
            </Link>
          </li>
        ) : null}
      </ul>
    </section>
  );
}
