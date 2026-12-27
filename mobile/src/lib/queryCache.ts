import AsyncStorage from "@react-native-async-storage/async-storage";
import type { QueryClient } from "@tanstack/react-query";

export const QUERY_CACHE_STORAGE_KEY = "cardtracker.react-query-cache.v1";

/** Request-scoped account and guest-token queries must never hit disk. */
export const ACCOUNT_QUERY_ROOT = "account";
const EPHEMERAL_QUERY_ROOTS = new Set([ACCOUNT_QUERY_ROOT, "reservation", "card-request"]);

function isEphemeralQueryKey(queryKey: readonly unknown[]): boolean {
  return typeof queryKey[0] === "string" && EPHEMERAL_QUERY_ROOTS.has(queryKey[0]);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSerializableQueryKey(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

/**
 * Writes are serialized so an older snapshot cannot finish after a newer one and
 * resurrect stale account data. Each caller captures its snapshot synchronously.
 */
let persistQueue: Promise<void> = Promise.resolve();

async function writeSnapshot(snapshot: Record<string, unknown>): Promise<void> {
  if (Object.keys(snapshot).length === 0) {
    await AsyncStorage.removeItem(QUERY_CACHE_STORAGE_KEY);
    return;
  }

  await AsyncStorage.setItem(QUERY_CACHE_STORAGE_KEY, JSON.stringify(snapshot));
}

export function persistQueryCache(client: QueryClient): Promise<void> {
  const snapshot = Object.fromEntries(
    client
      .getQueryCache()
      .findAll()
      .filter(
        (query) =>
          typeof query.state.data !== "undefined" && !isEphemeralQueryKey(query.queryKey),
      )
      .map((query) => [JSON.stringify(query.queryKey), query.state.data]),
  );

  // Cache persistence is best-effort: a failed device write must never block a
  // sign-out, identity switch, or deletion that is also clearing the session.
  const next = persistQueue.then(() => writeSnapshot(snapshot)).catch(() => undefined);
  persistQueue = next;
  return next;
}

export async function hydrateQueryClient(client: QueryClient): Promise<void> {
  const raw = await AsyncStorage.getItem(QUERY_CACHE_STORAGE_KEY);
  if (!raw) return;

  try {
    const parsed = JSON.parse(raw);
    if (!isRecord(parsed)) return;

    for (const [key, data] of Object.entries(parsed)) {
      try {
        const queryKey = JSON.parse(key);
        if (!isSerializableQueryKey(queryKey) || isEphemeralQueryKey(queryKey)) continue;
        // An answer that already arrived from the server is newer than the copy.
        if (client.getQueryData(queryKey) !== undefined) continue;
        // Its age is unknown, so show it at once but still ask the server.
        client.setQueryData(queryKey, data, { updatedAt: 0 });
      } catch {
        // Ignore malformed cached entries.
      }
    }
  } catch {
    // Ignore malformed cache payloads.
  }
}
