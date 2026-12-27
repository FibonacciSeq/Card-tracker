import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  addToList,
  confirmChanges,
  emptyList,
  listFor,
  mergeRemote,
  parseList,
  removeFromList,
  type AccountList,
} from "../lib/accountList";
import { useAuth } from "./auth";

/** The API accepts at most 200 entries per request. */
const UPLOAD_BATCH = 200;

/** Define this once at module scope, so its functions keep their identity. */
export type AccountListConfig<T> = {
  storageKey: string;
  keyOf: (item: T) => string;
  parseItems: (entries: unknown[]) => T[];
  add: (token: string, keys: string[]) => Promise<unknown>;
  remove: (token: string, key: string) => Promise<unknown>;
  /** Load the account's list. `known` holds the items already on this device. */
  load: (token: string, known: T[]) => Promise<T[]>;
};

/** Device-first list that syncs with the signed-in account. */
export function useAccountList<T>(config: AccountListConfig<T>) {
  const { hydrated: authHydrated, token, customer } = useAuth();
  const customerId = customer?.id ?? null;
  const [list, setList] = useState<AccountList<T>>(emptyList);
  const [hydrated, setHydrated] = useState(false);
  const listRef = useRef(list);
  const queueRef = useRef<Promise<void>>(Promise.resolve());

  const apply = useCallback((next: AccountList<T>) => {
    listRef.current = next;
    setList(next);
  }, []);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(config.storageKey)
      .then((value) => {
        if (active) apply(parseList(value, config.parseItems, config.keyOf));
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setHydrated(true);
      });
    return () => {
      active = false;
    };
  }, [apply, config]);

  useEffect(() => {
    if (!hydrated) return;
    AsyncStorage.setItem(config.storageKey, JSON.stringify(list)).catch(() => undefined);
  }, [config, hydrated, list]);

  // Runs are queued: a list loaded before an upload finished would otherwise
  // drop the item that was just added.
  const sync = useCallback(
    (accessToken: string, owner: string, reload: boolean) => {
      const isOwner = () => listRef.current.owner === owner;
      const run = async () => {
        const added = isOwner() ? listRef.current.pending : [];
        for (let start = 0; start < added.length; start += UPLOAD_BATCH) {
          const batch = added.slice(start, start + UPLOAD_BATCH);
          await config.add(accessToken, batch);
          if (!isOwner()) return;
          apply(confirmChanges(listRef.current, { added: batch }));
        }
        for (const key of isOwner() ? listRef.current.removed : []) {
          await config.remove(accessToken, key);
          if (!isOwner()) return;
          apply(confirmChanges(listRef.current, { removed: [key] }));
        }
      };
      queueRef.current = queueRef.current.then(async () => {
        try {
          await run();
        } catch {
          // Unconfirmed changes stay marked and are sent again next time.
        }
        if (!reload || !isOwner()) return;
        try {
          const remote = await config.load(accessToken, listRef.current.items);
          if (isOwner()) apply(mergeRemote(listRef.current, remote, config.keyOf));
        } catch {
          // Offline or a transient API failure: the local copy remains usable.
        }
      });
    },
    [apply, config],
  );

  useEffect(() => {
    if (!hydrated || !authHydrated) return;
    // A saved session whose profile is not loaded yet: the owner is unknown.
    if (token && !customerId) return;
    const next = listFor(listRef.current, token ? customerId : null, config.keyOf);
    if (next !== listRef.current) apply(next);
    if (token && customerId) sync(token, customerId, true);
  }, [apply, authHydrated, config, customerId, hydrated, sync, token]);

  const change = useCallback(
    (next: AccountList<T>) => {
      if (next === listRef.current) return;
      apply(next);
      if (token && next.owner !== null) sync(token, next.owner, false);
    },
    [apply, sync, token],
  );

  const add = useCallback(
    (item: T) => change(addToList(listRef.current, item, config.keyOf)),
    [change, config],
  );

  const remove = useCallback(
    (key: string) => change(removeFromList(listRef.current, key, config.keyOf)),
    [change, config],
  );

  const has = useCallback(
    (key: string) => list.items.some((item) => config.keyOf(item) === key),
    [config, list.items],
  );

  return { hydrated, items: list.items, has, add, remove };
}
