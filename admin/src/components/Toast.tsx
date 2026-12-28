import type { ToastState } from "../state/useToast";

export function Toast({ toast }: { toast: ToastState }) {
  return (
    <div className="toast" role="status" data-testid="toast">
      {toast ? <span className={toast.failed ? "toast__text toast__text--failed" : "toast__text"}>{toast.text}</span> : null}
    </div>
  );
}
