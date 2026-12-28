import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { joinPages, nextOffset, PAGE_SIZE } from "../lib/paging";
import { request } from "./client";
import type {
  AuditEvent,
  AuditLogCleanup,
  Card,
  CancellationReason,
  CustomerReliability,
  CompleteIn,
  ConvertIn,
  DeclineIn,
  QuoteIn,
  StaffCardRequest,
  Dashboard,
  NotificationReadResult,
  ScryfallRefresh,
  StaffNotification,
  StaffNotificationList,
  StaffReservation,
  ReservationSummary,
  SettingsUpdate,
  StaffShop,
  StaffStock,
  StaffStockList,
  StaffUser,
  StaffUserCreate,
  StaffUserUpdate,
  StatusUpdate,
  StockArchiveResult,
  StockConfirmStaleResult,
  StockCreate,
  StockDeleteResult,
  StockImportReportWithRates,
  StockSell,
  StockUpdate,
} from "./types";

export const queryKeys = {
  dashboard: ["dashboard"] as const,
  stock: (query: string, onlyOnline: boolean, stale: boolean, archived: boolean) =>
    ["stock", query, onlyOnline, stale, archived] as const,
  reservations: (status: string, query: string) => ["reservations", status, query] as const,
  openReservations: ["reservations", "today"] as const,
  reservation: (id: string) => ["reservation", id] as const,
  reliability: (id: string) => ["reservation", id, "reliability"] as const,
  cards: (query: string) => ["cards", query] as const,
  settings: ["settings"] as const,
  team: ["team"] as const,
  audit: (action: string) => ["audit", action] as const,
  requests: (status: string) => ["requests", status] as const,
  openRequests: ["requests", "today"] as const,
  notificationsList: ["notifications", "list"] as const,
  notificationsUnread: ["notifications", "unread"] as const,
};

export function useDashboard() {
  return useQuery({
    queryKey: queryKeys.dashboard,
    queryFn: () => request<Dashboard>("/v1/staff/dashboard"),
    refetchInterval: 20_000,
  });
}

/** Every open hold and special order in one go; the menu and the Today page share it. */
export function useOpenWork() {
  const holds = useQuery({
    queryKey: queryKeys.openReservations,
    queryFn: () => request<ReservationSummary[]>("/v1/staff/reservations?status=OPEN&limit=300"),
    refetchInterval: 20_000,
  });
  const orders = useQuery({
    queryKey: queryKeys.openRequests,
    queryFn: () => request<StaffCardRequest[]>("/v1/staff/card-requests?status=OPEN&limit=300"),
    refetchInterval: 20_000,
  });
  return { holds, orders };
}

export function useStock(query: string, onlyOnline: boolean, stale = false, archived = false) {
  return useInfiniteQuery({
    queryKey: queryKeys.stock(query, onlyOnline, stale, archived),
    queryFn: async ({ pageParam, signal }) => {
      const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(pageParam) });
      if (query.trim()) params.set("query", query.trim());
      if (archived) params.set("archived", "true");
      else {
        if (onlyOnline) params.set("only_online", "true");
        if (stale) params.set("stale", "true");
      }
      return (await request<StaffStockList>(`/v1/staff/stock?${params.toString()}`, { signal })).items;
    },
    initialPageParam: 0,
    getNextPageParam: nextOffset,
    select: (data) => joinPages(data, (row) => row.stock_id),
  });
}

/** Cards in the shared catalog, whether or not this shop stocks them. */
export function useCatalogSearch(query: string) {
  return useQuery({
    queryKey: queryKeys.cards(query),
    enabled: query.length >= 2,
    queryFn: ({ signal }) =>
      request<Card[]>(`/v1/staff/cards?${new URLSearchParams({ query, limit: "20" }).toString()}`, { signal }),
  });
}

export function useCreateStock() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: StockCreate) => request<StaffStock>("/v1/staff/stock", { method: "POST", body }),
    onSuccess: () => {
      refreshStock(client);
      client.invalidateQueries({ queryKey: ["audit"] });
    },
  });
}

