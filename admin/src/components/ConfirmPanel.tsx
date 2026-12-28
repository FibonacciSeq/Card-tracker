import type { ReactNode } from "react";
import { ErrorNote } from "./Notice";

/** Asks once more before something large or final. */
export function ConfirmPanel({
  title,
  children,
  yes,
  no,
  busy,
  error,
  onYes,
  onNo,
  testId,
}: {
  title: string;
  children: ReactNode;
  yes: string;
  no: string;
  busy: boolean;
  error: unknown;
  onYes: () => void;
  onNo: () => void;
  testId: string;
}) {
  return (
    <section className="panel stack" role="alertdialog" aria-label={title} data-testid={testId}>
      <h2>{title}</h2>
      <p className="muted">{children}</p>
      <ErrorNote error={error} />
      <div className="row">
        <button type="button" className="btn btn--danger" disabled={busy} onClick={onYes} data-testid={`${testId}-yes`}>
          {yes}
        </button>
        <button type="button" className="btn" autoFocus disabled={busy} onClick={onNo}>
          {no}
        </button>
      </div>
    </section>
  );
}
