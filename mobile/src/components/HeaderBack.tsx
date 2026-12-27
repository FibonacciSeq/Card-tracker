import { Ionicons } from "@expo/vector-icons";
import { Pressable, type ColorValue } from "react-native";

import { useLocale } from "../state/locale";
import { useTheme } from "../state/theme";
import { spacing } from "../theme";

/** Supplied by the navigator, so the arrow stays visible on any header. */
export type HeaderTint = { tintColor?: ColorValue };

type Props = HeaderTint & { onPress: () => void };

export function HeaderBack({ onPress, tintColor }: Props) {
  const { colors } = useTheme();
  const { t } = useLocale();
  return (
    <Pressable
      accessibilityLabel={t("Go back")}
      accessibilityRole="button"
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [{ marginLeft: spacing.xs }, pressed && { opacity: 0.6 }]}
    >
      <Ionicons name="arrow-back" size={24} color={typeof tintColor === "string" ? tintColor : colors.ink} />
    </Pressable>
  );
}
