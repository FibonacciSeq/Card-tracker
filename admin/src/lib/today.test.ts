import { describe, expect, it } from "vitest";

import type { ReservationSummary, StaffCardRequest } from "../api/types";
import { getText } from "./locale";
import { todayJobs } from "./today";

const interpolate = (key: string, params?: Record<string, string | number>) => getText("en", key, params);

const at = (hour: number) => `2026-10-29T${String(hour).padStart(2, "0")}:00:00Z`;

function hold(id: string, status: string, created: number, expires?: number): ReservationSummary {
  return {
    id,
    status,
    customer_name: `Hold ${id}`,
    copy_count: id === "one" ? 1 : 3,
    created_at: at(created),
    expires_at: expires === undefined ? null : at(expires),
  } as ReservationSummary;
}

function order(id: string, status: string, created: number, updated = created): StaffCardRequest {
  return {
    id,
    status,
    customer_name: `Order ${id}`,
    created_at: at(created),
    updated_at: at(updated),
  } as StaffCardRequest;
}

describe("todayJobs", () => {
  it("puts the longest wait first, then the cards to put aside", () => {
    const { now } = todayJobs(
      [hold("late", "CONFIRMED", 1, 20), hold("soon", "CONFIRMED", 2, 12), hold("one", "REQUESTED", 9)],
      [order("price", "REQUESTED", 8), order("yes", "ACCEPTED", 1, 10), order("sent", "QUOTED", 1)],
      interpolate,
    );
    expect(now.map((job) => [job.key, job.task])).toEqual([
      ["order:price", "Special order to price"],
      ["hold:one", "Wants 1 card"],
      ["order:yes", "Accepted your price"],
      ["hold:soon", "Put 3 cards aside"],
      ["hold:late", "Put 3 cards aside"],
    ]);
    expect(now[0]).toMatchObject({ name: "Order price", since: at(8) });
    expect(now[2]!.since).toBe(at(10));
    expect(now[3]!.until).toBe(at(12));
  });

  it("lists ready holds apart, also without an end time", () => {
    const { now, collecting } = todayJobs(
      [hold("b", "READY", 6), hold("a", "READY", 1), hold("c", "READY", 1, 9), hold("x", "COMPLETED", 1)],
      [],
      interpolate,
    );
    expect(now).toEqual([]);
    expect(collecting.map((job) => [job.key, job.until])).toEqual([
      ["hold:a", undefined],
      ["hold:b", undefined],
      ["hold:c", at(9)],
    ]);
    expect(collecting[0]!.task).toBe("Collects 3 cards");
  });
});
