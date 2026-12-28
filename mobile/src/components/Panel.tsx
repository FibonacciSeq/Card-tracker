import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";

import { useTheme } from "../state/theme";
import { look, radii, shadow, spacing, type Colors } from "../theme";

/**
 * A group of related things on a page. `soft` is the page's one green panel and
 * `answer` is orange, for something the shop waits on the customer to decide.
 */
export function Panel({
  title,
  note,
  tone = "plain",
  children,
}: {
  title?: string;
  note?: string;
  tone?: "plain" | "soft" | "answer";
  children?: ReactNode;
}) {
  const { styles } = useTheme(createStyles);
  return (
    <View style={[styles.panel, tone === "soft" && styles.soft, tone === "answer" && styles.answer]}>
      {title || note ? (
        <View style={styles.top}>
          {title ? (
            <Text accessibilityRole="header" style={styles.title}>
              {title}
            </Text>
          ) : null}
          {note ? <Text style={[styles.note, tone !== "plain" && styles.noteOnTone]}>{note}</Text> : null}
        </View>
      ) : null}
      {children}
    </View>
  );
}

export type Fact = { label: string; value: string };

/** Plain label and value lines, for details that only need to be looked up. */
export function Facts({ rows }: { rows: (Fact | null | undefined | false)[] }) {
  const { styles } = useTheme(createStyles);
  return (
    <View style={styles.facts}>
      {rows.map((row) =>
        row ? (
          <View key={row.label} style={styles.fact}>
            <Text style={styles.factLabel}>{row.label}</Text>
            <Text style={styles.factValue}>{row.value}</Text>
          </View>
        ) : null,
      )}
    </View>
  );
}

const createStyles = (colors: Colors) => {
  const ui = look(colors);
  return StyleSheet.create({
    panel: ui.panel,
    soft: { borderRadius: 24, padding: 20, backgroundColor: colors.primarySoft, ...noShadow },
    answer: { borderRadius: 24, padding: 20, backgroundColor: colors.accentSoft, ...noShadow },
    top: { gap: 2 },
    title: ui.heading,
    note: ui.note,
    noteOnTone: { color: colors.ink },
    facts: { gap: spacing.sm },
    fact: { flexDirection: "row", justifyContent: "space-between", gap: spacing.lg, borderRadius: radii.sm },
    factLabel: ui.note,
    factValue: { ...ui.body, flex: 1, textAlign: "right" },
  });
};

const noShadow = { ...shadow.card, shadowOpacity: 0, elevation: 0 };
