import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ApiError, requestBlob } from "../api/client";
import {
  useArchiveAllStock,
  useConfirmAllStaleStock,
  useDashboard,
  useDeleteAllArchivedStock,
  useStock,
} from "../api/queries";
import type { StaffStock } from "../api/types";
import { useAuth } from "../auth/context";
import { AddCardPanel } from "../components/AddCardPanel";
import { Chips } from "../components/Chips";
import { ConfirmPanel } from "../components/ConfirmPanel";
import { Icon } from "../components/Icon";
import { LoadMore } from "../components/LoadMore";
import { MoreMenu } from "../components/MoreMenu";
import { ErrorNote } from "../components/Notice";
import { Stepper } from "../components/Stepper";
import { StockImport } from "../components/StockImport";
import { ArchivedPanel, StockPanel } from "../components/StockPanel";
import { Thumb } from "../components/Thumb";
import { Toast } from "../components/Toast";
import { TwoPane } from "../components/TwoPane";
import { cardDetails } from "../lib/cardText";
import { formatMoney } from "../lib/format";
import { useDebounced } from "../lib/useDebounced";
import { useLocale } from "../state/localeContext";
import { usePreferences } from "../state/preferencesContext";
import { useCounts } from "../state/useCounts";
import { useNow } from "../state/useNow";
import { useOpenItem } from "../state/useOpenItem";
import { useToast } from "../state/useToast";

type View = "all" | "app" | "count" | "archive";

/** As on the server: a card in the app needs a new count after a week. */
const COUNT_AGAIN_MS = 7 * 86_400_000;

