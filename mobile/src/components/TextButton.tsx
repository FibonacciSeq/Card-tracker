import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from "react-native";

import { useTheme } from "../state/theme";
import { look, spacing, type, type Colors } from "../theme";

/**
 * A quiet action next to the main one. Cancelling and deleting start here too,
 * because they always ask again before anything happens.
 */
export function TextButton({
  label,
  icon,
  tone = "primary",
  align = "center",
  disabled = false,
  accessibilityLabel,
  accessibilityHint,
  onPress,
  style,
}: {
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
  tone?: "primary" | "danger";
  align?: "start" | "center";
  disabled?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors, styles } = useTheme(createStyles);
  const color = disabled ? colors.inkMuted : tone === "danger" ? colors.danger : colors.primary;
  return (
    <Pressable
      accessibilityHint={accessibilityHint}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.button, align === "start" && styles.start, pressed && styles.pressed, style]}
    >
      {icon ? <Ionicons name={icon} size={18} color={color} /> : null}
      <Text style={[styles.label, { color }]}>{label}</Text>
    </Pressable>
  );
}

const createStyles = (colors: Colors) => {
  const ui = look(colors);
  return StyleSheet.create({
    button: {
      ...ui.plainButton,
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
    },
    start: { alignSelf: "flex-start", paddingHorizontal: spacing.xs },
    label: { fontSize: type.body, fontWeight: "600" },
    pressed: ui.pressed,
  });
};
