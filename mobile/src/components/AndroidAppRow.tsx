import { useQuery } from "@tanstack/react-query";
import * as Application from "expo-application";
import { Linking, Platform } from "react-native";

import {
  ANDROID_APP_URL,
  hasNewerBuild,
  newestAndroidApp,
  offersAndroidApp,
} from "../lib/androidApp";
import { useLocale } from "../state/locale";
import { LinkRow } from "./LinkRow";

const SIX_HOURS = 6 * 60 * 60 * 1000;

/** Offers the app on the website, and a newer version of it inside the app. */
export function AndroidAppRow() {
  const { t } = useLocale();
  const installed = Application.nativeBuildVersion;
  const offered = offersAndroidApp(Platform.OS, globalThis.navigator?.userAgent);
  const newest = useQuery({
    queryKey: ["newest-android-app"],
    queryFn: ({ signal }) => newestAndroidApp(signal),
    // The test app is signed with another key, so the download cannot update it.
    enabled: offered || (Platform.OS === "android" && !__DEV__),
    retry: false,
    staleTime: SIX_HOURS,
    // The app can stay open in the background for days.
    refetchOnWindowFocus: true,
  });

  // The plain link always works, also when GitHub did not say what is newest.
  const url = newest.data?.url ?? ANDROID_APP_URL;

  if (offered) {
    return (
      <LinkRow
        icon="logo-android"
        title={t("Get the Android app")}
        body={t("It notifies you when a shop answers. Download it, then open the file to install.")}
        opensPage={false}
        onPress={() => window.location.assign(url)}
      />
    );
  }
  if (!hasNewerBuild(installed, newest.data?.build)) return null;
  return (
    <LinkRow
      icon="download-outline"
      title={t("New version available")}
      body={t("Download it, then open the file to install. You stay signed in.")}
      opensPage={false}
      onPress={() => void Linking.openURL(url).catch(() => undefined)}
    />
  );
}
