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
import { readAuthToken, removeAuthToken, writeAuthToken } from "../lib/tokenStore";
import type {
  ClaimedCounts,
  CustomerAccount,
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
  updateProfile: (values: {
    display_name?: string | null;
    phone?: string | null;
    push_notifications_enabled?: boolean | null;
    email_notifications_enabled?: boolean | null;
    quiet_hours_enabled?: boolean | null;
    notifications_opt_out?: boolean | null;
  }) => Promise<CustomerAccount>;
  requestEmailChange: (email: string) => Promise<OtpRequestResult>;
  verifyEmailChange: (email: string, code: string) => Promise<CustomerToken>;
  deleteAccount: () => Promise<void>;
  signOut: () => Promise<void>;
  signOutEverywhere: () => Promise<void>;
};

const ACCESS_TOKEN_KEY = "cardtracker.customer.access.token";
const REFRESH_TOKEN_KEY = "cardtracker.customer.refresh.token";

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
  const tokensRef = useRef<{ access: string | null; refresh: string | null }>({
    access: null,
    refresh: null,
  });
  const refreshPromiseRef = useRef<Promise<string | null> | null>(null);
  const sessionEpochRef = useRef(0);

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
    }
  }, []);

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

  /**
   * Rotate the refresh token once for all concurrent 401s and return the new
   * access token so the API client can rebuild its Authorization header.
   */
  const refreshSession = useCallback(async (): Promise<string | null> => {
    if (refreshPromiseRef.current) return refreshPromiseRef.current;
    const refresh = tokensRef.current.refresh;
    if (!refresh) {
      await clearLocalSession();
      return null;
    }

    const epoch = sessionEpochRef.current;
    const promise = (async () => {
      try {
        const next = await refreshCustomerToken(refresh);
        if (epoch !== sessionEpochRef.current) return null;
        setToken(next.access_token);
        setRefreshToken(next.refresh_token ?? refresh);
        setCustomer(next.customer);
        setLastClaimed(next.claimed);
        await persistTokens(next.access_token, next.refresh_token ?? refresh);
        return next.access_token;
      } catch {
        if (epoch === sessionEpochRef.current) await clearLocalSession();
        return null;
      } finally {
        if (epoch === sessionEpochRef.current) refreshPromiseRef.current = null;
      }
    })();
    refreshPromiseRef.current = promise;
    return promise;
  }, [clearLocalSession, persistTokens]);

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
    setAccountRefreshHandler(() => refreshSession());
    return () => {
      setAccountUnauthorizedHandler(null);
      setAccountRefreshHandler(null);
    };
  }, [clearLocalSession, hydrated, refreshSession]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const savedAccess = await readAuthToken(ACCESS_TOKEN_KEY);
        const savedRefresh = await readAuthToken(REFRESH_TOKEN_KEY);
        if (!active) return;

        if (savedAccess) {
          setToken(savedAccess);
        }
        if (savedRefresh) {
          setRefreshToken(savedRefresh);
        }

        if (savedAccess) {
          try {
            const me = await getMe(savedAccess);
            if (active) {
              setCustomer(me);
              setHydrated(true);
              return;
            }
          } catch {
            // Fall through to refresh-token recovery below.
          }
        }

        if (active && savedRefresh) {
          try {
            const next = await refreshCustomerToken(savedRefresh);
            setToken(next.access_token);
            setRefreshToken(next.refresh_token ?? savedRefresh);
            setCustomer(next.customer);
            setLastClaimed(next.claimed);
            await persistTokens(next.access_token, next.refresh_token ?? savedRefresh);
          } catch {
            if (active) {
              setToken(null);
              setRefreshToken(null);
              setCustomer(null);
              setLastClaimed(null);
              await persistTokens(null, null);
            }
          }
        }
      } finally {
        if (active) {
          setHydrated(true);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [persistTokens]);

  /**
   * Apply a fresh session after any flow that can switch identity or claim
   * guest rows. The account cache is dropped before the new token is exposed.
   */
  const applySession = useCallback(
    async (result: CustomerToken) => {
      sessionEpochRef.current += 1;
      refreshPromiseRef.current = null;
      await clearAccountCache(queryClient);
      tokensRef.current = {
        access: result.access_token,
        refresh: result.refresh_token ?? null,
      };
      setToken(result.access_token);
      setRefreshToken(result.refresh_token ?? null);
      setCustomer(result.customer);
      setLastClaimed(result.claimed);
      await persistTokens(result.access_token, result.refresh_token ?? null);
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
    async (values: {
      display_name?: string | null;
      phone?: string | null;
      push_notifications_enabled?: boolean | null;
      email_notifications_enabled?: boolean | null;
      quiet_hours_enabled?: boolean | null;
      notifications_opt_out?: boolean | null;
    }) => {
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
    }),
    [
      changePassword,
      customer,
      deleteAccount,
      hydrated,
      lastClaimed,
      login,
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
