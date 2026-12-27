import type { CustomerAccount, CustomerToken } from "../api/types";

export type TokenPair = { access: string | null; refresh: string | null };

export type RenewedSession = {
  access: string;
  refresh: string;
  customer: CustomerAccount;
  claimed: CustomerToken["claimed"] | null;
};

type RenewDeps = {
  /** The pair this tab or app instance is using. */
  current: TokenPair;
  /** The pair in device storage, which another browser tab may have replaced. */
  readStored: () => Promise<TokenPair>;
  /** Must not trigger another refresh on a 401. */
  fetchProfile: (access: string) => Promise<CustomerAccount>;
  rotate: (refresh: string) => Promise<CustomerToken>;
  persist: (access: string, refresh: string) => Promise<void>;
  /** False once the customer signed out or switched account meanwhile. */
  isCurrent: () => boolean;
};

type LockManagerLike = {
  request: <T>(name: string, callback: () => Promise<T>) => Promise<T>;
};

const SESSION_LOCK = "cardtracker.customer.session";

/** Only the server can end a session. Offline, 429 and 5xx errors must not. */
export function isSessionRejected(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { status?: unknown }).status === 401
  );
}

/** Run one renewal at a time across browser tabs, where the browser can. */
export function withSessionLock<T>(
  task: () => Promise<T>,
  locks: LockManagerLike | undefined = (
    globalThis as { navigator?: { locks?: LockManagerLike } }
  ).navigator?.locks,
): Promise<T> {
  return locks ? locks.request(SESSION_LOCK, task) : task();
}

/**
 * Get a working session. Refresh tokens are single-use, so a pair that another
 * tab already renewed is adopted instead of presenting the spent one.
 *
 * Returns null when the session is over (rejected by the server, or signed out
 * in another tab). Throws when the answer is unknown, for example offline; the
 * caller must then keep the saved tokens.
 */
export async function renewSession(deps: RenewDeps): Promise<RenewedSession | null> {
  const stored = await deps.readStored();
  if (!stored.refresh) return null;

  if (stored.access && stored.refresh !== deps.current.refresh) {
    try {
      const customer = await deps.fetchProfile(stored.access);
      return { access: stored.access, refresh: stored.refresh, customer, claimed: null };
    } catch (error) {
      if (!isSessionRejected(error)) throw error;
    }
  }

  let next: CustomerToken;
  try {
    next = await deps.rotate(stored.refresh);
  } catch (error) {
    if (isSessionRejected(error)) return null;
    throw error;
  }
  const refresh = next.refresh_token ?? stored.refresh;
  if (deps.isCurrent()) await deps.persist(next.access_token, refresh);
  return {
    access: next.access_token,
    refresh,
    customer: next.customer,
    claimed: next.claimed,
  };
}

/** Restore the last known profile so an offline start still shows the account. */
export function parseSavedCustomer(value: string | null): CustomerAccount | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed !== "object" || parsed === null) return null;
    return typeof (parsed as { id?: unknown }).id === "string"
      ? (parsed as CustomerAccount)
      : null;
  } catch {
    return null;
  }
}
