import type { SettingsUpdate } from "../api/types";

export type ShopCurrency = NonNullable<SettingsUpdate["currency"]>;

/** What a shop can work in, as the API accepts them. */
export const SHOP_CURRENCIES: Record<ShopCurrency, string> = {
  EUR: "Euro",
  RSD: "Serbian dinar",
  USD: "US dollar",
  GBP: "British pound",
  CHF: "Swiss franc",
  JPY: "Japanese yen",
  CAD: "Canadian dollar",
  AUD: "Australian dollar",
};

export function isShopCurrency(code: string): code is ShopCurrency {
  return Object.hasOwn(SHOP_CURRENCIES, code);
}

/** "Serbian dinar (RSD)", or the bare code for one that is not on the list. */
export function currencyName(code: string): string {
  return isShopCurrency(code) ? `${SHOP_CURRENCIES[code]} (${code})` : code;
}
