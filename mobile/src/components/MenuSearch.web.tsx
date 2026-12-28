import { useIsFocused } from "expo-router";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

import { useMenuSearchPlace } from "../state/menuSearch";
import { useWide } from "../state/wide";

/**
 * Shows a page's own search field in the top menu of a wide window, and where
 * the page puts it otherwise. Pages below the current one stay loaded, so only
 * the page in view may use the menu.
 */
export function MenuSearch({ children }: { children: ReactNode }) {
  const wide = useWide();
  const focused = useIsFocused();
  const { place } = useMenuSearchPlace();
  if (!wide) return children;
  return place && focused ? createPortal(children, place) : null;
}
