import { useLocale } from "../state/localeContext";

export function ContactButtons({ name, email, phone }: { name: string; email: string; phone?: string | null }) {
  const { t } = useLocale();
  return (
    <div className="row">
      {phone ? (
        <a className="btn" href={`tel:${phone}`} aria-label={t("Call {name}, {phone}", { name, phone })} title={phone}>
          {t("Call")}
        </a>
      ) : null}
      <a className="btn" href={`mailto:${email}`} aria-label={t("Email {name}, {email}", { name, email })} title={email}>
        {t("Email")}
      </a>
    </div>
  );
}
