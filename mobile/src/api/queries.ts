import { useEffect, useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";

import {
  getCardRequest,
  getFacets,
  getMyCardRequest,
  getMyCardRequests,
  getMyNotifications,
  getMyPushTokens,
  getMyReservation,
  getMyReservations,
  getMyRestockAlerts,
  getReservation,
  getShop,
  getShops,
  getStock,
  getStockItem,
} from "./client";
import { ACCOUNT_QUERY_ROOT } from "../lib/accountCache";
import { waitingAlerts } from "../lib/accountMerge";
import { normalizeStockFilters } from "../lib/stockFilters";
import type { StockFilters, StockSort } from "./types";

export const queryKeys = {
  shops: (search: string) => ["shops", search] as const,
  shop: (slug: string) => ["shop", slug] as const,
  stock: (
    slug: string,
    search: string,
    sort: StockSort,
    availableOnly: boolean,
    filters: StockFilters = {},
  ) => ["stock", slug, search, sort, availableOnly, normalizeStockFilters(filters)] as const,
  facets: (slug: string) => ["facets", slug] as const,
  stockItem: (slug: string, stockId: string) => ["stock-item", slug, stockId] as const,
  reservation: (id: string) => ["reservation", id] as const,
  cardRequest: (id: string) => ["card-request", id] as const,
};

export const accountKeys = {
  all: [ACCOUNT_QUERY_ROOT] as const,
  reservations: [ACCOUNT_QUERY_ROOT, "reservations"] as const,
  reservation: (id: string) => [ACCOUNT_QUERY_ROOT, "reservation", id] as const,
  cardRequests: [ACCOUNT_QUERY_ROOT, "card-requests"] as const,
  cardRequest: (id: string) => [ACCOUNT_QUERY_ROOT, "card-request", id] as const,
  restockAlerts: [ACCOUNT_QUERY_ROOT, "restock-alerts"] as const,
  notifications: [ACCOUNT_QUERY_ROOT, "notifications"] as const,
  pushTokens: [ACCOUNT_QUERY_ROOT, "push-tokens"] as const,
};

export function useShops(search: string) {
  return useQuery({
    queryKey: queryKeys.shops(search),
    queryFn: ({ signal }) => getShops(search, signal),
    staleTime: 30_000,
  });
}

export function useShop(slug: string) {
  return useQuery({
    queryKey: queryKeys.shop(slug),
    queryFn: ({ signal }) => getShop(slug, signal),
    enabled: Boolean(slug),
    staleTime: 60_000,
  });
}

export function useStock(
  slug: string,
  search: string,
  sort: StockSort,
  availableOnly: boolean,
  filters: StockFilters = {},
) {
  const normalized = normalizeStockFilters(filters);
  return useInfiniteQuery({
    queryKey: queryKeys.stock(slug, search, sort, availableOnly, normalized),
    queryFn: ({ pageParam, signal }) =>
      getStock(
        slug,
        { ...normalized, query: search, sort, availableOnly, cursor: pageParam },
        signal,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.next_cursor,
    enabled: Boolean(slug),
    staleTime: 15_000,
  });
}

export function useFacets(slug: string) {
  return useQuery({
    queryKey: queryKeys.facets(slug),
    queryFn: ({ signal }) => getFacets(slug, signal),
    enabled: Boolean(slug),
    staleTime: 5 * 60_000,
  });
}

export function useStockItem(slug: string, stockId: string) {
  return useQuery({
    queryKey: queryKeys.stockItem(slug, stockId),
    queryFn: ({ signal }) => getStockItem(slug, stockId, signal),
    enabled: Boolean(slug && stockId),
    staleTime: 15_000,
    retry: (count, error) => {
      const status = (error as { status?: number }).status;
      return status !== 404 && count < 1;
    },
  });
}

export function useGuestReservation(
  id: string,
  slug: string,
  token: string | null,
) {
  return useQuery({
    queryKey: [...queryKeys.reservation(id), token],
    queryFn: ({ signal }) => getReservation(id, slug, token ?? "", signal),
    enabled: Boolean(id && slug && token),
    retry: (count, error) => {
      const status = (error as { status?: number }).status;
      return status !== 403 && count < 1;
    },
  });
}

export function useGuestCardRequest(
  id: string,
  slug: string,
  token: string | null,
) {
  return useQuery({
    queryKey: [...queryKeys.cardRequest(id), token],
    queryFn: ({ signal }) => getCardRequest(id, slug, token ?? "", signal),
    enabled: Boolean(id && slug && token),
    retry: (count, error) => {
      const status = (error as { status?: number }).status;
      return status !== 403 && status !== 404 && count < 1;
    },
  });
}

export function useMyReservations(token: string | null) {
  return useQuery({
    queryKey: accountKeys.reservations,
    queryFn: () => getMyReservations(token ?? ""),
    enabled: Boolean(token),
    retry: false,
  });
}

export function useMyReservation(id: string, token: string | null) {
  return useQuery({
    queryKey: accountKeys.reservation(id),
    queryFn: () => getMyReservation(id, token ?? ""),
    enabled: Boolean(id && token),
    retry: false,
  });
}

export function useMyCardRequests(token: string | null) {
  return useQuery({
    queryKey: accountKeys.cardRequests,
    queryFn: () => getMyCardRequests(token ?? ""),
    enabled: Boolean(token),
    retry: false,
  });
}

export function useMyCardRequest(id: string, token: string | null) {
  return useQuery({
    queryKey: accountKeys.cardRequest(id),
    queryFn: () => getMyCardRequest(id, token ?? ""),
    enabled: Boolean(id && token),
    retry: false,
  });
}

export function useMyRestockAlerts(token: string | null) {
  return useQuery({
    queryKey: accountKeys.restockAlerts,
    queryFn: () => getMyRestockAlerts(token ?? ""),
    // An alert is sent once, so one that was sent is no longer waiting.
    select: waitingAlerts,
    enabled: Boolean(token),
    retry: false,
  });
}

export function useMyNotifications(token: string | null) {
  return useInfiniteQuery({
    queryKey: accountKeys.notifications,
    queryFn: ({ pageParam }) => getMyNotifications(token ?? "", pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.next_cursor,
    enabled: Boolean(token),
    retry: false,
  });
}

export function useMyPushTokens(token: string | null) {
  return useQuery({
    queryKey: accountKeys.pushTokens,
    queryFn: () => getMyPushTokens(token ?? ""),
    enabled: Boolean(token),
    retry: false,
  });
}

export function useDebouncedValue<T>(value: T, delay = 350): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [delay, value]);
  return debounced;
}
