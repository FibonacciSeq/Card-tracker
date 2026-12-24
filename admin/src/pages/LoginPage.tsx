import { useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { ApiError } from "../api/client";
import { useAuth } from "../auth/context";
import { useLocale } from "../state/localeContext";

const LAST_SLUG_KEY = "cardtracker.admin.last-slug";

type Mode = "signin" | "signup";

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export function LoginPage() {
  const { t } = useLocale();
  const { session, signIn, signUp } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [mode, setMode] = useState<Mode>("signin");
  const [slug, setSlug] = useState(() => window.localStorage.getItem(LAST_SLUG_KEY) ?? "");
  const [shopName, setShopName] = useState("");
  const [shopSlug, setShopSlug] = useState("");
  const [shopSlugEdited, setShopSlugEdited] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (session) {
    return <Navigate to="/" replace />;
  }

  function switchMode(next: Mode) {
    setMode(next);
    setError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      if (mode === "signin") {
        await signIn(slug, email, password);
      } else {
        await signUp({
          tenant_name: shopName,
          tenant_slug: shopSlug,
          email,
          display_name: displayName.trim() || undefined,
          password,
        });
      }
      window.localStorage.setItem(LAST_SLUG_KEY, (mode === "signin" ? slug : shopSlug).trim());
      const from = (location.state as { from?: string } | null)?.from;
      navigate(from && from !== "/login" ? from : "/", { replace: true });
    } catch (cause) {
      setError(
        cause instanceof ApiError ? t(cause.message) : t("Could not reach the shop server. Check your connection."),
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="login">
      <section className="login__panel" aria-labelledby="login-title">
        <div className="brand brand--large">
          <span className="brand__mark" aria-hidden="true">
            CT
          </span>
          <span className="brand__text">
            <strong>Card Tracker</strong>
            <small>{t("Shop admin")}</small>
          </span>
        </div>

        <div className="login__tabs" role="tablist" aria-label={t("Account access")}>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "signin"}
            className={`login__tab${mode === "signin" ? " login__tab--active" : ""}`}
            data-testid="login-tab-signin"
            onClick={() => switchMode("signin")}
          >
            {t("Sign in")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "signup"}
            className={`login__tab${mode === "signup" ? " login__tab--active" : ""}`}
            data-testid="login-tab-signup"
            onClick={() => switchMode("signup")}
          >
            {t("Create shop account")}
          </button>
        </div>

        <h1 id="login-title">
          {mode === "signin" ? t("Sign in to your shop") : t("Create your shop account")}
        </h1>
        <p className="muted">
          {mode === "signin"
            ? t("Manage live stock, reservations, and shop settings. Customers reserve through the mobile app.")
            : t("Set up your shop as its owner. You can add staff accounts later from the Team page.")}
        </p>

        <form className="form" onSubmit={handleSubmit} noValidate>
          {mode === "signin" ? (
            <div className="field">
              <label htmlFor="slug">{t("Shop address")}</label>
              <input
                id="slug"
                name="slug"
                data-testid="login-slug"
                value={slug}
                onChange={(event) => setSlug(event.target.value)}
                placeholder={t("bolt-shop")}
                autoComplete="organization"
                autoCapitalize="none"
                spellCheck={false}
                required
              />
              <small className="hint">{t("The short name in your shop link, e.g. bolt-shop.")}</small>
            </div>
          ) : (
            <>
              <div className="field">
                <label htmlFor="shop-name">{t("Shop name")}</label>
                <input
                  id="shop-name"
                  name="shop-name"
                  data-testid="signup-name"
                  value={shopName}
                  onChange={(event) => {
                    const next = event.target.value;
                    setShopName(next);
                    if (!shopSlugEdited) setShopSlug(slugify(next));
                  }}
                  placeholder={t("Bolt Shop")}
                  autoComplete="organization"
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="shop-slug">{t("Shop address")}</label>
                <input
                  id="shop-slug"
                  name="shop-slug"
                  data-testid="signup-slug"
                  value={shopSlug}
                  onChange={(event) => {
                    setShopSlug(slugify(event.target.value));
                    setShopSlugEdited(true);
                  }}
                  placeholder={t("bolt-shop")}
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                />
                <small className="hint">
                  {t("Lowercase letters, numbers, and hyphens. This becomes your shop link.")}
                </small>
              </div>

              <div className="field">
                <label htmlFor="display-name">{t("Your name")}</label>
                <input
                  id="display-name"
                  name="display-name"
                  data-testid="signup-display-name"
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  placeholder={t("Ana")}
                  autoComplete="name"
                />
              </div>
            </>
          )}

          <div className="field">
            <label htmlFor="email">{t("Email")}</label>
            <input
              id="email"
              name="email"
              type="email"
              data-testid={mode === "signin" ? "login-email" : "signup-email"}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete={mode === "signin" ? "username" : "email"}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="password">{t("Password")}</label>
            <input
              id="password"
              name="password"
              type="password"
              data-testid={mode === "signin" ? "login-password" : "signup-password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete={mode === "signin" ? "current-password" : "new-password"}
              minLength={mode === "signup" ? 10 : undefined}
              required
            />
            {mode === "signup" ? <small className="hint">{t("At least 10 characters.")}</small> : null}
          </div>

          {error ? (
            <p
              className="alert alert--error"
              role="alert"
              data-testid={mode === "signin" ? "login-error" : "signup-error"}
            >
              {error}
            </p>
          ) : null}

          <button
            type="submit"
            className="btn btn--primary btn--block"
            disabled={pending}
            data-testid={mode === "signin" ? "login-submit" : "signup-submit"}
          >
            {mode === "signin"
              ? pending
                ? t("Signing in…")
                : t("Sign in")
              : pending
                ? t("Creating shop…")
                : t("Create shop account")}
          </button>
        </form>

        <p className="muted small">
          {mode === "signin" ? (
            <>
              {t("Staff accounts are created by the shop owner. Forgotten your password? Ask the owner to reset it.")}{" "}
              <button
                type="button"
                className="login__switch"
                data-testid="login-go-signup"
                onClick={() => switchMode("signup")}
              >
                {t("New shop? Create a shop account.")}
              </button>
            </>
          ) : (
            <>
              {t("You'll be signed in as the shop owner right away.")}{" "}
              <button
                type="button"
                className="login__switch"
                data-testid="signup-go-signin"
                onClick={() => switchMode("signin")}
              >
                {t("Already have a shop? Sign in.")}
              </button>
            </>
          )}
        </p>
      </section>

      <aside className="login__aside" aria-hidden="true">
        <div className="login__aside-inner">
          <h2>{t("Live stock, honest holds.")}</h2>
          <ul>
            <li>{t("Reservations hold stock the moment a customer submits them.")}</li>
            <li>{t("Cancellations and expiries release stock automatically.")}</li>
            <li>{t("Completed reservations become sales with a full ledger.")}</li>
          </ul>
        </div>
      </aside>
    </div>
  );
}
