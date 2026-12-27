/**
 * A local-first list (wishlist, favorite shops) that follows an account.
 *
 * `owner` is the account the list belongs to, or null for a guest. A guest list
 * joins the first account that signs in; one account's list is never handed to
 * another. `pending` and `removed` are changes the server has not confirmed.
 */
export type AccountList<T> = {
  owner: string | null;
  items: T[];
  pending: string[];
  removed: string[];
};

export function emptyList<T>(owner: string | null = null): AccountList<T> {
  return { owner, items: [], pending: [], removed: [] };
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

/** Read a saved list. Versions before ownership saved a bare array of items. */
export function parseList<T>(
  value: string | null,
  parseItems: (entries: unknown[]) => T[],
  keyOf: (item: T) => string,
): AccountList<T> {
  if (!value) return emptyList();
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed)) {
      const items = parseItems(parsed);
      return { owner: null, items, pending: items.map(keyOf), removed: [] };
    }
    if (typeof parsed !== "object" || parsed === null) return emptyList();
    const saved = parsed as Record<string, unknown>;
    return {
      owner: typeof saved.owner === "string" ? saved.owner : null,
      items: parseItems(Array.isArray(saved.items) ? saved.items : []),
      pending: strings(saved.pending),
      removed: strings(saved.removed),
    };
  } catch {
    return emptyList();
  }
}

/** The list to show for `owner`: kept, adopted from a guest, or started empty. */
export function listFor<T>(
  list: AccountList<T>,
  owner: string | null,
  keyOf: (item: T) => string,
): AccountList<T> {
  if (list.owner === owner) return list;
  if (list.owner !== null) return emptyList(owner);
  return { owner, items: list.items, pending: list.items.map(keyOf), removed: [] };
}

export function addToList<T>(
  list: AccountList<T>,
  item: T,
  keyOf: (item: T) => string,
): AccountList<T> {
  const key = keyOf(item);
  if (list.items.some((entry) => keyOf(entry) === key)) return list;
  return {
    ...list,
    items: [item, ...list.items],
    pending: [...list.pending.filter((entry) => entry !== key), key],
    removed: list.removed.filter((entry) => entry !== key),
  };
}

export function removeFromList<T>(
  list: AccountList<T>,
  key: string,
  keyOf: (item: T) => string,
): AccountList<T> {
  if (!list.items.some((entry) => keyOf(entry) === key)) return list;
  return {
    ...list,
    items: list.items.filter((entry) => keyOf(entry) !== key),
    pending: list.pending.filter((entry) => entry !== key),
    removed: list.owner === null ? [] : [...list.removed, key],
  };
}

/** Drop changes the server confirmed. */
export function confirmChanges<T>(
  list: AccountList<T>,
  changes: { added?: string[]; removed?: string[] },
): AccountList<T> {
  return {
    ...list,
    pending: list.pending.filter((key) => !changes.added?.includes(key)),
    removed: list.removed.filter((key) => !changes.removed?.includes(key)),
  };
}

/**
 * The account's list is the truth, except for changes not confirmed yet. This
 * is what makes an item removed on one device disappear from the others.
 */
export function mergeRemote<T>(
  list: AccountList<T>,
  remote: T[],
  keyOf: (item: T) => string,
): AccountList<T> {
  const remoteKeys = new Set(remote.map(keyOf));
  return {
    ...list,
    items: [
      ...list.items.filter(
        (item) => list.pending.includes(keyOf(item)) && !remoteKeys.has(keyOf(item)),
      ),
      ...remote.filter((item) => !list.removed.includes(keyOf(item))),
    ],
  };
}
