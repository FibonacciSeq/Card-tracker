import { useState } from "react";
import type { SettingsUpdate, StaffShop } from "../../api/types";
import { SaveBar } from "../../components/SaveBar";
import { useLocale } from "../../state/localeContext";
import { useSaveSettings } from "../../state/useSaveSettings";

const asText = (value: unknown, fallback = "") => (typeof value === "string" ? value : fallback);

export function ShopPageTopic({ shop }: { shop: StaffShop }) {
  const { t } = useLocale();
  const settings = useSaveSettings();
  const colors = shop.colors ?? {};
  const contact = shop.contact ?? {};
  const [form, setForm] = useState({
    name: shop.brand_name ?? shop.name,
    logo: shop.logo_url ?? "",
    primary: asText(colors.primary, "#1e6a57"),
    accent: asText(colors.accent, "#c76b2b"),
    email: asText(contact.email),
    phone: asText(contact.phone),
    address: asText(contact.address),
    showAddress: shop.show_address,
    payment: shop.payment_instructions,
    listed: shop.directory_opt_in,
  });
  const [recolored, setRecolored] = useState(false);

  function edit(next: Partial<typeof form>) {
    settings.edited();
    setForm((current) => ({ ...current, ...next }));
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const patch: SettingsUpdate = {
      brand_name: form.name.trim() || null,
      logo_url: form.logo.trim() || null,
      contact: { ...contact, email: form.email.trim(), phone: form.phone.trim(), address: form.address.trim() },
      show_address: form.showAddress,
      payment_instructions: form.payment,
      directory_opt_in: form.listed,
    };
    // A shop that never chose colours keeps the app's own.
    if (recolored) patch.colors = { ...colors, primary: form.primary, accent: form.accent };
    settings.save(patch);
  }

  return (
    <form className="form" onSubmit={submit} data-testid="settings-shop">
      <header>
        <h2>{t("Shop page")}</h2>
        <p className="muted">{t("What customers see about your shop in the app.")}</p>
      </header>
      <fieldset className="form plain" disabled={settings.locked}>
        <div className="fields">
          <div className="field">
            <label htmlFor="shop-name">{t("Shop name")}</label>
            <input id="shop-name" value={form.name} maxLength={200} onChange={(e) => edit({ name: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="shop-logo">{t("Link to your logo")}</label>
            <input
              id="shop-logo"
              type="url"
              value={form.logo}
              placeholder="https://"
              onChange={(e) => edit({ logo: e.target.value })}
            />
          </div>
        </div>
        <div className="row">
          <label className="field">
            <span>{t("Main colour")}</span>
            <input
              type="color"
              value={form.primary}
              onChange={(e) => {
                setRecolored(true);
                edit({ primary: e.target.value });
              }}
            />
          </label>
          <label className="field">
            <span>{t("Second colour")}</span>
            <input
              type="color"
              value={form.accent}
              onChange={(e) => {
                setRecolored(true);
                edit({ accent: e.target.value });
              }}
            />
          </label>
        </div>
        <div className="field">
          <label htmlFor="shop-payment">{t("How customers pay")}</label>
          <textarea
            id="shop-payment"
            maxLength={4000}
            value={form.payment}
            placeholder={t("Pay in the shop by card or cash when you collect.")}
            onChange={(e) => edit({ payment: e.target.value })}
          />
        </div>
        <h3 className="rule">{t("Contact")}</h3>
        <div className="fields">
          <div className="field">
            <label htmlFor="shop-email">{t("Email")}</label>
            <input id="shop-email" type="email" value={form.email} onChange={(e) => edit({ email: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="shop-phone">{t("Phone")}</label>
            <input id="shop-phone" type="tel" value={form.phone} onChange={(e) => edit({ phone: e.target.value })} />
          </div>
        </div>
        <div className="field">
          <label htmlFor="shop-address">{t("Address")}</label>
          <input id="shop-address" value={form.address} onChange={(e) => edit({ address: e.target.value })} />
        </div>
        <label className="switch">
          <input
            type="checkbox"
            checked={form.showAddress}
            onChange={(e) => edit({ showAddress: e.target.checked })}
          />
          {t("Show the address to customers")}
        </label>
        <label className="switch">
          <input type="checkbox" checked={form.listed} onChange={(e) => edit({ listed: e.target.checked })} />
          {t("Let new customers find this shop in the app")}
        </label>
      </fieldset>
      <SaveBar
        label={t("Save shop page")}
        disabled={settings.locked}
        busy={settings.busy}
        saved={settings.saved ? t("Saved.") : null}
        error={settings.error}
      />
      <p className="hint">
        {t("Shop address in links: {slug}. Currency: {currency}. Time zone: {timezone}.", {
          slug: shop.slug,
          currency: shop.currency,
          timezone: shop.timezone.replace(/_/g, " "),
        })}
      </p>
    </form>
  );
}
