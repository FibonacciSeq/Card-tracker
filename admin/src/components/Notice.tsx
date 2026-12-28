import { ApiError } from "../api/client";
import { useLocale } from "../state/localeContext";

/** A failed action in words. Shows nothing while there is no failure. */
export function ErrorNote({ error }: { error: unknown }) {
  const { t } = useLocale();
  if (!error) return null;
  return (
    <p className="alert alert--error" role="alert">
      {error instanceof ApiError || error instanceof Error ? t(error.message) : String(error)}
    </p>
  );
}
