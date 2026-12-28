import { useLocale } from "../state/localeContext";

const HOLD_LABELS: Record<string, string> = {
  REQUESTED: "Waiting for you",
  CONFIRMED: "Confirmed",
  READY: "Ready",
  COMPLETED: "Collected",
  CANCELLED: "Cancelled",
  EXPIRED: "Expired",
};

const ORDER_LABELS: Record<string, string> = {
  REQUESTED: "Needs a price",
  QUOTED: "Price sent",
  ACCEPTED: "Price accepted",
  CONVERTED: "Put on hold",
  DECLINED: "Declined",
  CANCELLED: "Cancelled",
  EXPIRED: "Expired",
};

/** Orange only where the shop's answer is what somebody waits for. */
const TONES: Record<string, string> = {
  REQUESTED: "waiting",
  ACCEPTED: "waiting",
  READY: "good",
  COMPLETED: "good",
  CONVERTED: "good",
};

export function StatusBadge({ kind, status }: { kind: "hold" | "order"; status: string }) {
  const { t } = useLocale();
  const label = (kind === "hold" ? HOLD_LABELS : ORDER_LABELS)[status] ?? status;
  return <span className={`pill pill--${TONES[status] ?? "plain"}`}>{t(label)}</span>;
}
