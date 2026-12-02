import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { request } from "./client";
import type {
  AuditEvent,
  AuditLogCleanup,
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
  StockAdjust,
  StockArchiveResult,
  StockConfirmStaleResult,
  StockDeleteResult,
  StockImportReportWithRates,
  StockSell,
  StockUpdate,
} from "./types";

export const queryKeys = {
  dashboard: ["dashboard"] as const,
  stock: (query: string, onlyOnline: boolean, stale: boolean, archived: boolean) =>
    ["stock", query, onlyOnline, stale, archived] as const,
  reservations: (status: string) => ["reservations", status] as const,
  reservation: (id: string) => ["reservation", id] as const,
  reliability: (id: string) => ["reservation", id, "reliability"] as const,
  settings: ["settings"] as const,
  team: ["team"] as const,
  audit: (action: string) => ["audit", action] as const,
  requests: (status: string) => ["requests", status] as const,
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

export function useStock(query: string, onlyOnline: boolean, stale = false, archived = false) {
  return useQuery({
    queryKey: queryKeys.stock(query, onlyOnline, stale, archived),
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ limit: "200" });
      if (query.trim()) params.set("query", query.trim());
      if (archived) params.set("archived", "true");
      else {
        if (onlyOnline) params.set("only_online", "true");
        if (stale) params.set("stale", "true");
      }
      return request<StaffStockList>(`/v1/staff/stock?${params.toString()}`, { signal });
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
    onSuccess: () => refreshStock(client),
  });
}

export function useConfirmStock() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      request<StaffStock>(`/v1/staff/stock/${id}/confirm`, { method: "POST" }),
    onSuccess: () => {
      refreshStock(client);
      client.invalidateQueries({ queryKey: queryKeys.dashboard });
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

export function useAdjustStock() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, delta, reason }: { id: string; delta: number; reason?: string }) =>
      request<StaffStock>(`/v1/staff/stock/${id}/adjust`, {
        method: "POST",
        body: { delta, reason: reason ?? "manual adjustment" } satisfies StockAdjust,
      }),
    onSuccess: () => refreshStock(client),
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
    onSuccess: () => refreshStock(client),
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

export function useReservations(status: string) {
  return useQuery({
    queryKey: queryKeys.reservations(status),
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ limit: "200" });
      if (status !== "ALL") params.set("status", status);
      return request<ReservationSummary[]>(`/v1/staff/reservations?${params.toString()}`, { signal });
    },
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
    mutationFn: ({ id, patch }: { id: string; patch: StaffUserUpdate }) =>
      request<StaffUser>(`/v1/staff/users/${id}`, { method: "PATCH", body: patch }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: queryKeys.team });
      client.invalidateQueries({ queryKey: ["audit"] });
    },
  });
}

export function useAudit(action: string) {
  return useQuery({
    queryKey: queryKeys.audit(action),
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ limit: "100" });
      if (action) params.set("action", action);
      return request<AuditEvent[]>(`/v1/staff/audit?${params.toString()}`, { signal });
    },
  });
}

export function useCardRequests(status: string) {
  return useQuery({
    queryKey: queryKeys.requests(status),
    queryFn: ({ signal }) => {
      const params = new URLSearchParams();
      if (status !== "ALL") params.set("status", status);
      const query = params.size ? `?${params.toString()}` : "";
      return request<StaffCardRequest[]>(`/v1/staff/card-requests${query}`, { signal });
    },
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