export function StockPage() {
  const { t } = useLocale();
  const { preferences } = usePreferences();
  const isOwner = useAuth().session?.me.role === "owner";
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useOpenItem();
  const { toast, say } = useToast();
  const now = useNow();
  const [asking, setAsking] = useState<"archive" | "delete" | null>(null);
  const [exporting, setExporting] = useState(false);

  const asked = params.get("view");
  const view: View = params.has("stale")
    ? "count"
    : asked === "all" || asked === "app" || asked === "archive"
      ? asked
      : preferences.stockOnlyOnline
        ? "app"
        : "all";
  const search = params.get("query") ?? "";
  const query = useDebounced(search.trim());
  const stock = useStock(query, view === "app", view === "count", view === "archive");
  const items = stock.data ?? [];
  const toCount = useDashboard().data?.stale_stock ?? 0;
  const archiveAll = useArchiveAllStock();
  const deleteAll = useDeleteAllArchivedStock();
  const confirmAll = useConfirmAllStaleStock();

  const counts = useCounts({
    onSaved: (row) => {
      if (row.archived_at) {
        say(t("{name} has no copies left, so it moved to the archive.", { name: row.card.name }));
        if (open === row.stock_id) setOpen(null);
      } else {
        say(t("{name}: {count} {count|copy|copies} saved.", { name: row.card.name, count: row.on_hand }));
      }
    },
    onError: (cause) => say(cause instanceof Error ? t(cause.message) : String(cause), true),
  });

  const tool = open === "add" || open === "import" ? open : null;
  const chosen = tool ? undefined : open ? items.find((item) => item.stock_id === open) : items[0];

  function setParam(name: "view" | "query", value: string) {
    setAsking(null);
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete("open");
        if (name === "view") {
          next.delete("stale");
          next.delete("view");
          if (value === "count") next.set("stale", "1");
          else next.set("view", value);
        } else if (value) next.set("query", value);
        else next.delete("query");
        return next;
      },
      { replace: true },
    );
  }

  async function downloadCsv() {
    setExporting(true);
    try {
      const archived = view === "archive";
      const blob = await requestBlob(`/v1/staff/stock/export.csv${archived ? "?archived=true" : ""}`);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = archived ? "stock-archived.csv" : "stock.csv";
      link.click();
      URL.revokeObjectURL(url);
    } catch (cause) {
      say(cause instanceof ApiError ? t(cause.message) : t("The list could not be exported."), true);
    } finally {
      setExporting(false);
    }
  }

  const empty: Record<View, { title: string; text: string }> = {
    all: { title: t("No cards yet"), text: t("Add a card or import a list to start selling.") },
    app: { title: t("No cards in the app"), text: t("Switch on “Shown in the app” for a card, and customers can hold it.") },
    count: { title: t("Every count is fresh"), text: t("Cards you have not counted for a week appear here.") },
    archive: { title: t("The archive is empty"), text: t("Cards you archive and cards you sell out wait here.") },
  };

  const list = (
    <div className="stack">
      <header className="heading">
        <h1>{t("Stock")}</h1>
        <div className="row">
          <MoreMenu>
            <button type="button" className="btn btn--plain" disabled={exporting} onClick={() => void downloadCsv()}>
              {t("Export a list")}
            </button>
            {view !== "archive" ? (
              <button
                type="button"
                className="btn btn--plain"
                disabled={confirmAll.isPending || toCount === 0}
                onClick={() =>
                  confirmAll.mutate(undefined, {
                    onSuccess: (result) =>
                      say(t("{count} {count|card|cards} marked as counted.", { count: result.confirmed })),
                    onError: (cause) => say(t(cause.message), true),
                  })
                }
                data-testid="confirm-stale-all"
              >
                {t("All counts are correct")}
              </button>
            ) : null}
            {isOwner && view !== "archive" ? (
              <button
                type="button"
                className="btn btn--plain"
                onClick={() => setAsking("archive")}
                data-testid="archive-all"
              >
                {t("Archive all cards")}
              </button>
            ) : null}
            {isOwner && view === "archive" ? (
              <button
                type="button"
                className="btn btn--plain"
                onClick={() => setAsking("delete")}
                data-testid="archive-delete-all"
              >
                {t("Empty the archive")}
              </button>
            ) : null}
          </MoreMenu>
          <button type="button" className="btn" onClick={() => setOpen("import")} data-testid="import-toggle">
            {t("Import a list")}
          </button>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => setOpen("add")}
            data-testid="add-card-toggle"
          >
            {t("Add a card")}
          </button>
        </div>
      </header>

      {asking === "archive" ? (
        <ConfirmPanel
          title={t("Archive all cards?")}
          yes={t("Archive all cards")}
          no={t("Keep them")}
          busy={archiveAll.isPending}
          error={archiveAll.error}
          testId="archive-panel"
          onNo={() => setAsking(null)}
          onYes={() =>
            archiveAll.mutate(undefined, {
              onSuccess: (result) => {
                setParam("view", "archive");
                say(t("{count} {count|card is|cards are} in the archive.", { count: result.archived }));
              },
            })
          }
        >
          {t("Customers stop seeing them. Open holds stay valid, and an imported list brings matching cards back.")}
        </ConfirmPanel>
      ) : null}
      {asking === "delete" ? (
        <ConfirmPanel
          title={t("Delete everything in the archive?")}
          yes={t("Delete for good")}
          no={t("Keep the archive")}
          busy={deleteAll.isPending}
          error={deleteAll.error}
          testId="archive-delete-panel"
          onNo={() => setAsking(null)}
          onYes={() =>
            deleteAll.mutate(undefined, {
              onSuccess: (result) => {
                setAsking(null);
                say(
                  result.kept > 0
                    ? t("{count} deleted. {kept} stay because customers have them on hold.", {
                        count: result.deleted,
                        kept: result.kept,
                      })
                    : t("{count} {count|card|cards} deleted.", { count: result.deleted }),
                );
              },
            })
          }
        >
          {t("This can’t be undone. Cards that are still on hold for a customer are kept.")}
        </ConfirmPanel>
      ) : null}

      <div className="search">
        <Icon name="search" />
        <input
          type="search"
          aria-label={t("Find a card")}
          placeholder={t("Card name, set or number")}
          value={search}
          onChange={(event) => setParam("query", event.target.value)}
          data-testid="stock-search"
        />
      </div>
      <Chips
        label={t("Which cards")}
        value={view}
        onChange={(value) => setParam("view", value)}
        options={[
          { value: "all", label: t("All cards") },
          { value: "app", label: t("Shown in the app") },
          { value: "count", label: toCount > 0 ? t("To count, {count}", { count: toCount }) : t("To count") },
          { value: "archive", label: t("Archive") },
        ]}
      />
      <ErrorNote error={stock.error} />

      {items.length > 0 ? (
        <ul className="stock-list" aria-label={t("Cards")} data-testid="stock-list">
          {items.map((item) => (
            <StockRow
              key={item.stock_id}
              item={item}
              current={item.stock_id === chosen?.stock_id}
              countAgain={
                !item.archived_at &&
                item.is_online &&
                item.on_hand > 0 &&
                now - new Date(item.updated_at).getTime() > COUNT_AGAIN_MS
              }
              count={counts.count(item)}
              onCount={(value) => counts.change(item, value)}
              onOpen={() => setOpen(item.stock_id)}
            />
          ))}
        </ul>
      ) : stock.isPending ? (
        <p className="muted">{t("Loading…")}</p>
      ) : (
        <div className="empty">
          <h2>{query ? t("No card found") : empty[view].title}</h2>
          <p>{query ? t("Nothing here matches “{query}”.", { query }) : empty[view].text}</p>
        </div>
      )}
      <LoadMore list={stock} />
    </div>
  );

  return (
    <>
      <TwoPane
        kind="stock"
        list={list}
        detailLabel={t("Chosen card")}
        opened={open !== null}
        backLabel={t("Stock")}
        onBack={() => setOpen(null)}
        detail={
          tool === "add" ? (
            <AddCardPanel onClose={() => setOpen(null)} onAdded={say} />
          ) : tool === "import" ? (
            <StockImport onClose={() => setOpen(null)} />
          ) : chosen?.archived_at ? (
            <ArchivedPanel key={chosen.stock_id} item={chosen} onDone={() => setOpen(null)} say={say} />
          ) : chosen ? (
            <StockPanel
              key={chosen.stock_id}
              item={chosen}
              count={counts.count(chosen)}
              onCount={(value) => counts.change(chosen, value)}
              onArchived={() => setOpen(null)}
              say={say}
            />
          ) : open !== null && !stock.isPending ? (
            <p className="panel muted">{t("This card is not in the list any more.")}</p>
          ) : null
        }
      />
      <Toast toast={toast} />
    </>
  );
}

