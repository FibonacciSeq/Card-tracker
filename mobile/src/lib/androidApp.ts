/** Always the newest app that the "Android app" workflow offers for download. */
export const ANDROID_APP_URL =
  "https://github.com/FibonacciSeq/Card-tracker/releases/latest/download/card-tracker.apk";

/** Only the website offers the app, and only to a device that can install it. */
export function offersAndroidApp(os: string, userAgent: string | undefined): boolean {
  return os === "web" && /\bAndroid\b/.test(userAgent ?? "");
}
