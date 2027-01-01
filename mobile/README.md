# Card Tracker — Customer App

Expo + React Native + TypeScript customer app for the multi-vendor platform.
The Step 5 slice covers shop discovery, storefront browsing, card detail,
QR/deep-link entry, local cart, guest reservation, restock alerts,
special-order requests, confirmation, history, cancellation, optional
password customer accounts with `/v1/me` data, favorite shops, a local-first
card wishlist with stock-arrival notices, native push notifications, and a
signed-in notification delivery log with push-device diagnostics. Email OTPs
are used for signup verification, password reset, and email change.

The API is the source of truth. Guest checkout works without an account; the
app keeps a local cart and the guest tokens/metadata needed to reopen a hold,
manage a restock alert, or track a special order. An account session is
persisted in secure device storage, restored on cold launch, and combines
`/v1/me` rows with device-local guest rows.

## What works

- Persistent bottom navigation for Home, Favorites, Wishlist, Restock alerts,
  Special orders, and Account. Detail screens such as shops, cards, holds,
  requests, the scanner, and the notification log stay on the root stack above
  the tabs, so back navigation and modal presentation keep working.
- Shop directory with product search and pull-to-refresh. Searching a card,
  set, or collector number lists every shop carrying that product, including
  shops that are currently sold out; available shops are listed first and each
  card shows an in-stock/out-of-stock badge with the lowest available price.
  Cards show the shop's contact address when the owner has chosen to share it.
- Shop storefront with live stock, search, sort, availability filter, and
  cursor-based “load more” pagination. The **Filters** drawer slides in from the
  left and narrows stock by card colors, type line, mana value, price, set,
  rarity, finish, condition, and language; set, rarity, finish, condition, and
  language open as searchable dropdowns backed by the shop's `/facets`
  endpoint. The shop header shows the contact address when the owner has made it
  public.
- Favorite shops saved on the device. Tap the heart on a shop card or storefront,
  then open the **Favorites** tab to revisit or remove saved shops. Favorites
  work for guests and signed-in customers on the same device.
  The visible list stays device-local; while signed in, the same shops are also
  registered as account subscriptions so a stock arrival triggers an in-app and
  push notification with a card deep link. Guest favorites stay device-only.
- Card wishlist saved on the device from any stock card or card-detail heart.
  Open the **Wishlist** tab to review or remove saved cards, or tap a card to
  search every shop for it. The visible list is local-first and
  works for guests; signed-in saves/removals sync to the account, and guest
  entries are pushed to the account on sign-in. Any online, non-archived stock
  row that gains availability at any shop sends a `WISHLIST_STOCK` in-app and
  push notice, deduped per stock row. Guests receive no remote notices.
- Local cart persisted on the device, per shop.
- Guest reservation form with name/email/phone/note validation.
- Reservation confirmation with reference, countdown, line items, total, and
  payment instructions.
- Hold history on the home screen, combining account and device-local rows.
- Reservation detail refreshes from the API using the account or guest token.
- Cancel a hold from the app while the API says it is still cancellable;
  stock is released immediately. A reason is required; after the shop confirms
  the order the detail screen asks the customer to contact the shop instead.
- Sold-out card detail shows a single-opt-in restock form. Alerts are listed on
  a dedicated screen, can be removed from the app, and are unsubscribed with a
  signed, stateless token.
- Special-order request form launched from a shop storefront, with card details,
  quantity, optional target price, and contact validation; local request list
  and detail screen. Shops opt in to out-of-stock orders in their admin
  settings; when disabled, the storefront and card-detail entry points are
  hidden and the API rejects new requests. Sold-out product results advertise
  “order available” for shops that accept special orders.
- Special-order detail refreshes from the API with an account or guest token.
  Customers can accept or cancel a quote, and see when the shop converts it
  into a hold. A quote is shown as indicative: conversion reserves the card at
  its current shelf price, not at the quoted price.
- Optional native push notifications for signed-in customers. The account
  screen asks for permission in context, registers the raw FCM/APNs device
  token with the API, refreshes rolled tokens, unregisters on sign-out, and
  opens the relevant shop or card when a notification is tapped. The app never
  uses the Expo Push Service.
