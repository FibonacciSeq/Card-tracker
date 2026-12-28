import { Ionicons } from "@expo/vector-icons";
import {
  CameraView,
  useCameraPermissions,
  type BarcodeScanningResult,
} from "expo-camera";
import * as Linking from "expo-linking";
import { Stack, useIsFocused, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { targetFromInput, targetPath } from "../lib/deeplink";
import { goBackOrHome } from "../lib/navigation";
import { HeaderBack } from "../components/HeaderBack";
import { Notice } from "../components/Notice";
import { Page } from "../components/Page";
import { Panel } from "../components/Panel";
import { PrimaryButton } from "../components/PrimaryButton";
import { useLocale } from "../state/locale";
import { useTheme } from "../state/theme";
import { look, radii, spacing, type, type Colors } from "../theme";

const REPEAT_SCAN_MS = 2500;

export default function ScanScreen() {
  const { colors, styles } = useTheme(createStyles);
  const router = useRouter();
  const isFocused = useIsFocused();
  const { t } = useLocale();
  const [permission, requestPermission] = useCameraPermissions();
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [manual, setManual] = useState("");
  const lastScan = useRef<{ data: string; at: number } | null>(null);
  const navigating = useRef(false);

  useEffect(() => {
    if (!isFocused) return;
    navigating.current = false;
    lastScan.current = null;
  }, [isFocused]);

  function openTarget(raw: string): boolean {
    if (navigating.current) return false;
    const target = targetFromInput(raw);
    if (!target) {
      setScanError(t("That code is not a Card Tracker shop or card code."));
      return false;
    }
    setScanError(null);
    navigating.current = true;
    router.dismissTo(targetPath(target));
    return true;
  }

  function handleScan(result: BarcodeScanningResult) {
    const now = Date.now();
    const previous = lastScan.current;
    if (previous && previous.data === result.data && now - previous.at < REPEAT_SCAN_MS) {
      return;
    }
    lastScan.current = { data: result.data, at: now };
    openTarget(result.data);
  }

  function submitManual() {
    const value = manual.trim();
    if (!value) return;
    if (openTarget(value)) setManual("");
  }

  const manualEntry = (
    <Panel
      title={t("Enter a code by hand")}
      note={t("Type the shop code printed under the QR code, for example bolt-shop.")}
    >
      <View style={styles.manualRow}>
        <TextInput
          accessibilityLabel={t("Shop code or Card Tracker link")}
          autoCapitalize="none"
          autoCorrect={false}
          onChangeText={(value) => {
            setManual(value);
            if (scanError) setScanError(null);
          }}
          onSubmitEditing={submitManual}
          placeholder={t("bolt-shop")}
          placeholderTextColor={colors.inkMuted}
          returnKeyType="go"
          style={styles.input}
          value={manual}
        />
        <Pressable
          accessibilityLabel={t("Open this shop")}
          accessibilityRole="button"
          disabled={!manual.trim()}
          onPress={submitManual}
          style={({ pressed }) => [
            styles.goButton,
            pressed && styles.pressed,
            !manual.trim() && styles.disabled,
          ]}
        >
          <Ionicons name="chevron-forward" size={20} color={colors.white} />
        </Pressable>
      </View>
      {scanError ? <Notice tone="danger">{scanError}</Notice> : null}
    </Panel>
  );

  return (
    <Page>
      <Stack.Screen
        options={{
          title: t("Scan a code"),
          headerLeft: ({ tintColor }) => (
            <HeaderBack onPress={() => goBackOrHome(router)} tintColor={tintColor} />
          ),
        }}
      />
      {permission === null ? (
        <Panel note={t("Checking camera permission…")} />
      ) : !permission.granted ? (
        <Panel
          tone="soft"
          title={t("Scan with the camera")}
          note={t("Allow camera access to scan the QR code on the shop counter or a card label. You can always enter the shop code by hand instead.")}
        >
          {permission.canAskAgain ? (
            <PrimaryButton label={t("Allow camera")} onPress={() => void requestPermission()} />
          ) : (
            <PrimaryButton label={t("Open settings")} onPress={() => void Linking.openSettings()} />
          )}
        </Panel>
      ) : cameraError ? (
        <Panel
          title={t("Camera unavailable")}
          note={t("{error} You can still enter the shop code below.", { error: cameraError })}
        >
          <PrimaryButton
            label={t("Try the camera again")}
            onPress={() => setCameraError(null)}
            variant="secondary"
          />
        </Panel>
      ) : (
        <View style={styles.cameraWrap}>
          {isFocused ? (
            <CameraView
              barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
              facing="back"
              onBarcodeScanned={handleScan}
              onMountError={(event) => setCameraError(t(event.message))}
              style={styles.camera}
            />
          ) : null}
          <View pointerEvents="none" style={styles.frame} />
          <View pointerEvents="none" style={styles.scanHint}>
            <Text style={styles.scanHintText}>{t("Point at the shop QR code")}</Text>
          </View>
        </View>
      )}

      {manualEntry}

      <Text style={styles.tip}>
        {t("Codes point at a shop or a single card. A card code opens the card with its price and availability.")}
      </Text>
    </Page>
  );
}

const createStyles = (colors: Colors) => {
  const ui = look(colors);
  return StyleSheet.create({
  cameraWrap: {
    height: 360,
    borderRadius: radii.lg,
    overflow: "hidden",
    backgroundColor: colors.bar,
  },
  camera: { flex: 1 },
  frame: {
    position: "absolute",
    top: "18%",
    left: "18%",
    width: "64%",
    height: "64%",
    borderWidth: 2,
    borderColor: colors.white,
    borderRadius: radii.md,
    opacity: 0.9,
  },
  scanHint: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: spacing.lg,
    alignItems: "center",
  },
  scanHintText: {
    color: colors.white,
    backgroundColor: colors.overlay,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    fontSize: type.small,
    fontWeight: "600",
    overflow: "hidden",
  },
  pressed: ui.pressed,
  disabled: { opacity: 0.45 },
  manualRow: { flexDirection: "row", gap: spacing.sm },
  input: {
    flex: 1,
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    color: colors.ink,
    fontSize: type.body,
  },
  goButton: {
    width: 48,
    height: 48,
    borderRadius: radii.md,
    backgroundColor: colors.primaryFill,
    alignItems: "center",
    justifyContent: "center",
  },
  tip: { ...ui.small, marginHorizontal: 4 },
  });
};
