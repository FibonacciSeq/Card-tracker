"""Runtime configuration for the platform API."""

from functools import lru_cache

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.constants import DEFAULT_HOLD_HOURS


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_prefix="CARDTRACKER_",
        extra="ignore",
    )

    environment: str = "development"
    database_url: str = "sqlite+pysqlite:///./cardtracker_platform.db"
    # Migrations need the schema owner; the runtime API should use a
    # non-owner role so Postgres RLS is enforced. When unset (local SQLite and
    # tests), migrations use database_url.
    migration_database_url: str | None = None
    jwt_secret: str = "dev-only-change-me"
    jwt_issuer: str = "cardtracker-platform"
    access_token_minutes: int = 60
    # Customer accounts are memory-only in the app. The server expiry still
    # bounds a session that stays open in the background.
    customer_access_token_minutes: int = 720
    customer_refresh_token_minutes: int = 10080
    otp_expiry_seconds: int = 600
    otp_resend_seconds: int = 60
    otp_max_attempts: int = 5
    otp_request_ip_limit: int = 10
    otp_request_ip_window_seconds: int = 3600
    otp_request_email_limit: int = 5
    otp_request_email_window_seconds: int = 900
    otp_verify_ip_limit: int = 20
    otp_verify_ip_window_seconds: int = 900
    otp_verify_email_limit: int = 10
    otp_verify_email_window_seconds: int = 900
    otp_email_max_attempts: int = 5
    # Empty falls back to jwt_secret, so existing deployments need no new secret.
    otp_secret: str = ""
    # Kept for compatibility; dev/test always return a debug code, and
    # production never does.
    otp_debug_code: bool = False
    # Email authenticity: require the domain to publish MX records and reject
    # known disposable providers. Reserved example domains skip DNS outside
    # production. Disable the lookup for air-gapped deployments.
    email_domain_check_enabled: bool = True
    email_domain_check_timeout_seconds: float = 3.0
    default_hold_hours: int = DEFAULT_HOLD_HOURS
    # Production must use `alembic upgrade head`; only local SQLite runs enable
    # auto-create explicitly.
    auto_create_tables: bool = False
    cors_origins: str = "*"
    # Public base URL used in customer emails (unsubscribe pages). Set this to
    # the externally reachable API origin in production.
    public_api_url: str = "http://localhost:8000"
    # Serverless deployments have no always-on notification worker; when enabled,
    # OTP codes are delivered immediately in the request that created them.
    inline_otp_delivery: bool = False
    # Shared secret for Vercel Schedule / cron path invocations.
    cron_secret: str = ""
    # Canonical app host used for public customer deep links and QR codes.
    # The app still accepts the legacy custom-scheme fallback when needed.
    public_app_url: str = "https://app.cardtracker.local"
    # Optional dedicated key for signed unsubscribe links. Falls back to the
    # JWT secret so existing deployments keep working without new config.
    unsubscribe_secret: str = ""
    min_app_version: str = "0.1.0"
    # RFC 9457 problem-type namespace embedded in API error responses.
    problem_type_base_url: str = "https://api.cardtracker.local/problems"
    # Operational thresholds surfaced on the staff dashboard.
    dashboard_sold_window_days: int = 30
    dashboard_stale_stock_days: int = 7
    dashboard_low_stock_threshold: int = 2
    # In-process sliding windows; move to Redis when the API runs multiple
    # workers. Generous enough to never bother a person, tight enough to stop
    # scripted password guessing and reservation spam.
    login_rate_limit: int = 10
    login_rate_window_seconds: int = 300
    # Wrong passwords per account from any address, before sign-in pauses.
    login_failure_limit: int = 20
    login_failure_window_seconds: int = 900
    allow_public_signup: bool = True
    signup_rate_limit: int = 5
    signup_rate_window_seconds: int = 3600
    reservation_rate_limit: int = 30
    reservation_rate_window_seconds: int = 3600
    restock_alert_rate_limit: int = 20
    restock_alert_rate_window_seconds: int = 3600
    card_request_rate_limit: int = 10
    card_request_rate_window_seconds: int = 3600
    # Owner-triggered Scryfall price refreshes; keeps manual refreshes from
    # hammering the shared Scryfall API quota.
    scryfall_refresh_ip_limit: int = 12
    scryfall_refresh_ip_window_seconds: int = 3600
    # Notification delivery. "console" logs messages (useful in development);
    # "smtp" sends real email; "none" disables delivery entirely.
    notification_backend: str = "console"
    notification_max_attempts: int = 8
    # Push delivery: "console" logs only the platform, "native" uses FCM/APNs,
    # and "none" leaves push rows queued for a later worker run.
    push_backend: str = "console"
    push_timeout_seconds: float = 10.0
    # Service-account key for FCM: its JSON text, or a file that holds it. The
    # text suits hosts without a disk, such as Vercel. The project comes from
    # the key unless it is set here.
    fcm_credentials_json: str = ""
    fcm_credentials_file: str = ""
    fcm_project_id: str = ""
    apns_team_id: str = ""
    apns_key_id: str = ""
    apns_private_key_file: str = ""
    apns_bundle_id: str = ""
    apns_use_sandbox: bool = True
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_from: str = "no-reply@cardtracker.local"
    smtp_starttls: bool = True

    @model_validator(mode="after")
    def _validate_secrets(self) -> "Settings":
        non_dev = self.environment not in ("development", "test")
        if non_dev and len(self.jwt_secret) < 32:
            raise ValueError("CARDTRACKER_JWT_SECRET must be at least 32 characters outside development")
        # A deployment that forgets CARDTRACKER_ENVIRONMENT must not inherit the
        # built-in development signing key just because the default says dev.
        if self.jwt_secret == "dev-only-change-me" and not (
            self.environment in ("development", "test") and self.database_url.startswith("sqlite")
        ):
            raise ValueError("Set CARDTRACKER_JWT_SECRET to a random value of at least 32 characters")
        if non_dev and self.otp_debug_code:
            raise ValueError("CARDTRACKER_OTP_DEBUG_CODE is only allowed in development or test")
        if non_dev and len(self.otp_secret or self.jwt_secret) < 32:
            raise ValueError("OTP signing secret must be at least 32 characters outside development")
        if non_dev and len(self.unsubscribe_secret or self.jwt_secret) < 32:
            raise ValueError("Unsubscribe secret must be at least 32 characters outside development")
        backend = self.notification_backend.lower().strip()
        if backend not in ("none", "console", "log", "smtp"):
            raise ValueError("CARDTRACKER_NOTIFICATION_BACKEND must be one of: none, console, log, smtp")
        if backend == "smtp" and not self.smtp_host:
            raise ValueError("CARDTRACKER_SMTP_HOST is required for the smtp backend")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
