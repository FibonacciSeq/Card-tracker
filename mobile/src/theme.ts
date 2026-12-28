const light = {
  background: "#F5F0E6",
  surface: "#FFFDF8",
  surfaceMuted: "#EDE6D9",
  ink: "#1B211D",
  inkMuted: "#5C645D",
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
  /** Orange text, dark enough to read on `accentSoft` and `surface`. */
  accentText: "#8F4713",
  danger: "#A33A32",
  dangerSoft: "#F5E0DD",
  success: "#2A6B4B",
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
  accentText: "#E79A62",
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
  display: 34,
  title: 25,
  heading: 20,
  /** Names of cards, shops and panels inside a page. */
  strong: 17,
  body: 15,
  /** The smallest text on a page. */
  small: 14,
  tab: 11,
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

/**
 * The look all customer pages share, so they read as one app. The rules:
 * - one soft green panel per page, for what matters most to the customer now;
 *   orange only when a shop waits for the customer's answer;
 * - everything else sits on white panels with a soft shadow and no outline;
 * - two weights (400 and 600), sentence case, and nothing under `type.small`;
 * - anything that can be pressed is at least `touch` points tall and wide.
 */
export const touch = 44;

/** Pages with one column, and the bars above and below them, never get wider than this. */
export const pageWidth = 720;
/** In a browser window from this width, pages use two columns and a menu on top. */
export const widePageFrom = 1000;
export const widePageWidth = 1200;
export const menuHeight = 72;

export const look = (colors: Colors) =>
  ({
    display: { color: colors.ink, fontSize: type.display, lineHeight: 40, fontWeight: "600", letterSpacing: -0.4 },
    title: { color: colors.ink, fontSize: type.title, lineHeight: 31, fontWeight: "600", letterSpacing: -0.2 },
    heading: { color: colors.ink, fontSize: type.heading, lineHeight: 26, fontWeight: "600" },
    strong: { color: colors.ink, fontSize: type.strong, lineHeight: 22, fontWeight: "600" },
    label: { color: colors.ink, fontSize: type.body, lineHeight: 21, fontWeight: "600" },
    body: { color: colors.ink, fontSize: type.body, lineHeight: 22 },
    note: { color: colors.inkMuted, fontSize: type.body, lineHeight: 22 },
    small: { color: colors.inkMuted, fontSize: type.small, lineHeight: 20 },
    panel: {
      borderRadius: radii.lg,
      padding: spacing.lg,
      gap: spacing.md,
      backgroundColor: colors.surface,
      ...shadow.card,
    },
    /** A pressable row or button without a shape of its own. */
    plainButton: { minHeight: touch, justifyContent: "center" },
    pressed: { opacity: 0.82 },
  }) as const;
