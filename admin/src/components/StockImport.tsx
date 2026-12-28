import { useState } from "react";
import { useImportStock } from "../api/queries";
import type { StockImportReport } from "../api/types";
import { useLocale } from "../state/localeContext";
import { ErrorNote } from "./Notice";

/** Reads a list of cards from a file: first a check that changes nothing, then the real import. */
export function StockImport({ onClose }: { onClose: () => void }) {
  const { t } = useLocale();
  const [file, setFile] = useState<File | null>(null);
  const [fieldKey, setFieldKey] = useState(0);
  const [report, setReport] = useState<StockImportReport | null>(null);
  const mutation = useImportStock();
  const checked = report?.dry_run === true;

  function run(dryRun: boolean) {
    if (!file) return;
    mutation.mutate(
      { file, dryRun },
      {
        onSuccess: (result) => {
          setReport(result);
          if (dryRun) return;
          // The file is used up: a second click must not apply the same list again.
          setFile(null);
          setFieldKey((key) => key + 1);
        },
      },
    );
  }

  return (
    <section className="panel stack" aria-labelledby="import-title" data-testid="import-panel">
      <header>
        <h2 id="import-title">{t("Import a list")}</h2>
        <p className="muted">
          {t("Choose a stock CSV or a ManaBox collection export. You see what will change before anything is saved.")}
        </p>
      </header>
      <div className="field">
        <label htmlFor="import-file">{t("CSV file")}</label>
        <input
          key={fieldKey}
          id="import-file"
          type="file"
          accept=".csv,text/csv"
          data-testid="import-file"
          onChange={(event) => {
            setFile(event.target.files?.[0] ?? null);
            setReport(null);
          }}
        />
      </div>
      <ErrorNote error={mutation.error} />
      {report ? <Report report={report} /> : null}
      <div className="row">
        {checked && file ? (
          <button
            type="button"
            className="btn btn--primary"
            disabled={mutation.isPending || report.created + report.updated === 0}
            onClick={() => run(false)}
            data-testid="import-apply"
          >
            {mutation.isPending ? t("Importing…") : t("Import these cards")}
          </button>
        ) : (
          <button
            type="button"
            className="btn btn--primary"
            disabled={!file || mutation.isPending}
            onClick={() => run(true)}
            data-testid="import-check"
          >
            {mutation.isPending ? t("Checking…") : t("Check the list")}
          </button>
        )}
        <button type="button" className="btn btn--plain" onClick={onClose}>
          {report && !report.dry_run ? t("Done") : t("Cancel")}
        </button>
      </div>
    </section>
  );
}

function Report({ report }: { report: StockImportReport }) {
  const { t } = useLocale();
  return (
    <div className="stack" aria-live="polite" data-testid="import-report">
      <h3>{report.dry_run ? t("Checked, nothing is saved yet") : t("The list is imported")}</h3>
      <ul className="facts">
        <li>
          <span>{t("New cards")}</span>
          <strong>{report.created}</strong>
        </li>
        <li>
          <span>{t("Changed")}</span>
          <strong>{report.updated}</strong>
        </li>
        <li>
          <span>{t("Already the same")}</span>
          <strong>{report.unchanged}</strong>
        </li>
        {report.errors.length > 0 ? (
          <li>
            <span className="late">{t("Rows left out")}</span>
            <strong>{report.errors.length}</strong>
          </li>
        ) : null}
      </ul>
      {report.errors.length > 0 ? (
        <ul className="quiet-box results" aria-label={t("Rows left out")}>
          {report.errors.map((issue, index) => (
            <li key={index}>
              <strong>
                {issue.field
                  ? t("Row {row}, {field}", { row: issue.row, field: issue.field })
                  : t("Row {row}", { row: issue.row })}
              </strong>
              <span>{t(issue.message)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {report.exchange_rates.map((rate) => (
        <p key={rate.source_currency} className="hint">
          {t("Rate used: 1 {source} = {rate} {target} ({date})", {
            source: rate.source_currency,
            rate: rate.rate,
            target: rate.target_currency,
            date: rate.rate_date,
          })}
        </p>
      ))}
    </div>
  );
}
