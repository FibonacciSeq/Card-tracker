import type { ReactElement, ReactNode } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type RefreshControlProps,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTheme } from "../state/theme";
import { look, pageWidth, spacing, type Colors } from "../theme";

/** The scrolling body of a page: same edges, width and rhythm everywhere. */
export function Page({
  children,
  topInset = 0,
  refreshControl,
}: {
  children: ReactNode;
  /** Room for the status bar on pages without a navigation bar. */
  topInset?: number;
  refreshControl?: ReactElement<RefreshControlProps>;
}) {
  const { styles } = useTheme(createStyles);
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.screen}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: topInset + spacing.sm, paddingBottom: insets.bottom + spacing.xxl },
        ]}
        keyboardShouldPersistTaps="handled"
        refreshControl={refreshControl}
        showsVerticalScrollIndicator={false}
      >
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** What a page is for, in one or two plain sentences on the page itself. */
export function PageIntro({ title, children }: { title?: string; children: ReactNode }) {
  const { styles } = useTheme(createStyles);
  return (
    <View style={styles.intro}>
      {title ? (
        <Text accessibilityRole="header" style={styles.title}>
          {title}
        </Text>
      ) : null}
      <Text style={styles.note}>{children}</Text>
    </View>
  );
}

const createStyles = (colors: Colors) => {
  const ui = look(colors);
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: {
      width: "100%",
      maxWidth: pageWidth,
      alignSelf: "center",
      paddingHorizontal: spacing.lg,
      gap: spacing.lg,
    },
    intro: { gap: spacing.xs, marginHorizontal: 4 },
    title: ui.title,
    note: ui.note,
  });
};
