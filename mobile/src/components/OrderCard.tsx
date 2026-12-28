import { Pressable, StyleSheet, Text, View } from "react-native";

import { useTheme } from "../state/theme";
import { look, spacing, type Colors } from "../theme";
import { StatusPill } from "./StatusPill";

/** A hold or a special order in a list: whose it is, how it stands, and what it costs. */
export function OrderCard({
  title,
  subtitle,
  reference,
  status,
  detail,
  price,
  accessibilityHint,
  onPress,
}: {
  title: string;
  subtitle?: string;
  reference: string;
  status: string;
  detail?: string;
  price?: string;
  accessibilityHint: string;
  onPress: () => void;
}) {
  const { styles } = useTheme(createStyles);
  return (
    <Pressable
      accessibilityHint={accessibilityHint}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <View style={styles.line}>
        <Text numberOfLines={2} style={styles.title}>
          {title}
        </Text>
        <StatusPill status={status} />
      </View>
      <View style={styles.line}>
        <View style={styles.text}>
          {subtitle ? <Text style={styles.small}>{subtitle}</Text> : null}
          <Text style={styles.small}>#{reference}</Text>
          {detail ? <Text style={styles.small}>{detail}</Text> : null}
        </View>
        {price ? <Text style={styles.price}>{price}</Text> : null}
      </View>
    </Pressable>
  );
}

const createStyles = (colors: Colors) => {
  const ui = look(colors);
  return StyleSheet.create({
    card: { ...ui.panel, gap: 2 },
    pressed: ui.pressed,
    line: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: spacing.md },
    text: { flex: 1, minWidth: 0 },
    title: { ...ui.strong, flex: 1, alignSelf: "center" },
    small: ui.small,
    price: ui.label,
  });
};