function StockRow({
  item,
  current,
  countAgain,
  count,
  onCount,
  onOpen,
}: {
  item: StaffStock;
  current: boolean;
  countAgain: boolean;
  count: number;
  onCount: (value: number) => void;
  onOpen: () => void;
}) {
  const { t, locale } = useLocale();
  const name = item.card.name;
  const archived = item.archived_at != null;
  return (
    <li
      className={`stock-row${archived ? " stock-row--archived" : ""}`}
      data-current={current}
      data-testid="stock-row"
    >
      <button type="button" className="stock-row__open" onClick={onOpen}>
        <Thumb name={name} src={item.card.image_small} large={item.card.image_normal} width={46} inButton />
        <span>
          <strong>{name}</strong>
          <span className="muted small">{cardDetails({ ...item.card, ...item })}</span>
        </span>
      </button>
      <span className="stock-row__notes">
        {countAgain ? <span className="pill pill--waiting">{t("Count again")}</span> : null}
        {!archived && !item.is_online ? <span className="muted small">{t("Not in the app")}</span> : null}
        {item.reserved > 0 ? (
          <span className="muted small">{t("{count} on hold", { count: item.reserved })}</span>
        ) : null}
      </span>
      {archived ? null : (
        <Stepper label={t("Copies of {name}", { name })} value={count} min={item.reserved} onChange={onCount} />
      )}
      <strong className="stock-row__price">{formatMoney(item.price.amount_minor, item.price.currency, locale)}</strong>
    </li>
  );
}
