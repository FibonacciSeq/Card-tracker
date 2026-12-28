import { Ionicons } from "@expo/vector-icons";
import { StyleSheet, Text, View } from "react-native";

import { useTheme } from "../state/theme";
import { look, radii, spacing, type Colors } from "../theme";

export type NoticeTone = "info" | "success" | "danger";

const ICONS: Record<NoticeTone, keyof typeof Ionicons.glyphMap> = {
  info: "information-circle-outline",
  success: "checkmark-circle-outline",
  danger: "alert-circle-outline",
};

/** A short message about what just happened or what to know. */
export function Notice({
  tone = "info",
  title,
  children,
}: {
  tone?: NoticeTone;
  title?: string;
  children: string;
}) {
  const { colors, styles } = useTheme(createStyles);
  return (
    <View
      accessibilityLiveRegion={tone === "danger" ? "assertive" : undefined}
      role={tone === "danger" ? "alert" : undefined}
      style={[styles.box, tone === "success" && styles.success, tone === "danger" && styles.danger]}
    >
      <Ionicons
        name={ICONS[tone]}
        size={20}
        color={tone === "danger" ? colors.danger : tone === "success" ? colors.success : colors.inkMuted}
      />
      <View style={styles.text}>
        {title ? <Text style={styles.title}>{title}</Text> : null}
        <Text style={[styles.body, tone === "danger" && styles.dangerText]}>{children}</Text>
      </View>
    </View>
  );
}

const createStyles = (colors: Colors) => {
  const ui = look(colors);
  return StyleSheet.create({
    box: {
      flexDirection: "row",
      gap: spacing.md,
      borderRadius: radii.md,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      backgroundColor: colors.surfaceMuted,
    },
    success: { backgroundColor: colors.successSoft },
    danger: { backgroundColor: colors.dangerSoft },
    text: { flex: 1 },
    title: ui.label,
    body: ui.body,
    dangerText: { color: colors.danger },
  });
};
