import { afterEach, describe, expect, it, vi } from "vitest";

import { syncViewportHeight, viewportHeightPx } from "./viewportHeight";

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubWindow(options: {
  clientHeight?: number;
  visualViewport?: { height: number; scale: number; addEventListener?: unknown; removeEventListener?: unknown };
}) {
  const properties = new Map<string, string>();
  const listeners: Record<string, (() => void)[]> = {};
  const win = {
    visualViewport: options.visualViewport
      ? {
          addEventListener: vi.fn((event: string, cb: () => void) => {
            (listeners[event] ??= []).push(cb);
          }),
          removeEventListener: vi.fn((event: string, cb: () => void) => {
            listeners[event] = (listeners[event] ?? []).filter((item) => item !== cb);
          }),
          ...options.visualViewport,
        }
      : undefined,
    addEventListener: vi.fn((event: string, cb: () => void) => {
      (listeners[event] ??= []).push(cb);
    }),
    removeEventListener: vi.fn((event: string, cb: () => void) => {
      listeners[event] = (listeners[event] ?? []).filter((item) => item !== cb);
    }),
  };
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", {
    documentElement: {
      clientHeight: options.clientHeight ?? 0,
      style: {
        setProperty: vi.fn((name: string, value: string) => properties.set(name, value)),
      },
    },
  });
  return { properties, listeners, win };
}

describe("viewportHeightPx", () => {
  it("returns null outside the browser", () => {
    expect(viewportHeightPx()).toBeNull();
    expect(syncViewportHeight()()).toBeUndefined();
  });

  it("uses the document client height without visualViewport", () => {
    stubWindow({ clientHeight: 812 });
    expect(viewportHeightPx()).toBe(812);
  });

  it("floors the scaled visual viewport height", () => {
    stubWindow({ visualViewport: { height: 812.6, scale: 1.25 }, clientHeight: 900 });
    expect(viewportHeightPx()).toBe(1015);
  });

  it("ignores invalid heights", () => {
    stubWindow({ clientHeight: 0 });
    expect(viewportHeightPx()).toBeNull();
    stubWindow({ clientHeight: Number.NaN });
    expect(viewportHeightPx()).toBeNull();
  });
});

describe("syncViewportHeight", () => {
  it("updates --app-height on resize and cleans up listeners", () => {
    const { properties, listeners, win } = stubWindow({
      visualViewport: { height: 700.9, scale: 1 },
    });

    const cleanup = syncViewportHeight();
    expect(properties.get("--app-height")).toBe("700px");
    expect(win.addEventListener).toHaveBeenCalledWith("resize", expect.any(Function));
    expect(win.visualViewport?.addEventListener).toHaveBeenCalledWith("resize", expect.any(Function));

    win.visualViewport!.height = 640.2;
    listeners.resize.forEach((cb) => cb());
    expect(properties.get("--app-height")).toBe("640px");

    cleanup();
    expect(win.removeEventListener).toHaveBeenCalledWith("resize", expect.any(Function));
    expect(win.visualViewport?.removeEventListener).toHaveBeenCalledWith("resize", expect.any(Function));
  });

  it("works without visualViewport", () => {
    const { properties } = stubWindow({ clientHeight: 720 });
    const cleanup = syncViewportHeight();
    expect(properties.get("--app-height")).toBe("720px");
    cleanup();
  });

  it("does not set --app-height when the viewport is invalid", () => {
    const { properties } = stubWindow({ clientHeight: 0 });
    const cleanup = syncViewportHeight();
    expect(properties.has("--app-height")).toBe(false);
    cleanup();
  });
});
