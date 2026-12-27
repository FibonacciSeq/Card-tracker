import { useState, type InputHTMLAttributes } from "react";
import { useLocale } from "../state/localeContext";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type">;

export function PasswordInput({ className, ...props }: Props) {
  const { t } = useLocale();
  const [visible, setVisible] = useState(false);

  return (
    <div className="password-input">
      <input
        {...props}
        type={visible ? "text" : "password"}
        className={["password-input__field", className].filter(Boolean).join(" ")}
      />
      <button
        type="button"
        className="password-input__toggle"
        onClick={() => setVisible((current) => !current)}
        aria-label={visible ? t("Hide password") : t("Show password")}
        aria-pressed={visible}
      >
        {visible ? t("Hide") : t("Show")}
      </button>
    </div>
  );
}
