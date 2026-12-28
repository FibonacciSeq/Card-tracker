import { useContext, type ReactNode } from "react";
import { KeyboardAvoidingView, type StyleProp, type ViewStyle } from "react-native";
import { HeaderHeightContext } from "expo-router/react-navigation";

/**
 * Ends above the on-screen keyboard, so the field being filled in stays in
 * sight. Phones draw the keyboard over the app; browsers make room themselves.
 */
export function KeyboardSpace({
  children,
  style,
  inWindow = false,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Inside a `Modal`, which starts at the top of the screen, over the header. */
  inWindow?: boolean;
}) {
  const header = useContext(HeaderHeightContext) ?? 0;
  return (
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={inWindow ? 0 : header} style={style}>
      {children}
    </KeyboardAvoidingView>
  );
}
