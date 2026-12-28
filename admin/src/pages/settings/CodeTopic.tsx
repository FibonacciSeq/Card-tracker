import { QRCodeCanvas } from "qrcode.react";
import { useRef } from "react";
import type { StaffShop } from "../../api/types";
import { Toast } from "../../components/Toast";
import { useLocale } from "../../state/localeContext";
import { useToast } from "../../state/useToast";

const PUBLIC_BASE = (
  import.meta.env.VITE_PUBLIC_APP_BASE_URL ??
  import.meta.env.VITE_APP_BASE_URL ??
  "https://app.cardtracker.local"
).replace(/\/+$/, "");

const STORES = [
  { name: "App Store", url: import.meta.env.VITE_APP_STORE_URL },
  { name: "Google Play", url: import.meta.env.VITE_PLAY_STORE_URL },
].filter((store) => store.url);

export function CodeTopic({ shop }: { shop: StaffShop }) {
  const { t } = useLocale();
  const { toast, say } = useToast();
  const canvas = useRef<HTMLCanvasElement>(null);
  const link = `${PUBLIC_BASE}/shop/${encodeURIComponent(shop.slug)}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      say(t("Link copied."));
    } catch {
      say(t("The link could not be copied. Select it and copy it by hand."), true);
    }
  }

  function download() {
    canvas.current?.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${shop.slug}-cardtracker-qr.png`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, "image/png");
  }

  return (
    <div className="form" data-testid="shop-qr-panel">
      <header>
        <h2>{t("Shop code")}</h2>
        <p className="muted">{t("Print it and put it on the counter. Customers scan it to open your shop.")}</p>
      </header>
      <div className="qr">
        <div className="qr__code">
          <QRCodeCanvas
            ref={canvas}
            value={link}
            // Large enough to print sharply; the page shows it small.
            size={1000}
            style={{ width: 200, height: 200 }}
            marginSize={4}
            level="M"
            bgColor="#ffffff"
            fgColor="#1b211d"
            title={t("QR code that opens {shop}", { shop: shop.brand_name ?? shop.name })}
          />
        </div>
        <div className="stack grow">
          <p className="link-text">{link}</p>
          <div className="row">
            <button type="button" className="btn btn--primary" onClick={download}>
              {t("Download picture")}
            </button>
            <button type="button" className="btn" onClick={() => void copy()}>
              {t("Copy link")}
            </button>
          </div>
          {STORES.length > 0 ? (
            <p className="row">
              {STORES.map((store) => (
                <a key={store.name} href={store.url} target="_blank" rel="noreferrer">
                  {store.name}
                </a>
              ))}
            </p>
          ) : null}
        </div>
      </div>
      <Toast toast={toast} />
    </div>
  );
}
