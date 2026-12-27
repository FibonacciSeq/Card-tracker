import { Ionicons } from "@expo/vector-icons";
import { Tabs } from "expo-router/js-tabs";
import type { ComponentProps } from "react";
import { Platform, useColorScheme, type ColorValue } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useLocale } from "../../state/locale";
import { usePreferences } from "../../state/preferences";
import { colors, type } from "../../theme";

type IoniconName = ComponentProps<typeof Ionicons>["name"];

function TabIcon({
  active,
  color,
  focused,
  inactive,
  size,
}: {
  active: IoniconName;
  color: ColorValue;
  focused: boolean;
  inactive: IoniconName;
  size: number;
}) {
  const iconColor = color == null || typeof color === "number" ? colors.inkMuted : color;
  return <Ionicons color={iconColor} name={focused ? active : inactive} size={size} />;
}

function tabIcon(active: IoniconName, inactive: IoniconName) {
  return function renderTabIcon({
    color,
    focused,
    size,
  }: {
    color: ColorValue;
    focused: boolean;
    size: number;
  }) {
    return (
      <TabIcon active={active} color={color} focused={focused} inactive={inactive} size={size} />
    );
  };
}

/** Compact web tab bar: 1px top border, 5px top padding, the 28px icon and a 16px
 *  label line that ends at the browser's bottom edge. The navigator's own 5px
 *  bottom padding sits behind the label, so the label must never shrink to
 *  avoid it (see `tabBarLabelStyle`), or the bottom of its text is cut off.
 */
const WEB_TAB_BAR_HEIGHT = 1 + 5 + 28 + 16;

export default function TabsLayout() {
  const { t } = useLocale();
  const insets = useSafeAreaInsets();
  const systemScheme = useColorScheme();
  const { preferences } = usePreferences();
  const effectiveScheme =
    preferences.appearance === "system" ? systemScheme ?? "light" : preferences.appearance;
  const navColors =
    effectiveScheme === "dark"
      ? { background: "#121614", ink: "#F5F0E6" }
      : { background: colors.background, ink: colors.ink };

  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: navColors.background },
        headerTintColor: navColors.ink,
        headerTitleStyle: { fontWeight: "800", fontSize: type.heading },
        headerShadowVisible: false,
        sceneStyle: { backgroundColor: colors.background },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.inkMuted,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.line,
          flexShrink: 0,
          // Only devices that report a bottom inset, such as an iPhone's home
          // indicator, get extra room below the labels.
          ...(Platform.OS === "web"
            ? {
                height: WEB_TAB_BAR_HEIGHT + insets.bottom,
                paddingBottom: insets.bottom,
              }
            : {}),
        },
        tabBarLabelStyle: {
          fontSize: type.tiny,
          fontWeight: "700",
          // Web text shrinks to fit its column and hides the overflow, so a
          // tight tab would clip the label instead of letting it keep its line.
          ...(Platform.OS === "web" ? { flexShrink: 0 } : {}),
        },
        tabBarLabelPosition: "below-icon",
        tabBarHideOnKeyboard: true,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          headerShown: false,
          title: t("Home"),
          tabBarLabel: t("Home"),
          tabBarAccessibilityLabel: t("Home"),
          tabBarButtonTestID: "tab-home",
          tabBarIcon: tabIcon("home", "home-outline"),
        }}
      />
      <Tabs.Screen
        name="favorites"
        options={{
          title: t("Favorites"),
          tabBarLabel: t("Favorites"),
          tabBarAccessibilityLabel: t("Favorites"),
          tabBarButtonTestID: "tab-favorites",
          tabBarIcon: tabIcon("heart", "heart-outline"),
        }}
      />
      <Tabs.Screen
        name="wishlist"
        options={{
          title: t("Wishlist"),
          tabBarLabel: t("Wishlist"),
          tabBarAccessibilityLabel: t("Wishlist"),
          tabBarButtonTestID: "tab-wishlist",
          tabBarIcon: tabIcon("bookmark", "bookmark-outline"),
        }}
      />
      <Tabs.Screen
        name="alerts"
        options={{
          title: t("Restock alerts"),
          tabBarLabel: t("alerts"),
          tabBarAccessibilityLabel: t("Restock alerts"),
          tabBarButtonTestID: "tab-alerts",
          tabBarIcon: tabIcon("notifications", "notifications-outline"),
        }}
      />
      <Tabs.Screen
        name="requests"
        options={{
          title: t("Special orders"),
          tabBarLabel: t("requests"),
          tabBarAccessibilityLabel: t("Special orders"),
          tabBarButtonTestID: "tab-requests",
          tabBarIcon: tabIcon("sparkles", "sparkles-outline"),
        }}
      />
      <Tabs.Screen
        name="account"
        options={{
          title: t("Your account"),
          tabBarLabel: t("Account"),
          tabBarAccessibilityLabel: t("Your account"),
          tabBarButtonTestID: "tab-account",
          tabBarIcon: tabIcon("person-circle", "person-circle-outline"),
        }}
      />
    </Tabs>
  );
}
