import { useColorScheme } from "react-native";

import { palettes, type Colors, type Scheme } from "../theme";
import { usePreferences } from "./preferences";

type StyleFactory<T> = (colors: Colors) => T;

/** Every screen shares one style sheet per colour scheme. */
const cache = new WeakMap<StyleFactory<unknown>, Partial<Record<Scheme, unknown>>>();

function stylesFor<T>(create: StyleFactory<T>, scheme: Scheme): T {
  let sheets = cache.get(create);
  if (!sheets) cache.set(create, (sheets = {}));
  sheets[scheme] ??= create(palettes[scheme]);
  return sheets[scheme] as T;
}

const noStyles = (): unknown => ({});

/** The customer's choice, or the device setting when they left it on "system". */
export function useScheme(): Scheme {
  const system = useColorScheme();
  const { appearance } = usePreferences().preferences;
  if (appearance !== "system") return appearance;
  return system === "dark" ? "dark" : "light";
}

export function useTheme<T = object>(createStyles: StyleFactory<T> = noStyles as StyleFactory<T>) {
  const scheme = useScheme();
  return { scheme, colors: palettes[scheme], styles: stylesFor(createStyles, scheme) };
}
