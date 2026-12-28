import { Ionicons } from "@expo/vector-icons";
import { useState, type ComponentRef, type Ref } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { useLocale } from "../state/locale";
import { useTheme } from "../state/theme";
import { radii, spacing, type, type Colors } from "../theme";

type SearchFieldProps = {
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  inputRef?: Ref<ComponentRef<typeof TextInput>>;
  /** Taller and fully rounded, for the top of the home screen. */
  large?: boolean;
};

export function SearchField({ value, onChangeText, placeholder, inputRef, large = false }: SearchFieldProps) {
  const { colors, styles } = useTheme(createStyles);
  const { t } = useLocale();
  const [focused, setFocused] = useState(false);
  return (
    <View style={[styles.wrap, large && styles.large, focused && styles.focused]}>
      <Ionicons name="search" size={18} color={colors.inkMuted} />
      <TextInput
        ref={inputRef}
        accessibilityLabel={placeholder}
        autoCapitalize="none"
        autoCorrect={false}
        onBlur={() => setFocused(false)}
        onChangeText={onChangeText}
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
          hitSlop={10}
          onPress={() => onChangeText("")}
        >
          <Ionicons name="close-circle" size={19} color={colors.inkMuted} />
        </Pressable>
      ) : null}
    </View>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  wrap: {
    minHeight: 48,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  large: { minHeight: 52, borderRadius: radii.pill, paddingHorizontal: spacing.lg },
  /** Follows the rounded field; the browser would box the text inside it. */
  focused: { borderColor: colors.primary, outlineColor: colors.primary, outlineStyle: "solid", outlineWidth: 1 },
  input: {
    outlineStyle: "solid",
    outlineWidth: 0,
    flex: 1,
    color: colors.ink,
    fontSize: type.body,
    paddingVertical: spacing.md,
  },
});
