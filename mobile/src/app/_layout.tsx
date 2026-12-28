import { DefaultTheme, Stack, ThemeProvider, usePathname, useRouter, type Href } from "expo-router";
import { NavigationBar } from "expo-navigation-bar";
import { StatusBar } from "expo-status-bar";
import { focusManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useMemo, type ReactNode } from "react";
import { AppState, Platform, StyleSheet, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { HeaderBack, type HeaderTint } from "../components/HeaderBack";
import { TopMenu } from "../components/TopMenu";
import { goBackOrHome } from "../lib/navigation";
import { hydrateQueryClient, persistQueryCache } from "../lib/queryCache";
import { syncViewportHeight } from "../lib/viewportHeight";
import { useTheme } from "../state/theme";
import { type } from "../theme";
import { AuthProvider, useAuth } from "../state/auth";
import { CartProvider } from "../state/cart";
import { FavoritesProvider } from "../state/favorites";
import { LocaleProvider, useLocale } from "../state/locale";
import { MenuSearchProvider } from "../state/menuSearch";
import { PreferencesProvider } from "../state/preferences";
import { PushProvider } from "../state/push";
import { ReservationsProvider } from "../state/reservations";
import { RestockAlertsProvider } from "../state/restockAlerts";
import { SpecialOrdersProvider } from "../state/specialOrders";
import { useWide } from "../state/wide";
import { WishlistProvider } from "../state/wishlist";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: 1,
      refetchOnWindowFocus: false,
      networkMode: "offlineFirst",
    },
  },
});

void hydrateQueryClient(queryClient);
queryClient.getQueryCache().subscribe(() => {
  void persistQueryCache(queryClient);
});

export default function RootLayout() {
  useEffect(() => {
    if (Platform.OS === "web") return syncViewportHeight();
    // Browsers report this by themselves: refresh on return, rest in between.
    const subscription = AppState.addEventListener("change", (state) => {
      focusManager.setFocused(state === "active");
    });
    return () => subscription.remove();
  }, []);

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <PreferencesProvider>
          <LocaleProvider>
            <AuthProvider>
              <PushProvider>
                <CartProvider>
                  <FavoritesProvider>
                    <WishlistProvider>
                      <ReservationsProvider>
                        <RestockAlertsProvider>
                          <SpecialOrdersProvider>
                            <ThemedSystemBars />
                            <NavigationTheme>
                              <MenuSearchProvider>
                                <Frame />
                              </MenuSearchProvider>
                            </NavigationTheme>
                          </SpecialOrdersProvider>
                        </RestockAlertsProvider>
                      </ReservationsProvider>
                    </WishlistProvider>
                  </FavoritesProvider>
                </CartProvider>
              </PushProvider>
            </AuthProvider>
          </LocaleProvider>
        </PreferencesProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

/** The navigator, below a menu that stays in place in a wide browser window. */
function Frame() {
  const wide = useWide();
  return (
    <View style={styles.frame}>
      {wide ? <TopMenu /> : null}
      <View style={styles.frame}>
        <RootNavigator />
      </View>
    </View>
  );
}

function ThemedSystemBars() {
  const { scheme, colors } = useTheme();
  useEffect(() => {
    if (Platform.OS !== "web") return;
    // The browser's own parts: scroll bars, form controls, and overscroll.
    document.documentElement.style.colorScheme = scheme;
    document.documentElement.style.backgroundColor = colors.background;
    document.body.style.backgroundColor = colors.background;
  }, [scheme, colors]);
  const style = scheme === "dark" ? "light" : "dark";
  return (
    <>
      <StatusBar style={style} />
      {/* Android's own buttons at the bottom, on phones that show them. */}
      {Platform.OS === "android" ? <NavigationBar style={style} /> : null}
    </>
  );
}

/** In browsers the navigator picks its own font; the pages use the system one. */
const navigationFonts =
  Platform.OS === "web"
    ? (Object.fromEntries(
        Object.entries(DefaultTheme.fonts).map(([name, font]) => [name, { ...font, fontFamily: "System" }]),
      ) as typeof DefaultTheme.fonts)
    : DefaultTheme.fonts;

/** Colours the navigator itself paints, such as the layer behind each screen. */
function NavigationTheme({ children }: { children: ReactNode }) {
  const { scheme, colors } = useTheme();
  const value = useMemo(
    () => ({
      ...DefaultTheme,
      fonts: navigationFonts,
      dark: scheme === "dark",
      colors: {
        primary: colors.primary,
        background: colors.background,
        card: colors.surface,
        text: colors.ink,
        border: colors.line,
        notification: colors.danger,
      },
    }),
    [scheme, colors],
  );
  return <ThemeProvider value={value}>{children}</ThemeProvider>;
}

/** For pages that open from a link too, where there is nothing to go back to. */
function BackOrHome({ tintColor }: HeaderTint) {
  const router = useRouter();
  return <HeaderBack onPress={() => goBackOrHome(router)} tintColor={tintColor} />;
}

function RootNavigator() {
  const { colors } = useTheme();
  const { t } = useLocale();
  const { hydrated, isAuthenticated } = useAuth();
  const pathname = usePathname();
  const canEnter = hydrated && isAuthenticated;
  const loginRedirect: Href =
    pathname && pathname !== "/login"
      ? { pathname: "/login", params: { next: pathname } }
      : "/login";

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.ink,
        headerTitleStyle: { fontWeight: "600", fontSize: type.heading },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="shop/[slug]/index" options={{ title: t("Shop") }} />
      <Stack.Screen name="shop/[slug]/cart" options={{ title: t("Your hold") }} />
      <Stack.Screen name="shop/[slug]/card/[stockId]" options={{ title: t("Card") }} />
      <Stack.Screen name="reservation/[id]" options={{ title: t("Your hold"), headerLeft: BackOrHome }} />
      <Stack.Screen name="requests/new" options={{ title: t("Request a card") }} />
      <Stack.Screen name="requests/[id]" options={{ title: t("Special order"), headerLeft: BackOrHome }} />
      <Stack.Screen name="want-list" options={{ title: t("Search by list") }} />
      <Stack.Protected guard={canEnter} redirectTo={loginRedirect}>
        <Stack.Screen name="scan" options={{ title: t("Scan a code"), presentation: "modal" }} />
        <Stack.Screen name="notifications" options={{ title: t("Notifications"), headerLeft: BackOrHome }} />
      </Stack.Protected>
      <Stack.Screen name="login" options={{ headerShown: false }} />
    </Stack>
  );
}

const styles = StyleSheet.create({ frame: { flex: 1, minHeight: 0 } });
