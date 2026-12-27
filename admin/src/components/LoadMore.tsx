import { useLocale } from "../state/localeContext";

/** The button under a long list that brings in its next page. */
export function LoadMore({
  list,
}: {
  list: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown };
}) {
  const { t } = useLocale();
  if (!list.hasNextPage) return null;
  return (
    <div className="load-more">
      <button
        type="button"
        className="btn"
        disabled={list.isFetchingNextPage}
        onClick={() => void list.fetchNextPage()}
        data-testid="load-more"
      >
        {list.isFetchingNextPage ? t("Loading…") : t("Load more")}
      </button>
    </div>
  );
}
