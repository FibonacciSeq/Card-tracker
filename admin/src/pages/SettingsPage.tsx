import type { ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useSettings, useTeam } from "../api/queries";
import { useAuth } from "../auth/context";
import { Icon } from "../components/Icon";
import { ErrorNote } from "../components/Notice";
import { TwoPane } from "../components/TwoPane";
import { currencyName } from "../lib/currencies";
import { describeShopStatus } from "../lib/shopStatus";
import { useLocale } from "../state/localeContext";
import { useDateText } from "../state/useDateText";
import { useNow } from "../state/useNow";
import { ActivityTopic } from "./settings/ActivityTopic";
import { CodeTopic } from "./settings/CodeTopic";
import { CurrencyTopic } from "./settings/CurrencyTopic";
import { DeviceTopic } from "./settings/DeviceTopic";
import { HoldsTopic } from "./settings/HoldsTopic";
import { HoursTopic } from "./settings/HoursTopic";
import { PricesTopic } from "./settings/PricesTopic";
import { ShopPageTopic } from "./settings/ShopPageTopic";
import { TeamTopic } from "./settings/TeamTopic";

type Topic = { id: string; title: string; hint: string; body: ReactNode };

export function SettingsPage() {
  const { t } = useLocale();
  const { clock } = useDateText();
  const now = useNow();
  const { session, signOut } = useAuth();
  const isOwner = session?.me.role === "owner";
  const { data: shop, error } = useSettings();
  const team = useTeam(isOwner);
  const [params, setParams] = useSearchParams();
  const asked = params.get("topic");

  const topics: Topic[] = [];
  if (shop) {
    topics.push(
      {
        id: "shop",
        title: t("Shop page"),
        hint: t("Name, logo, contact"),
        body: <ShopPageTopic shop={shop} />,
      },
      {
        id: "hours",
        title: t("Opening hours"),
        hint: shop.hours ? describeShopStatus(shop.hours, shop.timezone, now, clock, t) : t("Not set yet"),
        body: <HoursTopic shop={shop} />,
      },
      {
        id: "holds",
        title: t("Holds and orders"),
        hint: t("Customers have {count} {count|hour|hours}", { count: shop.hold_hours }),
        body: <HoldsTopic shop={shop} />,
      },
      {
        id: "currency",
        title: t("Currency"),
        hint: currencyName(shop.currency),
        body: <CurrencyTopic shop={shop} />,
      },
      {
        id: "prices",
        title: t("Prices and archive"),
        hint: shop.scryfall_pricing_enabled ? t("Prices follow Scryfall") : t("You set the prices"),
        body: <PricesTopic shop={shop} />,
      },
      {
        id: "code",
        title: t("Shop code"),
        hint: t("Print it for your counter"),
        body: <CodeTopic shop={shop} />,
      },
    );
  }
  topics.push({
    id: "team",
    title: t("Team"),
    hint: team.data
      ? t("{count} {count|person|people}", { count: team.data.length })
      : t("Who can sign in"),
    body: <TeamTopic />,
  });
  if (shop) {
    topics.push({
      id: "activity",
      title: t("Activity"),
      hint: t("Who changed what"),
      body: <ActivityTopic shop={shop} />,
    });
  }
  topics.push({
    id: "device",
    title: t("This device"),
    hint: t("Colours and time"),
    body: <DeviceTopic />,
  });

  const topic = topics.find((item) => item.id === (asked ?? "shop"));

  return (
    <TwoPane
      kind="settings"
      detailLabel={topic?.title ?? t("Settings")}
      opened={asked !== null}
      backLabel={t("Settings")}
      onBack={() => setParams({})}
      list={
        <div className="stack">
          <header className="heading">
            <h1>{t("Settings")}</h1>
          </header>
          <ErrorNote error={error} />
          <nav aria-label={t("Settings")}>
            <ul className="sections">
              {topics.map((item) => (
                <li key={item.id}>
                  <Link to={`/settings?topic=${item.id}`} aria-current={item === topic ? "page" : undefined}>
                    <span>
                      <strong>{item.title}</strong>
                      <small>{item.hint}</small>
                    </span>
                    <Icon name="forward" size={18} />
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <p>
            <button type="button" className="btn btn--plain btn--calm sign-out" onClick={signOut}>
              {t("Sign out")}
            </button>
          </p>
        </div>
      }
      detail={
        topic ? (
          <div key={topic.id} className="panel panel--wide">
            {topic.body}
          </div>
        ) : null
      }
    />
  );
}