- A signed-in notification delivery log shows email, push, and in-app attempts
  with pending/retrying/sent/skipped/failed status, the shop, timestamps, and
  sanitized errors. The same screen lists active/revoked push devices with
  failure counts, and supports pull-to-refresh plus cursor pagination.
- Optional email + password account. Signup verifies the email with an OTP;
  OTPs are also used for password reset and email change. Signing in claims
  unowned guest reservations, restock alerts, and special orders with the same
  verified email, then shows account data across shops and devices. Signed-in
  create forms use the account email and still work with the existing guest
  response. Account settings require a phone number before the profile can be
  saved.
- Guest tokens are stored with Expo SecureStore on native platforms. Customer
  access and refresh tokens are persisted the same way (AsyncStorage on web), so
  a cold launch restores the session and rotates the access token through the
  refresh endpoint. Signing out revokes only this device's refresh session and
  clears account queries; **Sign out all devices** revokes every session.
- In-store QR scanning with `expo-camera`: a shop code opens the storefront and a
  card code opens that card. Manual shop-code entry is always available, which
  is also how the web preview works.
- Dedicated card-detail route with a large image, price, live availability,
  variant details, and add-to-hold controls.
- Canonical public app links `https://app.cardtracker.local/shop/<slug>` and
  `https://app.cardtracker.local/shop/<slug>/card/<stock-id>` open the same routes
  on cold start or while the app is running. The legacy custom-scheme fallback
  `cardtracker://shop/<slug>` remains accepted for direct installs and older QR
  codes.

Not in this slice yet: real-device signed-in E2E, a customer-facing account
audit/activity log, and production universal-link validation.

## Run it

Start the API from the repository root:

```bash
cd backend
CARDTRACKER_AUTO_CREATE_TABLES=true ../.venv/bin/uvicorn app.main:app \
  --reload --host 0.0.0.0 --port 8000
```

`--host 0.0.0.0` is required when running on a phone; the phone cannot reach
the API if Uvicorn only binds to `127.0.0.1`.

If the local database is empty, seed the demo shop in another terminal:

```bash
cd backend
../.venv/bin/python -m app.cli.seed_demo \
  --slug bolt-shop \
  --name "Bolt Shop" \
  --email owner@example.com \
  --password secret-password
```

The local development database currently contains `bolt-shop` with three
stock rows. It is git-ignored.

For signup verification, password reset, and email change, run the notification
worker to drain the OTP outbox. Password sign-in does not need it:

```bash
cd backend
../.venv/bin/python -m app.workers.notifications
```

Development and test return `debug_code` in every OTP response, so the app shows
the code inline even when SMTP is not delivering to the inbox. The `console`
backend logs only the subject, never the OTP or recipient. Production never
returns the code and requires a configured SMTP backend.

Start the app:

```bash
cd mobile
npm install
npm start
```

Then press `i` for the iOS simulator, `a` for an Android emulator, or scan the
QR code with Expo Go. Use `npm run web` for a browser preview.

### API address

In development the app derives the API host from the Expo dev-server address
and assumes port `8000`. That works for Expo Go on the same LAN and for
simulators.

Override it when the API is elsewhere:

```bash
# .env.local (ignored by git)
EXPO_PUBLIC_API_BASE_URL=http://192.168.1.20:8000
```

Restart with `npx expo start --clear` after changing the environment file.
For production builds set `EXPO_PUBLIC_API_BASE_URL` to the public HTTPS API.

### Demo flow

1. Open the app and tap **Bolt Shop**.
2. Tap a card to open its detail page, then tap **Add to hold**.
3. Tap **Review your hold**.
4. Fill in a name and email and tap **Request this hold**.
5. The confirmation screen shows the public reference and expiry.
6. Tap **Cancel this hold** to release the stock.

### Favorites

1. Tap the heart on any shop card in the directory, or the heart in a shop
   storefront header.
2. Open the **Favorites** tab to see saved shops.
3. The Favorites screen shows whether new-stock alerts are on, marks each
   followed shop with a bell, and links to account notification settings. Open a
   favorite shop to browse it again, or tap its heart to remove it. Favorites
   stay on this device after sign-out.
