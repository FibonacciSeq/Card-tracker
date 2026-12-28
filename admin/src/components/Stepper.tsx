import { useState } from "react";
import { useLocale } from "../state/localeContext";

/** A count with − and +. A typed number counts once the field is left or Enter is pressed. */
export function Stepper({
  label,
  value,
  min = 0,
  max = 9999,
  disabled = false,
  onChange,
  testId,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  disabled?: boolean;
  onChange: (value: number) => void;
  testId?: string;
}) {
  const { t } = useLocale();
  const [draft, setDraft] = useState<string | null>(null);

  function commit() {
    if (draft === null) return;
    const typed = Number(draft);
    setDraft(null);
    if (draft.trim() === "" || !Number.isInteger(typed)) return;
    const next = Math.min(Math.max(typed, min), max);
    if (next !== value) onChange(next);
  }

  return (
    <span className="stepper" role="group" aria-label={label}>
      <button
        type="button"
        aria-label={t("One less, {label}", { label })}
        disabled={disabled || value <= min}
        onClick={() => onChange(value - 1)}
      >
        −
      </button>
      <input
        type="text"
        inputMode="numeric"
        aria-label={label}
        value={draft ?? String(value)}
        disabled={disabled}
        onFocus={(event) => event.target.select()}
        onChange={(event) => setDraft(event.target.value.replace(/\D/g, ""))}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          commit();
        }}
        data-testid={testId}
      />
      <button
        type="button"
        aria-label={t("One more, {label}", { label })}
        disabled={disabled || value >= max}
        onClick={() => onChange(value + 1)}
      >
        +
      </button>
    </span>
  );
}
