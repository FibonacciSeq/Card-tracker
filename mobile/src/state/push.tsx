import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";
import { useQueryClient } from "@tanstack/react-query";
import { router, type Href } from "expo-router";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AppState, Platform } from "react-native";

import { registerPushToken, unregisterPushToken } from "../api/client";
import { accountKeys } from "../api/queries";
import { canUseNativePush, notificationsBlocked, notificationTargetPath, pushPlatform } from "../lib/push";
import { useAuth } from "./auth";

export type PushStatus =
  | "idle"
  | "enabling"
  | "enabled"
  | "denied"
  | "unsupported"
  | "error";

type PushContextValue = {
  status: PushStatus;
  error: string | null;
  enable: () => Promise<void>;
  disable: () => Promise<void>;
};

/** The account that turned notifications on here, so restarts can restore it. */
const ENABLED_FOR_KEY = "cardtracker.push.enabled-for";

const PushContext = createContext<PushContextValue | null>(null);

if (Platform.OS !== "web") {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

export function PushProvider({ children }: { children: ReactNode }) {
  const { token: authToken, customer, isAuthenticated, onSignOut } = useAuth();
  const customerId = customer?.id ?? null;
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<PushStatus>("idle");
  const [deviceToken, setDeviceToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const deviceTokenRef = useRef<string | null>(null);

  const rememberDevice = useCallback((next: string | null) => {
    deviceTokenRef.current = next;
    setDeviceToken(next);
  }, []);

  // The app does not remember the native token between starts, and the server
  // drops it when sessions are revoked, so register again for each new token.
  useEffect(() => {
    if (!isAuthenticated || !authToken || !customerId) return;
    let cancelled = false;
    void (async () => {
      if (!canUseNativePush(Platform.OS, Device.isDevice)) {
        if (!cancelled) setStatus("unsupported");
        return;
      }
      const permission = await Notifications.getPermissionsAsync();
      if (cancelled) return;
      if (permission.granted) {
        if ((await AsyncStorage.getItem(ENABLED_FOR_KEY)) !== customerId) {
          if (cancelled) return;
          rememberDevice(null);
          setStatus("idle");
          return;
        }
        const native = await Notifications.getDevicePushTokenAsync();
        const platform = pushPlatform(native.type);
        if (cancelled || !platform || typeof native.data !== "string") return;
        await registerPushToken(authToken, { token: native.data, platform });
        if (cancelled) return;
        rememberDevice(native.data);
        setStatus("enabled");
      } else {
        setStatus(notificationsBlocked(permission) ? "denied" : "idle");
      }
    })().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [authToken, customerId, isAuthenticated, rememberDevice]);

  // Back from the device settings: offer the button again if they allow it now.
  useEffect(() => {
    if (status !== "denied") return;
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      void Notifications.getPermissionsAsync()
        .then((permission) => {
          if (!notificationsBlocked(permission)) setStatus("idle");
        })
        .catch(() => undefined);
    });
    return () => subscription.remove();
  }, [status]);

  // Must run before the session is revoked: afterwards the server refuses it.
  useEffect(
    () =>
      onSignOut(async (accessToken) => {
        const registered = deviceTokenRef.current;
        rememberDevice(null);
        setStatus("idle");
        if (registered) await unregisterPushToken(accessToken, registered);
      }),
    [onSignOut, rememberDevice],
  );

  useEffect(() => {
    if (
      !authToken ||
      !deviceToken ||
      status !== "enabled" ||
      Platform.OS === "web"
    ) {
      return;
    }
    const subscription = Notifications.addPushTokenListener((next) => {
      const platform = pushPlatform(next.type);
      if (!platform || typeof next.data !== "string") return;
      void registerPushToken(authToken, { token: next.data, platform })
        .then(() => rememberDevice(next.data as string))
        .catch((caught) => {
          setError(
            caught instanceof Error
              ? caught.message
              : "Could not refresh push registration.",
          );
        });
    });
    return () => subscription.remove();
  }, [authToken, deviceToken, rememberDevice, status]);

  // A notification means something changed, so the open page asks again.
  useEffect(() => {
    if (Platform.OS === "web") return;
    const subscription = Notifications.addNotificationReceivedListener(() => {
      void queryClient.invalidateQueries({ queryKey: accountKeys.all });
    });
    return () => subscription.remove();
  }, [queryClient]);

  useEffect(() => {
    if (Platform.OS === "web") return;
    const open = (response: Notifications.NotificationResponse) => {
      const path = notificationTargetPath(response.notification.request.content.data);
      if (path) router.push(path as Href);
    };
    const subscription = Notifications.addNotificationResponseReceivedListener(open);
    void Notifications.getLastNotificationResponseAsync().then((response) => {
      if (response) open(response);
    });
    return () => subscription.remove();
  }, []);

  const enable = useCallback(async () => {
    setError(null);
    if (!authToken) {
      setStatus("idle");
      return;
    }
    if (!canUseNativePush(Platform.OS, Device.isDevice)) {
      setStatus("unsupported");
      return;
    }
    setStatus("enabling");
    try {
      if (Platform.OS === "android") {
        await Notifications.setNotificationChannelAsync("default", {
          name: "Card Tracker",
          importance: AndroidImportance.HIGH,
        });
      }
      let permission = await Notifications.getPermissionsAsync();
      if (!permission.granted) {
        permission = await Notifications.requestPermissionsAsync();
      }
      if (!permission.granted) {
        setStatus(notificationsBlocked(permission) ? "denied" : "idle");
        return;
      }
      const token = await Notifications.getDevicePushTokenAsync();
      const platform = pushPlatform(token.type);
      if (!platform || typeof token.data !== "string") {
        setStatus("unsupported");
        return;
      }
      await registerPushToken(authToken, { token: token.data, platform });
      rememberDevice(token.data);
      if (customerId) await AsyncStorage.setItem(ENABLED_FOR_KEY, customerId);
      setStatus("enabled");
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not enable notifications.",
      );
      setStatus("error");
    }
  }, [authToken, customerId, rememberDevice]);

  const disable = useCallback(async () => {
    setError(null);
    if (!authToken || !deviceToken) {
      rememberDevice(null);
      setStatus("idle");
      return;
    }
    try {
      await unregisterPushToken(authToken, deviceToken);
      await AsyncStorage.removeItem(ENABLED_FOR_KEY);
      rememberDevice(null);
      setStatus("idle");
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not disable notifications.",
      );
      setStatus("error");
    }
  }, [authToken, deviceToken, rememberDevice]);

  const value = useMemo<PushContextValue>(
    () => ({ status, error, enable, disable }),
    [disable, enable, error, status],
  );

  return <PushContext.Provider value={value}>{children}</PushContext.Provider>;
}

export function usePush(): PushContextValue {
  const context = useContext(PushContext);
  if (!context) throw new Error("usePush must be used inside PushProvider");
  return context;
}
