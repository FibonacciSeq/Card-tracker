/** The typed whole number, or null when it is empty, broken or outside the limits. */
export function wholeNumber(text: string, min: number, max: number): number | null {
  const value = Number(text);
  return text.trim() !== "" && Number.isInteger(value) && value >= min && value <= max ? value : null;
}