4. While signed in, new stock at a favorite shop appears in **Notifications**;
   with native push enabled it also arrives as a push with a card deep link.
   The account copy is only a delivery subscription; the visible list remains
   device-local. Guest favorites do not receive remote notifications.

### Wishlist

1. Tap the heart on any stock row or on a card detail page. The card is saved
   once for the customer, across shops, not per shop or variant.
2. Open the **Wishlist** tab to see saved cards, whether in-stock alerts are on,
   and a link to account notification settings. Tap a card to
   search every shop for it, or tap the filled heart to remove it.
3. The list saves immediately on the device, so it works while signed out.
   Signed-in saves and removals sync to the account; local guest entries are
   pushed to the account on sign-in and restored on another device.
4. While signed in, a restock at any shop for a saved card queues a
   `WISHLIST_STOCK` in-app + push notice with the shop, variant, price, and a
   card deep link. Each stock row notifies at most once per customer. Guest
   wishlist entries are device-local and receive no remote notice.

### Restock alerts and special orders

1. Open a sold-out card at a shop and fill in **Notify me**. The app keeps the
   alert metadata locally and the signed manage token in SecureStore.
2. Open the **Restock alerts** tab to review or remove an alert.
3. Open a shop and choose **Request a special order**, or on any card choose
   **Need a different copy?** to prefill that card. The request is sent directly
   to the shop and tracked locally with its guest token.
4. Open the **Special orders** tab to track status, accept a quote, or cancel
   the request. Accepting does not take payment; the quote is
   indicative and the shop converts the request into a normal hold at the card's
   current shelf price.

### Optional account

1. Open the **Account** tab and enter your email.
2. Tap **Email me a sign-in code**. With the development settings above, the
   code response is shown in the app; in production it arrives by email.
3. Enter the six-digit code. The backend creates a global customer account on
   first use and claims unowned guest rows with the same email.
4. While signed in, the home screen, alerts, wishlist, and special orders show
   account data for all shops, plus any remaining device-local guest rows.
   Detail screens use account actions where possible and fall back to guest
   tokens.
5. **Sign out** revokes this device's refresh session and clears stored tokens
   plus the account query cache; other devices stay signed in. **Sign out all
   devices** revokes every refresh session. Both actions keep local guest data
   on the device. A cold launch restores a valid persisted session and refreshes
   the access token when needed.
6. **Delete account** closes the account instead of erasing it: the email can no
   longer sign in, every device is signed out, notification delivery stops, shop
   history stays with the vendors, and guest data saved on this device remains.
   Contact support for reactivation or a full data-deletion request.

Each destructive action opens a confirmation before anything is sent, and a
failed request keeps the current session and shows the error.

Guest checkout remains available at every step. Signed-in create forms lock the
email to the account address and still return the normal guest token for local
detail access.

### Android test app

The **Android app** workflow builds an installable test app (APK) on GitHub when
the native setup changes, or by hand with **Run workflow**. Download
`card-tracker-test-app` from the finished run. The test app loads its pages from
the computer, so changes to the TypeScript code need no new build:

```bash
adb install -r app-debug.apk
adb reverse tcp:8081 tcp:8081
adb reverse tcp:8000 tcp:8000
EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:8000 npx expo start
```

The `android/` folder is generated and ignored by Git. Change `app.json` instead.

### Android customer app

The app customers install is signed and always uses the live site. Make its
signing key once:

```bash
mobile/scripts/create-signing-key.sh
```

This writes `android-signing-key.p12` and `android-signing-password.txt` to
`~/Card-tracker-local` and gives GitHub a copy, as the secrets
`ANDROID_SIGNING_KEY` and `ANDROID_SIGNING_PASSWORD`. **Keep a safe copy of both
files.** Android accepts an update only when it is signed with the same key, and
GitHub does not show a secret again.

Then run the **Android app** workflow by hand with **Customer app** ticked, or:

```bash
gh workflow run android.yml -f customer_app=true
```

The finished run holds `card-tracker-customer-app`: an APK that installs directly
on a phone, and a bundle (AAB) for Google Play. Every build gets a higher version
code. The addresses of the live site are in `.github/workflows/android.yml`.

