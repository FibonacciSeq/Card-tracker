import { useState } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";

import { useLocale } from "../state/locale";
import { useTheme } from "../state/theme";
import { radii, spacing, type, type Colors } from "../theme";

type FieldProps = {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  error?: string | null;
} & Pick<
  TextInputProps,
  | "autoCapitalize"
  | "autoComplete"
  | "autoCorrect"
  | "editable"
  | "keyboardType"
  | "maxLength"
  | "multiline"
  | "numberOfLines"
  | "onBlur"
  | "onFocus"
  | "onSubmitEditing"
  | "returnKeyType"
  | "secureTextEntry"
  | "textContentType"
>;

export function Field({
  label,
  value,
  onChangeText,
  placeholder,
  error,
  multiline,
  secureTextEntry,
  ...rest
}: FieldProps) {
  const { colors, styles } = useTheme(createStyles);
  const { t } = useLocale();
  const [passwordVisible, setPasswordVisible] = useState(false);
  const isPassword = secureTextEntry === true && !multiline;
  const actualSecure = isPassword && !passwordVisible;

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{label}</Text>
      <View style={isPassword ? styles.inputRow : undefined}>
        <TextInput
          accessibilityLabel={label}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.inkMuted}
          style={[
            styles.input,
            multiline && styles.multiline,
            error && styles.inputError,
            isPassword && styles.inputWithToggle,
          ]}
          value={value}
          multiline={multiline}
          secureTextEntry={actualSecure}
          {...rest}
        />
        {isPassword ? (
          <Pressable
            accessibilityLabel={passwordVisible ? t("hidePassword") : t("showPassword")}
            accessibilityRole="button"
            hitSlop={6}
            onPress={() => setPasswordVisible((current) => !current)}
            style={({ pressed }) => [
              styles.toggle,
              error && styles.toggleError,
              pressed && styles.togglePressed,
            ]}
          >
            <Text style={styles.toggleText}>{passwordVisible ? t("hide") : t("show")}</Text>
          </Pressable>
        ) : null}
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  wrap: { gap: 6 },
  label: {
    color: colors.ink,
    fontSize: type.body,
    lineHeight: 21,
    fontWeight: "600",
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "stretch",
  },
  input: {
    minHeight: 48,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    color: colors.ink,
    fontSize: type.body,
  },
  inputWithToggle: {
    flex: 1,
    borderTopRightRadius: 0,
    borderBottomRightRadius: 0,
  },
  multiline: {
    minHeight: 88,
    textAlignVertical: "top",
  },
  inputError: {
    borderColor: colors.danger,
  },
  toggle: {
    minWidth: 56,
    paddingHorizontal: spacing.sm,
    borderWidth: 1,
    borderLeftWidth: 0,
    borderColor: colors.line,
    borderTopRightRadius: radii.md,
    borderBottomRightRadius: radii.md,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  togglePressed: {
    opacity: 0.7,
  },
  toggleError: {
    borderColor: colors.danger,
  },
  toggleText: {
    color: colors.ink,
    fontSize: type.small,
    fontWeight: "600",
  },
  error: {
    color: colors.danger,
    fontSize: type.small,
    lineHeight: 20,
  },
});
