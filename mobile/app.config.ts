import { existsSync } from "node:fs";
import { join } from "node:path";

import type { ConfigContext, ExpoConfig } from "expo/config";

const FIREBASE_FILE = "google-services.json";

/** GitHub numbers each build, so Android sees a newer one as an update. */
const versionCode = Number(process.env.ANDROID_VERSION_CODE);

/** `app.json`, plus the build number and the Firebase file where there is one. It is not in Git. */
export default ({ config }: ConfigContext): ExpoConfig => ({
  ...(config as ExpoConfig),
  android: {
    ...config.android,
    ...(versionCode > 0 ? { versionCode } : {}),
    ...(existsSync(join(__dirname, FIREBASE_FILE)) ? { googleServicesFile: `./${FIREBASE_FILE}` } : {}),
  },
});
