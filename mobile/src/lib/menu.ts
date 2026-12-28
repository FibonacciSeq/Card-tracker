export type MenuPage = "home" | "favorites" | "wishlist" | "alerts" | "requests" | "account";

/** The menu entry a page belongs to; shops and holds belong to none. */
export function menuPage(pathname: string): MenuPage | null {
  const [first] = pathname.split("/").filter(Boolean);
  switch (first) {
    case undefined:
      return "home";
    case "favorites":
    case "wishlist":
    case "alerts":
    case "requests":
    case "account":
      return first;
    case "notifications":
      return "account";
    default:
      return null;
  }
}

/** Whether the page has a search field of its own for the menu. */
export function hasOwnSearch(pathname: string): boolean {
  const parts = pathname.split("/").filter(Boolean);
  return parts.length === 0 || (parts.length === 2 && parts[0] === "shop");
}
