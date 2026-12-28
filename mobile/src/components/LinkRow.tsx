import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useTheme } from "../state/theme";
import { look, spacing, type Colors } from "../theme";

/** Leads to another page, or does one small thing such as saving a card. */
export function LinkRow({
  icon,
  title,
  body,
  accessibilityLabel,
  accessibilityHint,
  opensPage = true,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  body?: string;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  opensPage?: boolean;
  onPress: () => void;
}) {
  const { colors, styles } = useTheme(createStyles);
  return (
    <Pressable
      accessibilityHint={accessibilityHint}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <Ionicons name={icon} size={22} color={colors.primary} />
      <View style={styles.text}>
        <Text style={styles.title}>{title}</Text>
        {body ? <Text style={styles.body}>{body}</Text> : null}
      </View>
      {opensPage ? <Ionicons name="chevron-forward" size={18} color={colors.inkMuted} /> : null}
    </Pressable>
  );
}

const createStyles = (colors: Colors) => {
  const ui = look(colors);
  return StyleSheet.create({
    row: { ...ui.panel, minHeight: 60, flexDirection: "row", alignItems: "center", paddingVertical: spacing.md },
    text: { flex: 1, minWidth: 0 },
    title: ui.label,
    body: ui.small,
    pressed: ui.pressed,
  });
};
