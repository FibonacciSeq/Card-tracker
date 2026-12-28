/** A price in whole units and decimals, with the shop's currency in front. */
export function MoneyInput({
  id,
  currency,
  value,
  onChange,
  testId,
}: {
  id: string;
  currency: string;
  value: string;
  onChange: (value: string) => void;
  testId?: string;
}) {
  return (
    <span className="money">
      <span aria-hidden="true">{currency}</span>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        min={0}
        step="0.01"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        data-testid={testId}
      />
    </span>
  );
}
