import { ApiError } from "../api/client";
import { useLocale } from "../state/localeContext";

/** The end of a settings form: what went wrong, the button, and what was saved. */
export function SaveBar({
  label,
  disabled,
  busy,
  saved,
  error,
  children,
}: {
  label: string;
  disabled: boolean;
  busy: boolean;
  saved: string | null;
  error: Error | null;
  children?: React.ReactNode;
}) {
  const { t } = useLocale();
  return (
    <>
      {error ? (
        <p className="alert alert--error" role="alert">
          {error instanceof ApiError && error.status === 403 ? t("Only the owner can change this.") : t(error.message)}
        </p>
      ) : null}
      <div className="save">
        <button type="submit" className="btn btn--primary btn--large" disabled={disabled || busy}>
          {label}
        </button>
        {children}
        <span className="good" role="status" data-testid="settings-saved">
          {saved}
        </span>
      </div>
    </>
  );
}
