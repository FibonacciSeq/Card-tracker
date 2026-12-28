import { Ionicons } from "@expo/vector-icons";
import { useState, type ComponentRef, type Ref } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { useLocale } from "../state/locale";
import { useTheme } from "../state/theme";
import { radii, spacing, touch, type, type Colors } from "../theme";

type SearchFieldProps = {
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  /** Called on Enter. */
  onSubmit?: () => void;
  inputRef?: Ref<ComponentRef<typeof TextInput>>;
};

export function SearchField({ value, onChangeText, placeholder, onSubmit, inputRef }: SearchFieldProps) {
  const { colors, styles } = useTheme(createStyles);
  const { t } = useLocale();
  const [focused, setFocused] = useState(false);
  return (
    <View style={[styles.wrap, focused && styles.focused]}>
      <Ionicons name="search" size={18} color={colors.inkMuted} />
      <TextInput
        ref={inputRef}
        accessibilityLabel={placeholder}
        autoCapitalize="none"
        autoCorrect={false}
        onBlur={() => setFocused(false)}
        onChangeText={onChangeText}
        onSubmitEditing={onSubmit}
        onFocus={() => setFocused(true)}
        placeholder={placeholder}
        placeholderTextColor={colors.inkMuted}
        returnKeyType="search"
        style={styles.input}
        value={value}
      />
      {value.length > 0 ? (
        <Pressable
          accessibilityLabel={t("Clear search")}
          accessibilityRole="button"
          onPress={() => onChangeText("")}
          style={styles.clear}
        >
          <Ionicons name="close-circle" size={19} color={colors.inkMuted} />
        </Pressable>
      ) : null}
    </View>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  wrap: {
    minHeight: 52,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    paddingLeft: spacing.lg,
    paddingRight: spacing.xs,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  /** Follows the rounded field; the browser would box the text inside it. */
  focused: { borderColor: colors.primary, outlineColor: colors.primary, outlineStyle: "solid", outlineWidth: 1 },
  clear: { width: touch, height: touch, alignItems: "center", justifyContent: "center" },
  input: {
    outlineStyle: "solid",
    outlineWidth: 0,
    flex: 1,
    color: colors.ink,
    fontSize: type.body,
    paddingVertical: spacing.md,
  },
});
