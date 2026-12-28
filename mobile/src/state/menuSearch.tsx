import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

type MenuSearchPlace = {
  /** The spot in the top menu for the search field of the page in view. */
  place: Element | null;
  setPlace: (place: Element | null) => void;
};

const MenuSearchContext = createContext<MenuSearchPlace | null>(null);

export function MenuSearchProvider({ children }: { children: ReactNode }) {
  const [place, setPlace] = useState<Element | null>(null);
  const value = useMemo(() => ({ place, setPlace }), [place]);
  return <MenuSearchContext.Provider value={value}>{children}</MenuSearchContext.Provider>;
}

export function useMenuSearchPlace(): MenuSearchPlace {
  const context = useContext(MenuSearchContext);
  if (!context) throw new Error("useMenuSearchPlace must be used inside MenuSearchProvider");
  return context;
}