To offer it to customers, tick **Also offer the customer app** too, or add
`-f publish=true`. This makes a GitHub release in the public repository
`FibonacciSeq/card-tracker-android`, which holds only the app, so this one can be
private. It needs the secret `ANDROID_RELEASE_TOKEN`: a fine-grained GitHub token
for that repository alone, with **Contents: Read and write**. The website shows **Get
the Android app** on its home page to visitors on Android, with a link to the
newest release. Phones do not update an app installed this way by themselves, so
the app compares its build number with the newest release and shows **New version
available** on its home page. This needs the release tag `android-<build number>`,
which the workflow sets.

The release holds the same app twice. The website and the app download
`card-tracker-<build number>.apk`, so that customers can tell it from an older
file on their phone. `card-tracker.apk` keeps the fixed link working, which apps
up to build 14 use. Do not remove it.

The customer app does not install over the test app, because their signatures
differ. Remove the test app first.

### Push notifications

Push needs a native build on a physical device; Expo Go, simulators, and the web
preview cannot obtain a real FCM/APNs token. Tap **Enable push notifications**
on the signed-in account screen to prompt for permission and register the
device. Tapping a notification opens the shop or card carried in its `url` data
field, including when the app was cold-started by the notification.

Android builds need a Firebase project with an Android app for the package
`com.cardtracker.customer`. Save its `google-services.json` in `mobile/` (Git
ignores it) and as the GitHub secret `GOOGLE_SERVICES_JSON` for the build below.
iOS builds need an APNs key and the Push Notifications capability. On the API,
set `CARDTRACKER_PUSH_BACKEND=native` and the matching FCM/APNs variables from
[`backend/.env.example`](../backend/.env.example). The API talks directly to
FCM HTTP v1 and APNs HTTP/2; it does not use the Expo Push Service.

Open **Account → Notification delivery** to see the signed-in account's delivery
log. Each row shows the channel and status (`pending`, `retrying`, `sent`,
`skipped`, or `failed`) plus the rendered title, shop, timestamps, and sanitized
error. The screen also shows active/revoked push devices and failure counts, and
links back to Account so push and email preferences can be changed safely.

To try the QR entry without a printed code, open `/scan` from the home screen
and type `bolt-shop` into **Enter a code by hand**. The admin prints the matching
shop QR code from **Settings → Shop QR code**.

### Offline behavior

The app persists its React Query snapshot on the device and hydrates it on cold
launch. Previously loaded shop, card, hold, alert, and account data can render
without a live request, while a refresh happens when the API is reachable.

Writes are not queued as offline edits: creating or accepting a hold, changing
an account, and similar actions still require a live API response. Guest rows
remain device-local; if a signed-in account exposes the same row id, the account
copy is shown while the guest copy stays intact in local storage. Sign-out,
account switch, email change, deletion, and guest-row claiming clear
account-scoped caches immediately, but keep guest data and the local cart.

### Deep links

The app scheme is `cardtracker://`. Supported links:

| Link | Opens |
| --- | --- |
| `cardtracker://shop/<slug>` | Storefront |
| `cardtracker://shop/<slug>/card/<stock-id>` | Card detail |

The scanner also accepts the equivalent `https://…/shop/…` path, Expo Go
`exp://…/--/shop/…` links, a bare `/shop/…` path, and a shop slug typed by hand.
Unknown schemes and paths are rejected instead of opening an arbitrary route.

```bash
# Android
adb shell am start -a android.intent.action.VIEW -d "cardtracker://shop/bolt-shop"

# iOS simulator
xcrun simctl openurl booted "cardtracker://shop/bolt-shop"
```

## Commands

```bash
npm run typecheck     # tsc --noEmit
npm run lint          # expo lint
npm audit --audit-level=high  # dependency advisories
npm run test:coverage # Vitest + 100% line/branch/function gate
npm run web           # browser preview
npm run api:types     # regenerate ../contracts/schema.d.ts from ../contracts/openapi.json
npm run doctor        # expo-doctor
```

`package.json` pins two security overrides: `zod@4.6.7` and the maintained
`@stackline/deepmerge` drop-in replacement. Both replace vulnerable transitive
Expo dependencies while keeping the public package names and APIs used by the
Expo CLI.

