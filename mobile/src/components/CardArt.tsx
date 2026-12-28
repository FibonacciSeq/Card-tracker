import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { StyleSheet, View } from "react-native";

import { useTheme } from "../state/theme";
import type { Colors } from "../theme";

/** A card picture in a card's own shape, so it is never cropped or boxed. */
export function CardArt({ uri, width }: { uri?: string | null; width: number }) {
  const { colors, styles } = useTheme(createStyles);
  return (
    <View style={[styles.art, { width, height: Math.round(width * 1.395), borderRadius: Math.round(width * 0.048) + 1 }]}>
      {uri ? (
        <Image source={{ uri }} style={styles.image} contentFit="cover" transition={120} />
      ) : (
        <Ionicons name="albums-outline" size={Math.min(44, width / 3)} color={colors.inkMuted} />
      )}
    </View>
  );
}

const createStyles = (colors: Colors) =>
  StyleSheet.create({
    art: { overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceMuted },
    image: { width: "100%", height: "100%" },
  });
