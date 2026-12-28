import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";

import { useTheme } from "../state/theme";
import { look, spacing, type Colors } from "../theme";
import { Panel } from "./Panel";
import { StatusPill } from "./StatusPill";

/** The top of a hold or special order: where it stands, and the code to show at the shop. */
export function OrderHero({
  shopName,
  reference,
  status,
  message,
  children,
}: {
  shopName: string;
  reference: string;
  status: string;
  message: string;
  children?: ReactNode;
}) {
  const { styles } = useTheme(createStyles);
  return (
    <Panel tone="soft">
      <View style={styles.top}>
        <Text accessibilityRole="header" style={styles.shop}>
          {shopName}
        </Text>
        <StatusPill status={status} />
      </View>
      <View>
        <Text selectable style={styles.reference}>
          #{reference}
        </Text>
        <Text style={styles.message}>{message}</Text>
        {children}
      </View>
    </Panel>
  );
}

const createStyles = (colors: Colors) => {
  const ui = look(colors);
  return StyleSheet.create({
    top: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: spacing.md },
    shop: { ...ui.heading, flex: 1 },
    reference: ui.display,
    message: { ...ui.strong, marginTop: 6 },
  });
};
