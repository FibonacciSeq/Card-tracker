import { Platform, useWindowDimensions } from "react-native";

import { pageWidth } from "../theme";

/**
 * The empty space on each side of the page in a wide browser window. The bars
 * above and below use it to line up with the page. In the phone apps the system
 * places the bars itself.
 */
export function useBarInset(): number {
  const { width } = useWindowDimensions();
  return Platform.OS === "web" ? Math.max(0, (width - pageWidth) / 2) : 0;
}
