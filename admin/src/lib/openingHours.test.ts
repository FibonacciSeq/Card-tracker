import { describe, expect, it } from "vitest";

import { closesAfterMidnight, copyToOpenDays, dayProblem, dayToCopy, hoursValid, isAlwaysOpen, toHours, toHoursForm } from "./openingHours";

const day = (open = "", close = "", isOpen = true) => ({ isOpen, open, close });
const CLOSED = { tue: null, wed: null, thu: null, fri: null, sat: null, sun: null };

describe("opening hours form", () => {
  it("starts without times, so nothing guessed can be saved", () => {
    const form = toHoursForm(null);
    expect(form.alwaysOpen).toBe(false);
    expect(form.days.mon).toEqual(day());
    expect(form.days.sun).toEqual(day("", "", false));
    expect(hoursValid(form)).toBe(false);
    expect(dayToCopy(form)).toBeNull();
  });

  it("saves and reads back a shop open 24/7", () => {
    const always = toHours({ ...toHoursForm(null), alwaysOpen: true });
    expect(always.mon).toEqual({ open: "00:00", close: "24:00" });
    expect(always.sun).toEqual(always.mon);
    expect(isAlwaysOpen(always)).toBe(true);
    expect(isAlwaysOpen(null)).toBe(true);
    const form = toHoursForm(always);
    expect(form.alwaysOpen).toBe(true);
    expect(hoursValid(form)).toBe(true);
    // Switching it off starts from empty times.
    expect(form.days.mon).toEqual(day());
  });

  it("keeps saved hours unchanged", () => {
    const hours = { mon: { open: "10:00", close: "20:00" }, ...CLOSED };
    const form = toHoursForm(hours);
    expect(form.alwaysOpen).toBe(false);
    expect(isAlwaysOpen(hours)).toBe(false);
    expect(form.days.tue.isOpen).toBe(false);
    expect(hoursValid(form)).toBe(true);
    expect(toHours(form)).toEqual(hours);
  });

  it("checks each open day", () => {
    expect(dayProblem(day("", "", false))).toBeNull();
    expect(dayProblem(day("10:00"))).toBe("missing");
    expect(dayProblem(day("", "20:00"))).toBe("missing");
    expect(dayProblem(day("10:00", "10:00"))).toBe("same");
    expect(dayProblem(day("10:00", "20:00"))).toBeNull();
    expect(closesAfterMidnight(day("18:00", "01:00"))).toBe(true);
    expect(closesAfterMidnight(day("10:00", "20:00"))).toBe(false);
    expect(closesAfterMidnight(day("18:00", ""))).toBe(false);
    expect(closesAfterMidnight(day("18:00", "01:00", false))).toBe(false);
  });

  it("copies one day to the other open days only", () => {
    const empty = toHoursForm(null);
    const form = { alwaysOpen: false, days: { ...empty.days, tue: day("10:00", "20:00") } };
    expect(dayToCopy(form)).toBe("tue");
    const copied = copyToOpenDays(form, "tue");
    expect(copied.days.sat).toEqual(day("10:00", "20:00"));
    expect(copied.days.sun).toEqual(day("", "", false));
    expect(hoursValid(copied)).toBe(true);
  });
});
