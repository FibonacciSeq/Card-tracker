import { Link } from "react-router-dom";
import { useMarkAllNotificationsRead, useMarkNotificationRead, useStaffNotifications } from "../api/queries";
import { LoadMore } from "../components/LoadMore";
import { ErrorNote } from "../components/Notice";
import { useLocale } from "../state/localeContext";
import { useDateText } from "../state/useDateText";

export function NotificationsPage() {
  const { t } = useLocale();
  const { when, full } = useDateText();
  const list = useStaffNotifications();
  const markRead = useMarkNotificationRead();
  const markAll = useMarkAllNotificationsRead();
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];
  const unread = list.data?.pages[0]?.unread_count ?? 0;

  return (
    <div className="page page--narrow">
      <header className="heading">
        <div>
          <h1>{t("Notifications")}</h1>
          <p>{unread > 0 ? t("{count} new", { count: unread }) : t("You have read everything.")}</p>
        </div>
        {unread > 0 ? (
          <button type="button" className="btn" disabled={markAll.isPending} onClick={() => markAll.mutate()}>
            {t("Mark all as read")}
          </button>
        ) : null}
      </header>
      <ErrorNote error={list.error ?? markRead.error ?? markAll.error} />
      {list.isPending ? <p className="muted">{t("Loading…")}</p> : null}
      {list.data && items.length === 0 ? (
        <div className="empty">
          <h2>{t("Nothing yet")}</h2>
          <p>{t("New holds, cancellations and special orders are announced here.")}</p>
        </div>
      ) : null}
      <ul className="items" data-testid="notification-list">
        {items.map((item) => (
          <li key={item.id} className={`note-card${item.read_at ? "" : " note-card--new"}`}>
            <div className="grow">
              <Link to={item.link} onClick={() => (item.read_at ? undefined : markRead.mutate(item.id))}>
                {item.title}
              </Link>
              <p>{item.body}</p>
              <p className="muted small">
                <time dateTime={item.created_at} title={full(item.created_at)}>
                  {when(item.created_at)}
                </time>
              </p>
            </div>
            {item.read_at ? null : <span className="pill pill--good">{t("New")}</span>}
          </li>
        ))}
      </ul>
      <LoadMore list={list} />
    </div>
  );
}
