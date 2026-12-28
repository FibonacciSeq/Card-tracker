import type { ReactNode } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";

import { useWide } from "../state/wide";
import { spacing } from "../theme";

/**
 * Two columns side by side in a wide browser window, one after the other
 * everywhere else. The order never changes, so `left` always comes first.
 */
export function Columns({
  left,
  right,
  leftShare = 1,
  rightShare = 1,
  gap = spacing.lg,
}: {
  left: ReactNode;
  right: ReactNode;
  leftShare?: number;
  rightShare?: number;
  /** Between the parts of a column, as on the page around it. */
  gap?: number;
}) {
  const wide = useWide();
  return (
    <View style={wide ? styles.columns : { gap }}>
      <View style={[{ gap }, wide && { flexGrow: leftShare, flexShrink: 1, flexBasis: 0, minWidth: 0 }]}>{left}</View>
      <View style={[{ gap }, wide && { flexGrow: rightShare, flexShrink: 1, flexBasis: 0, minWidth: 0 }]}>
        {right}
      </View>
    </View>
  );
}

/** A list that shows two items next to each other in a wide browser window. */
export function Grid({ children }: { children: ReactNode }) {
  return <View style={useWide() ? styles.grid : styles.list}>{children}</View>;
}

const styles = StyleSheet.create({
  columns: { flexDirection: "row", alignItems: "flex-start", gap: spacing.xl },
  list: { gap: spacing.lg },
  // Only browsers get here, and there this keeps the panels of a row equally tall.
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    gap: spacing.lg,
  } as unknown as ViewStyle,
});
