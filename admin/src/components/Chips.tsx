import { useEffect, useRef } from "react";

export type Chip = { value: string; label: string };

/** Short choices where exactly one applies. */
export function Chips({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Chip[];
  value: string;
  onChange: (value: string) => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  // On a phone the row scrolls sideways; the chosen one must not hide past its end.
  useEffect(() => {
    row.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [value]);

  return (
    <div className="chips" role="group" aria-label={label} ref={row}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="chip"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
