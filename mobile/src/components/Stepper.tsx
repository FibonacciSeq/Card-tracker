import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useTheme } from "../state/theme";
import { radii, touch, type, type Colors } from "../theme";

export function Stepper({
  value,
  max,
  stretch = false,
  removeLabel,
  addLabel,
  onChange,
}: {
  value: number;
  max: number;
  /** As wide as the button it replaces. */
  stretch?: boolean;
  removeLabel: string;
  addLabel: string;
  onChange: (value: number) => void;
}) {
  const { colors, styles } = useTheme(createStyles);
  const full = value >= max;
  return (
    <View style={[styles.stepper, stretch && styles.stretch]}>
      <Pressable
        accessibilityLabel={removeLabel}
        accessibilityRole="button"
        onPress={() => onChange(value - 1)}
        style={({ pressed }) => [styles.button, pressed && styles.pressed]}
      >
        <Ionicons name="remove" size={18} color={colors.primary} />
      </Pressable>
      <Text style={styles.value}>{value}</Text>
      <Pressable
        accessibilityLabel={addLabel}
        accessibilityRole="button"
        accessibilityState={{ disabled: full }}
        disabled={full}
        onPress={() => onChange(value + 1)}
        style={({ pressed }) => [styles.button, pressed && styles.pressed, full && styles.off]}
      >
        <Ionicons name="add" size={18} color={colors.primary} />
      </Pressable>
    </View>
  );
}

const createStyles = (colors: Colors) =>
  StyleSheet.create({
    stepper: {
      flexDirection: "row",
      alignItems: "center",
      alignSelf: "flex-start",
      borderRadius: radii.pill,
      backgroundColor: colors.surfaceMuted,
    },
    stretch: { alignSelf: "stretch", justifyContent: "space-between" },
    button: { width: touch, height: touch, alignItems: "center", justifyContent: "center" },
    pressed: { opacity: 0.6 },
    off: { opacity: 0.35 },
    value: { minWidth: 20, textAlign: "center", color: colors.ink, fontSize: type.body, fontWeight: "600" },
  });
