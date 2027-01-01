// A public repository with only the app, so that the code can be private.
const RELEASES = "https://github.com/FibonacciSeq/card-tracker-android/releases";

/** Always the newest app that the "Android app" workflow offers for download. */
export const ANDROID_APP_URL = `${RELEASES}/latest/download/card-tracker.apk`;

/** Only the website offers the app, and only to a device that can install it. */
export function offersAndroidApp(os: string, userAgent: string | undefined): boolean {
  return os === "web" && /\bAndroid\b/.test(userAgent ?? "");
}

const NEWEST_RELEASE = "https://api.github.com/repos/FibonacciSeq/card-tracker-android/releases/latest";

export type AndroidApp = { build: number; url: string };

/** The app offered for download. Its release is tagged "android-10". */
export async function newestAndroidApp(signal?: AbortSignal): Promise<AndroidApp> {
  const response = await fetch(NEWEST_RELEASE, { signal });
  if (!response.ok) throw new Error(`The newest app is unknown (${response.status})`);
  const release = (await response.json()) as { tag_name?: unknown; assets?: { name?: unknown }[] };
  const tag = /^android-(\d+)$/.exec(String(release.tag_name));
  if (!tag) throw new Error("The newest release is not an Android app");
  // The number in the name tells the file from an older one on the same phone.
  // Releases before build 15 only have the plain name.
  const file = `card-tracker-${tag[1]}.apk`;
  const numbered = release.assets?.some((asset) => asset.name === file);
  return {
    build: Number(tag[1]),
    url: numbered ? `${RELEASES}/download/${tag[0]}/${file}` : ANDROID_APP_URL,
  };
}

/** Phones do not update an app installed from a file, so the app says it itself. */
export function hasNewerBuild(installed: string | null, newest: number | undefined): boolean {
  return Number(installed) > 0 && newest !== undefined && newest > Number(installed);
}
