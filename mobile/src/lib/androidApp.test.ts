import { afterEach, describe, expect, it, vi } from "vitest";

import { ANDROID_APP_URL, hasNewerBuild, newestAndroidApp, offersAndroidApp } from "./androidApp";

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

describe("newestAndroidApp", () => {
  afterEach(() => vi.unstubAllGlobals());
  const answer = (body: unknown, status = 200) =>
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify(body), { status }));

  it("reads the build and its numbered file from the newest release", async () => {
    answer({ tag_name: "android-15", assets: [{ name: "card-tracker.apk" }, { name: "card-tracker-15.apk" }] });
    await expect(newestAndroidApp()).resolves.toEqual({
      build: 15,
      url: "https://github.com/FibonacciSeq/card-tracker-android/releases/download/android-15/card-tracker-15.apk",
    });
  });

  it("uses the plain file when a release has no numbered one", async () => {
    answer({ tag_name: "android-14", assets: [{ name: "card-tracker.apk" }] });
    await expect(newestAndroidApp()).resolves.toEqual({ build: 14, url: ANDROID_APP_URL });
    answer({ tag_name: "android-14" });
    await expect(newestAndroidApp()).resolves.toEqual({ build: 14, url: ANDROID_APP_URL });
  });

  it("fails when GitHub does not answer or the release is something else", async () => {
    answer({}, 403);
    await expect(newestAndroidApp()).rejects.toThrow("403");
    answer({ tag_name: "v1.0" });
    await expect(newestAndroidApp()).rejects.toThrow("not an Android app");
    answer({});
    await expect(newestAndroidApp()).rejects.toThrow("not an Android app");
  });
});

describe("hasNewerBuild", () => {
  it("compares build numbers, not text", () => {
    expect(hasNewerBuild("9", 10)).toBe(true);
    expect(hasNewerBuild("10", 10)).toBe(false);
    expect(hasNewerBuild("11", 10)).toBe(false);
  });

  it("says nothing when either number is unknown", () => {
    expect(hasNewerBuild(null, 10)).toBe(false);
    expect(hasNewerBuild("9", undefined)).toBe(false);
  });
});
