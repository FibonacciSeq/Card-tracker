import { describe, expect, it, vi } from "vitest";

import type { CustomerAccount, CustomerToken } from "../api/types";
import { isSessionRejected, parseSavedCustomer, renewSession, withSessionLock } from "./session";

const customer = { id: "customer-1" } as CustomerAccount;
const rotated = {
  access_token: "access-2",
  refresh_token: "refresh-2",
  customer,
  claimed: { reservations: 0 },
} as unknown as CustomerToken;

function deps(overrides: Partial<Parameters<typeof renewSession>[0]> = {}) {
  return {
    current: { access: "access-1", refresh: "refresh-1" },
    readStored: vi.fn(async () => ({
      access: "access-1" as string | null,
      refresh: "refresh-1" as string | null,
    })),
    fetchProfile: vi.fn(async () => customer),
    rotate: vi.fn(async () => rotated),
    persist: vi.fn(async () => undefined),
    isCurrent: () => true,
    ...overrides,
  };
}

describe("isSessionRejected", () => {
  it("treats only a 401 as the end of a session", () => {
    expect(isSessionRejected({ status: 401 })).toBe(true);
    expect(isSessionRejected({ status: 503 })).toBe(false);
    expect(isSessionRejected({ status: 429 })).toBe(false);
    expect(isSessionRejected(new TypeError("Failed to fetch"))).toBe(false);
    expect(isSessionRejected(null)).toBe(false);
    expect(isSessionRejected("401")).toBe(false);
  });
});

describe("renewSession", () => {
  it("rotates and saves the pair this tab owns", async () => {
    const input = deps();
    await expect(renewSession(input)).resolves.toMatchObject({
      access: "access-2",
      refresh: "refresh-2",
    });
    expect(input.fetchProfile).not.toHaveBeenCalled();
    expect(input.persist).toHaveBeenCalledWith("access-2", "refresh-2");
  });

  it("keeps the old refresh token when the server sends none", async () => {
    const input = deps({ rotate: async () => ({ ...rotated, refresh_token: null }) as CustomerToken });
    await expect(renewSession(input)).resolves.toMatchObject({ refresh: "refresh-1" });
  });

  it("adopts a pair another tab already renewed", async () => {
    const input = deps({ readStored: async () => ({ access: "access-9", refresh: "refresh-9" }) });
    await expect(renewSession(input)).resolves.toEqual({
      access: "access-9",
      refresh: "refresh-9",
      customer,
      claimed: null,
    });
    expect(input.rotate).not.toHaveBeenCalled();
  });

  it("rotates the stored pair when its access token has also expired", async () => {
    const input = deps({
      readStored: async () => ({ access: "access-9", refresh: "refresh-9" }),
      fetchProfile: async () => Promise.reject({ status: 401 }),
    });
    await expect(renewSession(input)).resolves.toMatchObject({ access: "access-2" });
    expect(input.rotate).toHaveBeenCalledWith("refresh-9");
  });

  it("reports the end of the session when rejected or signed out elsewhere", async () => {
    await expect(
      renewSession(deps({ rotate: async () => Promise.reject({ status: 401 }) })),
    ).resolves.toBeNull();
    const signedOut = deps({ readStored: async () => ({ access: null, refresh: null }) });
    await expect(renewSession(signedOut)).resolves.toBeNull();
    expect(signedOut.rotate).not.toHaveBeenCalled();
  });

  it("throws on outages so the caller keeps the session", async () => {
    const offline = new TypeError("Failed to fetch");
    await expect(
      renewSession(deps({ rotate: async () => Promise.reject(offline) })),
    ).rejects.toBe(offline);
    await expect(
      renewSession(
        deps({
          readStored: async () => ({ access: "access-9", refresh: "refresh-9" }),
          fetchProfile: async () => Promise.reject({ status: 503 }),
        }),
      ),
    ).rejects.toEqual({ status: 503 });
  });

  it("does not save tokens after the customer signed out meanwhile", async () => {
    const input = deps({ isCurrent: () => false });
    await renewSession(input);
    expect(input.persist).not.toHaveBeenCalled();
  });
});

describe("withSessionLock", () => {
  it("uses the browser lock when there is one", async () => {
    const request = vi.fn((_name: string, callback: () => Promise<unknown>) => callback());
    await expect(withSessionLock(async () => "done", { request } as never)).resolves.toBe("done");
    expect(request).toHaveBeenCalledOnce();
  });

  it("runs directly where locks do not exist", async () => {
    vi.stubGlobal("navigator", undefined);
    await expect(withSessionLock(async () => "done")).resolves.toBe("done");
    vi.unstubAllGlobals();
  });
});

describe("parseSavedCustomer", () => {
  it("restores a profile and ignores anything else", () => {
    expect(parseSavedCustomer(JSON.stringify(customer))).toEqual(customer);
    expect(parseSavedCustomer(null)).toBeNull();
    expect(parseSavedCustomer("{")).toBeNull();
    expect(parseSavedCustomer("null")).toBeNull();
    expect(parseSavedCustomer("{}")).toBeNull();
  });
});
