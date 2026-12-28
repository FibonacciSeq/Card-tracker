import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet } from "react-native";

import { useTheme } from "../state/theme";
import { touch } from "../theme";

/** Keeps a shop or a card close; the label says which one. */
export function HeartButton({ saved, label, onPress }: { saved: boolean; label: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    >
      <Ionicons name={saved ? "heart" : "heart-outline"} size={22} color={colors.primary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { width: touch, height: touch, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.6 },
});
