import type { CancellationReason, ReservationCancel } from "../api/types";

type Translate = (text: string) => string;

export const CANCELLATION_REASONS: { value: CancellationReason; label: string }[] = [
  { value: "CHANGED_MIND", label: "Changed my mind" },
  { value: "FOUND_ELSEWHERE", label: "Found it elsewhere" },
  { value: "CANNOT_PICK_UP", label: "I cannot pick it up" },
  { value: "WRONG_ITEM", label: "Wrong card or quantity" },
  { value: "DUPLICATE", label: "Duplicate hold" },
  { value: "OTHER", label: "Other reason" },
];

export function cancellationReasonLabel(reason: CancellationReason | null | undefined, t: Translate) {
  if (!reason) return "";
  return t(CANCELLATION_REASONS.find((item) => item.value === reason)?.label ?? reason);
}

export function cancellationBody(reason: CancellationReason, note: string): ReservationCancel {
  return { reason, note: reason === "OTHER" ? note.trim() : "" };
}

export function cancellationIsValid(reason: CancellationReason | "", note: string) {
  return reason !== "" && (reason !== "OTHER" || note.trim().length > 0);
}
