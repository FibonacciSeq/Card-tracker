import { Ionicons } from "@expo/vector-icons";
import { Platform, Pressable, StyleSheet, type ColorValue } from "react-native";

import { useBarInset } from "../state/barInset";
import { useLocale } from "../state/locale";
import { useTheme } from "../state/theme";
import { spacing, touch } from "../theme";

/** Supplied by the navigator, so the arrow stays visible on any header. */
export type HeaderTint = { tintColor?: ColorValue };

type Props = HeaderTint & { onPress: () => void };

export function HeaderBack({ onPress, tintColor }: Props) {
  const { colors } = useTheme();
  const { t } = useLocale();
  const inset = useBarInset();
  return (
    <Pressable
      accessibilityLabel={t("Go back")}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.button, { marginLeft: inset + EDGE }, pressed && styles.pressed]}
    >
      <Ionicons name="arrow-back" size={24} color={typeof tintColor === "string" ? tintColor : colors.ink} />
    </Pressable>
  );
}

/** Puts the arrow itself, not its larger touch area, above the edge of the page. */
const EDGE = Platform.OS === "web" ? spacing.sm : 0;

const styles = StyleSheet.create({
  button: { width: touch, height: touch, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.6 },
});
