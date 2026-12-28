import { useState, type FormEvent } from "react";
import { useCatalogSearch, useCreateStock, useSettings } from "../api/queries";
import type { Card, Condition, Finish } from "../api/types";
import { toMinor } from "../lib/price";
import { useDebounced } from "../lib/useDebounced";
import { useLocale } from "../state/localeContext";
import { MoneyInput } from "./MoneyInput";
import { ErrorNote } from "./Notice";
import { Stepper } from "./Stepper";
import { Thumb } from "./Thumb";

const FINISHES: { value: Finish; label: string }[] = [
  { value: "nonfoil", label: "Nonfoil" },
  { value: "foil", label: "Foil" },
  { value: "etched", label: "Etched" },
];
const CONDITIONS: { value: Condition; label: string }[] = [
  { value: "NM", label: "Near mint" },
  { value: "LP", label: "Lightly played" },
  { value: "MP", label: "Moderately played" },
  { value: "HP", label: "Heavily played" },
  { value: "DMG", label: "Damaged" },
];
const LANGUAGES = ["en", "de", "fr", "it", "es", "pt", "ja", "ko", "ru", "zhs", "zht"];

function printing(card: Card): string {
  return `${card.set_name || card.set_code.toUpperCase()}, ${card.set_code.toUpperCase()} ${card.collector_number}`;
}

/** Adds one card from the shared catalog to this shop's stock. */
export function AddCardPanel({ onClose, onAdded }: { onClose: () => void; onAdded: (text: string) => void }) {
  const { t } = useLocale();
  const [search, setSearch] = useState("");
  const query = useDebounced(search.trim());
  const cards = useCatalogSearch(query);
  const { data: shop } = useSettings();
  const currency = shop?.currency ?? "";
  const create = useCreateStock();

  const [card, setCard] = useState<Card | null>(null);
  const [finish, setFinish] = useState<Finish>("nonfoil");
  const [condition, setCondition] = useState<Condition>("NM");
  const [language, setLanguage] = useState("en");
  const [quantity, setQuantity] = useState(1);
  const [price, setPrice] = useState("");
  const [keepPrice, setKeepPrice] = useState(true);
  const [online, setOnline] = useState(true);
  const minor = toMinor(price);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!card || !minor) return;
    create.mutate(
      {
        card_id: card.id,
        finish,
        condition,
        language,
        quantity,
        price_minor: minor,
        keep_price: shop?.scryfall_pricing_enabled ? keepPrice : undefined,
        is_online: online,
      },
      {
        onSuccess: () => {
          onAdded(t("Added {count} {count|copy|copies} of {name}.", { count: quantity, name: card.name }));
          setCard(null);
          setSearch("");
          setQuantity(1);
          setPrice("");
        },
      },
    );
  }

  return (
    <section className="panel stack" aria-labelledby="add-card-title" data-testid="add-card-panel">
      <header className="row row--apart">
        <h2 id="add-card-title">{t("Add a card")}</h2>
        <button type="button" className="btn btn--plain" onClick={onClose}>
          {t("Close")}
        </button>
      </header>

      {card ? (
        <form className="form" onSubmit={submit}>
          <div className="card-top">
            <Thumb name={card.name} src={card.image_small} large={card.image_normal} width={92} />
            <div>
              <h3 className="lead">{card.name}</h3>
              <p className="muted">{printing(card)}</p>
              <button
                type="button"
                className="btn btn--plain"
                onClick={() => {
                  create.reset();
                  setCard(null);
                }}
              >
                {t("Another card")}
              </button>
            </div>
          </div>
          <div className="fields fields--short">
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
                  <option key={option.value} value={option.value}>
                    {t(option.label)}
                  </option>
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
          </div>
          <div className="setting-row">
            <strong>{t("Copies")}</strong>
            <Stepper label={t("Copies")} value={quantity} min={1} onChange={setQuantity} />
          </div>
          <div className="setting-row">
            <label htmlFor="add-price">
              <strong>{t("Price for one copy")}</strong>
            </label>
            <MoneyInput id="add-price" currency={currency} value={price} onChange={setPrice} />
          </div>
          {shop?.scryfall_pricing_enabled ? (
            <label className="switch switch--end">
              {t("Keep my price")}
              <input type="checkbox" checked={keepPrice} onChange={(event) => setKeepPrice(event.target.checked)} />
            </label>
          ) : null}
          <label className="switch switch--end">
            {t("Shown in the app")}
            <input type="checkbox" checked={online} onChange={(event) => setOnline(event.target.checked)} />
          </label>
          <ErrorNote error={create.error} />
          <button type="submit" className="btn btn--primary btn--large" disabled={!minor || create.isPending}>
            {t("Add to stock")}
          </button>
        </form>
      ) : (
        <>
          <div className="field">
            <label htmlFor="add-card-search">{t("Which card?")}</label>
            <input
              id="add-card-search"
              type="search"
              autoFocus
              placeholder={t("Card name, set or number")}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <ErrorNote error={cards.error} />
          {query.length < 2 ? (
            <p className="muted">{t("Find the exact printing, then set the copies and the price.")}</p>
          ) : cards.isPending ? (
            <p className="muted">{t("Searching…")}</p>
          ) : cards.data?.length === 0 ? (
            <p className="muted" role="status">
              {t("We don’t know this card yet. Import it in a list, and it is added.")}
            </p>
          ) : null}
          {query.length >= 2 && cards.data?.length ? (
            <ul className="results">
              {cards.data.map((result) => (
                <li key={result.id}>
                  <button type="button" onClick={() => setCard(result)} data-testid="add-card-result">
                    <Thumb name={result.name} src={result.image_small} large={result.image_normal} width={36} inButton />
                    <span>
                      <strong>{result.name}</strong>
                      <small className="muted">{printing(result)}</small>
                    </span>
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
