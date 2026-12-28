import { describe, expect, it } from "vitest";

import { cardDeepLink, shopDeepLink } from "./deeplink";
import { canUseNativePush, notificationsBlocked, notificationTargetPath, pushPlatform } from "./push";

describe("pushPlatform", () => {
  it("accepts the two native platforms", () => {
    expect(pushPlatform("ios")).toBe("ios");
    expect(pushPlatform("android")).toBe("android");
  });

  it("rejects web and unknown platforms", () => {
    expect(pushPlatform("web")).toBeNull();
    expect(pushPlatform("windows")).toBeNull();
  });
});

describe("canUseNativePush", () => {
  it("requires a physical native device", () => {
    expect(canUseNativePush("ios", true)).toBe(true);
    expect(canUseNativePush("android", true)).toBe(true);
    expect(canUseNativePush("ios", false)).toBe(false);
    expect(canUseNativePush("web", true)).toBe(false);
  });
});

describe("notificationsBlocked", () => {
  it("is not blocked while the app may still ask", () => {
    expect(notificationsBlocked({ granted: true, canAskAgain: true })).toBe(false);
    expect(notificationsBlocked({ granted: true, canAskAgain: false })).toBe(false);
    // Android 13 and later, before the first question.
    expect(notificationsBlocked({ granted: false, canAskAgain: true })).toBe(false);
  });

  it("is blocked when only the settings can change it", () => {
    expect(notificationsBlocked({ granted: false, canAskAgain: false })).toBe(true);
  });
});

describe("notificationTargetPath", () => {
  it("maps shop and card deep links to router paths", () => {
    expect(notificationTargetPath({ url: shopDeepLink("bolt-shop") })).toBe(
      "/shop/bolt-shop",
    );
    expect(
      notificationTargetPath({
        url: cardDeepLink("bolt-shop", "11111111-1111-1111-1111-111111111111"),
      }),
    ).toBe("/shop/bolt-shop/card/11111111-1111-1111-1111-111111111111");
  });

  it("opens the hold or the special order a notification is about", () => {
    const id = "11111111-1111-1111-1111-111111111111";
    expect(notificationTargetPath({ url: `https://app.example.com/reservation/${id}` })).toBe(`/reservation/${id}`);
    expect(notificationTargetPath({ url: `cardtracker://requests/${id}` })).toBe(`/requests/${id}`);
    expect(notificationTargetPath({ url: "https://app.example.com/reservation/new" })).toBeNull();
  });

  it("ignores malformed payloads and foreign links", () => {
    expect(notificationTargetPath(null)).toBeNull();
    expect(notificationTargetPath("cardtracker://shop/bolt-shop")).toBeNull();
    expect(notificationTargetPath({})).toBeNull();
    expect(notificationTargetPath({ url: 42 })).toBeNull();
    expect(notificationTargetPath({ url: "https://example.com/elsewhere" })).toBeNull();
  });
});
