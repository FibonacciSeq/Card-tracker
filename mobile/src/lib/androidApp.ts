/** Always the newest app that the "Android app" workflow offers for download. */
export const ANDROID_APP_URL =
  "https://github.com/FibonacciSeq/Card-tracker/releases/latest/download/card-tracker.apk";

/** Only the website offers the app, and only to a device that can install it. */
export function offersAndroidApp(os: string, userAgent: string | undefined): boolean {
  return os === "web" && /\bAndroid\b/.test(userAgent ?? "");
}

const NEWEST_RELEASE = "https://api.github.com/repos/FibonacciSeq/Card-tracker/releases/latest";

/** The build number of the app offered for download. Its release is tagged "android-10". */
export async function newestAndroidBuild(signal?: AbortSignal): Promise<number> {
  const response = await fetch(NEWEST_RELEASE, { signal });
  if (!response.ok) throw new Error(`The newest app is unknown (${response.status})`);
  const { tag_name: tag } = (await response.json()) as { tag_name?: unknown };
  const build = /^android-(\d+)$/.exec(String(tag));
  if (!build) throw new Error("The newest release is not an Android app");
  return Number(build[1]);
}

/** Phones do not update an app installed from a file, so the app says it itself. */
export function hasNewerBuild(installed: string | null, newest: number | undefined): boolean {
  return Number(installed) > 0 && newest !== undefined && newest > Number(installed);
}
