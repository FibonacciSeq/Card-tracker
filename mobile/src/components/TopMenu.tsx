import { Ionicons } from "@expo/vector-icons";
import { Link, usePathname, useRouter, type Href } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { hasOwnSearch, menuPage, type MenuPage } from "../lib/menu";
import { useLocale } from "../state/locale";
import { useMenuSearchPlace } from "../state/menuSearch";
import { useTheme } from "../state/theme";
import { look, menuHeight, radii, spacing, touch, widePageWidth, type Colors } from "../theme";
import { SearchField } from "./SearchField";

const PAGES: { page: MenuPage; href: Href; label: string }[] = [
  { page: "home", href: "/", label: "Home" },
  { page: "favorites", href: "/favorites", label: "Favorites" },
  { page: "wishlist", href: "/wishlist", label: "Wishlist" },
  { page: "alerts", href: "/alerts", label: "alerts" },
  { page: "requests", href: "/requests", label: "requests" },
];

/** Replaces the tab bar in a wide browser window, and stays on every page. */
export function TopMenu() {
  const { colors, styles } = useTheme(createStyles);
  const { t } = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const { setPlace } = useMenuSearchPlace();
  const current = menuPage(pathname);

  return (
    <View role="navigation" style={styles.bar}>
      <View style={styles.row}>
        <View style={styles.links}>
          {PAGES.map(({ page, href, label }) => (
            <MenuLink key={page} current={current === page} href={href} label={t(label)} page={page} />
          ))}
        </View>
        <View style={styles.search}>
          <View ref={setPlace as never} />
          {hasOwnSearch(pathname) ? null : <FindCard />}
        </View>
        <Pressable
          accessibilityHint={t("Opens the camera to scan a QR code at a shop")}
          accessibilityLabel={t("Scan a shop code")}
          accessibilityRole="button"
          onPress={() => router.push("/scan")}
          style={({ pressed }) => [styles.scan, pressed && styles.pressed]}
        >
          <Ionicons name="qr-code-outline" size={21} color={colors.ink} />
        </Pressable>
        <View style={styles.account}>
          <MenuLink current={current === "account"} href="/account" label={t("Account")} page="account" />
        </View>
      </View>
    </View>
  );
}

function MenuLink({
  current,
  href,
  label,
  page,
}: {
  current: boolean;
  href: Href;
  label: string;
  page: MenuPage;
}) {
  const { styles } = useTheme(createStyles);
  return (
    // Goes back to the menu pages instead of stacking new copies of them.
    <Link asChild dismissTo href={href}>
      <Pressable
        aria-current={current ? "page" : undefined}
        // The link hands its style on, which only works for a plain one.
        style={StyleSheet.flatten([styles.link, current && styles.linkCurrent])}
        testID={`menu-${page}`}
      >
        <Text style={[styles.linkLabel, current && styles.linkLabelCurrent]}>{label}</Text>
      </Pressable>
    </Link>
  );
}

/** On pages without a search of their own, this one leads to the home page's. */
function FindCard() {
  const { t } = useLocale();
  const router = useRouter();
  const [search, setSearch] = useState("");
  return (
    <SearchField
      value={search}
      onChangeText={setSearch}
      onSubmit={() => {
        const q = search.trim();
        if (q) router.dismissTo({ pathname: "/", params: { q } });
      }}
      placeholder={t("Find a card")}
    />
  );
}

const createStyles = (colors: Colors) => {
  const ui = look(colors);
  return StyleSheet.create({
    bar: {
      height: menuHeight,
      backgroundColor: colors.background,
      borderBottomWidth: 1,
      borderBottomColor: colors.line,
    },
    row: {
      flex: 1,
      width: "100%",
      maxWidth: widePageWidth,
      alignSelf: "center",
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
    },
    // The words, not their larger touch areas, stand at the edges of the page.
    links: { flexDirection: "row", gap: 2, marginLeft: -spacing.md },
    account: { marginRight: -spacing.md },
    link: { minHeight: touch, justifyContent: "center", borderRadius: radii.pill, paddingHorizontal: spacing.md },
    linkCurrent: { backgroundColor: colors.primarySoft },
    linkLabel: { ...ui.label, color: colors.inkMuted },
    linkLabelCurrent: { color: colors.primary },
    search: { flex: 1, minWidth: 0 },
    scan: { width: touch, height: touch, alignItems: "center", justifyContent: "center" },
    pressed: ui.pressed,
  });
};
