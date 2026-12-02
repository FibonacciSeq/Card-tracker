import { Stack, usePathname, type Href } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useColorScheme } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { hydrateQueryClient, persistQueryCache } from "../lib/queryCache";
import { colors, type } from "../theme";
import { AuthProvider, useAuth } from "../state/auth";
import { CartProvider } from "../state/cart";
import { FavoritesProvider } from "../state/favorites";
import { LocaleProvider, useLocale } from "../state/locale";
import { PreferencesProvider, usePreferences } from "../state/preferences";
import { PushProvider } from "../state/push";
import { ReservationsProvider } from "../state/reservations";
import { RestockAlertsProvider } from "../state/restockAlerts";
import { SpecialOrdersProvider } from "../state/specialOrders";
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
                            <ThemedStatusBar />
                            <RootNavigator />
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

function ThemedStatusBar() {
  const systemScheme = useColorScheme();
  const { preferences } = usePreferences();
  const effective = preferences.appearance === "system" ? systemScheme ?? "light" : preferences.appearance;
  return <StatusBar style={effective === "dark" ? "light" : "dark"} />;
}

function RootNavigator() {
  const { t } = useLocale();
  const { hydrated, isAuthenticated } = useAuth();
  const systemScheme = useColorScheme();
  const { preferences } = usePreferences();
  const pathname = usePathname();
  const canEnter = hydrated && isAuthenticated;
  const effectiveScheme =
    preferences.appearance === "system" ? systemScheme ?? "light" : preferences.appearance;
  const navColors =
    effectiveScheme === "dark"
      ? { background: "#121614", ink: "#F5F0E6" }
      : { background: colors.background, ink: colors.ink };
  const loginRedirect: Href =
    pathname && pathname !== "/login"
      ? { pathname: "/login", params: { next: pathname } }
      : "/login";

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: navColors.background },
        headerTintColor: navColors.ink,
        headerTitleStyle: { fontWeight: "800", fontSize: type.heading },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: navColors.background },
      }}
    >
      <Stack.Protected guard={canEnter} redirectTo={loginRedirect}>
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="favorites" options={{ title: t("Favorites") }} />
        <Stack.Screen name="wishlist" options={{ title: t("Wishlist") }} />
        <Stack.Screen name="account" options={{ title: t("Your account") }} />
        <Stack.Screen name="scan" options={{ title: t("Scan a code"), presentation: "modal" }} />
        <Stack.Screen name="shop/[slug]/index" options={{ title: t("Shop") }} />
        <Stack.Screen name="shop/[slug]/cart" options={{ title: t("Your hold") }} />
        <Stack.Screen name="shop/[slug]/card/[stockId]" options={{ title: t("Card") }} />
        <Stack.Screen name="reservation/[id]" options={{ title: t("Reservation") }} />
        <Stack.Screen name="alerts" options={{ title: t("Restock alerts") }} />
        <Stack.Screen name="notifications" options={{ title: t("Notifications") }} />
        <Stack.Screen name="requests/index" options={{ title: t("Special orders") }} />
        <Stack.Screen name="requests/new" options={{ title: t("Request a card") }} />
        <Stack.Screen name="requests/[id]" options={{ title: t("Special order") }} />
      </Stack.Protected>
      <Stack.Screen name="login" options={{ headerShown: false }} />
    </Stack>
  );
}
