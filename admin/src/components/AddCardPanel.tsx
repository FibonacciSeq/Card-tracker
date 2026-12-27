import { useState, type FormEvent } from "react";
import { ApiError } from "../api/client";
import { useCatalogSearch, useCreateStock, useSettings } from "../api/queries";
import type { Card, Condition, Finish } from "../api/types";
import { useDebounced } from "../lib/useDebounced";
import { useLocale } from "../state/localeContext";

const FINISHES: { value: Finish; label: string }[] = [
  { value: "nonfoil", label: "Nonfoil" },
  { value: "foil", label: "Foil" },
  { value: "etched", label: "Etched" },
];
const CONDITIONS: Condition[] = ["NM", "LP", "MP", "HP", "DMG"];
const LANGUAGES = ["en", "de", "fr", "it", "es", "pt", "ja", "ko", "ru", "zhs", "zht"];

function printing(card: Card): string {
  return `${card.set_name || card.set_code.toUpperCase()} · ${card.set_code.toUpperCase()} #${card.collector_number}`;
}

/** Adds one card from the shared catalog to this shop's stock. */
export function AddCardPanel({ onClose }: { onClose: () => void }) {
  const { t } = useLocale();
  const [search, setSearch] = useState("");
  const query = useDebounced(search.trim());
  const cards = useCatalogSearch(query);
  const currency = useSettings().data?.currency;
  const create = useCreateStock();

  const [card, setCard] = useState<Card | null>(null);
  const [finish, setFinish] = useState<Finish>("nonfoil");
  const [condition, setCondition] = useState<Condition>("NM");
  const [language, setLanguage] = useState("en");
  const [quantity, setQuantity] = useState("1");
  const [price, setPrice] = useState("");
  const [online, setOnline] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const count = Number(quantity);
  const priceMinor = Math.round(Number(price.replace(",", ".")) * 100);
  const valid =
    Number.isInteger(count) && count > 0 && price.trim() !== "" && Number.isFinite(priceMinor) && priceMinor > 0;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!card || !valid) return;
    create.mutate(
      {
        card_id: card.id,
        finish,
        condition,
        language,
        quantity: count,
        price_minor: priceMinor,
        is_online: online,
      },
      {
        onSuccess: () => {
          setNotice(t("Added {count} × {name}.", { count, name: card.name }));
          setCard(null);
          setSearch("");
          setQuantity("1");
          setPrice("");
        },
      },
    );
  }

  return (
    <section className="card import-panel" aria-labelledby="add-card-title" data-testid="add-card-panel">
      <div className="import-panel__header">
        <div>
          <h2 id="add-card-title">{t("Add a card")}</h2>
          <p className="muted small">{t("Find the exact printing, then set the count and price.")}</p>
        </div>
        <button type="button" className="btn btn--ghost btn--small" onClick={onClose}>
          {t("Close")}
        </button>
      </div>

      {notice ? (
        <p className="alert alert--success" role="status" data-testid="add-card-notice">
          {notice}
        </p>
      ) : null}
      {create.error ? (
        <p className="alert alert--error" role="alert">
          {create.error instanceof ApiError ? t(create.error.message) : String(create.error)}
        </p>
      ) : null}

      {card ? (
        <form className="add-card__form" onSubmit={submit}>
          <div className="add-card__chosen">
            <div>
              <strong>{card.name}</strong>
              <div className="muted small">{printing(card)}</div>
            </div>
            <button
              type="button"
              className="btn btn--small"
              onClick={() => {
                create.reset();
                setCard(null);
              }}
            >
              {t("Change card")}
            </button>
          </div>
          <div className="add-card__fields">
            <label className="field">
              <span>{t("Finish")}</span>
              <select value={finish} onChange={(event) => setFinish(event.target.value as Finish)}>
                {FINISHES.map((option) => (
                  <option key={option.value} value={option.value}>
                    {t(option.label)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>{t("Condition")}</span>
              <select value={condition} onChange={(event) => setCondition(event.target.value as Condition)}>
                {CONDITIONS.map((option) => (
                  <option key={option}>{option}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>{t("Language")}</span>
              <select value={language} onChange={(event) => setLanguage(event.target.value)}>
                {LANGUAGES.map((option) => (
                  <option key={option} value={option}>
                    {option.toUpperCase()}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>{t("Quantity")}</span>
              <input
                type="number"
                min={1}
                step={1}
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
              />
            </label>
            <label className="field">
              <span>{currency ? t("Price ({currency})", { currency }) : t("Price")}</span>
              <input inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)} />
            </label>
          </div>
          <label className="checkbox">
            <input type="checkbox" checked={online} onChange={(event) => setOnline(event.target.checked)} />
            {t("Show in the customer app")}
          </label>
          <div>
            <button type="submit" className="btn btn--primary" disabled={!valid || create.isPending}>
              {create.isPending ? t("Adding…") : t("Add to stock")}
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="field">
            <label htmlFor="add-card-search">{t("Find a card")}</label>
            <input
              id="add-card-search"
              type="search"
              autoFocus
              placeholder={t("Card name, set, or collector number")}
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setNotice(null);
              }}
            />
          </div>
          {cards.error ? (
            <p className="alert alert--error" role="alert">
              {cards.error instanceof ApiError ? t(cards.error.message) : String(cards.error)}
            </p>
          ) : null}
          {cards.isFetching ? <p className="muted small">{t("Searching…")}</p> : null}
          {query.length >= 2 && cards.data?.length === 0 ? (
            <p className="muted small" role="status">
              {t("This card is not in the catalog yet. A CSV import adds new cards to it.")}
            </p>
          ) : null}
          {query.length >= 2 && cards.data?.length ? (
            <ul className="add-card__results">
              {cards.data.map((result) => (
                <li key={result.id}>
                  <button type="button" onClick={() => setCard(result)} data-testid="add-card-result">
                    <strong>{result.name}</strong>
                    <span className="muted small">{printing(result)}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      )}
    </section>
  );
}
