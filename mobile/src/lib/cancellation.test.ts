import { describe, expect, it } from "vitest";

import type { CancellationReason } from "../api/types";
import { cancellationBody, cancellationIsValid, cancellationReasonLabel } from "./cancellation";

const t = (text: string) => text.toUpperCase();

describe("cancellation helpers", () => {
  it("maps reason codes to translated labels", () => {
    expect(cancellationReasonLabel("CANNOT_PICK_UP", t)).toBe("I CANNOT PICK IT UP");
    expect(cancellationReasonLabel(null, t)).toBe("");
  });

  it("falls back to the raw code for an unknown reason", () => {
    expect(cancellationReasonLabel("UNKNOWN" as CancellationReason, t)).toBe("UNKNOWN");
  });

  it("keeps the note only for OTHER", () => {
    expect(cancellationBody("CHANGED_MIND", "ignored")).toEqual({
      reason: "CHANGED_MIND",
      note: "",
    });
    expect(cancellationBody("OTHER", "  Store closed early  ")).toEqual({
      reason: "OTHER",
      note: "Store closed early",
    });
  });

  it("requires a reason and a note for OTHER", () => {
    expect(cancellationIsValid("", "")).toBe(false);
    expect(cancellationIsValid("CHANGED_MIND", "")).toBe(true);
    expect(cancellationIsValid("OTHER", "   ")).toBe(false);
    expect(cancellationIsValid("OTHER", "Closed early")).toBe(true);
  });
});
