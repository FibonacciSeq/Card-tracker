export const DEFAULT_LOCALE = "en" as const;
export const SUPPORTED_LOCALES = ["en"] as const;
export type AppLocale = (typeof SUPPORTED_LOCALES)[number];

export type TranslationKey = string;
export type TranslationParams = Record<string, string | number>;

/** English-only build: translations removed, English strings are returned. */
export const translationMap: Record<AppLocale, Record<TranslationKey, string>> = {
  en: {
    Home: "Home",
    Account: "Account",
    homeTitle: "Find the card you need.",
    homeSubtitle: "Browse local card shops, put a card on hold, and collect it in store.",
    scanShopCode: "Scan a shop code",
    specialOrders: "Special orders",
    restockAlerts: "Restock alerts",
    favorites: "Favorites",
    Favorites: "Favorites",
    wishlist: "Wishlist",
    Wishlist: "Wishlist",
    "No wishlist cards yet": "No wishlist cards yet",
    "Tap the heart on any card. We'll notify you when a shop adds it to stock.":
      "Tap the heart on any card. We'll notify you when a shop adds it to stock.",
    "Tap the heart on any card to save it here. Sign in to get an in-stock alert.":
      "Tap the heart on any card to save it here. Sign in to get an in-stock alert.",
    "Loading wishlist…": "Loading wishlist…",
    "In-stock alerts are on": "In-stock alerts are on",
    "Sign in for in-stock alerts": "Sign in for in-stock alerts",
    "Add {name} to wishlist": "Add {name} to wishlist",
    "Remove {name} from wishlist": "Remove {name} from wishlist",
    "Preview {name}": "Preview {name}",
    "Shows a larger card image": "Shows a larger card image",
    "Close image preview": "Close image preview",
    "Go back": "Go back",
    "Searching cards…": "Searching cards…",
    "Select a set": "Select a set",
    "Loading sets…": "Loading sets…",
    "Set (optional)": "Set (optional)",
    "Select a card name first": "Select a card name first",
    "Auto": "Auto",
    "In your wishlist": "In your wishlist",
    "Add to wishlist": "Add to wishlist",
    "We'll notify you when any shop gets this card in stock.":
      "We'll notify you when any shop gets this card in stock.",
    "Sign in to get an alert when any shop gets this card in stock.":
      "Sign in to get an alert when any shop gets this card in stock.",
    "Save this card and hear when any shop adds it to stock.":
      "Save this card and hear when any shop adds it to stock.",
    "We'll alert you when any shop gets it": "We'll alert you when any shop gets it",
    "Sign in to get in-stock alerts": "Sign in to get in-stock alerts",
    "Searches shops for this card": "Searches shops for this card",
    "No favorite shops yet": "No favorite shops yet",
    "Tap the heart on a shop to keep it here for quick access.":
      "Tap the heart on a shop to keep it here for quick access.",
    "Browse shops": "Browse shops",
    "Add {name} to favorites": "Add {name} to favorites",
    "Remove {name} from favorites": "Remove {name} from favorites",
    "Loading favorites…": "Loading favorites…",
    "Saved on this device for guest and signed-in use.":
      "Saved on this device for guest and signed-in use.",
    "Opens this favorite shop's storefront": "Opens this favorite shop's storefront",
    yourHolds: "Your holds",
    shopsOnCardTracker: "Shops on Card Tracker",
    loginTitle: "Your card list, secured.",
    loginSubtitle:
      "Sign in to browse shops, place holds, and follow your special orders.",
    signInTab: "Sign in",
    createAccountTab: "Create account",
    resetPasswordTitle: "Reset your password",
    resetPasswordBody:
      "We will email a six-digit code. Enter it with a new password.",
    emailLabel: "Email",
    passwordLabel: "Password",
    currentPasswordLabel: "Current password",
    newPasswordLabel: "New password",
    confirmPasswordLabel: "Confirm password",
    verificationCodeLabel: "6-digit code",
    signInAction: "Sign in",
    sendVerificationCode: "Send verification code",
    sendResetCode: "Send reset code",
    verifyAndCreate: "Verify and create account",
    saveNewPassword: "Save new password",
    forgotPassword: "Forgot password?",
    backToSignIn: "Back to sign in",
    sendNewCode: "Send a new code",
    sendNewCodeIn: "Send a new code in",
    verificationSent: "We sent a verification code to",
    resetSent: "We sent a reset code to",
    passwordHint: "Use at least 8 characters.",
    passwordsDoNotMatch: "Passwords do not match.",
    showPassword: "Show password",
    hidePassword: "Hide password",
    show: "Show",
    hide: "Hide",
    loginPrivacy:
      "We store your password securely. Email codes are only used to verify a new account or reset a forgotten password.",
    language: "Language",
    english: "English",
    russian: "Русский",
    spanish: "Español",
    french: "Français",
    german: "Deutsch",
    serbian: "Srpski",
    signedIn: "SIGNED IN",
    signedInBody:
      "Your holds, alerts, and special orders follow this verified email.",
    holds: "Holds",
    requests: "Requests",
    alerts: "Alerts",
    turnOnPush: "Enable push notifications",
    pushInfo:
      "Get a notification when a hold is ready, a special order is quoted, a favorite shop adds new stock, or a wishlist card returns.",
    deviceNeedsNativePush:
      "Push notifications need a physical iOS or Android device. The web preview and simulators cannot register a native token.",
    languageHint: "Choose your preferred language for the app.",
    accountPasswordTitle: "Password",
    accountPasswordBody: "Your account uses a password to sign in.",
    setPassword: "Set a password",
    changePassword: "Change password",
    savePassword: "Save password",
    passwordUpdated: "Password updated. Other devices were signed out.",
    passwordSet: "Password set. You can now sign in with it.",
    appPreferences: "App preferences",
    appPreferencesHint: "Saved on this device and applied across the app.",
    appearance: "Appearance",
    appearanceHint: "Choose light, dark, or follow your system.",
    system: "System",
    light: "Light",
    dark: "Dark",
    timeFormat: "Time format",
    timeFormatHint: "How times are shown in dates and details.",
    automatic: "Automatic",
    hour12: "12-hour",
    hour24: "24-hour",
    catalogDefaults: "Shop catalog defaults",
    catalogDefaultsHint: "Used when you open a shop.",
    defaultSort: "Default sort",
    sortRelevance: "Best match",
    sortName: "Name",
    sortPriceAsc: "Price ↑",
    sortPriceDesc: "Price ↓",
    sortNewest: "Newest",
    defaultAvailableOnly: "Show only available cards by default",
  },
};

export function normalizeLocale(_value: string | null | undefined): AppLocale {
  return DEFAULT_LOCALE;
}

/** Fills in `{name}`, and picks a word by count: `{count} {count|card|cards}`. */
export function getText(locale: AppLocale, key: TranslationKey, params?: TranslationParams): string {
  const template = translationMap.en[key] ?? key;
  if (!params) return template;
  return template
    .replace(/\{(\w+)\|([^|{}]*)\|([^|{}]*)\}/g, (_, name: string, one: string, many: string) =>
      Number(params[name]) === 1 ? one : many,
    )
    .replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? `{${name}}`));
}
