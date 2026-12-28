import type { ReactNode } from "react";
import { Modal, StyleSheet, Text, View } from "react-native";

import { useTheme } from "../state/theme";
import { look, radii, spacing, type Colors } from "../theme";
import { KeyboardSpace } from "./KeyboardSpace";
import { Notice } from "./Notice";
import { PrimaryButton } from "./PrimaryButton";

/** Asks once more before something is cancelled, removed, or signed out. */
export function ConfirmDialog({
  visible,
  title,
  body,
  error,
  keepLabel,
  confirmLabel,
  busy = false,
  disabled = false,
  onKeep,
  onConfirm,
  children,
}: {
  visible: boolean;
  title: string;
  body: string;
  error?: string | null;
  keepLabel: string;
  confirmLabel: string;
  busy?: boolean;
  disabled?: boolean;
  onKeep: () => void;
  onConfirm: () => void;
  children?: ReactNode;
}) {
  const { styles } = useTheme(createStyles);
  return (
    <Modal animationType="fade" onRequestClose={onKeep} transparent visible={visible}>
      <KeyboardSpace inWindow style={styles.window}>
        <View style={styles.overlay}>
          <View style={styles.card}>
            <Text accessibilityRole="header" style={styles.title}>
              {title}
            </Text>
            <Text style={styles.body}>{body}</Text>
            {children}
            {error ? <Notice tone="danger">{error}</Notice> : null}
            <View style={styles.actions}>
              <PrimaryButton label={keepLabel} onPress={onKeep} variant="secondary" />
              <PrimaryButton
                disabled={disabled}
                label={confirmLabel}
                loading={busy}
                onPress={onConfirm}
                variant="danger"
              />
            </View>
          </View>
        </View>
      </KeyboardSpace>
    </Modal>
  );
}

const createStyles = (colors: Colors) => {
  const ui = look(colors);
  return StyleSheet.create({
    window: { flex: 1, backgroundColor: colors.overlay },
    overlay: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      padding: spacing.lg,
    },
    card: {
      width: "100%",
      maxWidth: 420,
      maxHeight: "100%",
      backgroundColor: colors.surface,
      borderRadius: 24,
      padding: 20,
      gap: spacing.md,
    },
    title: ui.title,
    body: ui.note,
    actions: { gap: spacing.sm, marginTop: spacing.xs, borderRadius: radii.md },
  });
};
