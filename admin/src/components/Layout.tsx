import { useState, type FormEvent } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useOpenWork, useSettings, useStaffUnreadCount } from "../api/queries";
import { useAuth } from "../auth/context";
import { todayJobs } from "../lib/today";
import { useLocale } from "../state/localeContext";
import { Icon, type IconName } from "./Icon";

const NAV: { to: string; label: string; short?: string; icon: IconName }[] = [
  { to: "/", label: "Today", icon: "today" },
  { to: "/reservations", label: "Holds", icon: "hold" },
  { to: "/requests", label: "Special orders", short: "Orders", icon: "order" },
  { to: "/stock", label: "Stock", icon: "stock" },
  { to: "/settings", label: "Settings", icon: "settings" },
];

export function Layout() {
  const { t } = useLocale();
  const { data: unread = 0 } = useStaffUnreadCount();
  const { data: shop } = useSettings();
  const { holds, orders } = useOpenWork();
  const waiting = todayJobs(holds.data ?? [], orders.data ?? [], t).now.length;
  const unreadLabel =
    unread === 0
      ? t("Notifications")
      : t("Notifications, {count} unread", { count: unread });

  const linkLabel = (item: (typeof NAV)[number]) =>
    item.to === "/" && waiting > 0
      ? t("Today, {count} {count|person|people} to help", { count: waiting })
      : t(item.label);

  return (
    <div className="shell">
      <a className="skip-link" href="#main">
        {t("Skip to content")}
      </a>
      <header className="top">
        <div className="top__row">
          <Link to="/" className="top__shop">
            {shop?.brand_name ?? shop?.name ?? "Card Tracker"}
          </Link>
          <nav className="menu" aria-label={t("Main")}>
            {NAV.map((item) => (
              <NavLink key={item.to} to={item.to} end={item.to === "/"} className="menu__link" aria-label={linkLabel(item)}>
                <span className="menu__icon">
                  <Icon name={item.icon} />
                </span>
                <span className="menu__label">{t(item.label)}</span>
                <span className="menu__short">{t(item.short ?? item.label)}</span>
                {item.to === "/" && waiting > 0 ? (
                  <span className="count">{waiting > 99 ? "99+" : waiting}</span>
                ) : null}
              </NavLink>
            ))}
          </nav>
          <PickupCode />
          <Link to="/reservations?find=" className="round top__find" aria-label={t("Enter a pickup code")}>
            <Icon name="search" />
          </Link>
          <NavLink to="/notifications" className="round" aria-label={unreadLabel}>
            <Icon name="bell" />
            {unread > 0 ? <span className="round__dot" data-testid="unread-dot" /> : null}
          </NavLink>
        </div>
      </header>

      <main id="main" className="main">
        <HoursReminder />
        <Outlet />
      </main>
    </div>
  );
}

/** Stays on every page until the owner sets the opening hours, which only they can do. */
function HoursReminder() {
  const { t } = useLocale();
  const { session } = useAuth();
  const { data: shop } = useSettings();
  const { pathname, search } = useLocation();
  const settingThem = pathname === "/settings" && new URLSearchParams(search).get("topic") === "hours";
  if (!shop || shop.hours || session?.me.role !== "owner" || settingThem) return null;
  return (
    <aside className="alert reminder" aria-label={t("Opening hours")} data-testid="hours-reminder">
      <span>{t("Set your opening hours. Until you do, customers see your shop as open 24/7.")}</span>
      <Link className="btn btn--primary" to="/settings?topic=hours">
        {t("Set hours")}
      </Link>
    </aside>
  );
}

/** Opens a hold from the code the customer shows at the counter. */
function PickupCode() {
  const { t } = useLocale();
  const navigate = useNavigate();
  const [code, setCode] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!code.trim()) return;
    void navigate(`/reservations?find=${encodeURIComponent(code.trim())}`);
    setCode("");
  }

  return (
    <form className="search top__code" role="search" onSubmit={submit}>
      <Icon name="search" size={20} />
      <input
        type="search"
        aria-label={t("Pickup code or name")}
        placeholder={t("Pickup code or name")}
        value={code}
        onChange={(event) => setCode(event.target.value)}
        data-testid="pickup-code"
      />
    </form>
  );
}
