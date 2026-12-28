import { useRouter } from "expo-router";

import { EmptyState } from "../components/EmptyState";
import { Page } from "../components/Page";
import { useLocale } from "../state/locale";

export default function NotFoundScreen() {
  const router = useRouter();
  const { t } = useLocale();
  return (
    <Page>
      <EmptyState
        icon="compass-outline"
        title={t("This page does not exist")}
        body={t("The link may be old or mistyped. You can start again from the home page.")}
        actionLabel={t("Go home")}
        onAction={() => router.replace("/")}
      />
    </Page>
  );
}