export function useArchiveAllStock() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => request<StockArchiveResult>("/v1/staff/stock/archive", { method: "POST" }),
    onSuccess: () => {
      refreshStock(client);
      client.invalidateQueries({ queryKey: ["audit"] });
    },
  });
}

export function useArchiveStock() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => request<StaffStock>(`/v1/staff/stock/${id}/archive`, { method: "POST" }),
    onSuccess: (row) => {
      putStock(client, row);
      client.invalidateQueries({ queryKey: ["audit"] });
    },
  });
}

export function useRestoreStock() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, quantity }: { id: string; quantity?: number }) =>
      request<StaffStock>(`/v1/staff/stock/${id}/restore`, {
        method: "POST",
        body: quantity === undefined ? undefined : { quantity },
      }),
    onSuccess: () => {
      refreshStock(client);
      client.invalidateQueries({ queryKey: ["audit"] });
    },
  });
}

export function useDeleteArchivedStock() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => request<void>(`/v1/staff/stock/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      refreshStock(client);
      client.invalidateQueries({ queryKey: ["audit"] });
    },
  });
}

export function useDeleteAllArchivedStock() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => request<StockDeleteResult>("/v1/staff/stock/archive", { method: "DELETE" }),
    onSuccess: () => {
      refreshStock(client);
      client.invalidateQueries({ queryKey: ["audit"] });
    },
  });
}

export function useUpdateStock() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: StockUpdate }) =>
      request<StaffStock>(`/v1/staff/stock/${id}`, { method: "PATCH", body: patch }),
    onSuccess: (row) => putStock(client, row),
    // A refusal usually means this page shows an old count.
    onError: () => refreshStock(client),
  });
}

export function useConfirmStock() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      request<StaffStock>(`/v1/staff/stock/${id}/confirm`, { method: "POST" }),
    onSuccess: (row) => {
      putStock(client, row);
      client.invalidateQueries({ queryKey: ["audit"] });
    },
  });
}

export function useConfirmAllStaleStock() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => request<StockConfirmStaleResult>("/v1/staff/stock/confirm-stale", { method: "POST" }),
    onSuccess: () => {
      refreshStock(client);
      client.invalidateQueries({ queryKey: queryKeys.dashboard });
      client.invalidateQueries({ queryKey: ["audit"] });
    },
  });
}

export function useSellStock() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, quantity, reason }: { id: string; quantity: number; reason?: string }) =>
      request<StaffStock>(`/v1/staff/stock/${id}/sell`, {
        method: "POST",
        body: { quantity, reason: reason ?? "in-store sale" } satisfies StockSell,
      }),
    onSuccess: (row) => putStock(client, row),
    onError: () => refreshStock(client),
  });
}

export function useImportStock() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ file, dryRun }: { file: File; dryRun: boolean }) => {
      const form = new FormData();
      form.append("file", file);
      form.append("dry_run", String(dryRun));
      return request<StockImportReportWithRates>("/v1/staff/stock/import", { method: "POST", body: form });
    },
    onSuccess: (report) => {
      if (!report.dry_run) refreshStock(client);
    },
  });
}

export function useReservations(status: string, query: string) {
  return useInfiniteQuery({
    queryKey: queryKeys.reservations(status, query),
    queryFn: ({ pageParam, signal }) => {
      const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(pageParam) });
      if (status !== "ALL") params.set("status", status);
      if (query) params.set("query", query);
      return request<ReservationSummary[]>(`/v1/staff/reservations?${params.toString()}`, { signal });
    },
    initialPageParam: 0,
    getNextPageParam: nextOffset,
    select: (data) => joinPages(data, (row) => row.id),
    refetchInterval: 20_000,
  });
}

export function useReservation(id: string | null) {
  return useQuery({
    queryKey: queryKeys.reservation(id ?? "none"),
    enabled: id !== null,
    queryFn: () => request<StaffReservation>(`/v1/staff/reservations/${id}`),
    refetchInterval: 20_000,
  });
}

export function useCustomerReliability(id: string | null) {
  return useQuery({
    queryKey: queryKeys.reliability(id ?? "none"),
    enabled: id !== null,
    queryFn: () => request<CustomerReliability>(`/v1/staff/reservations/${id}/customer-reliability`),
  });
}

export function useUpdateReservationStatus() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      status,
      reason,
      reason_code,
      note,
    }: {
      id: string;
      status: StatusUpdate["status"];
      reason?: string;
      reason_code?: CancellationReason;
      note?: string;
    }) =>
      request<StaffReservation>(`/v1/staff/reservations/${id}/status`, {
        method: "POST",
        body: {
          status,
          ...(reason ? { reason } : {}),
          ...(reason_code ? { reason_code } : {}),
          note: note ?? "",
        } satisfies StatusUpdate,
      }),
    onSuccess: () => refreshReservations(client),
  });
}

export function useCompleteReservation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: CompleteIn }) =>
      request<StaffReservation>(`/v1/staff/reservations/${id}/complete`, { method: "POST", body }),
    onSuccess: () => refreshReservations(client),
  });
}

export function useSettings() {
  return useQuery({
    queryKey: queryKeys.settings,
    queryFn: () => request<StaffShop>("/v1/staff/settings"),
  });
}

export function useUpdateSettings() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (patch: SettingsUpdate) =>
      request<StaffShop>("/v1/staff/settings", { method: "PATCH", body: patch }),
    onSuccess: (shop) => {
      client.setQueryData(queryKeys.settings, shop);
      client.invalidateQueries({ queryKey: queryKeys.dashboard });
      client.invalidateQueries({ queryKey: ["stock"] });
    },
  });
}

export function useCleanupAuditLog() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => request<AuditLogCleanup>("/v1/staff/settings/audit-cleanup", { method: "POST" }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["audit"] });
    },
  });
}

export function useRefreshScryfallPrices() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => request<ScryfallRefresh>("/v1/staff/settings/scryfall-refresh", { method: "POST" }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: queryKeys.dashboard });
      client.invalidateQueries({ queryKey: ["stock"] });
    },
  });
}

export function useTeam(enabled = true) {
  return useQuery({
    queryKey: queryKeys.team,
    enabled,
    queryFn: () => request<StaffUser[]>("/v1/staff/users"),
  });
}

export function useCreateStaff() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: StaffUserCreate) =>
      request<StaffUser>("/v1/staff/users", { method: "POST", body }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: queryKeys.team });
      client.invalidateQueries({ queryKey: ["audit"] });
    },
  });
}

export function useUpdateStaff() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: StaffUserUpdate; signInAgain?: () => Promise<void> }) =>
      request<StaffUser>(`/v1/staff/users/${id}`, { method: "PATCH", body: patch }),
    onSuccess: async (_person, { signInAgain }) => {
      // A new password ends every sign-in made with the old one, this one too.
      await signInAgain?.();
      client.invalidateQueries({ queryKey: queryKeys.team });
      client.invalidateQueries({ queryKey: ["audit"] });
    },
  });
}

export function useAudit(action: string) {
  return useInfiniteQuery({
    queryKey: queryKeys.audit(action),
    queryFn: ({ pageParam, signal }) => {
      const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(pageParam) });
      if (action) params.set("action", action);
      return request<AuditEvent[]>(`/v1/staff/audit?${params.toString()}`, { signal });
    },
    initialPageParam: 0,
    getNextPageParam: nextOffset,
    select: (data) => joinPages(data, (row) => row.id),
  });
}

export function useCardRequests(status: string) {
  return useInfiniteQuery({
    queryKey: queryKeys.requests(status),
    queryFn: ({ pageParam, signal }) => {
      const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(pageParam) });
      if (status !== "ALL") params.set("status", status);
      return request<StaffCardRequest[]>(`/v1/staff/card-requests?${params.toString()}`, { signal });
    },
    initialPageParam: 0,
    getNextPageParam: nextOffset,
    select: (data) => joinPages(data, (row) => row.id),
    refetchInterval: 20_000,
  });
}

export function useStaffNotifications() {
  return useInfiniteQuery({
    queryKey: queryKeys.notificationsList,
    queryFn: ({ pageParam, signal }) => {
      const params = new URLSearchParams({ limit: "50" });
      if (pageParam) params.set("cursor", pageParam);
      return request<StaffNotificationList>(`/v1/staff/notifications?${params.toString()}`, { signal });
    },
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
    refetchInterval: 20_000,
  });
}

export function useStaffUnreadCount() {
  return useQuery({
    queryKey: queryKeys.notificationsUnread,
    queryFn: () => request<StaffNotificationList>("/v1/staff/notifications?limit=1"),
    select: (data) => data.unread_count,
    refetchInterval: 20_000,
  });
}

export function useMarkNotificationRead() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      request<StaffNotification>(`/v1/staff/notifications/${id}/read`, { method: "POST" }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["notifications"] }),
  });
}

export function useMarkAllNotificationsRead() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () =>
      request<NotificationReadResult>("/v1/staff/notifications/read-all", { method: "POST" }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["notifications"] }),
  });
}

export function useQuoteCardRequest() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: QuoteIn }) =>
      request<StaffCardRequest>(`/v1/staff/card-requests/${id}/quote`, { method: "POST", body }),
    onSuccess: () => refreshRequests(client),
  });
}

export function useDeclineCardRequest() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: DeclineIn }) =>
      request<StaffCardRequest>(`/v1/staff/card-requests/${id}/decline`, { method: "POST", body }),
    onSuccess: () => refreshRequests(client),
  });
}

export function useConvertCardRequest() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: ConvertIn }) =>
      request<StaffCardRequest>(`/v1/staff/card-requests/${id}/convert`, { method: "POST", body }),
    onSuccess: () => refreshRequests(client),
  });
}

function refreshRequests(client: ReturnType<typeof useQueryClient>) {
  client.invalidateQueries({ queryKey: ["requests"] });
  client.invalidateQueries({ queryKey: queryKeys.dashboard });
  client.invalidateQueries({ queryKey: ["audit"] });
  client.invalidateQueries({ queryKey: ["stock"] });
}

/**
 * Puts one changed row into the loaded stock lists. Asking for the lists again
 * would load every page and could move the row away from under the cursor.
 */
function putStock(client: ReturnType<typeof useQueryClient>, row: StaffStock) {
  client.setQueriesData<InfiniteData<StaffStock[]>>({ queryKey: ["stock"] }, (data) => {
    if (!data?.pages) return data;
    const pages = data.pages.map((page) =>
      page.flatMap((item) => {
        if (item.stock_id !== row.stock_id) return [item];
        if (Boolean(item.archived_at) !== Boolean(row.archived_at)) return [];
        // A single row comes without these two counts.
        return [{ ...row, sold_30d: item.sold_30d, restock_waiting: item.restock_waiting }];
      }),
    );
    return { ...data, pages };
  });
  client.invalidateQueries({ queryKey: queryKeys.dashboard });
  // Into or out of the archive: the lists that did not have the row are old now.
  if (row.archived_at) client.invalidateQueries({ queryKey: ["stock"], refetchType: "none" });
}

function refreshStock(client: ReturnType<typeof useQueryClient>) {
  client.invalidateQueries({ queryKey: ["stock"] });
  client.invalidateQueries({ queryKey: queryKeys.dashboard });
}

function refreshReservations(client: ReturnType<typeof useQueryClient>) {
  client.invalidateQueries({ queryKey: ["reservations"] });
  client.invalidateQueries({ queryKey: ["reservation"] });
  client.invalidateQueries({ queryKey: queryKeys.dashboard });
  client.invalidateQueries({ queryKey: ["stock"] });
}
