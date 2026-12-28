import { Platform, useWindowDimensions } from "react-native";

import { pageWidth, widePageFrom, widePageWidth } from "../theme";

/** A browser window with room for two columns. Phones and tablets keep one. */
export function useWide(): boolean {
  const { width } = useWindowDimensions();
  return Platform.OS === "web" && width >= widePageFrom;
}

/** The widest a page gets in this window. */
export function usePageWidth(): number {
  return useWide() ? widePageWidth : pageWidth;
}

/**
 * The empty space on each side of the page in a wide browser window. The bars
 * above and below use it to line up with the page. In the phone apps the system
 * places the bars itself.
 */
export function useBarInset(): number {
  const { width } = useWindowDimensions();
  const page = usePageWidth();
  return Platform.OS === "web" ? Math.max(0, (width - page) / 2) : 0;
}
