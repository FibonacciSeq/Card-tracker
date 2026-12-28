import { Ionicons } from "@expo/vector-icons";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useTheme } from "../state/theme";
import { look, radii, spacing, touch, type, type Colors } from "../theme";

/** One choice out of a few short ones. */
export function Chip({
  label,
  icon,
  selected = false,
  accessibilityLabel,
  onPress,
}: {
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
  selected?: boolean;
  accessibilityLabel?: string;
  onPress: () => void;
}) {
  const { colors, styles } = useTheme(createStyles);
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      aria-pressed={selected}
      onPress={onPress}
      style={({ pressed }) => [styles.chip, selected && styles.selected, pressed && styles.pressed]}
    >
      {icon ? <Ionicons name={icon} size={16} color={selected ? colors.primary : colors.inkMuted} /> : null}
      <Text style={[styles.label, selected && styles.selectedLabel]}>{label}</Text>
    </Pressable>
  );
}

export function ChipRow({ label, note, children }: { label?: string; note?: string; children: ReactNode }) {
  const { styles } = useTheme(createStyles);
  return (
    <View style={styles.group}>
      {label ? <Text style={styles.groupLabel}>{label}</Text> : null}
      {note ? <Text style={styles.groupNote}>{note}</Text> : null}
      <View style={styles.row}>{children}</View>
    </View>
  );
}

const createStyles = (colors: Colors) => {
  const ui = look(colors);
  return StyleSheet.create({
    chip: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      minHeight: touch,
      minWidth: 52,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.line,
      backgroundColor: colors.surface,
      paddingHorizontal: 14,
    },
    selected: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
    label: { color: colors.ink, fontSize: type.small, lineHeight: 20 },
    selectedLabel: { color: colors.primary, fontWeight: "600" },
    pressed: ui.pressed,
    group: { gap: 6 },
    groupLabel: ui.label,
    groupNote: ui.small,
    row: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  });
};