The API types are generated from the same committed OpenAPI snapshot as the
admin and live in `../contracts/schema.d.ts`, so both apps consume one file.
Regenerate the snapshot from the backend first if the contract changed, then
run the generator once:

```bash
cd backend
python scripts/dump_openapi.py > ../contracts/openapi.json

cd ../admin
npm run api:types
```

## Structure

```text
src/
  app/                         Expo Router routes
    index.tsx                  shop directory + combined holds/requests
    favorites.tsx              device-local favorite shops
    wishlist.tsx               local-first card wishlist + account sync
    account.tsx                password sign-in / signed-in account
    scan.tsx                   QR scanner + manual code entry
    shop/[slug]/index.tsx      storefront
    shop/[slug]/card/[stockId].tsx  card detail
    shop/[slug]/cart.tsx       cart + guest/signed-in reservation form
    reservation/[id].tsx       confirmation / detail / cancel
    alerts.tsx                 combined restock alerts + unsubscribe
    notifications.tsx          delivery log + push-device diagnostics
    requests/index.tsx         combined special orders
    requests/new.tsx           special-order request form
    requests/[id].tsx          quote detail / accept / cancel
  api/                         generated schema, client, query hooks
  components/                  reusable UI
  lib/                         config, deeplink parser, formatting, account merge, timers
  state/                       auth (persisted session), push, cart, favorites, wishlist, reservations, alerts, requests
  theme.ts                     colours, spacing, type scale
```

## Verification

Current local verification:

- `npm run typecheck` — clean
- `npm run lint` — clean
- `npm run test` — **73 tests**; `npm run test:coverage` keeps `src/lib/**` at
  100% statements/branches/functions/lines (excluding the `useNow` timer hook)
- `npm run export:web` — production web bundle builds
- `npm run doctor` — 20/20 checks
- Browser smoke test against the local API: scan entry by hand → storefront →
  card detail → add to hold; direct card deep link; card → shop link
- The deep-link parser was checked against custom-scheme, `https`, Expo Go,
  path-only, bare-slug, malformed UUID, traversal, and foreign-scheme inputs
- Account/OTP/claim behavior is covered by the backend SQLite and PostgreSQL
  suites; a signed-in browser/device smoke is still a release check

The Vitest set covers the pure logic modules: config/API-host resolution,
deep-link parsing and link generation, money/date/time formatting,
account/guest row merging, guest-token storage, push target parsing, and
idempotency keys. Camera
scanning itself needs a device camera; use Expo Go or a development build. The
web preview has no camera in headless checks, so the same browser test
exercises the manual-entry fallback. Device E2E is still not wired up.

## Security notes

- The customer account access token is a 12-hour bearer credential. The app
  also stores a 7-day refresh token that rotates on use; both live in
  SecureStore on native platforms and AsyncStorage on web. Sign-out sends the
  device's refresh token so only that server session is revoked, then clears
  local tokens and account queries. Sign-out-all revokes every refresh session.
  Already-issued access JWTs remain valid until their 12-hour expiry; deleting
  the account is enforced immediately because the API checks `is_active` on
  every request. Keep this sign-out/cache-clearing path intact if session
  handling changes.
- The guest reservation token is a credential. Native builds store it in
  SecureStore; the web preview falls back to AsyncStorage because SecureStore
  has no web implementation. Do not treat the web preview as a production
  customer channel.
- The development OTP debug code is returned by the API in `development` and
  `test` environments so sign-in can be verified without email delivery.
  Production never returns the code and requires a configured SMTP backend.
- The app sends an `Idempotency-Key` on reservation creation and reuses it
  while a submission is retried, preventing duplicate holds after a lost
  response.
- The app never sends or logs payment details; payment remains in store.
- The QR parser accepts only Card Tracker shop/card links (custom scheme, the
  same https path, Expo Go links, paths, or a bare slug). Other schemes and
  unknown paths are rejected, so a scanned foreign QR code cannot navigate the
  app somewhere arbitrary.
- Camera permission is requested only when the customer opens the scanner, and
  the camera view unmounts when the screen loses focus.
