import { targetFromUrl, targetPath } from "./deeplink";

const ORDER_PATH =
  /\/(reservation|requests)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export type PushPlatform = "ios" | "android";

/** Native FCM/APNs only; web push is deliberately out of scope. */
export function pushPlatform(os: string): PushPlatform | null {
  return os === "ios" || os === "android" ? os : null;
}

export function canUseNativePush(os: string, isDevice: boolean): boolean {
  return isDevice && pushPlatform(os) !== null;
}

/**
 * True once only the device settings can allow notifications again. Android
 * also reports "denied" before the app has ever asked.
 */
export function notificationsBlocked(permission: { granted: boolean; canAskAgain: boolean }): boolean {
  return !permission.granted && !permission.canAskAgain;
}

/** Converts the `url` data field on a push payload into an Expo Router path. */
export function notificationTargetPath(data: unknown): string | null {
  if (typeof data !== "object" || data === null) return null;
  const url = (data as { url?: unknown }).url;
  if (typeof url !== "string") return null;
  // Holds and special orders open only from a notification, never from a scanned code.
  const order = ORDER_PATH.exec(url);
  if (order) return `/${order[1].toLowerCase()}/${order[2]}`;
  const target = targetFromUrl(url);
  return target ? targetPath(target) : null;
}
