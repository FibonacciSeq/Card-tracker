import { useEffect, useRef, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { ApiError } from "../api/client";
import { useCleanupAuditLog, useRefreshScryfallPrices, useSettings, useUpdateSettings } from "../api/queries";
import type { SettingsUpdate, StaffShop } from "../api/types";
import { OpeningHoursFields } from "../components/OpeningHoursFields";
import { hoursValid, toHours, toHoursForm, type HoursForm } from "../lib/openingHours";
import { useLocale } from "../state/localeContext";
import { usePreferences } from "../state/preferencesContext";
import { ACTIVITY_FILTERS,
  THEME_OPTIONS,
  TIME_FORMAT_OPTIONS,
  type StockViewPreference,
  type ThemePreference,
  type TimeFormatPreference,
} from "../lib/preferences";

function asText(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

type FormState = {
  brandName: string;
  logoUrl: string;
  primary: string;
  accent: string;
  holdHours: string;
  archiveRetentionDays: string;
  auditLogRetentionDays: string;
  paymentInstructions: string;
  allowBackorders: boolean;
  allowCustomerCancelAfterConfirm: boolean;
  directoryOptIn: boolean;
  contactEmail: string;
  contactPhone: string;
  contactAddress: string;
  showAddress: boolean;
  hours: HoursForm;
  scryfallPricingEnabled: boolean;
  scryfallMinimumPrice: string;
  scryfallMarkupPercent: string;
  scryfallRoundingIncrement: string;
};

function toForm(shop: StaffShop): FormState {
  const colors = asRecord(shop.colors);
  const contact = asRecord(shop.contact);
  return {
    brandName: shop.brand_name ?? shop.name,
    logoUrl: shop.logo_url ?? "",
    primary: asText(colors.primary, "#2f6fed"),
    accent: asText(colors.accent, "#f0a202"),
    holdHours: String(shop.hold_hours),
    archiveRetentionDays: String(shop.archive_retention_days),
    auditLogRetentionDays: String(shop.audit_log_retention_days),
    paymentInstructions: shop.payment_instructions,
    allowBackorders: shop.allow_backorders,
    allowCustomerCancelAfterConfirm: shop.allow_customer_cancel_after_confirm,
    directoryOptIn: shop.directory_opt_in,
    contactEmail: asText(contact.email),
    contactPhone: asText(contact.phone),
    contactAddress: asText(contact.address),
    showAddress: shop.show_address,
    hours: toHoursForm(shop.hours),
    scryfallPricingEnabled: shop.scryfall_pricing_enabled,
    scryfallMinimumPrice: (shop.scryfall_min_price_minor / 100).toFixed(2),
    scryfallMarkupPercent: String(shop.scryfall_markup_percent),
    scryfallRoundingIncrement: String(shop.scryfall_rounding_increment),
  };
}

export function SettingsPage() {
  const { t } = useLocale();
  const { data: shop, isPending, error } = useSettings();

  return (
    <div className="page">
      <header className="page__header">
        <div>
          <h1>{t("Settings")}</h1>
          <p className="muted">{t("Choose how the admin works for you, and manage shop settings.")}</p>
        </div>
      </header>

      <PersonalPreferencesSection />

      <section aria-labelledby="shop-settings-title">
        <h2 id="shop-settings-title">{t("Shop settings")}</h2>
        {error ? (
          <p className="alert alert--error" role="alert">
            {t(error.message)}
          </p>
        ) : isPending || !shop ? (
          <p className="muted">{t("Loading shop settings…")}</p>
        ) : (
          <SettingsForm key={shop.slug} shop={shop} />
        )}
      </section>
    </div>
  );
}

function PersonalPreferencesSection() {
  const { t } = useLocale();
  const { preferences, updatePreferences } = usePreferences();

  return (
    <section className="card" aria-labelledby="personal-preferences-title">
      <h2 id="personal-preferences-title">{t("My preferences")}</h2>
      <p className="muted">
        {t("These options are saved on this device and only affect how the admin looks and behaves for you.")}
      </p>
      <div className="form form--wide">
        <div className="field-row">
          <div className="field">
            <label htmlFor="pref-theme">{t("Appearance")}</label>
            <select
              id="pref-theme"
              value={preferences.theme}
              onChange={(event) => updatePreferences({ theme: event.target.value as ThemePreference })}
            >
              {THEME_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {t(option.labelKey)}
                </option>
              ))}
            </select>
            <small className="hint">{t("Choose light, dark, or follow your system setting.")}</small>
          </div>
          <div className="field">
            <label htmlFor="pref-time-format">{t("Time format")}</label>
            <select
              id="pref-time-format"
              value={preferences.timeFormat}
              onChange={(event) =>
                updatePreferences({ timeFormat: event.target.value as TimeFormatPreference })
              }
            >
              {TIME_FORMAT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {t(option.labelKey)}
                </option>
              ))}
            </select>
            <small className="hint">{t("Used for times shown in lists and details.")}</small>
          </div>
        </div>

        <fieldset>
          <legend>{t("Default views")}</legend>
          <p className="hint">{t("Choose which filters and tabs open by default when you visit a page.")}</p>
          <div className="field-row">
            <div className="field">
              <label htmlFor="pref-stock-view">{t("Stock tab")}</label>
              <select
                id="pref-stock-view"
                value={preferences.stockDefaultView}
                onChange={(event) =>
                  updatePreferences({ stockDefaultView: event.target.value as StockViewPreference })
                }
              >
                <option value="active">{t("Active stock")}</option>
                <option value="archived">{t("Archived")}</option>
              </select>
            </div>
            <div className="field">
              <label className="checkbox" htmlFor="pref-stock-online">
                <input
                  id="pref-stock-online"
                  type="checkbox"
                  checked={preferences.stockOnlyOnline}
                  onChange={(event) => updatePreferences({ stockOnlyOnline: event.target.checked })}
                />
                {t("Show only online stock by default")}
              </label>
            </div>
          </div>
          <div className="field-row">
            <div className="field">
              <label htmlFor="pref-res-status">{t("Reservations filter")}</label>
              <select
                id="pref-res-status"
                value={preferences.reservationsDefaultStatus}
                onChange={(event) =>
                  updatePreferences({ reservationsDefaultStatus: event.target.value })
                }
              >
                <option value="ALL">{t("All statuses")}</option>
                <option value="REQUESTED">{t("Requested")}</option>
                <option value="CONFIRMED">{t("Confirmed")}</option>
                <option value="READY">{t("Ready")}</option>
                <option value="COMPLETED">{t("Collected")}</option>
                <option value="CANCELLED">{t("Cancelled")}</option>
                <option value="EXPIRED">{t("Expired")}</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="pref-req-status">{t("Special orders filter")}</label>
              <select
                id="pref-req-status"
                value={preferences.requestsDefaultStatus}
                onChange={(event) => updatePreferences({ requestsDefaultStatus: event.target.value })}
              >
                <option value="ALL">{t("All statuses")}</option>
                <option value="REQUESTED">{t("Requested")}</option>
                <option value="QUOTED">{t("Quoted")}</option>
                <option value="ACCEPTED">{t("Accepted")}</option>
                <option value="CONVERTED">{t("Converted")}</option>
                <option value="DECLINED">{t("Declined")}</option>
                <option value="CANCELLED">{t("Cancelled")}</option>
                <option value="EXPIRED">{t("Expired")}</option>
              </select>
            </div>
          </div>
          <div className="field-row">
            <div className="field">
              <label htmlFor="pref-activity">{t("Activity filter")}</label>
              <select
                id="pref-activity"
                value={preferences.activityDefaultFilter}
                onChange={(event) => updatePreferences({ activityDefaultFilter: event.target.value })}
              >
                {ACTIVITY_FILTERS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {t(option.label)}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </fieldset>
      </div>
    </section>
  );
}

