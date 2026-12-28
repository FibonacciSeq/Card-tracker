import { describe, expect, it } from "vitest";

import { offersAndroidApp } from "./androidApp";

const ANDROID = "Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1";

describe("offersAndroidApp", () => {
  it("offers the app on the website, on Android only", () => {
    expect(offersAndroidApp("web", ANDROID)).toBe(true);
    expect(offersAndroidApp("web", IPHONE)).toBe(false);
    expect(offersAndroidApp("web", undefined)).toBe(false);
  });

  it("does not offer the app inside the app", () => {
    expect(offersAndroidApp("android", ANDROID)).toBe(false);
  });
});
