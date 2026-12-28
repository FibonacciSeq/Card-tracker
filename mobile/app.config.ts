import { existsSync } from "node:fs";
import { join } from "node:path";

import type { ConfigContext, ExpoConfig } from "expo/config";

const FIREBASE_FILE = "google-services.json";

/** `app.json`, plus the Firebase file where there is one. It is not in Git. */
export default ({ config }: ConfigContext): ExpoConfig => ({
  ...(config as ExpoConfig),
  android: {
    ...config.android,
    ...(existsSync(join(__dirname, FIREBASE_FILE)) ? { googleServicesFile: `./${FIREBASE_FILE}` } : {}),
  },
});