function ShopQrPanel({ slug }: { slug: string }) {
  const { t } = useLocale();
  const publicBase = (
    import.meta.env.VITE_PUBLIC_APP_BASE_URL ??
    import.meta.env.VITE_APP_BASE_URL ??
    "https://app.cardtracker.local"
  ).replace(/\/+$/, "");
  const publicLink = `${publicBase}/shop/${encodeURIComponent(slug)}`;
  const fallbackLink = `cardtracker://shop/${encodeURIComponent(slug)}`;
  const appStoreUrl = import.meta.env.VITE_APP_STORE_URL || "";
  const playStoreUrl = import.meta.env.VITE_PLAY_STORE_URL || "";
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2500);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(publicLink);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  function downloadPng() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${slug}-cardtracker-qr.png`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, "image/png");
  }

  return (
    <section className="card qr-panel" data-testid="shop-qr-panel" aria-labelledby="shop-qr-title">
      <div className="qr-panel__code">
        <QRCodeCanvas
          ref={canvasRef}
          value={publicLink}
          size={168}
          marginSize={4}
          level="M"
          bgColor="#ffffff"
          fgColor="#15181d"
          title={t("QR code that opens the {slug} storefront", { slug })}
        />
      </div>
      <div className="qr-panel__body">
        <h2 id="shop-qr-title">{t("Shop QR code")}</h2>
        <p className="muted">
          {t(
            "Print this and put it on the counter. Customers scan it in the Card Tracker app to open your storefront and see live stock. The QR points at the public HTTPS app link, while the fallback custom-scheme URL remains available for direct app installs.",
          )}
        </p>
        <div className="mono small">{publicLink}</div>
        <div className="mono small muted">{t("App fallback: {link}", { link: fallbackLink })}</div>
        {(appStoreUrl || playStoreUrl) && (
          <div className="qr-panel__actions">
            {appStoreUrl ? (
              <a className="btn btn--small" href={appStoreUrl} target="_blank" rel="noreferrer">
                App Store
              </a>
            ) : null}
            {playStoreUrl ? (
              <a className="btn btn--small" href={playStoreUrl} target="_blank" rel="noreferrer">
                Google Play
              </a>
            ) : null}
          </div>
        )}
        <div className="qr-panel__actions">
          <button type="button" className="btn btn--small" onClick={() => void copyLink()}>
            {copied ? t("Copied") : t("Copy link")}
          </button>
          <button type="button" className="btn btn--small" onClick={downloadPng}>
            {t("Download PNG")}
          </button>
          <span className="small tone--available" aria-live="polite">
            {copied ? t("Link copied.") : null}
          </span>
        </div>
      </div>
    </section>
  );
}

function SettingsForm({ shop }: { shop: StaffShop }) {
  const { t } = useLocale();
  const update = useUpdateSettings();
  const refreshScryfall = useRefreshScryfallPrices();
  const cleanupAuditLog = useCleanupAuditLog();
  const [form, setForm] = useState<FormState>(() => toForm(shop));
  const [saved, setSaved] = useState(false);

  const holdHours = Number(form.holdHours);
  const holdValid = Number.isInteger(holdHours) && holdHours >= 1 && holdHours <= 720;
  const retentionDays = Number(form.archiveRetentionDays);
  const retentionValid =
    form.archiveRetentionDays.trim() !== "" &&
    Number.isInteger(retentionDays) &&
    retentionDays >= 0 &&
    retentionDays <= 3650;
  const auditRetentionDays = Number(form.auditLogRetentionDays);
  const auditRetentionValid =
    form.auditLogRetentionDays.trim() !== "" &&
    Number.isInteger(auditRetentionDays) &&
    auditRetentionDays >= 0 &&
    auditRetentionDays <= 3650;
  const minimumPriceMinor = parseMinorAmount(form.scryfallMinimumPrice);
  const markupPercent = Number(form.scryfallMarkupPercent);
  const roundingIncrement = Number(form.scryfallRoundingIncrement);
  const pricingValid =
    minimumPriceMinor !== null &&
    form.scryfallMarkupPercent.trim() !== "" &&
    Number.isInteger(markupPercent) &&
    markupPercent >= 0 &&
    markupPercent <= 10_000 &&
    Number.isInteger(roundingIncrement) &&
    roundingIncrement >= 1 &&
    roundingIncrement <= 21_474_836;

  function patch(next: Partial<FormState>) {
    setSaved(false);
    setForm((current) => ({ ...current, ...next }));
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body: SettingsUpdate = {
      brand_name: form.brandName.trim() || null,
      logo_url: form.logoUrl.trim() || null,
      colors: { ...asRecord(shop.colors), primary: form.primary, accent: form.accent },
      contact: {
        ...asRecord(shop.contact),
        email: form.contactEmail.trim(),
        phone: form.contactPhone.trim(),
        address: form.contactAddress.trim(),
      },
      show_address: form.showAddress,
      hours: toHours(form.hours),
      hold_hours: holdHours,
      archive_retention_days: Number.isInteger(retentionDays) ? retentionDays : 0,
      audit_log_retention_days: Number.isInteger(auditRetentionDays) ? auditRetentionDays : 90,
      payment_instructions: form.paymentInstructions,
      allow_backorders: form.allowBackorders,
      allow_customer_cancel_after_confirm: form.allowCustomerCancelAfterConfirm,
      directory_opt_in: form.directoryOptIn,
      scryfall_pricing_enabled: form.scryfallPricingEnabled,
      scryfall_min_price_minor: minimumPriceMinor ?? 0,
      scryfall_markup_percent: Number.isInteger(markupPercent) ? markupPercent : 0,
      scryfall_rounding_increment: Number.isInteger(roundingIncrement) ? roundingIncrement : 5,
    };
    update.mutate(body, { onSuccess: () => setSaved(true) });
  }

  const failure = update.error ?? refreshScryfall.error ?? cleanupAuditLog.error;

  return (
    <div className="page">
      <p className="muted">{t("Branding and policies customers see in the app.")}</p>

      <div className="facts">
        <div>
          <span className="muted small">{t("Shop address")}</span>
          <div className="mono">{shop.slug}</div>
        </div>
        <div>
          <span className="muted small">{t("Currency")}</span>
          <div>{shop.currency}</div>
        </div>
        <div>
          <span className="muted small">{t("Timezone")}</span>
          <div>{shop.timezone}</div>
        </div>
      </div>

      <ShopQrPanel slug={shop.slug} />

      <form className="form form--wide" onSubmit={handleSubmit} data-testid="settings-form">
        <fieldset>
          <legend>{t("Branding")}</legend>
          <div className="field">
            <label htmlFor="brand-name">{t("Display name")}</label>
            <input
              id="brand-name"
              value={form.brandName}
              onChange={(event) => patch({ brandName: event.target.value })}
              maxLength={200}
            />
          </div>
          <div className="field">
            <label htmlFor="logo-url">{t("Logo URL")}</label>
            <input
              id="logo-url"
              type="url"
              value={form.logoUrl}
              onChange={(event) => patch({ logoUrl: event.target.value })}
              placeholder="https://…"
            />
            <small className="hint">{t("Square images work best. Leave empty to show the shop name only.")}</small>
          </div>
          <div className="field-row">
            <div className="field">
              <label htmlFor="color-primary">{t("Primary colour")}</label>
              <input
                id="color-primary"
                type="color"
                value={form.primary}
                onChange={(event) => patch({ primary: event.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="color-accent">{t("Accent colour")}</label>
              <input
                id="color-accent"
                type="color"
                value={form.accent}
                onChange={(event) => patch({ accent: event.target.value })}
              />
            </div>
          </div>
        </fieldset>

        <fieldset>
          <legend>{t("Reservations")}</legend>
          <div className="field">
            <label htmlFor="hold-hours">{t("Hold duration (hours)")}</label>
            <input
              id="hold-hours"
              type="number"
              min={1}
              max={720}
              value={form.holdHours}
              onChange={(event) => patch({ holdHours: event.target.value })}
              aria-invalid={!holdValid}
            />
            <small className="hint">
              {t("Counted from when you confirm a request; until then its cards stay reserved for up to 3 days. Stock is released automatically when a hold is not collected in time. Default is 24 hours.")}{" "}
              {form.hours.shown
                ? t("A hold that would end while you are closed lasts until closing time on your next open day.")
                : null}
            </small>
          </div>
        </fieldset>

        <fieldset>
          <legend>{t("Archived stock")}</legend>
          <div className="field">
            <label htmlFor="archive-retention-days">{t("Delete archived cards after (days)")}</label>
            <input
              id="archive-retention-days"
              type="number"
              min={0}
              max={3650}
              value={form.archiveRetentionDays}
              onChange={(event) => patch({ archiveRetentionDays: event.target.value })}
              aria-invalid={!retentionValid}
            />
            <small className="hint">
              {t(
                "Archived cards older than this are permanently deleted automatically. Use 0 to keep archived stock forever. Rows with active customer holds are kept until those reservations close.",
              )}
            </small>
          </div>
        </fieldset>

        <fieldset>
          <legend>{t("Activity log")}</legend>
          <div className="field">
            <label htmlFor="audit-retention-days">{t("Delete activity entries after (days)")}</label>
            <input
              id="audit-retention-days"
              type="number"
              min={0}
              max={3650}
              value={form.auditLogRetentionDays}
              onChange={(event) => patch({ auditLogRetentionDays: event.target.value })}
              aria-invalid={!auditRetentionValid}
            />
            <small className="hint">
              {t(
                "Older activity entries are removed automatically every minute. Use 0 to keep the full history. Saving is required before a manual clear uses a new value.",
              )}
            </small>
          </div>
          <div className="field">
            <button
              type="button"
              className="btn"
              data-testid="audit-cleanup"
              onClick={() => cleanupAuditLog.mutate()}
              disabled={cleanupAuditLog.isPending || update.isPending}
            >
              {cleanupAuditLog.isPending ? t("Clearing activity…") : t("Clear old activity now")}
            </button>
            <span aria-live="polite" className="small tone--available" data-testid="audit-cleanup-result">
              {cleanupAuditLog.data
                ? t("Removed {count} old activity {count|entry|entries}.", { count: cleanupAuditLog.data.deleted })
                : null}
            </span>
          </div>
        </fieldset>

        <fieldset>
          <legend>{t("Stock pricing")}</legend>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={form.scryfallPricingEnabled}
              onChange={(event) => patch({ scryfallPricingEnabled: event.target.checked })}
            />
            {t("Automatically price stock using Scryfall market prices")}
          </label>
          <div className="field-row">
            <div className="field">
              <label htmlFor="scryfall-minimum-price">
                {t("Minimum price ({currency})", { currency: shop.currency })}
              </label>
              <input
                id="scryfall-minimum-price"
                type="number"
                min="0"
                step="0.01"
                value={form.scryfallMinimumPrice}
                onChange={(event) => patch({ scryfallMinimumPrice: event.target.value })}
                aria-invalid={!pricingValid}
              />
            </div>
            <div className="field">
              <label htmlFor="scryfall-markup">{t("Markup at/above minimum (%)")}</label>
              <input
                id="scryfall-markup"
                type="number"
                min="0"
                max="10000"
                step="1"
                value={form.scryfallMarkupPercent}
                onChange={(event) => patch({ scryfallMarkupPercent: event.target.value })}
                aria-invalid={!pricingValid}
              />
            </div>
            <div className="field">
              <label htmlFor="scryfall-rounding-increment">
                {t("Round up to next multiple of ({currency})", { currency: shop.currency })}
              </label>
              <input
                id="scryfall-rounding-increment"
                type="number"
                min="1"
                max="21474836"
                step="1"
                value={form.scryfallRoundingIncrement}
                onChange={(event) => patch({ scryfallRoundingIncrement: event.target.value })}
                aria-invalid={!pricingValid}
              />
            </div>
          </div>
          <p className="hint">
            {t(
              "Below the minimum, the sale price is set to the minimum. At or above it, the configured percentage is added, then the result rounds strictly up to the next multiple of the configured whole-currency increment. For example, an increment of 5 rounds 121 up to 125 and 125 up to 130. Scryfall prices refresh nightly at 02:00 UTC and use the finish-specific market price. Cards without a reported market price are skipped during imports; existing stock keeps its last price.",
            )}
          </p>
          <div className="field">
            <button
              type="button"
              className="btn"
              data-testid="scryfall-refresh"
              onClick={() => refreshScryfall.mutate()}
              disabled={
                !form.scryfallPricingEnabled || !pricingValid || refreshScryfall.isPending || update.isPending
              }
            >
              {refreshScryfall.isPending ? t("Fetching prices…") : t("Update prices from Scryfall now")}
            </button>
            <small className="hint">
              {t(
                "Fetches the current Scryfall market prices and mana values for the cards in stock and reprices them immediately, using the saved rules above. The nightly refresh at 02:00 UTC keeps running either way.",
              )}
            </small>
            <span aria-live="polite" className="small tone--available" data-testid="scryfall-refresh-result">
              {refreshScryfall.data
                ? t(
                    "Fetched current Scryfall prices for {count} {count|card|cards} ({unavailable} unavailable). Updated {repriced} stock {repriced|price|prices}; {withoutPrice} {withoutPrice|row|rows} had no market price and {withoutPrice|was|were} left unchanged.",
                    {
                      count: refreshScryfall.data.cards_refreshed,
                      unavailable: refreshScryfall.data.cards_unavailable,
                      repriced: refreshScryfall.data.repriced_stock,
                      withoutPrice: refreshScryfall.data.stock_without_scryfall_prices,
                    },
                  )
                : null}
            </span>
          </div>
        </fieldset>

        <fieldset>
          <legend>{t("Storefront")}</legend>
          <div className="field">
            <label htmlFor="payment-instructions">{t("Payment instructions")}</label>
            <textarea
              id="payment-instructions"
              rows={4}
              maxLength={4000}
              value={form.paymentInstructions}
              onChange={(event) => patch({ paymentInstructions: event.target.value })}
              placeholder={t("Pay in store by card or cash when you collect.")}
            />
          </div>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={form.allowBackorders}
              onChange={(event) => patch({ allowBackorders: event.target.checked })}
            />
            {t("Accept special orders for cards that are out of stock")}
          </label>
          <p className="hint">
            {t(
              "When enabled, customers can ask this shop to source a card it does not have on the shelf. The shop replies with a quote and converts accepted requests into a hold once the card arrives. When disabled, the request form is hidden and the API rejects new special orders.",
            )}
          </p>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={form.allowCustomerCancelAfterConfirm}
              onChange={(event) => patch({ allowCustomerCancelAfterConfirm: event.target.checked })}
            />
            {t("Let customers cancel after the shop confirms a hold")}
          </label>
          <p className="hint">
            {t(
              "Off by default. With this on, customers may cancel a confirmed or ready hold with a reason; otherwise they must contact the shop. Cancellation reasons stay internal.",
            )}
          </p>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={form.directoryOptIn}
              onChange={(event) => patch({ directoryOptIn: event.target.checked })}
            />
            {t("Show this shop in the public shop directory")}
          </label>
        </fieldset>

        <fieldset>
          <legend>{t("Contact")}</legend>
          <div className="field">
            <label htmlFor="contact-email">{t("Email")}</label>
            <input
              id="contact-email"
              type="email"
              value={form.contactEmail}
              onChange={(event) => patch({ contactEmail: event.target.value })}
            />
          </div>
          <div className="field">
            <label htmlFor="contact-phone">{t("Phone")}</label>
            <input
              id="contact-phone"
              value={form.contactPhone}
              onChange={(event) => patch({ contactPhone: event.target.value })}
            />
          </div>
          <div className="field">
            <label htmlFor="contact-address">{t("Address")}</label>
            <input
              id="contact-address"
              value={form.contactAddress}
              onChange={(event) => patch({ contactAddress: event.target.value })}
            />
            <label className="checkbox">
              <input
                type="checkbox"
                checked={form.showAddress}
                onChange={(event) => patch({ showAddress: event.target.checked })}
              />
              {t("Show this address to customers in the directory and shop profile")}
            </label>
          </div>
        </fieldset>

        <OpeningHoursFields
          value={form.hours}
          timezone={shop.timezone}
          onChange={(hours) => patch({ hours })}
        />

        {failure ? (
          <p className="alert alert--error" role="alert">
            {failure instanceof ApiError && failure.status === 403
              ? t("Only the shop owner can change settings.")
              : t(failure.message)}
          </p>
        ) : null}

        <div className="form__footer">
          <button
            type="submit"
            className="btn btn--primary"
            disabled={
              update.isPending ||
              !holdValid ||
              !retentionValid ||
              !auditRetentionValid ||
              !pricingValid ||
              !hoursValid(form.hours)
            }
          >
            {update.isPending ? t("Saving…") : t("Save settings")}
          </button>
          <span aria-live="polite" className="small tone--available">
            {saved
              ? update.data?.repriced_stock !== null && update.data?.repriced_stock !== undefined
                ? t(
                    "Settings saved. Updated {repriced} stock {repriced|price|prices}; {withoutPrice} {withoutPrice|row|rows} had no Scryfall price and {withoutPrice|was|were} left unchanged.",
                    {
                      repriced: update.data.repriced_stock,
                      withoutPrice: update.data.stock_without_scryfall_prices ?? 0,
                    },
                  )
                : t("Settings saved.")
              : null}
          </span>
        </div>
      </form>
    </div>
  );
}

function parseMinorAmount(value: string): number | null {
  if (!value.trim()) return null;
  const amount = Number(value);
  const minor = Math.round(amount * 100);
  return Number.isFinite(amount) && amount >= 0 && Number.isSafeInteger(minor) && minor <= 2_147_483_647
    ? minor
    : null;
}
