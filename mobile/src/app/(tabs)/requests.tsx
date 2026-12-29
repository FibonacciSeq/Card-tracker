import { useRouter } from "expo-router";

import { useMyCardRequests } from "../../api/queries";
import { Grid } from "../../components/Columns";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState, LoadingState } from "../../components/LoadingState";
import { Page, PageIntro } from "../../components/Page";
import { RequestCard } from "../../components/RequestCard";
import { mergeCardRequests } from "../../lib/accountMerge";
import { useAuth } from "../../state/auth";
import { useLocale } from "../../state/locale";
import { useSpecialOrders } from "../../state/specialOrders";

export default function RequestsScreen() {
  const router = useRouter();
  const { isAuthenticated, token } = useAuth();
  const { t } = useLocale();
  const { hydrated, requests } = useSpecialOrders();
  const accountRequests = useMyCardRequests(token);
  const allRequests = mergeCardRequests(
    isAuthenticated ? (accountRequests.data?.items ?? []) : [],
    isAuthenticated ? [] : requests,
  );

  if (!hydrated || (token && accountRequests.isLoading)) {
    return <LoadingState label={t("Loading special orders…")} />;
  }

  // An empty page would say that there are none.
  if (isAuthenticated && accountRequests.isError && !accountRequests.data) {
    return (
      <ErrorState
        message={t("We could not load your special orders. Check your connection and try again.")}
        onRetry={() => void accountRequests.refetch()}
      />
    );
  }

  return (
    <Page>
      {allRequests.length === 0 ? (
        <EmptyState
          icon="sparkles-outline"
          title={t("No special orders yet")}
          body={t("Can't find a card? Open a shop and choose “Request a special order”. The shop looks for it and sends you a quote before anything is reserved.")}
          actionLabel={t("Browse shops")}
          onAction={() => router.replace("/")}
        />
      ) : (
        <>
          <PageIntro>
            {t("Cards you asked shops to find. Open a shop to ask for another one.")}
          </PageIntro>
          <Grid>
            {allRequests.map((request) => (
              <RequestCard
                key={request.id}
                request={request}
                onPress={() => router.push(`/requests/${request.id}`)}
              />
            ))}
          </Grid>
        </>
      )}
    </Page>
  );
}
