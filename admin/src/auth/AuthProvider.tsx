import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { queryClient } from "../api/queryClient";
import { request, setAccessToken } from "../api/client";
import type {
  OtpRequestOut,
  StaffMe,
  StaffPasswordResetRequest,
  StaffPasswordResetVerify,
  StaffSignupRequest,
  StaffSignupVerify,
  Token,
} from "../api/types";
import { AuthContext, type AuthContextValue } from "./context";
import { clearSession, loadSession, saveSession, type Session } from "./session";

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(() => {
    const stored = loadSession();
    // Set the token before the first render so queries fired by children
    // already carry it. Doing this in an effect would let the first request
    // go out unauthenticated and trigger a spurious sign-out.
    setAccessToken(stored?.token ?? null);
    return stored;
  });

  const resetAdminCache = useCallback(async () => {
    try {
      await queryClient.cancelQueries();
    } catch {
      // Cancellation is best-effort; clear still removes cached tenant data.
    }
    queryClient.clear();
  }, []);

  const signOut = useCallback(() => {
    void resetAdminCache();
    clearSession();
    setAccessToken(null);
    setSession(null);
  }, [resetAdminCache]);

  // The API client fires this when a request comes back 401.
  useEffect(() => {
    window.addEventListener("cardtracker:unauthorized", signOut);
    return () => window.removeEventListener("cardtracker:unauthorized", signOut);
  }, [signOut]);

  const applyToken = useCallback(
    async (token: Token) => {
      // Drop any cached data from the previous tenant before queries for the new
      // identity can start.
      await resetAdminCache();
      setAccessToken(token.access_token);
      try {
        const me = await request<StaffMe>("/v1/staff/me");
        const next: Session = {
          token: token.access_token,
          expiresAt: Date.now() + token.expires_in * 1000,
          me,
        };
        saveSession(next);
        setSession(next);
      } catch (error) {
        await resetAdminCache();
        setAccessToken(null);
        throw error;
      }
    },
    [resetAdminCache],
  );

  const signIn = useCallback(
    async (tenantSlug: string, email: string, password: string) => {
      const token = await request<Token>("/v1/staff/auth/login", {
        method: "POST",
        body: { tenant_slug: tenantSlug.trim(), email: email.trim(), password },
      });
      await applyToken(token);
    },
    [applyToken],
  );

  const requestSignupCode = useCallback((payload: StaffSignupRequest) => {
    return request<OtpRequestOut>("/v1/staff/auth/signup/request", {
      method: "POST",
      body: payload,
    });
  }, []);

  const verifySignup = useCallback(
    async (payload: StaffSignupVerify) => {
      const token = await request<Token>("/v1/staff/auth/signup/verify", {
        method: "POST",
        body: payload,
      });
      await applyToken(token);
    },
    [applyToken],
  );

  const requestPasswordReset = useCallback((payload: StaffPasswordResetRequest) => {
    return request<OtpRequestOut>("/v1/staff/auth/password/reset/request", {
      method: "POST",
      body: payload,
    });
  }, []);

  const resetPassword = useCallback(
    async (payload: StaffPasswordResetVerify) => {
      const token = await request<Token>("/v1/staff/auth/password/reset/verify", {
        method: "POST",
        body: payload,
      });
      await applyToken(token);
    },
    [applyToken],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      signIn,
      requestSignupCode,
      verifySignup,
      requestPasswordReset,
      resetPassword,
      signOut,
    }),
    [session, signIn, requestSignupCode, verifySignup, requestPasswordReset, resetPassword, signOut],
  );

  return <AuthContext value={value}>{children}</AuthContext>;
}
