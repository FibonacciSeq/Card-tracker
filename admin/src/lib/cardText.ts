type Printing = {
  set_code: string;
  collector_number: string;
  finish: string;
  condition: string;
  language: string;
};

/** "SOS 138, foil, NM". Nonfoil and English are what people expect, so they go unsaid. */
export function cardDetails(item: Printing): string {
  return [
    [item.set_code.toUpperCase(), item.collector_number].filter(Boolean).join(" "),
    item.finish === "nonfoil" ? "" : item.finish,
    item.condition,
    item.language.toLowerCase() === "en" ? "" : item.language.toUpperCase(),
  ]
    .filter(Boolean)
    .join(", ");
}
