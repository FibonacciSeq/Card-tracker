const light = {
  background: "#F5F0E6",
  surface: "#FFFDF8",
  surfaceMuted: "#EDE6D9",
  ink: "#1B211D",
  inkMuted: "#626A63",
  line: "#DDD4C5",
  /** Text, icons, and borders. Under white text use `primaryFill`. */
  primary: "#1E6A57",
  primaryFill: "#1E6A57",
  primaryPressed: "#155242",
  primarySoft: "#DCEBE4",
  /** Secondary text on `primaryFill`. */
  onFillMuted: "#D8E8E1",
  onFillDanger: "#FFD9D5",
  accent: "#C76B2B",
  accentSoft: "#F6E4D6",
  danger: "#A33A32",
  dangerSoft: "#F5E0DD",
  success: "#2F7553",
  successSoft: "#DDEEE3",
  /** Dark in both schemes, for white text: the cart bar and the camera frame. */
  bar: "#1B211D",
  white: "#FFFFFF",
  overlay: "rgba(27, 33, 29, 0.45)",
};

export type Colors = typeof light;
export type Scheme = "light" | "dark";

const dark: Colors = {
  background: "#121614",
  surface: "#1C2220",
  surfaceMuted: "#28302C",
  ink: "#F5F0E6",
  inkMuted: "#A9B2AB",
  line: "#3A443F",
  primary: "#7CCBB2",
  primaryFill: "#1E6A57",
  primaryPressed: "#155242",
  primarySoft: "#1E3A32",
  onFillMuted: "#D8E8E1",
  onFillDanger: "#FFD9D5",
  accent: "#E79A62",
  accentSoft: "#3D2A1D",
  danger: "#F0928A",
  dangerSoft: "#44241F",
  success: "#7FCB9E",
  successSoft: "#1F3A2B",
  bar: "#33423B",
  white: "#FFFFFF",
  overlay: "rgba(0, 0, 0, 0.6)",
};

export const palettes: Record<Scheme, Colors> = { light, dark };

export const radii = {
  sm: 8,
  md: 14,
  lg: 20,
  pill: 999,
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 18,
  xl: 24,
  xxl: 32,
} as const;

export const type = {
  display: 32,
  title: 24,
  heading: 19,
  body: 15,
  small: 13,
  tiny: 11,
} as const;

export const shadow = {
  card: {
    shadowColor: "#1B211D",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 2,
  },
} as const;
