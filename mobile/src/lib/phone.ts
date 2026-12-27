export function normalizePhone(value: string): string {
  return value.trim();
}

export function isValidPhone(value: string): boolean {
  const phone = normalizePhone(value);
  if (!phone) return false;

  const digits = phone.replace(/\D/g, "");
  const allowed = /^[+0-9\s()./\-]+$/;
  const hasBadPlus = (phone.match(/\+/g) ?? []).length > 1 || (phone.includes("+") && !phone.startsWith("+"));

  return allowed.test(phone) && !hasBadPlus && digits.length >= 7 && digits.length <= 15;
}
