import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  changeCustomerPassword,
  checkSession,
  deleteMe,
  getMe,
  loginCustomer,
  logoutCustomerSession,
  refreshCustomerToken,
  requestEmailChange as requestEmailChangeApi,
  requestPasswordReset as requestPasswordResetApi,
  requestSignupCode as requestSignupCodeApi,
  revokeAllCustomerSessions,
  setAccountRefreshHandler,
  setAccountUnauthorizedHandler,
  updateMe,
  verifyEmailChange as verifyEmailChangeApi,
  verifyPasswordReset as verifyPasswordResetApi,
  verifySignup as verifySignupApi,
} from "../api/client";
import { clearAccountCache } from "../lib/accountCache";
import {
  isSessionRejected,
  parseSavedCustomer,
  renewSession,
  withSessionLock,
  type TokenPair,
} from "../lib/session";
import { readAuthToken, removeAuthToken, writeAuthToken } from "../lib/tokenStore";
import type {
  ClaimedCounts,
  CustomerAccount,
  CustomerProfileUpdate,
  CustomerToken,
  OtpRequestResult,
} from "../api/types";

type AuthContextValue = {
  hydrated: boolean;
  token: string | null;
  customer: CustomerAccount | null;
  lastClaimed: ClaimedCounts | null;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<CustomerToken>;
  requestSignupCode: (email: string) => Promise<OtpRequestResult>;
  verifySignup: (
    email: string,
    code: string,
    password: string,
  ) => Promise<CustomerToken>;
  requestPasswordReset: (email: string) => Promise<OtpRequestResult>;
  resetPassword: (
    email: string,
    code: string,
    password: string,
  ) => Promise<CustomerToken>;
  changePassword: (
    currentPassword: string | null,
    newPassword: string,
  ) => Promise<CustomerToken>;
  refreshCustomer: () => Promise<void>;
  updateProfile: (values: CustomerProfileUpdate) => Promise<CustomerAccount>;
  requestEmailChange: (email: string) => Promise<OtpRequestResult>;
  verifyEmailChange: (email: string, code: string) => Promise<CustomerToken>;
  deleteAccount: () => Promise<void>;
  signOut: () => Promise<void>;
  signOutEverywhere: () => Promise<void>;
  /** Run `cleanup` with the old token while the server still accepts it. */
  onSignOut: (cleanup: (accessToken: string) => Promise<void>) => () => void;
};

const ACCESS_TOKEN_KEY = "cardtracker.customer.access.token";
const REFRESH_TOKEN_KEY = "cardtracker.customer.refresh.token";

