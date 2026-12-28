import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useTheme } from "../state/theme";
import { look, radii, spacing, type Colors } from "../theme";

/** One choice out of a list of longer ones. */
export function RadioRow({
  label,
  hint,
  selected,
  onPress,
}: {
  label: string;
  hint?: string;
  selected: boolean;
  onPress: () => void;
}) {
  const { colors, styles } = useTheme(createStyles);
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      aria-checked={selected}
      onPress={onPress}
      style={({ pressed }) => [styles.row, selected && styles.selected, pressed && styles.pressed]}
    >
      <Ionicons
        color={selected ? colors.primary : colors.inkMuted}
        name={selected ? "radio-button-on" : "radio-button-off"}
        size={20}
      />
      <View style={styles.text}>
        <Text style={styles.label}>{label}</Text>
        {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      </View>
    </Pressable>
  );
}

const createStyles = (colors: Colors) => {
  const ui = look(colors);
  return StyleSheet.create({
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.md,
      minHeight: 48,
      borderRadius: radii.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    selected: { backgroundColor: colors.primarySoft },
    text: { flex: 1, minWidth: 0 },
    label: ui.body,
    hint: ui.small,
    pressed: ui.pressed,
  });
};
