import { useEffect, useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { ApiError } from "../api/client";
import { useAuth } from "../auth/context";
import { PasswordInput } from "../components/PasswordInput";
import { useLocale } from "../state/localeContext";

const LAST_SLUG_KEY = "cardtracker.admin.last-slug";
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Mode = "signin" | "signup" | "reset";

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
  const {
    session,
    signIn,
    requestSignupCode,
    verifySignup,
    requestPasswordReset,
    resetPassword,
  } = useAuth();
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
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [code, setCode] = useState("");
  const [debugCode, setDebugCode] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const [codeSent, setCodeSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = setInterval(() => setResendIn((value) => Math.max(0, value - 1)), 1000);
    return () => clearInterval(timer);
  }, [resendIn]);

  if (session) {
    return <Navigate to="/" replace />;
  }

  function describe(cause: unknown, fallback: string): string {
    return t(cause instanceof ApiError ? cause.message : fallback);
  }

  function switchMode(next: Mode) {
    setMode(next);
    setPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setCode("");
    setDebugCode(null);
    setResendIn(0);
    setCodeSent(false);
    setError(null);
    setNotice(null);
  }

  function finishAuth(shopAddress: string) {
    window.localStorage.setItem(LAST_SLUG_KEY, shopAddress.trim());
    const from = (location.state as { from?: string } | null)?.from;
    navigate(from && from !== "/login" ? from : "/", { replace: true });
  }

  function validateEmail(): string | null {
    const cleaned = email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(cleaned)) {
      setError(t("Enter a valid email address."));
      return null;
    }
    return cleaned;
  }

  function validateNewPassword(): string | null {
    if (newPassword.length < 8) {
      setError(t("Use at least 8 characters."));
      return null;
    }
    if (newPassword !== confirmPassword) {
      setError(t("Passwords do not match."));
      return null;
    }
    return newPassword;
  }

  async function submitSignIn() {
    const cleanedEmail = validateEmail();
    if (!cleanedEmail || !slug.trim() || !password) {
      setError(t("Enter your shop address, email, and password."));
      return;
    }
    setError(null);
    setNotice(null);
    setPending(true);
    try {
      await signIn(slug, cleanedEmail, password);
      finishAuth(slug);
    } catch (cause) {
      setError(describe(cause, t("Could not reach the shop server. Check your connection.")));
    } finally {
      setPending(false);
    }
  }

  async function sendSignupCode() {
    const cleanedEmail = validateEmail();
    if (!cleanedEmail) return;
    if (shopName.trim().length < 2) {
      setError(t("Enter your shop name."));
      return;
    }
    if (shopSlug.length < 2) {
      setError(t("Enter a valid shop address."));
      return;
    }
    setError(null);
    setNotice(null);
    setPending(true);
    try {
      const result = await requestSignupCode({
        tenant_name: shopName,
        tenant_slug: shopSlug,
        email: cleanedEmail,
        display_name: displayName.trim() || undefined,
      });
      setEmail(cleanedEmail);
      setCodeSent(true);
      setCode("");
      setDebugCode(result.debug_code ?? null);
      setResendIn(result.resend_after);
      setNotice(`${t("We sent a verification code to")} ${cleanedEmail}.`);
    } catch (cause) {
      setError(describe(cause, t("Could not send a verification code.")));
    } finally {
      setPending(false);
    }
  }

  async function submitSignup() {
    const chosenPassword = validateNewPassword();
    if (!chosenPassword) return;
    setError(null);
    setNotice(null);
    setPending(true);
    try {
      await verifySignup({
        tenant_name: shopName,
        tenant_slug: shopSlug,
        email,
        display_name: displayName.trim() || undefined,
        code,
        password: chosenPassword,
      });
      finishAuth(shopSlug);
    } catch (cause) {
      setError(describe(cause, t("Could not create your shop account.")));
    } finally {
      setPending(false);
    }
  }

  async function sendResetCode() {
    const cleanedEmail = validateEmail();
    if (!cleanedEmail) return;
    if (slug.trim().length === 0) {
      setError(t("Enter your shop address."));
      return;
    }
    setError(null);
    setNotice(null);
    setPending(true);
    try {
      const result = await requestPasswordReset({
        tenant_slug: slug,
        email: cleanedEmail,
      });
      setEmail(cleanedEmail);
      setCodeSent(true);
      setCode("");
      setDebugCode(result.debug_code ?? null);
      setResendIn(result.resend_after);
      setNotice(`${t("We sent a reset code to")} ${cleanedEmail}.`);
    } catch (cause) {
      setError(describe(cause, t("Could not send a reset code.")));
    } finally {
      setPending(false);
    }
  }

  async function submitReset() {
    const chosenPassword = validateNewPassword();
    if (!chosenPassword) return;
    setError(null);
    setNotice(null);
    setPending(true);
    try {
      await resetPassword({
        tenant_slug: slug,
        email,
        code,
        password: chosenPassword,
      });
      finishAuth(slug);
    } catch (cause) {
      setError(describe(cause, t("Could not reset your password.")));
    } finally {
      setPending(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mode === "signin") {
      await submitSignIn();
    } else if (mode === "signup") {
      if (codeSent) await submitSignup();
      else await sendSignupCode();
    } else if (codeSent) {
      await submitReset();
    } else {
      await sendResetCode();
    }
  }

  const resendLabel = resendIn > 0 ? `${t("Send a new code in")} ${resendIn}s` : t("Send a new code");
  const codeFields =
    mode !== "signin" && codeSent ? (
      <>
        <div className="field">
          <label htmlFor="code">{t("6-digit code")}</label>
          <input
            id="code"
            name="code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            data-testid={mode === "signup" ? "signup-code" : "reset-code"}
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
            placeholder={t("000000")}
            maxLength={6}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="new-password">{t("New password")}</label>
          <PasswordInput
            id="new-password"
            name="new-password"
            data-testid={mode === "signup" ? "signup-new-password" : "reset-new-password"}
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            autoComplete="new-password"
            required
          />
        </div>
        <div className="field">
          <label htmlFor="confirm-password">{t("Confirm password")}</label>
          <PasswordInput
            id="confirm-password"
            name="confirm-password"
            data-testid={mode === "signup" ? "signup-confirm-password" : "reset-confirm-password"}
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            autoComplete="new-password"
            required
          />
          <small className="hint">{t("Use at least 8 characters.")}</small>
        </div>
      </>
    ) : null;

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

        {mode === "reset" ? (
          <button
            type="button"
            className="login__switch"
            data-testid="login-go-signin"
            onClick={() => switchMode("signin")}
          >
            {t("← Back to sign in")}
          </button>
        ) : (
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
        )}

        <h1 id="login-title">
          {mode === "signin"
            ? t("Sign in to your shop")
            : mode === "signup"
              ? t("Create your shop account")
              : t("Reset your shop password")}
        </h1>
        <p className="muted">
          {mode === "signin"
            ? t("Manage live stock, reservations, and shop settings. Customers reserve through the mobile app.")
            : mode === "signup"
              ? t("Set up your shop as its owner. You can add staff accounts later from the Team page.")
              : t("Enter your shop address and email to get a reset code.")}
        </p>

        {notice ? (
          <p
            className="alert alert--success"
            role="status"
            data-testid={mode === "signin" ? "login-notice" : `${mode}-notice`}
          >
            {notice}
          </p>
        ) : null}

        <form className="form" onSubmit={handleSubmit} noValidate>
          {mode === "signin" || (mode === "reset" && !codeSent) ? (
            <div className="field">
              <label htmlFor="slug">{t("Shop address")}</label>
              <input
                id="slug"
                name="slug"
                data-testid={mode === "signin" ? "login-slug" : "reset-slug"}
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
          ) : null}

          {mode === "signup" && !codeSent ? (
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
          ) : null}

          <div className="field">
            <label htmlFor="email">{t("Email")}</label>
            <input
              id="email"
              name="email"
              type="email"
              data-testid={mode === "signin" ? "login-email" : `${mode}-email`}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete={mode === "signin" ? "username" : "email"}
              disabled={codeSent}
              required
            />
          </div>

          {mode === "signin" ? (
            <div className="field">
              <label htmlFor="password">{t("Password")}</label>
              <PasswordInput
                id="password"
                name="password"
                data-testid="login-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                required
              />
            </div>
          ) : null}

          {codeFields}

          {error ? (
            <p
              className="alert alert--error"
              role="alert"
              data-testid={mode === "signin" ? "login-error" : `${mode}-error`}
            >
              {error}
            </p>
          ) : null}

          <button
            type="submit"
            className="btn btn--primary btn--block"
            disabled={pending || (codeSent && code.length !== 6)}
            data-testid={
              mode === "signin"
                ? "login-submit"
                : mode === "signup"
                  ? codeSent
                    ? "signup-submit"
                    : "signup-request-code"
                  : codeSent
                    ? "reset-submit"
                    : "reset-request-code"
            }
          >
            {mode === "signin"
              ? pending
                ? t("Signing in…")
                : t("Sign in")
              : mode === "signup"
                ? codeSent
                  ? pending
                    ? t("Creating shop…")
                    : t("Verify and create shop")
                  : pending
                    ? t("Sending code…")
                    : t("Send verification code")
                : codeSent
                  ? pending
                    ? t("Saving password…")
                    : t("Save new password")
                  : pending
                    ? t("Sending code…")
                    : t("Send reset code")}
          </button>

          {mode !== "signin" && codeSent ? (
            <>
              <button
                type="button"
                className="login__switch login__switch--center"
                disabled={pending || resendIn > 0}
                data-testid={mode === "signup" ? "signup-resend" : "reset-resend"}
                onClick={() => (mode === "signup" ? void sendSignupCode() : void sendResetCode())}
              >
                {resendLabel}
              </button>
              {import.meta.env.DEV && debugCode ? (
                <p className="login__debug" data-testid={mode === "signup" ? "signup-debug-code" : "reset-debug-code"}>
                  {t("Development code")}: <strong>{debugCode}</strong>
                </p>
              ) : null}
            </>
          ) : null}
        </form>

        <p className="muted small">
          {mode === "signin" ? (
            <>
              <button
                type="button"
                className="login__switch"
                data-testid="login-forgot"
                onClick={() => switchMode("reset")}
              >
                {t("Forgot password?")}
              </button>{" "}
              {t("Staff accounts are created by the shop owner.")}{" "}
              <button
                type="button"
                className="login__switch"
                data-testid="login-go-signup"
                onClick={() => switchMode("signup")}
              >
                {t("New shop? Create a shop account.")}
              </button>
            </>
          ) : mode === "signup" ? (
            <>
              {t("We'll email you a code to verify your address before creating your shop.")}{" "}
              <button
                type="button"
                className="login__switch"
                data-testid="signup-go-signin"
                onClick={() => switchMode("signin")}
              >
                {t("Already have a shop? Sign in.")}
              </button>
            </>
          ) : (
            <>
              {t("Remembered your password?")}{" "}
              <button
                type="button"
                className="login__switch"
                data-testid="reset-go-signin"
                onClick={() => switchMode("signin")}
              >
                {t("Sign in")}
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