const PROFILE_KEY = "cardtracker.customer.profile";
/** How often to retry a saved session that could not be checked at start. */
const PROFILE_RETRY_MS = 15_000;

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [hydrated, setHydrated] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState<string | null>(null);
  const [customer, setCustomer] = useState<CustomerAccount | null>(null);
  const [lastClaimed, setLastClaimed] = useState<ClaimedCounts | null>(null);
  // Handlers installed at module scope must not close over stale tokens: every
  // 401 retry reads the latest pair from here, and one refresh is shared by
  // all concurrent requests.
  const tokensRef = useRef<TokenPair>({
    access: null,
    refresh: null,
  });
  const refreshPromiseRef = useRef<Promise<string | null> | null>(null);
  const sessionEpochRef = useRef(0);
  const customerIdRef = useRef<string | null>(null);
  const signOutCleanupRef = useRef<((accessToken: string) => Promise<void>) | null>(null);

  const persistTokens = useCallback(async (access: string | null, refresh: string | null) => {
    if (access) {
      await writeAuthToken(ACCESS_TOKEN_KEY, access);
    } else {
      await removeAuthToken(ACCESS_TOKEN_KEY);
    }
    if (refresh) {
      await writeAuthToken(REFRESH_TOKEN_KEY, refresh);
    } else {
      await removeAuthToken(REFRESH_TOKEN_KEY);
      await removeAuthToken(PROFILE_KEY);
    }
  }, []);

  const readTokens = useCallback(
    async (): Promise<TokenPair> => ({
      access: await readAuthToken(ACCESS_TOKEN_KEY),
      refresh: await readAuthToken(REFRESH_TOKEN_KEY),
    }),
    [],
  );

  // Kept so a start without a connection still shows the signed-in account.
  useEffect(() => {
    customerIdRef.current = customer?.id ?? null;
    if (!customer) return;
    writeAuthToken(PROFILE_KEY, JSON.stringify(customer)).catch(() => undefined);
  }, [customer]);

  /** Clear this device without calling the API. */
  const clearLocalSession = useCallback(async () => {
    sessionEpochRef.current += 1;
    refreshPromiseRef.current = null;
    tokensRef.current = { access: null, refresh: null };
    setToken(null);
    setRefreshToken(null);
    setCustomer(null);
    setLastClaimed(null);
    await persistTokens(null, null);
    await clearAccountCache(queryClient);
  }, [persistTokens, queryClient]);

  /**
   * Sign out this device. The refresh token is sent so the backend revokes only
   * this session; other devices stay signed in. Local state is cleared even if
   * the network call fails, and the server token then expires on its own.
   */
  const signOut = useCallback(async () => {
    const currentAccess = token;
    const currentRefresh = refreshToken;
    await clearLocalSession();
    if (currentAccess) {
      try {
        await signOutCleanupRef.current?.(currentAccess);
      } catch {
        // The session must still be revoked below.
      }
      try {
        await logoutCustomerSession(currentAccess, currentRefresh);
      } catch {
        // Ignore network issues when clearing a stale local session.
      }
    }
  }, [clearLocalSession, refreshToken, token]);

  /** Revoke every refresh session, then clear this device. */
  const signOutEverywhere = useCallback(async () => {
    if (token) {
      await revokeAllCustomerSessions(token);
    }
    await clearLocalSession();
  }, [clearLocalSession, token]);

  const onSignOut = useCallback((cleanup: (accessToken: string) => Promise<void>) => {
    signOutCleanupRef.current = cleanup;
    return () => {
      signOutCleanupRef.current = null;
    };
  }, []);

  /**
   * Renew the session once for all concurrent 401s and return the new access
   * token so the API client can rebuild its Authorization header. Returns null
   * after the session ended; throws, keeping the session, when that could not
   * be determined.
   */
  const refreshSession = useCallback(async (): Promise<string | null> => {
    if (refreshPromiseRef.current) return refreshPromiseRef.current;

    const epoch = sessionEpochRef.current;
    const isCurrent = () => epoch === sessionEpochRef.current;
    const promise = (async () => {
      try {
        const next = await withSessionLock(() =>
          renewSession({
            current: tokensRef.current,
            readStored: readTokens,
            fetchProfile: checkSession,
            rotate: refreshCustomerToken,
            persist: persistTokens,
            isCurrent,
          }),
        );
        if (!isCurrent()) return null;
        if (!next) {
          await clearLocalSession();
          return null;
        }
        // Another tab may have signed in with a different account.
        if (customerIdRef.current && customerIdRef.current !== next.customer.id) {
          await clearAccountCache(queryClient);
        }
        tokensRef.current = { access: next.access, refresh: next.refresh };
        setToken(next.access);
        setRefreshToken(next.refresh);
        setCustomer(next.customer);
        if (next.claimed) setLastClaimed(next.claimed);
        return next.access;
      } finally {
        if (isCurrent()) refreshPromiseRef.current = null;
      }
    })();
    refreshPromiseRef.current = promise;
    return promise;
  }, [clearLocalSession, persistTokens, queryClient, readTokens]);

  useEffect(() => {
    tokensRef.current = { access: token, refresh: refreshToken };
  }, [refreshToken, token]);

  // Never let a request fired during hydration rotate a token that has not
  // been restored from storage yet.
  useEffect(() => {
    if (!hydrated) return;
    setAccountUnauthorizedHandler(() => {
      void clearLocalSession();
    });
    setAccountRefreshHandler(async (rejected) => {
      // A slow request may report a token that was already replaced; renewing
      // again would only invalidate the new one for everybody else.
      const { access } = tokensRef.current;
      if (access && rejected && rejected !== `Bearer ${access}`) return access;
      return refreshSession();
    });
    return () => {
      setAccountUnauthorizedHandler(null);
      setAccountRefreshHandler(null);
    };
  }, [clearLocalSession, hydrated, refreshSession]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const saved = await readTokens();
        const profile = parseSavedCustomer(await readAuthToken(PROFILE_KEY));
        if (!active || (!saved.access && !saved.refresh)) return;
        tokensRef.current = saved;
        setToken(saved.access);
        setRefreshToken(saved.refresh);
        try {
          if (saved.access) {
            const me = await checkSession(saved.access);
            if (active) setCustomer(me);
            return;
          }
        } catch (error) {
          if (!isSessionRejected(error)) {
            // Offline or an outage: stay signed in with the last known profile.
            if (active) setCustomer(profile);
            return;
          }
        }
        if (!active) return;
        try {
          await refreshSession();
        } catch {
          if (active) setCustomer(profile);
        }
      } catch {
        // Unreadable storage: start as a guest without touching what is saved.
      } finally {
        if (active) setHydrated(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [readTokens, refreshSession]);

  // A saved session with no known profile (first start was offline): keep
  // trying, so the account appears once the connection is back.
  useEffect(() => {
    if (!hydrated || customer || (!token && !refreshToken)) return;
    const timer = setInterval(() => {
      refreshSession().catch(() => undefined);
    }, PROFILE_RETRY_MS);
    return () => clearInterval(timer);
  }, [customer, hydrated, refreshSession, refreshToken, token]);

  /**
   * Apply a fresh session after any flow that can switch identity or claim
   * guest rows. The account cache is dropped before the new token is exposed.
   */
  const applySession = useCallback(
    async (result: CustomerToken) => {
      sessionEpochRef.current += 1;
      refreshPromiseRef.current = null;
      await clearAccountCache(queryClient);
      await persistTokens(result.access_token, result.refresh_token ?? null);
      tokensRef.current = {
        access: result.access_token,
        refresh: result.refresh_token ?? null,
      };
      setToken(result.access_token);
      setRefreshToken(result.refresh_token ?? null);
      setCustomer(result.customer);
      setLastClaimed(result.claimed);
      return result;
    },
    [persistTokens, queryClient],
  );

  const login = useCallback(
    async (email: string, password: string) =>
      applySession(await loginCustomer(email.trim(), password)),
    [applySession],
  );

  const requestSignupCode = useCallback(
    async (email: string) => requestSignupCodeApi(email.trim()),
    [],
  );

  const verifySignup = useCallback(
    async (email: string, code: string, password: string) =>
      applySession(
        await verifySignupApi(email.trim(), code.trim(), password),
      ),
    [applySession],
  );

  const requestPasswordReset = useCallback(
    async (email: string) => requestPasswordResetApi(email.trim()),
    [],
  );

  const resetPassword = useCallback(
    async (email: string, code: string, password: string) =>
      applySession(
        await verifyPasswordResetApi(email.trim(), code.trim(), password),
      ),
    [applySession],
  );

  const changePassword = useCallback(
    async (currentPassword: string | null, newPassword: string) => {
      if (!token) throw new Error("Not signed in.");
      return applySession(
        await changeCustomerPassword(token, currentPassword, newPassword),
      );
    },
    [applySession, token],
  );

  const refreshCustomer = useCallback(async () => {
    if (!tokensRef.current.refresh) {
      if (tokensRef.current.access) {
        setCustomer(await getMe(tokensRef.current.access));
      }
      return;
    }
    await refreshSession();
  }, [refreshSession]);

  const updateProfile = useCallback(
    async (values: CustomerProfileUpdate) => {
      if (!token) throw new Error("Not signed in.");
      const next = await updateMe(token, values);
      setCustomer(next);
      return next;
    },
    [token],
  );

  const deleteAccount = useCallback(async () => {
    if (!token) return;
    await deleteMe(token);
    // The DELETE endpoint already revokes every refresh token and deactivates
    // the account, so only local cleanup remains.
    await clearLocalSession();
  }, [clearLocalSession, token]);

  const requestEmailChange = useCallback(
    async (email: string) => {
      if (!token) throw new Error("Not signed in.");
      return requestEmailChangeApi(token, email.trim());
    },
    [token],
  );

  const verifyEmailChange = useCallback(
    async (email: string, code: string) => {
      if (!token) throw new Error("Not signed in.");
      const result = await verifyEmailChangeApi(token, email.trim(), code.trim());
      // The address and claimed rows changed, even though the account id did
      // not. applySession clears the account cache so pre-change rows cannot
      // render after the new token is applied.
      return applySession(result);
    },
    [applySession, token],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      hydrated,
      token,
      customer,
      lastClaimed,
      isAuthenticated: Boolean(token && customer),
      login,
      requestSignupCode,
      verifySignup,
      requestPasswordReset,
      resetPassword,
      changePassword,
      refreshCustomer,
      updateProfile,
      requestEmailChange,
      verifyEmailChange,
      deleteAccount,
      signOut,
      signOutEverywhere,
      onSignOut,
    }),
    [
      changePassword,
      customer,
      deleteAccount,
      hydrated,
      lastClaimed,
      login,
      onSignOut,
      refreshCustomer,
      requestEmailChange,
      requestPasswordReset,
      requestSignupCode,
      resetPassword,
      signOut,
      signOutEverywhere,
      token,
      updateProfile,
      verifyEmailChange,
      verifySignup,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}
