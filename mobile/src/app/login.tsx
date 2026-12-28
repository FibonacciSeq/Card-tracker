import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Field } from "../components/Field";
import { LoadingState } from "../components/LoadingState";
import { Notice } from "../components/Notice";
import { Page, PageIntro } from "../components/Page";
import { Panel } from "../components/Panel";
import { PrimaryButton } from "../components/PrimaryButton";
import { TextButton } from "../components/TextButton";
import { useAuth } from "../state/auth";
import { useLocale } from "../state/locale";
import { useTheme } from "../state/theme";
import { look, radii, spacing, type Colors } from "../theme";

type Mode = "signin" | "signup" | "reset";

export default function LoginScreen() {
  const { styles } = useTheme(createStyles);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { t } = useLocale();
  const {
    hydrated,
    isAuthenticated,
    login,
    requestSignupCode,
    requestPasswordReset,
    resetPassword,
    verifySignup,
  } = useAuth();
  const params = useLocalSearchParams<{ next?: string | string[] }>();
  const nextPath = useMemo(() => safeNextPath(params.next), [params.next]);

  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [code, setCode] = useState("");
  const [debugCode, setDebugCode] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (hydrated && isAuthenticated) {
      router.replace(nextPath);
    }
  }, [hydrated, isAuthenticated, nextPath, router]);

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = setInterval(() => setResendIn((value) => Math.max(0, value - 1)), 1000);
    return () => clearInterval(timer);
  }, [resendIn]);

  function switchMode(next: Mode) {
    setMode(next);
    setPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setCode("");
    setDebugCode(null);
    setResendIn(0);
    setCodeSent(false);
    setError(null);
    setNotice(null);
  }

  function describe(caught: unknown, fallback: string) {
    return t(caught instanceof Error ? caught.message : fallback);
  }

  async function submitSignIn() {
    if (busy || email.trim().length === 0 || password.length === 0) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await login(email, password);
    } catch (caught) {
      setError(describe(caught, t("Could not sign in.")));
    } finally {
      setBusy(false);
    }
  }

  async function sendSignupCode() {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const result = await requestSignupCode(email);
      setCodeSent(true);
      setCode("");
      setDebugCode(result.debug_code ?? null);
      setResendIn(result.resend_after);
      setNotice(`${t("verificationSent")} ${email.trim().toLowerCase()}.`);
    } catch (caught) {
      setError(describe(caught, t("Could not send a verification code.")));
    } finally {
      setBusy(false);
    }
  }

  async function submitSignup() {
    if (newPassword.length < 8) {
      setError(t("passwordHint"));
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(t("passwordsDoNotMatch"));
      return;
    }
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await verifySignup(email, code, newPassword);
    } catch (caught) {
      setError(describe(caught, t("Could not create your account.")));
    } finally {
      setBusy(false);
    }
  }

  async function sendResetCode() {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const result = await requestPasswordReset(email);
      setCodeSent(true);
      setCode("");
      setDebugCode(result.debug_code ?? null);
      setResendIn(result.resend_after);
      setNotice(`${t("resetSent")} ${email.trim().toLowerCase()}.`);
    } catch (caught) {
      setError(describe(caught, t("Could not send a reset code.")));
    } finally {
      setBusy(false);
    }
  }

  async function submitReset() {
    if (newPassword.length < 8) {
      setError(t("passwordHint"));
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(t("passwordsDoNotMatch"));
      return;
    }
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await resetPassword(email, code, newPassword);
    } catch (caught) {
      setError(describe(caught, t("Could not reset your password.")));
    } finally {
      setBusy(false);
    }
  }

  if (!hydrated) return <LoadingState label={t("Checking your session…")} />;
  if (isAuthenticated) return <LoadingState label={t("Opening Card Tracker…")} />;

  const resendLabel =
    resendIn > 0 ? `${t("sendNewCodeIn")} ${resendIn}s` : t("sendNewCode");

  return (
    <Page narrow topInset={insets.top + spacing.lg}>
      <PageIntro title={t("loginTitle")}>{t("loginSubtitle")}</PageIntro>

      {mode === "reset" ? (
        <TextButton
          align="start"
          icon="arrow-back"
          label={t("backToSignIn")}
          onPress={() => switchMode("signin")}
        />
      ) : (
        <View style={styles.segment}>
          {(["signin", "signup"] as const).map((option) => (
            <Pressable
              key={option}
              accessibilityRole="button"
              accessibilityState={{ selected: mode === option }}
              onPress={() => switchMode(option)}
              style={({ pressed }) => [
                styles.segmentButton,
                mode === option && styles.segmentButtonActive,
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.segmentLabel, mode === option && styles.segmentLabelActive]}>
                {t(option === "signin" ? "signInTab" : "createAccountTab")}
              </Text>
            </Pressable>
          ))}
        </View>
      )}

      {error ? <Notice tone="danger">{error}</Notice> : null}
      {notice ? <Notice tone="success">{notice}</Notice> : null}

      <Panel>
        {mode === "signin" ? (
          <>
            <Field
              autoCapitalize="none"
              autoComplete="email"
              autoCorrect={false}
              keyboardType="email-address"
              label={t("emailLabel")}
              onChangeText={setEmail}
              placeholder={t("you@example.com")}
              textContentType="emailAddress"
              value={email}
            />
            <Field
              autoCapitalize="none"
              autoComplete="current-password"
              autoCorrect={false}
              label={t("passwordLabel")}
              onChangeText={setPassword}
              onSubmitEditing={() => void submitSignIn()}
              placeholder={t("••••••••")}
              returnKeyType="go"
              secureTextEntry
              textContentType="password"
              value={password}
            />
            <PrimaryButton
              disabled={email.trim().length === 0 || password.length === 0}
              label={t("signInAction")}
              loading={busy}
              onPress={() => void submitSignIn()}
            />
            <TextButton label={t("forgotPassword")} onPress={() => switchMode("reset")} />
          </>
        ) : null}

        {mode === "signup" ? (
          <>
            <Field
              autoCapitalize="none"
              autoComplete="email"
              autoCorrect={false}
              editable={!busy && !codeSent}
              keyboardType="email-address"
              label={t("emailLabel")}
              onChangeText={setEmail}
              placeholder={t("you@example.com")}
              textContentType="emailAddress"
              value={email}
            />
            {!codeSent ? (
              <PrimaryButton
                disabled={email.trim().length === 0}
                label={t("sendVerificationCode")}
                loading={busy}
                onPress={() => void sendSignupCode()}
              />
            ) : (
              <>
                <Field
                  autoCapitalize="none"
                  autoComplete="one-time-code"
                  keyboardType="number-pad"
                  label={t("verificationCodeLabel")}
                  maxLength={6}
                  onChangeText={(value) => setCode(value.replace(/\D/g, "").slice(0, 6))}
                  placeholder={t("000000")}
                  returnKeyType="done"
                  textContentType="oneTimeCode"
                  value={code}
                />
                <Field
                  autoCapitalize="none"
                  autoComplete="new-password"
                  autoCorrect={false}
                  label={t("newPasswordLabel")}
                  onChangeText={setNewPassword}
                  placeholder={t("••••••••")}
                  secureTextEntry
                  textContentType="newPassword"
                  value={newPassword}
                />
                <Field
                  autoCapitalize="none"
                  autoComplete="new-password"
                  autoCorrect={false}
                  label={t("confirmPasswordLabel")}
                  onChangeText={setConfirmPassword}
                  placeholder={t("••••••••")}
                  secureTextEntry
                  textContentType="newPassword"
                  value={confirmPassword}
                />
                <Text style={styles.hint}>{t("passwordHint")}</Text>
                <PrimaryButton
                  disabled={
                    code.length !== 6 ||
                    newPassword.length < 8 ||
                    confirmPassword.length === 0
                  }
                  label={t("verifyAndCreate")}
                  loading={busy}
                  onPress={() => void submitSignup()}
                />
                <TextButton
                  disabled={busy || resendIn > 0}
                  label={resendLabel}
                  onPress={() => void sendSignupCode()}
                />
                <DebugCode code={debugCode} />
              </>
            )}
          </>
        ) : null}

        {mode === "reset" ? (
          <>
            <View>
              <Text accessibilityRole="header" style={styles.cardTitle}>
                {t("resetPasswordTitle")}
              </Text>
              <Text style={styles.cardBody}>{t("resetPasswordBody")}</Text>
            </View>
            <Field
              autoCapitalize="none"
              autoComplete="email"
              autoCorrect={false}
              editable={!busy && !codeSent}
              keyboardType="email-address"
              label={t("emailLabel")}
              onChangeText={setEmail}
              placeholder={t("you@example.com")}
              textContentType="emailAddress"
              value={email}
            />
            {!codeSent ? (
              <PrimaryButton
                disabled={email.trim().length === 0}
                label={t("sendResetCode")}
                loading={busy}
                onPress={() => void sendResetCode()}
              />
            ) : (
              <>
                <Field
                  autoCapitalize="none"
                  autoComplete="one-time-code"
                  keyboardType="number-pad"
                  label={t("verificationCodeLabel")}
                  maxLength={6}
                  onChangeText={(value) => setCode(value.replace(/\D/g, "").slice(0, 6))}
                  placeholder={t("000000")}
                  returnKeyType="done"
                  textContentType="oneTimeCode"
                  value={code}
                />
                <Field
                  autoCapitalize="none"
                  autoComplete="new-password"
                  autoCorrect={false}
                  label={t("newPasswordLabel")}
                  onChangeText={setNewPassword}
                  placeholder={t("••••••••")}
                  secureTextEntry
                  textContentType="newPassword"
                  value={newPassword}
                />
                <Field
                  autoCapitalize="none"
                  autoComplete="new-password"
                  autoCorrect={false}
                  label={t("confirmPasswordLabel")}
                  onChangeText={setConfirmPassword}
                  placeholder={t("••••••••")}
                  secureTextEntry
                  textContentType="newPassword"
                  value={confirmPassword}
                />
                <Text style={styles.hint}>{t("passwordHint")}</Text>
                <PrimaryButton
                  disabled={
                    code.length !== 6 ||
                    newPassword.length < 8 ||
                    confirmPassword.length === 0
                  }
                  label={t("saveNewPassword")}
                  loading={busy}
                  onPress={() => void submitReset()}
                />
                <TextButton
                  disabled={busy || resendIn > 0}
                  label={resendLabel}
                  onPress={() => void sendResetCode()}
                />
                <DebugCode code={debugCode} />
              </>
            )}
          </>
        ) : null}
      </Panel>

      <Text style={styles.privacy}>{t("loginPrivacy")}</Text>
    </Page>
  );
}

function safeNextPath(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw) return "/";
  if (!raw.startsWith("/") || raw.startsWith("//")) return "/";
  if (raw === "/login" || raw.startsWith("/login?") || raw.startsWith("/login/")) {
    return "/";
  }
  return raw;
}

function DebugCode({ code }: { code: string | null }) {
  const { t } = useLocale();
  if (!__DEV__ || !code) return null;
  return <Notice title={t("Development code")}>{code}</Notice>;
}

const createStyles = (colors: Colors) => {
  const ui = look(colors);
  return StyleSheet.create({
    segment: {
      flexDirection: "row",
      gap: spacing.xs,
      padding: spacing.xs,
      borderRadius: radii.pill,
      backgroundColor: colors.surfaceMuted,
    },
    segmentButton: { ...ui.plainButton, flex: 1, alignItems: "center", borderRadius: radii.pill },
    segmentButtonActive: { backgroundColor: colors.surface },
    segmentLabel: ui.note,
    segmentLabelActive: { color: colors.ink, fontWeight: "600" },
    pressed: ui.pressed,
    cardTitle: ui.heading,
    cardBody: ui.note,
    hint: ui.small,
    privacy: { ...ui.small, marginHorizontal: 4 },
  });
};
